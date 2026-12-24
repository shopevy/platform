import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { StoreContext } from '#apis/store/access'
import { handleAssets } from '#apis/store/assets'
import { storeSchema } from '#apis/store/schema'
import { resolveStoreStanding, storeHeader, supplierHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { withSystemScope } from '#db/scoped/index'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { mp4Of, mp4WithoutLength, webmOf } from './support/video'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #293 (SAPI 3, part 1): products through the Store API, the merchant side over the store's
// catalogue and a supplier over its own products only (ACCESS §7.1, §11; CATALOG-DESIGN §3).

let db: TestDatabase
let t: Tenants
const now = new Date('2026-10-05T09:00:00Z')
type Who = 'owner' | 'staff' | 'supplier' | 'otherSupplier' | 'bOwner'
const people: Record<Who, string> = { owner: '', staff: '', supplier: '', otherSupplier: '', bOwner: '' }
const cookies: Record<Who, string> = { owner: '', staff: '', supplier: '', otherSupplier: '', bOwner: '' }
let smallStorePlan = ''

const user = async (partnerId: string, email: string, name: string) => {
  const [row] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${partnerId}, ${email}, ${name}, 'active') returning id`
  return row?.id ?? ''
}

const subscribe = async (storeId: string, partnerId: string, products: number) => {
  const [plan] = await db.sql<{ id: string }[]>`insert into plan (partner_id, name, status) values (${partnerId}, ${`Plan ${products}`}, 'live') returning id`
  await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) values (${plan?.id ?? ''}, ${partnerId}, 1, 'products', ${products}), (${plan?.id ?? ''}, ${partnerId}, 1, 'photos_per_product', 2147483647)`
  await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, enabled) values (${plan?.id ?? ''}, ${partnerId}, 1, 'product_video', true)`
  await db.sql`update store set plan_id = ${plan?.id ?? ''}, pricing_currency = 'INR' where id = ${storeId}`
  await db.sql`delete from store_subscription where store_id = ${storeId}`
  await db.sql`
    insert into store_subscription (store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end)
    values (${storeId}, ${partnerId}, ${plan?.id ?? ''}, 1, 'active', 'month', 'INR', 0, ${now}, ${new Date(now.getTime() + 30 * 86_400_000)})
  `
  return plan?.id ?? ''
}

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`update seller set access_level = 'vendor-catalogue' where id in (${t.sellerA1First}, ${t.sellerA1Second})`
  people.owner = await user(t.partnerA, 'owner@a.example', 'Olivia Owner')
  people.staff = await user(t.partnerA, 'staff@a.example', 'Sam Staff')
  people.supplier = await user(t.partnerA, 'anand@a.example', 'Anand')
  people.otherSupplier = await user(t.partnerA, 'bhatia@a.example', 'Bhatia')
  people.bOwner = await user(t.partnerB, 'owner@b.example', 'Bea Owner')
  await db.sql`insert into membership (user_id, store_id, role_key, status) values (${people.owner}, ${t.storeA1}, 'owner', 'active'), (${people.staff}, ${t.storeA1}, 'staff', 'active'), (${people.bOwner}, ${t.storeB1}, 'owner', 'active')`
  await db.sql`insert into membership (user_id, store_id, seller_id, role_key, status) values (${people.supplier}, ${t.storeA1}, ${t.sellerA1First}, 'supplier-admin', 'active'), (${people.otherSupplier}, ${t.storeA1}, ${t.sellerA1Second}, 'supplier-admin', 'active')`
  await subscribe(t.storeA1, t.partnerA, 50)
  await subscribe(t.storeB1, t.partnerB, 50)
  smallStorePlan = await subscribe(t.storeA2, t.partnerA, 2)
  for (const who of Object.keys(cookies) as Who[]) {
    cookies[who] = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: people[who], partnerId: who === 'bOwner' ? t.partnerB : t.partnerA }, now))
  }
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const sellerOf: Partial<Record<Who, () => string>> = { supplier: () => t.sellerA1First, otherSupplier: () => t.sellerA1Second }

const gql = async (source: string, who: Who, variables: Record<string, unknown> = {}, storeId = who === 'bOwner' ? t.storeB1 : t.storeA1) => {
  const partnerId = who === 'bOwner' ? t.partnerB : t.partnerA
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const seller = sellerOf[who]?.()
  const headers: Record<string, string> = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: storeId, ...(seller ? { [supplierHeader]: seller } : {}) }
  const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), partnerId, now, activityLog, facts)
  const contextValue: StoreContext = { standing, partnerId, sql: db.sql, activity: activityLog, facts, now: () => now, files: r2 }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue, variableValues: variables })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined, errors: result.errors }
}

// The ASSETS bucket, in memory: what a put stored is what a get returns.
const bucket = new Map<string, Uint8Array>()
const r2 = {
  put: async (key: string, value: Uint8Array) => void bucket.set(key, value),
  get: async (key: string) => {
    const value = bucket.get(key)
    return value ? { body: new Response(value.slice()).body as ReadableStream } : null
  },
}

const contextFor = async (who: Who, storeId: string) => {
  const partnerId = who === 'bOwner' ? t.partnerB : t.partnerA
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const seller = sellerOf[who]?.()
  const headers: Record<string, string> = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: storeId, ...(seller ? { [supplierHeader]: seller } : {}) }
  const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), partnerId, now, activityLog, facts)
  return { standing, partnerId, sql: db.sql, activity: activityLog, facts, now: () => now } satisfies StoreContext
}

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 0x80, 0, 0, 1, 0xe0, 8, 6, 0, 0, 0])

const upload = async (who: Who, body: Uint8Array<ArrayBuffer> = png, storeId = who === 'bOwner' ? t.storeB1 : t.storeA1) => {
  const response = await handleAssets(new Request('https://store.example/api/assets', { method: 'POST', body }), await contextFor(who, storeId), r2)
  const answer = (await response.json()) as { ok: boolean; code?: string; asset?: { id: string; width: number; height: number } }
  return { status: response.status, ...answer }
}

const fetchAsset = async (who: Who, id: string) => (await handleAssets(new Request(`https://store.example/api/assets/${id}`), await contextFor(who, who === 'bOwner' ? t.storeB1 : t.storeA1), r2)).status

const save = `mutation Save($id: ID, $revision: Int, $input: ProductInput!) { saveProduct(id: $id, revision: $revision, input: $input) { id slug revision } }`
const price = (amount: string, compareAtAmount?: string) => ({ currency: 'INR', amount, ...(compareAtAmount ? { compareAtAmount } : {}) })
const simple = (name: string, extra: Record<string, unknown> = {}) => ({ name, options: [], versions: [{ choices: [], prices: [price('129900')] }], ...extra })

const create = async (who: Who, input: Record<string, unknown>, storeId?: string) => {
  const result = await gql(save, who, { input }, storeId)
  return { saved: result.data?.['saveProduct'] as { id: string; slug: string; revision: number } | undefined, code: result.code }
}

type Detail = {
  id: string
  name: string
  slug: string
  visible: boolean
  revision: number
  shared: boolean
  supplier: { id: string; name: string } | null
  options: { id: string; name: string; values: { id: string; name: string }[] }[]
  versions: { id: string; choices: string[]; sku: string | null; prices: { currency: string; amount: string; compareAtAmount: string | null }[] }[]
}
const detail = async (who: Who, id: string): Promise<Detail | null> =>
  (await gql(`query P($id: ID!) { product(id: $id) { id name slug visible revision shared supplier { id name } options { id name values { id name } } versions { id choices sku prices { currency amount compareAtAmount } } } }`, who, { id })).data?.['product'] as Detail | null

const listed = async (who: Who, args = '') =>
  ((await gql(`{ products${args} { nodes { id name visible supplier { name } versionCount buyable minPrice { amount currency } } } }`, who)).data?.['products'] as { nodes: { id: string; name: string; supplier: { name: string } | null; minPrice: { amount: string } | null }[] }).nodes

