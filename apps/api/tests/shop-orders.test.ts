import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { resolveShopper } from '#auth/shopCaller'
import { hashSessionId } from '#auth/session'
import { resolveStoreStanding, storeHeader, supplierHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import type { TenantContext } from '#core/tenancy'
import { withScope, withSystemScope } from '#db/scoped/index'
import { createCheckout, releaseUnpaidOrders } from '#engine/modules/checkout/index'
import { activityLog } from '#saas/activity/index'
import { productWithChoices } from './support/catalogue'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #309 (SAPI 10), part 1: placing an order and the ways paid later (PLATFORM-PROMPT §5.4; FIRST-RELEASE §1): the
// snapshot and number, stock held at placement and checked again under lock, "Mark as paid", and the 3-day transfer release.

let db: TestDatabase
let t: Tenants
const stores = { india: '', other: '' }
const host = 'jaipur.shop.example'
let kurta = ''
const cookies: Record<'owner' | 'manager' | 'staff' | 'other', string> = { owner: '', manager: '', staff: '', other: '' }

const store = async (name: string, code: string) =>
  (await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, ${name}, ${code}, 'IN', 'INR', 'active') returning id`)[0]?.id ?? ''

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  stores.india = await store('Jaipur', 'jaipur')
  stores.other = await store('Surat', 'surat')
  await db.sql`update store set order_prefix = 'JP-', next_order_number = 1001 where id = ${stores.india}`
  const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${stores.india}, 'Kurta', 'kurta', 'visible') returning id`
  kurta = (await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${stores.india}, ${p?.id ?? ''}, 'K1', 0, true) returning id`)[0]?.id ?? ''
  await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${kurta}, ${stores.india}, 'INR', 100000)`
  await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) select ${kurta}, w.id, ${stores.india}, 3 from warehouse w where w.store_id = ${stores.india} and w.is_default`
  await db.sql`insert into store_shipping (store_id, flat_enabled, flat_amount, pickup_enabled, pickup_hours, currency, area_mode, saved_at, revision)
    values (${stores.india}, true, 5000, true, 'Mon–Sat', 'INR', 'everywhere', now(), 1)
    on conflict (store_id) do update set flat_enabled = excluded.flat_enabled, flat_amount = excluded.flat_amount, pickup_enabled = excluded.pickup_enabled, pickup_hours = excluded.pickup_hours, currency = excluded.currency, area_mode = excluded.area_mode, saved_at = excluded.saved_at, revision = excluded.revision`
  const person = async (storeId: string, email: string, role: string) => {
    const [u] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, ${email}, 'P', 'active') returning id`
    await db.sql`insert into membership (user_id, store_id, role_key, status) values (${u?.id ?? ''}, ${storeId}, ${role}, 'active')`
    return withSystemScope(db.sql, (tx) => createUserSession(tx, { id: u?.id ?? '', partnerId: t.partnerA }, new Date()))
  }
  cookies.owner = await person(stores.india, 'owner@jaipur.example', 'owner')
  cookies.manager = await person(stores.india, 'manager@jaipur.example', 'manager')
  cookies.staff = await person(stores.india, 'staff@jaipur.example', 'staff')
  cookies.other = await person(stores.other, 'owner@surat.example', 'owner')
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const shop = async (source: string, cart: string | null = null, market: string | null = null) => {
  const headers = { ...(cart ? { 'x-shop-cart': cart } : {}), ...(market ? { 'x-shop-market': market } : {}) }
  const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers }), host, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${host}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: null }, couriers: null, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const merchant = async (source: string, who: keyof typeof cookies, as: { support?: 'read' } = {}) => {
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const headers = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: who === 'other' ? stores.other : stores.india }
  const resolved = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, new Date(), activityLog, facts)
  // Acting through a read-only support session (ACCESS §8), as store-catalog-import.test.ts does.
  const standing = as.support && resolved.kind === 'acting'
    ? { ...resolved, caller: { ...resolved.caller, context: { ...resolved.caller.context, caller: { kind: 'support' as const, supportSessionId: crypto.randomUUID(), partnerUserId: crypto.randomUUID(), access: as.support } } } }
    : resolved
  const contextValue: StoreContext = { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, now: () => new Date() }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
/** A guest's cart of this many of a version (kurtas unless named), ready to pay with the flat delivery rate. */
const readyCart = async (quantity: number, versionId = kurta) => {
  const token = ((await shop(`mutation { addToCart(versionId: "${versionId}", quantity: ${quantity}) { cartToken } }`)).data?.['addToCart'] as { cartToken: string }).cartToken
  await shop('mutation { setCartContact(email: "asha@example.com") { cart { id } } }', token)
  await shop('mutation { setShippingAddress(address: { name: "Asha", line1: "12 MG Road", city: "Pune", region: "Maharashtra", postalCode: "411001", country: "IN", phone: "+919800000000", latitude: 18.5204, longitude: 73.8567 }) { cart { id } } }', token)
  await shop('mutation { setShippingOption(option: "flat") { cart { id } } }', token)
  await shop('mutation { checkout { id } }', token)
  return token
}
const place = (token: string, provider: string, market: string | null = null) => shop(`mutation { placeOrder(provider: "${provider}") { orderId number total { amount } provider instructions } }`, token, market)
const reserved = async () => (await db.sql<{ reserved: number }[]>`select reserved from stock_level where version_id = ${kurta}`)[0]?.reserved

