import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopCatalogueRecorder } from '#apis/shop/record'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import { resolveShopper } from '#auth/shopCaller'
import type { TenantContext } from '#core/tenancy'
import { pgArray, withScope } from '#db/scoped/index'
import { selectShopProductRows } from '#db/scoped/shop'
import { encodeValueCursor } from '#core/cursor'
import { activityLog } from '#saas/activity/index'
import type { PictureCopies } from '#saas/storefronts/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #306 (SAPI 8), part 2: products, a product page and search, priced and stocked by the engine for the shopper's
// currency and market (PLATFORM-PROMPT §5.5; CATALOG facts 25–26, 42, H, T2).

let db: TestDatabase
let t: Tenants
const host = 'store-a1.shop.example'
const ids = { kurta: '', red: '', blue: '', shirt: '', dress: '', hidden: '', hiddenVersion: '', other: '', otherVersion: '', summer: '', cotton: '', linen: '', colour: '', usa: '' }

const product = async (storeId: string, slug: string, created: string, over: Record<string, unknown> = {}) =>
  (await db.sql<{ id: string }[]>`insert into product ${db.sql({ store_id: storeId, name: slug[0]?.toUpperCase() + slug.slice(1), slug, visibility: 'visible', created_at: new Date(created), ...over })} returning id`)[0]?.id ?? ''
