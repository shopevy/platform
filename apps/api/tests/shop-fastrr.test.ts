import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import { secretBox, type SecretBox } from '#auth/secretBox'
import { resolveShopper } from '#auth/shopCaller'
import { fastrrAssets } from '#core/fastrr'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { connectFastrrDirectly, fakeFastrr, fastrrWiring } from './support/fastrr'
import { seedTenants, type Tenants } from './support/fixtures'

// Shiprocket Checkout on the storefront (THIRD-PARTY-ACCESS §3.1): offered only where the store connected it, never on a
// preview (Fastrr takes only real orders), and opened with the cart as we priced it, frozen until Fastrr's order places it.

let db: TestDatabase
let t: Tenants
let secrets: SecretBox
const fake = fakeFastrr()
const host = 'jaipur.shop.example'
let store = ''
let kurta = ''
let cardProduct = ''

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))))
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  store = (await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, 'Jaipur', 'jaipur', 'IN', 'INR', 'active') returning id`)[0]?.id ?? ''
  const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${store}, 'Kurta', 'kurta', 'visible') returning id`
  kurta = (await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${store}, ${p?.id ?? ''}, 'K1', 0, true) returning id`)[0]?.id ?? ''
  await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${kurta}, ${store}, 'INR', 100000)`
  await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) select ${kurta}, w.id, ${store}, 10 from warehouse w where w.store_id = ${store} and w.is_default`
  cardProduct = (await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility, product_type) values (${store}, 'Gift card', 'gift-card', 'visible', 'gift_card') returning id`)[0]?.id ?? ''
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

