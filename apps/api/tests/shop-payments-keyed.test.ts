import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { secretBox, type SecretBox } from '#auth/secretBox'
import { resolveShopper } from '#auth/shopCaller'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { withSystemScope } from '#db/scoped/index'
import type { GatewayAccountRow } from '#db/scoped/payments'
import { releaseUnpaidOrders, type PaymentWiring } from '#engine/modules/checkout/index'
import { openAccount } from '#engine/modules/checkout/providers'
import { handlePaymentHook, paymentHookOf } from '#hooks/payments'
import { PaymentRefused, PaymentUnavailable } from '#core/payments'
import { hmacBase64, hmacHex, sha256Hex } from '#integrations/payments/http'
import { keyedGateways } from '#integrations/payments/index'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #309 (SAPI 10), part 3: the providers merchants connect with their own pasted keys (THIRD-PARTY-ACCESS §3.1):
// keys checked and sealed, a key set per mode, each store's own webhook address, and a payment through Razorpay's real
// adapter against a stand-in for Razorpay's API, settled from its signed webhook.

let db: TestDatabase
let t: Tenants
let secrets: SecretBox
const stores = { india: '', other: '' }
const live = 'jaipur.shop.example'
let preview = ''
const previewDomain = 'shop.example'
let kurta = ''
const cookies: Record<'owner' | 'staff' | 'other', string> = { owner: '', staff: '', other: '' }

// A stand-in for Razorpay's API: orders it was asked to make, and what the test says was paid on them.
const orders = new Map<string, { amount: number; currency: string; paid: boolean; key: string }>()
// The key id each read of an order's payments was made with, so a test sees which key set settled it.
const readWith = new Map<string, string>()
const cashfreeOrders = new Map<string, { amount: string; currency: string; paid: boolean; terminated?: boolean }>()
// A stand-in for PhonePe's PG API: a token, the website's payment page, and the SDK orders the app's sheet takes.
const phonepeSdkOrders: { merchantOrderId: string; amount: number; paymentFlow: { type: string } }[] = []
// Payment links by the id each provider knows them by, and what was paid on them, in minor units.
const links = new Map<string, { amount: number; paid: boolean }>()
const phonepeApi = (url: string, init?: RequestInit): Response => {
  const path = new URL(url).pathname
  const status = /\/checkout\/v2\/order\/(df_\w+)\/status$/.exec(path)?.[1]
  if (status) return Response.json({ state: links.get(status)?.paid ? 'COMPLETED' : 'PENDING', amount: links.get(status)?.amount ?? 0 })
  if (path.endsWith('/oauth/token')) return Response.json({ access_token: 'pp_token' })
  if (path.endsWith('/payments/v2/sdk/order')) {
    phonepeSdkOrders.push(JSON.parse(String(init?.body)) as (typeof phonepeSdkOrders)[number])
    return Response.json({ orderId: `OMO_SDK${phonepeSdkOrders.length}`, state: 'CREATED', expireAt: 1, token: 'sdk_order_token' })
  }
  if (path.endsWith('/checkout/v2/pay')) return Response.json({ orderId: 'OMO_WEB', state: 'PENDING', redirectUrl: 'https://mercury.phonepe.com/pay/x' })
  return Response.json({}, { status: 404 })
}
const razorpayApi = async (url: string, init?: RequestInit): Promise<Response> => {
  if (url.includes('phonepe.com')) return phonepeApi(url, init)
  const auth = new Headers(init?.headers).get('authorization') ?? ''
  const [keyId, keySecret] = atob(auth.replace('Basic ', '')).split(':')
  if (keySecret === 'wrong') return Response.json({ error: { code: 'BAD_REQUEST_ERROR' } }, { status: 401 })
  const path = new URL(url).pathname
  if (path === '/v1/orders' && init?.method === 'POST') {
    const body = JSON.parse(String(init.body)) as { amount: number; currency: string }
    const id = `order_T${orders.size + 1}`
    orders.set(id, { amount: body.amount, currency: body.currency, paid: false, key: keyId ?? '' })
    return Response.json({ id, status: 'created' })
  }
  if (path === '/v1/orders') return Response.json({ items: [] })
  if (path === '/v1/payment_links' && init?.method === 'POST') {
    const id = `plink_L${links.size + 1}`
    links.set(id, { amount: (JSON.parse(String(init.body)) as { amount: number }).amount, paid: false })
    return Response.json({ id, status: 'created', short_url: `https://rzp.io/i/${id}` })
  }
  const plink = /^\/v1\/payment_links\/(plink_\w+)$/.exec(path)?.[1]
  // Razorpay makes the order itself, and names it only once the link is paid.
  if (plink) return Response.json({ id: plink, status: links.get(plink)?.paid ? 'paid' : 'created', order_id: links.get(plink)?.paid ? plink.replace('plink_', 'order_') : null })
  const payments = /^\/v1\/orders\/(order_\w+)\/payments$/.exec(path)
  const order = orders.get(payments?.[1] ?? '')
  if (order) readWith.set(payments?.[1] ?? '', keyId ?? '')
  if (order) return Response.json({ items: order.paid ? [{ id: 'pay_1', status: 'captured', amount: order.amount, currency: order.currency }] : [] })
  if (url.includes('cashfree.com') && path.startsWith('/pg/links')) {
    const id = init?.method === 'POST' ? (JSON.parse(String(init.body)) as { link_id: string }).link_id : (path.split('/').pop() ?? '')
    if (init?.method === 'POST') links.set(id, { amount: Math.round(Number(/"link_amount":([0-9.]+)/.exec(String(init.body))?.[1]) * 100), paid: false })
    const link = links.get(id)
    return Response.json({ link_id: id, link_url: `https://payments.cashfree.com/links/${id}`, link_status: link?.paid ? 'PAID' : 'ACTIVE', link_amount_paid: link?.paid ? link.amount / 100 : null, link_currency: 'INR' })
  }
  if (url.includes('cashfree.com')) {
    // A stand-in for Cashfree's orders: made with the shopper's number, read back by their own id.
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { order_id: string; order_amount: number; order_currency: string }
      cashfreeOrders.set(body.order_id, { amount: String(init.body).match(/"order_amount":([0-9.]+)/)?.[1] ?? '0', currency: body.order_currency, paid: false })
      return Response.json({ order_id: body.order_id, payment_session_id: `session_${body.order_id}` })
    }
    const order = cashfreeOrders.get(new URL(url).pathname.split('/').pop() ?? '')
    if (new URL(url).pathname.endsWith('/payments')) return Response.json(cashfreeOrders.get(new URL(url).pathname.split('/').at(-2) ?? '')?.paid ? [{ payment_status: 'SUCCESS', cf_payment_id: 5123456 }] : [])
    if (!order) return Response.json({ message: 'order not found' }, { status: 404 })
    if (init?.method === 'PATCH' && !order.paid) order.terminated = true
    return Response.json({ order_status: order.paid ? 'PAID' : order.terminated ? 'TERMINATED' : 'ACTIVE', order_amount: order.amount, order_currency: order.currency })
  }
  return Response.json({}, { status: 404 })
}
const wiring = (): PaymentWiring => ({
  gateways: keyedGateways(((url: string | URL | Request, init?: RequestInit) => razorpayApi(String(url), init)) as typeof fetch),
  stripeConnect: null,
  stripeTax: () => null,
  webhookUrl: (provider, id) => `https://hooks.acme.example/payments/${provider}/${id}`,
})