const version = async (storeId: string, productId: string, inr: string, compare: string | null, position: number, stock: number | null) => {
  const [v] = await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock) values (${storeId}, ${productId}, ${`S-${crypto.randomUUID().slice(0, 8)}`}, ${position}, ${stock !== null}) returning id`
  await db.sql`insert into version_price (version_id, store_id, currency, amount, compare_at_amount) values (${v?.id ?? ''}, ${storeId}, 'INR', ${inr}, ${compare})`
  if (stock !== null) {
    await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand) select ${v?.id ?? ''}, w.id, ${storeId}, ${stock} from warehouse w where w.store_id = ${storeId} and w.is_default`
  }
  return v?.id ?? ''
}

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`update store set pricing_currency = 'INR', country = 'IN', status = 'active' where id in (${t.storeA1}, ${t.storeB1})`
  await db.sql`update partner set state = 'live' where id in (${t.partnerA}, ${t.partnerB})`
  // A product page shows a section only when the store's plan includes it as well as the store's switch (CATALOG P4, P5).
  for (const [storeId, partnerId] of [[t.storeA1, t.partnerA], [t.storeB1, t.partnerB]] as const) {
    const [plan] = await db.sql<{ id: string }[]>`insert into plan (partner_id, name, status) values (${partnerId}, 'Full', 'live') returning id`
    for (const key of ['size_charts', 'badges', 'faqs_related', 'product_video', 'aplus'])
      await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, enabled) values (${plan?.id ?? ''}, ${partnerId}, 1, ${key}, true)`
    await db.sql`update store set plan_id = ${plan?.id ?? ''} where id = ${storeId}`
    await db.sql`insert into store_subscription (store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end)
      values (${storeId}, ${partnerId}, ${plan?.id ?? ''}, 1, 'active', 'month', 'INR', 0, now(), now() + interval '30 days')`
  }
  await db.sql`update market set countries = '["IN"]' where store_id = ${t.storeA1}`
  await db.sql`insert into store_currency (store_id, currency, mode, rounding, status, position) values (${t.storeA1}, 'USD', 'convert', 'ends-99', 'active', 0)`
  await db.sql`insert into store_language (store_id, language, status, position) values (${t.storeA1}, 'hi-IN', 'active', 1)`
  await db.sql`insert into exchange_rate (currency, per_euro, source, published_on, fetched_at) values ('INR', '90', 'ecb', '2026-10-06', now()), ('USD', '1.08', 'ecb', '2026-10-06', now())`
  ids.usa = (await db.sql<{ id: string }[]>`insert into market (store_id, name, countries, currency, language) values (${t.storeA1}, 'USA', '["US"]', 'USD', 'en-US') returning id`)[0]?.id ?? ''

  ids.kurta = await product(t.storeA1, 'kurta', '2026-10-05T00:00:00Z', { description: 'Hand block printed.' })
  ids.red = await version(t.storeA1, ids.kurta, '149900', '199900', 0, 3)
  ids.blue = await version(t.storeA1, ids.kurta, '99900', null, 1, 0)
  ids.shirt = await product(t.storeA1, 'shirt', '2026-09-01T00:00:00Z')
  await version(t.storeA1, ids.shirt, '79900', null, 0, 10)
  await db.sql`insert into product_market_rule (product_id, store_id, mode, countries) values (${ids.shirt}, ${t.storeA1}, 'only', '["US"]')`
  ids.dress = await product(t.storeA1, 'dress', '2026-08-01T00:00:00Z')
  await version(t.storeA1, ids.dress, '299900', null, 0, null)
  ids.hidden = await product(t.storeA1, 'hidden-kurta', '2026-10-06T00:00:00Z', { visibility: 'hidden' })
  ids.hiddenVersion = await version(t.storeA1, ids.hidden, '100', null, 0, 5)
  ids.other = await product(t.storeB1, 'kurta', '2026-10-05T00:00:00Z')
  ids.otherVersion = await version(t.storeB1, ids.other, '100', null, 0, 5)

  await db.sql`insert into translation (store_id, entity, entity_id, field, language, text, source_hash) values
    (${t.storeA1}, 'product', ${ids.kurta}, 'name', 'hi-IN', 'कुर्ता', ${'0'.repeat(32)}), (${t.storeA1}, 'product', ${ids.kurta}, 'slug', 'hi-IN', 'kurta-hi', ${'0'.repeat(32)})`
  ids.colour = (await db.sql<{ id: string }[]>`insert into product_option (product_id, store_id, name, position) values (${ids.kurta}, ${t.storeA1}, 'Colour', 0) returning id`)[0]?.id ?? ''
  const [red] = await db.sql<{ id: string }[]>`insert into product_option_value (option_id, store_id, name, position) values (${ids.colour}, ${t.storeA1}, 'Red', 0) returning id`
  await db.sql`insert into product_version_option_value (version_id, option_id, value_id, store_id) values (${ids.red}, ${ids.colour}, ${red?.id ?? ''}, ${t.storeA1})`
  const [fabric] = await db.sql<{ id: string }[]>`insert into filter (store_id, name, position) values (${t.storeA1}, 'Fabric', 0) returning id`
  ids.cotton = (await db.sql<{ id: string }[]>`insert into filter_value (filter_id, store_id, name, position) values (${fabric?.id ?? ''}, ${t.storeA1}, 'Cotton', 0) returning id`)[0]?.id ?? ''
  ids.linen = (await db.sql<{ id: string }[]>`insert into filter_value (filter_id, store_id, name, position) values (${fabric?.id ?? ''}, ${t.storeA1}, 'Linen', 1) returning id`)[0]?.id ?? ''
  await db.sql`insert into product_filter_value (product_id, filter_value_id, store_id) values (${ids.kurta}, ${ids.cotton}, ${t.storeA1}), (${ids.shirt}, ${ids.linen}, ${t.storeA1}), (${ids.dress}, ${ids.linen}, ${t.storeA1})`
  ids.summer = (await db.sql<{ id: string }[]>`insert into collection (store_id, name, slug, kind) values (${t.storeA1}, 'Summer', 'summer', 'manual') returning id`)[0]?.id ?? ''
  await db.sql`insert into collection_product (collection_id, product_id, store_id, position, source) values (${ids.summer}, ${ids.shirt}, ${t.storeA1}, 0, 'manual'), (${ids.summer}, ${ids.dress}, ${t.storeA1}, 1, 'manual'), (${ids.summer}, ${ids.kurta}, ${t.storeA1}, 2, 'manual')`
  const [handmade] = await db.sql<{ id: string }[]>`insert into badge (store_id, label, tone, rule, position) values
    (${t.storeA1}, 'Sale', 'peach', 'below_compare_price', 0), (${t.storeA1}, 'Few left', 'peach', 'few_left', 1), (${t.storeA1}, 'Handmade', 'neutral', 'manual', 2) returning id`
  await db.sql`insert into product_badge (product_id, badge_id, store_id) select ${ids.kurta}, id, ${t.storeA1} from badge where store_id = ${t.storeA1} and rule = 'manual'`
  expect(handmade).toBeDefined()
  await db.sql`insert into product_spec (product_id, store_id, name, value, position) values (${ids.kurta}, ${t.storeA1}, 'Fabric', 'Cotton', 0)`
  await db.sql`insert into product_faq (product_id, store_id, question, answer, position) values (${ids.kurta}, ${t.storeA1}, 'Washable?', 'By hand.', 0)`
  await db.sql`insert into product_compliance (product_id, store_id, region, field, value) values (${ids.kurta}, ${t.storeA1}, 'IN', 'origin', 'India')`
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const gql = async (source: string, headers: Record<string, string> = {}, variables: Record<string, unknown> = {}, on = host) => {
  const found = await resolveShopper(db.sql, new Request(`https://${on}/shop-api`, { headers }), on, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: found.shopper, origin: `https://${on}`, activity: activityLog, facts: { requestId: 'r', ip: null, userAgent: null }, allowNewCart: async () => true, now: () => new Date('2026-10-07T09:00:00Z') }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue, variableValues: variables })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined, errors: result.errors }
}
type Listing = { nodes: { slug: string; price: { amount: string; currency: string } | null; inStock: boolean; badges: { label: string }[] }[]; pageInfo: { endCursor: string | null; hasNextPage: boolean }; facets?: { name: string; values: { name: string; count: number }[] }[] }
const list = async (args: string, headers: Record<string, string> = {}) => {
  const result = await gql(`{ products${args} { nodes { slug price { amount currency } inStock badges { label } } pageInfo { endCursor hasNextPage } facets { name values { name count } } } }`, headers)
  return { listing: result.data?.['products'] as Listing | undefined, code: result.code }
}
const slugs = (l: Listing | undefined) => l?.nodes.map((n) => n.slug)
const bounded = async (args: string, headers: Record<string, string> = {}, on = host) => {
  const result = await gql(`{ products${args} { nodes { slug price { amount } } priceBounds { min { amount currency } max { amount currency } } } }`, headers, {}, on)
  const page = result.data?.['products'] as { nodes: { slug: string; price: { amount: string } | null }[]; priceBounds: unknown } | undefined
  return { slugs: page?.nodes.map((n) => n.slug), prices: page?.nodes.map((n) => n.price?.amount), bounds: page?.priceBounds, code: result.code }
}
// A function: ids.usa is set in beforeAll.
const inUsd = () => ({ 'x-shop-market': ids.usa, 'x-shop-currency': 'USD' })