// A market priced in another currency, for the test that Fastrr is rupees only.
let shopperCurrency: string | null = null
const shop = async (source: string, cart: string | null = null, preview = false) => {
  const found = await resolveShopper(db.sql, new Request(`https://${host}/shop-api`, { headers: cart ? { 'x-shop-cart': cart } : {} }), host, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: { ...found.shopper, preview, ...(shopperCurrency ? { currency: shopperCurrency } : {}) }, origin: `https://${host}`, activity: activityLog, facts: { requestId: 'r', ip: '203.0.113.5', userAgent: null }, couriers: null, payments: fastrrWiring(fake), secrets, allowAttempt: async () => true, allowNewCart: async () => true, now: () => new Date() }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const offered = async (preview = false) => (await shop('{ fastrrCheckout { scriptUrl stylesUrl } }', null, preview)).data?.['fastrrCheckout']
const cartWith = async (quantity = 1, preview = false) => {
  const token = ((await shop(`mutation { addToCart(versionId: "${kurta}", quantity: ${quantity}) { cartToken } }`, null, preview)).data?.['addToCart'] as { cartToken: string }).cartToken
  await shop('mutation { setCartContact(email: "asha@example.com") { cart { id } } }', token, preview)
  const id = ((await shop('{ cart { id } }', token, preview)).data?.['cart'] as { id: string }).id
  return { token, id }
}
const start = (token: string | null, args = '', preview = false) => shop(`mutation { startFastrrCheckout${args} { token } }`, token, preview)
const checkouts = () => db.sql<{ fastrr_order_id: string; order_id: string; mode: string; state: string; snapshot: { subtotal: string; lineDiscount: string; lines: unknown[] } }[]>`select fastrr_order_id, order_id, mode, state, snapshot from fastrr_checkout where store_id = ${store} order by created_at`

describe('Whether the storefront offers it', () => {
  it('offers nothing, and opens nothing, where the store hasn’t connected it', async () => {
    expect(await offered()).toBeNull()
    expect(await offered(true)).toBeNull()
    const { token } = await cartWith()
    expect((await start(token)).code).toBe('NOT_CONNECTED')
    expect(fake.calls.start).toHaveLength(0)
    expect(await checkouts()).toEqual([])
  })

  it('offers it on the live shop and never on a preview, since Fastrr takes only real orders', async () => {
    await connectFastrrDirectly(db.sql, secrets, store)
    expect(await offered()).toEqual({ scriptUrl: fastrrAssets.script, stylesUrl: fastrrAssets.styles })
    expect(await offered(true)).toBeNull()
    const { token } = await cartWith(1, true)
    expect((await start(token, '', true)).code).toBe('NOT_CONNECTED')
    expect(fake.calls.start).toHaveLength(0)
  })
})

describe('Opening Fastrr for a cart', () => {
  it('sends our prices, our cart id and where to come back to, and freezes the cart as priced', async () => {
    const { token, id } = await cartWith(2)
    const started = await start(token, '(app: true)')
    expect(started.code).toBeUndefined()
    const sent = fake.calls.start.at(-1)
    expect(started.data?.['startFastrrCheckout']).toEqual({ token: `token_${sent?.fastrrOrderId ?? ''}` })
    expect(sent?.account).toEqual({ apiKey: 'fastrr-api-key-1234', secretKey: 'fastrr-secret-key' })
    expect(sent?.cart).toEqual({
      items: [{ variantId: kurta, quantity: 2, unitAmount: 100000n, name: expect.stringContaining('Kurta') as string, imageUrl: null }],
      discount: null,
      cartId: id,
      mobileApp: true,
      redirectUrl: `https://${host}/order/${id}/`,
    })
    const [row] = await checkouts()
    expect(row).toMatchObject({ fastrr_order_id: sent?.fastrrOrderId, order_id: id, mode: 'live', state: 'open' })
    expect(row?.snapshot).toMatchObject({ subtotal: '200000', lineDiscount: '0', lines: [{ versionId: kurta, quantity: 2 }] })
    // The cart is still a cart: Fastrr's order places it, not opening Fastrr.
    expect((await db.sql<{ state: string }[]>`select state from "order" where id = ${id}`)[0]?.state).toBe('cart')
  })

  it('sends our offers’ discount on the lines as one fixed amount', async () => {
    const [offer] = await db.sql<{ id: string }[]>`
      insert into promotion (store_id, name, trigger, enabled, combines_with)
      values (${store}, '10% off everything', 'automatic', true, ${db.sql.json({ product: false, order: false, shipping: false })}) returning id`
    await db.sql`insert into promotion_action (promotion_id, store_id, operation, args, position) values (${offer?.id ?? ''}, ${store}, 'order_percentage_discount', ${db.sql.json({ percent: 10 })}, 0)`
    try {
      const { token, id } = await cartWith(1)
      expect((await start(token)).code).toBeUndefined()
      const sent = fake.calls.start.at(-1)
      expect(sent?.cart).toMatchObject({ items: [{ variantId: kurta, quantity: 1, unitAmount: 100000n }], discount: { label: '10% off everything', amount: 10000n }, cartId: id, mobileApp: false })
      const row = (await checkouts()).find((c) => c.order_id === id)
      expect(row?.snapshot).toMatchObject({ subtotal: '100000', lineDiscount: '10000' })
    } finally {
      await db.sql`update promotion set enabled = false where id = ${offer?.id ?? ''}`
    }
  })

  it('refuses a cart holding a gift card, which Fastrr can’t take, and opens nothing', async () => {
    const { token, id } = await cartWith(1)
    const [card] = await db.sql<{ id: string }[]>`
      insert into gift_card (store_id, product_id, code_hash, code_last4, currency, initial_amount, balance_amount, recipient_email, sent_at, issued_by)
      values (${store}, ${cardProduct}, ${'a'.repeat(64)}, 'ABCD', 'INR', 50000, 50000, 'meera@example.com', now(), ${store}) returning id`
    await db.sql`update "order" set gift_card_id = ${card?.id ?? ''} where id = ${id}`
    const before = fake.calls.start.length
    expect((await start(token)).code).toBe('METHOD_UNAVAILABLE')
    expect(fake.calls.start).toHaveLength(before)
    expect((await checkouts()).some((c) => c.order_id === id)).toBe(false)
  })

  it('refuses a cart in any currency but rupees, which is all Fastrr takes, and opens nothing', async () => {
    const { token, id } = await cartWith(1)
    const before = fake.calls.start.length
    shopperCurrency = 'USD'
    try {
      expect((await start(token)).code).toBe('METHOD_UNAVAILABLE')
    } finally {
      shopperCurrency = null
    }
    expect(fake.calls.start).toHaveLength(before)
    expect((await checkouts()).some((c) => c.order_id === id)).toBe(false)
  })

  it('refuses an empty cart, and no cart at all, as one that has expired', async () => {
    const before = fake.calls.start.length
    expect((await start(null)).code).toBe('NOT_FOUND')
    const { token, id } = await cartWith(1)
    await shop(`mutation { setCartQuantity(versionId: "${kurta}", quantity: 0) { cart { id } } }`, token)
    expect((await start(token)).code).toBe('NOT_FOUND')
    expect(fake.calls.start).toHaveLength(before)
    expect((await checkouts()).some((c) => c.order_id === id)).toBe(false)
  })
})