describe('Settings › Payment setup', () => {
  it('lists India’s providers, and turns on cash on delivery and a transfer with its bank details', async () => {
    expect(((await merchant('{ gateways { provider live connectable } }', 'owner')).data?.['gateways'] as { provider: string }[]).map((m) => m.provider)).toEqual(['razorpay', 'cashfree', 'phonepe', 'cod', 'bank_transfer'])
    expect((await merchant('mutation { connectGateway(provider: "bank_transfer") }', 'owner')).code).toBe('METHOD_UNAVAILABLE')
    expect((await merchant('mutation { connectGateway(provider: "stripe") }', 'owner')).code).toBe('METHOD_UNAVAILABLE')
    expect((await merchant('mutation { connectGateway(provider: "cod") }', 'manager')).code).toBe('FORBIDDEN')
    expect((await merchant('mutation { connectGateway(provider: "cod") }', 'owner')).data?.['connectGateway']).toBe(true)
    expect((await merchant('mutation { connectGateway(provider: "bank_transfer", bankDetails: "HDFC 50100 IFSC HDFC0001") }', 'owner')).data?.['connectGateway']).toBe(true)
    expect((await shop('{ paymentOptions { provider kind instructions } }')).data?.['paymentOptions']).toEqual([
      { provider: 'cod', kind: 'cod', instructions: null },
      { provider: 'bank_transfer', kind: 'bank_transfer', instructions: 'HDFC 50100 IFSC HDFC0001' },
    ])
  })
})

describe('ways to pay by the shopper’s market (#1933)', () => {
  const options = async (market: string | null) => ((await shop('{ paymentOptions { provider } }', null, market)).data?.['paymentOptions'] as { provider: string }[]).map((o) => o.provider)
  let uk = ''
  let surat = ''
  beforeAll(async () => {
    uk = (await db.sql<{ id: string }[]>`insert into market (store_id, name, countries, currency, language) values (${stores.india}, 'UK', '["GB"]', 'INR', 'en-GB') returning id`)[0]?.id ?? ''
    surat = (await db.sql<{ id: string }[]>`insert into market (store_id, name, countries, currency, language) values (${stores.other}, 'UK', '["GB"]', 'INR', 'en-GB') returning id`)[0]?.id ?? ''
  })

  it('offers cash on delivery in the Home market (India), and with no market picked', async () => {
    const home = (await db.sql<{ id: string }[]>`select id from market where store_id = ${stores.india} and is_primary`)[0]?.id ?? ''
    expect(await options(home)).toEqual(['cod', 'bank_transfer'])
    expect(await options(null)).toEqual(['cod', 'bank_transfer'])
  })

  it('leaves cash on delivery out in a market without India, keeps the transfer, and refuses a cash-on-delivery order there', async () => {
    expect(await options(uk)).toEqual(['bank_transfer'])
    const token = await readyCart(1)
    expect((await place(token, 'cod', uk)).code).toBe('METHOD_UNAVAILABLE')
    expect(await reserved()).toBe(0)
  })

  it('never takes another store’s market: the shopper gets this store’s primary market, here outside India', async () => {
    await db.sql`update market set countries = '["FR"]' where store_id = ${stores.india} and is_primary`
    try {
      expect(await options(surat)).toEqual(['bank_transfer'])
      expect(await options(null)).toEqual(['bank_transfer'])
    } finally {
      await db.sql`update market set countries = '["IN"]' where store_id = ${stores.india} and is_primary`
    }
  })

  it('falls back to the primary market when the picked one is inactive or deleted', async () => {
    for (const change of [db.sql`update market set status = 'inactive' where id = ${uk}`, db.sql`update market set deleted_at = now() where id = ${uk}`]) {
      await change
      try {
        expect(await options(uk)).toEqual(['cod', 'bank_transfer'])
      } finally {
        await db.sql`update market set status = 'active', deleted_at = null where id = ${uk}`
      }
    }
  })
})

let order = ''
let orderToken = ''

describe('a store outside India and the US', () => {
  it('takes no payment at launch: no providers listed, a transfer refused (FIRST-RELEASE §1)', async () => {
    await db.sql`update store set country = 'DE' where id = ${stores.other}`
    try {
      expect((await merchant('{ gateways { provider } }', 'other')).data?.['gateways']).toEqual([])
      expect((await merchant('mutation { connectGateway(provider: "bank_transfer", bankDetails: "IBAN DE00") }', 'other')).code).toBe('METHOD_UNAVAILABLE')
    } finally {
      await db.sql`update store set country = 'IN' where id = ${stores.other}`
    }
  })
})

