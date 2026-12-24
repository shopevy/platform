import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveShopper } from '#auth/shopCaller'
import { createRiderAuth } from '#auth/riderAuth'
import { secretBox, type SecretBox } from '#auth/secretBox'
import type { TenantContext } from '#core/tenancy'
import { withSystemScope } from '#db/scoped/index'
import { selectSnapshotSource } from '#db/scoped/publishing'
import { carryPorts } from '#apis/graphql/carryPorts'
import { createCarry, createDispatch, createOwnDelivery } from '#engine/modules/ownDelivery/index'
import { activityLog } from '#saas/activity/index'
import { prepareEmail } from '#saas/email/compose'
import { featuresInPlan } from '#saas/entitlements/index'
import { keepWithinPlan, pauseEndedDomainGrace } from '#saas/storeBilling/index'
import { lookupLiveHost } from '#saas/storefronts/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'
import { seedStoreWorld, type StoreWorld } from './support/storeWorld'

// Card #1843: an on/off feature a smaller plan removes is paused, never deleted; what shoppers saw is hidden and kept,
// work under way finishes, and an upgrade brings it back. The store's own domain serves 30 more days (SAAS §6.2, §8).

let db: TestDatabase
let t: Tenants
let w: StoreWorld
let secrets: SecretBox
const clock = new Date('2026-12-08T09:00:00Z')
const day = 86_400_000
const shopDomain = 'my-store.one'
const shops = { domain: shopDomain, suffix: '' }
const own = 'www.a1-shop.example'
const plans = { full: '', basic: '' }
const ids = { plain: '', group: '', domain: '', bDomain: '', rider: '', idle: '', warehouse: '', version: '' }