describe('products', () => {
  it('lists the market’s products newest first, leaving out what it doesn’t sell and what shoppers can’t see', async () => {
    const { listing } = await list('')
    expect(slugs(listing)).toEqual(['kurta', 'dress'])
    expect(listing?.nodes[0]).toEqual({ slug: 'kurta', price: { amount: '99900', currency: 'INR' }, inStock: true, badges: [{ label: 'Sale' }, { label: 'Few left' }, { label: 'Handmade' }] })
  })

  it('sorts by price either way and by name, a page at a time, with a cursor that never crosses sorts', async () => {
    expect(slugs((await list('(sort: PRICE_HIGH)')).listing)).toEqual(['dress', 'kurta'])
    expect(slugs((await list('(sort: NAME)')).listing)).toEqual(['dress', 'kurta'])
    const first = (await list('(sort: PRICE_LOW, first: 1)')).listing
    expect([slugs(first), first?.pageInfo.hasNextPage]).toEqual([['kurta'], true])
    const second = (await list(`(sort: PRICE_LOW, first: 1, after: "${first?.pageInfo.endCursor ?? ''}")`)).listing
    expect([slugs(second), second?.pageInfo.hasNextPage]).toEqual([['dress'], false])
    expect((await list(`(sort: NAME, after: "${first?.pageInfo.endCursor ?? ''}")`)).code).toBe('INVALID_CURSOR')
    expect((await list('(sort: COLLECTION)')).code).toBe('INVALID_INPUT')
  })

  it('picks a market by its own path’s prefix as by its id, and not once the market has no path (#1953)', async () => {
    const store = async (market: string) => (await gql('{ store { marketId currency } }', { 'x-shop-market': market })).data?.['store']
    await db.sql`update market set web_mode = 'path', path_prefix = 'us' where id = ${ids.usa}`
    try {
      expect(await store('us')).toEqual({ marketId: ids.usa, currency: 'USD' })
      expect(await store('US')).toEqual({ marketId: ids.usa, currency: 'USD' })
      expect(await store('uk')).toEqual({ marketId: null, currency: 'INR' })
    } finally {
      await db.sql`update market set web_mode = 'main', path_prefix = null where id = ${ids.usa}`
    }
    expect(await store('us')).toEqual({ marketId: null, currency: 'INR' })
  })

  it('sorts by the price shown in the shopper’s currency: a typed price in it, or the converted one', async () => {
    const usd = { 'x-shop-market': ids.usa, 'x-shop-currency': 'USD' }
    // Converted at 1.08 / 90: shirt 9.59, kurta 11.99, dress 35.99; a dress typed at 5.00 in dollars is the cheapest.
    expect(slugs((await list('(sort: PRICE_LOW)', usd)).listing)).toEqual(['shirt', 'kurta', 'dress'])
    const [dressVersion] = await db.sql<{ id: string }[]>`select id from product_version where product_id = ${ids.dress}`
    await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${dressVersion?.id ?? ''}, ${t.storeA1}, 'USD', 500)`
    try {
      expect(slugs((await list('(sort: PRICE_LOW)', usd)).listing)).toEqual(['dress', 'shirt', 'kurta'])
      expect(slugs((await list('(sort: PRICE_HIGH)', usd)).listing)).toEqual(['kurta', 'shirt', 'dress'])
    } finally {
      await db.sql`delete from version_price where version_id = ${dressVersion?.id ?? ''} and currency = 'USD'`
    }
  })

  it('pages newest first through its own cursor, and refuses a tampered cursor value as INVALID_CURSOR, never a database error', async () => {
    const first = (await list('(first: 1)')).listing
    expect(slugs((await list(`(first: 1, after: "${first?.pageInfo.endCursor ?? ''}")`)).listing)).toEqual(['dress'])
    const forged = (sort: string, value: string) => encodeValueCursor({ sort, value, id: ids.kurta })
    for (const [sort, arg, value] of [['price_low', 'PRICE_LOW', 'abc'], ['price_high', 'PRICE_HIGH', '99999999999999999999'], ['newest', 'NEWEST', '2026-02-30 00:00:00+00'], ['newest', 'NEWEST', 'yesterday'], ['name', 'NAME', 'x\u0000']] as const) {
      expect((await list(`(sort: ${arg}, after: ${JSON.stringify(forged(sort, value))})`)).code).toBe('INVALID_CURSOR')
    }
    expect((await list(`(collection: "summer", sort: COLLECTION, after: ${JSON.stringify(forged('collection', '1.5'))})`)).code).toBe('INVALID_CURSOR')
  })

  it('lists a collection in its own order, and another market’s products at its prices in its currency', async () => {
    expect(slugs((await list('(collection: "summer")')).listing)).toEqual(['dress', 'kurta'])
    const usa = (await list('(collection: "summer")', { 'x-shop-market': ids.usa })).listing
    expect(slugs(usa)).toEqual(['shirt', 'dress', 'kurta'])
    expect(usa?.nodes.map((n) => n.price?.currency)).toEqual(['USD', 'USD', 'USD'])
    expect(usa?.nodes[0]?.price?.amount).toMatch(/99$/)
    expect(slugs((await list('(collection: "nowhere")')).listing)).toEqual([])
  })

  it('narrows by a price range, either end open, matching any version at the price shown, and answers the listing’s bounds', async () => {
    // The bounds leave out the hidden kurta (₹1.00) and the shirt this market doesn't sell (₹799.00).
    expect(await bounded('(minPrice: "100000")')).toMatchObject({ slugs: ['kurta', 'dress'], bounds: { min: { amount: '99900', currency: 'INR' }, max: { amount: '299900', currency: 'INR' } }, code: undefined })
    expect((await bounded('(maxPrice: "100000")')).slugs).toEqual(['kurta'])
    expect((await bounded('(minPrice: "150000", maxPrice: "200000")')).slugs).toEqual([])
    expect((await bounded('(minPrice: "149900", maxPrice: "149900")')).slugs).toEqual(['kurta'])
    // In dollars at 1.08 / 90 rounded up to 99: kurta's cheaper version 11.99, though unrounded it is 11.988.
    expect(await bounded('(minPrice: "1199", maxPrice: "1199")', inUsd())).toMatchObject({ slugs: ['kurta'], bounds: { min: { amount: '999', currency: 'USD' }, max: { amount: '3599', currency: 'USD' } }, code: undefined })
    for (const bad of ['(minPrice: "abc")', '(minPrice: "-1")', '(minPrice: "200000", maxPrice: "100000")', '(maxPrice: "99999999999999999")']) expect((await bounded(bad)).code).toBe('INVALID_INPUT')
  })

  it('matches the price shown after a market’s adjustment and under nearest rounding, as the cards show it', async () => {
    await db.sql`update market set price_adjustment_bps = 1000 where store_id = ${t.storeA1} and is_primary`
    try {
      // +10%: kurta’s ₹999.00 shows as ₹1,098.90, dress’s ₹2,999.00 as ₹3,298.90.
      expect(await bounded('(minPrice: "109890", maxPrice: "109890")')).toMatchObject({ slugs: ['kurta'], prices: ['109890'], bounds: { min: { amount: '109890' }, max: { amount: '329890' } } })
      expect((await bounded('(maxPrice: "109889")')).slugs).toEqual([])
    } finally {
      await db.sql`update market set price_adjustment_bps = 0 where store_id = ${t.storeA1} and is_primary`
    }
    await db.sql`update store_currency set rounding = 'nearest' where store_id = ${t.storeA1} and currency = 'USD'`
    try {
      // At 1.08 / 90 to the nearest dollar: shirt $10, kurta $12, dress $36.
      expect(await bounded('(minPrice: "1200", maxPrice: "1200")', inUsd())).toMatchObject({ slugs: ['kurta'], prices: ['1200'], bounds: { min: { amount: '1000' }, max: { amount: '3600' } } })
      expect((await bounded('(minPrice: "1199", maxPrice: "1199")', inUsd())).slugs).toEqual([])
    } finally {
      await db.sql`update store_currency set rounding = 'ends-99' where store_id = ${t.storeA1} and currency = 'USD'`
    }
  })

  it('narrows by filter choices and counts each value before the choice', async () => {
    const { listing } = await list(`(filters: ["${ids.cotton}"])`)
    expect(slugs(listing)).toEqual(['kurta'])
    expect(listing?.facets).toEqual([{ name: 'Fabric', values: [{ name: 'Cotton', count: 1 }, { name: 'Linen', count: 1 }] }])
    expect(slugs((await list(`(filters: ["${ids.cotton}", "${ids.linen}"])`)).listing)).toEqual(['kurta', 'dress'])
    expect((await list('(filters: ["nope"])')).code).toBe('INVALID_INPUT')
  })

  it('searches by words, in the shopper’s language too', async () => {
    const found = await gql('{ search(query: "kurta") { nodes { slug } } }')
    expect(found.data?.['search']).toEqual({ nodes: [{ slug: 'kurta' }] })
    expect((await gql('{ search(query: "कुर्ता") { nodes { name: slug } } }', { 'x-shop-language': 'hi-IN' })).data?.['search']).toEqual({ nodes: [{ name: 'kurta-hi' }] })
    // A blank search is refused, never the whole catalogue.
    for (const query of ['', '   ']) expect((await gql(`{ search(query: "${query}") { nodes { slug } } }`)).errors?.[0]?.extensions['code']).toBe('INVALID_INPUT')
  })
})

describe('a product page', () => {
  const page = `query P($slug: String!) { product(slug: $slug) {
    name price { amount } compareAt { amount } inStock soldHere badges { label }
    options { name values { name } } versions { price { amount } compareAt { amount } available inStock choices { optionId } }
    specs { name value } faqs { question } highlights compliance { region field value } filters { filter value } photos { image { url } }
  } }`

  it('shows each version’s price, compare-at and stock, and the sections the store has switched on', async () => {
    const result = await gql(page, {}, { slug: 'kurta' })
    expect(result.data?.['product']).toMatchObject({
      name: 'Kurta',
      price: { amount: '99900' },
      compareAt: null,
      inStock: true,
      soldHere: true,
      options: [{ name: 'Colour', values: [{ name: 'Red' }] }],
      versions: [
        { price: { amount: '149900' }, compareAt: { amount: '199900' }, available: 3, inStock: true, choices: [{ optionId: ids.colour }] },
        { price: { amount: '99900' }, compareAt: null, available: 0, inStock: false, choices: [] },
      ],
      specs: [{ name: 'Fabric', value: 'Cotton' }],
      faqs: [],
      filters: [{ filter: 'Fabric', value: 'Cotton' }],
    })
    await db.sql`insert into store_feature (store_id, key, enabled) values (${t.storeA1}, 'faqs', true), (${t.storeA1}, 'specs', false)`
    expect((await gql(page, {}, { slug: 'kurta' })).data?.['product']).toMatchObject({ faqs: [{ question: 'Washable?' }], specs: [] })
  })

  it('shows related and compared products only where the market sells them, at most ten', async () => {
    await db.sql`insert into store_feature (store_id, key, enabled) values (${t.storeA1}, 'related', true) on conflict (store_id, key) do update set enabled = true`
    await db.sql`insert into product_related (product_id, related_product_id, store_id, position) values (${ids.kurta}, ${ids.shirt}, ${t.storeA1}, 0), (${ids.kurta}, ${ids.dress}, ${t.storeA1}, 1)`
    await db.sql`insert into product_story (product_id, store_id, draft, live, published_at) values
      (${ids.kurta}, ${t.storeA1}, '[]', ${db.sql.json([{ id: 'm1', kind: 'compare', title: null, productIds: [ids.shirt, ids.dress] }])}, now())`
    const result = await gql('{ product(slug: "kurta") { related { slug } story { kind products { slug } } } }')
    expect(result.data?.['product']).toEqual({ related: [{ slug: 'dress' }], story: [{ kind: 'compare', products: [{ slug: 'dress' }] }] })
    const usa = await gql('{ product(slug: "kurta") { related { slug } } }', { 'x-shop-market': ids.usa })
    expect(usa.data?.['product']).toEqual({ related: [{ slug: 'shirt' }, { slug: 'dress' }] })
  })

  it('leaves out a section the store’s plan doesn’t include, though the store has it switched on, and brings it back with the plan', async () => {
    const page = '{ product(slug: "kurta") { faqs { question } related { slug } } }'
    const plan = db.sql`(select plan_id from store_subscription where store_id = ${t.storeA1})`
    expect((await gql(page)).data?.['product']).toEqual({ faqs: [{ question: 'Washable?' }], related: [{ slug: 'dress' }] })
    await db.sql`update plan_entitlement set enabled = false where key = 'faqs_related' and plan_id = ${plan}`
    try {
      expect((await gql(page)).data?.['product']).toEqual({ faqs: [], related: [] })
    } finally {
      await db.sql`update plan_entitlement set enabled = true where key = 'faqs_related' and plan_id = ${plan}`
    }
    expect((await gql(page)).data?.['product']).toEqual({ faqs: [{ question: 'Washable?' }], related: [{ slug: 'dress' }] })
  })

  it('leaves out badges the plan doesn’t include, on the listing and the page, for that store only and also when the plan sets no row', async () => {
    const theirs = 'store-b1.shop.example'
    const badges = '{ product(slug: "kurta") { badges { label } } products { nodes { slug badges { label } } } }'
    const seen = async (on = host) => {
      const data = (await gql(badges, {}, {}, on)).data as { product: { badges: { label: string }[] }; products: { nodes: { slug: string; badges: { label: string }[] }[] } }
      return [data.product.badges.length, data.products.nodes.find((n) => n.slug === 'kurta')?.badges.length]
    }
    const [theirBadge] = await db.sql<{ id: string }[]>`insert into badge (store_id, label, tone, rule, position) values (${t.storeB1}, 'Theirs', 'neutral', 'manual', 0) returning id`
    await db.sql`insert into product_badge (product_id, badge_id, store_id) values (${ids.other}, ${theirBadge?.id ?? ''}, ${t.storeB1})`
    const planOf = (store: string) => db.sql`(select plan_id from store_subscription where store_id = ${store})`
    expect(await seen()).toEqual([3, 3])
    expect(await seen(theirs)).toEqual([1, 1])
    await db.sql`update plan_entitlement set enabled = false where key = 'badges' and plan_id = ${planOf(t.storeA1)}`
    expect(await seen()).toEqual([0, 0])
    expect(await seen(theirs)).toEqual([1, 1])
    await db.sql`delete from plan_entitlement where key = 'badges' and plan_id = ${planOf(t.storeA1)}`
    expect(await seen()).toEqual([0, 0])
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, enabled) select plan_id, partner_id, 1, 'badges', true from store_subscription where store_id = ${t.storeA1}`
    expect(await seen()).toEqual([3, 3])
    expect(await seen(theirs)).toEqual([1, 1])
  })

  it('shows at most 10 related products, 5 a comparison and 20 compared in all', async () => {
    const many: string[] = []
    for (let i = 0; i < 30; i += 1) {
      const id = await product(t.storeA1, `extra-${i}`, '2026-07-01T00:00:00Z')
      await version(t.storeA1, id, '1000', null, 0, null)
      many.push(id)
    }
    await db.sql`delete from product_related where product_id = ${ids.kurta}`
    for (const [i, id] of many.slice(0, 12).entries()) await db.sql`insert into product_related (product_id, related_product_id, store_id, position) values (${ids.kurta}, ${id}, ${t.storeA1}, ${i})`
    const modules = [0, 1, 2, 3, 4].map((m) => ({ id: `m${m}`, kind: 'compare', title: null, productIds: many.slice(m * 6, m * 6 + 6) }))
    await db.sql`update product_story set live = ${db.sql.json(modules)} where product_id = ${ids.kurta}`
    const page = (await gql('{ product(slug: "kurta") { related { slug } story { kind products { slug } } } }')).data?.['product'] as { related: unknown[]; story: { products: unknown[] }[] }
    expect(page.related).toHaveLength(10)
    expect(page.story.every((m) => m.products.length <= 5)).toBe(true)
    expect(page.story.reduce((sum, m) => sum + m.products.length, 0)).toBe(20)
  })

  it('finds it by its web address in the shopper’s language, and says when the market can’t sell it', async () => {
    expect((await gql('{ product(slug: "kurta-hi") { name } }', { 'x-shop-language': 'hi-IN' })).data?.['product']).toEqual({ name: 'कुर्ता' })
    expect((await gql('{ product(slug: "shirt") { soldHere } }')).data?.['product']).toEqual({ soldHere: false })
    expect((await gql('{ product(slug: "shirt") { soldHere } }', inUsd())).data?.['product']).toEqual({ soldHere: true })
    // Missing legal details (the dress has no origin or MRP for India) don't stop a sale, as in the cart (#1990).
    expect((await gql('{ product(slug: "dress") { soldHere } }')).data?.['product']).toEqual({ soldHere: true })
    expect((await gql('{ product(slug: "hidden-kurta") { name } }')).data?.['product']).toBeNull()
  })
})

