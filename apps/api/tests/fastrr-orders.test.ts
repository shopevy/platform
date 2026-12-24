import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import { secretBox, type SecretBox } from '#auth/secretBox'
import { resolveShopper } from '#auth/shopCaller'
import type { FastrrOrder } from '#core/fastrr'
import { placeFromFastrr } from '#engine/modules/fastrr/index'
import { fastrrHookOf, handleFastrrHook } from '#hooks/fastrr'
import { fastrrOrderDeliverer } from '#jobs/queues/deliverers/fastrrOrder'
import { GiveUp } from '#jobs/queues/outbox-relay'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { connectFastrrDirectly, fakeFastrr, fastrrOrderFor, fastrrWiring } from './support/fastrr'
import { seedTenants, type Tenants } from './support/fixtures'

// Fastrr's order places ours (THIRD-PARTY-ACCESS §3.3): its unsigned webhook only names an order this store opened, which
// is queued at most twice, before and once paid; the deliverer reads the order back over Fastrr's signed API and places the frozen cart once,
// cash on delivery or paid, or refuses it for the merchant when the items or the cart no longer match.

let db: TestDatabase
let t: Tenants
let secrets: SecretBox
const fake = fakeFastrr()
const stores = { jaipur: '', surat: '' }
const hosts = { jaipur: 'jaipur.shop.example', surat: 'surat.shop.example' }
const versions = { jaipur: '', surat: '' }
type Shop = keyof typeof stores

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))))
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  for (const [key, name] of [['jaipur', 'Jaipur'], ['surat', 'Surat']] as const) {
    const storeId = (await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, ${name}, ${key}, 'IN', 'INR', 'active') returning id`)[0]?.id ?? ''
    stores[key] = storeId
    const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${storeId}, 'Kurta', 'kurta', 'visible') returning id`
    versions[key] = (await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${storeId}, ${p?.id ?? ''}, 'K1', 0, true) returning id`)[0]?.id ?? ''
    await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${versions[key]}, ${storeId}, 'INR', 100000)`
    await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) select ${versions[key]}, w.id, ${storeId}, 50 from warehouse w where w.store_id = ${storeId} and w.is_default`
    await db.sql`insert into store_shipping (store_id, flat_enabled, flat_amount, pickup_enabled, pickup_hours, currency, area_mode, saved_at, revision)
      values (${storeId}, true, 5000, false, null, 'INR', 'everywhere', now(), 1)
      on conflict (store_id) do update set flat_enabled = excluded.flat_enabled, flat_amount = excluded.flat_amount, pickup_enabled = excluded.pickup_enabled, pickup_hours = excluded.pickup_hours, currency = excluded.currency, area_mode = excluded.area_mode, saved_at = excluded.saved_at, revision = excluded.revision`
    await db.sql`insert into payment_provider_account (store_id, provider, status) values (${storeId}, 'cod', 'live') on conflict do nothing`
    await connectFastrrDirectly(db.sql, secrets, storeId)
  }
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const shop = async (on: Shop, source: string, cart: string | null = null) => {
  const host = hosts[on]
  const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers: cart ? { 'x-shop-cart': cart } : {} }), host, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${host}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: null }, couriers: null, payments: fastrrWiring(fake), secrets, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}

/** A guest's cart of kurtas opened in Fastrr: its token, its id, and what Fastrr was sent. */
const open = async (on: Shop = 'jaipur', quantity = 1, ready = false) => {
  const token = ((await shop(on, `mutation { addToCart(versionId: "${versions[on]}", quantity: ${quantity}) { cartToken } }`)).data?.['addToCart'] as { cartToken: string }).cartToken
  await shop(on, 'mutation { setCartContact(email: "asha@example.com", phone: "+919845022113") { cart { id } } }', token)
  if (ready) {
    await shop(on, 'mutation { setShippingAddress(address: { name: "Asha", line1: "12 MG Road", city: "Pune", region: "Maharashtra", postalCode: "411001", country: "IN", phone: "+919800000000" }) { cart { id } } }', token)
    await shop(on, 'mutation { setShippingOption(option: "flat") { cart { id } } }', token)
    await shop(on, 'mutation { checkout { id } }', token)
  }
  const cartId = ((await shop(on, '{ cart { id } }', token)).data?.['cart'] as { id: string }).id
  const begun = await shop(on, 'mutation { startFastrrCheckout { token } }', token)
  expect(begun.code).toBeUndefined()
  const started = fake.calls.start.at(-1)
  if (!started) throw new Error('Fastrr was not opened')
  return { token, cartId, started, fastrrOrderId: started.fastrrOrderId }
}

let hookAllowed = true
const hook = async (path: string, body: string, method = 'POST') => {
  const found = fastrrHookOf(path)
  if (!found) return 404
  const request = new Request(`https://hooks.acme.example${path}`, method === 'POST' ? { method, body } : { method })
  return (await handleFastrrHook(request, found, { sql: db.sql }, async () => hookAllowed)).status
}
const notify = (on: Shop | string, orderId: string, status: string | null = 'SUCCESS') =>
  hook(`/checkout/fastrr/${on in stores ? stores[on as Shop] : on}`, JSON.stringify({ order_id: orderId, status }))