const store = async (name: string, code: string) =>
  (await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, ${name}, ${code}, 'IN', 'INR', 'active') returning id`)[0]?.id ?? ''

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))))
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  stores.india = await store('Jaipur', 'jaipur')
  preview = `${(await db.sql<{ k: string }[]>`select slug as k from store where id = ${stores.india}`)[0]?.k ?? ''}-preview.${previewDomain}`
  stores.other = await store('Surat', 'surat')
  const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${stores.india}, 'Kurta', 'kurta', 'visible') returning id`
  kurta = (await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${stores.india}, ${p?.id ?? ''}, 'K1', 0, true) returning id`)[0]?.id ?? ''
  await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${kurta}, ${stores.india}, 'INR', 100000)`
  await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) select ${kurta}, w.id, ${stores.india}, 100 from warehouse w where w.store_id = ${stores.india} and w.is_default`
  await db.sql`insert into store_shipping (store_id, flat_enabled, flat_amount, pickup_enabled, pickup_hours, currency, area_mode, saved_at, revision)
    values (${stores.india}, true, 5000, false, null, 'INR', 'everywhere', now(), 1)
    on conflict (store_id) do update set flat_enabled = excluded.flat_enabled, flat_amount = excluded.flat_amount, pickup_enabled = excluded.pickup_enabled, pickup_hours = excluded.pickup_hours, currency = excluded.currency, area_mode = excluded.area_mode, saved_at = excluded.saved_at, revision = excluded.revision`
  const person = async (storeId: string, email: string, role: string) => {
    const [u] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, ${email}, 'P', 'active') returning id`
    await db.sql`insert into membership (user_id, store_id, role_key, status) values (${u?.id ?? ''}, ${storeId}, ${role}, 'active')`
    return withSystemScope(db.sql, (tx) => createUserSession(tx, { id: u?.id ?? '', partnerId: t.partnerA }, new Date()))
  }
  cookies.owner = await person(stores.india, 'owner@jaipur.example', 'owner')
  cookies.staff = await person(stores.india, 'staff@jaipur.example', 'staff')
  cookies.other = await person(stores.other, 'owner@surat.example', 'owner')
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const shop = async (source: string, cart: string | null = null, host = live) => {
  const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers: cart ? { 'x-shop-cart': cart } : {} }), host, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${host}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: null }, couriers: null, payments: wiring(), secrets, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const merchant = async (source: string, who: keyof typeof cookies, support?: 'read' | 'write') => {
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const headers = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: who === 'other' ? stores.other : stores.india }
  const resolved = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, new Date(), activityLog, facts)
  const standing = support && resolved.kind === 'acting'
    ? { ...resolved, caller: { ...resolved.caller, context: { ...resolved.caller.context, caller: { kind: 'support' as const, supportSessionId: crypto.randomUUID(), partnerUserId: crypto.randomUUID(), access: support } } } }
    : resolved
  const contextValue: StoreContext = { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, payments: wiring(), secrets, host: 'store.acme.example', now: () => new Date() }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const connectRazorpay = (mode: 'TEST' | 'LIVE', keys: string, who: keyof typeof cookies = 'owner') => merchant(`mutation { connectGateway(provider: "razorpay", mode: ${mode}, keys: { ${keys} }) }`, who)
const readyCart = async (contact: string, host = live) => {
  const token = ((await shop(`mutation { addToCart(versionId: "${kurta}", quantity: 1) { cartToken } }`, null, host)).data?.['addToCart'] as { cartToken: string }).cartToken
  await shop(`mutation { setCartContact(${contact}) { cart { id } } }`, token, host)
  await shop('mutation { setShippingAddress(address: { name: "Asha", line1: "12 MG Road", city: "Pune", region: "Maharashtra", postalCode: "411001", country: "IN", phone: "+919800000000" }) { cart { id } } }', token, host)
  await shop('mutation { setShippingOption(option: "flat") { cart { id } } }', token, host)
  await shop('mutation { checkout { id } }', token, host)
  return token
}
// What the hook's limiter answers; a test turns it off.
let hookAllowed = true
const hook = async (path: string, body: string, signature: string, gateways = wiring().gateways) => {
  const found = paymentHookOf(path)
  if (!found) return 404
  const request = new Request(`https://hooks.acme.example${path}`, { method: 'POST', body, headers: { 'x-razorpay-signature': signature } })
  return (await handlePaymentHook(request, found, { sql: db.sql, activity: activityLog, gateways, secrets, now: () => new Date() }, async () => hookAllowed)).status
}
let liveAccount = ''