describe('stock a storefront may read (migration 0065)', () => {
  const shopper = (storeId: string, partnerId: string): TenantContext => ({ caller: { kind: 'shopper', customerId: null }, partnerId, storeId, sellerScope: { kind: 'all' }, subscription: 'active' })
  const stock = (context: TenantContext, versionIds: string[]) => withScope(db.sql, context, (tx) => tx<{ version_id: string; available: number }[]>`select version_id, available from shop_stock(${pgArray(versionIds)}::uuid[])`)

  it('answers for its own store’s visible versions only: never a hidden product’s, nor another store’s', async () => {
    expect(await stock(shopper(t.storeA1, t.partnerA), [ids.red, ids.hiddenVersion, ids.otherVersion])).toEqual([{ version_id: ids.red, available: 3 }])
    expect(await stock(shopper(t.storeB1, t.partnerB), [ids.red])).toEqual([])
  })

  it('answers nothing outside shop scope, and only app_shop may call it', async () => {
    const merchant: TenantContext = { caller: { kind: 'person', userId: 'u', sessionId: 's' }, partnerId: t.partnerA, storeId: t.storeA1, sellerScope: { kind: 'all' }, subscription: 'active' }
    await expect(withScope(db.sql, merchant, (tx) => tx`select * from shop_stock(${pgArray([ids.red])}::uuid[])`)).rejects.toThrow(/permission denied/)
  })
})

