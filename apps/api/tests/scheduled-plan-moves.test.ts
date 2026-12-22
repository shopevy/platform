import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PartnerCaller } from '#auth/partnerCaller'
import { scheduleSubscriptionMoves } from '#db/scoped/partnerPlans'
import { withScope } from '#db/scoped/index'
import { activityLog } from '#saas/activity/index'
import { createPartnerPlansService } from '#saas/partnerPlans/index'
import { createPartnerStoreActions } from '#saas/partnerStores/actions'
import { applyDueMoves, endTrials } from '#saas/storeBilling/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #1939: a partner's scheduled plan move (Next billing date, a plan edit at renewal, a retire with a move date) takes
// effect at its date for a store no subscription pays for (SAAS §6.3); one paid by Razorpay or Stripe is left alone.

let db: TestDatabase
let t: Tenants
let clock = new Date('2026-12-09T09:00:00Z')
const day = 86_400_000
const later = (days: number) => new Date(clock.getTime() + days * day)
const facts = { requestId: 'r', ip: '203.0.113.9', userAgent: 'test' }
const plans = { big: '', small: '', paid: '', free: '', retiring: '', other: '' }

const one = async (rows: Promise<{ id: string }[]>) => (await rows)[0]?.id ?? ''
const plan = async (partnerId: string, name: string, monthly: number, products: number) => {
  const id = await one(db.sql`insert into plan (partner_id, name, status) values (${partnerId}, ${name}, 'live') returning id`)
  await db.sql`insert into plan_price (plan_id, partner_id, version, currency, monthly_amount) values (${id}, ${partnerId}, 1, 'INR', ${monthly})`
  await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) values (${id}, ${partnerId}, 1, 'products', ${products})`
  return id
}
const subscribe = async (storeId: string, partnerId: string, planId: string, o: { status?: 'trial' | 'active' | 'past_due'; amount?: number; ends?: Date; razorpay?: string; stripe?: string } = {}) => {
  const status = o.status ?? 'active'
  const ends = o.ends ?? later(10)
  await db.sql`update store set plan_id = ${planId}, status = ${status}, trial_ends_at = ${status === 'trial' ? ends : null} where id = ${storeId}`
  await db.sql`
    insert into store_subscription (store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end, trial_ends_at, razorpay_subscription_id, stripe_subscription_id)
    values (${storeId}, ${partnerId}, ${planId}, 1, ${status}, 'month', 'INR', ${o.amount ?? 0}, ${later(-20)}, ${ends}, ${status === 'trial' ? ends : null}, ${o.razorpay ?? null}, ${o.stripe ?? null})
    on conflict (store_id) do update set plan_id = excluded.plan_id, plan_version = 1, status = excluded.status, amount = excluded.amount, period_start = excluded.period_start,
      period_end = excluded.period_end, trial_ends_at = excluded.trial_ends_at, razorpay_subscription_id = excluded.razorpay_subscription_id,
      stripe_subscription_id = excluded.stripe_subscription_id, next_plan_id = null, next_plan_version = null, next_interval = null, change_at = null, move_failed_at = null
  `
}
const products = async (storeId: string, count: number) => {
  await db.sql`delete from product where store_id = ${storeId}`
  for (let i = 0; i < count; i += 1) await db.sql`insert into product (store_id, name, slug, visibility) values (${storeId}, ${`P${i}`}, ${`p-${i}`}, 'visible')`
}
const paused = async (storeId: string) => (await db.sql<{ n: number }[]>`select count(*)::int as n from product where store_id = ${storeId} and hidden_by = 'plan'`)[0]?.n
const subOf = async (storeId: string) =>
  (await db.sql<{ plan_id: string; status: string; next_plan_id: string | null; change_at: Date | null; amount: number }[]>`
    select plan_id, status, next_plan_id, change_at, amount from store_subscription where store_id = ${storeId}`)[0]
const storeOf = async (storeId: string) => (await db.sql<{ plan_id: string; status: string }[]>`select plan_id, status from store where id = ${storeId}`)[0]
const moveEntries = (storeId: string) =>
  db.sql`select actor_kind, actor_label, reason from activity_log where action = 'billing.plan_changed' and store_id = ${storeId} and actor_kind = 'job'`
const noticeEmails = (storeId: string) => db.sql`select 1 from outbox where kind = 'email' and payload->>'template' = 'store-plan-notice' and store_id = ${storeId}`

const callerOf = (partnerId: string, name: string): PartnerCaller => ({
  role: 'partner-owner',
  user: { id: crypto.randomUUID(), name: 'Maya Chen', email: 'maya@partner.example' },
  staff: null,
  partner: { id: partnerId, name, product: `${name} Shops`, host: null, state: 'live' },
})
const actions = (partnerId = t.partnerA) => {
  const at = clock
  return createPartnerStoreActions({ sql: db.sql, caller: callerOf(partnerId, 'Partner'), facts, activity: activityLog, now: () => at })
}
const plansOf = (partnerId = t.partnerA) => {
  const at = clock
  return createPartnerPlansService({ sql: db.sql, caller: callerOf(partnerId, 'Partner'), facts, activity: activityLog, now: () => at })
}
const nextDate = (storeId: string, planId: string, partnerId = t.partnerA) => actions(partnerId).changeStorePlan(storeId, { planId, when: 'next', reason: 'Plan review' })
const run = () => applyDueMoves(db.sql, activityLog, clock)

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`update partner set state = 'live' where id in (${t.partnerA}, ${t.partnerB})`
  plans.big = await plan(t.partnerA, 'Big', 0, 10)
  plans.small = await plan(t.partnerA, 'Small', 0, 2)
  plans.paid = await plan(t.partnerA, 'Paid', 50_000, 1)
  plans.other = await plan(t.partnerB, 'Theirs', 0, 1)
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('a partner’s Next billing date on a store no subscription pays for', () => {
  it('moves the store at its date, pauses products over the new limit, tells the Owners, and applies once', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big)
    await products(t.storeA1, 5)
    expect(await nextDate(t.storeA1, plans.small)).toMatchObject({ ok: true })
    expect(await run()).toEqual({ applied: 0, failed: 0 })
    expect(await subOf(t.storeA1)).toMatchObject({ plan_id: plans.big, next_plan_id: plans.small })

    clock = later(11)
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await subOf(t.storeA1)).toMatchObject({ plan_id: plans.small, status: 'active', next_plan_id: null, change_at: null })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.small, status: 'active' })
    expect(await paused(t.storeA1)).toBe(3)
    expect(await moveEntries(t.storeA1)).toEqual([{ actor_kind: 'job', actor_label: 'Billing', reason: 'scheduled' }])
    expect(await noticeEmails(t.storeA1)).toHaveLength(1)

    expect(await run()).toEqual({ applied: 0, failed: 0 })
    expect(await moveEntries(t.storeA1)).toHaveLength(1)
    expect(await noticeEmails(t.storeA1)).toHaveLength(1)
  })

  it('leaves the store past due when the plan it moves to costs money and nothing pays for it', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big)
    await products(t.storeA1, 2)
    expect(await nextDate(t.storeA1, plans.paid)).toMatchObject({ ok: true })
    clock = later(11)
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await subOf(t.storeA1)).toMatchObject({ plan_id: plans.paid, status: 'past_due', amount: 50_000 })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.paid, status: 'past_due' })
    expect(await paused(t.storeA1)).toBe(1)
  })
})

describe('a partner’s change made now on a store with a change scheduled', () => {
  it('takes the new plan and calls the Owner’s scheduled change off, its billing period too', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big)
    await products(t.storeA1, 1)
    await db.sql`update store_subscription set next_plan_id = ${plans.paid}, next_plan_version = 1, next_interval = 'year', change_at = ${later(5)} where store_id = ${t.storeA1}`
    expect(await actions().changeStorePlan(t.storeA1, { planId: plans.small, when: 'now', reason: 'Plan review' })).toMatchObject({ ok: true })
    expect(await db.sql`select plan_id, next_plan_id, next_plan_version, next_interval, change_at from store_subscription where store_id = ${t.storeA1}`).toEqual([
      { plan_id: plans.small, next_plan_id: null, next_plan_version: null, next_interval: null, change_at: null },
    ])
    expect(await storeOf(t.storeA1)).toMatchObject({ plan_id: plans.small })
  })
})

describe('a store paid by a subscription (SAAS §7.4)', () => {
  it('refuses the Next billing date with PAID_BY_SUBSCRIPTION, for Razorpay and Stripe alike', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big, { amount: 1000, razorpay: 'sub_rzp0001' })
    expect(await nextDate(t.storeA1, plans.small)).toEqual({ ok: false, reason: 'PAID_BY_SUBSCRIPTION' })
    await subscribe(t.storeA1, t.partnerA, plans.big, { amount: 1000, stripe: 'sub_Stripe01' })
    expect(await nextDate(t.storeA1, plans.small)).toEqual({ ok: false, reason: 'PAID_BY_SUBSCRIPTION' })
    expect(await subOf(t.storeA1)).toMatchObject({ next_plan_id: null })
  })

  it('is never moved by the step, even with a move due', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big, { amount: 1000, razorpay: 'sub_rzp0001' })
    await db.sql`update store_subscription set next_plan_id = ${plans.small}, next_plan_version = 1, change_at = ${later(-1)} where store_id = ${t.storeA1}`
    expect(await run()).toEqual({ applied: 0, failed: 0 })
    expect(await subOf(t.storeA1)).toMatchObject({ plan_id: plans.big, next_plan_id: plans.small })
  })
})

describe('a plan edit applied to everyone at renewal', () => {
  it('moves each unpaid store to the new version at its renewal, and leaves a paid one on its plan', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big)
    await subscribe(t.storeA2, t.partnerA, plans.big, { amount: 1000, razorpay: 'sub_rzp0002' })
    await products(t.storeA1, 5)
    // Version 2 of Big holds 4 products.
    await db.sql`insert into plan_version (plan_id, partner_id, version, trial_days) values (${plans.big}, ${t.partnerA}, 2, 0)`
    await db.sql`insert into plan_price (plan_id, partner_id, version, currency, monthly_amount) values (${plans.big}, ${t.partnerA}, 2, 'INR', 0)`
    await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) values (${plans.big}, ${t.partnerA}, 2, 'products', 4)`
    await db.sql`update plan set version = 2 where id = ${plans.big}`
    const scope = { caller: { kind: 'partner-user' as const, partnerUserId: 'pu' }, partnerId: t.partnerA }
    const moved = await withScope(db.sql, scope, (tx) => scheduleSubscriptionMoves(tx, t.partnerA, plans.big, { planId: plans.big, version: 2 }, { atRenewalAfter: later(1) }))
    expect(moved.map((m) => m.store_id)).toEqual([t.storeA1])

    clock = later(11)
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await db.sql`select plan_version from store_subscription where store_id = ${t.storeA1}`).toEqual([{ plan_version: 2 }])
    expect(await paused(t.storeA1)).toBe(1)
    expect(await subOf(t.storeA2)).toMatchObject({ plan_id: plans.big, next_plan_id: null })
    await db.sql`update plan set version = 1 where id = ${plans.big}`
  })
})