describe('Connecting by keys', () => {
  it('checks the keys’ shape and mode, tries them with the provider, and refuses Staff', async () => {
    expect((await merchant('{ gateways { provider connectable } }', 'owner')).data?.['gateways']).toEqual([
      { provider: 'razorpay', connectable: true },
      { provider: 'cashfree', connectable: true },
      { provider: 'phonepe', connectable: true },
      { provider: 'cod', connectable: true },
      { provider: 'bank_transfer', connectable: true },
    ])
    expect((await connectRazorpay('LIVE', 'keyId: "rzp_test_abcdef", keySecret: "s", webhookSecret: "w"')).code).toBe('INVALID_KEYS')
    expect((await connectRazorpay('LIVE', 'keyId: "rzp_live_abcdef", keySecret: "s", webhookSecret: "w", appId: "x"')).code).toBe('INVALID_KEYS')
    expect((await connectRazorpay('LIVE', 'keyId: "rzp_live_abcdef", keySecret: "s"')).code).toBe('INVALID_KEYS')
    // Keys belong to a mode: one left out is refused, never taken as live.
    expect((await merchant('mutation { connectGateway(provider: "cashfree", keys: { appId: "app1", secretKey: "cfs" }) }', 'owner')).code).toBe('INVALID_KEYS')
    expect((await connectRazorpay('LIVE', 'keyId: "rzp_live_abcdef", keySecret: "wrong", webhookSecret: "w"')).code).toBe('KEYS_REFUSED')
    expect((await connectRazorpay('LIVE', 'keyId: "rzp_live_abcdef", keySecret: "s", webhookSecret: "w"', 'staff')).code).toBe('FORBIDDEN')
    expect(await db.sql`select 1 from payment_provider_account where provider = 'razorpay'`).toHaveLength(0)
  })

  it('seals the keys, shows the key id only, and gives each mode its own webhook address', async () => {
    expect((await connectRazorpay('LIVE', 'keyId: "rzp_live_abcdef", keySecret: "livesecret", webhookSecret: "livehook"')).data?.['connectGateway']).toBe(true)
    expect((await connectRazorpay('TEST', 'keyId: "rzp_test_abcdef", keySecret: "testsecret", webhookSecret: "testhook"')).data?.['connectGateway']).toBe(true)
    const rows = await db.sql<{ id: string; mode: string; public_key: string; credentials_enc: string }[]>`select id, mode, public_key, credentials_enc from payment_provider_account where provider = 'razorpay' order by mode`
    expect(rows.map((r) => [r.mode, r.public_key])).toEqual([['live', 'rzp_live_abcdef'], ['test', 'rzp_test_abcdef']])
    expect(rows.every((r) => r.credentials_enc.startsWith('v1.') && !r.credentials_enc.includes('secret'))).toBe(true)
    liveAccount = rows.find((r) => r.mode === 'live')?.id ?? ''
    const razor = ((await merchant('{ gateways { provider live connections { mode live webhookUrl } } }', 'owner')).data?.['gateways'] as { provider: string; connections: unknown[] }[]).find((g) => g.provider === 'razorpay')
    expect(razor?.connections).toEqual([
      { mode: 'live', live: true, webhookUrl: `https://hooks.acme.example/payments/razorpay/${liveAccount}` },
      { mode: 'test', live: true, webhookUrl: `https://hooks.acme.example/payments/razorpay/${rows.find((r) => r.mode === 'test')?.id ?? ''}` },
    ])
    // Another store's merchant sees none of it.
    // Another store's merchant sees none of it: no live flag, no connection, no webhook address.
    // Only its own default Cash on delivery (migration 0394) is live.
    expect((await merchant('{ gateways { provider live connections { mode webhookUrl } } }', 'other')).data?.['gateways']).toEqual([
      { provider: 'razorpay', live: false, connections: [] },
      { provider: 'cashfree', live: false, connections: [] },
      { provider: 'phonepe', live: false, connections: [] },
      { provider: 'cod', live: true, connections: [{ mode: 'live', webhookUrl: null }] },
      { provider: 'bank_transfer', live: false, connections: [] },
    ])
    // A support session never pastes keys or disconnects, read or write; nothing changes.
    for (const access of ['read', 'write'] as const) {
      expect((await merchant('mutation { connectGateway(provider: "razorpay", mode: LIVE, keys: { keyId: "rzp_live_zzzzzz", keySecret: "x", webhookSecret: "y" }) }', 'owner', access)).code).toBe('SUPPORT_SESSION')
      expect((await merchant('mutation { disconnectGateway(provider: "razorpay") }', 'owner', access)).code).toBe('SUPPORT_SESSION')
    }
    expect((await db.sql<{ public_key: string; status: string }[]>`select public_key, status from payment_provider_account where store_id = ${stores.india} and provider = 'razorpay' and mode = 'live'`)[0]).toEqual({ public_key: 'rzp_live_abcdef', status: 'live' })
    expect((await db.sql<{ action: string; reason: string }[]>`select action, reason from activity_log where store_id = ${stores.india} and action = 'payment_method.turned_on' order by occurred_at`).map((r) => r.reason)).toEqual(['live', 'test'])
  })

  it('offers each storefront the key set of its own mode', async () => {
    expect((await shop('{ paymentOptions { provider mode publicKey } }')).data?.['paymentOptions']).toEqual([{ provider: 'razorpay', mode: 'live', publicKey: 'rzp_live_abcdef' }, { provider: 'cod', mode: 'live', publicKey: null }])
    expect((await shop('{ paymentOptions { provider mode publicKey } }', null, preview)).data?.['paymentOptions']).toEqual([{ provider: 'razorpay', mode: 'test', publicKey: 'rzp_test_abcdef' }, { provider: 'cod', mode: 'test', publicKey: null }])
    // With both key sets, the preview's payment is made with the test keys.
    const token = await readyCart('phone: "+919845022113"', preview)
    const placed = (await shop('mutation { placeOrder(provider: "razorpay") { payment { providerRef publicKey mode } } }', token, preview)).data?.['placeOrder'] as { payment: { providerRef: string; publicKey: string; mode: string } }
    expect(placed.payment).toMatchObject({ publicKey: 'rzp_test_abcdef', mode: 'test' })
    expect(orders.get(placed.payment.providerRef)?.key).toBe('rzp_test_abcdef')
  })
})