describe('limits and isolation', () => {
  const theirs = 'store-b1.shop.example'

  it('caps a page at 50, a search at 100 characters and filter choices at 50, and reads % and _ as themselves', async () => {
    const many = await Promise.all(Array.from({ length: 51 }, (_, i) => product(t.storeB1, `bulk-${i}`, '2026-10-01T00:00:00Z')))
    await Promise.all(many.map((id, i) => version(t.storeB1, id, String(1000 + i), null, 0, null)))
    const page = (await gql('{ products(first: 500) { nodes { slug } pageInfo { hasNextPage } } }', {}, {}, theirs)).data?.['products'] as { nodes: unknown[]; pageInfo: { hasNextPage: boolean } }
    expect([page.nodes.length, page.pageInfo.hasNextPage]).toEqual([50, true])
    expect((await list(`(search: "${'x'.repeat(101)}")`)).code).toBe('INVALID_INPUT')
    expect((await list(`(filters: [${Array.from({ length: 51 }, () => `"${crypto.randomUUID()}"`).join(', ')}])`)).code).toBe('INVALID_INPUT')
    expect(slugs((await list('(search: "%")')).listing)).toEqual([])
    expect(slugs((await list('(search: "_")')).listing)).toEqual([])
  })

  it('refuses a tampered cursor on every sort, after or before', async () => {
    const forged = (sort: string, value: string) => JSON.stringify(encodeValueCursor({ sort, value, id: ids.kurta }))
    for (const [sort, arg] of [['newest', 'NEWEST'], ['price_low', 'PRICE_LOW'], ['price_high', 'PRICE_HIGH'], ['name', 'NAME']] as const) {
      const bad = sort === 'name' ? 'x\u0000' : 'nope'
      expect((await list(`(sort: ${arg}, after: ${forged(sort, bad)})`)).code).toBe('INVALID_CURSOR')
      expect((await list(`(sort: ${arg}, before: ${forged(sort, bad)})`)).code).toBe('INVALID_CURSOR')
    }
  })

  it('shows another store’s shopper only that store’s product of the same address, and none of this store’s filters, collections or markets', async () => {
    const page = await gql(`{ product(slug: "kurta") { id } products(filters: ["${ids.cotton}"]) { nodes { slug } facets { name } } }`, {}, {}, theirs)
    expect(page.data?.['product']).toEqual({ id: ids.other })
    expect(page.data?.['products']).toEqual({ nodes: [], facets: [] })
    expect(((await gql('{ products(collection: "summer") { nodes { slug } } }', {}, {}, theirs)).data?.['products'] as { nodes: unknown[] }).nodes).toEqual([])
    expect((await gql('{ store { marketId currency } }', { 'x-shop-market': ids.usa }, {}, theirs)).data?.['store']).toEqual({ marketId: null, currency: 'INR' })
    // A range around this store's kurta finds nothing there, and the bounds are of that store's own prices (₹1.00 and up, never ₹999.00).
    const theirPrices = await bounded('(minPrice: "99900", maxPrice: "299900")', {}, theirs)
    expect(theirPrices.slugs).toEqual([])
    const ends = theirPrices.bounds as { min: { amount: string }; max: { amount: string } }
    expect([ends.min.amount, BigInt(ends.max.amount) < 99900n]).toEqual(['100', true])
  })
})