describe('retiring a plan with a move date', () => {
  it('moves its unpaid stores on the date, counts the paid ones left on it, and never touches another partner’s store', async () => {
    plans.retiring = await plan(t.partnerA, 'Retiring', 0, 10)
    await subscribe(t.storeA1, t.partnerA, plans.retiring)
    await subscribe(t.storeA2, t.partnerA, plans.retiring, { amount: 1000, stripe: 'sub_Stripe02' })
    await subscribe(t.storeB1, t.partnerB, plans.other)
    await products(t.storeA1, 4)
    const on = new Date(Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth() + 1, 1))
    expect(await plansOf().retirePlan(plans.retiring, { keep: false, moveTo: plans.small, on: on.toISOString() })).toEqual({ ok: true, id: plans.retiring, leftOnPlan: 1 })
    expect(await subOf(t.storeA2)).toMatchObject({ next_plan_id: null })
    expect(await subOf(t.storeB1)).toMatchObject({ plan_id: plans.other, next_plan_id: null })

    clock = new Date(on.getTime() + 60_000)
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.small, status: 'active' })
    expect(await paused(t.storeA1)).toBe(2)
    expect(await storeOf(t.storeA2)).toMatchObject({ plan_id: plans.retiring })
    expect(await storeOf(t.storeB1)).toMatchObject({ plan_id: plans.other })
    expect(await moveEntries(t.storeB1)).toHaveLength(0)
  })
})

