import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PartnerCaller } from '#auth/partnerCaller'
import { withSystemScope } from '#db/scoped/index'
import { handleSupportSession, supportSessionPaths } from '#apis/store/supportSession'
import { hashSessionId } from '#auth/session'
import { planKeepDeliverer } from '#jobs/queues/deliverers/planKeep'
import { GiveUp } from '#jobs/queues/outbox-relay'
import { activityLog } from '#saas/activity/index'
import { prepareEmail } from '#saas/email/compose'
import { createPartnerStoreActions } from '#saas/partnerStores/actions'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'
import { seedStoreWorld, type StoreWorld, type Who } from './support/storeWorld'

// Card #1942: a partner's plan change made now tells the store's Owners what changed, by email and a banner until one
// dismisses it (SAAS §6.2).

let db: TestDatabase
let t: Tenants
let w: StoreWorld
let clock = new Date('2026-12-07T09:00:00Z')
const host = 'store.partner-a.example'
const hosts = { adminHost: 'admin.dripfunnel.test', platformHost: 'platform.dripfunnel.test', shopDomain: { domain: 'shop.example', suffix: '' } }
const plans = { full: '', basic: '', fullName: '' }
const facts = { requestId: 'r', ip: '203.0.113.9', userAgent: 'test' }

const one = async (rows: Promise<{ id: string }[]>) => (await rows)[0]?.id ?? ''
const entitle = async (planId: string, values: Record<string, number | boolean>) => {
  for (const [key, value] of Object.entries(values)) {
    await db.sql`delete from plan_entitlement where plan_id = ${planId} and key = ${key}`
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, enabled, amount)
      values (${planId}, ${t.partnerA}, 1, ${key}, ${typeof value === 'boolean' ? value : null}, ${typeof value === 'number' ? value : null})`
  }
}

const partner: PartnerCaller = {
  role: 'partner-owner',
  user: { id: crypto.randomUUID(), name: 'Maya Chen', email: 'maya@partner-a.example' },
  staff: null,
  partner: { id: '', name: 'Partner A', product: 'Partner A Shops', host: null, state: 'live' },
}
const changePlan = (planId: string, when: 'now' | 'next' = 'now', storeId = t.storeA1) => {
  clock = new Date(clock.getTime() + 60_000)
  const at = clock
  return createPartnerStoreActions({ sql: db.sql, caller: { ...partner, partner: { ...partner.partner, id: t.partnerA } }, facts, activity: activityLog, now: () => at }).changeStorePlan(storeId, { planId, when, reason: 'Plan review' })
}

const NOTICE = 'planNotice { plan { name } changedAt included lowered paused { products staff suppliers riders } }'
type Notice = { plan: { name: string }; changedAt: string; included: string[]; lowered: string[]; paused: { products: number; staff: number; suppliers: number; riders: number } } | null
const noticeFor = async (who: Who): Promise<Notice> => ((await w.gql(who, `{ storeState { ${NOTICE} } }`)).data?.['storeState'] as { planNotice: Notice } | undefined)?.planNotice ?? null
const dismiss = (who: Who) => w.gql(who, 'mutation { dismissPlanNotice }')

const noticeEmails = () =>
  db.sql<{ payload: { template: string; storeId: string; changedAt: string }; partner_id: string; store_id: string }[]>`
    select payload, partner_id, store_id from outbox where kind = 'email' and payload->>'template' = 'store-plan-notice' order by created_at`
const composed = async (row: { payload: unknown; partner_id: string; store_id: string }) =>
  withSystemScope(db.sql, (tx) => prepareEmail(tx, { payload: row.payload, partnerId: row.partner_id, storeId: row.store_id }, hosts, clock))

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  w = await seedStoreWorld(db.sql, t, { now: () => clock, secrets: null, lookup: null })
  await db.sql`update partner set state = 'live' where id in (${t.partnerA}, ${t.partnerB})`
  await db.sql`insert into partner_domain (partner_id, kind, host, status, record_type, expected) values (${t.partnerA}, 'portal', ${host}, 'live', 'CNAME', 'x')`
  plans.full = await one(db.sql`select plan_id as id from store where id = ${t.storeA1}`)
  plans.fullName = (await db.sql<{ name: string }[]>`select name from plan where id = ${plans.full}`)[0]?.name ?? ''
  plans.basic = await one(db.sql`insert into plan (partner_id, name, status) values (${t.partnerA}, 'Basic', 'live') returning id`)
  for (const planId of [plans.full, plans.basic]) await db.sql`insert into plan_price (plan_id, partner_id, version, currency, monthly_amount) values (${planId}, ${t.partnerA}, 1, 'INR', 0) on conflict do nothing`
  await entitle(plans.full, { products: 100, staff: 10, offers: true, suppliers_enabled: true })
  await entitle(plans.basic, { products: 100, staff: 1, offers: false, suppliers_enabled: true })
  // A second Owner, who is told too; an invited one is not.
  const second = await one(db.sql`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, 'owner2@a.example', 'Omar', 'active') returning id`)
  await db.sql`insert into membership (user_id, store_id, role_key, status) values (${second}, ${t.storeA1}, 'owner', 'active')`
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('a partner’s move to a smaller plan made now (#1942)', () => {
  it('emails every active Owner once, from the partner, with the new plan, what was paused and the keep link', async () => {
    expect(await changePlan(plans.basic)).toMatchObject({ ok: true })
    const emails = await noticeEmails()
    expect(emails).toHaveLength(1)
    // The relay's retry of the keep step tells nothing twice.
    const [keep] = await db.sql<{ payload: unknown }[]>`select payload from outbox where kind = 'plan.keep' and store_id = ${t.storeA1} order by created_at desc limit 1`
    await planKeepDeliverer(db.sql, activityLog, () => clock).deliver({ id: 'x', kind: 'plan.keep', idempotencyKey: 'x', payload: keep?.payload, partnerId: t.partnerA, storeId: t.storeA1, attempt: 1 }, AbortSignal.timeout(5000))
    expect(await noticeEmails()).toHaveLength(1)

    const email = emails[0]
    if (!email) throw new Error('no email')
    const prepared = await composed(email)
    if (!prepared.send) throw new Error(prepared.reason)
    expect([...prepared.to].sort()).toEqual(['owner2@a.example', 'owner@a.example'])
    expect(prepared.voice).toMatchObject({ kind: 'partner' })
    expect(prepared.content.paragraphs.join(' ')).toContain('is now on the Basic plan')
    // The world's Manager and Staff are over a staff limit of 1: the earliest added stays.
    expect(prepared.content.paragraphs.join(' ')).toContain('1 staff account')
    expect(prepared.content.paragraphs.join(' ')).toContain('Discount codes and offers')
    expect(prepared.content.action).toEqual({ label: 'Choose what to keep', url: `https://${host}/billing/keep` })
  })

  it('shows the Owners the banner, and nobody else; each store’s Owner sees only its own', async () => {
    // A2 (same partner) and B1 (another partner) have open notices of their own.
    const other = async (storeId: string, partnerId: string, lowered: string) => {
      const planId = await one(db.sql`select plan_id as id from store where id = ${storeId}`)
      await db.sql`insert into store_plan_notice (store_id, partner_id, plan_id, changed_at, included, lowered, paused_products, paused_staff, paused_suppliers, paused_riders)
        values (${storeId}, ${partnerId}, ${planId}, ${clock}, '{}', ${`{${lowered}}`}::text[], 0, 0, 0, 0)`
    }
    await other(t.storeA2, t.partnerA, 'blog')
    await other(t.storeB1, t.partnerB, 'currencies')
    const notice = await noticeFor('owner')
    expect(notice).toMatchObject({ plan: { name: 'Basic' }, included: [], lowered: ['offers', 'staff'], paused: { products: 0, staff: 1, suppliers: 0, riders: 0 } })
    for (const who of ['manager', 'staff', 'supplier'] as const) expect(await noticeFor(who)).toBeNull()
    expect((await noticeFor('a2Owner'))?.lowered).toEqual(['blog'])
    expect((await noticeFor('bOwner'))?.lowered).toEqual(['currencies'])
  })

  it('refuses the dismiss to a Manager, Staff and a supplier, and another store’s Owner dismisses only its own', async () => {
    for (const who of ['manager', 'staff', 'supplier'] as const) expect((await dismiss(who)).code).toBe('FORBIDDEN')
    const open = async (storeId: string) => (await db.sql`select 1 from store_plan_notice where store_id = ${storeId} and dismissed_at is null`).length === 1
    expect((await dismiss('a2Owner')).data?.['dismissPlanNotice']).toBe(true)
    expect([await open(t.storeA1), await open(t.storeA2), await open(t.storeB1)]).toEqual([true, false, true])
    expect((await dismiss('bOwner')).data?.['dismissPlanNotice']).toBe(true)
    expect([await open(t.storeA1), await open(t.storeB1)]).toEqual([true, false])
    expect(await noticeFor('owner')).not.toBeNull()
    expect(await db.sql`select 1 from activity_log where action = 'billing.plan_notice_dismissed' and store_id = ${t.storeA1}`).toHaveLength(0)
  })

  it('never shows a partner’s support session the notice, nor lets it dismiss one, even with writes allowed', async () => {
    const membership = await one(db.sql`select id from membership where user_id = ${w.people.owner} and store_id = ${t.storeA1}`)
    const agent = await one(db.sql`insert into partner_user (partner_id, email, name, role_key, status) values (${t.partnerA}, 'priya@partner-a.example', 'Priya', 'partner-support', 'active') returning id`)
    await db.sql`insert into support_session (partner_id, store_id, membership_id, partner_user_id, reason, ticket, started_at, expires_at, handoff_hash, handoff_expires_at, access, write_decided_at)
      values (${t.partnerA}, ${t.storeA1}, ${membership}, ${agent}, 'Plan question', 'ZD-1942', ${clock}, ${new Date(clock.getTime() + 3_600_000)}, ${await hashSessionId('tok-1942')}, ${new Date(clock.getTime() + 300_000)}, 'write', ${clock})`
    const url = `https://${host}${supportSessionPaths.handoff}`
    const response = await handleSupportSession(
      new Request(url, { method: 'POST', body: JSON.stringify({ token: 'tok-1942' }), headers: { origin: `https://${host}`, 'cf-connecting-ip': '203.0.113.7' } }),
      new URL(url),
      { sql: db.sql, partnerId: t.partnerA, activity: activityLog, now: () => clock, allowExchange: async () => true, allowRead: async () => true },
    )
    const cookie = /__Host-portal_support=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1] ?? ''
    expect(cookie).not.toBe('')
    const state = await w.support(cookie, t.partnerA, `{ storeState { ${NOTICE} } }`)
    expect(state.code).toBeUndefined()
    expect((state.data?.['storeState'] as { planNotice: unknown }).planNotice).toBeNull()
    expect((await w.support(cookie, t.partnerA, 'mutation { dismissPlanNotice }')).code).toBe('BLOCKED_FOR_SUPPORT')
    expect(await noticeFor('owner')).not.toBeNull()
  })

  it('hides it for every Owner once one dismisses it, logged with the real actor', async () => {
    expect((await dismiss('owner')).data?.['dismissPlanNotice']).toBe(true)
    expect(await noticeFor('owner')).toBeNull()
    expect(await db.sql`select dismissed_by from store_plan_notice where store_id = ${t.storeA1}`).toEqual([{ dismissed_by: w.people.owner }])
    expect(await db.sql`select actor_kind, actor_id, store_id from activity_log where action = 'billing.plan_notice_dismissed' and store_id = ${t.storeA1}`).toEqual([{ actor_kind: 'person', actor_id: w.people.owner, store_id: t.storeA1 }])
    // A's dismiss left B's row as B's Owner left it.
    expect(await db.sql`select dismissed_by from store_plan_notice where store_id = ${t.storeB1}`).toEqual([{ dismissed_by: w.people.bOwner }])
    expect((await dismiss('owner')).data?.['dismissPlanNotice']).toBe(false)
  })
})

