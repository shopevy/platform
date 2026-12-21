import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import { resolveShopper, shopCurrencyHeader, shopLanguageHeader } from '#auth/shopCaller'
import { withSystemScope } from '#db/scoped/index'
import { loadCartOffers, priceCartOffers } from '#engine/modules/promotions/cart'
import { activityLog } from '#saas/activity/index'
import { keepWithinPlan } from '#saas/storeBilling/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'
import { seedStoreWorld, type StoreWorld } from './support/storeWorld'

// Card #1842: a smaller plan pauses the live offers, currencies and languages over its limits, never deletes them, the
// Owner chooses what stays, and an upgrade brings them back (SAAS §6.2, OFFERS-DESIGN U3).

let db: TestDatabase
let t: Tenants
let w: StoreWorld
const now = new Date('2026-12-07T09:00:00Z')
const later = new Date('2026-12-20T00:00:00Z')
const plans = { full: '', basic: '' }
const offers = { diwali: '', winter: '', flash: '', newYear: '', ended: '', off: '', b1: '' }
let shopKey = ''

const entitle = async (planId: string, partnerId: string, values: Record<string, number | boolean>) => {
  for (const [key, value] of Object.entries(values)) {
    await db.sql`delete from plan_entitlement where plan_id = ${planId} and key = ${key}`
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, enabled, amount)
      values (${planId}, ${partnerId}, 1, ${key}, ${typeof value === 'boolean' ? value : null}, ${typeof value === 'number' ? value : null})`
  }
}
const one = async (rows: Promise<{ id: string }[]>) => (await rows)[0]?.id ?? ''

/** An offer as the editor saves it: 10% off the order, on, with these dates and maybe a code. */
const offer = async (storeId: string, name: string, o: { startsAt?: Date; endsAt?: Date; code?: string; enabled?: boolean; reminder?: boolean } = {}) => {
  const id = await one(db.sql`
    insert into promotion (store_id, name, trigger, enabled, starts_at, ends_at, combines_with, cart_reminder)
    values (${storeId}, ${name}, ${o.code ? 'code' : 'automatic'}, ${o.enabled ?? true}, ${o.startsAt ?? null}, ${o.endsAt ?? null}, ${db.sql.json({ product: true, order: true, shipping: true })}, ${o.reminder ?? false})
    returning id`)
  await db.sql`insert into promotion_action (promotion_id, store_id, operation, args, position) values (${id}, ${storeId}, 'order_percentage_discount', ${db.sql.json({ percent: 10 })}, 0)`
  if (o.code) await db.sql`insert into promotion_code (promotion_id, store_id, code, single_use) values (${id}, ${storeId}, ${o.code}, false)`
  return id
}

/** The plan the store is on takes effect, as billing applies it, then the keep step runs. */
const onPlan = async (storeId: string, planId: string) => {
  await db.sql`update store set plan_id = ${planId} where id = ${storeId}`
  await db.sql`update store_subscription set plan_id = ${planId}, plan_version = 1, next_plan_id = null, next_plan_version = null, change_at = null where store_id = ${storeId}`
  await withSystemScope(db.sql, (tx) => keepWithinPlan(tx, activityLog, storeId, now))
}
const schedule = async (storeId: string, planId: string) => {
  await db.sql`update store_subscription set next_plan_id = ${planId}, next_plan_version = 1, change_at = ${later} where store_id = ${storeId}`
}
const pausedOffers = async (storeId: string) => (await db.sql<{ id: string }[]>`select id from promotion where store_id = ${storeId} and paused_by = 'plan'`).map((r) => r.id).sort()
const pausedCodes = async (table: 'store_currency' | 'store_language', storeId: string) =>
  (await db.sql<{ code: string }[]>`select ${db.sql(table === 'store_currency' ? 'currency' : 'language')}::text as code from ${db.sql(table)} where store_id = ${storeId} and paused_by = 'plan'`).map((r) => r.code).sort()
const logged = (storeId: string, action: string) =>
  db.sql<{ actor_kind: string; actor_label: string; reason: string; target_label: string }[]>`select actor_kind, actor_label, reason, target_label from activity_log where store_id = ${storeId} and action = ${action}`

const AREA = 'limit total paused kept always next people { id name always paused kept }'
const KEEP = `plan { name } from offers { ${AREA} } currencies { ${AREA} } languages { ${AREA} }`
type Area = { limit: number; total: number; paused: number; kept: string[]; always: string[]; next: number | null; people: { id: string; name: string; always: boolean; paused: boolean; kept: boolean }[] } | null
type Keep = { plan: { name: string }; from: string | null; offers: Area; currencies: Area; languages: Area }
const keptIn = (area: Area) => (area?.people ?? []).filter((p) => p.kept).map((p) => p.id).sort()
const keepIn = (who: Parameters<StoreWorld['gql']>[0], mutation: 'keepOffers' | 'keepCurrencies' | 'keepLanguages', ids: string[]) =>
  w.gql(who, `mutation K($ids: [ID!]!) { ${mutation}(ids: $ids) { ${KEEP} } }`, { ids })

const shop = async (source: string, headers: Record<string, string> = {}) => {
  const found = await resolveShopper(db.sql, new Request('https://api.example/shop-api', { headers: { 'x-shop-key': shopKey, ...headers } }), 'api.example')
  if (found.kind !== 'found') throw new Error('no store')
  const contextValue: ShopContext = { sql: db.sql, shopper: found.shopper, origin: 'https://api.example', activity: activityLog, facts: { requestId: 'r', ip: null, userAgent: null }, allowNewCart: async () => true, now: () => now }
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue })
  return { shopper: found.shopper, data: result.data as Record<string, unknown> | null | undefined }
}
/** What a cart of one ₹1,000 line is given, with these codes, as checkout prices it. */
const priced = async (codes: string[]) => {
  const input = { storeId: t.storeA1, cartId: null, currency: 'INR', codes, customerId: null, country: 'IN', marketCountries: [], shipping: null, now }
  const facts = await loadCartOffers(db.sql, input, Promise.resolve([]))
  const line = { key: 'l1', versionId: crypto.randomUUID(), productId: crypto.randomUUID(), quantity: 1, amount: 100000n, extras: 0n, giftCard: false, onSale: false }
  const result = priceCartOffers(facts, { ...input, lines: [line], language: 'en-IN' })
  return { offers: result.discounts.map((d) => d.offerId).sort(), codes: result.codes }
}

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  w = await seedStoreWorld(db.sql, t, { now: () => now, secrets: null, lookup: null })
  await db.sql`update partner set state = 'live' where id in (${t.partnerA}, ${t.partnerB})`
  const [a1] = await db.sql<{ plan_id: string }[]>`select plan_id from store where id = ${t.storeA1}`
  plans.full = a1?.plan_id ?? ''
  plans.basic = await one(db.sql`insert into plan (partner_id, name, status) values (${t.partnerA}, 'Basic', 'live') returning id`)
  const selling = { offers: true, products: 100 }
  await entitle(plans.full, t.partnerA, { ...selling, live_offers: 10, currencies: 10, languages: 10 })
  await entitle(plans.basic, t.partnerA, { ...selling, live_offers: 2, currencies: 2, languages: 2 })
  shopKey = (await db.sql<{ k: string }[]>`select public_store_key as k from storefront where store_id = ${t.storeA1}`)[0]?.k ?? ''

  // A1's live offers, earliest started first: Diwali, the WINTER10 code, Flash (started now), New Year (scheduled). An
  // ended one, one the merchant switched off and a cart reminder's are not live, so none is ranked.
  offers.diwali = await offer(t.storeA1, 'Diwali', { startsAt: new Date('2026-11-01T00:00:00Z') })
  offers.winter = await offer(t.storeA1, 'Winter', { startsAt: new Date('2026-11-15T00:00:00Z'), code: 'WINTER10' })
  offers.flash = await offer(t.storeA1, 'Flash', { startsAt: new Date('2026-12-01T00:00:00Z') })
  offers.newYear = await offer(t.storeA1, 'New Year', { startsAt: new Date('2027-01-01T00:00:00Z') })
  offers.ended = await offer(t.storeA1, 'Old', { startsAt: new Date('2026-01-01T00:00:00Z'), endsAt: new Date('2026-02-01T00:00:00Z') })
  offers.off = await offer(t.storeA1, 'Switched off', { enabled: false })
  await offer(t.storeA1, 'Reminder', { reminder: true, code: 'REMIND1' })
  offers.b1 = await offer(t.storeB1, 'B1 sale')

  // A1 prices in INR and sells USD, EUR and GBP; its main language is en-IN, with hi-IN, ta-IN and fr-FR. Orders were
  // placed in EUR twice and GBP once, in ta-IN twice.
  await db.sql`delete from store_language where store_id = ${t.storeA1}`
  await db.sql`update store set main_language = 'en-IN' where id = ${t.storeA1}`
  for (const [position, language] of ['en-IN', 'hi-IN', 'ta-IN', 'fr-FR'].entries()) {
    await db.sql`insert into store_language (store_id, language, status, position) values (${t.storeA1}, ${language}, 'active', ${position}) on conflict (store_id, language) do update set status = 'active', position = excluded.position`
  }
  for (const [position, currency] of ['USD', 'EUR', 'GBP'].entries()) {
    await db.sql`insert into store_currency (store_id, currency, mode, status, position) values (${t.storeA1}, ${currency}, 'convert', 'active', ${position})`
  }
  for (const [currency, language] of [['EUR', 'ta-IN'], ['EUR', 'ta-IN'], ['GBP', null]] as const) {
    await db.sql`insert into "order" (store_id, state, number, currency, language, payment_method, payment_state, fulfilment_state, total_amount, placed_at, shipping_address)
      values (${t.storeA1}, 'placed', ${crypto.randomUUID()}, ${currency}, ${language}, 'cod', 'pending', 'fulfilled', 10000, now(), '{"city":"Jaipur"}')`
  }
  // B1, another partner's store, sells USD too: A1's keep step never touches it.
  await db.sql`insert into store_currency (store_id, currency, mode, status, position) values (${t.storeB1}, 'USD', 'convert', 'active', 0)`
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('choose what stays before a smaller plan (SAAS §6.2, #1842)', () => {
  it('lists each area over the limit, ticked by the default: earliest started, the main one, then most used in orders', async () => {
    await schedule(t.storeA1, plans.basic)
    const keep = (await w.gql('owner', `{ planKeep { ${KEEP} } }`)).data?.['planKeep'] as Keep
    expect(keep).toMatchObject({ plan: { name: 'Basic' }, from: later.toISOString(), offers: { limit: 2, total: 4, paused: 2 }, currencies: { limit: 2, total: 4, paused: 2 }, languages: { limit: 2, total: 4, paused: 2 } })
    expect(keptIn(keep.offers)).toEqual([offers.diwali, offers.winter].sort())
    expect(keep.offers?.people.map((p) => p.id)).not.toContain(offers.ended)
    expect(keep.offers?.people.map((p) => p.id)).not.toContain(offers.off)
    expect(keep.currencies).toMatchObject({ always: ['INR'] })
    expect(keptIn(keep.currencies)).toEqual(['EUR', 'INR'])
    expect(keep.languages).toMatchObject({ always: ['en-IN'] })
    expect(keptIn(keep.languages)).toEqual(['en-IN', 'ta-IN'])
    expect(await pausedOffers(t.storeA1)).toEqual([])
  })

  it('takes the Owner’s picks within the limit, only the store’s own, and only from the Owner', async () => {
    expect((await keepIn('owner', 'keepOffers', [offers.diwali, offers.winter, offers.flash])).code).toBe('TOO_MANY')
    expect((await keepIn('owner', 'keepOffers', [offers.ended])).code).toBe('NOT_FOUND')
    expect((await keepIn('owner', 'keepOffers', [offers.b1])).code).toBe('NOT_FOUND')
    expect((await keepIn('owner', 'keepOffers', ['not-an-id'])).code).toBe('INVALID_INPUT')
    // The main currency always stays and takes a place, so two more is one too many.
    expect((await keepIn('owner', 'keepCurrencies', ['USD', 'GBP'])).code).toBe('TOO_MANY')
    expect((await keepIn('owner', 'keepCurrencies', ['JPY'])).code).toBe('NOT_FOUND')
    expect((await keepIn('owner', 'keepLanguages', ['de-DE'])).code).toBe('NOT_FOUND')
    for (const who of ['manager', 'staff', 'supplier'] as const) expect((await keepIn(who, 'keepOffers', [offers.flash])).code).toBe('FORBIDDEN')

    expect(keptIn(((await keepIn('owner', 'keepOffers', [offers.newYear])).data?.['keepOffers'] as Keep).offers)).toEqual([offers.diwali, offers.newYear].sort())
    expect(keptIn(((await keepIn('owner', 'keepCurrencies', ['INR', 'GBP'])).data?.['keepCurrencies'] as Keep).currencies)).toEqual(['GBP', 'INR'])
    expect(keptIn(((await keepIn('owner', 'keepLanguages', ['fr-FR'])).data?.['keepLanguages'] as Keep).languages)).toEqual(['en-IN', 'fr-FR'])
    // Picked for the plan to come: nothing pauses yet.
    expect(await pausedOffers(t.storeA1)).toEqual([])
    expect(await pausedCodes('store_currency', t.storeA1)).toEqual([])
    for (const action of ['billing.offers_kept', 'billing.currencies_kept', 'billing.languages_kept']) expect((await logged(t.storeA1, action)).length).toBe(1)
  })
})

describe('when the smaller plan takes effect', () => {
  beforeAll(async () => {
    await onPlan(t.storeA1, plans.basic)
  })

  it('pauses the unticked, deletes nothing, keeps the main ones, and forgets the picks', async () => {
    expect(await pausedOffers(t.storeA1)).toEqual([offers.winter, offers.flash].sort())
    expect(await pausedCodes('store_currency', t.storeA1)).toEqual(['EUR', 'USD'])
    expect(await pausedCodes('store_language', t.storeA1)).toEqual(['hi-IN', 'ta-IN'])
    expect(await db.sql`select 1 from promotion where store_id = ${t.storeA1} and (deleted_at is not null or not enabled) and id <> ${offers.off}`).toHaveLength(0)
    expect(await db.sql`select 1 from store_currency where store_id = ${t.storeA1} and status <> 'active'`).toHaveLength(0)
    expect(await db.sql`select 1 from store_language where store_id = ${t.storeA1} and status <> 'active'`).toHaveLength(0)
    expect(await db.sql`select 1 from store_subscription where store_id = ${t.storeA1} and (keep_offers is not null or keep_currencies is not null or keep_languages is not null)`).toHaveLength(0)
    for (const action of ['offer.plan_paused', 'currency.plan_paused', 'language.plan_paused']) {
      const entries = await logged(t.storeA1, action)
      expect(entries).toHaveLength(2)
      expect(new Set(entries.map((e) => `${e.actor_kind}:${e.actor_label}:${e.reason}`))).toEqual(new Set(['job:Billing:Basic']))
    }
    expect((await logged(t.storeA1, 'currency.plan_paused')).map((e) => e.target_label).sort()).toEqual(['EUR', 'USD'])
    expect(await pausedCodes('store_currency', t.storeB1)).toEqual([])
  })

  it('never applies a paused offer at checkout, and answers its code NOT_ELIGIBLE', async () => {
    const cart = await priced(['WINTER10'])
    expect(cart.offers).toEqual([offers.diwali])
    expect(cart.codes).toEqual([{ code: 'WINTER10', state: 'NOT_ELIGIBLE' }])
  })

  it('offers shoppers only the kept currencies and languages, and a paused one falls back to the main one', async () => {
    const asked = (currency: string, language: string) => ({ [shopCurrencyHeader]: currency, [shopLanguageHeader]: language })
    expect((await shop('{ store { id } }', asked('EUR', 'ta-IN'))).shopper).toMatchObject({ currency: 'INR', language: 'en-IN' })
    expect((await shop('{ store { id } }', asked('GBP', 'fr-FR'))).shopper).toMatchObject({ currency: 'GBP', language: 'fr-FR' })
    const store = (await shop('{ store { languages currencies { code } } }')).data?.['store'] as { languages: string[]; currencies: { code: string }[] }
    expect(store.languages.sort()).toEqual(['en-IN', 'fr-FR'])
    expect(store.currencies.map((c) => c.code)).toEqual(['GBP'])
  })

  it('shows "Paused — over your plan" in Offers, under Off, and in Settings › Markets', async () => {
    const list = async (status: string) =>
      ((await w.gql('owner', `{ offers(status: "${status}", first: 20) { nodes { id status pausedByPlan } } }`)).data?.['offers'] as { nodes: { id: string; status: string; pausedByPlan: boolean }[] }).nodes
    expect((await list('off')).filter((o) => o.pausedByPlan).map((o) => o.id).sort()).toEqual([offers.winter, offers.flash].sort())
    expect((await list('live')).map((o) => o.id)).toEqual([offers.diwali])
    expect((await list('scheduled')).map((o) => o.id)).toEqual([offers.newYear])
    expect((await w.gql('owner', '{ offerCounts { live scheduled off } }')).data?.['offerCounts']).toEqual({ live: 1, scheduled: 1, off: 3 })
    const locale = (await w.gql('owner', '{ storeLocale { languages { code pausedByPlan } currencies { code pausedByPlan } } }')).data?.['storeLocale'] as Record<'languages' | 'currencies', { code: string; pausedByPlan: boolean }[]>
    expect(locale.languages.filter((l) => l.pausedByPlan).map((l) => l.code).sort()).toEqual(['hi-IN', 'ta-IN'])
    expect(locale.currencies.filter((c) => c.pausedByPlan).map((c) => c.code).sort()).toEqual(['EUR', 'USD'])
  })

  it('turns a paused offer on only with room, and Off lifts the plan’s pause', async () => {
    expect((await w.gql('owner', 'mutation R($id: ID!) { resumeOffer(id: $id) }', { id: offers.flash })).code).toBe('PLAN_LIMIT')
    expect(await pausedOffers(t.storeA1)).toContain(offers.flash)
    expect((await w.gql('owner', 'mutation P($id: ID!) { pauseOffer(id: $id) }', { id: offers.flash })).code).toBeUndefined()
    expect(await db.sql`select enabled, paused_by from promotion where id = ${offers.flash}`).toEqual([{ enabled: false, paused_by: null }])
    // Back as the plan left it, for the upgrade below.
    await db.sql`update promotion set enabled = true, paused_by = 'plan' where id = ${offers.flash}`
  })

  it('counts only the unpaused against the limit when Settings › Markets saves, and Remove lifts the pause', async () => {
    const saveLanguages = (languages: string[]) => w.gql('owner', 'mutation L($l: [String!]!) { saveLanguages(languages: $l, main: "en-IN") }', { l: languages })
    expect((await saveLanguages(['en-IN', 'hi-IN', 'ta-IN', 'fr-FR'])).code).toBeUndefined()
    expect(await pausedCodes('store_language', t.storeA1)).toEqual(['hi-IN', 'ta-IN'])
    expect((await saveLanguages(['en-IN', 'hi-IN', 'ta-IN', 'fr-FR', 'de-DE'])).code).toBe('PLAN_LIMIT')
    expect((await saveLanguages(['en-IN', 'ta-IN', 'fr-FR'])).code).toBeUndefined()
    expect(await db.sql`select status, paused_by from store_language where store_id = ${t.storeA1} and language = 'hi-IN'`).toEqual([{ status: 'removed', paused_by: null }])

    const saveCurrencies = (codes: string[]) => w.gql('owner', 'mutation C($c: [StoreCurrencyInput!]!) { saveCurrencies(currencies: $c) }', { c: codes.map((code) => ({ code, mode: 'convert' })) })
    expect((await saveCurrencies(['USD', 'EUR', 'GBP'])).code).toBeUndefined()
    expect(await pausedCodes('store_currency', t.storeA1)).toEqual(['EUR', 'USD'])
    expect((await saveCurrencies(['USD', 'EUR', 'GBP', 'JPY'])).code).toBe('PLAN_LIMIT')
  })
})

describe('back on a bigger plan', () => {
  it('brings every paused offer, currency and language back, each in the activity log', async () => {
    await onPlan(t.storeA1, plans.full)
    expect(await pausedOffers(t.storeA1)).toEqual([])
    expect(await pausedCodes('store_currency', t.storeA1)).toEqual([])
    expect(await pausedCodes('store_language', t.storeA1)).toEqual([])
    expect((await logged(t.storeA1, 'offer.plan_restored')).length).toBe(2)
    expect((await logged(t.storeA1, 'currency.plan_restored')).length).toBe(2)
    expect((await logged(t.storeA1, 'language.plan_restored')).length).toBe(1)
    expect((await priced(['WINTER10'])).codes).toEqual([{ code: 'WINTER10', state: 'APPLIED' }])
    expect((await shop('{ store { id } }', { [shopCurrencyHeader]: 'EUR' })).shopper.currency).toBe('EUR')
  })
})

describe('isolation (caller kind × store × seller)', () => {
  it('never shows a store another store’s offers, currencies or languages, nor a supplier anything', async () => {
    const [b1] = await db.sql<{ plan_id: string }[]>`select plan_id from store where id = ${t.storeB1}`
    await entitle(b1?.plan_id ?? '', t.partnerB, { offers: true, live_offers: 0, currencies: 1 })
    await schedule(t.storeB1, b1?.plan_id ?? '')
    const keep = (await w.gql('bOwner', `{ planKeep { ${KEEP} } }`)).data?.['planKeep'] as Keep
    expect(keep.offers?.people.map((p) => p.id)).toEqual([offers.b1])
    expect(keep.currencies?.people.map((p) => p.id).sort()).toEqual(['INR', 'USD'])
    expect(keep.languages).toBeNull()
    expect((await keepIn('bOwner', 'keepOffers', [offers.diwali])).code).toBe('NOT_FOUND')
    expect((await keepIn('bOwner', 'keepCurrencies', ['GBP'])).code).toBe('NOT_FOUND')
    expect((await w.gql('a2Owner', `{ planKeep { ${KEEP} } }`)).data?.['planKeep']).toMatchObject({ offers: null, currencies: null, languages: null })
    expect((await keepIn('a2Owner', 'keepOffers', [offers.diwali])).code).toBe('NOTHING_TO_KEEP')
    expect((await w.gql('supplier', `{ planKeep { ${KEEP} } }`)).code).toBe('FORBIDDEN')
    const page = 'query P($after: Int!) { planKeepPeople(area: "offers", after: $after) { next people { id } } }'
    expect((await w.gql('bOwner', page, { after: 0 })).data?.['planKeepPeople']).toMatchObject({ people: [{ id: offers.b1 }] })
    expect((await w.gql('owner', page, { after: 0 })).data?.['planKeepPeople']).toBeNull()
  })
})