describe('a trial with a move scheduled for its end (SAAS §4.2)', () => {
  beforeAll(async () => {
    plans.free = await plan(t.partnerA, 'Free', 0, 1)
  })

  it('gets the scheduled plan, not the free plan', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big, { status: 'trial', ends: later(5) })
    await products(t.storeA1, 3)
    expect(await nextDate(t.storeA1, plans.small)).toMatchObject({ ok: true })
    clock = later(6)
    // The trial step leaves it to the move, whichever runs first.
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 0, failed: 0 })
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await subOf(t.storeA1)).toMatchObject({ plan_id: plans.small, status: 'active' })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.small, status: 'active' })
    expect(await paused(t.storeA1)).toBe(1)
  })

  it('keeps its plan until its end when the move is dated earlier, then takes the move', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big, { status: 'trial', ends: later(5) })
    await db.sql`update store_subscription set next_plan_id = ${plans.small}, next_plan_version = 1, change_at = ${later(-1)} where store_id = ${t.storeA1}`
    expect(await run()).toEqual({ applied: 0, failed: 0 })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.big, status: 'trial' })
    clock = later(6)
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 0, failed: 0 })
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.small, status: 'active' })
  })

  it('ends first when the move is dated after its end, even when the cron reaches both late', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big, { status: 'trial', ends: later(5) })
    await db.sql`update store_subscription set next_plan_id = ${plans.small}, next_plan_version = 1, change_at = ${later(6)} where store_id = ${t.storeA1}`
    clock = later(7)
    expect(await run()).toEqual({ applied: 0, failed: 0 })
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 1, failed: 0 })
    expect(await storeOf(t.storeA1)).toMatchObject({ status: 'active' })
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.small, status: 'active' })
  })

  it('is past due when the scheduled plan costs money and nothing pays for it', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big, { status: 'trial', ends: later(5) })
    expect(await nextDate(t.storeA1, plans.paid)).toMatchObject({ ok: true })
    clock = later(6)
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await subOf(t.storeA1)).toMatchObject({ plan_id: plans.paid, status: 'past_due' })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.paid, status: 'past_due' })
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 0, failed: 0 })
  })
})