const queued = (fastrrOrderId: string) =>
  db.sql<{ store_id: string; partner_id: string; payload: unknown }[]>`select store_id, partner_id, payload from outbox where kind = 'fastrr.order' and payload ->> 'fastrrOrderId' = ${fastrrOrderId}`

const deliverer = () => fastrrOrderDeliverer({ sql: db.sql, activity: activityLog, secrets, api: fake.api, now: () => new Date() })
const deliver = (fastrrOrderId: string, on: Shop = 'jaipur') =>
  deliverer().deliver({ id: crypto.randomUUID(), kind: 'fastrr.order', idempotencyKey: `${fastrrOrderId}:SUCCESS`, payload: { fastrrOrderId }, partnerId: t.partnerA, storeId: stores[on], attempt: 0 }, AbortSignal.timeout(10_000))
const answer = (opened: Awaited<ReturnType<typeof open>>, o: Partial<FastrrOrder> = {}) => {
  const order = fastrrOrderFor(opened.started, o)
  fake.orders.set(opened.fastrrOrderId, order)
  return order
}

const orderOf = async (id: string) =>
  (await db.sql<{ state: string; payment_state: string; payment_method: string | null; stock_reserved: boolean; shipping: string; discount: string; total: string; email: string | null; phone: string | null; line1: string | null; number: string | null }[]>`
    select state, payment_state, payment_method, stock_reserved, shipping_amount::text as shipping, discount_amount::text as discount, total_amount::text as total,
      email, phone, shipping_address ->> 'line1' as line1, number
    from "order" where id = ${id}`)[0]
const paymentsOf = (id: string) =>
  db.sql<{ provider: string; kind: string; state: string; amount: string; provider_ref: string | null; provider_payment_id: string | null; mode: string }[]>`
    select provider, kind, state, amount::text as amount, provider_ref, provider_payment_id, mode from payment where order_id = ${id}`
const checkoutOf = async (fastrrOrderId: string, on: Shop = 'jaipur') =>
  (await db.sql<{ state: string; refusal: string | null }[]>`select state, refusal from fastrr_checkout where store_id = ${stores[on]} and fastrr_order_id = ${fastrrOrderId}`)[0]
const logged = (targetId: string, action: string) =>
  db.sql<{ actor_kind: string; actor_id: string | null; reason: string | null; result: string }[]>`select actor_kind, actor_id, reason, result from activity_log where target_id = ${targetId} and action = ${action} order by occurred_at`
const reserved = async (on: Shop) => Number((await db.sql<{ n: string }[]>`select coalesce(sum(reserved), 0)::text as n from stock_level where version_id = ${versions[on]}`)[0]?.n)

