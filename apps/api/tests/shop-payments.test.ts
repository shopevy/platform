import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { hashSessionId } from '#auth/session'
import { resolveShopper } from '#auth/shopCaller'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { PaymentRefused, PaymentUnavailable, type OAuthConnect, type PaymentGateway, type PaymentOutcome, type PaymentRequest } from '#core/payments'
import type { TenantContext } from '#core/tenancy'
import { withScope, withSystemScope } from '#db/scoped/index'
import { endShopperSessions } from '#db/scoped/shopper'
import { applyOutcome, releaseUnpaidOrders, settleOrder, type PaymentWiring, type SettleDeps } from '#engine/modules/checkout/index'
import { handleStripeHook } from '#hooks/stripe'
import { handleAgentRequest } from '#apis/mcp/server'
import { crossStoreTools } from '#apis/mcp/crossStore'
import { handleFeed } from '#apis/shop/feeds'
import { deleteExpiredAgentAuth, insertAgentClient, forgetRegisteredFrom, insertAgentGrant, insertAgentToken, revokeAgentToken, selectAgentClient, takeAgentGrant } from '#db/scoped/agentAuth'
import { resolveAgentBearer } from '#auth/agentAuth'
import { handleStripeConnectCallback } from '#hooks/stripeConnect'
import { signPayload, type StripeApi } from '#integrations/stripe/index'
import { activityLog } from '#saas/activity/index'
import { prepareEmail } from '#saas/email/compose'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #309 (SAPI 10), part 2: card payments on the merchant's connected Stripe account (THIRD-PARTY-ACCESS §3.1): Connect
// Stripe through the hooks host, a payment started before the order is placed, settled from the webhook, the shopper's
// return or the sweep, stock held when paid, test mode on preview storefronts, and Stripe Tax on US carts.

let db: TestDatabase
let t: Tenants
const stores = { us: '', other: '' }
const live = 'columbus.shop.example'
// Its preview host, {slug}-preview.<SHOP_DOMAIN> (storefront PREVIEW.md §2 step 5).
let preview = ''
const previewDomain = 'shop.example'
let mug = ''
const cookies: Record<'owner' | 'staff' | 'other', string> = { owner: '', staff: '', other: '' }
const people = { owner: '', staff: '' }

// A stand-in for Stripe that answers what the test says the payment's outcome is.
const outcomes = new Map<string, PaymentOutcome>()
const started: PaymentRequest[] = []
let unavailable = false
let refused = false
// Set to the outcome Stripe has when it refuses a cancel because the intent was paid meanwhile.
let paidBeforeCancel: PaymentOutcome | null = null
const cancelled: string[] = []
let stillProcessing = false
// What happens elsewhere while the payment is being started, after the cart was priced and before the order is written.
let whileStarting: (() => Promise<unknown>) | null = null
const linked: (PaymentRequest & { title: string; expiresAt: Date })[] = []
const stripe: PaymentGateway = {
  available: () => true,
  link: async (_, request) => {
    linked.push(request)
    const ref = `cs_test_link${linked.length}`
    outcomes.set(ref, { state: 'pending' })
    return { providerRef: ref, url: `https://checkout.stripe.com/c/pay/${ref}` }
  },
  start: async (account, request) => {
    started.push(request)
    const ref = `pi_test${started.length}`
    await whileStarting?.()
    outcomes.set(ref, { state: 'pending' })
    return { providerRef: ref, publicKey: account.mode === 'test' ? 'pk_test_platform' : 'pk_live_platform', accountId: account.externalAccountId, clientSecret: `${ref}_secret_x`, sessionId: null, redirectUrl: null, ...(request.app?.shopperId ? { customerId: 'cus_app', ephemeralKeySecret: 'ek_test_x' } : {}) }
  },
  outcome: async (_, ref) => {
    if (unavailable) throw new PaymentUnavailable('down')
    if (refused) throw new PaymentRefused('no connected account')
    return outcomes.get(ref) ?? { state: 'failed' }
  },
  refund: async (_, ref, request) => ({ providerRef: `re_${request.refundId.replaceAll('-', '')}`, state: ref ? 'done' : 'failed' }),
  cancel: async (_, ref) => {
    // Stripe won't cancel an intent still processing (a bank debit): refused, and it stays pending.
    if (stillProcessing) throw new PaymentRefused('payment_intent_unexpected_state')
    // Nor close a page that has already expired.
    if (outcomes.get(ref)?.state === 'failed') throw new PaymentRefused('session_expired')
    if (paidBeforeCancel) {
      outcomes.set(ref, paidBeforeCancel)
      throw new PaymentRefused('payment_intent_unexpected_state')
    }
    cancelled.push(ref)
  },
}
const deauthorized: string[] = []
const connect: OAuthConnect = {
  authorizeUrl: (state) => `https://connect.stripe.com/oauth/authorize?state=${state}`,
  exchange: async (code) => {
    if (code === 'used') throw new Error('invalid_grant')
    return { accountId: 'acct_columbus', livemode: false }
  },
  deauthorize: async (id) => {
    deauthorized.push(id)
  },
}
let taxAsked: { shipping?: bigint | null; accountId: string } | null = null
let taxDown = false
const wiring: PaymentWiring = {
  gateways: { stripe },
  stripeConnect: connect,
  stripeTax: () => async (request) => {
    taxAsked = request
    if (taxDown) throw new Error('Stripe answered 503')
    return { total: 260n + (request.shipping ? 60n : 0n), lines: request.lines.map((l) => ({ reference: l.reference, amount: 260n })), shipping: request.shipping ? 60n : 0n }
  },
  webhookUrl: (provider, id) => `https://hooks.acme.example/payments/${provider}/${id}`,
}
const settleDeps = (at = new Date()): SettleDeps => ({ sql: db.sql, activity: activityLog, gateways: wiring.gateways, secrets: null, now: () => at })

const store = async (name: string, code: string) =>
  (await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, ${name}, ${code}, 'US', 'USD', 'active') returning id`)[0]?.id ?? ''

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  stores.us = await store('Columbus', 'columbus')
  preview = `${(await db.sql<{ k: string }[]>`select slug as k from store where id = ${stores.us}`)[0]?.k ?? ''}-preview.${previewDomain}`
  stores.other = await store('Dayton', 'dayton')
  await db.sql`update store set address = '{"region": "OH"}'::jsonb where id = ${stores.us}`
  const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${stores.us}, 'Mug', 'mug', 'visible') returning id`
  mug = (await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${stores.us}, ${p?.id ?? ''}, 'M1', 0, true) returning id`)[0]?.id ?? ''
  await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${mug}, ${stores.us}, 'USD', 2000)`
  await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) select ${mug}, w.id, ${stores.us}, 100 from warehouse w where w.store_id = ${stores.us} and w.is_default`
  await db.sql`insert into store_shipping (store_id, flat_enabled, flat_amount, pickup_enabled, pickup_hours, currency, area_mode, saved_at, revision)
    values (${stores.us}, true, 799, false, null, 'USD', 'everywhere', now(), 1)
    on conflict (store_id) do update set flat_enabled = excluded.flat_enabled, flat_amount = excluded.flat_amount, pickup_enabled = excluded.pickup_enabled, pickup_hours = excluded.pickup_hours, currency = excluded.currency, area_mode = excluded.area_mode, saved_at = excluded.saved_at, revision = excluded.revision`
  const person = async (storeId: string, email: string, role: string) => {
    const [u] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, ${email}, 'P', 'active') returning id`
    await db.sql`insert into membership (user_id, store_id, role_key, status) values (${u?.id ?? ''}, ${storeId}, ${role}, 'active')`
    return { id: u?.id ?? '', cookie: await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: u?.id ?? '', partnerId: t.partnerA }, new Date())) }
  }
  const owner = await person(stores.us, 'owner@columbus.example', 'owner')
  const staff = await person(stores.us, 'staff@columbus.example', 'staff')
  cookies.owner = owner.cookie
  cookies.staff = staff.cookie
  people.owner = owner.id
  people.staff = staff.id
  cookies.other = (await person(stores.other, 'owner@dayton.example', 'owner')).cookie
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const shop = async (source: string, cart: string | null = null, host = live, session: string | null = null) => {
  const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers: { ...(cart ? { 'x-shop-cart': cart } : {}), ...(session ? { 'x-shop-session': session } : {}) } }), host, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${host}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: null }, couriers: null, payments: wiring, secrets: null, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const merchant = async (source: string, who: keyof typeof cookies, support?: 'read' | 'write') => {
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const headers = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: who === 'other' ? stores.other : stores.us }
  const resolved = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, new Date(), activityLog, facts)
  const standing = support && resolved.kind === 'acting'
    ? { ...resolved, caller: { ...resolved.caller, context: { ...resolved.caller.context, caller: { kind: 'support' as const, supportSessionId: crypto.randomUUID(), partnerUserId: crypto.randomUUID(), access: support } } } }
    : resolved
  const contextValue: StoreContext = { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, payments: wiring, host: 'store.acme.example', now: () => new Date() }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const callback = (query: string) => handleStripeConnectCallback(new Request(`https://hooks.acme.example/stripe/connect/callback?${query}`), { sql: db.sql, connect, activity: activityLog, now: () => new Date() })

const readyCart = async (quantity: number, host = live) => {
  const token = ((await shop(`mutation { addToCart(versionId: "${mug}", quantity: ${quantity}) { cartToken } }`, null, host)).data?.['addToCart'] as { cartToken: string }).cartToken
  await shop('mutation { setCartContact(email: "sam@example.com") { cart { id } } }', token, host)
  await shop('mutation { setShippingAddress(address: { name: "Sam", line1: "1 High St", city: "New York", region: "NY", postalCode: "10001", country: "US", phone: "+919800000000" }) { cart { id } } }', token, host)
  await shop('mutation { setShippingOption(option: "flat") { cart { id } } }', token, host)
  await shop('mutation { checkout { id } }', token, host)
  return token
}
type Placed = { orderId: string; payment: { providerRef: string; publicKey: string; accountId: string; clientSecret: string } | null }
const placeStripe = async (token: string, host = live) => {
  const placed = await shop('mutation { placeOrder(provider: "stripe") { orderId payment { providerRef publicKey accountId clientSecret } } }', token, host)
  return { ...placed, placed: placed.data?.['placeOrder'] as Placed | undefined }
}
const totalOf = async (orderId: string) => BigInt((await db.sql<{ total: string }[]>`select total_amount::text as total from "order" where id = ${orderId}`)[0]?.total ?? '0')
const reserved = async () => (await db.sql<{ reserved: number }[]>`select reserved from stock_level where version_id = ${mug}`)[0]?.reserved
const actions = async (orderId: string) => (await db.sql<{ action: string; actor_kind: string }[]>`select action, actor_kind from activity_log where target_id = ${orderId} order by occurred_at, id`).map((r) => `${r.action}:${r.actor_kind}`)

const updates = (orderId: string) => db.sql<{ event: string }[]>`select payload ->> 'event' as event from outbox where kind = 'order.notify' and payload ->> 'orderId' = ${orderId}`