describe('the merchant side', () => {
  it('creates a simple product with one hidden version and lists it with its price', async () => {
    const { saved } = await create('owner', simple('Cotton shirt'))
    expect(saved).toMatchObject({ slug: 'cotton-shirt', revision: 1 })
    const product = await detail('owner', saved?.id ?? '')
    expect(product).toMatchObject({ name: 'Cotton shirt', visible: true, shared: false, supplier: null, options: [], versions: [{ choices: [], prices: [{ currency: 'INR', amount: '129900', compareAtAmount: null }] }] })
    const nodes = await listed('owner')
    expect(nodes.find((n) => n.id === saved?.id)).toMatchObject({ name: 'Cotton shirt', minPrice: { amount: '129900' } })
    const [entry] = await db.sql<{ action: string; actor_id: string }[]>`select action, actor_id from activity_log where target_id = ${saved?.id ?? ''}`
    expect(entry).toEqual({ action: 'product.created', actor_id: people.owner })
  })

  it('makes every combination a version and keeps each version’s choices', async () => {
    const options = [
      { name: 'Size', values: [{ name: 'S' }, { name: 'M' }] },
      { name: 'Colour', values: [{ name: 'Red' }, { name: 'Blue' }] },
    ]
    const versions = ['S', 'M'].flatMap((size) => ['Red', 'Blue'].map((colour) => ({ choices: [size, colour], sku: `TEE-${size}-${colour}`, prices: [price('99900')] })))
    const { saved } = await create('owner', { name: 'Tee', options, versions })
    const product = await detail('owner', saved?.id ?? '')
    expect(product?.options.map((o) => [o.name, o.values.map((v) => v.name)])).toEqual([['Size', ['S', 'M']], ['Colour', ['Red', 'Blue']]])
    expect(product?.versions.map((v) => v.choices)).toEqual([['S', 'Red'], ['S', 'Blue'], ['M', 'Red'], ['M', 'Blue']])
  })

  it('saves at the revision it read, removes a dropped version, and keeps the price history', async () => {
    const { saved } = await create('owner', { name: 'Mug', options: [{ name: 'Size', values: [{ name: 'Small' }, { name: 'Large' }] }], versions: [{ choices: ['Small'], prices: [price('50000')] }, { choices: ['Large'], prices: [price('70000')] }] })
    const before = await detail('owner', saved?.id ?? '')
    const small = before?.versions[0]
    const option = before?.options[0]
    const input = { name: 'Mug', options: [{ id: option?.id, name: 'Size', values: [{ id: option?.values[0]?.id, name: 'Small' }] }], versions: [{ id: small?.id, choices: ['Small'], prices: [price('55000', '60000')] }] }
    const updated = await gql(save, 'owner', { id: saved?.id, revision: 1, input })
    expect(updated.data?.['saveProduct']).toMatchObject({ revision: 2 })
    const after = await detail('owner', saved?.id ?? '')
    expect(after?.versions.map((v) => [v.id, v.prices[0]?.amount, v.prices[0]?.compareAtAmount])).toEqual([[small?.id, '55000', '60000']])
    const history = await db.sql<{ amount: string; open: boolean }[]>`select amount::text, to_at is null as open from price_history where version_id = ${small?.id ?? ''} order by from_at, open`
    expect(history).toEqual([{ amount: '50000', open: false }, { amount: '55000', open: true }])
    const stale = await gql(save, 'owner', { id: saved?.id, revision: 1, input })
    expect(stale.code).toBe('STALE_REVISION')
    expect(stale.errors?.[0]?.extensions['revision']).toBe(2)
  })

  it('suffixes a web address already taken, and frees it when the product is deleted', async () => {
    const first = await create('owner', simple('Linen towel'))
    const second = await create('owner', simple('Linen towel'))
    expect([first.saved?.slug, second.saved?.slug]).toEqual(['linen-towel', 'linen-towel-2'])
    expect((await gql(`mutation D($ids: [ID!]!) { deleteProducts(ids: $ids) }`, 'owner', { ids: [first.saved?.id] })).data?.['deleteProducts']).toBe(1)
    expect(await detail('owner', first.saved?.id ?? '')).toBeNull()
    expect((await listed('owner')).some((n) => n.id === first.saved?.id)).toBe(false)
    expect((await create('owner', simple('Linen towel'))).saved?.slug).toBe('linen-towel')
  })

  it('keeps a live address through a rename, and changes it only when asked', async () => {
    const { saved } = await create('owner', simple('Wool hat'))
    const renamed = await gql(save, 'owner', { id: saved?.id, revision: 1, input: simple('Warm wool hat') })
    expect(renamed.data?.['saveProduct']).toMatchObject({ slug: 'wool-hat' })
    const moved = await gql(save, 'owner', { id: saved?.id, revision: 2, input: simple('Warm wool hat', { slug: 'warm-wool-hat' }) })
    expect(moved.data?.['saveProduct']).toMatchObject({ slug: 'warm-wool-hat' })
    // The old address answers 301 to the new one in every language the store offers (storefront ARCHITECTURE §8, #484).
    const redirects = await db.sql<{ from_path: string; to_path: string }[]>`select from_path, to_path from storefront_redirect where store_id = ${t.storeA1} and to_path like '%/warm-wool-hat'`
    expect(redirects).toEqual([{ from_path: '/products/wool-hat', to_path: '/products/warm-wool-hat' }])
  })

  it('records a supplier’s rename of its own product as the merchant’s does', async () => {
    const { saved } = await create('supplier', simple('Clay jug'))
    const moved = await gql(save, 'supplier', { id: saved?.id, revision: 1, input: simple('Clay jug', { slug: 'stoneware-jug' }) })
    const slug = (moved.data?.['saveProduct'] as { slug: string } | undefined)?.slug ?? ''
    expect(slug).toMatch(/^stoneware-jug/)
    const redirects = await db.sql<{ from_path: string }[]>`select from_path from storefront_redirect where store_id = ${t.storeA1} and to_path like ${`%/${slug}`}`
    expect(redirects.map((r) => r.from_path.split('/').at(-1))).toEqual([saved?.slug])
    // The supplier's own list below starts from its one product.
    await db.sql`update product set deleted_at = now() where id = ${saved?.id ?? ''}`
  })

  it('logs a bulk delete and a bulk hide as one entry per product', async () => {
    const ids = [(await create('owner', simple('Bulk one'))).saved?.id, (await create('owner', simple('Bulk two'))).saved?.id]
    await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: false }) }`, 'owner', { ids })
    expect((await gql(`mutation D($ids: [ID!]!) { deleteProducts(ids: $ids) }`, 'owner', { ids })).data?.['deleteProducts']).toBe(2)
    const entries = await db.sql<{ action: string; target_label: string }[]>`select action, target_label from activity_log where target_id = any(${`{${ids.join(',')}}`}::text[]) and action in ('product.deleted', 'product.hidden') order by action, target_label`
    expect(entries).toEqual([
      { action: 'product.deleted', target_label: 'Bulk one' },
      { action: 'product.deleted', target_label: 'Bulk two' },
      { action: 'product.hidden', target_label: 'Bulk one' },
      { action: 'product.hidden', target_label: 'Bulk two' },
    ])
  })

  it('duplicates into a hidden copy named "Copy of …", with its prices, no product codes and no stock', async () => {
    const { saved } = await create('owner', simple('Silk scarf', { versions: [{ choices: [], sku: 'SCARF-1', prices: [price('250000')] }] }))
    const home = (await db.sql<{ id: string }[]>`select id from warehouse where store_id = ${t.storeA1} and seller_id is null and is_default and deleted_at is null`)[0]?.id ?? ''
    const original = (await db.sql<{ id: string }[]>`select id from product_version where product_id = ${saved?.id ?? ''}`)[0]?.id ?? ''
    await db.sql`insert into stock_level (version_id, warehouse_id, store_id, on_hand, reserved) values (${original}, ${home}, ${t.storeA1}, 5, 0)`
    const make = async () => (await gql(`mutation C($id: ID!) { duplicateProduct(id: $id) { id slug } }`, 'owner', { id: saved?.id })).data?.['duplicateProduct'] as { id: string; slug: string }
    const copy = await make()
    expect(copy.slug).toBe('silk-scarf-2')
    expect(await detail('owner', copy.id)).toMatchObject({ name: 'Copy of Silk scarf', visible: false, versions: [{ sku: null, prices: [{ amount: '250000' }] }] })
    expect(await detail('owner', saved?.id ?? '')).toMatchObject({ name: 'Silk scarf', slug: saved?.slug })
    expect(await db.sql`select 1 from stock_level where version_id in (select id from product_version where product_id = ${copy.id})`).toHaveLength(0)
    // Each copy has its own web address.
    const second = await make()
    expect(new Set([saved?.slug, copy.slug, second.slug]).size).toBe(3)
  })

  it('keeps a copy’s name within the limit, however long the original’s is', async () => {
    const { saved } = await create('owner', simple('x'.repeat(255)))
    const copy = (await gql(`mutation C($id: ID!) { duplicateProduct(id: $id) { id } }`, 'owner', { id: saved?.id })).data?.['duplicateProduct'] as { id: string }
    const made = await detail('owner', copy.id)
    expect(made?.name).toHaveLength(255)
    expect(made?.name.startsWith('Copy of x')).toBe(true)
  })

  it('makes a supplier’s copy its own, named the same way, and lets Staff do nothing', async () => {
    const mine = (await create('supplier', simple('Supplier jar'))).saved
    const copy = (await gql(`mutation C($id: ID!) { duplicateProduct(id: $id) { id } }`, 'supplier', { id: mine?.id })).data?.['duplicateProduct'] as { id: string }
    expect(await detail('supplier', copy.id)).toMatchObject({ name: 'Copy of Supplier jar', shared: true, supplier: { id: t.sellerA1First } })
    expect((await gql(`mutation C($id: ID!) { duplicateProduct(id: $id) { id } }`, 'staff', { id: mine?.id })).code).toBe('FORBIDDEN')
    await gql(`mutation D($ids: [ID!]!) { deleteProducts(ids: $ids) }`, 'supplier', { ids: [mine?.id, copy.id] })
  })

  it('shows and hides in bulk, and counts each chip', async () => {
    const { saved } = await create('owner', simple('Bulk candle'))
    expect((await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: false }) }`, 'owner', { ids: [saved?.id] })).data?.['updateProducts']).toBe(1)
    expect((await detail('owner', saved?.id ?? ''))?.visible).toBe(false)
    expect((await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: true }) }`, 'owner', { ids: [saved?.id] })).data?.['updateProducts']).toBe(1)
    await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: false }) }`, 'owner', { ids: [saved?.id] })
    const counts = (await gql('{ productCounts { all visible hidden } }', 'owner')).data?.['productCounts'] as { all: number; visible: number; hidden: number }
    expect(counts.all).toBe(counts.visible + counts.hidden)
    expect(counts.hidden).toBeGreaterThanOrEqual(2)
  })

  it('never shows a product the plan paused or that waits for approval, in bulk or one at a time', async () => {
    const paused = (await create('owner', simple('Paused vase', { visible: false }))).saved
    const pending = (await create('owner', simple('Pending vase', { visible: false }))).saved
    await db.sql`update product set hidden_by = 'plan' where id = ${paused?.id ?? ''}`
    await db.sql`update product set approval_status = 'pending' where id = ${pending?.id ?? ''}`
    const show = await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: true }) }`, 'owner', { ids: [paused?.id, pending?.id] })
    expect(show.data?.['updateProducts']).toBe(0)
    for (const held of [paused, pending]) {
      expect((await detail('owner', held?.id ?? ''))?.visible).toBe(false)
      const resaved = await gql(save, 'owner', { id: held?.id, revision: held?.revision, input: { ...simple('Held again'), visible: true } })
      expect(resaved.code).toBe('NOT_SHOWABLE')
    }
    // Hiding is always allowed, and a held product saves while it stays hidden.
    expect((await gql(save, 'owner', { id: paused?.id, revision: paused?.revision, input: simple('Still paused') })).code).toBeUndefined()
  })

  it('refuses what the engine’s rules refuse, by code', async () => {
    expect((await create('owner', simple(''))).code).toBe('NAME_REQUIRED')
    expect((await create('owner', simple('No price', { versions: [{ choices: [], prices: [{ currency: 'USD', amount: '100' }] }] }))).code).toBe('PRICE_REQUIRED')
    expect((await create('owner', simple('Knife', { category: 'weapons' }))).code).toBe('CATEGORY_REFUSED')
    await create('owner', simple('Coded', { versions: [{ choices: [], sku: 'UNIQUE-1', prices: [price('100')] }] }))
    expect((await create('owner', simple('Coded again', { versions: [{ choices: [], sku: 'UNIQUE-1', prices: [price('100')] }] }))).code).toBe('DUPLICATE_SKU')
  })

  it('names the field of a product it refuses as not valid', async () => {
    const withVersion = (version: Record<string, unknown>) => simple('Necklace', { versions: [{ choices: [], prices: [price('100')], ...version }] })
    const refused = async (version: Record<string, unknown>) => {
      const result = await gql(save, 'owner', { input: withVersion(version) })
      return { code: result.code, field: result.errors?.[0]?.extensions['field'] }
    }
    expect(await refused({ hsCode: '7113' })).toEqual({ code: 'INVALID_INPUT', field: 'hsCode' })
    expect(await refused({ hsCode: 'ABC-necklace' })).toEqual({ code: 'INVALID_INPUT', field: 'hsCode' })
    expect(await refused({ weightGrams: -1 })).toEqual({ code: 'INVALID_INPUT', field: 'weight' })
    expect(await refused({ lengthMm: -1 })).toEqual({ code: 'INVALID_INPUT', field: 'box' })
    expect((await create('owner', withVersion({ hsCode: '711319' }))).saved).toBeDefined()
    expect((await create('owner', withVersion({ hsCode: '71131900' }))).saved).toBeDefined()
  })

  it('lets Staff read the catalogue but not write it', async () => {
    expect((await listed('staff')).length).toBeGreaterThan(0)
    expect((await create('staff', simple('Staff product'))).code).toBe('FORBIDDEN')
  })

  it('holds a store to its plan’s product limit and names the plan that unlocks more', async () => {
    const [bigger] = await db.sql<{ id: string }[]>`insert into plan (partner_id, name, status) values (${t.partnerA}, 'Bigger', 'live') returning id`
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) values (${bigger?.id ?? ''}, ${t.partnerA}, 1, 'products', 500)`
    const owner2 = await user(t.partnerA, 'owner2@a.example', 'Owner Two')
    await db.sql`insert into membership (user_id, store_id, role_key, status) values (${owner2}, ${t.storeA2}, 'owner', 'active')`
    const cookie = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: owner2, partnerId: t.partnerA }, now))
    const ownerTwo = async (source: string, variableValues: Record<string, unknown>) => {
      const facts = { requestId: 'r', ip: null, userAgent: null }
      const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers: { cookie: `${storeCookieName}=${cookie}`, [storeHeader]: t.storeA2 } }), t.partnerA, now, activityLog, facts)
      const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue: { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, now: () => now } satisfies StoreContext, variableValues })
      return result.errors?.[0]?.extensions ?? null
    }
    const asOwner2 = (name: string) => ownerTwo(save, { input: simple(name) })
    expect(await asOwner2('One')).toBeNull()
    expect(await asOwner2('Two')).toBeNull()
    expect(await asOwner2('Three')).toMatchObject({ code: 'PLAN_LIMIT', key: 'products', limit: 2, unlockedBy: { id: bigger?.id } })
    // A copy is a product too: at the limit it is refused, and nothing is made (#1446).
    const first = (await db.sql<{ id: string }[]>`select id from product where store_id = ${t.storeA2} and deleted_at is null order by created_at limit 1`)[0]?.id ?? ''
    expect(await ownerTwo('mutation C($id: ID!) { duplicateProduct(id: $id) { id } }', { id: first })).toMatchObject({ code: 'PLAN_LIMIT', key: 'products', limit: 2 })
    expect(await db.sql`select 1 from product where store_id = ${t.storeA2} and deleted_at is null`).toHaveLength(2)
    expect(smallStorePlan).not.toBe('')
  })
})