describe('Fastrr’s order webhook', () => {
  it('answers 400 alike for a store that doesn’t exist, an order the store never opened, and a body that names none', async () => {
    const opened = await open()
    expect(await notify(crypto.randomUUID(), opened.fastrrOrderId)).toBe(400)
    expect(await notify('jaipur', 'fastrr_never_opened')).toBe(400)
    expect(await hook(`/checkout/fastrr/${stores.jaipur}`, 'not json')).toBe(400)
    expect(await hook(`/checkout/fastrr/${stores.jaipur}`, JSON.stringify({ order_id: 'x' }))).toBe(400)
    expect(await hook(`/checkout/fastrr/${stores.jaipur}`, JSON.stringify({ status: 'SUCCESS' }))).toBe(400)
    expect(await hook('/checkout/fastrr/not-a-store', JSON.stringify({ order_id: opened.fastrrOrderId }))).toBe(404)
    expect(await hook(`/checkout/fastrr/${stores.jaipur}`, '', 'GET')).toBe(405)
    expect(await queued(opened.fastrrOrderId)).toEqual([])
  })

  it('never takes one store’s Fastrr order on another store’s address', async () => {
    const jaipur = await open('jaipur')
    const surat = await open('surat')
    expect(await notify('surat', jaipur.fastrrOrderId)).toBe(400)
    expect(await notify('jaipur', surat.fastrrOrderId)).toBe(400)
    expect(await queued(jaipur.fastrrOrderId)).toEqual([])
    expect(await queued(surat.fastrrOrderId)).toEqual([])
    // Each on its own store's address is taken, queued for that store.
    expect(await notify('surat', surat.fastrrOrderId)).toBe(200)
    expect(await queued(surat.fastrrOrderId)).toEqual([{ store_id: stores.surat, partner_id: t.partnerA, payload: { fastrrOrderId: surat.fastrrOrderId } }])
  })

  it('queues at most two reads per order, before and once it is paid, whatever statuses the unsigned body claims', async () => {
    const opened = await open()
    for (const status of ['PENDING', 'INITIATED', 'made_up_status', null]) expect(await notify('jaipur', opened.fastrrOrderId, status)).toBe(200)
    expect(await queued(opened.fastrrOrderId)).toHaveLength(1)
    expect(await notify('jaipur', opened.fastrrOrderId, 'SUCCESS')).toBe(200)
    expect(await notify('jaipur', opened.fastrrOrderId, 'success')).toBe(200)
    expect(await queued(opened.fastrrOrderId)).toHaveLength(2)
    expect(await queued(opened.fastrrOrderId)).toContainEqual({ store_id: stores.jaipur, partner_id: t.partnerA, payload: { fastrrOrderId: opened.fastrrOrderId } })
    // The webhook alone places nothing: the read back does.
    expect((await orderOf(opened.cartId))?.state).toBe('cart')
  })

  it('is limited before anything is read', async () => {
    const opened = await open()
    hookAllowed = false
    try {
      expect(await notify('jaipur', opened.fastrrOrderId)).toBe(429)
    } finally {
      hookAllowed = true
    }
    expect(await queued(opened.fastrrOrderId)).toEqual([])
  })
})