describe('placing an order', () => {
  it('refuses a cart that isn’t ready, and a way the store doesn’t take', async () => {
    const token = ((await shop(`mutation { addToCart(versionId: "${kurta}", quantity: 1) { cartToken } }`)).data?.['addToCart'] as { cartToken: string }).cartToken
    expect((await place(token, 'cod')).code).toBe('NOT_READY')
    const ready = await readyCart(1)
    expect((await place(ready, 'razorpay')).code).toBe('METHOD_UNAVAILABLE')
  })

  it('places a cash-on-delivery order: numbered, snapshotted at today’s price, its stock held at once', async () => {
    orderToken = await readyCart(2)
    const placed = (await place(orderToken, 'cod')).data?.['placeOrder'] as { orderId: string; number: string; total: { amount: string }; provider: string }
    expect(placed).toMatchObject({ number: 'JP-1001', total: { amount: '205000' }, provider: 'cod' })
    order = placed.orderId
    expect(await db.sql`select shipping_address->'latitude' as latitude, shipping_address->'longitude' as longitude from "order" where id = ${order}`).toEqual([{ latitude: 18.5204, longitude: 73.8567 }])
    expect(await reserved()).toBe(2)
    await db.sql`update version_price set amount = 999999 where version_id = ${kurta}`
    const seen = (await shop(`{ order(id: "${order}") { number state paymentState lines { quantity unitPrice { amount } } shipping { amount } total { amount } } }`, orderToken)).data?.['order']
    expect(seen).toEqual({ number: 'JP-1001', state: 'placed', paymentState: 'pending', lines: [{ quantity: 2, unitPrice: { amount: '100000' } }], shipping: { amount: '5000' }, total: { amount: '205000' } })
    await db.sql`update version_price set amount = 100000 where version_id = ${kurta}`
    // No English is written into the snapshot: the storefront words flat delivery and tax in the shopper's language.
    expect((await shop(`{ order(id: "${order}") { shippingOption shippingMethod } }`, orderToken)).data?.['order']).toEqual({ shippingOption: 'flat', shippingMethod: null })
    expect(await db.sql`select kind, label from order_adjustment where order_id = ${order} order by kind`).toEqual([{ kind: 'shipping', label: null }, { kind: 'tax', label: null }])
    expect((await place(orderToken, 'cod')).code).toBe('NOT_FOUND')
    // The guest is now one of the store's customers (#312), unverified and never linked to the order (ACCESS §2.1).
    expect(await db.sql`select name, email, status from customer where email = 'asha@example.com'`).toEqual([{ name: 'Asha', email: 'asha@example.com', status: 'unverified' }])
    expect(await db.sql`select customer_id from "order" where id = ${order}`).toEqual([{ customer_id: null }])
    // Cash on delivery goes through as placed: the shopper's confirmation is queued once (#312).
    expect(await db.sql`select payload ->> 'event' as event from outbox where kind = 'order.notify' and payload ->> 'orderId' = ${order}`).toEqual([{ event: 'confirmed' }])
  })

  it('checks stock again under lock: the last one goes to one order only', async () => {
    const first = await readyCart(1)
    const second = await readyCart(1)
    const results = await Promise.all([place(first, 'bank_transfer'), place(second, 'bank_transfer')])
    expect(results.map((r) => r.code ?? 'placed').sort()).toEqual(['OUT_OF_STOCK', 'placed'])
    expect(await reserved()).toBe(3)
  })
})

describe('mark as paid, and the unpaid transfer', () => {
  it('lets the Owner or a Manager mark a cash-on-delivery order paid, once, never Staff or another store', async () => {
    expect((await merchant(`mutation { markOrderPaid(orderId: "${order}") }`, 'staff')).code).toBe('FORBIDDEN')
    expect((await merchant(`mutation { markOrderPaid(orderId: "${order}") }`, 'other')).code).toBe('NOT_FOUND')
    expect((await merchant(`mutation { markOrderPaid(orderId: "${order}") }`, 'manager')).data?.['markOrderPaid']).toBe(true)
    expect((await merchant(`mutation { markOrderPaid(orderId: "${order}") }`, 'owner')).code).toBe('NOT_PENDING')
    expect((await shop(`{ order(id: "${order}") { paymentState } }`, orderToken)).data?.['order']).toEqual({ paymentState: 'paid' })
  })

  it('cancels a transfer unpaid after 3 days and gives its stock back, as the system', async () => {
    const transfer = (await db.sql<{ id: string }[]>`select id from "order" where store_id = ${stores.india} and payment_method = 'bank_transfer'`)[0]?.id ?? ''
    const sweep = (at: Date) => releaseUnpaidOrders({ sql: db.sql, activity: activityLog, gateways: {}, secrets: null, now: () => at }, at)
    expect(await sweep(new Date())).toBe(0)
    expect(await sweep(new Date(Date.now() + 3 * 86_400_000 + 60_000))).toBe(1)
    expect((await db.sql<{ state: string; cancel_reason: string }[]>`select state, cancel_reason from "order" where id = ${transfer}`)[0]).toEqual({ state: 'cancelled', cancel_reason: 'unpaid_transfer' })
    expect(await reserved()).toBe(2)
    expect((await db.sql<{ actor_kind: string }[]>`select actor_kind from activity_log where action = 'order.cancelled' and target_id = ${transfer}`)[0]?.actor_kind).toBe('job')
  })
})

