import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { withSystemScope } from '#db/scoped/index'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// #2002: a new main language swaps the catalogue's texts with the old one (CATALOG N14); web addresses stay.

let db: TestDatabase
let t: Tenants
const now = new Date('2026-12-14T09:00:00Z')
type Who = 'owner' | 'manager' | 'staff' | 'bOwner'
const people: Record<Who, string> = { owner: '', manager: '', staff: '', bOwner: '' }
const cookies: Record<Who, string> = { owner: '', manager: '', staff: '', bOwner: '' }
const languages = ['en-IN', 'hi-IN', 'en-US']

const user = async (partnerId: string, email: string, name: string) =>
  (await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${partnerId}, ${email}, ${name}, 'active') returning id`)[0]?.id ?? ''

const subscribe = async (storeId: string, partnerId: string) => {
  const [plan] = await db.sql<{ id: string }[]>`insert into plan (partner_id, name, status) values (${partnerId}, ${`Plan ${storeId.slice(0, 6)}`}, 'live') returning id`
  for (const [key, amount] of Object.entries({ products: 50, languages: 3, currencies: 2 })) {
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) values (${plan?.id ?? ''}, ${partnerId}, 1, ${key}, ${amount})`
  }
  await db.sql`update store set plan_id = ${plan?.id ?? ''}, pricing_currency = 'INR' where id = ${storeId}`
  await db.sql`delete from store_subscription where store_id = ${storeId}`
  await db.sql`insert into store_subscription (store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end)
    values (${storeId}, ${partnerId}, ${plan?.id ?? ''}, 1, 'active', 'month', 'INR', 0, ${now}, ${new Date(now.getTime() + 30 * 86_400_000)})`
}

const gql = async (source: string, who: Who, variables: Record<string, unknown> = {}) => {
  const partnerId = who === 'bOwner' ? t.partnerB : t.partnerA
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const headers: Record<string, string> = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: who === 'bOwner' ? t.storeB1 : t.storeA1 }
  const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), partnerId, now, activityLog, facts)
  const contextValue: StoreContext = { standing, partnerId, sql: db.sql, activity: activityLog, facts, now: () => now }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue, variableValues: variables })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}

const makeMain = (who: Who, main: string) => gql('mutation L($l: [String!]!, $m: String!) { saveLanguages(languages: $l, main: $m) }', who, { l: languages, m: main })

type Row = { entity: string; field: string; main: string; text: string | null; status: string }
const rowsIn = async (productId: string, language: string) =>
  (await gql('query T($id: ID!, $l: String!) { productTranslation(productId: $id, language: $l) { entity field main text status } }', 'owner', { id: productId, l: language })).data?.['productTranslation'] as Row[]
const shown = (rows: Row[]) => rows.filter((r) => r.field !== 'slug').map((r) => [r.entity, r.field, r.main, r.text, r.status])

const create = async (who: Who, name: string) =>
  ((await gql('mutation S($input: ProductInput!) { saveProduct(input: $input) { id } }', who, {
    input: {
      name,
      description: 'Soft linen.',
      options: [{ name: 'Colour', values: [{ name: 'Red' }, { name: 'Blue' }] }],
      versions: [
        { choices: ['Red'], name: 'Red kurta', prices: [{ currency: 'INR', amount: '129900' }] },
        { choices: ['Blue'], prices: [{ currency: 'INR', amount: '129900' }] },
      ],
    },
  })).data?.['saveProduct'] as { id: string }).id

const translate = (who: Who, productId: string, language: string, input: Record<string, unknown>) =>
  gql('mutation T($id: ID!, $l: String!, $input: ProductTranslationInput!) { saveProductTranslation(productId: $id, language: $l, input: $input) { entity } }', who, { id: productId, l: language, input })

const translateEntity = (entity: string, id: string, language: string, input: Record<string, unknown>) =>
  gql('mutation C($e: String!, $id: ID!, $l: String!, $input: TranslationTextInput!) { saveCatalogueTranslation(entity: $e, id: $id, language: $l, input: $input) { field } }', 'owner', { e: entity, id, l: language, input })

const slugs = async (storeId: string) => db.sql<{ slug: string }[]>`select slug from product where store_id = ${storeId} order by id`