describe('a partner’s move to a bigger plan made now (#1942)', () => {
  it('brings a new notice listing what is newly included, with nothing paused and no keep link', async () => {
    expect(await changePlan(plans.full)).toMatchObject({ ok: true })
    expect(await noticeFor('owner')).toMatchObject({ plan: { name: plans.fullName }, included: ['offers', 'staff'], lowered: [], paused: { staff: 0 } })
    const emails = await noticeEmails()
    expect(emails).toHaveLength(2)
    const latest = emails[1]
    if (!latest) throw new Error('no email')
    const prepared = await composed(latest)
    if (!prepared.send) throw new Error(prepared.reason)
    expect(prepared.content.paragraphs.join(' ')).toContain('Now included or raised: Discount codes and offers and Staff accounts.')
    expect(prepared.content.action).toBeUndefined()
    // The first change's email, had it not gone yet, is replaced by this one.
    const first = emails[0]
    if (first) expect(await composed(first)).toEqual({ send: false, reason: 'link_closed' })
  })

  it('tells nothing for a move scheduled at the next billing date', async () => {
    expect(await changePlan(plans.basic, 'next')).toMatchObject({ ok: true })
    expect(await noticeEmails()).toHaveLength(2)
    expect((await noticeFor('owner'))?.plan.name).toBe(plans.fullName)
  })
})