describe('Paying through Razorpay', () => {
  it('makes a Razorpay order with the store’s live keys, and settles from the store’s own signed webhook', async () => {
    const token = await readyCart('phone: "+919845022113"')
    const placed = (await shop('mutation { placeOrder(provider: "razorpay") { orderId payment { providerRef publicKey } } }', token)).data?.['placeOrder'] as { orderId: string; payment: { providerRef: string; publicKey: string } }
    expect(placed.payment.publicKey).toBe('rzp_live_abcdef')
    const made = orders.get(placed.payment.providerRef)
    const total = Number((await db.sql<{ total: string }[]>`select total_amount::text as total from "order" where id = ${placed.orderId}`)[0]?.total)
    expect(made).toEqual({ amount: total, currency: 'INR', paid: false, key: 'rzp_live_abcdef' })
    const body = JSON.stringify({ event: 'order.paid', payload: { order: { entity: { id: placed.payment.providerRef } } } })
    const path = `/payments/razorpay/${liveAccount}`
    // Signed with another secret: refused. An unknown account answers the same, so addresses can't be probed.
    expect(await hook(path, body, await hmacHex('testhook', body))).toBe(400)
    expect(await hook(`/payments/razorpay/${crypto.randomUUID()}`, body, await hmacHex('livehook', body))).toBe(400)
    expect(await hook('/payments/razorpay/not-an-id', body, '')).toBe(404)
    // Another store's own account, correctly signed with its own secret, can't settle this store's payment.
    expect((await merchant('mutation { connectGateway(provider: "razorpay", mode: LIVE, keys: { keyId: "rzp_live_surat01", keySecret: "s2", webhookSecret: "surathook" }) }', 'other')).data?.['connectGateway']).toBe(true)
    const otherAccount = (await db.sql<{ id: string }[]>`select id from payment_provider_account where store_id = ${stores.other} and provider = 'razorpay'`)[0]?.id ?? ''
    orders.set(placed.payment.providerRef, { ...(made ?? { amount: 0, currency: 'INR', key: '' }), paid: true })
    expect(await hook(`/payments/razorpay/${otherAccount}`, body, await hmacHex('surathook', body))).toBe(200)
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${placed.orderId}`)[0]?.payment_state).toBe('pending')
    orders.set(placed.payment.providerRef, { ...(made ?? { amount: 0, currency: 'INR', key: '' }), paid: false })
    // Limited per account before anything is opened.
    hookAllowed = false
    expect(await hook(path, body, await hmacHex('livehook', body))).toBe(429)
    hookAllowed = true
    // A provider refusing its own check answers 400; a provider that can't be reached, 503 so it sends again.
    const failing = (error: Error) => ({ razorpay: { ...wiring().gateways.razorpay, available: () => true, start: async () => Promise.reject(error), outcome: async () => Promise.reject(error), webhook: async () => Promise.reject(error), refund: async () => Promise.reject(error) } })
    expect(await hook(path, body, '', failing(new PaymentRefused('400')))).toBe(400)
    expect(await hook(path, body, '', failing(new PaymentUnavailable('down')))).toBe(503)
    // Not paid yet: answered, nothing changes.
    expect(await hook(path, body, await hmacHex('livehook', body))).toBe(200)
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${placed.orderId}`)[0]?.payment_state).toBe('pending')
    orders.set(placed.payment.providerRef, { ...(made ?? { amount: 0, currency: 'INR', key: '' }), paid: true })
    expect(await hook(path, body, await hmacHex('livehook', body))).toBe(200)
    expect((await db.sql`select payment_state, stock_reserved from "order" where id = ${placed.orderId}`)[0]).toEqual({ payment_state: 'paid', stock_reserved: true })
    expect((await db.sql<{ actor_id: string }[]>`select actor_id from activity_log where action = 'order.paid' and target_id = ${placed.orderId}`)[0]?.actor_id).toBe('razorpay')
    // The provider's payment id is kept once, and a repeated webhook leaves it (#1858).
    const kept = async () => (await db.sql<{ provider_payment_id: string | null }[]>`select provider_payment_id from payment where order_id = ${placed.orderId}`)[0]?.provider_payment_id
    expect(await kept()).toBe('pay_1')
    expect(await hook(path, body, await hmacHex('livehook', body))).toBe(200)
    expect(await kept()).toBe('pay_1')
    // Its owner reads it on the Shop API with the order's own cart token; another shopper and a guest read nothing.
    const read = (cart: string | null) => shop(`{ order(id: "${placed.orderId}") { cardPayment { provider transactionId } } }`, cart)
    expect((await read(token)).data?.['order']).toEqual({ cardPayment: { provider: 'razorpay', transactionId: 'pay_1' } })
    expect((await read(await readyCart('phone: "+919845022114"'))).data?.['order']).toBeNull()
    expect((await read(null)).data?.['order']).toBeNull()
    // The merchant reads it on the Store API; another store's merchant reads no such order.
    const payments = `{ order(id: "${placed.orderId}") { payments { provider state transactionId } } }`
    expect((await merchant(payments, 'owner')).data?.['order']).toEqual({ payments: [{ provider: 'razorpay', state: 'captured', transactionId: 'pay_1' }] })
    expect((await merchant(payments, 'other')).data?.['order'] ?? null).toBeNull()
  })

  it('answers 405 to anything but a POST and 413 to a body past 256 KB, unread', async () => {
    const path = `/payments/razorpay/${liveAccount}`
    const found = paymentHookOf(path)
    if (!found) throw new Error('no hook')
    const deps = { sql: db.sql, activity: activityLog, gateways: wiring().gateways, secrets, now: () => new Date() }
    expect((await handlePaymentHook(new Request(`https://hooks.acme.example${path}`), found, deps, async () => true)).status).toBe(405)
    expect((await handlePaymentHook(new Request(`https://hooks.acme.example${path}`, { method: 'POST', body: 'x'.repeat(300 * 1024) }), found, deps, async () => true)).status).toBe(413)
  })

  it('holds a Razorpay payment of a different amount for the merchant, from its webhook', async () => {
    const token = await readyCart('phone: "+919845022113"')
    const placed = (await shop('mutation { placeOrder(provider: "razorpay") { orderId payment { providerRef } } }', token)).data?.['placeOrder'] as { orderId: string; payment: { providerRef: string } }
    const made = orders.get(placed.payment.providerRef)
    orders.set(placed.payment.providerRef, { ...(made ?? { amount: 0, currency: 'INR', key: '' }), amount: 1, paid: true })
    const body = JSON.stringify({ event: 'order.paid', payload: { order: { entity: { id: placed.payment.providerRef } } } })
    expect(await hook(`/payments/razorpay/${liveAccount}`, body, await hmacHex('livehook', body))).toBe(200)
    expect((await db.sql`select o.payment_state, p.state from "order" o join payment p on p.order_id = o.id where o.id = ${placed.orderId}`)[0]).toEqual({ payment_state: 'pending', state: 'mismatch' })
  })

  it('takes a Cashfree payment end to end: the order made with the shopper’s number, settled from its signed webhook', async () => {
    await merchant('mutation { connectGateway(provider: "cashfree", mode: LIVE, keys: { appId: "app1", secretKey: "cfs" }) }', 'owner')
    const token = await readyCart('phone: "+919845022113"')
    const placed = (await shop('mutation { placeOrder(provider: "cashfree") { orderId payment { providerRef sessionId } } }', token)).data?.['placeOrder'] as { orderId: string; payment: { providerRef: string; sessionId: string } }
    expect(placed.payment.sessionId).toBe(`session_${placed.payment.providerRef}`)
    const [account] = await db.sql<{ id: string }[]>`select id from payment_provider_account where store_id = ${stores.india} and provider = 'cashfree' and mode = 'live'`
    const order = cashfreeOrders.get(placed.payment.providerRef)
    if (order) order.paid = true
    const body = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: placed.payment.providerRef } } })
    const timestamp = String(Date.now())
    const path = `/payments/cashfree/${account?.id ?? ''}`
    const found = paymentHookOf(path)
    if (!found) throw new Error('no hook')
    const signed = (secret: string) => hmacBase64(secret, timestamp + body)
    const post = async (signature: string) =>
      (await handlePaymentHook(new Request(`https://hooks.acme.example${path}`, { method: 'POST', body, headers: { 'x-webhook-timestamp': timestamp, 'x-webhook-signature': signature } }), found, { sql: db.sql, activity: activityLog, gateways: wiring().gateways, secrets, now: () => new Date() }, async () => true)).status
    expect(await post(await signed('not-the-secret'))).toBe(400)
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${placed.orderId}`)[0]?.payment_state).toBe('pending')
    expect(await post(await signed('cfs'))).toBe(200)
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${placed.orderId}`)[0]?.payment_state).toBe('paid')
    expect((await db.sql<{ provider_payment_id: string | null }[]>`select provider_payment_id from payment where order_id = ${placed.orderId}`)[0]?.provider_payment_id).toBe('5123456')
  })

  it('lets a Cashfree order try again with the number it was placed with', async () => {
    const token = await readyCart('phone: "+919845022113"')
    const placed = (await shop('mutation { placeOrder(provider: "cashfree") { orderId payment { providerRef } } }', token)).data?.['placeOrder'] as { orderId: string; payment: { providerRef: string } }
    const again = await shop(`mutation { payOrder(orderId: "${placed.orderId}") { providerRef sessionId } }`, token)
    expect(again.code).toBeUndefined()
    const second = (again.data?.['payOrder'] as { providerRef: string }).providerRef
    expect(second).not.toBe(placed.payment.providerRef)
    // The attempt it replaces is terminated at Cashfree, so only the new one can be paid.
    expect(cashfreeOrders.get(placed.payment.providerRef)?.terminated).toBe(true)
    expect(cashfreeOrders.get(second)?.terminated).toBeUndefined()

    // Left unpaid, the order goes only once Cashfree can no longer take the money for it.
    const due = new Date(Date.now() + 31 * 60_000)
    await releaseUnpaidOrders({ sql: db.sql, activity: activityLog, gateways: wiring().gateways, secrets, now: () => due }, due)
    expect(cashfreeOrders.get(second)?.terminated).toBe(true)
    expect((await db.sql`select state, cancel_reason from "order" where id = ${placed.orderId}`)[0]).toEqual({ state: 'cancelled', cancel_reason: 'unpaid' })
  })

  it('tells checkout how long is left to pay: 30 minutes at first, and only the rest on a retry', async () => {
    const token = await readyCart('phone: "+919845022113"')
    const placed = (await shop('mutation { placeOrder(provider: "razorpay") { orderId payment { payWithinSeconds } } }', token)).data?.['placeOrder'] as { orderId: string; payment: { payWithinSeconds: number } }
    expect(placed.payment.payWithinSeconds).toBeGreaterThan(1740)
    expect(placed.payment.payWithinSeconds).toBeLessThanOrEqual(1800)
    await db.sql`update "order" set payment_due_by = now() + interval '10 minutes' where id = ${placed.orderId}`
    const again = (await shop(`mutation { payOrder(orderId: "${placed.orderId}") { payWithinSeconds } }`, token)).data?.['payOrder'] as { payWithinSeconds: number }
    expect(again.payWithinSeconds).toBeGreaterThan(540)
    expect(again.payWithinSeconds).toBeLessThanOrEqual(600)
  })

  it('asks for a mobile number before Cashfree, which needs one', async () => {
    expect((await merchant('mutation { connectGateway(provider: "cashfree", mode: LIVE, keys: { appId: "app1", secretKey: "cfs" }) }', 'owner')).data?.['connectGateway']).toBe(true)
    const token = await readyCart('email: "asha@example.com"')
    expect((await shop('mutation { placeOrder(provider: "cashfree") { orderId } }', token)).code).toBe('PHONE_REQUIRED')
    // Nothing was placed: the cart is still there to add a number to.
    expect((await shop('{ cart { id } }', token)).data?.['cart']).not.toBeNull()
  })

  it('answers the app’s Razorpay, Cashfree and PhonePe sheets what each SDK takes, at the amount the website charges, and pays nothing', async () => {
    const app = 'app: { scheme: "acmeshop" }'
    const totalOf = async (id: string) => (await db.sql<{ total: string }[]>`select total_amount::text as total from "order" where id = ${id}`)[0]?.total
    const stateOf = async (id: string) => (await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state
    type Placed = { orderId: string; total: { amount: string }; payment: { providerRef: string; publicKey: string | null; sessionId: string | null; mode: string; amount: { amount: string; currency: string }; providerOrderId: string | null; token: string | null; redirectUrl: string | null } }
    const place = async (provider: string, extra = '') =>
      (await shop(`mutation { placeOrder(provider: "${provider}"${extra}) { orderId total { amount } payment { providerRef publicKey sessionId mode amount { amount currency } providerOrderId token redirectUrl } } }`, await readyCart('phone: "+919845022113"'))).data?.['placeOrder'] as Placed

    const web = await place('razorpay')
    const razor = await place('razorpay', `, ${app}`)
    expect(razor.payment).toMatchObject({ providerRef: expect.stringMatching(/^order_T/), publicKey: 'rzp_live_abcdef', mode: 'live', amount: { amount: await totalOf(razor.orderId), currency: 'INR' } })
    expect(razor.payment.amount).toEqual(web.payment.amount)
    expect(orders.get(razor.payment.providerRef)).toMatchObject({ amount: Number(await totalOf(razor.orderId)), currency: 'INR' })

    await merchant('mutation { connectGateway(provider: "cashfree", mode: LIVE, keys: { appId: "app1", secretKey: "cfs" }) }', 'owner')
    const cashfree = await place('cashfree', `, ${app}`)
    expect(cashfree.payment).toMatchObject({ sessionId: `session_${cashfree.payment.providerRef}`, mode: 'live', amount: { amount: await totalOf(cashfree.orderId), currency: 'INR' } })

    const phonepeKeys = 'clientId: "cid", clientSecret: "pp_client_secret", clientVersion: "1", webhookUsername: "user", webhookPassword: "pp_hook_pass"'
    expect((await merchant(`mutation { connectGateway(provider: "phonepe", mode: LIVE, keys: { ${phonepeKeys} }) }`, 'owner')).data?.['connectGateway']).toBe(true)
    // No merchant id saved: the website's page still works, the app's sheet can't be taken.
    expect((await place('phonepe')).payment.redirectUrl).toBe('https://mercury.phonepe.com/pay/x')
    expect((await shop(`mutation { placeOrder(provider: "phonepe", ${app}) { orderId } }`, await readyCart('phone: "+919845022113"'))).code).toBe('METHOD_UNAVAILABLE')
    expect(phonepeSdkOrders).toHaveLength(0)
    expect((await merchant(`mutation { connectGateway(provider: "phonepe", mode: LIVE, keys: { ${phonepeKeys}, merchantId: "bad id" }) }`, 'owner')).code).toBe('INVALID_KEYS')
    expect((await merchant(`mutation { connectGateway(provider: "phonepe", mode: LIVE, keys: { ${phonepeKeys}, merchantId: "M2306160483220675579140" }) }`, 'owner')).data?.['connectGateway']).toBe(true)
    const phonepe = await place('phonepe', `, ${app}`)
    expect(phonepe.payment).toMatchObject({ publicKey: 'M2306160483220675579140', providerOrderId: 'OMO_SDK1', token: 'sdk_order_token', redirectUrl: null, amount: { amount: await totalOf(phonepe.orderId), currency: 'INR' } })
    expect(phonepeSdkOrders[0]).toMatchObject({ merchantOrderId: phonepe.payment.providerRef, amount: Number(await totalOf(phonepe.orderId)), paymentFlow: { type: 'PG' } })
    // The same cart is the same amount on the app as on the website.
    expect(phonepe.total.amount).toBe(web.total.amount)

    // Only public values reach the app, and none of the orders is paid until the provider's webhook says so.
    for (const placed of [razor, cashfree, phonepe]) {
      expect(JSON.stringify(placed)).not.toMatch(/pp_client_secret|pp_hook_pass|livesecret|livehook|cfs|pp_token/)
      expect(await stateOf(placed.orderId)).toBe('pending')
    }
  })

  it('forgets the keys on Disconnect, so the old address no longer settles anything', async () => {
    expect((await merchant('mutation { disconnectGateway(provider: "razorpay") }', 'owner')).data?.['disconnectGateway']).toBe(true)
    expect(await db.sql`select mode, status, credentials_enc, public_key from payment_provider_account where store_id = ${stores.india} and provider = 'razorpay' order by mode`).toEqual([
      { mode: 'live', status: 'off', credentials_enc: null, public_key: null },
      { mode: 'test', status: 'off', credentials_enc: null, public_key: null },
    ])
    const body = JSON.stringify({ event: 'order.paid', payload: { order: { entity: { id: 'order_T1' } } } })
    expect(await hook(`/payments/razorpay/${liveAccount}`, body, await hmacHex('livehook', body))).toBe(400)
  })

  it('shows a provider with test keys only as not live, and a disconnected one with no connections', async () => {
    const razor = async () => ((await merchant('{ gateways { provider live connections { mode live } } }', 'owner')).data?.['gateways'] as { provider: string; live: boolean; connections: unknown[] }[]).find((g) => g.provider === 'razorpay')
    expect(await razor()).toEqual({ provider: 'razorpay', live: false, connections: [] })
    expect((await merchant('mutation { connectGateway(provider: "razorpay", mode: TEST, keys: { keyId: "rzp_test_abcdef", keySecret: "testsecret", webhookSecret: "testhook" }) }', 'owner')).data?.['connectGateway']).toBe(true)
    expect(await razor()).toEqual({ provider: 'razorpay', live: false, connections: [{ mode: 'test', live: true }] })
  })

  it('pays a live storefront’s real order with the test keys when the store has no live ones', async () => {
    expect((await shop('{ paymentOptions { provider mode publicKey } }')).data?.['paymentOptions']).toContainEqual({ provider: 'razorpay', mode: 'test', publicKey: 'rzp_test_abcdef' })
    const token = await readyCart('phone: "+919845022113"')
    const placed = (await shop('mutation { placeOrder(provider: "razorpay") { orderId payment { providerRef publicKey mode } } }', token)).data?.['placeOrder'] as { orderId: string; payment: { providerRef: string; publicKey: string; mode: string } }
    expect(placed.payment).toMatchObject({ publicKey: 'rzp_test_abcdef', mode: 'test' })
    expect(orders.get(placed.payment.providerRef)?.key).toBe('rzp_test_abcdef')
    expect((await db.sql<{ mode: string }[]>`select mode from payment where order_id = ${placed.orderId}`)[0]?.mode).toBe('live')
    // The live order's payment is settled from the test account's own webhook, read with the test key.
    const testAccount = (await db.sql<{ id: string }[]>`select id from payment_provider_account where store_id = ${stores.india} and provider = 'razorpay' and mode = 'test'`)[0]?.id ?? ''
    const made = orders.get(placed.payment.providerRef)
    if (made) made.paid = true
    const body = JSON.stringify({ event: 'order.paid', payload: { order: { entity: { id: placed.payment.providerRef } } } })
    expect(await hook(`/payments/razorpay/${testAccount}`, body, await hmacHex('testhook', body))).toBe(200)
    expect(readWith.get(placed.payment.providerRef)).toBe('rzp_test_abcdef')
    expect((await db.sql`select payment_state, stock_reserved from "order" where id = ${placed.orderId}`)[0]).toEqual({ payment_state: 'paid', stock_reserved: true })
  })

  it('opens pasted keys in their own mode for a payment of either mode, and Stripe in the payment’s', async () => {
    // Settling, cancelling and refunding all open the payment's account this way (checkout/payments.ts, orders/refunds.ts).
    const testRow = await withSystemScope(db.sql, async (tx) => (await tx<GatewayAccountRow[]>`select id, provider, mode, external_account_id, credentials_enc, public_key from payment_provider_account where store_id = ${stores.india} and provider = 'razorpay' and mode = 'test'`)[0])
    if (!testRow) throw new Error('no test keys')
    expect(await openAccount(testRow, 'live', secrets)).toMatchObject({ mode: 'test', credentials: { keyId: 'rzp_test_abcdef' } })
    const stripeRow: GatewayAccountRow = { id: 'x', provider: 'stripe', mode: 'live', external_account_id: 'acct_1', credentials_enc: null, public_key: null }
    expect(await openAccount(stripeRow, 'test', secrets)).toMatchObject({ mode: 'test', externalAccountId: 'acct_1' })
  })

  it('never takes a preview’s test order with live keys', async () => {
    const offered = (await shop('{ paymentOptions { provider mode } }', null, preview)).data?.['paymentOptions'] as { provider: string; mode: string }[]
    expect(offered.map((o) => o.provider)).not.toContain('cashfree')
    expect(offered.every((o) => o.mode === 'test')).toBe(true)
    const token = await readyCart('phone: "+919845022113"', preview)
    expect((await shop('mutation { placeOrder(provider: "cashfree") { orderId } }', token, preview)).code).toBe('METHOD_UNAVAILABLE')
  })
})