// Card #1011: the catalogue snapshot records this Shop API's answers, as a shopper on the store's live host would get them.
describe('recording the catalogue for a live build', () => {
  const recorder = () => shopCatalogueRecorder(db.sql, { domain: 'shop.example', suffix: '' }, () => new Date())
  const record = async (on: string) => {
    const base = await recorder().base(on)
    if (!base) return null
    const batch = await recorder().products(on, base.slugs, base.store)
    return { answers: [...base.answers, ...batch.answers], products: batch.products, collections: base.collections, failed: base.failed + batch.failed }
  }

  it('records only what this store’s shoppers see, each product with its versions’ addresses, prices in minor units', async () => {
    const recorded = await record(host)
    expect(recorded?.failed).toBe(0)
    const slugs = recorded?.products.map((p) => p.slug) ?? []
    expect(slugs).toContain('kurta')
    expect(slugs).toContain('dress')
    expect(slugs).not.toContain('hidden-kurta')
    expect(recorded?.products.find((p) => p.slug === 'kurta')?.versions.sort()).toEqual([ids.red, ids.blue].sort())
    expect(recorded?.products.find((p) => p.slug === 'dress')?.versions).toEqual([])
    expect(recorded?.collections).toEqual([{ slug: 'summer' }])
    const answer = (operation: string, variables: Record<string, unknown>) => recorded?.answers.find((a) => a.operation === operation && JSON.stringify(a.variables) === JSON.stringify(variables))?.data
    expect(answer('Product', { slug: 'kurta' })).toMatchObject({ product: { slug: 'kurta', price: { amount: '99900', currency: 'INR' } }, store: { marketId: null } })
    expect(answer('Listing', { collection: 'summer', sort: 'COLLECTION', first: 24 })).toMatchObject({ products: { nodes: expect.arrayContaining([expect.objectContaining({ slug: 'dress' })]) } })
    expect(answer('Collection', { slug: 'all' })).toEqual({ collection: null })
    expect(answer('Listing', { sort: 'NEWEST', first: 24 })).toBeDefined()
    // Store B’s product shares the slug, never its id or its price.
    expect(JSON.stringify(recorded)).not.toContain(ids.other)
    expect(JSON.stringify(recorded)).not.toContain(ids.hidden)
  })

  it('records nothing for a host that serves no open store', async () => {
    expect(await record('nobody.shop.example')).toBeNull()
    expect(await recorder().store('nobody.shop.example')).toBeNull()
  })

  // Card #1460: a photo is listed once however many versions show it, with its version when only one does; #1820: with every version that shows it.
  it('lists each photo once: with its version when one version shows it, and as a product photo when several do, naming every version that shows it', async () => {
    const asset = async () => {
      const [file] = await db.sql<{ id: string }[]>`insert into asset (store_id, r2_key, kind, mime, bytes, checksum) values (${t.storeA1}, ${`stores/${t.storeA1}/assets/${crypto.randomUUID()}.png`}, 'image', 'image/png', 1, ${'0'.repeat(64)}) returning id`
      if (!file) throw new Error('no asset')
      await db.sql`insert into product_photo (product_id, store_id, asset_id, position) values (${ids.kurta}, ${t.storeA1}, ${file.id}, (select count(*) from product_photo where product_id = ${ids.kurta}))`
      return file.id
    }
    const [shared, single] = [await asset(), await asset()]
    const read = async () => (await db.sql.begin((tx) => selectShopProductRows(tx, t.storeA1, [ids.kurta], 'en')))[0]?.photos ?? []
    const listed = (photos: { asset_id: string }[]) => photos.map((p) => p.asset_id)
    await db.sql`update product_version set photo_asset_id = ${single} where id = ${ids.red}`
    const one = await read()
    expect(listed(one)).toEqual([shared, single])
    expect(one.find((p) => p.asset_id === single)?.version_id).toBe(ids.red)
    expect(one.find((p) => p.asset_id === shared)?.version_id).toBeNull()
    expect(one.find((p) => p.asset_id === single)?.version_ids).toEqual([ids.red])
    expect(one.find((p) => p.asset_id === shared)?.version_ids).toEqual([])
    await db.sql`update product_version set photo_asset_id = ${shared} where product_id = ${ids.kurta}`
    const many = await read()
    expect(listed(many)).toEqual([shared, single])
    expect(new Set(listed(many)).size).toBe(many.length)
    expect(many.find((p) => p.asset_id === shared)?.version_id).toBeNull()
    const all = await db.sql<{ id: string }[]>`select id from product_version where product_id = ${ids.kurta} and deleted_at is null order by position, id`
    expect(many.find((p) => p.asset_id === shared)?.version_ids).toEqual(all.map((v) => v.id))
    await db.sql`update product_photo set version_id = ${ids.red} where product_id = ${ids.kurta} and asset_id = ${shared}`
    expect((await read()).find((p) => p.asset_id === shared)?.version_id).toBeNull()
    await db.sql`update product_version set photo_asset_id = null where product_id = ${ids.kurta}`
    const legacy = await read()
    expect(legacy.find((p) => p.asset_id === shared)?.version_id).toBe(ids.red)
    expect(legacy.find((p) => p.asset_id === shared)?.version_ids).toEqual([ids.red])
    await db.sql`update product_version set photo_asset_id = null where product_id = ${ids.kurta}`
    await db.sql`delete from product_photo where product_id = ${ids.kurta}`
  })

  // Card #1105: the pictures a live build names are copied to the asset host, only this store's and only what shoppers see.
  it('copies the product’s pictures to the asset host and names the copies, never another store’s file', async () => {
    const asset = async (storeId: string) =>
      (await db.sql<{ id: string; r2_key: string }[]>`insert into asset (store_id, r2_key, kind, mime, bytes, checksum) values (${storeId}, ${`stores/${storeId}/assets/${crypto.randomUUID()}.png`}, 'image', 'image/png', 1, ${'0'.repeat(64)}) returning id, r2_key`)[0]
    const own = await asset(t.storeA1)
    const theirs = await asset(t.storeB1)
    if (!own || !theirs) throw new Error('no asset')
    await db.sql`insert into product_photo (product_id, store_id, asset_id, position) values (${ids.kurta}, ${t.storeA1}, ${own.id}, 0), (${ids.other}, ${t.storeB1}, ${theirs.id}, 0)`
    const published = new Map<string, string>()
    const copies: PictureCopies = {
      library: { get: async (key) => (key === own.r2_key || key === theirs.r2_key ? { body: new Blob([key]).stream() } : null) },
      published: {
        list: async ({ prefix }) => ({ objects: [...published.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
        put: async (key, value, o) => void (await new Response(value).arrayBuffer(), published.set(key, o.httpMetadata.contentType)),
      },
      origin: 'https://sf-assets.shop.example',
    }
    const recording = shopCatalogueRecorder(db.sql, { domain: 'shop.example', suffix: '' }, () => new Date(), copies)
    const base = await recording.base(host)
    const batch = await recording.products(host, ['kurta'], base?.store ?? null)
    const copy = `stores/${t.storeA1}/media/${own.id}`
    expect([...published.keys()]).toEqual([copy])
    expect(published.get(copy)).toBe('image/png')
    expect(batch.answers[0]?.data).toMatchObject({ product: { photos: [{ image: { url: `https://sf-assets.shop.example/${copy}` } }] } })
    expect(JSON.stringify([base, batch])).not.toContain(theirs.id)
  })

  // Card #1129: the store's logo is recorded with the catalogue, so a live page shows its copy on the asset host.
  it('records the store’s logo as the Brand answer and copies it to the asset host', async () => {
    const [logo] = await db.sql<{ id: string; r2_key: string }[]>`insert into asset (store_id, r2_key, kind, mime, bytes, checksum) values (${t.storeA1}, ${`stores/${t.storeA1}/assets/${crypto.randomUUID()}.png`}, 'image', 'image/png', 1, ${'0'.repeat(64)}) returning id, r2_key`
    if (!logo) throw new Error('no asset')
    await db.sql`update store set logo_asset_id = ${logo.id} where id = ${t.storeA1}`
    const published = new Set<string>()
    const copies: PictureCopies = {
      library: { get: async (key) => (key === logo.r2_key ? { body: new Blob([key]).stream() } : null) },
      published: {
        list: async ({ prefix }) => ({ objects: [...published].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
        put: async (key, value) => void (await new Response(value).arrayBuffer(), published.add(key)),
      },
      origin: 'https://sf-assets.shop.example',
    }
    try {
      const base = await shopCatalogueRecorder(db.sql, { domain: 'shop.example', suffix: '' }, () => new Date(), copies).base(host)
      const copy = `stores/${t.storeA1}/media/${logo.id}`
      expect(published.has(copy)).toBe(true)
      expect(base?.answers.find((a) => a.operation === 'Brand')?.data).toEqual({ logo: { image: { url: `https://sf-assets.shop.example/${copy}` } }, favicon: { image: null } })
    } finally {
      await db.sql`update store set logo_asset_id = null where id = ${t.storeA1}`
    }
  })
})