describe('a store with no subscription (#1942)', () => {
  it('is told a move made now too, from the plan it was on, with nothing paused and no keep link', async () => {
    await db.sql`delete from store_subscription where store_id = ${t.storeA2}`
    await db.sql`update store set plan_id = ${plans.full} where id = ${t.storeA2}`
    // With no subscription the move is priced in USD (actions.ts).
    for (const planId of [plans.full, plans.basic]) await db.sql`insert into plan_price (plan_id, partner_id, version, currency, monthly_amount) values (${planId}, ${t.partnerA}, 1, 'USD', 0) on conflict do nothing`
    expect(await changePlan(plans.basic, 'now', t.storeA2)).toMatchObject({ ok: true })
    expect(await db.sql`select 1 from outbox where kind = 'plan.keep' and store_id = ${t.storeA2} and payload ? 'change'`).toHaveLength(1)
    expect(await noticeFor('a2Owner')).toMatchObject({ plan: { name: 'Basic' }, included: [], lowered: ['offers', 'staff'], paused: { products: 0, staff: 0, suppliers: 0, riders: 0 } })
    const emails = (await noticeEmails()).filter((e) => e.store_id === t.storeA2)
    expect(emails).toHaveLength(1)
    const email = emails[0]
    if (!email) throw new Error('no email')
    const prepared = await composed(email)
    if (!prepared.send) throw new Error(prepared.reason)
    expect(prepared.content.action).toBeUndefined()
    expect(await db.sql`select 1 from membership where store_id = ${t.storeA2} and paused_by is not null`).toHaveLength(0)
  })
})

describe('the plan.keep row', () => {
  it('gives up on a change with no partner to tell it from, and writes nothing', async () => {
    const change = { fromPlanId: plans.basic, fromVersion: 1, toPlanId: plans.full, toVersion: 1, at: new Date(clock.getTime() + 60_000).toISOString() }
    const delivery = planKeepDeliverer(db.sql, activityLog, () => clock).deliver(
      { id: 'y', kind: 'plan.keep', idempotencyKey: 'y', payload: { storeId: t.storeA1, change }, partnerId: null, storeId: t.storeA1, attempt: 1 },
      AbortSignal.timeout(5000),
    )
    await expect(delivery).rejects.toBeInstanceOf(GiveUp)
    expect(await db.sql`select 1 from store_plan_notice where changed_at = ${change.at}`).toHaveLength(0)
  })
})