describe('a payment link an agent hands on, by each provider (docs/api/AGENTS.md §4)', () => {
  const accountOf = async (provider: string) => (await db.sql<{ id: string }[]>`select id from payment_provider_account where store_id = ${stores.india} and provider = ${provider} and mode = 'live'`)[0]?.id ?? ''
  const placeLink = async (provider: string) => {
    const token = await readyCart('phone: "+919845022113"')
    return (await shop(`mutation { placeOrder(provider: "${provider}", paymentLink: true) { orderId payment { providerRef paymentUrl } } }`, token)).data?.['placeOrder'] as { orderId: string; payment: { providerRef: string; paymentUrl: string } }
  }
  const post = async (provider: 'razorpay' | 'cashfree' | 'phonepe', body: string, headers: Record<string, string>) => {
    const path = `/payments/${provider}/${await accountOf(provider)}`
    const found = paymentHookOf(path)
    if (!found) throw new Error('no hook')
    return (await handlePaymentHook(new Request(`https://hooks.acme.example${path}`, { method: 'POST', body, headers }), found, { sql: db.sql, activity: activityLog, gateways: wiring().gateways, secrets, now: () => new Date() }, async () => true)).status
  }
  const paymentState = async (id: string) => (await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state
  const attemptOf = async (id: string) => (await db.sql<{ id: string }[]>`select id from payment where order_id = ${id}`)[0]?.id ?? ''
  const pay = (ref: string) => links.set(ref, { amount: links.get(ref)?.amount ?? 0, paid: true })

  beforeAll(async () => {
    await db.sql`update stock_level set on_hand = on_hand + 20 where version_id = ${kurta}`
    for (const [provider, keys] of [
      ['razorpay', 'keyId: "rzp_live_abcdef", keySecret: "s1", webhookSecret: "livehook"'],
      ['cashfree', 'appId: "app1", secretKey: "cfs"'],
      ['phonepe', 'clientId: "cid", clientSecret: "pp_client_secret", clientVersion: "1", webhookUsername: "user", webhookPassword: "pp_hook_pass"'],
    ]) expect((await merchant(`mutation { connectGateway(provider: "${provider}", mode: LIVE, keys: { ${keys} }) }`, 'owner')).data?.['connectGateway']).toBe(true)
  })

  it('settles a paid Razorpay link from the ordinary payment event, which names an order we never made', async () => {
    for (const event of ['payment.captured', 'order.paid', 'payment_link.paid']) {
      const placed = await placeLink('razorpay')
      const ref = placed.payment.providerRef
      expect(placed.payment.paymentUrl).toBe(`https://rzp.io/i/${ref}`)
      const attempt = await attemptOf(placed.orderId)
      const theirs = ref.replace('plink_', 'order_')
      const payment = { entity: { id: 'pay_1', order_id: theirs, notes: { df_order_id: placed.orderId, df_payment_id: attempt } } }
      const order = { entity: { id: theirs, receipt: `df_${attempt.replaceAll('-', '')}` } }
      const body = JSON.stringify({ event, payload: event === 'payment.captured' ? { payment } : event === 'order.paid' ? { order, payment } : { payment_link: { entity: { id: ref } }, order, payment } })
      const signature = await hmacHex('livehook', body)
      // The event only says where to look: until Razorpay itself says paid, nothing changes.
      expect(await post('razorpay', body, { 'x-razorpay-signature': signature })).toBe(200)
      expect({ event, state: await paymentState(placed.orderId) }).toEqual({ event, state: 'pending' })
      pay(ref)
      orders.set(theirs, { amount: links.get(ref)?.amount ?? 0, currency: 'INR', paid: true, key: 'rzp_live_abcdef' })
      expect(await post('razorpay', body, { 'x-razorpay-signature': signature })).toBe(200)
      expect({ event, state: await paymentState(placed.orderId) }).toEqual({ event, state: 'paid' })
    }
  })

  it('never settles one store’s Razorpay link through another store’s account', async () => {
    const placed = await placeLink('razorpay')
    const ref = placed.payment.providerRef
    const theirs = ref.replace('plink_', 'order_')
    pay(ref)
    orders.set(theirs, { amount: links.get(ref)?.amount ?? 0, currency: 'INR', paid: true, key: 'rzp_live_abcdef' })
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { order_id: theirs, notes: { df_payment_id: await attemptOf(placed.orderId) } } } } })
    const other = (await db.sql<{ id: string }[]>`select id from payment_provider_account where store_id = ${stores.other} and provider = 'razorpay'`)[0]?.id ?? ''
    expect(await hook(`/payments/razorpay/${other}`, body, await hmacHex('surathook', body))).toBe(200)
    expect(await paymentState(placed.orderId)).toBe('pending')
  })

  it('settles a paid Cashfree link from its signed link event', async () => {
    const placed = await placeLink('cashfree')
    const ref = placed.payment.providerRef
    expect(placed.payment.paymentUrl).toBe(`https://payments.cashfree.com/links/${ref}`)
    pay(ref)
    const body = JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: ref, link_status: 'PAID' } })
    const timestamp = String(Date.now())
    expect(await post('cashfree', body, { 'x-webhook-timestamp': timestamp, 'x-webhook-signature': await hmacBase64('cfs', timestamp + body) })).toBe(200)
    expect(await paymentState(placed.orderId)).toBe('paid')
  })

  it('settles a paid PhonePe page from its signed event', async () => {
    const placed = await placeLink('phonepe')
    const ref = placed.payment.providerRef
    expect(placed.payment.paymentUrl).toBe('https://mercury.phonepe.com/pay/x')
    const total = Number((await db.sql<{ total: string }[]>`select total_amount::text as total from "order" where id = ${placed.orderId}`)[0]?.total)
    links.set(ref, { amount: total, paid: true })
    const body = JSON.stringify({ event: 'checkout.order.completed', payload: { merchantOrderId: ref, state: 'COMPLETED' } })
    expect(await post('phonepe', body, { authorization: await sha256Hex('user:pp_hook_pass') })).toBe(200)
    expect(await paymentState(placed.orderId)).toBe('paid')
  })
})