const switches = ['offers', 'group_offers', 'suppliers_enabled', 'own_delivery', 'custom_domain', 'powered_by_removal', 'size_charts', 'badges', 'faqs_related', 'aplus', 'product_video'] as const
const entitle = async (planId: string, partnerId: string, values: Record<string, number | boolean>) => {
  for (const [key, value] of Object.entries(values)) {
    await db.sql`delete from plan_entitlement where plan_id = ${planId} and key = ${key}`
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, enabled, amount)
      values (${planId}, ${partnerId}, 1, ${key}, ${typeof value === 'boolean' ? value : null}, ${typeof value === 'number' ? value : null})`
  }
}
const one = async (rows: Promise<{ id: string }[]>) => (await rows)[0]?.id ?? ''
const onPlan = async (planId: string, at = clock) => {
  await db.sql`update store set plan_id = ${planId} where id = ${t.storeA1}`
  await db.sql`update store_subscription set plan_id = ${planId}, plan_version = 1, next_plan_id = null, next_plan_version = null, change_at = null where store_id = ${t.storeA1}`
  await withSystemScope(db.sql, (tx) => keepWithinPlan(tx, activityLog, t.storeA1, at))
}
const logged = (storeId: string, action: string) => db.sql<{ target_id: string; reason: string | null }[]>`select target_id, reason from activity_log where store_id = ${storeId} and action = ${action} order by occurred_at, id`
const offerPaused = async (id: string) => (await db.sql<{ p: string | null }[]>`select paused_by as p from promotion where id = ${id}`)[0]?.p ?? null
const offer = async (name: string, group: boolean) => {
  const id = await one(db.sql`insert into promotion (store_id, name, trigger, enabled, combines_with) values (${t.storeA1}, ${name}, 'automatic', true, ${db.sql.json({ product: true, order: true, shipping: true })}) returning id`)
  await db.sql`insert into promotion_action (promotion_id, store_id, operation, args, position) values (${id}, ${t.storeA1}, 'order_percentage_discount', ${db.sql.json({ percent: 10 })}, 0)`
  if (group) {
    await db.sql`insert into promotion_condition (promotion_id, store_id, operation, args, position)
      values (${id}, ${t.storeA1}, 'any_of', ${db.sql.json({ operation: 'any_of', conditions: [{ operation: 'first_order' }, { operation: 'specific_customers', customerIds: [] }] })}, 0)`
  }
  return id
}
const context = (storeId: string, riderId?: string): TenantContext => ({
  partnerId: t.partnerA,
  storeId,
  sellerScope: { kind: 'all' },
  subscription: 'active',
  caller: riderId ? { kind: 'rider', riderId } : { kind: 'person', userId: '00000000-0000-4000-8000-000000000001', sessionId: 'test' },
})
const facts = { requestId: 'pause-test', ip: '203.0.113.7', userAgent: null }
const riderDeps = (riderId?: string) => ({ sql: db.sql, context: context(t.storeA1, riderId), activity: activityLog, facts, now: () => clock, secrets })
const riderCode = async (phone: string) => {
  const auth = createRiderAuth({ sql: db.sql, storeId: t.storeA1, partnerId: t.partnerA, activity: activityLog, facts, allowAttempt: async () => true, now: () => clock })
  return withSystemScope(db.sql, (tx) => auth.makeCode(tx, phone))
}
const edge = (host: string) => lookupLiveHost(db.sql, host, { localhost: false, shopDomain: shops })
const shopOn = async (host: string) => (await resolveShopper(db.sql, new Request(`https://${host}/shop-api`), host, shops)).kind
const hosts = { adminHost: 'admin.dripfunnel.test', platformHost: 'platform.dripfunnel.test', shopDomain: shops }
const composed = (payload: unknown) => withSystemScope(db.sql, (tx) => prepareEmail(tx, { payload, partnerId: t.partnerA, storeId: t.storeA1 }, hosts, clock))
const ownDomain = async (who: 'owner' | 'bOwner' = 'owner') => ((await w.gql(who, '{ subscription { ownDomain { host servesUntil paused } } }')).data?.['subscription'] as { ownDomain: unknown } | null)?.ownDomain

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(btoa('k'.repeat(32)))
  w = await seedStoreWorld(db.sql, t, { now: () => clock, secrets, lookup: null })
  await db.sql`update partner set state = 'live' where id in (${t.partnerA}, ${t.partnerB})`
  await db.sql`insert into partner_contract (partner_id, fee_currency, powered_by_removable) values (${t.partnerA}, 'INR', true) on conflict (partner_id) do update set powered_by_removable = true`
  await db.sql`update store set slug = 'a1shop' where id = ${t.storeA1}`
  const [a1] = await db.sql<{ plan_id: string }[]>`select plan_id from store where id = ${t.storeA1}`
  plans.full = a1?.plan_id ?? ''
  plans.basic = await one(db.sql`insert into plan (partner_id, name, status) values (${t.partnerA}, 'Basic', 'live') returning id`)
  const amounts = { products: 100, live_offers: 10, suppliers: 10, riders: 10, staff: 10 }
  await entitle(plans.full, t.partnerA, { ...amounts, ...Object.fromEntries(switches.map((k) => [k, true])) })
  await entitle(plans.basic, t.partnerA, { ...amounts, ...Object.fromEntries(switches.map((k) => [k, false])) })

  ids.plain = await offer('Plain', false)
  ids.group = await offer('First order or chosen', true)
  ids.domain = await one(db.sql`insert into custom_domain (store_id, host, status, expected_cname, ownership_token, is_primary) values (${t.storeA1}, ${own}, 'live', 'shops.edge.example', 't', true) returning id`)
  ids.bDomain = await one(db.sql`insert into custom_domain (store_id, host, status, expected_cname, ownership_token, is_primary) values (${t.storeB1}, 'www.b1-shop.example', 'live', 'shops.edge.example', 't', true) returning id`)

  // Own delivery: a warehouse, a product and two riders, one of whom will carry an order when the plan drops it.
  ids.warehouse = await one(db.sql`select id from warehouse where store_id = ${t.storeA1} and seller_id is null limit 1`)
  await db.sql`update warehouse set latitude = 26.9124, longitude = 75.7873, address = ${db.sql.json({ line1: 'Depot road', city: 'Jaipur', country: 'IN' })} where id = ${ids.warehouse}`
  await db.sql`insert into store_shipping (store_id, currency, own_delivery_enabled, dispatch_when, offer_minutes) values (${t.storeA1}, 'INR', true, 'placed', 5)
    on conflict (store_id) do update set own_delivery_enabled = true, dispatch_when = 'placed', offer_minutes = 5`
  const product = await one(db.sql`insert into product (store_id, name, slug, visibility) values (${t.storeA1}, 'Mug', 'pause-mug', 'visible') returning id`)
  ids.version = await one(db.sql`insert into product_version (store_id, product_id, sku, position, track_stock) values (${t.storeA1}, ${product}, 'PAUSE-MUG', 0, true) returning id`)
  await db.sql`insert into stock_level (version_id, warehouse_id, store_id, seller_id, on_hand) values (${ids.version}, ${ids.warehouse}, ${t.storeA1}, null, 100)`
  ids.rider = await one(db.sql`insert into rider (store_id, name, phone, status) values (${t.storeA1}, 'Ravi', '+919700000001', 'active') returning id`)
  ids.idle = await one(db.sql`insert into rider (store_id, name, phone, status) values (${t.storeA1}, 'Isha', '+919700000002', 'active') returning id`)

  // The first keep step on the full plan records what it has on; nothing before it is told.
  await onPlan(plans.full)
}, 120_000)
afterAll(async () => {
  await db?.drop()
})