describe('Connect Stripe', () => {
  it('lets a store in the UAE connect Stripe and take a transfer, and one in a country we don’t serve neither (#2165)', async () => {
    const inCountry = (country: string) => db.sql`update store set country = ${country} where id = ${stores.other}`
    const offered = async () => ((await merchant('{ gateways { provider } }', 'other')).data?.['gateways'] as { provider: string }[]).map((g) => g.provider)
    const transfer = () => merchant('mutation { connectGateway(provider: "bank_transfer", bankDetails: "IBAN AE00") }', 'other')
    try {
      await inCountry('GB')
      expect(await offered()).toEqual([])
      expect((await merchant('mutation { connectStripe }', 'other')).code).toBe('METHOD_UNAVAILABLE')
      expect((await transfer()).code).toBe('METHOD_UNAVAILABLE')
      await inCountry('AE')
      expect(await offered()).toEqual(['stripe', 'bank_transfer'])
      expect(String((await merchant('mutation { connectStripe }', 'other')).data?.['connectStripe'])).toMatch(/^https:\/\/connect\.stripe\.com\//)
      expect((await transfer()).data?.['connectGateway']).toBe(true)
    } finally {
      await inCountry('US')
      await db.sql`delete from payment_provider_account where store_id = ${stores.other}`
      await db.sql`delete from payment_connect where store_id = ${stores.other}`
    }
  })

  it('lists the US gateways, and lets only the Owner start; Stripe returns to the hooks host and the starter finishes', async () => {
    expect(((await merchant('{ gateways { provider kind live connectable } }', 'owner')).data?.['gateways'] as unknown[])).toEqual([
      { provider: 'stripe', kind: 'gateway', live: false, connectable: true },
      { provider: 'paypal', kind: 'gateway', live: false, connectable: false },
      { provider: 'bank_transfer', kind: 'other', live: false, connectable: true },
    ])
    expect((await merchant('mutation { connectStripe }', 'staff')).code).toBe('FORBIDDEN')
    const url = new URL((await merchant('mutation { connectStripe }', 'owner')).data?.['connectStripe'] as string)
    const state = url.searchParams.get('state') ?? ''
    expect(state).toMatch(/^[0-9a-f]{64}$/)
    // Nothing of the state itself is kept, only its hash.
    expect(await db.sql`select 1 from payment_connect where state_hash = ${state}`).toHaveLength(0)
    const back = await callback(`state=${state}&code=ac_good`)
    const to = new URL(back.headers.get('location') ?? '')
    expect(`${to.host}${to.pathname}`).toBe('store.acme.example/settings/payments')
    const key = to.searchParams.get('key') ?? ''
    expect(to.searchParams.get('stripe')).toBe('finish')
    // The state is spent; the key works for the person who started, in this store, once.
    expect((await callback(`state=${state}&code=ac_good`)).status).toBe(400)
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'other')).code).toBe('EXPIRED')
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'owner')).data?.['finishStripeConnect']).toBe(true)
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'owner')).code).toBe('EXPIRED')
    expect(await db.sql`select provider, external_account_id, status from payment_provider_account where store_id = ${stores.us}`).toEqual([{ provider: 'stripe', external_account_id: 'acct_columbus', status: 'live' }])
    expect((await db.sql<{ action: string }[]>`select action from activity_log where store_id = ${stores.us} and action like 'payment_method.connect%' order by occurred_at`).map((r) => r.action)).toEqual([
      'payment_method.connect_started',
      'payment_method.connect_approved',
      'payment_method.connected',
    ])
  })

  it('refuses Connect Stripe to a support session and to Staff, and a key past its 10 minutes', async () => {
    expect((await merchant('mutation { connectStripe }', 'owner', 'write')).code).toBe('SUPPORT_SESSION')
    const state = new URL((await merchant('mutation { connectStripe }', 'owner')).data?.['connectStripe'] as string).searchParams.get('state') ?? ''
    const key = new URL((await callback(`state=${state}&code=ac_late`)).headers.get('location') ?? '').searchParams.get('key') ?? ''
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'owner', 'write')).code).toBe('SUPPORT_SESSION')
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'staff')).code).toBe('FORBIDDEN')
    expect((await merchant('mutation { disconnectGateway(provider: "stripe") }', 'staff')).code).toBe('FORBIDDEN')
    await db.sql`update payment_connect set expires_at = now() - interval '1 second' where store_id = ${stores.us}`
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'owner')).code).toBe('EXPIRED')
    // A start not answered within its 30 minutes is refused at the callback.
    const stale = new URL((await merchant('mutation { connectStripe }', 'owner')).data?.['connectStripe'] as string).searchParams.get('state') ?? ''
    await db.sql`update payment_connect set expires_at = now() - interval '1 second' where store_id = ${stores.us}`
    expect((await callback(`state=${stale}&code=ac_x`)).status).toBe(400)
  })

  it('sends the merchant back when they cancel on Stripe or the code fails, and refuses an unknown state', async () => {
    const start = async () => new URL((await merchant('mutation { connectStripe }', 'owner')).data?.['connectStripe'] as string).searchParams.get('state') ?? ''
    expect(new URL((await callback(`state=${await start()}&error=access_denied`)).headers.get('location') ?? '').searchParams.get('stripe')).toBe('cancelled')
    expect(new URL((await callback(`state=${await start()}&code=used`)).headers.get('location') ?? '').searchParams.get('stripe')).toBe('failed')
    expect((await callback(`state=${'a'.repeat(64)}&code=x`)).status).toBe(400)
    expect((await callback('state=nope')).status).toBe(400)
    // The connected account is untouched by the attempts that failed.
    expect((await db.sql<{ status: string }[]>`select status from payment_provider_account where store_id = ${stores.us} and provider = 'stripe'`)[0]?.status).toBe('live')
  })

  it('connects one Stripe account to one store only', async () => {
    const url = new URL((await merchant('mutation { connectStripe }', 'other')).data?.['connectStripe'] as string)
    const key = new URL((await callback(`state=${url.searchParams.get('state') ?? ''}&code=ac_same`)).headers.get('location') ?? '').searchParams.get('key') ?? ''
    expect((await merchant(`mutation { finishStripeConnect(key: "${key}") }`, 'other')).code).toBe('ACCOUNT_IN_USE')
    expect(await db.sql`select 1 from payment_provider_account where store_id = ${stores.other} and provider = 'stripe'`).toHaveLength(0)
  })

  it('keeps Connect Stripe away from other stores’ tables and callers', async () => {
    const caller = (storeId: string): TenantContext => ({ caller: { kind: 'person', userId: 'u', sessionId: 's' }, partnerId: t.partnerA, storeId, sellerScope: { kind: 'all' }, subscription: 'active' })
    await expect(withScope(db.sql, caller(stores.us), (tx) => tx`select 1 from payment_connect`)).rejects.toThrow(/permission denied/)
    // A merchant reads its own account id; another store's merchant reads none of it.
    expect(await withScope(db.sql, caller(stores.other), (tx) => tx`select external_account_id from payment_provider_account`)).toHaveLength(0)
    await expect(withScope(db.sql, caller(stores.us), (tx) => tx`update payment_provider_account set external_account_id = 'acct_x'`)).rejects.toThrow(/permission denied/)
  })
})