describe('a trial whose scheduled move cannot apply', () => {
  it('still ends at its end, to the free plan, once the move has failed', async () => {
    // A plan with no price in the store's currency: the move fails every time.
    const unpriced = await one(db.sql`insert into plan (partner_id, name, status) values (${t.partnerA}, 'Unpriced', 'live') returning id`)
    await subscribe(t.storeA1, t.partnerA, plans.big, { status: 'trial', ends: later(5) })
    await db.sql`update store_subscription set next_plan_id = ${unpriced}, next_plan_version = 1, change_at = ${later(5)} where store_id = ${t.storeA1}`
    clock = later(6)
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 0, failed: 0 })
    expect(await run()).toEqual({ applied: 0, failed: 1 })
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 1, failed: 0 })
    expect(await storeOf(t.storeA1)).toMatchObject({ status: 'active' })
    expect(await subOf(t.storeA1)).toMatchObject({ next_plan_id: null })
    expect(await run()).toEqual({ applied: 0, failed: 0 })
  })
})

describe('a failed move the partner schedules again', () => {
  it('forgets the failure, so the new move still takes the free plan’s place at the trial’s end', async () => {
    const unpriced = await one(db.sql`insert into plan (partner_id, name, status) values (${t.partnerA}, 'Unpriced again', 'live') returning id`)
    await subscribe(t.storeA1, t.partnerA, plans.big, { status: 'trial', ends: later(5) })
    await db.sql`update store_subscription set next_plan_id = ${unpriced}, next_plan_version = 1, change_at = ${later(-1)}, move_failed_at = ${later(-1)} where store_id = ${t.storeA1}`
    expect(await nextDate(t.storeA1, plans.small)).toMatchObject({ ok: true })
    expect(await db.sql`select move_failed_at from store_subscription where store_id = ${t.storeA1}`).toEqual([{ move_failed_at: null }])
    clock = later(6)
    expect(await endTrials(db.sql, activityLog, clock)).toEqual({ ended: 0, failed: 0 })
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await storeOf(t.storeA1)).toEqual({ plan_id: plans.small, status: 'active' })
  })

  it('forgets it for a bulk move too', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big)
    await db.sql`update store_subscription set move_failed_at = ${later(-1)} where store_id = ${t.storeA1}`
    const scope = { caller: { kind: 'partner-user' as const, partnerUserId: 'pu' }, partnerId: t.partnerA }
    await withScope(db.sql, scope, (tx) => scheduleSubscriptionMoves(tx, t.partnerA, plans.big, { planId: plans.small, version: 1 }, { on: later(1) }))
    expect(await db.sql`select next_plan_id, move_failed_at from store_subscription where store_id = ${t.storeA1}`).toEqual([{ next_plan_id: plans.small, move_failed_at: null }])
  })
})