describe('isolation', () => {
  const guest = async (presented: string | null): Promise<TenantContext> => ({
    caller: { kind: 'shopper', customerId: null, orderTokenHash: presented ? await hashSessionId(presented) : null },
    partnerId: t.partnerA,
    storeId: stores.india,
    sellerScope: { kind: 'all' },
    subscription: 'active',
  })

  it('shows an order only to the guest who placed it, and lets no shopper write its money or state', async () => {
    expect((await shop(`{ order(id: "${order}") { number } }`)).data?.['order']).toBeNull()
    expect(await withScope(db.sql, await guest('e'.repeat(64)), (tx) => tx`select id from order_line`)).toHaveLength(0)
    await expect(withScope(db.sql, await guest(orderToken), (tx) => tx`update "order" set total_amount = 1`)).rejects.toThrow(/permission denied/)
    await expect(withScope(db.sql, await guest(orderToken), (tx) => tx`insert into payment (order_id, store_id, provider, kind, amount, currency) values (${order}, ${stores.india}, 'cod', 'cod', 1, 'INR')`)).rejects.toThrow(/permission denied/)
    await expect(withScope(db.sql, await guest(orderToken), (tx) => tx`select credentials_enc from payment_provider_account`)).rejects.toThrow(/permission denied/)
  })

  it('lets a merchant read only its own store’s orders, and a supplier only its own lines, without money (#310)', async () => {
    const merchantOf = (storeId: string, seller?: string): TenantContext => ({ caller: { kind: 'person', userId: 'u', sessionId: 's' }, partnerId: t.partnerA, storeId, sellerScope: seller ? { kind: 'seller', sellerId: seller } : { kind: 'all' }, subscription: 'active' })
    expect(await withScope(db.sql, merchantOf(stores.india), (tx) => tx`select id from order_line`)).not.toHaveLength(0)
    expect(await withScope(db.sql, merchantOf(stores.other), (tx) => tx`select id from order_line`)).toHaveLength(0)
    expect(await withScope(db.sql, merchantOf(stores.india, t.sellerA1First), (tx) => tx`select id from order_line`)).toHaveLength(0)
    await expect(withScope(db.sql, merchantOf(stores.india, t.sellerA1First), (tx) => tx`select unit_amount from order_line`)).rejects.toThrow(/permission denied/)
    await expect(withScope(db.sql, merchantOf(stores.india, t.sellerA1First), (tx) => tx`select id from "order"`)).rejects.toThrow(/permission denied/)
    await expect(withScope(db.sql, merchantOf(stores.india), (tx) => tx`insert into payment_provider_account (store_id, provider) values (${stores.india}, 'stripe')`)).rejects.toThrow(/row-level security/)
  })
})