describe('offers and group offers', () => {
  it('a plan without offers pauses every live one; a plan without group offers pauses only those; an upgrade brings them back', async () => {
    await entitle(plans.basic, t.partnerA, { offers: true, group_offers: false })
    await onPlan(plans.basic)
    expect([await offerPaused(ids.plain), await offerPaused(ids.group)]).toEqual([null, 'plan'])
    await entitle(plans.basic, t.partnerA, { offers: false })
    await onPlan(plans.basic)
    expect([await offerPaused(ids.plain), await offerPaused(ids.group)]).toEqual(['plan', 'plan'])
    expect(await db.sql`select count(*)::int as n from promotion where id in (${ids.plain}, ${ids.group}) and deleted_at is null`).toEqual([{ n: 2 }])
    await onPlan(plans.full)
    expect([await offerPaused(ids.plain), await offerPaused(ids.group)]).toEqual([null, null])
    expect((await logged(t.storeA1, 'offer.plan_paused')).map((e) => e.target_id).sort()).toEqual([ids.group, ids.plain].sort())
  })
})

describe('suppliers', () => {
  it('a plan without suppliers pauses every one and an upgrade brings them back', async () => {
    await onPlan(plans.basic)
    expect(await db.sql`select paused_by from seller where store_id = ${t.storeA1} and status = 'active'`).toSatisfy((rows: { paused_by: string | null }[]) => rows.length > 0 && rows.every((r) => r.paused_by === 'plan'))
    await onPlan(plans.full)
    expect(await db.sql`select count(*)::int as n from seller where store_id = ${t.storeA1} and paused_by is not null`).toEqual([{ n: 0 }])
  })
})

describe('catalogue sections, "Powered by" and the live site', () => {
  it('hides each section the plan lacks from the Shop API, and the next publish shows "Powered by" again', async () => {
    const all = { sizeCharts: true, badges: true, faqs: true, related: true, aplus: true, video: true, specs: true }
    const source = () => withSystemScope(db.sql, (tx) => selectSnapshotSource(tx, t.storeA1, shops))
    const brand = (await db.sql<{ powered_by: string }[]>`select powered_by from partner where id = ${t.partnerA}`)[0]
    expect(await featuresInPlan(db.sql, context(t.storeA1), all, clock)).toEqual(all)
    expect((await source())?.powered_by).toBeNull()
    await db.sql`update storefront set changes_since = null, changed_kinds = '{}' where store_id = ${t.storeA1}`

    await onPlan(plans.basic)
    expect(await featuresInPlan(db.sql, context(t.storeA1), all, clock)).toEqual({ ...all, sizeCharts: false, badges: false, faqs: false, related: false, aplus: false, video: false })
    expect((await source())?.powered_by).toBe(brand?.powered_by === 'off' ? null : 'Shopevy')
    // The live site waits for the automatic publish, which carries the change.
    expect(await db.sql`select changes_since is not null as waiting, 'settings' = any(changed_kinds) as settings from storefront where store_id = ${t.storeA1}`).toEqual([{ waiting: true, settings: true }])
    expect((await logged(t.storeA1, 'plan.feature_paused')).map((e) => e.target_id)).toEqual(expect.arrayContaining(['aplus', 'powered_by_removal', 'custom_domain', 'own_delivery']))

    await onPlan(plans.full)
    expect(await featuresInPlan(db.sql, context(t.storeA1), all, clock)).toEqual(all)
    expect((await source())?.powered_by).toBeNull()
    expect((await logged(t.storeA1, 'plan.feature_restored')).map((e) => e.target_id)).toEqual(expect.arrayContaining(['aplus', 'powered_by_removal']))
  })

  it('a keep step that changes no switch leaves the live site alone', async () => {
    await db.sql`update storefront set changes_since = null, changed_kinds = '{}' where store_id = ${t.storeA1}`
    await onPlan(plans.full)
    expect(await db.sql`select changes_since from storefront where store_id = ${t.storeA1}`).toEqual([{ changes_since: null }])
  })
})