describe('a supplier', () => {
  let merchantProduct = ''
  let supplierProduct = ''
  let otherSupplierProduct = ''

  beforeAll(async () => {
    merchantProduct = (await create('owner', simple('Merchant own'))).saved?.id ?? ''
    supplierProduct = (await create('supplier', simple('Anand kurta'))).saved?.id ?? ''
    otherSupplierProduct = (await create('otherSupplier', simple('Bhatia shawl'))).saved?.id ?? ''
  })

  it('creates its own product, visible while the store needs no approval, owned by its seller', async () => {
    expect(supplierProduct).not.toBe('')
    const [row] = await db.sql<{ seller_id: string; visibility: string }[]>`select seller_id, visibility from product where id = ${supplierProduct}`
    expect(row).toEqual({ seller_id: t.sellerA1First, visibility: 'visible' })
    const [version] = await db.sql<{ seller_id: string }[]>`select seller_id from product_version where product_id = ${supplierProduct}`
    expect(version?.seller_id).toBe(t.sellerA1First)
  })

  it('pages products made in the same instant one at a time, every one once', async () => {
    // One statement gives all three the same now(), the case a millisecond cursor would skip.
    const made = (await db.sql<{ id: string }[]>`insert into product (store_id, name, slug) select ${t.storeB1}, 'Same instant ' || g, 'same-instant-' || g from generate_series(1, 3) g returning id`).map((r) => r.id)
    const seen: string[] = []
    let after: string | undefined
    for (let page = 0; page < 10; page += 1) {
      const answer = (await gql('query L($after: String) { products(first: 1, after: $after, search: "Same instant") { nodes { id } pageInfo { hasNextPage endCursor } } }', 'bOwner', { after })).data?.['products'] as { nodes: { id: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
      seen.push(...answer.nodes.map((n) => n.id))
      if (!answer.pageInfo.hasNextPage) break
      after = answer.pageInfo.endCursor ?? undefined
    }
    expect(seen.sort()).toEqual([...made].sort())
    await db.sql`delete from product where store_id = ${t.storeB1} and slug like 'same-instant-%'`
  })

  it('lists, counts and opens only its own products', async () => {
    expect((await listed('supplier')).map((n) => n.id)).toEqual([supplierProduct])
    expect((await gql('{ productCounts { all } }', 'supplier')).data?.['productCounts']).toEqual({ all: 1 })
    expect(await detail('supplier', merchantProduct)).toBeNull()
    expect(await detail('supplier', otherSupplierProduct)).toBeNull()
    expect(await detail('supplier', supplierProduct)).toMatchObject({ shared: true, supplier: { id: t.sellerA1First } })
    // Its supplier filter is its own scope: asking for another's gives nothing more.
    expect((await listed('supplier', `(supplier: "${t.sellerA1Second}")`)).map((n) => n.id)).toEqual([supplierProduct])
  })

  it('gets an address that says nothing of the merchant’s or another supplier’s products', async () => {
    await create('owner', simple('Secret launch'))
    const clash = await create('supplier', simple('Secret launch'))
    const fresh = await create('supplier', simple('Never used name'))
    // Both carry a random ending, so a taken address looks the same as a free one.
    expect(clash.saved?.slug).toMatch(/^secret-launch-[a-z2-9]{6}$/)
    expect(fresh.saved?.slug).toMatch(/^never-used-name-[a-z2-9]{6}$/)
  })

  it('uses a product code the merchant or another supplier uses without being told it exists', async () => {
    await create('owner', simple('Merchant coded', { versions: [{ choices: [], sku: 'SHARED-CODE', prices: [price('100')] }] }))
    await create('otherSupplier', simple('Other coded', { versions: [{ choices: [], sku: 'SHARED-CODE-2', prices: [price('100')] }] }))
    for (const sku of ['SHARED-CODE', 'SHARED-CODE-2']) {
      const made = await create('supplier', simple(`Supplier ${sku}`, { versions: [{ choices: [], sku, prices: [price('100')] }] }))
      expect(made.code).toBeUndefined()
    }
    // Its own codes are still its own to keep unique.
    expect((await create('supplier', simple('Supplier again', { versions: [{ choices: [], sku: 'SHARED-CODE', prices: [price('100')] }] }))).code).toBe('DUPLICATE_SKU')
  })

  it('hears only that the store is full at the plan’s limit, never the plan or what unlocks more', async () => {
    const [seller] = await db.sql<{ id: string }[]>`insert into seller (store_id, name, access_level, status) values (${t.storeA2}, 'Small supplier', 'vendor-catalogue', 'active') returning id`
    const person = await user(t.partnerA, 'small.supplier@a.example', 'Small')
    await db.sql`insert into membership (user_id, store_id, seller_id, role_key, status) values (${person}, ${t.storeA2}, ${seller?.id ?? ''}, 'supplier-admin', 'active')`
    const cookie = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: person, partnerId: t.partnerA }, now))
    const facts = { requestId: 'r', ip: null, userAgent: null }
    const headers = { cookie: `${storeCookieName}=${cookie}`, [storeHeader]: t.storeA2, [supplierHeader]: seller?.id ?? '' }
    const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, now, activityLog, facts)
    let refusal: Record<string, unknown> | null = null
    for (const name of ['S1', 'S2', 'S3']) {
      const result = await graphql({ schema: storeSchema as GraphQLSchema, source: save, contextValue: { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, now: () => now } satisfies StoreContext, variableValues: { input: simple(name) } })
      refusal = result.errors?.[0]?.extensions ?? refusal
    }
    expect(refusal).toEqual({ code: 'PLAN_LIMIT' })
  })

  it('can’t edit, duplicate or delete what isn’t its own, nor set visibility on a new product or in bulk', async () => {
    const input = simple('Taken over')
    for (const id of [merchantProduct, otherSupplierProduct]) {
      expect((await gql(save, 'supplier', { id, revision: 1, input })).code).toBe('NOT_FOUND')
      expect((await gql(`mutation C($id: ID!) { duplicateProduct(id: $id) { id } }`, 'supplier', { id })).code).toBe('NOT_FOUND')
      expect((await gql(`mutation D($ids: [ID!]!) { deleteProducts(ids: $ids) }`, 'supplier', { ids: [id] })).data?.['deleteProducts']).toBe(0)
    }
    expect((await create('supplier', simple('Shown', { visible: true }))).code).toBe('SUPPLIER_FIELD')
    expect((await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: false }) }`, 'supplier', { ids: [supplierProduct] })).code).toBe('FORBIDDEN')
    expect(await detail('owner', merchantProduct)).toMatchObject({ name: 'Merchant own' })
  })

  it('shows and hides its own product, but never one that waits for approval, was sent back or is hidden by the plan, a suspension or a removal (#1717)', async () => {
    const put = (set: string) => db.sql.unsafe(`update product set ${set} where id = '${supplierProduct}'`)
    const reset = (visibility: string) => put(`approval_status = null, hidden_by = null, status_before_hide = null, sent_back_reason = null, visibility = '${visibility}'`)
    const saveAs = async (visible: boolean) => {
      const [row] = await db.sql<{ revision: number }[]>`select revision from product where id = ${supplierProduct}`
      return gql(save, 'supplier', { id: supplierProduct, revision: row?.revision, input: simple('Anand kurta', { visible }) })
    }
    await reset('visible')
    expect((await saveAs(false)).code).toBeUndefined()
    expect((await detail('owner', supplierProduct))?.visible).toBe(false)
    expect((await saveAs(true)).code).toBeUndefined()
    expect((await detail('owner', supplierProduct))?.visible).toBe(true)
    expect(await db.sql`select 1 from activity_log where action = 'product.updated' and target_id = ${supplierProduct}`).not.toHaveLength(0)
    for (const held of ["approval_status = 'pending'", "approval_status = 'sent_back', sent_back_reason = 'Blurry'", "hidden_by = 'plan'", "hidden_by = 'seller_suspended', status_before_hide = 'visible'", "hidden_by = 'seller_removed', status_before_hide = 'visible'"]) {
      await reset('hidden')
      await put(held)
      expect((await saveAs(true)).code).toBe('NOT_SHOWABLE')
    }
    await reset('visible')
  })

  it('is seen by the merchant as a shared record named for its supplier', async () => {
    expect(await detail('owner', supplierProduct)).toMatchObject({ shared: true, supplier: { id: t.sellerA1First, name: 'Anand Textiles' } })
    const nodes = await listed('owner', `(supplier: "${t.sellerA1First}")`)
    expect(nodes.map((n) => n.id)).toContain(supplierProduct)
    expect(new Set(nodes.map((n) => n.supplier?.name))).toEqual(new Set(['Anand Textiles']))
    expect((await listed('owner', '(supplier: "own")')).some((n) => n.id === supplierProduct)).toBe(false)
  })
})

describe('photos, video and files', () => {
  it('holds a save to the plan’s Photos per product, keeps a product already over it, and reads Unlimited as 20 (#1961)', async () => {
    const setLimit = (amount: number) => db.sql`update plan_entitlement set amount = ${amount} where key = 'photos_per_product' and plan_id = (select plan_id from store where id = ${t.storeA1})`
    const limitFor = async (who: Who) => ((await gql('{ catalogueSettings { photosPerProduct } }', who)).data?.['catalogueSettings'] as { photosPerProduct: number }).photosPerProduct
    const photos = async (who: Who, n: number) => Promise.all(Array.from({ length: n }, async () => ({ assetId: (await upload(who)).asset?.id })))
    expect(await limitFor('owner')).toBe(20)
    const three = await photos('owner', 3)
    const { saved } = await create('owner', simple('Three photos', { photos: three }))
    try {
      await setLimit(2)
      expect(await limitFor('owner')).toBe(2)
      expect(await limitFor('supplier')).toBe(2)

      const refused = await gql(save, 'owner', { input: simple('Too many photos', { photos: await photos('owner', 3) }) })
      expect(refused.code).toBe('PLAN_LIMIT')
      expect(refused.errors?.[0]?.message).toBe('Your plan includes 2 photos per product. Remove one or change plans to add more.')
      expect(refused.errors?.[0]?.extensions).toMatchObject({ key: 'photos_per_product', limit: 2 })
      expect((await create('owner', simple('Two photos', { photos: await photos('owner', 2) }))).code).toBeUndefined()
      const supplier = await gql(save, 'supplier', { input: simple('Supplier photos', { photos: await photos('supplier', 3) }) })
      expect(supplier.errors?.[0]?.message).toBe('This store takes up to 2 photos per product.')
      expect(supplier.errors?.[0]?.extensions['unlockedBy']).toBeUndefined()

      // Over the lowered limit, the product keeps its 3 and saves; once it has 2, a third is refused again.
      const renamed = await gql(save, 'owner', { id: saved?.id, revision: saved?.revision, input: simple('Three photos, renamed', { photos: three }) })
      expect(renamed.code).toBeUndefined()
      const revision = (renamed.data?.['saveProduct'] as { revision: number }).revision
      const fewer = await gql(save, 'owner', { id: saved?.id, revision, input: simple('Three photos, renamed', { photos: three.slice(0, 2) }) })
      expect(fewer.code).toBeUndefined()
      const again = await gql(save, 'owner', { id: saved?.id, revision: revision + 1, input: simple('Three photos, renamed', { photos: three }) })
      expect(again.code).toBe('PLAN_LIMIT')

      await setLimit(2147483647)
      expect(await limitFor('owner')).toBe(20)
    } finally {
      await setLimit(2147483647)
    }
  })

  it('stores an upload under the store, reads it back to its own side only, and refuses what isn’t a photo or video', async () => {
    const mine = await upload('owner')
    expect(mine).toMatchObject({ status: 200, ok: true, asset: { width: 640, height: 480 } })
    const [row] = await db.sql<{ seller_id: string | null; r2_key: string; bytes: number }[]>`select seller_id, r2_key, bytes from asset where id = ${mine.asset?.id ?? ''}`
    expect(row?.seller_id).toBeNull()
    expect(row?.r2_key.startsWith(`stores/${t.storeA1}/assets/`)).toBe(true)
    expect(bucket.get(row?.r2_key ?? '')?.byteLength).toBe(png.byteLength)
    expect(await fetchAsset('owner', mine.asset?.id ?? '')).toBe(200)
    expect(await fetchAsset('supplier', mine.asset?.id ?? '')).toBe(404)
    expect(await fetchAsset('bOwner', mine.asset?.id ?? '')).toBe(404)
    expect(await upload('owner', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatchObject({ status: 415, code: 'UNSUPPORTED_TYPE' })
    expect(await upload('owner', new Uint8Array())).toMatchObject({ status: 400, code: 'EMPTY' })
    expect(await upload('staff')).toMatchObject({ status: 403, code: 'FORBIDDEN' })
  })

  it('links photos in order, shows them with the product, and lets an older client name a version’s photo by place', async () => {
    const [a, b] = [await upload('owner'), await upload('owner')]
    const options = [{ name: 'Colour', values: [{ name: 'Red' }, { name: 'Blue' }] }]
    const versions = [{ choices: ['Red'], prices: [price('100')] }, { choices: ['Blue'], prices: [price('100')] }]
    const { saved } = await create('owner', { name: 'Photographed', description: 'Soft.', options, versions, photos: [{ assetId: a.asset?.id, alt: 'Front' }, { assetId: b.asset?.id, version: 1 }], video: { url: 'https://www.youtube.com/watch?v=x' } })
    const shown = (await gql(`query P($id: ID!) { product(id: $id) { versions { id photoAssetId } photos { assetId url alt versionId width } video { url uploaded } } }`, 'owner', { id: saved?.id })).data?.['product'] as { versions: { id: string; photoAssetId: string | null }[]; photos: { assetId: string; url: string; alt: string | null; versionId: string | null; width: number }[]; video: { url: string; uploaded: boolean } }
    expect(shown.photos).toEqual([
      { assetId: a.asset?.id, url: `/api/assets/${a.asset?.id}`, alt: 'Front', versionId: null, width: 640 },
      { assetId: b.asset?.id, url: `/api/assets/${b.asset?.id}`, alt: null, versionId: null, width: 640 },
    ])
    expect(shown.versions.map((v) => v.photoAssetId)).toEqual([null, b.asset?.id])
    expect(shown.video).toEqual({ url: 'https://www.youtube.com/watch?v=x', uploaded: false })
    const nodes = (await gql('{ products(filter: "missing_info") { nodes { id } } }', 'owner')).data?.['products'] as { nodes: { id: string }[] }
    expect(nodes.nodes.some((n) => n.id === saved?.id)).toBe(false)
    const copy = (await gql(`mutation C($id: ID!) { duplicateProduct(id: $id) { id } }`, 'owner', { id: saved?.id })).data?.['duplicateProduct'] as { id: string }
    const copied = (await gql(`query P($id: ID!) { product(id: $id) { photos { assetId } } }`, 'owner', { id: copy.id })).data?.['product'] as { photos: { assetId: string }[] }
    expect(copied.photos.map((p) => p.assetId)).toEqual([a.asset?.id, b.asset?.id])

    // Dropping Blue without sending photos keeps its photo as the product's own, never on a version that's gone.
    const versionsNow = [{ id: shown.versions[0]?.id, choices: ['Red'], prices: [price('100')] }]
    const kept = await gql(save, 'owner', { id: saved?.id, revision: saved?.revision, input: { name: 'Photographed', description: 'Soft.', options: [{ name: 'Colour', values: [{ name: 'Red' }] }], versions: versionsNow } })
    expect(kept.code).toBeUndefined()
    const after = (await gql(`query P($id: ID!) { product(id: $id) { versions { id } photos { assetId versionId } } }`, 'owner', { id: saved?.id })).data?.['product'] as { versions: { id: string }[]; photos: { assetId: string; versionId: string | null }[] }
    expect(after.versions).toHaveLength(1)
    expect(after.photos).toEqual([
      { assetId: a.asset?.id, versionId: null },
      { assetId: b.asset?.id, versionId: null },
    ])
  })

  it('lets several versions show one of the product’s photos, and refuses any other (#1460)', async () => {
    const [front, back, other] = [await upload('owner'), await upload('owner'), await upload('owner')]
    const foreign = await upload('bOwner')
    const options = [{ name: 'Colour', values: [{ name: 'Red' }, { name: 'Blue' }, { name: 'Green' }] }]
    const versions = (photo: (string | null | undefined)[]) => ['Red', 'Blue', 'Green'].map((c, i) => ({ choices: [c], prices: [price('100')], photoAssetId: photo[i] }))
    const both = [{ assetId: front.asset?.id }, { assetId: back.asset?.id }]
    const { saved } = await create('owner', { name: 'Shared photo', description: 'Soft.', options, versions: versions([front.asset?.id, front.asset?.id, null]), photos: both })
    const read = async (id: string | undefined) => (await gql('query P($id: ID!) { product(id: $id) { versions { photoAssetId } photos { assetId versionId } } }', 'owner', { id })).data?.['product'] as { versions: { photoAssetId: string | null }[]; photos: { assetId: string; versionId: string | null }[] }
    const shown = await read(saved?.id)
    expect(shown.versions.map((v) => v.photoAssetId)).toEqual([front.asset?.id, front.asset?.id, null])
    expect(shown.photos.map((p) => p.assetId)).toEqual([front.asset?.id, back.asset?.id])

    const copy = (await gql('mutation C($id: ID!) { duplicateProduct(id: $id) { id } }', 'owner', { id: saved?.id })).data?.['duplicateProduct'] as { id: string }
    expect((await read(copy.id)).versions.map((v) => v.photoAssetId)).toEqual([front.asset?.id, front.asset?.id, null])

    const input = (ids: (string | null | undefined)[], photos = both) => ({ name: 'Shared photo', description: 'Soft.', options, versions: versions(ids), photos })
    expect((await gql(save, 'owner', { id: saved?.id, revision: saved?.revision, input: input([other.asset?.id, null, null]) })).code).toBe('FILE_REFUSED')
    expect((await gql(save, 'owner', { id: saved?.id, revision: saved?.revision, input: input([foreign.asset?.id, null, null]) })).code).toBe('FILE_REFUSED')
    expect((await read(saved?.id)).versions.map((v) => v.photoAssetId)).toEqual([front.asset?.id, front.asset?.id, null])

    // Taking a photo out of Photos sends the versions that showed it back to the main photo.
    const dropped = await gql(save, 'owner', { id: saved?.id, revision: saved?.revision, input: input([undefined, undefined, undefined], [{ assetId: back.asset?.id }]) })
    expect(dropped.code).toBeUndefined()
    expect((await read(saved?.id)).versions.map((v) => v.photoAssetId)).toEqual([null, null, null])
  })

  it('lets a supplier pick one of its product’s photos for a version (#1460)', async () => {
    const mine = await upload('supplier')
    const { saved } = await create('supplier', { ...simple('Supplier shared photo'), photos: [{ assetId: mine.asset?.id }], versions: [{ choices: [], prices: [price('100')], photoAssetId: mine.asset?.id }] })
    expect(saved?.id).toBeDefined()
    const shown = (await gql('query P($id: ID!) { product(id: $id) { versions { photoAssetId } } }', 'supplier', { id: saved?.id })).data?.['product'] as { versions: { photoAssetId: string | null }[] }
    expect(shown.versions[0]?.photoAssetId).toBe(mine.asset?.id)
  })

  it('stores a description with only the formatting it allows, and an empty editor as no description (#1216)', async () => {
    const dirty = '<p onclick="steal()">Soft <b>cotton</b></p><script>alert(1)</script><ul><li><a href="javascript:alert(1)">Wash</a> cold</li></ul>'
    const { saved } = await create('owner', simple('Rich product', { description: dirty }))
    expect(await db.sql`select description from product where id = ${saved?.id ?? ''}`).toEqual([{ description: '<p>Soft <strong>cotton</strong></p><ul><li>Wash cold</li></ul>' }])
    const emptied = await create('owner', simple('Emptied editor', { description: '<p></p>' }))
    expect(await db.sql`select description from product where id = ${emptied.saved?.id ?? ''}`).toEqual([{ description: '' }])
    const nodes = (await gql('{ products(filter: "missing_info") { nodes { id } } }', 'owner')).data?.['products'] as { nodes: { id: string }[] }
    expect(nodes.nodes.some((n) => n.id === emptied.saved?.id)).toBe(true)
  })

  it('counts and lists a product with no photo or no description as missing info', async () => {
    const { saved } = await create('owner', simple('Bare product'))
    const nodes = (await gql('{ products(filter: "missing_info") { nodes { id } } }', 'owner')).data?.['products'] as { nodes: { id: string }[] }
    expect(nodes.nodes.some((n) => n.id === saved?.id)).toBe(true)
    expect(((await gql('{ productCounts { missingInfo } }', 'owner')).data?.['productCounts'] as { missingInfo: number }).missingInfo).toBeGreaterThan(0)
  })

  it('keeps a supplier to its own files, and gives it the merchant’s photo on its product', async () => {
    const merchantFile = await upload('owner')
    const supplierFile = await upload('supplier')
    const [row] = await db.sql<{ seller_id: string }[]>`select seller_id from asset where id = ${supplierFile.asset?.id ?? ''}`
    expect(row?.seller_id).toBe(t.sellerA1First)
    expect(await fetchAsset('owner', supplierFile.asset?.id ?? '')).toBe(200)
    expect((await create('supplier', simple('Stolen photo', { photos: [{ assetId: merchantFile.asset?.id }] }))).code).toBe('FILE_REFUSED')
    const theirs = await create('supplier', simple('Supplier product', { photos: [{ assetId: supplierFile.asset?.id }] }))
    // The merchant adds a photo of its own to the supplier's product: the supplier now reads that file.
    const added = await upload('owner')
    const input = simple('Supplier product', { photos: [{ assetId: supplierFile.asset?.id }, { assetId: added.asset?.id }] })
    expect((await gql(save, 'owner', { id: theirs.saved?.id, revision: 1, input })).data?.['saveProduct']).toMatchObject({ revision: 2 })
    expect(await fetchAsset('supplier', added.asset?.id ?? '')).toBe(200)
    // A file in use on the supplier's product stays theirs: the merchant can't move it to its own.
    expect((await create('owner', simple('Merchant reuse', { photos: [{ assetId: added.asset?.id }] }))).code).toBe('FILE_REFUSED')
    expect(await fetchAsset('otherSupplier', added.asset?.id ?? '')).toBe(404)
  })

  it('links a photo only to an image and a video only to a video', async () => {
    const image = await upload('owner')
    await videoSwitch(true)
    const film = await upload('owner', mp4Of(5))
    expect(film).toMatchObject({ status: 200, asset: { width: null } })
    expect((await create('owner', simple('Video as photo', { photos: [{ assetId: film.asset?.id }] }))).code).toBe('FILE_REFUSED')
    expect((await create('owner', simple('Photo as video', { video: { assetId: image.asset?.id } }))).code).toBe('FILE_REFUSED')
    expect((await create('owner', simple('Right kinds', { photos: [{ assetId: image.asset?.id }], video: { assetId: film.asset?.id } }))).code).toBeUndefined()
  })

  it('takes a video just under its cap', async () => {
    const big = new Uint8Array(29 * 1024 * 1024)
    big.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])
    const response = await handleAssets(new Request('https://store.example/api/assets', { method: 'POST', body: big, headers: { 'content-length': String(big.byteLength) } }), await contextFor('owner', t.storeA1), r2)
    expect(response.status).toBe(200)
  })

  // A product's one video (#1401): `?kind=product-video` takes an MP4 or WebM of at most 4 MB and 30 seconds, read from the file.
  const uploadProductVideo = async (body: Uint8Array<ArrayBuffer>, who: Who = 'owner') => {
    const response = await handleAssets(new Request('https://store.example/api/assets?kind=product-video', { method: 'POST', body, headers: { 'content-length': String(body.byteLength) } }), await contextFor(who, t.storeA1), r2)
    return { status: response.status, ...((await response.json()) as { ok: boolean; code?: string; asset?: { id: string; kind: string; mime: string; bytes: number } }) }
  }
  const assetCount = async () => (await db.sql<{ n: number }[]>`select count(*)::int as n from asset where store_id = ${t.storeA1}`)[0]?.n ?? 0

  const videoSwitch = (enabled: boolean) => db.sql`insert into store_feature (store_id, key, enabled, updated_at) values (${t.storeA1}, 'video', ${enabled}, ${now}) on conflict (store_id, key) do update set enabled = excluded.enabled`

  it('saves a product video of up to 30 seconds and 4 MB, an MP4 or a WebM, and links it as the product’s video', async () => {
    await videoSwitch(true)
    const mp4 = await uploadProductVideo(mp4Of(20, 3 * 1024 * 1024))
    expect(mp4).toMatchObject({ status: 200, ok: true, asset: { kind: 'video', mime: 'video/mp4', bytes: 3 * 1024 * 1024 } })
    const webm = await uploadProductVideo(webmOf(30))
    expect(webm).toMatchObject({ status: 200, asset: { kind: 'video', mime: 'video/webm' } })
    const { saved } = await create('owner', simple('With a film', { video: { assetId: mp4.asset?.id } }))
    const shown = (await gql(`query P($id: ID!) { product(id: $id) { video { url uploaded } } }`, 'owner', { id: saved?.id })).data?.['product'] as { video: { url: string; uploaded: boolean } }
    expect(shown.video).toEqual({ url: `/api/assets/${mp4.asset?.id}`, uploaded: true })
  })

  it('takes no product video upload while Settings › Catalogue has Video off or the plan lacks it', async () => {
    const before = await assetCount()
    await videoSwitch(false)
    expect(await uploadProductVideo(mp4Of(5))).toMatchObject({ status: 403, ok: false, code: 'FEATURE_UNAVAILABLE' })
    await videoSwitch(true)
    await db.sql`update plan_entitlement set enabled = false where key = 'product_video' and plan_id = (select plan_id from store where id = ${t.storeA1})`
    try {
      expect(await uploadProductVideo(mp4Of(5))).toMatchObject({ status: 403, code: 'PLAN_LIMIT' })
    } finally {
      await db.sql`update plan_entitlement set enabled = true where key = 'product_video' and plan_id = (select plan_id from store where id = ${t.storeA1})`
    }
    expect(await assetCount()).toBe(before)
  })

  it('refuses to link a library video over 4 MB or 30 seconds as a product video, but links a short one', async () => {
    await videoSwitch(true)
    const tooBig = await upload('owner', mp4Of(10, 10 * 1024 * 1024))
    const tooLong = await upload('owner', mp4Of(120))
    const fine = await upload('owner', mp4Of(10))
    expect((await create('owner', simple('Big film', { video: { assetId: tooBig.asset?.id } }))).code).toBe('VIDEO_LIMIT')
    expect((await create('owner', simple('Long film', { video: { assetId: tooLong.asset?.id } }))).code).toBe('VIDEO_LIMIT')
    expect((await create('owner', simple('Short film', { video: { assetId: fine.asset?.id } }))).code).toBeUndefined()
  })

  it('refuses to link a stored video while the Video switch is off, and never another store’s video', async () => {
    await videoSwitch(true)
    const mine = await upload('owner', mp4Of(10))
    const theirs = await upload('bOwner', mp4Of(10))
    expect((await create('owner', simple('Their film', { video: { assetId: theirs.asset?.id } }))).code).toBe('FILE_REFUSED')
    await videoSwitch(false)
    try {
      expect((await create('owner', simple('Switched off', { video: { assetId: mine.asset?.id } }))).code).toBe('FEATURE_UNAVAILABLE')
    } finally {
      await videoSwitch(true)
    }
  })

  it('takes a product video from a supplier only in its own scope, and from no one without catalogue write or on a read-only store', async () => {
    await videoSwitch(true)
    const before = await assetCount()
    const mine = await uploadProductVideo(mp4Of(5), 'supplier')
    expect(mine).toMatchObject({ status: 200, ok: true })
    expect((await db.sql<{ seller_id: string | null }[]>`select seller_id from asset where id = ${mine.asset?.id ?? ''}`)[0]?.seller_id).toBe(t.sellerA1First)
    expect(await fetchAsset('otherSupplier', mine.asset?.id ?? '')).toBe(404)
    await videoSwitch(false)
    expect(await uploadProductVideo(mp4Of(5), 'supplier')).toMatchObject({ status: 403, code: 'FEATURE_UNAVAILABLE' })
    await videoSwitch(true)
    const stored = await assetCount()
    expect(stored).toBe(before + 1)
    const [store] = await db.sql<{ status: string }[]>`select status from store where id = ${t.storeA1}`
    await db.sql`update store set status = 'past_due' where id = ${t.storeA1}`
    try {
      expect(await uploadProductVideo(mp4Of(5))).toMatchObject({ status: 403, code: 'READ_ONLY' })
      expect(await uploadProductVideo(mp4Of(5), 'supplier')).toMatchObject({ status: 403, code: 'READ_ONLY' })
    } finally {
      await db.sql`update store set status = ${store?.status ?? 'active'} where id = ${t.storeA1}`
    }
    expect(await uploadProductVideo(mp4Of(5), 'bOwner')).toMatchObject({ status: 403 })
    expect(await assetCount()).toBe(stored)
  })

  it('refuses a product video from a role without catalogue write', async () => {
    await videoSwitch(true)
    const before = await assetCount()
    expect(await uploadProductVideo(mp4Of(5), 'staff')).toMatchObject({ status: 403, ok: false, code: 'FORBIDDEN' })
    expect(await assetCount()).toBe(before)
  })

  it('refuses a product video longer than 30 seconds, bigger than 4 MB or with no readable length, and stores none of them', async () => {
    await videoSwitch(true)
    const before = await assetCount()
    expect(await uploadProductVideo(mp4Of(31))).toMatchObject({ status: 422, ok: false, code: 'TOO_LONG' })
    expect(await uploadProductVideo(webmOf(45))).toMatchObject({ status: 422, code: 'TOO_LONG' })
    expect(await uploadProductVideo(mp4Of(10, 4 * 1024 * 1024 + 1))).toMatchObject({ status: 413, code: 'TOO_LARGE' })
    expect(await uploadProductVideo(webmOf(10, 5 * 1024 * 1024))).toMatchObject({ status: 413, code: 'TOO_LARGE' })
    expect(await uploadProductVideo(mp4WithoutLength())).toMatchObject({ status: 415, code: 'UNSUPPORTED_TYPE' })
    expect(await uploadProductVideo(png)).toMatchObject({ status: 415, code: 'UNSUPPORTED_TYPE' })
    expect(await assetCount()).toBe(before)
  })

  it('leaves the library’s own videos and a download’s file at their wider limits', async () => {
    expect(await upload('owner', mp4Of(120, 10 * 1024 * 1024))).toMatchObject({ status: 200 })
    const download = new Uint8Array(29 * 1024 * 1024)
    download.set([0x25, 0x50, 0x44, 0x46, 0x2d])
    const response = await handleAssets(new Request('https://store.example/api/assets?kind=download', { method: 'POST', body: download, headers: { 'content-length': String(download.byteLength) } }), await contextFor('owner', t.storeA1), r2)
    expect(response.status).toBe(200)
  })

  it('refuses an upload while the store is read-only but still shows its files', async () => {
    const kept = await upload('owner')
    const [before] = await db.sql<{ status: string }[]>`select status from store where id = ${t.storeA1}`
    await db.sql`update store set status = 'past_due' where id = ${t.storeA1}`
    try {
      expect(await upload('owner')).toMatchObject({ status: 403, code: 'READ_ONLY' })
      expect(await fetchAsset('owner', kept.asset?.id ?? '')).toBe(200)
    } finally {
      await db.sql`update store set status = ${before?.status ?? 'active'} where id = ${t.storeA1}`
    }
  })

  it('stops a supplier reading its upload once the merchant’s own product takes it', async () => {
    const loose = await upload('supplier')
    expect(await fetchAsset('supplier', loose.asset?.id ?? '')).toBe(200)
    expect((await create('owner', simple('Merchant takes it', { photos: [{ assetId: loose.asset?.id }] }))).code).toBeUndefined()
    expect(await fetchAsset('supplier', loose.asset?.id ?? '')).toBe(404)
  })

  it('refuses another store’s file by id as if it weren’t there', async () => {
    const theirs = await upload('bOwner')
    expect((await create('owner', simple('Cross-store photo', { photos: [{ assetId: theirs.asset?.id }] }))).code).toBe('FILE_REFUSED')
  })
})

describe('another store', () => {
  it('sees, counts and changes nothing of this store’s catalogue', async () => {
    const { saved } = await create('owner', simple('Store A only'))
    expect(await detail('bOwner', saved?.id ?? '')).toBeNull()
    expect(await listed('bOwner')).toEqual([])
    expect((await gql('{ productCounts { all } }', 'bOwner')).data?.['productCounts']).toEqual({ all: 0 })
    expect((await gql(save, 'bOwner', { id: saved?.id, revision: 1, input: simple('Hijack') })).code).toBe('NOT_FOUND')
    expect((await gql(`mutation D($ids: [ID!]!) { deleteProducts(ids: $ids) }`, 'bOwner', { ids: [saved?.id] })).data?.['deleteProducts']).toBe(0)
    expect((await gql(`mutation U($ids: [ID!]!) { updateProducts(ids: $ids, patch: { visible: false }) }`, 'bOwner', { ids: [saved?.id] })).data?.['updateProducts']).toBe(0)
    expect((await gql('{ products { nodes { id } } }', 'bOwner', {}, t.storeA1)).code).toBe('FORBIDDEN')
  })
})

describe('approval of suppliers’ products (ACCESS §7.2, CATALOG L)', () => {
  const approval = (on: boolean) => gql('mutation S($on: Boolean!) { setApproval(on: $on) }', 'owner', { on })
  const state = async (id: string) => (await db.sql<{ approval_status: string | null; visibility: string; sent_back_reason: string | null }[]>`select approval_status, visibility, sent_back_reason from product where id = ${id}`)[0]
  const saveAs = async (who: Who, id: string, input: Record<string, unknown>) => {
    const revision = (await detail('owner', id))?.revision
    const result = await gql('mutation Save($id: ID, $revision: Int, $input: ProductInput!) { saveProduct(id: $id, revision: $revision, input: $input) { id revision approval reviewed } }', who, { id, revision, input })
    return { saved: result.data?.['saveProduct'] as { approval: string | null; reviewed: string[] } | undefined, code: result.code }
  }

  beforeAll(async () => {
    expect((await approval(true)).data?.['setApproval']).toBe(true)
  })
  afterAll(async () => {
    await approval(false)
  })

  it('is the Owner’s switch, and everyone in the store reads it', async () => {
    expect((await gql('mutation { setApproval(on: false) }', 'staff')).code).toBe('FORBIDDEN')
    expect((await gql('mutation { setApproval(on: false) }', 'supplier')).code).toBe('FORBIDDEN')
    expect((await gql('{ supplierApprovalRequired }', 'supplier')).data?.['supplierApprovalRequired']).toBe(true)
    expect((await gql('{ supplierApprovalRequired }', 'bOwner')).data?.['supplierApprovalRequired']).toBe(false)
    expect(await db.sql`select 1 from activity_log where action = 'catalogue.approval_changed' and store_id = ${t.storeA1} and reason = 'on'`).toHaveLength(1)
  })

  it('creates a supplier’s product hidden and waiting, and the merchant approves it into the shop', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id approval } }', 'supplier', { input: simple('Queued scarf') })
    const id = (made.data?.['saveProduct'] as { id: string; approval: string }).id
    expect((made.data?.['saveProduct'] as { approval: string }).approval).toBe('pending')
    expect(await state(id)).toEqual({ approval_status: 'pending', visibility: 'hidden', sent_back_reason: null })
    expect(((await gql('{ navBadges { products } }', 'owner')).data?.['navBadges'] as { products: number }).products).toBeGreaterThan(0)
    expect((await gql('{ navBadges { products } }', 'supplier')).data?.['navBadges']).toEqual({ products: 0 })
    // Only the Owner reviews; another store's Owner doesn't find it.
    expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'staff', { id })).code).toBe('FORBIDDEN')
    expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'supplier', { id })).code).toBe('FORBIDDEN')
    expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'bOwner', { id })).code).toBe('NOT_FOUND')
    expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id })).data?.['approveProduct']).toBe(true)
    expect(await state(id)).toEqual({ approval_status: 'approved', visibility: 'visible', sent_back_reason: null })
    expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id })).code).toBe('NOT_FOUND')
  })

  it('sends an approved product back to the queue only when its name, a price or its photos change', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Approved mug') })
    const id = (made.data?.['saveProduct'] as { id: string }).id
    await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id })
    const version = (await detail('owner', id))?.versions[0]?.id
    const kept = await saveAs('supplier', id, { ...simple('Approved mug', { description: 'Now with a handle' }), versions: [{ id: version, choices: [], prices: [price('129900')] }] })
    expect(kept.saved).toMatchObject({ approval: 'approved', reviewed: [] })
    expect(await state(id)).toMatchObject({ approval_status: 'approved', visibility: 'visible' })
    const repriced = await saveAs('supplier', id, { ...simple('Approved mug'), versions: [{ id: version, choices: [], prices: [price('99900')] }] })
    expect(repriced.saved).toMatchObject({ approval: 'pending', reviewed: ['price'] })
    expect(await state(id)).toMatchObject({ approval_status: 'pending', visibility: 'hidden' })
    // The merchant may edit it while it waits (L5), which doesn't decide it.
    expect((await saveAs('owner', id, { ...simple('Approved mug, large'), versions: [{ id: version, choices: [], prices: [price('99900')] }] })).saved).toMatchObject({ approval: 'pending' })
    expect(await db.sql`select reason from activity_log where action = 'product.sent_back_for_approval' and target_id = ${id}`).toEqual([{ reason: 'price' }])
  })

  it('sends back with a reason the supplier sees, and the supplier’s next save resubmits it', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Rough rug') })
    const id = (made.data?.['saveProduct'] as { id: string }).id
    expect((await gql('mutation B($id: ID!) { sendBackProduct(id: $id, reason: "  ") }', 'owner', { id })).code).toBe('REASON_REQUIRED')
    expect((await gql('mutation B($id: ID!) { sendBackProduct(id: $id, reason: "The photos are blurry") }', 'owner', { id })).data?.['sendBackProduct']).toBe(true)
    expect(await state(id)).toEqual({ approval_status: 'sent_back', visibility: 'hidden', sent_back_reason: 'The photos are blurry' })
    expect(((await gql('query P($id: ID!) { product(id: $id) { approval sentBackReason } }', 'supplier', { id })).data?.['product'])).toEqual({ approval: 'sent_back', sentBackReason: 'The photos are blurry' })
    const version = (await detail('owner', id))?.versions[0]?.id
    expect((await saveAs('supplier', id, { ...simple('Rough rug', { description: 'Sharper photos' }), versions: [{ id: version, choices: [], prices: [price('129900')] }] })).saved).toMatchObject({ approval: 'pending', reviewed: [] })
    expect(await state(id)).toEqual({ approval_status: 'pending', visibility: 'hidden', sent_back_reason: null })
  })

  it('never strands a sent-back product when approval is switched off: the supplier resubmits it and the merchant decides', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Stranded stool') })
    const id = (made.data?.['saveProduct'] as { id: string }).id
    await gql('mutation B($id: ID!) { sendBackProduct(id: $id, reason: "Needs a size") }', 'owner', { id })
    await approval(false)
    try {
      const version = (await detail('owner', id))?.versions[0]?.id
      expect((await saveAs('supplier', id, { ...simple('Stranded stool', { description: 'Now 45 cm' }), versions: [{ id: version, choices: [], prices: [price('129900')] }] })).saved).toMatchObject({ approval: 'pending' })
      expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id })).data?.['approveProduct']).toBe(true)
      expect(await state(id)).toMatchObject({ approval_status: 'approved', visibility: 'visible' })
    } finally {
      await approval(true)
    }
  })

  it('keeps another store’s Owner out of this store’s queue, its badge and its switch', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Private lamp') })
    const id = (made.data?.['saveProduct'] as { id: string }).id
    expect((await gql('mutation B($id: ID!) { sendBackProduct(id: $id, reason: "Not yours") }', 'bOwner', { id })).code).toBe('NOT_FOUND')
    expect(await state(id)).toMatchObject({ approval_status: 'pending', sent_back_reason: null })
    expect((await gql('{ navBadges { products } }', 'bOwner')).data?.['navBadges']).toEqual({ products: 0 })
    expect(((await gql('{ navBadges { products } }', 'owner')).data?.['navBadges'] as { products: number }).products).toBeGreaterThan(0)
    expect((await gql('mutation { setApproval(on: true) }', 'bOwner')).data?.['setApproval']).toBe(true)
    expect((await gql('mutation { setApproval(on: false) }', 'bOwner')).data?.['setApproval']).toBe(true)
    expect((await gql('{ supplierApprovalRequired }', 'supplier')).data?.['supplierApprovalRequired']).toBe(true)
  })

  it('leaves the queue as it is when switched off, so nothing unreviewed goes live by a switch', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Waiting vase') })
    const id = (made.data?.['saveProduct'] as { id: string }).id
    await approval(false)
    try {
      expect(await state(id)).toMatchObject({ approval_status: 'pending', visibility: 'hidden' })
      const live = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id approval } }', 'supplier', { input: simple('Live vase') })
      expect((live.data?.['saveProduct'] as { approval: string | null }).approval).toBeNull()
      expect(await state((live.data?.['saveProduct'] as { id: string }).id)).toMatchObject({ approval_status: null, visibility: 'visible' })
    } finally {
      await approval(true)
    }
  })

  it('puts only a supplier’s live product in the queue, never a deleted one or the merchant’s own', async () => {
    const { submitForApproval } = await import('#db/scoped/approval')
    const { withScope } = await import('#db/scoped/index')
    const merchant = { caller: { kind: 'person' as const, userId: people.owner, sessionId: 's' }, partnerId: t.partnerA, storeId: t.storeA1, sellerScope: { kind: 'all' as const }, subscription: 'active' as const }
    const gone = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Gone jar') })
    const goneId = (gone.data?.['saveProduct'] as { id: string }).id
    await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id: goneId })
    await gql('mutation D($ids: [ID!]!) { deleteProducts(ids: $ids) }', 'owner', { ids: [goneId] })
    const own = (await create('owner', simple('Own jar'))).saved?.id ?? ''
    expect(await withScope(db.sql, merchant, (tx) => submitForApproval(tx, t.storeA1, goneId, now))).toBe(false)
    expect(await withScope(db.sql, merchant, (tx) => submitForApproval(tx, t.storeA1, own, now))).toBe(false)
    expect(await db.sql`select approval_status from product where id in (${goneId}, ${own}) order by id = ${goneId} desc`).toEqual([{ approval_status: 'approved' }, { approval_status: null }])
  })

  it('is held in the database: a supplier can only send its own product to the queue, never approve it or show it', async () => {
    const made = await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'supplier', { input: simple('Guarded lamp') })
    const id = (made.data?.['saveProduct'] as { id: string }).id
    const as = { caller: { kind: 'person' as const, userId: people.supplier, sessionId: 's' }, partnerId: t.partnerA, storeId: t.storeA1, sellerScope: { kind: 'seller' as const, sellerId: t.sellerA1First }, subscription: 'active' as const }
    const { withScope } = await import('#db/scoped/index')
    await expect(withScope(db.sql, as, (tx) => tx`update product set approval_status = 'approved', visibility = 'visible' where id = ${id}`)).rejects.toThrow(/changes no visibility, approval or hide/)
    await expect(withScope(db.sql, as, (tx) => tx`insert into product (store_id, seller_id, name, slug, approval_status) values (${t.storeA1}, ${t.sellerA1First}, 'Sneaky', 'sneaky-x1', 'approved')`)).rejects.toThrow(/with no approval/)
    await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id })
    await approval(false)
    try {
      await expect(withScope(db.sql, as, (tx) => tx`update product set approval_status = 'pending', visibility = 'hidden' where id = ${id}`)).rejects.toThrow(/changes no visibility, approval or hide/)
    } finally {
      await approval(true)
    }
  })

  it('lets a Stock-only supplier propose a product, which waits for the merchant even with approval off, and change no product after', async () => {
    await db.sql`update seller set access_level = 'vendor-stock' where id = ${t.sellerA1Second}`
    await approval(false)
    try {
      expect((await gql('mutation Save($input: ProductInput!) { saveProduct(input: $input) { id } }', 'otherSupplier', { input: simple('Not allowed') })).code).toBe('FORBIDDEN')
      expect(await upload('otherSupplier')).toMatchObject({ ok: true })
      const proposed = await gql('mutation P($input: ProductInput!) { proposeProduct(input: $input) { id approval } }', 'otherSupplier', { input: simple('Proposed basket') })
      const id = (proposed.data?.['proposeProduct'] as { id: string; approval: string }).id
      expect((proposed.data?.['proposeProduct'] as { approval: string }).approval).toBe('pending')
      expect(await state(id)).toEqual({ approval_status: 'pending', visibility: 'hidden', sent_back_reason: null })
      expect(await db.sql`select 1 from activity_log where action = 'product.proposed' and target_id = ${id}`).toHaveLength(1)
      // Only that tier proposes; the merchant and a catalogue supplier create as they always do.
      expect((await gql('mutation P($input: ProductInput!) { proposeProduct(input: $input) { id } }', 'supplier', { input: simple('Not a proposal') })).code).toBe('FORBIDDEN')
      expect((await gql('mutation P($input: ProductInput!) { proposeProduct(input: $input) { id } }', 'owner', { input: simple('Not a proposal') })).code).toBe('FORBIDDEN')
      expect((await gql('mutation A($id: ID!) { approveProduct(id: $id) }', 'owner', { id })).data?.['approveProduct']).toBe(true)
      expect(await state(id)).toMatchObject({ approval_status: 'approved', visibility: 'visible' })
      const version = (await detail('owner', id))?.versions[0]?.id
      expect((await saveAs('otherSupplier', id, { ...simple('Proposed basket, renamed'), versions: [{ id: version, choices: [], prices: [price('129900')] }] })).code).toBe('FORBIDDEN')
      const as = { caller: { kind: 'person' as const, userId: people.otherSupplier, sessionId: 's' }, partnerId: t.partnerA, storeId: t.storeA1, sellerScope: { kind: 'seller' as const, sellerId: t.sellerA1Second }, subscription: 'active' as const }
      const { withScope } = await import('#db/scoped/index')
      await expect(withScope(db.sql, as, (tx) => tx`update product set name = 'Sneaky rename' where id = ${id}`)).rejects.toThrow(/proposes products and changes none/)
    } finally {
      await approval(true)
      await db.sql`update seller set access_level = 'vendor-catalogue' where id = ${t.sellerA1Second}`
    }
  })
})