describe('the order’s address and courier shipments (#1691)', () => {
  const ship = async (orderId: string, storeId: string, kind: string, extra: { tracking?: string; url?: string | null; seller?: string } = {}) =>
    db.sql`insert into fulfilment (order_part_id, order_id, store_id, seller_id, kind, warehouse_id, courier_name, tracking_number, tracking_url, shipped_at, created_by,
        courier_provider, provider_ref, booked_at)
      select p.id, ${orderId}, ${storeId}, ${extra.seller ?? null}, ${kind}, w.id, 'Delhivery', ${extra.tracking ?? null}, ${extra.url ?? null}, now(), ${crypto.randomUUID()},
        ${kind === 'booked' ? 'shiprocket' : null}, ${kind === 'booked' ? `ref-${extra.tracking ?? ''}` : null}, ${kind === 'booked' ? new Date() : null}
      from order_part p, warehouse w where p.order_id = ${orderId} and w.store_id = ${storeId} and w.is_default limit 1`

  it('shows the shopper where it goes and each parcel on its way to them, never a hand-off, a pickup or an own delivery', async () => {
    const [supplier] = await db.sql<{ id: string }[]>`insert into seller (store_id, name, access_level, status) values (${stores.india}, 'Bhavna Prints', 'vendor-stock', 'active') returning id`
    await ship(order, stores.india, 'booked', { tracking: 'AWB1', url: 'https://track.example/AWB1' })
    await ship(order, stores.india, 'manual', { tracking: 'M2', url: null, seller: supplier?.id ?? '' })
    await ship(order, stores.india, 'sent_to_store', { tracking: 'HAND', seller: supplier?.id ?? '' })
    await ship(order, stores.india, 'pickup')
    await ship(order, stores.india, 'local')
    const query = `{ order(id: "${order}") { shippingAddress { name line1 city postalCode country } shipments { courierName trackingNumber trackingUrl shippedAt } } }`
    const seen = (await shop(query, orderToken)).data?.['order'] as { shippingAddress: unknown; shipments: { trackingNumber: string | null; trackingUrl: string | null }[] }
    expect(seen.shippingAddress).toEqual({ name: 'Asha', line1: '12 MG Road', city: 'Pune', postalCode: '411001', country: 'IN' })
    expect(seen.shipments.map((s) => [s.trackingNumber, s.trackingUrl])).toEqual([['AWB1', 'https://track.example/AWB1'], ['M2', null]])
  })

  it('lets no other shopper read them: a guest without the token, another guest, nor the shop role on another store’s order', async () => {
    const query = `{ order(id: "${order}") { shippingAddress { name } shipments { trackingNumber } } }`
    expect((await shop(query)).data?.['order']).toBeNull()
    expect((await shop(query, await readyCart(1))).data?.['order']).toBeNull()

    const [theirs] = await db.sql<{ id: string }[]>`
      insert into "order" (store_id, state, payment_state, currency, number, placed_at, subtotal_amount, shipping_amount, total_amount, email)
      values (${stores.other}, 'placed', 'paid', 'INR', 'SU-1', now(), 100, 0, 100, 'other@example.com') returning id`
    await db.sql`insert into order_part (order_id, store_id, shipping_mode) values (${theirs?.id ?? ''}, ${stores.other}, 'store')`
    await ship(theirs?.id ?? '', stores.other, 'manual', { tracking: 'THEIRS' })
    const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers: { 'x-shop-cart': orderToken } }), host, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    const rows = await withScope(db.sql, found.shopper.context, (tx) => tx<{ tracking_number: string }[]>`select tracking_number from fulfilment order by tracking_number`)
    expect(rows.map((r) => r.tracking_number)).toEqual(['AWB1', 'M2'])
    await expect(withScope(db.sql, found.shopper.context, (tx) => tx`select provider_ref from fulfilment`)).rejects.toThrow(/permission denied/i)
  })
})