describe('Paying by card', () => {
  let paid = ''

  it('offers Stripe live on the shop and in test mode on the preview, with the platform’s key for that mode', async () => {
    expect((await shop('{ paymentOptions { provider kind mode } }')).data?.['paymentOptions']).toEqual([{ provider: 'stripe', kind: 'card', mode: 'live' }])
    expect((await shop('{ paymentOptions { provider mode } }', null, preview)).data?.['paymentOptions']).toEqual([{ provider: 'stripe', mode: 'test' }])
  })

  it('taxes a US cart with Stripe Tax on the store’s account, delivery included, and says so when Stripe can’t answer', async () => {
    const token = await readyCart(1)
    const cart = (await shop('{ cart { tax { amount { amount } } total { amount } problems } }', token)).data?.['cart'] as { tax: { amount: { amount: string } }; total: { amount: string }; problems: string[] }
    expect(taxAsked).toMatchObject({ accountId: 'acct_columbus', shipping: 799n })
    expect(cart.tax.amount.amount).toBe('320')
    expect(cart.total.amount).toBe(String(2000 + 799 + 320))
    taxDown = true
    expect(((await shop('{ cart { problems } }', token)).data?.['cart'] as { problems: string[] }).problems).toEqual(['TAX_UNAVAILABLE'])
    taxDown = false
  })

  it('starts the payment on the connected account first, then places the order unpaid with its stock held', async () => {
    const token = await readyCart(2)
    const { placed } = await placeStripe(token)
    expect(placed?.payment).toEqual({ providerRef: 'pi_test1', publicKey: 'pk_live_platform', accountId: 'acct_columbus', clientSecret: 'pi_test1_secret_x' })
    paid = placed?.orderId ?? ''
    expect(started[0]).toMatchObject({ orderId: paid, amount: { amount: await totalOf(paid), currency: 'USD' }, customer: { email: 'sam@example.com' }, returnUrl: `https://${live}/order/${paid}/` })
    expect((await db.sql`select state, payment_state, stock_reserved from "order" where id = ${paid}`)[0]).toEqual({ state: 'placed', payment_state: 'pending', stock_reserved: true })
    expect(await db.sql`select provider_ref, state, mode from payment where order_id = ${paid}`).toEqual([{ provider_ref: 'pi_test1', state: 'pending', mode: 'live' }])
    expect(await reserved()).toBe(2)
    // Due in 30 minutes, after which the sweep lets the order and its stock go (decided 2026-12-29).
    const due = (await db.sql<{ minutes: number }[]>`select round(extract(epoch from payment_due_by - placed_at) / 60)::int as minutes from "order" where id = ${paid}`)[0]?.minutes
    expect(due).toBe(30)
    // A card order goes through on payment, so the shopper hears nothing yet (#312).
    expect(await updates(paid)).toEqual([])
    // A live guest is a customer from placement, whatever pays (#312).
    expect(await db.sql`select status from customer where email = 'sam@example.com'`).toEqual([{ status: 'unverified' }])
  })

  it('settles on the shopper’s return once Stripe says paid: stock held, logged as Stripe’s, never twice', async () => {
    // Still waiting: nothing changes.
    expect(await releaseUnpaidOrders(settleDeps(), new Date())).toBe(0)
    outcomes.set('pi_test1', { state: 'captured', amount: { amount: await totalOf(paid), currency: 'USD' } })
    expect(await settleOrder(settleDeps(), stores.us, paid)).toBe('paid')
    expect(await settleOrder(settleDeps(), stores.us, paid)).toBe('already')
    expect((await db.sql`select payment_state, stock_reserved from "order" where id = ${paid}`)[0]).toEqual({ payment_state: 'paid', stock_reserved: true })
    expect(await reserved()).toBe(2)
    expect(await actions(paid)).toEqual(['order.placed:anonymous', 'order.paid:provider'])
    expect(await updates(paid)).toEqual([{ event: 'confirmed' }])
  })

  it('confirms through the Shop API for the shopper whose order it is, and nobody else', async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    const id = placed?.orderId ?? ''
    expect((await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`, token)).data?.['confirmPayment']).toEqual({ paymentState: 'pending' })
    outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    // Another guest's cart token, or none, finds no order to confirm.
    expect((await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`, await readyCart(1))).data?.['confirmPayment']).toBeNull()
    expect((await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`)).data?.['confirmPayment']).toBeNull()
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state).toBe('pending')
    expect((await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`, token)).data?.['confirmPayment']).toEqual({ paymentState: 'paid' })
    expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).code).toBe('ALREADY_PAID')
  })

  it('holds an order whose payment came in at a different amount for the merchant, logged once', async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    const id = placed?.orderId ?? ''
    const first = placed?.payment?.providerRef ?? ''
    outcomes.set(first, { state: 'captured', amount: { amount: 1n, currency: 'USD' } })
    expect((await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`, token)).data?.['confirmPayment']).toEqual({ paymentState: 'pending' })
    await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`, token)
    expect(await applyOutcome(settleDeps(), 'stripe', first, { state: 'captured', amount: { amount: 1n, currency: 'USD' } })).toBe('mismatch')
    expect((await actions(id)).filter((a) => a === 'payment.amount_mismatch:provider')).toHaveLength(1)
    expect((await db.sql`select o.payment_due_by, p.state from "order" o join payment p on p.order_id = o.id where o.id = ${id}`)[0]).toEqual({ payment_due_by: null, state: 'mismatch' })
    expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).code).toBe('PAYMENT_MISMATCH')
  })

  it('lets a declined card try again, cancelling the attempt it replaces', async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    const id = placed?.orderId ?? ''
    const first = placed?.payment?.providerRef ?? ''
    const again = (await shop(`mutation { payOrder(orderId: "${id}") { providerRef clientSecret } }`, token)).data?.['payOrder'] as { providerRef: string }
    expect(again.providerRef).not.toBe(first)
    // The attempt it replaces is cancelled at Stripe, so the shopper can't pay both.
    expect(cancelled).toContain(first)
    expect(await db.sql`select provider_ref, state from payment where order_id = ${id} order by created_at`).toEqual([
      { provider_ref: first, state: 'failed' },
      { provider_ref: again.providerRef, state: 'pending' },
    ])
    expect(await actions(id)).toContain('order.payment_retried:anonymous')
    expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, await readyCart(1))).code).toBe('NOT_FOUND')
  })

  it('takes a test payment on the preview without holding real stock', async () => {
    const before = await reserved()
    const token = await readyCart(1, preview)
    await shop('mutation { setCartContact(email: "preview@example.com") { cart { id } } }', token, preview)
    await shop('mutation { checkout { id } }', token, preview)
    const { placed } = await placeStripe(token, preview)
    expect(placed?.payment?.publicKey).toBe('pk_test_platform')
    const id = placed?.orderId ?? ''
    outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    expect((await shop(`mutation { confirmPayment(orderId: "${id}") { paymentState } }`, token, preview)).data?.['confirmPayment']).toEqual({ paymentState: 'paid' })
    expect(await reserved()).toBe(before)
    expect((await db.sql<{ mode: string }[]>`select mode from payment where order_id = ${id}`)[0]?.mode).toBe('test')
    expect(await updates(id)).toEqual([])
    // A test order on the preview makes no customer (#312).
    expect(await db.sql`select 1 from customer where email = 'preview@example.com'`).toHaveLength(0)
  })

  it('takes an order by Stripe in a UAE store, and offers it no way to pay it can’t use there (#2165)', async () => {
    await db.sql`update store set country = 'AE' where id = ${stores.us}`
    try {
      expect((await shop('{ paymentOptions { provider mode } }')).data?.['paymentOptions']).toEqual([{ provider: 'stripe', mode: 'live' }])
      const token = await readyCart(1)
      expect((await shop('mutation { placeOrder(provider: "paypal") { orderId } }', token)).code).toBe('METHOD_UNAVAILABLE')
      const { placed, code } = await placeStripe(token)
      expect(code).toBeUndefined()
      const id = placed?.orderId ?? ''
      outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
      expect(await settleOrder(settleDeps(), stores.us, id)).toBe('paid')
    } finally {
      await db.sql`update store set country = 'US' where id = ${stores.us}`
    }
  })

  it('places an order through an edit to something else, and refuses one whose own price changed', async () => {
    const version = async () => (await db.sql<{ v: string }[]>`select catalog_version::text as v from storefront where store_id = ${stores.us}`)[0]?.v
    try {
      const before = await version()
      whileStarting = () => db.sql`insert into product (store_id, name, slug, visibility) values (${stores.us}, 'Plate', 'plate', 'visible')`
      const through = await placeStripe(await readyCart(1))
      expect(await version()).not.toBe(before)
      expect(through.code).toBeUndefined()
      expect(await totalOf(through.placed?.orderId ?? '')).toBe(started.at(-1)?.amount.amount)

      const token = await readyCart(1)
      whileStarting = () => db.sql`update version_price set amount = 2100 where version_id = ${mug}`
      expect((await placeStripe(token)).code).toBe('CART_CHANGED')
      // Nothing was placed: the cart is still there, at the new price.
      expect((await shop('{ cart { lines { unitPrice { amount } } } }', token)).data?.['cart']).toEqual({ lines: [{ unitPrice: { amount: '2100' } }] })
    } finally {
      whileStarting = null
      await db.sql`update version_price set amount = 2000 where version_id = ${mug}`
      await db.sql`update product set deleted_at = now() where store_id = ${stores.us} and slug = 'plate'`
    }
  })

  it('refuses a card order for stock already held by others, so a paid order is never oversold', async () => {
    const token = await readyCart(1)
    await db.sql`update stock_level set on_hand = reserved where version_id = ${mug}`
    try {
      const before = await reserved()
      expect((await placeStripe(token)).code).toBe('OUT_OF_STOCK')
      expect(await reserved()).toBe(before)
    } finally {
      await db.sql`update stock_level set on_hand = 100 where version_id = ${mug}`
    }
  })

  it('closes the payment it started when the last one sells meanwhile, handing the shopper nothing to pay', async () => {
    const token = await readyCart(1)
    const before = await reserved()
    whileStarting = () => db.sql`update stock_level set on_hand = reserved where version_id = ${mug}`
    try {
      const lost = await placeStripe(token)
      expect(lost.code).toBe('OUT_OF_STOCK')
      expect(lost.placed ?? null).toBeNull()
      const ref = `pi_test${started.length}`
      expect(cancelled).toContain(ref)
      expect(await db.sql`select 1 from payment where provider_ref = ${ref}`).toHaveLength(0)
      expect(await reserved()).toBe(before)
      // Stripe refusing to close it changes nothing the shopper is told.
      stillProcessing = true
      await db.sql`update stock_level set on_hand = 100 where version_id = ${mug}`
      expect((await placeStripe(token)).code).toBe('OUT_OF_STOCK')
    } finally {
      whileStarting = null
      stillProcessing = false
      await db.sql`update stock_level set on_hand = 100 where version_id = ${mug}`
    }
  })

  it('closes the payment it started when the order or the retry fails to save, whatever went wrong', async () => {
    const failing = async (run: () => Promise<unknown>) => {
      whileStarting = () => db.sql`alter table payment add constraint test_unsaved check (false) not valid`
      try {
        await run()
      } finally {
        whileStarting = null
        await db.sql`alter table payment drop constraint if exists test_unsaved`
      }
    }
    const before = await reserved()
    const token = await readyCart(1)
    await failing(async () => expect((await placeStripe(token)).placed ?? null).toBeNull())
    const lost = `pi_test${started.length}`
    expect(cancelled).toContain(lost)
    expect(await db.sql`select 1 from payment where provider_ref = ${lost}`).toHaveLength(0)
    expect(await reserved()).toBe(before)

    const id = (await placeStripe(token)).placed?.orderId ?? ''
    await failing(async () => expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).data?.['payOrder'] ?? null).toBeNull())
    expect(cancelled).toContain(`pi_test${started.length}`)
  })

  it('gives a retry only the time its order has left, and at least a minute', async () => {
    const token = await readyCart(1)
    const id = (await placeStripe(token)).placed?.orderId ?? ''
    const retry = async () => {
      expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).code).toBeUndefined()
      return started.at(-1)?.payWithinSeconds ?? 0
    }
    await db.sql`update "order" set payment_due_by = now() + interval '10 minutes' where id = ${id}`
    const left = await retry()
    expect(left).toBeGreaterThan(540)
    expect(left).toBeLessThanOrEqual(600)
    await db.sql`update "order" set payment_due_by = now() - interval '1 minute' where id = ${id}`
    expect(await retry()).toBe(60)
  })

  it('holds stock on payment for an order placed before card orders held it, saying so when it had sold out', async () => {
    const { placed } = await placeStripe(await readyCart(1))
    const id = placed?.orderId ?? ''
    // As the release before #2163 left it: placed, nothing held.
    await db.sql`update "order" set stock_reserved = false where id = ${id}`
    await db.sql`update order_line set reserved_warehouse_id = null where order_id = ${id}`
    await db.sql`update stock_level set reserved = reserved - 1, on_hand = reserved - 1 where version_id = ${mug}`
    const before = (await reserved()) ?? 0
    try {
      outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
      expect(await settleOrder(settleDeps(), stores.us, id)).toBe('paid')
      expect(await reserved()).toBe(before + 1)
      // Written in one transaction, so in no set order.
      expect((await actions(id)).sort()).toEqual(['order.oversold:provider', 'order.paid:provider', 'order.placed:anonymous'])
    } finally {
      await db.sql`update stock_level set on_hand = 100 where version_id = ${mug}`
    }
  })

  it('lets a card order unpaid for 30 minutes go, its stock with it, unless Stripe says it was paid, or can’t be asked', async () => {
    const unpaid = (await placeStripe(await readyCart(1))).placed?.orderId ?? ''
    const late = (await placeStripe(await readyCart(1))).placed
    const lateId = late?.orderId ?? ''
    outcomes.set(late?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(lateId), currency: 'USD' } })
    const tomorrow = new Date(Date.now() + 30 * 60_000 + 60_000)
    unavailable = true
    expect(await releaseUnpaidOrders(settleDeps(tomorrow), tomorrow)).toBe(0)
    unavailable = false
    // Deferred an hour while Stripe was down; the mismatched order from earlier is out of the queue for a person.
    const later = new Date(tomorrow.getTime() + 2 * 3_600_000)
    expect(await releaseUnpaidOrders(settleDeps(later), later)).toBeGreaterThanOrEqual(1)
    expect((await db.sql`select state, cancel_reason from "order" where id = ${unpaid}`)[0]).toEqual({ state: 'cancelled', cancel_reason: 'unpaid' })
    expect((await db.sql`select state, payment_state from "order" where id = ${lateId}`)[0]).toEqual({ state: 'placed', payment_state: 'paid' })
    expect((await db.sql<{ actor_kind: string; reason: string }[]>`select actor_kind, reason from activity_log where action = 'order.cancelled' and target_id = ${unpaid}`)[0]).toEqual({ actor_kind: 'job', reason: 'unpaid' })
    // Paid after all, once cancelled: kept as paid for the merchant to refund.
    const ref = (await db.sql<{ provider_ref: string }[]>`select provider_ref from payment where order_id = ${unpaid}`)[0]?.provider_ref ?? ''
    outcomes.set(ref, { state: 'captured', amount: { amount: await totalOf(unpaid), currency: 'USD' } })
    expect(await settleOrder(settleDeps(), stores.us, unpaid)).toBe('paid')
    expect((await db.sql`select state, payment_state from "order" where id = ${unpaid}`)[0]).toEqual({ state: 'cancelled', payment_state: 'paid' })
    expect(await actions(unpaid)).toContain('order.paid_after_cancel:provider')
  })
})

describe('Paying in the shop app', () => {
  const app = 'app: { scheme: "acmeshop", stripeApiVersion: "2024-06-20" }'
  const startOf = (orderId: string) => started.find((r) => r.orderId === orderId)
  type AppPlaced = { orderId: string; total: { amount: string }; payment: { providerRef: string; clientSecret: string; customerId: string | null; ephemeralKeySecret: string | null } | null }
  const placeInApp = async (token: string, session: string | null = null) => {
    const placed = await shop(`mutation { placeOrder(provider: "stripe", ${app}) { orderId total { amount } payment { providerRef clientSecret customerId ephemeralKeySecret } } }`, token, live, session)
    return { code: placed.code, placed: placed.data?.['placeOrder'] as AppPlaced | undefined }
  }

  it('asks the provider for the app’s return URLs, with no Customer for a guest, and prices the cart as the web does', async () => {
    const web = (await placeStripe(await readyCart(1))).placed
    const { placed } = await placeInApp(await readyCart(1))
    expect(placed?.payment).toMatchObject({ clientSecret: expect.stringMatching(/_secret_x$/), customerId: null, ephemeralKeySecret: null })
    expect(startOf(placed?.orderId ?? '')?.app).toEqual({ returnUrl: `acmeshop://orders/${placed?.orderId}`, cancelUrl: 'acmeshop://checkout', shopperId: null, stripeApiVersion: '2024-06-20' })
    expect(startOf(web?.orderId ?? '')?.app).toBeUndefined()
    // The total is the engine's: the same cart is the same amount on either door.
    expect(placed?.total.amount).toBe(String(await totalOf(web?.orderId ?? '')))
    expect(startOf(placed?.orderId ?? '')?.amount).toEqual(startOf(web?.orderId ?? '')?.amount)
  })

  it('hands a signed-in shopper’s own id to the provider for their Customer, and a retry does the same', async () => {
    const [c] = await db.sql<{ id: string }[]>`insert into customer (store_id, email, email_verified_at, status) values (${stores.us}, 'kim@example.com', now(), 'active') returning id`
    const session = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
    await db.sql`insert into customer_session (id_hash, store_id, customer_id, created_at, last_seen_at, expires_at) values (${await hashSessionId(session)}, ${stores.us}, ${c?.id ?? ''}, now(), now(), now() + interval '1 day')`
    const token = ((await shop(`mutation { addToCart(versionId: "${mug}", quantity: 1) { cartToken } }`, null, live, session)).data?.['addToCart'] as { cartToken: string }).cartToken
    await shop('mutation { setCartContact(email: "kim@example.com") { cart { id } } }', token, live, session)
    await shop('mutation { setShippingAddress(address: { name: "Kim", line1: "1 High St", city: "New York", region: "NY", postalCode: "10001", country: "US", phone: "+919800000000" }) { cart { id } } }', token, live, session)
    await shop('mutation { setShippingOption(option: "flat") { cart { id } } }', token, live, session)
    await shop('mutation { checkout { id } }', token, live, session)
    const { placed } = await placeInApp(token, session)
    expect(placed?.payment).toMatchObject({ customerId: 'cus_app', ephemeralKeySecret: 'ek_test_x' })
    expect(startOf(placed?.orderId ?? '')?.app?.shopperId).toBe(c?.id)
    const retry = await shop(`mutation { payOrder(orderId: "${placed?.orderId}", ${app}) { providerRef customerId ephemeralKeySecret } }`, token, live, session)
    expect(retry.data?.['payOrder']).toMatchObject({ customerId: 'cus_app', ephemeralKeySecret: 'ek_test_x' })
    expect(started.at(-1)?.app).toMatchObject({ returnUrl: `acmeshop://orders/${placed?.orderId}`, shopperId: c?.id })
  })

  it('refuses a return scheme that isn’t an app’s own, before anything is started or placed', async () => {
    const token = await readyCart(1)
    const before = started.length
    const placedBefore = (await db.sql`select 1 from "order" where state = 'placed'`).length
    for (const scheme of ['https', 'javascript', 'data', 'Acme', 'a', 'acme shop', 'acme://x', 'acmeshop/evil']) {
      const refused = await shop(`mutation { placeOrder(provider: "stripe", app: { scheme: ${JSON.stringify(scheme)} }) { orderId } }`, token)
      expect({ scheme, code: refused.code }).toEqual({ scheme, code: 'INVALID_APP_PAYMENT' })
    }
    expect((await shop('mutation { placeOrder(provider: "stripe", app: { scheme: "acmeshop", stripeApiVersion: "x; y" }) { orderId } }', token)).code).toBe('INVALID_APP_PAYMENT')
    expect(started.length).toBe(before)
    expect(await db.sql`select 1 from "order" where state = 'placed'`).toHaveLength(placedBefore)
  })

  it('leaves the order unpaid until the provider says paid: the app’s return only reads it', async () => {
    const { placed } = await placeInApp(await readyCart(1))
    const id = placed?.orderId ?? ''
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state).toBe('pending')
    expect(await db.sql`select state from payment where order_id = ${id}`).toEqual([{ state: 'pending' }])
    outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    expect(await settleOrder(settleDeps(), stores.us, id)).toBe('paid')
    expect(await actions(id)).toEqual(['order.placed:anonymous', 'order.paid:provider'])
  })
})