describe('Placing the order Fastrr took', () => {
  it('places a cash-on-delivery order once: stock held, Fastrr’s delivery and COD charge, its total, contact and address', async () => {
    const before = await reserved('jaipur')
    const opened = await open('jaipur', 2)
    answer(opened, { paymentType: 'cod', shipping: 5000n, codCharges: 3000n })
    await deliver(opened.fastrrOrderId)
    // Read back with the store's own keys, opened from their seal.
    expect(fake.calls.order.at(-1)).toEqual({ account: { apiKey: 'fastrr-api-key-1234', secretKey: 'fastrr-secret-key' }, fastrrOrderId: opened.fastrrOrderId })
    expect(await orderOf(opened.cartId)).toMatchObject({
      state: 'placed',
      payment_state: 'pending',
      payment_method: 'cod',
      stock_reserved: true,
      shipping: '8000',
      discount: '0',
      total: '208000',
      email: 'meera@example.com',
      phone: '+919811122233',
      line1: '7 Residency Road',
      number: expect.any(String) as string,
    })
    expect(await reserved('jaipur')).toBe(before + 2)
    expect(await db.sql`select quantity, (reserved_warehouse_id is not null) as held from order_line where order_id = ${opened.cartId}`).toEqual([{ quantity: 2, held: true }])
    expect(await paymentsOf(opened.cartId)).toEqual([{ provider: 'cod', kind: 'cod', state: 'pending', amount: '208000', provider_ref: opened.fastrrOrderId, provider_payment_id: null, mode: 'live' }])
    expect(await checkoutOf(opened.fastrrOrderId)).toEqual({ state: 'placed', refusal: null })
    expect(await logged(opened.cartId, 'order.placed')).toEqual([{ actor_kind: 'anonymous', actor_id: null, reason: 'fastrr', result: 'success' }])
    expect(await logged(opened.cartId, 'payment.amount_mismatch')).toEqual([])
    expect(await logged(opened.cartId, 'order.paid')).toEqual([])
  })

  it('places a prepaid order paid through Fastrr, its own discount taken off and the gateway’s transaction kept', async () => {
    const opened = await open()
    answer(opened, { paymentType: 'prepaid', shipping: 0n, fastrrDiscount: 5000n, transactionId: 'txn_8812' })
    await deliver(opened.fastrrOrderId)
    expect(await orderOf(opened.cartId)).toMatchObject({ state: 'placed', payment_state: 'paid', payment_method: 'fastrr', shipping: '0', discount: '5000', total: '95000' })
    expect(await paymentsOf(opened.cartId)).toEqual([{ provider: 'fastrr', kind: 'card', state: 'captured', amount: '95000', provider_ref: opened.fastrrOrderId, provider_payment_id: 'txn_8812', mode: 'live' }])
    expect(await db.sql`select label, amount::text as amount, promotion_id from order_adjustment where order_id = ${opened.cartId} and kind = 'discount'`).toEqual([{ label: 'Shiprocket Checkout', amount: '5000', promotion_id: null }])
    expect(await logged(opened.cartId, 'order.paid')).toEqual([{ actor_kind: 'provider', actor_id: 'fastrr', reason: null, result: 'success' }])
    expect(await logged(opened.cartId, 'payment.amount_mismatch')).toEqual([])
  })

  it('changes nothing when the same order is delivered again', async () => {
    const opened = await open()
    answer(opened, { paymentType: 'prepaid', transactionId: 'txn_9001' })
    await deliver(opened.fastrrOrderId)
    const placed = await orderOf(opened.cartId)
    const reads = fake.calls.order.length
    await deliver(opened.fastrrOrderId)
    expect(await placeFromFastrr({ sql: db.sql, activity: activityLog, secrets, api: fake.api, now: () => new Date() }, stores.jaipur, opened.fastrrOrderId)).toBe('already')
    // Settled already: Fastrr isn't asked again.
    expect(fake.calls.order).toHaveLength(reads)
    expect(await orderOf(opened.cartId)).toEqual(placed)
    expect(await paymentsOf(opened.cartId)).toHaveLength(1)
    expect(await logged(opened.cartId, 'order.placed')).toHaveLength(1)
    expect(await logged(opened.cartId, 'order.paid')).toHaveLength(1)
  })

  it('throws, so the relay tries again, while Fastrr’s order isn’t final, and places nothing until it is', async () => {
    const opened = await open()
    for (const status of ['OTHER', 'FAILED'] as const) {
      answer(opened, { status })
      const error: unknown = await deliver(opened.fastrrOrderId).then(() => null, (e: unknown) => e)
      expect(error).toBeInstanceOf(Error)
      expect(error).not.toBeInstanceOf(GiveUp)
    }
    expect((await orderOf(opened.cartId))?.state).toBe('cart')
    expect(await paymentsOf(opened.cartId)).toEqual([])
    expect(await checkoutOf(opened.fastrrOrderId)).toEqual({ state: 'open', refusal: null })
    answer(opened, { status: 'SUCCESS' })
    await deliver(opened.fastrrOrderId)
    expect((await orderOf(opened.cartId))?.state).toBe('placed')
  })

  it('refuses an order whose items aren’t the cart’s, for the merchant to see, and places nothing', async () => {
    const before = await reserved('jaipur')
    const opened = await open()
    answer(opened, { items: [{ variantId: versions.jaipur, quantity: 3 }] })
    await deliver(opened.fastrrOrderId)
    expect((await orderOf(opened.cartId))?.state).toBe('cart')
    expect(await paymentsOf(opened.cartId)).toEqual([])
    expect(await reserved('jaipur')).toBe(before)
    expect(await checkoutOf(opened.fastrrOrderId)).toEqual({ state: 'refused', refusal: 'items_changed' })
    expect(await logged(opened.fastrrOrderId, 'fastrr.order_refused')).toEqual([{ actor_kind: 'provider', actor_id: 'fastrr', reason: 'items_changed', result: 'failed' }])
    // Refused once is settled: a later delivery reads nothing more.
    await deliver(opened.fastrrOrderId)
    expect(await logged(opened.fastrrOrderId, 'fastrr.order_refused')).toHaveLength(1)
  })

  it('refuses an order whose cart was placed through the store’s own checkout meanwhile', async () => {
    const opened = await open('jaipur', 1, true)
    const own = await shop('jaipur', 'mutation { placeOrder(provider: "cod") { orderId } }', opened.token)
    expect(own.code).toBeUndefined()
    const placed = await orderOf(opened.cartId)
    expect(placed?.state).toBe('placed')
    answer(opened, { paymentType: 'prepaid', transactionId: 'txn_late' })
    await deliver(opened.fastrrOrderId)
    expect(await checkoutOf(opened.fastrrOrderId)).toEqual({ state: 'refused', refusal: 'cart_gone' })
    expect(await logged(opened.fastrrOrderId, 'fastrr.order_refused')).toEqual([{ actor_kind: 'provider', actor_id: 'fastrr', reason: 'cart_gone', result: 'failed' }])
    // The order the store's own checkout placed is untouched.
    expect(await orderOf(opened.cartId)).toEqual(placed)
    expect((await paymentsOf(opened.cartId)).map((p) => p.provider)).toEqual(['cod'])
  })

  it('places an order whose total differs from ours, and logs the difference', async () => {
    const opened = await open()
    const expected = fastrrOrderFor(opened.started).total
    answer(opened, { total: expected + 2500n })
    await deliver(opened.fastrrOrderId)
    expect(await orderOf(opened.cartId)).toMatchObject({ state: 'placed', total: String(expected + 2500n) })
    expect(await logged(opened.cartId, 'payment.amount_mismatch')).toEqual([{ actor_kind: 'provider', actor_id: 'fastrr', reason: `INR ${expected + 2500n}`, result: 'failed' }])
  })

  it('logs even a single paisa less than ours, so an underpayment is never left unrecorded', async () => {
    const opened = await open()
    const expected = fastrrOrderFor(opened.started).total
    answer(opened, { total: expected - 1n })
    await deliver(opened.fastrrOrderId)
    expect(await orderOf(opened.cartId)).toMatchObject({ state: 'placed', total: String(expected - 1n) })
    expect(await logged(opened.cartId, 'payment.amount_mismatch')).toEqual([{ actor_kind: 'provider', actor_id: 'fastrr', reason: `INR ${expected - 1n}`, result: 'failed' }])
  })

  it('gives up on an order no checkout of the store’s opened, and on a payload it can’t read', async () => {
    await expect(deliver('fastrr_never_opened')).rejects.toBeInstanceOf(GiveUp)
    const surat = await open('surat')
    // Another store's Fastrr order, delivered for this store: nothing of it is read or placed.
    const reads = fake.calls.order.length
    await expect(deliver(surat.fastrrOrderId, 'jaipur')).rejects.toBeInstanceOf(GiveUp)
    expect(fake.calls.order).toHaveLength(reads)
    expect((await orderOf(surat.cartId))?.state).toBe('cart')
    await expect(deliverer().deliver({ id: crypto.randomUUID(), kind: 'fastrr.order', idempotencyKey: 'k', payload: { fastrrOrderId: 'bad id!' }, partnerId: t.partnerA, storeId: stores.jaipur, attempt: 0 }, AbortSignal.timeout(5000))).rejects.toBeInstanceOf(GiveUp)
  })
})