describe('holding stock and placing safely', () => {
  const versions = { scarf: '', shawl: '' }
  const product = async (slug: string, stock: Record<string, number>) => {
    const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${stores.india}, ${slug}, ${slug}, 'visible') returning id`
    const [v] = await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${stores.india}, ${p?.id ?? ''}, ${slug}, 0, true) returning id`
    await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${v?.id ?? ''}, ${stores.india}, 'INR', 10000)`
    for (const [warehouse, onHand] of Object.entries(stock)) await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) values (${v?.id ?? ''}, ${warehouse}, ${stores.india}, ${onHand})`
    return v?.id ?? ''
  }
  const cartOf = async (lines: [string, number][]) => {
    let token: string | null = null
    for (const [version, quantity] of lines) {
      const added = await shop(`mutation { addToCart(versionId: "${version}", quantity: ${quantity}) { cartToken } }`, token)
      token ??= (added.data?.['addToCart'] as { cartToken: string }).cartToken
    }
    const ready = token ?? ''
    await shop('mutation { setCartContact(email: "ravi@example.com") { cart { id } } }', ready)
    await shop('mutation { setShippingAddress(address: { name: "Ravi", line1: "1 Park St", city: "Pune", region: "Maharashtra", postalCode: "411001", country: "IN", phone: "+919800000000" }) { cart { id } } }', ready)
    await shop('mutation { setShippingOption(option: "flat") { cart { id } } }', ready)
    await shop('mutation { checkout { id } }', ready)
    return ready
  }
  const heldAt = async (version: string) => (await db.sql<{ warehouse_id: string; reserved: number }[]>`select warehouse_id, reserved from stock_level where version_id = ${version} order by warehouse_id`)

  beforeAll(async () => {
    const [main] = await db.sql<{ id: string }[]>`select id from warehouse where store_id = ${stores.india} and is_default`
    const [second] = await db.sql<{ id: string }[]>`insert into warehouse (store_id, name) values (${stores.india}, 'Second') returning id`
    versions.scarf = await product('scarf', { [main?.id ?? '']: 3, [second?.id ?? '']: 2 })
    versions.shawl = await product('shawl', { [main?.id ?? '']: 50 })
  })

  it('holds a line at one location that has enough, never more than a location holds', async () => {
    // 5 left across two locations, but no one location has 4.
    expect((await place(await cartOf([[versions.scarf, 4]]), 'cod')).code).toBe('OUT_OF_STOCK')
    expect((await place(await cartOf([[versions.scarf, 3]]), 'cod')).code).toBeUndefined()
    const levels = await heldAt(versions.scarf)
    expect(levels.map((l) => l.reserved).sort()).toEqual([0, 3])
  })

  it('places orders holding the same versions in opposite order side by side, without a deadlock', async () => {
    const carts = await Promise.all([cartOf([[versions.shawl, 1], [versions.scarf, 1]]), cartOf([[versions.scarf, 1], [versions.shawl, 1]]), cartOf([[versions.shawl, 1], [versions.scarf, 1]])])
    const results = await Promise.all(carts.map((c) => place(c, 'cod')))
    // Each is placed or told the last one has gone; none fails.
    expect(results.every((r) => r.code === undefined || r.code === 'OUT_OF_STOCK')).toBe(true)
    expect(results.filter((r) => r.code === undefined).length).toBeGreaterThan(0)
    // One guest, however many orders and however they raced: one customer (#312).
    expect(await db.sql`select 1 from customer where store_id = ${stores.india} and email = 'ravi@example.com'`).toHaveLength(1)
  })

  it('refuses a cart changed after it was priced, in another tab', async () => {
    const token = await cartOf([[versions.shawl, 1]])
    const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers: { 'x-shop-cart': token } }), host, { domain: 'shop.example', suffix: '' })
    if (found.kind !== 'found') throw new Error('no store')
    // Every transaction after the first (the cart priced) sees the cart change, as another tab's would.
    let begins = 0
    const racing = new Proxy(db.sql, {
      get: (target, key, receiver) => {
        if (key !== 'begin') return Reflect.get(target, key, receiver) as unknown
        return async (...args: Parameters<typeof target.begin>) => {
          begins += 1
          if (begins > 1) await db.sql`update "order" set revision = revision + 1 where access_token_hash is not null and state = 'cart' and id in (select order_id from cart_line where version_id = ${versions.shawl})`
          return target.begin(...args)
        }
      },
    })
    const { shopper } = found
    const checkout = createCheckout({ sql: racing, context: shopper.context, language: shopper.language, currency: shopper.currency, marketId: shopper.marketId, features: shopper.features, couriers: null, activity: activityLog, facts: { requestId: 'r', ip: null, userAgent: null }, now: () => new Date(), country: shopper.country, mode: 'live', gateways: {}, secrets: null, returnUrl: () => '', paymentTitle: 'Jaipur Prints', catalogVersion: shopper.catalogVersion.split('.')[0] ?? null })
    expect(await checkout.place('cod')).toMatchObject({ ok: false, reason: 'CART_CHANGED' })
    expect((await shop('{ cart { id } }', token)).data?.['cart']).not.toBeNull()
  })

  it('refuses Mark as paid to a read-only support session and to a supplier', async () => {
    const placed = (await place(await cartOf([[versions.shawl, 1]]), 'cod')).data?.['placeOrder'] as { orderId: string }
    const asSupport = await merchant(`mutation { markOrderPaid(orderId: "${placed.orderId}") }`, 'owner', { support: 'read' })
    expect(asSupport.code).toBe('READ_ONLY')
    const [seller] = await db.sql<{ id: string }[]>`insert into seller (store_id, name, access_level, status) values (${stores.india}, 'Anand', 'vendor-orders-fulfil', 'active') returning id`
    const [u] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, 'anand@jaipur.example', 'Anand', 'active') returning id`
    await db.sql`insert into membership (user_id, store_id, seller_id, role_key, status) values (${u?.id ?? ''}, ${stores.india}, ${seller?.id ?? ''}, 'supplier-admin', 'active')`
    const cookie = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: u?.id ?? '', partnerId: t.partnerA }, new Date()))
    const facts = { requestId: 'r', ip: null, userAgent: null }
    const headers = { cookie: `${storeCookieName}=${cookie}`, [storeHeader]: stores.india, [supplierHeader]: seller?.id ?? '' }
    const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, new Date(), activityLog, facts)
    const supplier = await graphql({ schema: storeSchema as GraphQLSchema, source: `mutation { markOrderPaid(orderId: "${placed.orderId}") }`, contextValue: { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, now: () => new Date() } satisfies StoreContext })
    expect(supplier.errors?.[0]?.extensions['code']).toBe('FORBIDDEN')
    expect((await db.sql<{ payment_state: string }[]>`select payment_state from "order" where id = ${placed.orderId}`)[0]?.payment_state).toBe('pending')
  })

  it('never lets the merchant side delete a card provider’s account, nor read-only support any', async () => {
    const [row] = await db.sql<{ id: string }[]>`insert into payment_provider_account (store_id, provider, mode, status) values (${stores.india}, 'razorpay', 'live', 'live') returning id`
    const owner: TenantContext = { caller: { kind: 'person', userId: 'u', sessionId: 's' }, partnerId: t.partnerA, storeId: stores.india, sellerScope: { kind: 'all' }, subscription: 'active' }
    // Never deleted from the merchant side at all: methods are turned off, and payments keep naming their row.
    await expect(withScope(db.sql, owner, (tx) => tx`delete from payment_provider_account where id = ${row?.id ?? ''}`)).rejects.toThrow(/permission denied/)
    const support: TenantContext = { ...owner, caller: { kind: 'support', supportSessionId: 'ss', partnerUserId: 'pu', access: 'read' } }
    await expect(withScope(db.sql, support, (tx) => tx`delete from payment_provider_account where store_id = ${stores.india}`)).rejects.toThrow(/permission denied/)
    expect((await withScope(db.sql, support, (tx) => tx`update payment_provider_account set status = 'off' where store_id = ${stores.india}`)).count).toBe(0)
    expect(await db.sql`select 1 from payment_provider_account where id = ${row?.id ?? ''}`).toHaveLength(1)
  })
})

describe('a placed line’s version (#1347)', () => {
  it('keeps the version’s choices on the order line', async () => {
    const [medium] = await productWithChoices(db.sql, stores.india, 'Shirt', ['Size'], [{ choices: ['M'] }])
    const placed = (await place(await readyCart(1, medium ?? ''), 'cod')).data?.['placeOrder'] as { orderId: string }
    expect(await db.sql`select version_name from order_line where order_id = ${placed.orderId}`).toEqual([{ version_name: 'Size: M' }])
  })

  it('cuts choices longer than an order line holds, and still places the order', async () => {
    const long = (word: string) => word.padEnd(60, 'x')
    const [version] = await productWithChoices(db.sql, stores.india, 'Long shirt', [long('Size'), long('Colour'), long('Fit')], [{ choices: [long('M'), long('Red'), long('Slim')] }])
    const placed = (await place(await readyCart(1, version ?? ''), 'cod')).data?.['placeOrder'] as { orderId: string } | null
    const [line] = await db.sql<{ version_name: string }[]>`select version_name from order_line where order_id = ${placed?.orderId ?? ''}`
    expect([...(line?.version_name ?? '')]).toHaveLength(255)
    expect(line?.version_name).toMatch(new RegExp(`^${long('Size')}: ${long('M')} · .*…$`))
  })
})

describe('what an agent asks of the Shop API (docs/api/AGENTS.md §3, §5)', () => {
  beforeAll(async () => {
    await db.sql`update stock_level set on_hand = on_hand + 10 where version_id = ${kurta}`
  })

  it('quotes delivery and today’s prices to a pincode with no cart, writing nothing', async () => {
    const carts = (await db.sql<{ n: number }[]>`select count(*)::int as n from "order" where state = 'cart'`)[0]?.n
    const quote = (await shop(`{ deliveryQuote(lines: [{ versionId: "${kurta}", quantity: 2 }], country: "IN", postalCode: "411001") { subtotal { amount } deliverable pricesIncludeTax lines { quantity unitPrice { amount } problem } options { id amount { amount } } } }`)).data?.['deliveryQuote']
    expect(quote).toEqual({ subtotal: { amount: '200000' }, deliverable: true, pricesIncludeTax: true, lines: [{ quantity: 2, unitPrice: { amount: '100000' }, problem: null }], options: expect.arrayContaining([{ id: 'flat', amount: { amount: '5000' } }]) })
    expect((await db.sql<{ n: number }[]>`select count(*)::int as n from "order" where state = 'cart'`)[0]?.n).toBe(carts)
    expect((await shop(`{ deliveryQuote(lines: [], country: "IN") { deliverable } }`)).code).toBe('INVALID_INPUT')
  })

  it('finds a product by the id it kept, as by its web address, with its brand and GTIN', async () => {
    const [p] = await db.sql<{ product_id: string }[]>`select product_id from product_version where id = ${kurta}`
    await db.sql`update product set brand = 'Bagru Blocks' where id = ${p?.product_id ?? ''}`
    await db.sql`update product_version set barcode = '8901234567893' where id = ${kurta}`
    const byId = (await shop(`{ product(id: "${p?.product_id ?? ''}") { slug brand versions { gtin } } }`)).data?.['product']
    expect(byId).toEqual({ slug: 'kurta', brand: 'Bagru Blocks', versions: [{ gtin: '8901234567893' }] })
    expect((await shop('{ product(slug: "kurta", id: "x") { slug } }')).code).toBe('INVALID_INPUT')
    expect((await shop(`{ product(id: "${crypto.randomUUID()}") { slug } }`)).data?.['product']).toBeNull()
  })

  it('lets a shopper cancel their own unpaid order, its stock back, but not a paid one or another’s', async () => {
    const token = await readyCart(1)
    const placed = (await place(token, 'cod')).data?.['placeOrder'] as { orderId: string }
    const held = await reserved()
    expect((await shop(`mutation { cancelMyOrder(orderId: "${placed.orderId}") }`)).code).toBe('NOT_FOUND')
    expect((await shop(`mutation { cancelMyOrder(orderId: "${placed.orderId}") }`, token)).data?.['cancelMyOrder']).toBe(true)
    expect(await reserved()).toBe((held ?? 0) - 1)
    expect((await db.sql`select state, cancel_reason from "order" where id = ${placed.orderId}`)[0]).toEqual({ state: 'cancelled', cancel_reason: 'shopper' })
    expect((await db.sql`select actor_kind from activity_log where action = 'order.cancelled' and target_id = ${placed.orderId}`)[0]).toEqual({ actor_kind: 'anonymous' })
    const paid = await readyCart(1)
    const second = (await place(paid, 'cod')).data?.['placeOrder'] as { orderId: string }
    await db.sql`update "order" set payment_state = 'paid' where id = ${second.orderId}`
    expect((await shop(`mutation { cancelMyOrder(orderId: "${second.orderId}") }`, paid)).code).toBe('NOT_PENDING')
  })

  it('records a return asked for on shipped lines, within the store’s window, and refuses one past it', async () => {
    const lines = ((await shop(`{ order(id: "${order}") { lines { id quantity } } }`, orderToken)).data?.['order'] as { lines: { id: string; quantity: number }[] }).lines
    const line = lines[0]
    await db.sql`update order_line set fulfilled_quantity = quantity where order_id = ${order}`
    await db.sql`update store set returns_accepted = true, return_window_days = 14 where id = ${stores.india}`
    const ask = (quantity: number) => shop(`mutation { requestReturn(orderId: "${order}", lines: [{ lineId: "${line?.id ?? ''}", quantity: ${quantity} }], reason: "doesnt_fit") }`, orderToken)
    expect((await ask(99)).code).toBe('NOT_SHIPPED')
    expect((await ask(1)).data?.['requestReturn']).toBe('RJP-1001-1')
    expect((await db.sql`select actor_kind, api from activity_log where action = 'order.return_requested' and target_id = ${order}`)[0]).toEqual({ actor_kind: 'anonymous', api: 'shop' })
    // One of the two is already asked back, so two more are not there to return.
    expect((await ask(2)).code).toBe('NOT_SHIPPED')
    // The order is its own shopper's only, and the lines are this order's only.
    const with_ = (lineId: string, token: string | null, extra = 'reason: "doesnt_fit"', quantity = 1) => shop(`mutation { requestReturn(orderId: "${order}", lines: [{ lineId: "${lineId}", quantity: ${quantity} }], ${extra}) }`, token)
    expect((await with_(line?.id ?? '', null)).code).toBe('NOT_FOUND')
    expect((await with_(line?.id ?? '', await readyCart(1))).code).toBe('NOT_FOUND')
    const [foreign] = await db.sql<{ id: string }[]>`select id from order_line where store_id = ${stores.india} and order_id <> ${order} limit 1`
    expect((await with_(foreign?.id ?? '', orderToken)).code).toBe('NOT_FOUND')
    expect((await with_(crypto.randomUUID(), orderToken)).code).toBe('NOT_FOUND')
    // Bad arguments are said to be that, not an unfinished cart.
    expect((await with_(line?.id ?? '', orderToken, 'reason: "bored"')).code).toBe('INVALID_INPUT')
    expect((await with_(line?.id ?? '', orderToken, 'reason: "doesnt_fit"', 0)).code).toBe('INVALID_INPUT')
    expect((await with_(line?.id ?? '', orderToken, `reason: "doesnt_fit", note: "${'x'.repeat(1001)}"`)).code).toBe('INVALID_INPUT')
    const asked = (lines: string[]) => shop(`mutation { requestReturn(orderId: "${order}", lines: [${lines.map((id) => `{ lineId: "${id}", quantity: 1 }`).join(', ')}], reason: "doesnt_fit") }`, orderToken)
    expect((await asked([])).code).toBe('INVALID_INPUT')
    expect((await asked([line?.id ?? '', line?.id ?? ''])).code).toBe('INVALID_INPUT')
    expect((await asked(Array.from({ length: 51 }, () => crypto.randomUUID()))).code).toBe('INVALID_INPUT')
    // A store that takes no returns takes none here.
    await db.sql`update store set returns_accepted = false, return_window_days = null where id = ${stores.india}`
    expect((await ask(1)).code).toBe('RETURNS_CLOSED')
    await db.sql`update store set returns_accepted = true, return_window_days = 14 where id = ${stores.india}`
    expect(await db.sql`select 1 from "return" where order_id = ${order}`).toHaveLength(1)
    expect((await db.sql`select state, reason from "return" where order_id = ${order}`)[0]).toEqual({ state: 'requested', reason: 'doesnt_fit' })
    await db.sql`update fulfilment set shipped_at = now() - interval '30 days', delivered_at = null where order_id = ${order}`
    expect((await ask(1)).code).toBe('RETURNS_CLOSED')
  })
})