describe('when payments go wrong', () => {
  const paidOutcome = async (id: string): Promise<{ state: 'captured'; amount: { amount: bigint; currency: string } }> => ({ state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })

  it('records a second payment of a paid order for a refund, and calls it already paid', async () => {
    const token = await readyCart(1)
    const placed = (await placeStripe(token)).placed
    const id = placed?.orderId ?? ''
    const first = placed?.payment?.providerRef ?? ''
    const second = ((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).data?.['payOrder'] as { providerRef: string }).providerRef
    outcomes.set(second, await paidOutcome(id))
    expect(await settleOrder(settleDeps(), stores.us, id)).toBe('paid')
    // The first attempt, cancelled locally, is paid too after all.
    expect(await applyOutcome(settleDeps(), 'stripe', first, await paidOutcome(id))).toBe('already')
    expect(await actions(id)).toContain('order.paid_twice:provider')
  })

  it('answers a retry as already paid when the attempt it would replace was paid meanwhile', async () => {
    const token = await readyCart(1)
    const placed = (await placeStripe(token)).placed
    const id = placed?.orderId ?? ''
    paidBeforeCancel = await paidOutcome(id)
    try {
      expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).code).toBe('ALREADY_PAID')
      expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state).toBe('paid')
    } finally {
      paidBeforeCancel = null
    }
  })

  it('lets a card order go when its payment can no longer be read (Stripe disconnected), without stopping the sweep', async () => {
    const id = (await placeStripe(await readyCart(1))).placed?.orderId ?? ''
    const due = new Date(Date.now() + 3 * 86_400_000)
    refused = true
    try {
      expect(await releaseUnpaidOrders(settleDeps(due), due)).toBeGreaterThanOrEqual(1)
    } finally {
      refused = false
    }
    expect((await db.sql`select state, cancel_reason from "order" where id = ${id}`)[0]).toEqual({ state: 'cancelled', cancel_reason: 'unpaid' })
  })
})

describe('a payment still going through', () => {
  it('is never cancelled by the sweep nor replaced by a retry while its provider can’t close it', async () => {
    const token = await readyCart(1)
    const id = (await placeStripe(token)).placed?.orderId ?? ''
    const later = new Date(Date.now() + 2 * 86_400_000)
    stillProcessing = true
    try {
      expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token)).code).toBe('PAYMENT_PENDING')
      await releaseUnpaidOrders(settleDeps(later), later)
      expect((await db.sql<{ state: string; payment_due_by: Date }[]>`select state, payment_due_by from "order" where id = ${id}`)[0]).toMatchObject({ state: 'placed' })
    } finally {
      stillProcessing = false
    }
  })

  it('pays an order only in the mode it was placed in: a live order’s retry from the preview is refused', async () => {
    const token = await readyCart(1)
    const id = (await placeStripe(token)).placed?.orderId ?? ''
    expect((await shop(`mutation { payOrder(orderId: "${id}") { providerRef } }`, token, preview)).code).toBe('MODE_MISMATCH')
  })
})

describe('a payment page that expired unpaid, which its provider refuses to close (#2175)', () => {
  const placeExpired = async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    outcomes.set(placed?.payment?.providerRef ?? '', { state: 'failed' })
    return { token, id: placed?.orderId ?? '' }
  }
  const orderOf = async (id: string) => (await db.sql`select state, cancel_reason, stock_reserved from "order" where id = ${id}`)[0]

  it('is let go by the sweep, its stock with it', async () => {
    const due = new Date(Date.now() + 35 * 60_000)
    // Earlier orders first, so only this one's stock moves below.
    await releaseUnpaidOrders(settleDeps(due), due)
    const before = await reserved()
    const { id } = await placeExpired()
    expect(await reserved()).toBe((before ?? 0) + 1)
    await releaseUnpaidOrders(settleDeps(due), due)
    expect(await orderOf(id)).toEqual({ state: 'cancelled', cancel_reason: 'unpaid', stock_reserved: false })
    expect(await reserved()).toBe(before)
  })

  it('lets its shopper cancel, or pay again', async () => {
    const before = await reserved()
    const gone = await placeExpired()
    expect((await shop(`mutation { cancelMyOrder(orderId: "${gone.id}") }`, gone.token)).data?.['cancelMyOrder']).toBe(true)
    expect(await orderOf(gone.id)).toEqual({ state: 'cancelled', cancel_reason: 'shopper', stock_reserved: false })
    expect(await reserved()).toBe(before)
    const again = await placeExpired()
    expect((await shop(`mutation { payOrder(orderId: "${again.id}") { providerRef } }`, again.token)).data?.['payOrder']).toEqual({ providerRef: `pi_test${started.length}` })
  })
})