let kurta = ''
let tee = ''
let bKurta = ''
let collection = ''
let filter = ''
let choice = ''
let shirt = ''
let cap = ''
let long = ''
const tooLong = 'क'.repeat(70)

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await subscribe(t.storeA1, t.partnerA)
  await subscribe(t.storeB1, t.partnerB)
  people.owner = await user(t.partnerA, 'owner@a.example', 'Olivia')
  people.manager = await user(t.partnerA, 'manager@a.example', 'Mo')
  people.staff = await user(t.partnerA, 'staff@a.example', 'Sam')
  people.bOwner = await user(t.partnerB, 'owner@b.example', 'Bea')
  await db.sql`insert into membership (user_id, store_id, role_key, status) values
    (${people.owner}, ${t.storeA1}, 'owner', 'active'), (${people.manager}, ${t.storeA1}, 'manager', 'active'),
    (${people.staff}, ${t.storeA1}, 'staff', 'active'), (${people.bOwner}, ${t.storeB1}, 'owner', 'active')`
  for (const who of Object.keys(cookies) as Who[]) {
    cookies[who] = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: people[who], partnerId: who === 'bOwner' ? t.partnerB : t.partnerA }, now))
  }
  for (const who of ['owner', 'bOwner'] as const) expect((await makeMain(who, 'en-IN')).code).toBeUndefined()

  kurta = await create('owner', 'Linen kurta')
  tee = await create('owner', 'Plain tee')
  bKurta = await create('bOwner', 'Linen kurta')
  const version = (await rowsIn(kurta, 'hi-IN')).find((r) => r.entity === 'version')
  const versionId = (await db.sql<{ id: string }[]>`select id from product_version where product_id = ${kurta} and name = ${version?.main ?? ''}`)[0]?.id
  const hindi = { name: 'लिनन कुर्ता', description: 'मुलायम लिनन', versions: [{ id: versionId, name: 'लाल कुर्ता' }], names: [{ kind: 'option_name', source: 'Colour', text: 'रंग' }, { kind: 'choice_name', source: 'Red', text: 'लाल' }] }
  expect((await translate('owner', kurta, 'hi-IN', hindi)).code).toBeUndefined()
  expect((await translate('owner', kurta, 'en-US', { name: 'Linen kurta (US)', names: [{ kind: 'choice_name', source: 'Red', text: 'Crimson' }] })).code).toBeUndefined()
  expect((await translate('bOwner', bKurta, 'hi-IN', { name: 'लिनन कुर्ता' })).code).toBeUndefined()

  // Colour and Shade both translate to रंग: on one product they would share a name.
  shirt = ((await gql('mutation S($input: ProductInput!) { saveProduct(input: $input) { id } }', 'owner', {
    input: { name: 'Shirt', options: [{ name: 'Colour', values: [{ name: 'Red' }] }, { name: 'Shade', values: [{ name: 'Dark' }] }], versions: [{ choices: ['Red', 'Dark'], prices: [{ currency: 'INR', amount: '99900' }] }] },
  })).data?.['saveProduct'] as { id: string }).id
  expect((await translate('owner', shirt, 'hi-IN', { names: [{ kind: 'option_name', source: 'Shade', text: 'रंग' }] })).code).toBeUndefined()
  // A third language's translation already out of date before the swap.
  cap = await create('owner', 'Wool cap')
  expect((await translate('owner', cap, 'en-US', { name: 'Wool cap (US)' })).code).toBeUndefined()
  expect((await translate('owner', cap, 'hi-IN', { name: 'ऊनी टोपी' })).code).toBeUndefined()
  await db.sql`update product set name = 'Wool beanie' where id = ${cap}`

  collection = (await db.sql<{ id: string }[]>`insert into collection (store_id, name, slug, description, kind) values (${t.storeA1}, 'Summer', 'summer', 'Light things', 'manual') returning id`)[0]?.id ?? ''
  filter = (await db.sql<{ id: string }[]>`insert into filter (store_id, name, position) values (${t.storeA1}, 'Fabric', 0) returning id`)[0]?.id ?? ''
  choice = (await db.sql<{ id: string }[]>`insert into filter_value (filter_id, store_id, name, position) values (${filter}, ${t.storeA1}, 'Linen', 0) returning id`)[0]?.id ?? ''
  expect((await translateEntity('collection', collection, 'hi-IN', { name: 'गर्मी', description: 'हल्की चीज़ें' })).code).toBeUndefined()
  expect((await translateEntity('filter', filter, 'hi-IN', { name: 'कपड़ा' })).code).toBeUndefined()
  expect((await translateEntity('filter_value', choice, 'hi-IN', { name: 'लिनन' })).code).toBeUndefined()
  long = (await db.sql<{ id: string }[]>`insert into filter (store_id, name, position) values (${t.storeA1}, 'Size', 1) returning id`)[0]?.id ?? ''
  expect((await translateEntity('filter', long, 'hi-IN', { name: tooLong })).code).toBeUndefined()
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('changing the main language', () => {
  it('refuses a Manager and Staff, and changes nothing', async () => {
    for (const who of ['manager', 'staff'] as const) expect((await makeMain(who, 'hi-IN')).code).toBe('FORBIDDEN')
    expect((await db.sql`select main_language from store where id = ${t.storeA1}`)[0]?.['main_language']).toBe('en-IN')
    expect((await db.sql`select name from product where id = ${kurta}`)[0]?.['name']).toBe('Linen kurta')
  })

  it('swaps every text with the new main language, keeps untranslated ones, and every web address', async () => {
    const before = await slugs(t.storeA1)
    const revision = (await db.sql<{ revision: number }[]>`select revision from product where id = ${kurta}`)[0]?.revision ?? 0
    const logged = () => db.sql`select 1 from activity_log where action = 'store.main_language_changed' and store_id = ${t.storeA1}`
    const loggedBefore = (await logged()).length
    const recomputes = () => db.sql`select 1 from outbox where kind = 'collections.recompute' and store_id = ${t.storeA1}`
    const recomputesBefore = (await recomputes()).length
    expect((await makeMain('owner', 'hi-IN')).code).toBeUndefined()

    expect(shown(await rowsIn(kurta, 'en-IN'))).toEqual([
      ['product', 'name', 'लिनन कुर्ता', 'Linen kurta', 'translated'],
      ['product', 'description', '<p>मुलायम लिनन</p>', '<p>Soft linen.</p>', 'translated'],
      ['version', 'name', 'लाल कुर्ता', 'Red kurta', 'translated'],
      ['option_name', 'name', 'रंग', 'Colour', 'translated'],
      ['choice_name', 'name', 'लाल', 'Red', 'translated'],
      ['choice_name', 'name', 'Blue', 'Blue', 'translated'],
    ])
    expect(shown(await rowsIn(tee, 'en-IN')).slice(0, 1)).toEqual([['product', 'name', 'Plain tee', 'Plain tee', 'translated']])
    // A third language's translations, made from the old main text, stay current and follow the shared names' new keys.
    expect(shown(await rowsIn(kurta, 'en-US')).filter((r) => r[3] !== null)).toEqual([
      ['product', 'name', 'लिनन कुर्ता', 'Linen kurta (US)', 'translated'],
      ['choice_name', 'name', 'लाल', 'Crimson', 'translated'],
    ])
    expect(await slugs(t.storeA1)).toEqual(before)
    expect((await db.sql<{ revision: number }[]>`select revision from product where id = ${kurta}`)[0]?.revision).toBe(revision + 1)
    expect(await db.sql`select 1 from translation where store_id = ${t.storeA1} and language = 'hi-IN' and field <> 'slug' and entity_id <> ${long}`).toHaveLength(0)
    expect(await db.sql`select name, description from collection where id = ${collection}`).toEqual([{ name: 'गर्मी', description: 'हल्की चीज़ें' }])
    expect(await db.sql`select name from filter where id = ${filter} union all select name from filter_value where id = ${choice}`).toEqual([{ name: 'कपड़ा' }, { name: 'लिनन' }])
    expect(await logged()).toHaveLength(loggedBefore + 1)
    expect(await recomputes()).toHaveLength(recomputesBefore + 1)
  })

  it('keeps a translation too long for the main field as it was, unswapped and not lost', async () => {
    expect(await db.sql`select name from filter where id = ${long}`).toEqual([{ name: 'Size' }])
    expect(await db.sql`select language, text from translation where entity = 'filter' and entity_id = ${long} order by language`).toEqual([
      { language: 'en-IN', text: 'Size' },
      { language: 'hi-IN', text: tooLong },
    ])
  })

  it('keeps both names when two options of one product would end up with the same name', async () => {
    expect(await db.sql`select name from product_option where product_id = ${shirt} order by position`).toEqual([{ name: 'Colour' }, { name: 'Shade' }])
    expect(await db.sql`select name from product_option where product_id = ${kurta}`).toEqual([{ name: 'रंग' }])
  })

  it('leaves a third language’s out-of-date translation marked changed', async () => {
    expect(shown(await rowsIn(cap, 'en-US'))[0]).toEqual(['product', 'name', 'ऊनी टोपी', 'Wool cap (US)', 'changed'])
  })

  it('changes nothing when saved again with the same main language', async () => {
    const texts = () => db.sql`select entity, entity_id, field, language, text, source_hash from translation where store_id = ${t.storeA1} order by 1, 2, 3, 4`
    const kept = await texts()
    expect((await makeMain('owner', 'hi-IN')).code).toBeUndefined()
    expect(await texts()).toEqual(kept)
    expect((await db.sql`select name from product where id = ${kurta}`)[0]?.['name']).toBe('लिनन कुर्ता')
  })

  it('swaps back to the old texts when the old main language is made main again', async () => {
    expect((await makeMain('owner', 'en-IN')).code).toBeUndefined()
    expect(await db.sql`select name from product where id in (${kurta}, ${tee}) order by name`).toEqual([{ name: 'Linen kurta' }, { name: 'Plain tee' }])
    expect(shown(await rowsIn(kurta, 'hi-IN')).slice(0, 2)).toEqual([
      ['product', 'name', 'Linen kurta', 'लिनन कुर्ता', 'translated'],
      ['product', 'description', '<p>Soft linen.</p>', '<p>मुलायम लिनन</p>', 'translated'],
    ])
  })

  it('leaves another store’s texts alone', async () => {
    expect((await db.sql`select name from product where id = ${bKurta}`)[0]?.['name']).toBe('Linen kurta')
    expect(await db.sql`select text from translation where store_id = ${t.storeB1} and language = 'hi-IN' and field = 'name' and entity = 'product'`).toEqual([{ text: 'लिनन कुर्ता' }])
  })
})