describe('own delivery', () => {
  it('a delivery on the way finishes with its rider; nothing new starts', async () => {
    const orderId = await one(db.sql`insert into "order" (store_id, state, number, currency, payment_method, payment_state, shipping_option, delivery_warehouse_id, total_amount, shipping_amount, placed_at, email, phone, stock_reserved, shipping_address)
      values (${t.storeA1}, 'placed', 'P-1843', 'INR', 'stripe', 'paid', 'own_delivery', ${ids.warehouse}, 10000, 4000, ${clock}, 'shopper@example.com', '+919811111111', true,
        ${db.sql.json({ name: 'Shopper', line1: 'Street 1', city: 'Jaipur', postalCode: '302017', country: 'IN', phone: '+919822222222', latitude: 26.915, longitude: 75.79 })}) returning id`)
    await db.sql`insert into order_part (order_id, store_id, seller_id, shipping_mode) values (${orderId}, ${t.storeA1}, null, 'store')`
    await db.sql`insert into order_line (order_id, store_id, version_id, product_id, name, quantity, unit_amount, line_total_amount, reserved_warehouse_id)
      select ${orderId}, ${t.storeA1}, v.id, v.product_id, 'Mug', 1, 6000, 6000, ${ids.warehouse} from product_version v where v.id = ${ids.version}`
    await db.sql`update stock_level set reserved = reserved + 1 where version_id = ${ids.version} and warehouse_id = ${ids.warehouse}`
    await db.sql`insert into payment (store_id, order_id, provider, kind, amount, currency, mode) values (${t.storeA1}, ${orderId}, 'stripe', 'card', 10000, 'INR', 'live')`
    await withSystemScope(db.sql, (tx) => createOwnDelivery(tx, activityLog, t.storeA1, orderId, clock))
    const deliveryId = await one(db.sql`select id from delivery where order_id = ${orderId}`)
    await db.sql`update delivery set state = 'unassigned' where id = ${deliveryId}`
    await createDispatch(riderDeps()).assign(deliveryId, ids.rider)

    await onPlan(plans.basic)
    // The rider carrying it signs in again and goes online; the idle one is sent nothing and can't go online.
    expect(await riderCode('+919700000001')).not.toBeNull()
    expect(await riderCode('+919700000002')).toBeNull()
    await expect(createDispatch(riderDeps(ids.idle)).online(true)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
    expect(await createDispatch(riderDeps(ids.rider)).online(true)).toBe(true)

    const carry = createCarry({ ...riderDeps(ids.rider), ports: carryPorts })
    await carry.pickUp(deliveryId)
    const [sealed] = await db.sql<{ handover_code_enc: string }[]>`select handover_code_enc from delivery where id = ${deliveryId}`
    const code = (await secrets.open(sealed?.handover_code_enc ?? ''))?.split(':')[1] ?? ''
    expect(await carry.delivered({ id: deliveryId, code, cashCollected: null, at: clock.toISOString(), key: 'pause-1' })).toBe(true)
    expect(await db.sql`select state from delivery where id = ${deliveryId}`).toEqual([{ state: 'delivered' }])
    // Done, it is like any other rider on this plan.
    expect(await riderCode('+919700000001')).toBeNull()
    await onPlan(plans.full)
  })
})

describe('the store’s own domain', () => {
  it('serves 30 more days with the Owner told, then redirects for now; an upgrade reconnects it', async () => {
    // Earlier tests took the store down and back up: only what this one does is counted.
    const count = async (action: string) => (await logged(t.storeA1, action)).length
    const before = { ending: await count('domain.plan_ending'), paused: await count('domain.plan_paused'), restored: await count('domain.plan_restored') }
    const emails = () => db.sql<{ domain: string; ends: string }[]>`select payload->>'domainId' as domain, payload->>'endsAt' as ends from outbox where store_id = ${t.storeA1} and payload->>'template' = 'store-domain-ending'`
    const start = new Date(clock.getTime() + 60_000)
    await onPlan(plans.basic, start)
    const endsAt = new Date(start.getTime() + 30 * day)
    expect(await db.sql`select plan_ends_at, paused_by from custom_domain where id = ${ids.domain}`).toEqual([{ plan_ends_at: endsAt, paused_by: null }])
    expect((await emails()).filter((e) => e.ends === endsAt.toISOString())).toEqual([{ domain: ids.domain, ends: endsAt.toISOString() }])
    expect((await logged(t.storeA1, 'domain.plan_ending')).slice(before.ending).map((e) => [e.target_id, e.reason])).toEqual([[ids.domain, 'Basic']])
    expect(await ownDomain()).toEqual({ host: own, servesUntil: endsAt.toISOString(), paused: false })
    const email = { template: 'store-domain-ending', storeId: t.storeA1, domainId: ids.domain, endsAt: endsAt.toISOString() }
    const prepared = await composed(email)
    if (!prepared.send) throw new Error(prepared.reason)
    expect(prepared.voice).toMatchObject({ kind: 'partner' })
    expect(prepared.content.paragraphs.join(' ')).toContain(`${own} keeps working until`)

    // A renewal on the same plan neither restarts the 30 days nor tells the Owner again.
    await onPlan(plans.basic, new Date(start.getTime() + 5 * day))
    expect(await db.sql`select plan_ends_at from custom_domain where id = ${ids.domain}`).toEqual([{ plan_ends_at: endsAt }])
    expect(await count('domain.plan_ending')).toBe(before.ending + 1)

    // Day 29: the daily cron pauses nothing and the domain still serves.
    expect(await pauseEndedDomainGrace(db.sql, activityLog, new Date(start.getTime() + 29 * day))).toBe(0)
    expect(await edge(own)).toMatchObject({ kind: 'store', storeId: t.storeA1, primaryHost: own, temporary: false })
    expect(await shopOn(own)).toBe('found')

    // Day 31: it stops, and its address redirects to the free one for now; nothing is deleted.
    expect(await pauseEndedDomainGrace(db.sql, activityLog, new Date(start.getTime() + 31 * day))).toBe(1)
    expect(await edge(own)).toMatchObject({ kind: 'store', storeId: t.storeA1, primaryHost: `a1shop.${shopDomain}`, temporary: true })
    expect(await edge(`a1shop.${shopDomain}`)).toMatchObject({ kind: 'store', primaryHost: `a1shop.${shopDomain}`, temporary: false })
    expect(await shopOn(own)).not.toBe('found')
    expect(await db.sql`select host, status, is_primary from custom_domain where id = ${ids.domain}`).toEqual([{ host: own, status: 'live', is_primary: true }])
    expect(await ownDomain()).toEqual({ host: own, servesUntil: null, paused: true })
    expect((await logged(t.storeA1, 'domain.plan_paused')).slice(before.paused).map((e) => e.target_id)).toEqual([ids.domain])
    expect(await db.sql`select 1 from outbox where kind = 'cache.purge' and payload->>'host' = ${own}`).toHaveLength(1)

    // The email of a countdown an upgrade ended goes nowhere; the upgrade reconnects at once.
    await onPlan(plans.full, new Date(start.getTime() + 32 * day))
    expect(await db.sql`select plan_ends_at, paused_by from custom_domain where id = ${ids.domain}`).toEqual([{ plan_ends_at: null, paused_by: null }])
    expect(await edge(own)).toMatchObject({ kind: 'store', primaryHost: own, temporary: false })
    expect(await shopOn(own)).toBe('found')
    expect(await ownDomain()).toBeNull()
    expect(await composed(email)).toEqual({ send: false, reason: 'link_closed' })
    expect((await logged(t.storeA1, 'domain.plan_restored')).slice(before.restored).map((e) => e.target_id)).toEqual([ids.domain])
  })

  it('pauses a domain not serving yet at once, with no countdown or email, so going live later never serves it', async () => {
    const count = async (action: string) => (await logged(t.storeA1, action)).length
    const before = { ending: await count('domain.plan_ending'), paused: await count('domain.plan_paused') }
    const emailsBefore = (await db.sql`select 1 from outbox where store_id = ${t.storeA1} and payload->>'template' = 'store-domain-ending'`).length
    await db.sql`update custom_domain set status = 'verifying' where id = ${ids.domain}`
    await onPlan(plans.basic, new Date(clock.getTime() + 40 * day))
    expect(await db.sql`select plan_ends_at, paused_by from custom_domain where id = ${ids.domain}`).toEqual([{ plan_ends_at: null, paused_by: 'plan' }])
    expect(await count('domain.plan_ending')).toBe(before.ending)
    expect((await logged(t.storeA1, 'domain.plan_paused')).slice(before.paused).map((e) => [e.target_id, e.reason])).toEqual([[ids.domain, 'Basic']])
    expect(await db.sql`select 1 from outbox where store_id = ${t.storeA1} and payload->>'template' = 'store-domain-ending'`).toHaveLength(emailsBefore)

    await db.sql`update custom_domain set status = 'live' where id = ${ids.domain}`
    expect(await shopOn(own)).not.toBe('found')
    expect(await edge(own)).toMatchObject({ primaryHost: `a1shop.${shopDomain}`, temporary: true })

    await onPlan(plans.full, new Date(clock.getTime() + 41 * day))
    expect(await db.sql`select plan_ends_at, paused_by from custom_domain where id = ${ids.domain}`).toEqual([{ plan_ends_at: null, paused_by: null }])
    expect(await shopOn(own)).toBe('found')
  })
})

describe('Choose what to keep', () => {
  it('names the on/off settings a scheduled plan turns off, with no picks for them', async () => {
    await db.sql`update store_subscription set next_plan_id = ${plans.basic}, next_plan_version = 1, change_at = ${new Date(clock.getTime() + 10 * day)} where store_id = ${t.storeA1}`
    const keep = (await w.gql('owner', '{ planKeep { from features offers { limit } suppliers { limit } } }')).data?.['planKeep'] as { features: string[]; offers: unknown; suppliers: unknown }
    expect([...keep.features].sort()).toEqual([...switches].sort())
    expect([keep.offers, keep.suppliers]).toEqual([null, null])
    expect((await w.gql('owner', 'mutation { keepOffers(ids: []) { from } }')).code).toBe('NOTHING_TO_KEEP')
    await db.sql`update store_subscription set next_plan_id = null, next_plan_version = null, change_at = null where store_id = ${t.storeA1}`
  })
})

describe('isolation (caller kind × store × seller)', () => {
  it('never shows a store another store’s domain or features, nor a supplier Billing', async () => {
    await onPlan(plans.basic)
    expect(await ownDomain('bOwner')).toBeNull()
    expect(await db.sql`select plan_ends_at, paused_by from custom_domain where id = ${ids.bDomain}`).toEqual([{ plan_ends_at: null, paused_by: null }])
    expect((await w.gql('supplier', '{ subscription { ownDomain { host } } }')).code).toBe('FORBIDDEN')
    expect((await w.gql('a2Owner', '{ subscription { ownDomain { host } } }')).data?.['subscription']).toMatchObject({ ownDomain: null })
    expect(await pauseEndedDomainGrace(db.sql, activityLog, new Date(clock.getTime() + 40 * day))).toBe(1)
    expect(await db.sql`select paused_by from custom_domain where id = ${ids.bDomain}`).toEqual([{ paused_by: null }])
    expect(await edge('www.b1-shop.example')).toMatchObject({ kind: 'store', storeId: t.storeB1, temporary: false })
    await onPlan(plans.full)
  })
})