describe('Stripe’s events for a connected account', () => {
  const signingSecret = 'whsec_test'
  const billing = {} as StripeApi
  const deliver = async (event: { id: string; type: string; account: string | null; object: { id: string; object: string } }) => {
    const body = JSON.stringify({ id: event.id, type: event.type, account: event.account, data: { object: event.object } })
    const at = Math.floor(Date.now() / 1000)
    const request = new Request('https://hooks.acme.example/stripe', { method: 'POST', body, headers: { 'stripe-signature': `t=${at},v1=${await signPayload(signingSecret, at, body)}` } })
    return handleStripeHook(request, { sql: db.sql, stripe: billing, signingSecret, payments: settleDeps(), activity: activityLog, now: () => new Date() })
  }

  it('settles a payment from its webhook, reading it back, and never reaches billing with a merchant’s event', async () => {
    const placed = (await placeStripe(await readyCart(1))).placed
    const id = placed?.orderId ?? ''
    const ref = placed?.payment?.providerRef ?? ''
    outcomes.set(ref, { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    expect((await deliver({ id: 'evt_1', type: 'payment_intent.succeeded', account: 'acct_columbus', object: { id: ref, object: 'payment_intent' } })).status).toBe(200)
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state).toBe('paid')
    // The same event again changes nothing; a charge event on the merchant's account is ignored, not sent to billing.
    expect((await deliver({ id: 'evt_1', type: 'payment_intent.succeeded', account: 'acct_columbus', object: { id: ref, object: 'payment_intent' } })).status).toBe(200)
    expect((await deliver({ id: 'evt_2', type: 'charge.succeeded', account: 'acct_columbus', object: { id: 'ch_1', object: 'charge' } })).status).toBe(200)
    expect((await db.sql`select 1 from activity_log where target_id = ${id} and action = 'order.paid'`).length).toBe(1)
    // An intent this store didn't start through Shopevy is answered and left alone.
    expect((await deliver({ id: 'evt_3', type: 'payment_intent.succeeded', account: 'acct_columbus', object: { id: 'pi_elsewhere', object: 'payment_intent' } })).status).toBe(200)
    // Stripe down while reading it back: asked to send it again.
    const pending = (await placeStripe(await readyCart(1))).placed
    unavailable = true
    expect((await deliver({ id: 'evt_4', type: 'payment_intent.succeeded', account: 'acct_columbus', object: { id: pending?.payment?.providerRef ?? '', object: 'payment_intent' } })).status).toBe(503)
    unavailable = false
  })

  it('never settles one store’s payment from another store’s connected account', async () => {
    const placed = (await placeStripe(await readyCart(1))).placed
    const id = placed?.orderId ?? ''
    await db.sql`insert into payment_provider_account (store_id, provider, mode, external_account_id, status) values (${stores.other}, 'stripe', 'live', 'acct_dayton', 'live')`
    outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    expect((await deliver({ id: 'evt_x', type: 'payment_intent.succeeded', account: 'acct_dayton', object: { id: placed?.payment?.providerRef ?? '', object: 'payment_intent' } })).status).toBe(200)
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${id}`)[0]?.payment_state).toBe('pending')
    await db.sql`delete from payment_provider_account where external_account_id = 'acct_dayton'`
  })

  it('answers a merchant’s kind of event from an account no store holds, never handing it to billing', async () => {
    // The billing client here is empty: reaching it would throw and answer 500.
    expect((await deliver({ id: 'evt_gone1', type: 'payment_intent.succeeded', account: 'acct_gone', object: { id: 'pi_gone', object: 'payment_intent' } })).status).toBe(200)
    expect((await deliver({ id: 'evt_gone2', type: 'account.application.deauthorized', account: 'acct_gone', object: { id: 'ca_x', object: 'application' } })).status).toBe(200)
  })

  it('turns Stripe off when the merchant removes the app on Stripe’s side', async () => {
    await merchant('mutation { connectGateway(provider: "bank_transfer", bankDetails: "Chase 0001") }', 'owner')
    expect((await deliver({ id: 'evt_5', type: 'account.application.deauthorized', account: 'acct_columbus', object: { id: 'ca_platform', object: 'application' } })).status).toBe(200)
    expect((await db.sql`select status, external_account_id from payment_provider_account where store_id = ${stores.us} and provider = 'stripe'`)[0]).toEqual({ status: 'off', external_account_id: null })
    expect((await shop('{ paymentOptions { provider } }')).data?.['paymentOptions']).toEqual([{ provider: 'bank_transfer' }])
  })
})

describe('Disconnecting', () => {
  it('never turns off the only live way to pay, and disconnecting Stripe ends its access', async () => {
    // Reconnected, then the transfer turned off first: Stripe is the only one left.
    await db.sql`update payment_provider_account set status = 'live', external_account_id = 'acct_columbus' where store_id = ${stores.us} and provider = 'stripe'`
    expect((await merchant('mutation { disconnectGateway(provider: "bank_transfer") }', 'owner')).data?.['disconnectGateway']).toBe(true)
    expect((await merchant('mutation { disconnectGateway(provider: "stripe") }', 'owner')).code).toBe('LAST_METHOD')
    expect((await merchant('mutation { disconnectGateway(provider: "stripe") }', 'staff')).code).toBe('FORBIDDEN')
    // A support session never changes how the store is paid, even with write access.
    expect((await merchant('mutation { disconnectGateway(provider: "stripe") }', 'owner', 'write')).code).toBe('SUPPORT_SESSION')
    expect((await merchant('mutation { disconnectGateway(provider: "stripe") }', 'other')).code).toBe('NOT_FOUND')
    await merchant('mutation { connectGateway(provider: "bank_transfer", bankDetails: "Chase 0001") }', 'owner')
    expect((await merchant('mutation { disconnectGateway(provider: "stripe") }', 'owner')).data?.['disconnectGateway']).toBe(true)
    expect(deauthorized).toEqual(['acct_columbus'])
    expect((await db.sql`select status, external_account_id from payment_provider_account where store_id = ${stores.us} and provider = 'stripe'`)[0]).toEqual({ status: 'off', external_account_id: null })
    expect((await merchant('{ gateways { provider live } }', 'owner')).data?.['gateways']).toEqual([
      { provider: 'stripe', live: false },
      { provider: 'paypal', live: false },
      { provider: 'bank_transfer', live: true },
    ])
  })
})

describe('a shopper cancelling their own card order (#2166)', () => {
  // 'Disconnecting' above leaves the store without Stripe.
  beforeAll(async () => {
    await db.sql`update payment_provider_account set status = 'live', external_account_id = 'acct_columbus' where store_id = ${stores.us} and provider = 'stripe'`
  })

  const cancel = (orderId: string, token: string | null, host = live, session: string | null = null) => shop(`mutation { cancelMyOrder(orderId: "${orderId}") }`, token, host, session)
  const stateOf = async (id: string) => (await db.sql<{ state: string; payment_state: string }[]>`select state, payment_state from "order" where id = ${id}`)[0]

  it('closes the payment at the provider, then cancels and lets its stock go', async () => {
    const token = await readyCart(1)
    const before = await reserved()
    const { placed } = await placeStripe(token)
    expect(await reserved()).toBe((before ?? 0) + 1)
    expect((await cancel(placed?.orderId ?? '', token)).data?.['cancelMyOrder']).toBe(true)
    expect(cancelled).toContain(placed?.payment?.providerRef)
    expect(await stateOf(placed?.orderId ?? '')).toEqual({ state: 'cancelled', payment_state: 'pending' })
    expect(await reserved()).toBe(before)
  })

  it('never cancels an order whose payment went through before anyone told us', async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    const id = placed?.orderId ?? ''
    const ref = placed?.payment?.providerRef ?? ''
    outcomes.set(ref, { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    expect((await cancel(id, token)).code).toBe('ALREADY_PAID')
    expect(await stateOf(id)).toEqual({ state: 'placed', payment_state: 'paid' })
    // Read back, not learnt from a refused close: Razorpay and PhonePe have no close to refuse.
    expect(cancelled).not.toContain(ref)
  })

  it('leaves an order paid at another amount for the shop to look at', async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    const id = placed?.orderId ?? ''
    outcomes.set(placed?.payment?.providerRef ?? '', { state: 'captured', amount: { amount: 1n, currency: 'USD' } })
    expect((await cancel(id, token)).code).toBe('PAYMENT_MISMATCH')
    expect(await stateOf(id)).toEqual({ state: 'placed', payment_state: 'pending' })
  })

  it('leaves the order alone while the payment is still going through, or the provider can’t be asked', async () => {
    const token = await readyCart(1)
    const id = (await placeStripe(token)).placed?.orderId ?? ''
    try {
      stillProcessing = true
      expect((await cancel(id, token)).code).toBe('PAYMENT_PENDING')
      unavailable = true
      expect((await cancel(id, token)).code).toBe('PAYMENT_UNAVAILABLE')
    } finally {
      stillProcessing = false
      unavailable = false
    }
    expect(await stateOf(id)).toEqual({ state: 'placed', payment_state: 'pending' })
  })

  const signedIn = async (email: string) => {
    const [c] = await db.sql<{ id: string }[]>`insert into customer (store_id, email, email_verified_at, status) values (${stores.us}, ${email}, now(), 'active') returning id`
    const session = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
    await db.sql`insert into customer_session (id_hash, store_id, customer_id, created_at, last_seen_at, expires_at) values (${await hashSessionId(session)}, ${stores.us}, ${c?.id ?? ''}, now(), now(), now() + interval '1 day')`
    return { id: c?.id ?? '', session }
  }
  const ship = async (id: string, deliveredAt: Date | null = null) => {
    await db.sql`
      insert into fulfilment (order_part_id, order_id, store_id, kind, warehouse_id, courier_name, tracking_number, tracking_url, shipped_at, delivered_at, created_by)
      select p.id, p.order_id, p.store_id, 'manual', w.id, 'UPS', 'X1', 'https://track.example/X1', ${deliveredAt ?? new Date()}, ${deliveredAt}, ${people.owner}
      from order_part p join warehouse w on w.store_id = p.store_id and w.is_default where p.order_id = ${id}`
    await db.sql`update order_line set fulfilled_quantity = quantity where order_id = ${id}`
  }

  it('refuses a shipped order before touching its payment, so it can still be paid', async () => {
    const token = await readyCart(1)
    const { placed } = await placeStripe(token)
    await ship(placed?.orderId ?? '')
    expect((await cancel(placed?.orderId ?? '', token)).code).toBe('NOT_PENDING')
    expect(cancelled).not.toContain(placed?.payment?.providerRef)
  })

  it('takes a return from the signed-in customer whose order it is, in this store only, within the window from delivery', async () => {
    const owner = await signedIn('return-owner@example.com')
    const other = await signedIn('return-other@example.com')
    const id = (await placeStripe(await readyCart(2))).placed?.orderId ?? ''
    await db.sql`update "order" set customer_id = ${owner.id}, payment_state = 'paid', paid_at = now(), payment_due_by = null where id = ${id}`
    await ship(id, new Date(Date.now() - 20 * 86_400_000))
    const line = (await db.sql<{ id: string }[]>`select id from order_line where order_id = ${id}`)[0]?.id ?? ''
    const ask = (session: string, host = live) => shop(`mutation { requestReturn(orderId: "${id}", lines: [{ lineId: "${line}", quantity: 1 }], reason: "damaged") }`, null, host, session)
    try {
      expect((await ask(other.session)).code).toBe('NOT_FOUND')
      expect((await ask(owner.session, 'dayton.shop.example')).code).toBe('NOT_FOUND')
      // Delivered 20 days ago: past a window of 14, inside one of 30.
      await db.sql`update store set returns_accepted = true, return_window_days = 14 where id = ${stores.us}`
      expect((await ask(owner.session)).code).toBe('RETURNS_CLOSED')
      await db.sql`update store set return_window_days = 30 where id = ${stores.us}`
      // No location to send it back to: said as the shop's to sort out, never as an unfinished checkout.
      const homes = await db.sql<{ id: string }[]>`update warehouse set is_default = false where store_id = ${stores.us} and is_default returning id`
      try {
        expect((await ask(owner.session)).code).toBe('RETURNS_CLOSED')
      } finally {
        for (const home of homes) await db.sql`update warehouse set is_default = true where id = ${home.id}`
      }
      expect(await db.sql`select 1 from "return" where order_id = ${id}`).toHaveLength(0)
      expect((await ask(owner.session)).code).toBeUndefined()
      expect(await db.sql`select created_by from "return" where order_id = ${id}`).toEqual([{ created_by: owner.id }])
      expect(await db.sql`select actor_kind, actor_id from activity_log where action = 'order.return_requested' and target_id = ${id}`).toEqual([{ actor_kind: 'customer', actor_id: owner.id }])
    } finally {
      await db.sql`update store set returns_accepted = null, return_window_days = null where id = ${stores.us}`
    }
  })

  it('finds no order for another guest, another customer or another store', async () => {
    const token = await readyCart(1)
    const id = (await placeStripe(token)).placed?.orderId ?? ''
    expect((await cancel(id, null)).code).toBe('NOT_FOUND')
    expect((await cancel(id, await readyCart(1))).code).toBe('NOT_FOUND')
    expect((await cancel(id, token, 'dayton.shop.example')).code).toBe('NOT_FOUND')

    const owner = await signedIn('cancel-owner@example.com')
    const other = await signedIn('cancel-other@example.com')
    await db.sql`update "order" set customer_id = ${owner.id} where id = ${id}`
    expect((await cancel(id, null, live, other.session)).code).toBe('NOT_FOUND')
    expect(await stateOf(id)).toEqual({ state: 'placed', payment_state: 'pending' })
    expect((await cancel(id, null, live, owner.session)).data?.['cancelMyOrder']).toBe(true)
    expect((await db.sql`select actor_kind from activity_log where action = 'order.cancelled' and target_id = ${id}`)[0]).toEqual({ actor_kind: 'customer' })
  })
})

describe('a payment link for an agent (docs/api/AGENTS.md §4)', () => {
  const placeLink = async (token: string) => {
    const placed = await shop('mutation { placeOrder(provider: "stripe", paymentLink: true) { orderId payBy payment { providerRef paymentUrl clientSecret } } }', token)
    return { code: placed.code, placed: placed.data?.['placeOrder'] as { orderId: string; payBy: string; payment: { providerRef: string; paymentUrl: string; clientSecret: string | null } } | undefined }
  }

  it('places the order and hands back Stripe’s page, never charging, tagged as an agent’s', async () => {
    const { placed } = await placeLink(await readyCart(1))
    expect(placed?.payment).toEqual({ providerRef: 'cs_test_link1', paymentUrl: 'https://checkout.stripe.com/c/pay/cs_test_link1', clientSecret: null })
    const id = placed?.orderId ?? ''
    expect(linked[0]).toMatchObject({ orderId: id, title: expect.any(String), returnUrl: `https://${live}/order/${id}/` })
    // Due as any card order is, with its stock held; the page stays open a little past what the customer is told.
    const payBy = Date.parse(placed?.payBy ?? '')
    expect(Math.round((payBy - Date.now()) / 60_000)).toBe(30)
    const outlives = (linked[0]?.expiresAt.getTime() ?? 0) - payBy
    expect(outlives).toBeGreaterThan(0)
    expect(outlives).toBeLessThanOrEqual(60_000)
    expect((await db.sql<{ due: Date }[]>`select payment_due_by as due from "order" where id = ${id}`)[0]?.due.getTime()).toBe(payBy)
    expect((await db.sql`select state, payment_state, stock_reserved, source, agent from "order" where id = ${id}`)[0]).toEqual({ state: 'placed', payment_state: 'pending', stock_reserved: true, source: 'agent', agent: 'Other agent' })
    expect((await db.sql`select actor_kind, actor_label, api from activity_log where action = 'order.placed' and target_id = ${id}`)[0]).toEqual({ actor_kind: 'agent', actor_label: 'Other agent', api: 'mcp' })
    outcomes.set('cs_test_link1', { state: 'captured', amount: { amount: await totalOf(id), currency: 'USD' } })
    expect(await settleOrder(settleDeps(), stores.us, id)).toBe('paid')
  })

  it('tags a storefront’s order as the storefront’s', async () => {
    const id = (await placeStripe(await readyCart(1))).placed?.orderId ?? ''
    expect((await db.sql`select source, agent from "order" where id = ${id}`)[0]).toEqual({ source: 'storefront', agent: null })
  })

  it('refuses a link where the merchant turned agents off', async () => {
    await db.sql`update store set agent_access = false where id = ${stores.us}`
    try {
      expect((await placeLink(await readyCart(1))).code).toBe('AGENTS_OFF')
    } finally {
      await db.sql`update store set agent_access = true where id = ${stores.us}`
    }
  })
})

describe('the store’s MCP server (docs/api/AGENTS.md §3, §4)', () => {
  let rpcId = 0
  const mcp = async (method: string, params: Record<string, unknown> = {}, opts: { path?: string; bearer?: string; origin?: string; agentCalls?: boolean } = {}) => {
    const found = await resolveShopper(db.sql, new Request(`https://${live}/mcp`), live, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const context: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${live}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: 'Claude-User/1.0' }, couriers: null, payments: wiring, secrets: null, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(opts.bearer ? { authorization: `Bearer ${opts.bearer}` } : {}), ...(opts.origin ? { origin: opts.origin } : {}) }
    const request = new Request(`https://${live}${opts.path ?? '/mcp'}`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) })
    const response = await handleAgentRequest(request, new URL(request.url), context, { allowAgentCall: async () => opts.agentCalls ?? true })
    const text = await response.text()
    return { status: response.status, headers: response.headers, body: text ? (JSON.parse(text) as { result?: { structuredContent?: Record<string, unknown>; isError?: boolean; tools?: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[]; protocolVersion?: string }; error?: { code: number } }) : null }
  }
  const tool = async (name: string, args: Record<string, unknown>, opts: { path?: string; bearer?: string } = {}) => (await mcp('tools/call', { name, arguments: args }, opts)).body?.result

  it('starts a session and lists read tools apart from write tools, each annotated', async () => {
    expect((await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).body?.result?.protocolVersion).toBe('2025-06-18')
    const listed = (await mcp('tools/list')).body?.result?.tools ?? []
    const named = (n: string) => listed.find((t) => t.name === n)?.annotations
    expect(named('search_products')).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(named('create_checkout')).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(named('cancel_order')).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    // The customer's own orders only on the signed-in endpoint.
    expect(listed.map((t) => t.name)).not.toContain('list_my_orders')
  })

  it('goes from search to a payment link as a guest, never charging, the order an agent’s', async () => {
    const found = await tool('search_products', { query: 'mug', in_stock: true })
    const productId = ((found?.structuredContent?.['products'] as { product_id: string }[])[0])?.product_id ?? ''
    const product = await tool('get_product', { product_id: productId })
    const variantId = (product?.structuredContent?.['variants'] as { variant_id: string }[])[0]?.variant_id ?? ''
    expect(variantId).toBe(mug)
    const quote = await tool('get_delivery_quote', { items: [{ variant_id: mug, quantity: 1 }], country: 'US', postal_code: '10001' })
    expect(quote?.structuredContent).toMatchObject({ deliverable: true, items_subtotal: { amount: '20.00', currency: 'USD' } })
    const cart = await tool('create_cart', { items: [{ variant_id: mug, quantity: 1 }] })
    const cartToken = String(cart?.structuredContent?.['cart_token'])
    const ready = await tool('update_cart', { cart_token: cartToken, contact: { email: 'sam@example.com' }, shipping_address: { name: 'Sam', line1: '1 High St', city: 'New York', region: 'NY', postal_code: '10001', country: 'US', phone: '+12125550100' }, shipping_option: 'flat' })
    expect(ready?.isError).toBe(false)
    const placed = await tool('create_checkout', { cart_token: cartToken })
    expect(placed?.isError).toBe(false)
    expect(String(placed?.structuredContent?.['payment_url'])).toMatch(/^https:\/\/checkout\.stripe\.com\//)
    const orderId = String(placed?.structuredContent?.['order_id'])
    expect((await db.sql`select source, agent, payment_state from "order" where id = ${orderId}`)[0]).toEqual({ source: 'agent', agent: 'Claude', payment_state: 'pending' })
    expect((await tool('get_order_status', { order_id: orderId, cart_token: cartToken }))?.structuredContent).toMatchObject({ state: 'placed', payment_state: 'pending' })
    // Another caller without the token sees nothing of it.
    expect((await tool('get_order_status', { order_id: orderId }))?.isError).toBe(true)
    expect((await tool('cancel_order', { order_id: orderId, cart_token: cartToken }))?.structuredContent).toEqual({ order_id: orderId, cancelled: true })
    expect((await db.sql`select actor_kind, actor_label, api from activity_log where action = 'order.cancelled' and target_id = ${orderId}`)[0]).toEqual({ actor_kind: 'agent', actor_label: 'Claude', api: 'mcp' })
  })

  it('asks the shop for a return of shipped items as the agent, with the guest’s cart token only', async () => {
    const token = await readyCart(1)
    const id = (await placeStripe(token)).placed?.orderId ?? ''
    await db.sql`update "order" set payment_state = 'paid', paid_at = now(), payment_due_by = null where id = ${id}`
    const line = ((await tool('get_order_status', { order_id: id, cart_token: token }))?.structuredContent?.['lines'] as { id: string }[])[0]?.id ?? ''
    const ask = (args: Record<string, unknown> = {}) => tool('request_return', { order_id: id, cart_token: token, lines: [{ line_id: line, quantity: 1 }], reason: 'damaged', ...args })
    const accepts = (value: boolean | null) => db.sql`update store set returns_accepted = ${value} where id = ${stores.us}`
    await accepts(true)
    expect((await ask().finally(() => accepts(null)))?.structuredContent?.['error']).toBe('NOT_SHIPPED')
    await db.sql`
      insert into fulfilment (order_part_id, order_id, store_id, kind, warehouse_id, courier_name, tracking_number, tracking_url, shipped_at, created_by)
      select p.id, p.order_id, p.store_id, 'manual', w.id, 'UPS', 'X1', 'https://track.example/X1', now(), ${people.owner}
      from order_part p join warehouse w on w.store_id = p.store_id and w.is_default where p.order_id = ${id}`
    await db.sql`update order_line set fulfilled_quantity = quantity where order_id = ${id}`
    expect((await ask({ reason: 'bored' }))?.structuredContent?.['error']).toBe('INVALID_INPUT')
    expect((await tool('request_return', { order_id: id, lines: [{ line_id: line, quantity: 1 }], reason: 'damaged' }))?.structuredContent?.['error']).toBe('NOT_FOUND')
    // A store that hasn't said it takes returns takes none; one that sets no number of days has no limit.
    expect((await ask())?.structuredContent?.['error']).toBe('RETURNS_CLOSED')
    await db.sql`update fulfilment set shipped_at = now() - interval '400 days' where order_id = ${id}`
    await accepts(true)
    const asked = await ask().finally(() => accepts(null))
    expect(asked?.isError).toBe(false)
    expect((await db.sql`select number, state, reason from "return" where order_id = ${id}`)[0]).toEqual({ number: asked?.structuredContent?.['return_number'], state: 'requested', reason: 'damaged' })
    expect((await db.sql`select actor_kind, actor_label, api from activity_log where action = 'order.return_requested' and target_id = ${id}`)[0]).toEqual({ actor_kind: 'agent', actor_label: 'Claude', api: 'mcp' })
    // A shipped order is the shop's to cancel.
    expect((await tool('cancel_order', { order_id: id, cart_token: token }))?.isError).toBe(true)
  })

  it('never places an order for something age-restricted, whatever the agent says', async () => {
    const [p] = await db.sql<{ id: string }[]>`select product_id as id from product_version where id = ${mug}`
    await db.sql`insert into product_flag (product_id, store_id, age_restricted, hazardous) values (${p?.id ?? ''}, ${stores.us}, true, false)`
    try {
      const refusal = await tool('create_checkout', { cart_token: await readyCart(1), age_confirmed: true })
      expect(refusal?.structuredContent?.['error']).toBe('AGE_CONFIRMATION_REQUIRED')
      expect(String(refusal?.structuredContent?.['next'])).toContain('website')
    } finally {
      await db.sql`delete from product_flag where product_id = ${p?.id ?? ''}`
    }
  })

  it('filters by price in the shop’s currency as decimal strings, never through a float', async () => {
    const ids = async (args: Record<string, unknown>) => ((await tool('search_products', { query: 'mug', ...args }))?.structuredContent?.['products'] as { product_id: string }[] | undefined)?.length
    expect(await ids({ min_price: '20.00', max_price: '20' })).toBe(1)
    expect(await ids({ min_price: '20.01' })).toBe(0)
    expect(await ids({ max_price: '19.99' })).toBe(0)
    expect((await tool('search_products', { min_price: '20.005' }))?.isError).toBe(true)
    expect((await tool('search_products', { min_price: 20 }))?.isError).toBe(true)
  })

  it('answers bad arguments as the tool’s own error, with what to fix', async () => {
    const r = await tool('get_product', { product_id: 'not-an-id' })
    expect(r?.isError).toBe(true)
    expect(r?.structuredContent?.['error']).toBe('INVALID_INPUT')
  })

  it('refuses a page on another site, a shop with agents off, and an agent past its budget', async () => {
    expect((await mcp('tools/list', {}, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await mcp('tools/list', {}, { agentCalls: false })).status).toBe(429)
    await db.sql`update store set agent_access = false where id = ${stores.us}`
    try {
      expect((await mcp('tools/list')).status).toBe(403)
    } finally {
      await db.sql`update store set agent_access = true where id = ${stores.us}`
    }
  })

  it('asks for sign-in on the account endpoint, and with a token lists that customer’s orders only, in this store only', async () => {
    const unsigned = await mcp('tools/list', {}, { path: '/mcp/account' })
    expect(unsigned.status).toBe(401)
    expect(unsigned.headers.get('www-authenticate')).toContain('resource_metadata="https://columbus.shop.example/.well-known/oauth-protected-resource/mcp/account"')
    const [customer] = await db.sql<{ id: string }[]>`insert into customer (store_id, email, status) values (${stores.us}, 'agent-buyer@example.com', 'active') returning id`
    const client = await withSystemScope(db.sql, (tx) => insertAgentClient(tx, stores.us, 'Claude', ['https://claude.ai/api/mcp/auth_callback']))
    const verifier = 'v'.repeat(43)
    const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const code = 'c'.repeat(64)
    await withSystemScope(db.sql, async (tx) => insertAgentGrant(tx, { codeHash: await hashSessionId(code), clientId: client.id, storeId: stores.us, customerId: customer?.id ?? '', redirectUri: 'https://claude.ai/api/mcp/auth_callback', codeChallenge: challenge, expiresAt: new Date(Date.now() + 60_000) }))
    const found = await resolveShopper(db.sql, new Request(`https://${live}/oauth/token`), live, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const context: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${live}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: null }, couriers: null, allowNewCart: async () => true, now: () => new Date() }
    const exchange = (body: Record<string, string>) => handleAgentRequest(new Request(`https://${live}/oauth/token`, { method: 'POST', body: new URLSearchParams(body) }), new URL(`https://${live}/oauth/token`), context, { allowAgentCall: async () => true })
    const form = { grant_type: 'authorization_code', code, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', client_id: client.id }
    expect((await exchange({ ...form, code_verifier: 'w'.repeat(43) })).status).toBe(400)
    // A wrong verifier spends the code, as a stolen one would.
    await withSystemScope(db.sql, async (tx) => insertAgentGrant(tx, { codeHash: await hashSessionId(code), clientId: client.id, storeId: stores.us, customerId: customer?.id ?? '', redirectUri: form.redirect_uri, codeChallenge: challenge, expiresAt: new Date(Date.now() + 60_000) }))
    const issued = await exchange({ ...form, code_verifier: verifier })
    const accessToken = ((await issued.json()) as { access_token: string }).access_token
    expect(issued.status).toBe(200)
    expect((await exchange({ ...form, code_verifier: verifier })).status).toBe(400)
    // The store sees who connected, once: a refused exchange logs nothing.
    expect(await db.sql`select actor_kind, actor_label, api from activity_log where action = 'customer.agent_connected' and target_id = ${customer?.id ?? ''}`).toEqual([{ actor_kind: 'agent', actor_label: 'Claude', api: 'mcp' }])
    const listed = (await mcp('tools/list', {}, { path: '/mcp/account', bearer: accessToken })).body?.result?.tools ?? []
    expect(listed.map((t) => t.name)).toContain('list_my_orders')
    expect((await tool('list_my_orders', {}, { path: '/mcp/account', bearer: accessToken }))?.structuredContent).toEqual({ orders: [], next_cursor: null })
    // The token's scope is orders.read: no write tool is offered on the account endpoint, nor run when named.
    expect(listed.every((t) => t.annotations.readOnlyHint)).toBe(true)
    for (const name of ['create_cart', 'update_cart', 'create_checkout', 'cancel_order', 'request_return']) expect(listed.map((t) => t.name)).not.toContain(name)
    expect((await mcp('tools/call', { name: 'cancel_order', arguments: { order_id: crypto.randomUUID() } }, { path: '/mcp/account', bearer: accessToken })).body?.error?.code).toBe(-32602)
    // The client, a code and the token are this store's only: on another store they stand for nobody.
    const bearerOn = (storeId: string) => resolveAgentBearer(db.sql, storeId, new Request(`https://${live}/mcp/account`, { headers: { authorization: `Bearer ${accessToken}` } }), new Date())
    expect(await bearerOn(stores.us)).toEqual({ customerId: customer?.id, agent: 'Claude' })
    expect(await bearerOn(stores.other)).toBeNull()
    expect(await withSystemScope(db.sql, (tx) => selectAgentClient(tx, stores.other, client.id))).toBeNull()
    const another = 'd'.repeat(64)
    await withSystemScope(db.sql, async (tx) => insertAgentGrant(tx, { codeHash: await hashSessionId(another), clientId: client.id, storeId: stores.us, customerId: customer?.id ?? '', redirectUri: form.redirect_uri, codeChallenge: challenge, expiresAt: new Date(Date.now() + 60_000) }))
    expect(await withSystemScope(db.sql, async (tx) => takeAgentGrant(tx, stores.other, await hashSessionId(another), new Date()))).toBeNull()
    expect(await withSystemScope(db.sql, async (tx) => takeAgentGrant(tx, stores.us, await hashSessionId(another), new Date()))).toMatchObject({ client_id: client.id })
    // On /mcp the token stands for nobody: no account tools, and writes stay a guest's.
    expect(((await mcp('tools/list', {}, { bearer: accessToken })).body?.result?.tools ?? []).map((t) => t.name)).not.toContain('list_my_orders')
    // An expired code is never exchanged, and an expired token stands for nobody.
    const stale = 'f'.repeat(64)
    await withSystemScope(db.sql, async (tx) => insertAgentGrant(tx, { codeHash: await hashSessionId(stale), clientId: client.id, storeId: stores.us, customerId: customer?.id ?? '', redirectUri: form.redirect_uri, codeChallenge: challenge, expiresAt: new Date(Date.now() - 1_000) }))
    expect((await exchange({ ...form, code: stale, code_verifier: verifier })).status).toBe(400)
    const expired = '9'.repeat(64)
    await withSystemScope(db.sql, async (tx) => insertAgentToken(tx, { tokenHash: await hashSessionId(expired), clientId: client.id, storeId: stores.us, customerId: customer?.id ?? '', expiresAt: new Date(Date.now() - 1_000) }))
    expect(await resolveAgentBearer(db.sql, stores.us, new Request(`https://${live}/mcp/account`, { headers: { authorization: `Bearer ${expired}` } }), new Date())).toBeNull()
    expect((await mcp('tools/list', {}, { path: '/mcp/account', bearer: expired })).status).toBe(401)
  })

  it('ends a token when its assistant gives it up, for that store, client and token only', async () => {
    const found = await resolveShopper(db.sql, new Request(`https://${live}/oauth/revoke`), live, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const context: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${live}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.12', userAgent: null }, couriers: null, allowNewCart: async () => true, now: () => new Date() }
    const revoke = async (body: Record<string, string>) => (await handleAgentRequest(new Request(`https://${live}/oauth/revoke`, { method: 'POST', body: new URLSearchParams(body) }), new URL(`https://${live}/oauth/revoke`), context, { allowAgentCall: async () => true })).status
    const [customer] = await db.sql<{ id: string }[]>`insert into customer (store_id, email, status) values (${stores.us}, 'revoke@example.com', 'active') returning id`
    const [client, another] = await withSystemScope(db.sql, async (tx) => [await insertAgentClient(tx, stores.us, 'Claude', ['https://agent.example/cb']), await insertAgentClient(tx, stores.us, 'Other', ['https://agent.example/cb'])] as const)
    const [gone, kept] = ['1'.repeat(64), '2'.repeat(64)]
    for (const token of [gone, kept]) await withSystemScope(db.sql, async (tx) => insertAgentToken(tx, { tokenHash: await hashSessionId(token), clientId: client.id, storeId: stores.us, customerId: customer?.id ?? '', expiresAt: new Date(Date.now() + 60_000) }))
    const works = async (token: string) => (await mcp('tools/list', {}, { path: '/mcp/account', bearer: token })).status === 200

    // The longest name a client can register under still fits the order it places.
    const wordy = await withSystemScope(db.sql, (tx) => insertAgentClient(tx, stores.us, 'N'.repeat(100), ['https://agent.example/cb']))
    const wordyToken = '8'.repeat(64)
    await withSystemScope(db.sql, async (tx) => insertAgentToken(tx, { tokenHash: await hashSessionId(wordyToken), clientId: wordy.id, storeId: stores.us, customerId: customer?.id ?? '', expiresAt: new Date(Date.now() + 60_000) }))
    const cartToken = await readyCart(1)
    const placed = (await mcp('tools/call', { name: 'create_checkout', arguments: { cart_token: cartToken } }, { bearer: wordyToken })).body?.result
    expect(placed?.isError).toBe(false)
    expect((await db.sql`select agent from "order" where id = ${String(placed?.structuredContent?.['order_id'])}`)[0]).toEqual({ agent: 'N'.repeat(60) })

    expect(await revoke({})).toBe(400)
    // Another client can't end it, another store never finds it, and an unknown token is answered the same.
    expect(await revoke({ token: gone, client_id: another.id })).toBe(200)
    expect(await withSystemScope(db.sql, async (tx) => revokeAgentToken(tx, stores.other, await hashSessionId(gone), null, new Date()))).toBeNull()
    expect(await revoke({ token: '3'.repeat(64) })).toBe(200)
    expect(await works(gone)).toBe(true)

    expect(await revoke({ token: gone, client_id: client.id })).toBe(200)
    expect(await works(gone)).toBe(false)
    expect(await works(kept)).toBe(true)
    // Nor does a token outlive the account it reads, or a new password, which ends every session (ACCESS §2).
    await db.sql`update customer set status = 'unverified' where id = ${customer?.id ?? ''}`
    expect(await works(kept)).toBe(false)
    await db.sql`update customer set status = 'active' where id = ${customer?.id ?? ''}`
    await withSystemScope(db.sql, (tx) => endShopperSessions(tx, customer?.id ?? '', stores.other, new Date()))
    expect(await works(kept)).toBe(true)
    await withSystemScope(db.sql, (tx) => endShopperSessions(tx, customer?.id ?? '', stores.us, new Date()))
    expect(await works(kept)).toBe(false)
    // Asked twice, it is logged once.
    expect(await revoke({ token: gone })).toBe(200)
    expect(await db.sql`select actor_kind, actor_label, api from activity_log where action = 'customer.agent_disconnected' and target_id = ${customer?.id ?? ''}`).toEqual([{ actor_kind: 'agent', actor_label: 'Claude', api: 'mcp' }])
  })

  it('signs the customer in on the authorize page, binding the code to its client, address and PKCE challenge', async () => {
    const found = await resolveShopper(db.sql, new Request(`https://${live}/oauth/authorize`), live, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const context: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${live}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.11', userAgent: null }, couriers: null, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
    const client = await withSystemScope(db.sql, (tx) => insertAgentClient(tx, stores.us, 'Claude', ['https://agent.example/cb']))
    const verifier = 'q'.repeat(43)
    const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const params = { response_type: 'code', client_id: client.id, redirect_uri: 'https://agent.example/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 's1' }
    const authorize = (fields: Record<string, string>) =>
      handleAgentRequest(new Request(`https://${live}/oauth/authorize`, { method: 'POST', body: new URLSearchParams(fields) }), new URL(`https://${live}/oauth/authorize`), context, { allowAgentCall: async () => true })
    const grants = async () => Number((await db.sql<{ n: number }[]>`select count(*)::int as n from agent_grant where client_id = ${client.id}`)[0]?.n)

    // An address the client never registered is never redirected to.
    const elsewhere = await authorize({ ...params, redirect_uri: 'https://evil.example/cb', step: 'start' })
    expect(elsewhere.status).toBe(400)
    expect(elsewhere.headers.get('location')).toBeNull()
    // The name is the app's own claim, so the page says so and shows where the code will go.
    const start = await authorize({ ...params, step: 'start' })
    expect(start.status).toBe(200)
    const shown = await start.text()
    expect(shown).toContain('An app calling itself “Claude”')
    // Nor does taking the store's own name, or markup, make it read as the store.
    const posing = await withSystemScope(db.sql, (tx) => insertAgentClient(tx, stores.us, '<b>Columbus</b>', ['https://agent.example/cb']))
    const posed = await (await authorize({ ...params, client_id: posing.id, step: 'start' })).text()
    expect(posed).toContain('An app calling itself “&#60;b&#62;Columbus&#60;/b&#62;”')
    expect(posed).not.toContain('<b>Columbus')
    expect(shown).toContain('<strong>agent.example</strong>')

    const to = 'oauth-buyer@example.com'
    expect((await authorize({ ...params, step: 'send', to })).status).toBe(200)
    const [mail] = await db.sql<{ payload: unknown; partner_id: string }[]>`select payload, partner_id from outbox where kind = 'email' and payload->>'template' = 'shopper-code' order by created_at desc limit 1`
    const prepared = await withSystemScope(db.sql, (tx) => prepareEmail(tx, { payload: mail?.payload, partnerId: mail?.partner_id ?? null }, { adminHost: 'a', platformHost: 'p', shopDomain: { domain: 'shop.example', suffix: '' } }, new Date()))
    if (!prepared.send) throw new Error('no email')
    const code = /\b(\d{6})\b/.exec(prepared.content.paragraphs.join(' '))?.[1] ?? ''

    // A wrong code issues nothing and goes nowhere.
    const wrong = await authorize({ ...params, step: 'verify', to, code: code === '000000' ? '111111' : '000000' })
    expect(wrong.status).toBe(400)
    expect(wrong.headers.get('location')).toBeNull()
    expect(await grants()).toBe(0)

    const allowed = await authorize({ ...params, step: 'verify', to, code })
    expect(allowed.status).toBe(302)
    const back = new URL(allowed.headers.get('location') ?? '')
    expect(`${back.origin}${back.pathname}`).toBe('https://agent.example/cb')
    expect(back.searchParams.get('state')).toBe('s1')
    expect(back.searchParams.get('iss')).toBe(`https://${live}`)
    const [grant] = await db.sql<{ client_id: string; code_challenge: string; redirect_uri: string; store_id: string; email: string }[]>`
      select g.client_id, g.code_challenge, g.redirect_uri, g.store_id, c.email from agent_grant g join customer c on c.id = g.customer_id where g.client_id = ${client.id}`
    expect(grant).toEqual({ client_id: client.id, code_challenge: challenge, redirect_uri: 'https://agent.example/cb', store_id: stores.us, email: to })

    // The code goes only to its own client, at its own address, with the verifier of its challenge.
    const exchange = (fields: Record<string, string>) => handleAgentRequest(new Request(`https://${live}/oauth/token`, { method: 'POST', body: new URLSearchParams(fields) }), new URL(`https://${live}/oauth/token`), context, { allowAgentCall: async () => true })
    const form = { grant_type: 'authorization_code', code: back.searchParams.get('code') ?? '', redirect_uri: 'https://agent.example/cb', client_id: client.id, code_verifier: verifier }
    const other = await withSystemScope(db.sql, (tx) => insertAgentClient(tx, stores.us, 'Other', ['https://agent.example/cb']))
    expect((await exchange({ ...form, client_id: other.id })).status).toBe(400)
  })

  it('keeps OAuth under the agent budget, and clears clients a day old that hold no code or token', async () => {
    const found = await resolveShopper(db.sql, new Request(`https://${live}/oauth/register`), live, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const context: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${live}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.9', userAgent: null }, couriers: null, allowNewCart: async () => true, now: () => new Date() }
    const register = (allowed: boolean) =>
      handleAgentRequest(new Request(`https://${live}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Budget', redirect_uris: ['https://agent.example/cb'] }) }), new URL(`https://${live}/oauth/register`), context, { allowAgentCall: async () => allowed })
    expect((await register(false)).status).toBe(429)
    // Without an address there is no limit of its own to hold it to, so it is refused.
    const { facts } = context
    context.facts = { ...facts, ip: null }
    expect((await register(true)).status).toBe(429)
    context.facts = facts
    const registered = await register(true)
    expect(registered.status).toBe(201)
    const clientId = ((await registered.json()) as { client_id: string }).client_id

    // The code step's form may end in a redirect to the client, so its CSP allows that origin and no other.
    const authorize = await handleAgentRequest(
      new Request(`https://${live}/oauth/authorize`, { method: 'POST', body: new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: 'https://agent.example/cb', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', step: 'send', to: 'buyer@example.com' }) }),
      new URL(`https://${live}/oauth/authorize`), context, { allowAgentCall: async () => true },
    )
    expect(authorize.headers.get('content-security-policy')).toContain("form-action 'self' https://agent.example;")

    // One address runs out at 30 an hour, and leaves every other one able to register; the address itself is never kept.
    const [mine] = await db.sql<{ registered_from: string }[]>`select registered_from from agent_client where id = ${clientId}`
    expect(mine?.registered_from).toMatch(/^[0-9a-f]{64}$/)
    // Where an earlier client came from is forgotten once its hour has passed.
    const [earlier] = await db.sql<{ id: string }[]>`insert into agent_client (store_id, client_name, redirect_uris, registered_from, created_at) values (${stores.us}, 'Flood', '{https://agent.example/cb}', ${mine?.registered_from ?? null}, now() - interval '61 minutes') returning id`
    await withSystemScope(db.sql, (tx) => forgetRegisteredFrom(tx, new Date(Date.now() - 3_600_000)))
    expect(await db.sql`select registered_from from agent_client where id in (${earlier?.id ?? ''}, ${clientId}) order by created_at`).toEqual([{ registered_from: null }, { registered_from: mine?.registered_from }])
    const flood = (n: number, from: string | null) => db.sql`insert into agent_client (store_id, client_name, redirect_uris, registered_from) select ${stores.us}, 'Flood', '{https://agent.example/cb}', ${from} from generate_series(1, ${n}::int)`
    try {
      await flood(29, mine?.registered_from ?? null)
      expect((await register(true)).status).toBe(429)
      context.facts = { ...context.facts, ip: '203.0.113.10' }
      expect((await register(true)).status).toBe(201)
      // The store's own limit holds however many addresses are used.
      await flood(1000, null)
      expect((await register(true)).status).toBe(429)
    } finally {
      await db.sql`delete from agent_client where store_id = ${stores.us} and client_name = 'Flood'`
    }

    const old = new Date(Date.now() - 2 * 86_400_000)
    const [idle] = await db.sql<{ id: string }[]>`insert into agent_client (store_id, client_name, redirect_uris, created_at) values (${stores.us}, 'Idle', '{https://agent.example/cb}', ${old}) returning id`
    const [used] = await db.sql<{ id: string }[]>`insert into agent_client (store_id, client_name, redirect_uris, created_at) values (${stores.us}, 'Used', '{https://agent.example/cb}', ${old}) returning id`
    const [buyer] = await db.sql<{ id: string }[]>`insert into customer (store_id, email, status) values (${stores.us}, 'purge@example.com', 'active') returning id`
    await withSystemScope(db.sql, async (tx) => insertAgentToken(tx, { tokenHash: await hashSessionId('e'.repeat(64)), clientId: used?.id ?? '', storeId: stores.us, customerId: buyer?.id ?? '', expiresAt: new Date(Date.now() + 86_400_000) }))
    await withSystemScope(db.sql, (tx) => deleteExpiredAgentAuth(tx, new Date()))
    const left = (await db.sql<{ id: string }[]>`select id from agent_client where id in (${idle?.id ?? ''}, ${used?.id ?? ''})`).map((r) => r.id)
    expect(left).toEqual([used?.id])
  })
})

describe('Settings › AI agents on the Store API (docs/api/AGENTS.md §2)', () => {
  const save = (who: 'owner' | 'staff' | 'other', crossStoreListing: boolean, accepted = 'true') =>
    merchant(`mutation { saveAgentSettings(input: { agentAccess: true, crossStoreListing: ${crossStoreListing}, returns: { accepted: ${accepted}, windowDays: 30, shippingPaidBy: "customer", refundMethod: "original_payment" } }) { crossStoreListing returns { accepted windowDays } } }`, who)
  const row = async (storeId: string) => (await db.sql<{ cross_store_listing: boolean; returns_accepted: boolean | null; return_window_days: number | null }[]>`select cross_store_listing, returns_accepted, return_window_days from store where id = ${storeId}`)[0]
  const reset = () => db.sql`update store set cross_store_listing = false, returns_accepted = null, return_window_days = null, return_shipping_paid_by = null, refund_method = null where id in (${stores.us}, ${stores.other})`

  it('lets the Owner save, logged, and refuses Staff, who may read but not write', async () => {
    try {
      expect((await merchant('{ agentSettings { agentAccess crossStoreListing mcpUrl } }', 'staff')).data?.['agentSettings']).toMatchObject({ agentAccess: true, crossStoreListing: false })
      expect((await save('staff', false)).code).toBe('FORBIDDEN')
      expect(await row(stores.us)).toEqual({ cross_store_listing: false, returns_accepted: null, return_window_days: null })
      expect((await save('owner', true)).data?.['saveAgentSettings']).toEqual({ crossStoreListing: true, returns: { accepted: true, windowDays: 30 } })
      expect(await row(stores.us)).toEqual({ cross_store_listing: true, returns_accepted: true, return_window_days: 30 })
      expect((await db.sql`select 1 from activity_log where action = 'store.agents_saved' and store_id = ${stores.us}`).length).toBe(1)
    } finally {
      await reset()
    }
  })

  it('ends every customer’s connected assistant when agents are turned off, for good, in this store only', async () => {
    const connect = async (storeId: string, token: string, code: string) => {
      const [customer] = await db.sql<{ id: string }[]>`insert into customer (store_id, email, status) values (${storeId}, 'connected@example.com', 'active') returning id`
      const expiresAt = new Date(Date.now() + 600_000)
      await withSystemScope(db.sql, async (tx) => {
        const client = await insertAgentClient(tx, storeId, 'Claude', ['https://agent.example/cb'])
        await insertAgentToken(tx, { tokenHash: await hashSessionId(token), clientId: client.id, storeId, customerId: customer?.id ?? '', expiresAt })
        await insertAgentGrant(tx, { codeHash: await hashSessionId(code), clientId: client.id, storeId, customerId: customer?.id ?? '', redirectUri: 'https://agent.example/cb', codeChallenge: 'a'.repeat(43), expiresAt })
      })
    }
    const [ours, theirs] = ['4'.repeat(64), '5'.repeat(64)]
    await connect(stores.us, ours, '6'.repeat(64))
    await connect(stores.other, theirs, '7'.repeat(64))
    const stands = async (storeId: string, token: string) => (await resolveAgentBearer(db.sql, storeId, new Request(`https://${live}/mcp/account`, { headers: { authorization: `Bearer ${token}` } }), new Date())) !== null
    const access = (on: boolean) => merchant(`mutation { saveAgentSettings(input: { agentAccess: ${on}, crossStoreListing: false, returns: {} }) { agentAccess } }`, 'owner')
    try {
      // A save that leaves agents on ends nothing.
      await access(true)
      expect(await stands(stores.us, ours)).toBe(true)
      expect((await access(false)).data?.['saveAgentSettings']).toEqual({ agentAccess: false })
      await access(true)
      expect(await stands(stores.us, ours)).toBe(false)
      expect(await withSystemScope(db.sql, async (tx) => takeAgentGrant(tx, stores.us, await hashSessionId('6'.repeat(64)), new Date()))).toBeNull()
      expect(await stands(stores.other, theirs)).toBe(true)
      expect(await withSystemScope(db.sql, async (tx) => takeAgentGrant(tx, stores.other, await hashSessionId('7'.repeat(64)), new Date()))).not.toBeNull()
    } finally {
      await db.sql`update store set agent_access = true where id = ${stores.us}`
      await reset()
    }
  })

  it('writes only the caller’s own store, and refuses cross-store listing where the partner turned it off', async () => {
    try {
      expect((await save('other', true)).data?.['saveAgentSettings']).toMatchObject({ crossStoreListing: true })
      expect(await row(stores.other)).toEqual({ cross_store_listing: true, returns_accepted: true, return_window_days: 30 })
      expect(await row(stores.us)).toEqual({ cross_store_listing: false, returns_accepted: null, return_window_days: null })
      await db.sql`update partner set cross_store_allowed = false where id = ${t.partnerA}`
      expect((await save('owner', true)).code).toBe('CROSS_STORE_OFF')
      expect(await row(stores.us)).toEqual({ cross_store_listing: false, returns_accepted: null, return_window_days: null })
      expect((await save('owner', false)).data?.['saveAgentSettings']).toMatchObject({ crossStoreListing: false })
    } finally {
      await db.sql`update partner set cross_store_allowed = true where id = ${t.partnerA}`
      await reset()
    }
  })
})

describe('UCP, feeds and cross-store comparison (docs/api/AGENTS.md §6, §8, §9)', () => {
  const contextOf = async (path: string) => {
    const found = await resolveShopper(db.sql, new Request(`https://${live}${path}`), live, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const context: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${live}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: 'ChatGPT-User/1.0' }, couriers: null, payments: wiring, secrets: null, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
    return context
  }
  const ucp = async (name: string, args: Record<string, unknown>) => {
    const request = new Request(`https://${live}/ucp/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })
    const response = await handleAgentRequest(request, new URL(request.url), await contextOf('/ucp/mcp'), { allowAgentCall: async () => true })
    return ((await response.json()) as { result: { structuredContent: Record<string, unknown>; isError: boolean } }).result
  }

  it('publishes a UCP profile naming its MCP checkout binding, and hands the buyer to the provider’s page to pay', async () => {
    const profile = await handleAgentRequest(new Request(`https://${live}/.well-known/ucp`), new URL(`https://${live}/.well-known/ucp`), await contextOf('/.well-known/ucp'), { allowAgentCall: async () => true })
    expect(((await profile.json()) as { ucp: { services: Record<string, { transport: string; endpoint: string }[]> } }).ucp.services['dev.ucp.shopping']?.[0]).toMatchObject({ transport: 'mcp', endpoint: `https://${live}/ucp/mcp` })
    const meta = { 'ucp-agent': { profile: 'https://agent.example/profile' }, 'idempotency-key': crypto.randomUUID() }
    const made = await ucp('create_checkout', {
      checkout: {
        line_items: [{ item: { id: mug }, quantity: 1 }],
        buyer: { email: 'ucp@example.com' },
        fulfillment: { destination: { name: 'Ava', street_address: '1 High St', address_locality: 'New York', address_region: 'NY', postal_code: '10001', address_country: 'US', phone_number: '+12125550100' }, selected: 'flat' },
      },
    })
    expect(made.isError).toBe(false)
    const id = String(made.structuredContent['id'])
    const completed = await ucp('complete_checkout', { meta, id })
    expect(completed.structuredContent).toMatchObject({ status: 'requires_escalation', continue_url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//) })
  })

  it('serves Google’s and the JSON feed, one item per version, with brand and GTIN', async () => {
    await db.sql`update product_version set barcode = '0012345678905' where id = ${mug}`
    await db.sql`update product set brand = 'Buckeye Mugs' where store_id = ${stores.us}`
    const context = await contextOf('/feeds/google.xml')
    const google = await (await handleFeed(new Request(`https://${live}/feeds/google.xml`), new URL(`https://${live}/feeds/google.xml`), context, { cache: null, returnPolicy: async () => null, keep: () => undefined })).text()
    expect(google).toContain(`<g:id>${mug}</g:id>`)
    expect(google).toContain('<g:gtin>0012345678905</g:gtin>')
    expect(google).toContain('<g:brand>Buckeye Mugs</g:brand>')
    const json = (await (await handleFeed(new Request(`https://${live}/feeds/products.json`), new URL(`https://${live}/feeds/products.json`), context, { cache: null, returnPolicy: async () => null, keep: () => undefined })).json()) as { products: { id: string; gtin: string; enable_checkout: boolean }[] }
    expect(json.products.find((p) => p.id === mug)).toMatchObject({ gtin: '0012345678905', enable_checkout: false })
  })

  it('pages a feed past its size, naming the next page until the last, and refuses a cursor not its own', async () => {
    const page = async (url: string) => {
      const response = await handleFeed(new Request(url), new URL(url), await contextOf(new URL(url).pathname), { cache: null, returnPolicy: async () => null, keep: () => undefined, maxProducts: 1 })
      return { status: response.status, text: await response.text() }
    }
    const [extra] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${stores.us}, 'Feed plate', 'feed-plate', 'visible') returning id`
    const [plate] = await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${stores.us}, ${extra?.id ?? ''}, 'P1', 0, false) returning id`
    await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${plate?.id ?? ''}, ${stores.us}, 'USD', 1500)`
    try {
      const seen: string[] = []
      let next: string | null = `https://${live}/feeds/products.json`
      while (next && seen.length < 20) {
        const body = JSON.parse((await page(next)).text) as { next_page: string | null; products: { id: string }[] }
        seen.push(...body.products.map((p) => p.id), 'page')
        next = body.next_page
      }
      expect(next).toBeNull()
      expect(seen.filter((id) => id === mug)).toHaveLength(1)
      expect(seen.filter((id) => id === 'page').length).toBeGreaterThan(1)
      expect((await page(`https://${live}/feeds/google.xml`)).text).toContain('<atom:link rel="next" href="https://')
      expect((await page(`https://${live}/feeds/products.json?after=nonsense`)).status).toBe(400)
    } finally {
      await db.sql`update product set deleted_at = now() where id = ${extra?.id ?? ''}`
    }
  })

  it('serves the JSON feed’s new return policy at once, though the catalogue did not change', async () => {
    const kept = new Map<string, Response>()
    const cache = { match: async (key: Request) => kept.get(key.url)?.clone(), put: async (key: Request, response: Response) => void kept.set(key.url, response) }
    const url = `https://${live}/feeds/products.json`
    const feed = async (accepted: boolean) =>
      ((await (await handleFeed(new Request(url), new URL(url), await contextOf('/feeds/products.json'), { cache, returnPolicy: async () => ({ accepted, windowDays: accepted ? 30 : null, shippingPaidBy: null, refundMethod: null }), keep: () => undefined })).json()) as { return_policy: { accepted: boolean } | null }).return_policy
    expect(await feed(true)).toMatchObject({ accepted: true })
    expect(await feed(false)).toMatchObject({ accepted: false })
  })

  it('lists across stores only those that opted in, matched by GTIN, each naming its own MCP server', async () => {
    const [search] = crossStoreTools(db.sql, { domain: 'shop.example', suffix: '' })
    const run = async () => ((await search?.run({ gtin: '0012345678905' }))?.structured['offers'] ?? []) as { variant_id: string; store_mcp: string | null }[]
    expect(await run()).toEqual([])
    await db.sql`update store set cross_store_listing = true where id = ${stores.us}`
    try {
      expect((await run()).map((o) => o.variant_id)).toEqual([mug])
      expect((await run())[0]?.store_mcp).toBe(`https://${live}/mcp`)
      // Spaces are not a search: they would match every product.
      expect(search?.input.safeParse({ query: '   ' }).success).toBe(false)
      // Each condition of the read on its own hides the store's offer (§6).
      const product = (await db.sql<{ product_id: string }[]>`select product_id from product_version where id = ${mug}`)[0]?.product_id ?? ''
      const hides = async (change: () => Promise<unknown>, undo: () => Promise<unknown>) => {
        await change()
        try {
          expect(await run()).toEqual([])
        } finally {
          await undo()
        }
        expect((await run()).map((o) => o.variant_id)).toEqual([mug])
      }
      await hides(() => db.sql`update partner set cross_store_allowed = false where id = ${t.partnerA}`, () => db.sql`update partner set cross_store_allowed = true where id = ${t.partnerA}`)
      await hides(() => db.sql`update store set agent_access = false where id = ${stores.us}`, () => db.sql`update store set agent_access = true where id = ${stores.us}`)
      await hides(() => db.sql`update store set status = 'suspended', suspended_at = now(), suspended_reason = 'Test', suspended_previous_status = 'active' where id = ${stores.us}`, () => db.sql`update store set status = 'active', suspended_at = null, suspended_reason = null, suspended_previous_status = null where id = ${stores.us}`)
      await hides(() => db.sql`update product set visibility = 'hidden' where id = ${product}`, () => db.sql`update product set visibility = 'visible' where id = ${product}`)
      await hides(() => db.sql`update product set approval_status = 'pending' where id = ${product}`, () => db.sql`update product set approval_status = null where id = ${product}`)
      await hides(() => db.sql`update product set is_sample = true where id = ${product}`, () => db.sql`update product set is_sample = false where id = ${product}`)
      await hides(() => db.sql`update product_version set visibility = 'hidden' where id = ${mug}`, () => db.sql`update product_version set visibility = 'visible' where id = ${mug}`)

      // Pages: a second store's offer for the same GTIN comes on the next page, through the cursor.
      const [p2] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${stores.other}, 'Mug', 'mug', 'visible') returning id`
      const [v2] = await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock, barcode) values (${stores.other}, ${p2?.id ?? ''}, 'M1', 0, false, '0012345678905') returning id`
      await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${v2?.id ?? ''}, ${stores.other}, 'USD', 2500)`
      await db.sql`update store set cross_store_listing = true where id = ${stores.other}`
      try {
        const first = (await search?.run({ gtin: '0012345678905', limit: 1 }))?.structured as { offers: { variant_id: string }[]; next_cursor: string | null }
        expect(first.offers.map((o) => o.variant_id)).toEqual([mug])
        const second = (await search?.run({ gtin: '0012345678905', limit: 1, cursor: first.next_cursor ?? '' }))?.structured as { offers: { variant_id: string }[]; next_cursor: string | null }
        expect(second).toEqual({ offers: [expect.objectContaining({ variant_id: v2?.id })], next_cursor: null })
        expect((await search?.run({ gtin: '0012345678905', cursor: 'not-a-cursor' }))?.isError).toBe(true)
      } finally {
        await db.sql`update store set cross_store_listing = false where id = ${stores.other}`
        await db.sql`update product set deleted_at = now() where id = ${p2?.id ?? ''}`
      }
    } finally {
      await db.sql`update store set cross_store_listing = false where id = ${stores.us}`
    }
  })
})