describe('a move that fails', () => {
  it('goes behind the others, never holding them up, and is applied once it can be', async () => {
    await subscribe(t.storeA1, t.partnerA, plans.big)
    await subscribe(t.storeB1, t.partnerB, plans.other)
    await db.sql`update store_subscription set next_plan_id = ${plans.small}, next_plan_version = 1, change_at = ${later(-2)} where store_id = ${t.storeA1}`
    // B1 is due first; its move fails until the trigger goes.
    const theirs = await plan(t.partnerB, 'Theirs too', 0, 5)
    await db.sql`update store_subscription set next_plan_id = ${theirs}, next_plan_version = 1, change_at = ${later(-3)} where store_id = ${t.storeB1}`
    await db.sql.unsafe(`create function fail_move() returns trigger language plpgsql as $$ begin raise exception 'failing store'; end $$`)
    await db.sql.unsafe(`create trigger fail_move before update on store_subscription for each row when (new.store_id = '${t.storeB1}' and new.plan_id is distinct from old.plan_id) execute function fail_move()`)
    try {
      expect(await applyDueMoves(db.sql, activityLog, clock, 1)).toEqual({ applied: 0, failed: 1 })
      expect(await applyDueMoves(db.sql, activityLog, clock, 1)).toEqual({ applied: 1, failed: 0 })
      expect(await storeOf(t.storeA1)).toMatchObject({ plan_id: plans.small })
    } finally {
      await db.sql.unsafe('drop trigger fail_move on store_subscription; drop function fail_move()')
    }
    expect(await run()).toEqual({ applied: 1, failed: 0 })
    expect(await storeOf(t.storeB1)).toMatchObject({ plan_id: theirs })
    expect(await db.sql`select move_failed_at from store_subscription where store_id = ${t.storeB1}`).toEqual([{ move_failed_at: null }])
  })
})
