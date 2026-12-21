import type { AmountKey } from './plans'
import type { Keyset } from '#core/cursor'
import { pageLimit, type ScopedSql } from './index'

// The store account tables of migrations/0014 (DATA-MODEL.md §7.9, §2.4).

export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'cancelled'

export interface SubscriptionRow {
  store_id: string
  partner_id: string
  plan_id: string
  plan_version: number
  status: SubscriptionStatus
  interval: 'month' | 'year'
  currency: string
  amount: number
  period_start: Date
  period_end: Date
  trial_ends_at: Date | null
  next_plan_id: string | null
  next_plan_version: number | null
  change_at: Date | null
  payment_method_last4: string | null
}

export type NewSubscription = Pick<SubscriptionRow, 'store_id' | 'partner_id' | 'plan_id' | 'plan_version' | 'status' | 'interval' | 'currency' | 'amount' | 'period_start' | 'period_end' | 'trial_ends_at' | 'payment_method_last4'>

export const insertSubscription = async (tx: ScopedSql, s: NewSubscription): Promise<void> => {
  await tx`insert into store_subscription ${tx(s, 'store_id', 'partner_id', 'plan_id', 'plan_version', 'status', 'interval', 'currency', 'amount', 'period_start', 'period_end', 'trial_ends_at', 'payment_method_last4')}`
}

export interface NewOverride {
  storeId: string
  key: AmountKey
  amount: number
  duration: 'month' | 'always'
  month: Date | null
  reason: string
  by: { kind: 'partner_user' | 'staff'; label: string }
  at: Date
}

export const insertLimitOverride = async (tx: ScopedSql, o: NewOverride): Promise<string> => {
  const [row] = await tx<{ id: string }[]>`
    insert into store_limit_override (store_id, key, amount, duration, month, reason, created_by_kind, created_by_label, created_at)
    values (${o.storeId}, ${o.key}, ${o.amount}, ${o.duration}, ${o.month}, ${o.reason}, ${o.by.kind}, ${o.by.label}, ${o.at})
    returning id
  `
  if (!row) throw new Error('store_limit_override: the insert returned no row')
  return row.id
}

/** Removes an active override of the store once; false when there is none to remove. */
export const removeLimitOverride = async (tx: ScopedSql, storeId: string, id: string, byLabel: string, at: Date): Promise<OverrideRow | null> =>
  (
    await tx<OverrideRow[]>`
      update store_limit_override set removed_at = ${at}, removed_by_label = ${byLabel}
      where id = ${id} and store_id = ${storeId} and removed_at is null
      returning id, key, amount, duration, month, reason, created_by_label, created_at
    `
  )[0] ?? null

/** `paid_by_subscription`: a Razorpay or Stripe subscription charges for the plan, so only its provider moves it (SAAS §7.4). */
export const selectSubscriptionForUpdate = async (tx: ScopedSql, storeId: string): Promise<(SubscriptionRow & { paid_by_subscription: boolean }) | null> =>
  (
    await tx<(SubscriptionRow & { paid_by_subscription: boolean })[]>`
      select store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end, trial_ends_at,
             next_plan_id, next_plan_version, change_at, payment_method_last4, paid_by_subscription
      from store_subscription where store_id = ${storeId} for update
    `
  )[0] ?? null

/** Moves the store to the Live plan's current version at its price (0018's function); the proration adds up for billing. */
export const moveSubscriptionNow = async (tx: ScopedSql, storeId: string, planId: string, proration: number, at: Date): Promise<void> => {
  await tx`select partner_move_subscription(${storeId}, ${planId}, ${proration}, ${at})`
}

/** The move happens at `changeAt` (SAAS §6.3); billing (#201) applies it there. */
export const scheduleSubscriptionMove = async (tx: ScopedSql, storeId: string, planId: string, version: number, changeAt: Date): Promise<void> => {
  await tx`update store_subscription set next_plan_id = ${planId}, next_plan_version = ${version}, change_at = ${changeAt}, move_failed_at = null where store_id = ${storeId}`
}

/** Whether a trial's plan is paid for: its provider charges on the trial's end, so nothing else moves it (SAAS §7.4). */
export const selectTrialPaid = async (tx: ScopedSql, storeId: string): Promise<boolean> =>
  (await tx`select 1 from store_subscription where store_id = ${storeId} and status = 'trial' and paid_by_subscription`).length === 1

/** A plan change scheduled for the trial's end moves with it. */
export const extendSubscriptionTrial = async (tx: ScopedSql, storeId: string, endsAt: Date): Promise<void> => {
  await tx`
    update store_subscription set trial_ends_at = ${endsAt}, change_at = case when change_at = trial_ends_at then ${endsAt} else change_at end
    where store_id = ${storeId} and status = 'trial'
  `
}

// A trial that ran out with no plan: past due, still holding its trial end, never one a payment provider holds.
const lapsedSubscription = (tx: ScopedSql) =>
  tx`sub.status = 'past_due' and sub.trial_ends_at is not null and sub.stripe_subscription_id is null and sub.razorpay_subscription_id is null`

/** A store `s` whose trial became a paid plan, from its subscription `sub`: charged by its provider, or active on a paid plan its partner bills by hand. */
export const becamePaid = (tx: ScopedSql) =>
  tx`s.status in ('active', 'past_due', 'suspended') and sub.status <> 'trial' and sub.trial_ends_at is null and sub.amount > 0 and (sub.status = 'active' or sub.paid_by_subscription)`

/** Whether Extend trial may reopen the store's trial: the same facts reopenSubscriptionTrial checks. Platform scope only. */
export const selectTrialLapsed = async (tx: ScopedSql, storeId: string): Promise<boolean> =>
  (await tx`select 1 from store_subscription sub where sub.store_id = ${storeId} and ${lapsedSubscription(tx)}`).length === 1

/** A lapsed trial's subscription goes back on trial; false when it isn't lapsed. */
export const reopenSubscriptionTrial = async (tx: ScopedSql, storeId: string, endsAt: Date): Promise<boolean> =>
  (
    await tx`
      update store_subscription sub set status = 'trial', trial_ends_at = ${endsAt}, trial_end_failed_at = null,
        change_at = case when sub.change_at = sub.trial_ends_at then ${endsAt} else sub.change_at end
      where sub.store_id = ${storeId} and ${lapsedSubscription(tx)}
      returning sub.store_id
    `
  ).length === 1

export const insertTrialExtension = async (tx: ScopedSql, e: { storeId: string; days: number; endsAt: Date; reason: string; by: NewOverride['by']; at: Date }): Promise<void> => {
  await tx`
    insert into store_trial_extension (store_id, days, ends_at, reason, created_by_kind, created_by_label, created_at)
    values (${e.storeId}, ${e.days}, ${e.endsAt}, ${e.reason}, ${e.by.kind}, ${e.by.label}, ${e.at})
  `
}

/** Written where the work happens (the engine, the meters); one row per store and key. */
export const setUsage = async (tx: ScopedSql, storeId: string, key: AmountKey, used: number, periodStart: Date | null, at: Date): Promise<void> => {
  await tx`
    insert into store_usage (store_id, key, used, period_start, updated_at) values (${storeId}, ${key}, ${used}, ${periodStart}, ${at})
    on conflict (store_id, key) do update set used = excluded.used, period_start = excluded.period_start, updated_at = excluded.updated_at
  `
}

/** Whether one more fits this period's allowance, without taking it (`reserveUsage` takes it). */
export const hasUsageLeft = async (tx: ScopedSql, storeId: string, key: AmountKey, periodStart: Date, allowed: number): Promise<boolean> => {
  if (allowed <= 0) return false
  const month = periodStart.toISOString().slice(0, 10)
  const [row] = await tx<{ used: number }[]>`select used from store_usage where store_id = ${storeId} and key = ${key} and period_start = ${month}::date`
  return (row?.used ?? 0) < allowed
}

/** A monthly meter moved by `n` atomically; a row from an earlier month starts again (SAAS §6.2). */
export const addUsage = async (tx: ScopedSql, storeId: string, key: AmountKey, n: number, periodStart: Date, at: Date): Promise<void> => {
  await tx`
    insert into store_usage (store_id, key, used, period_start, updated_at) values (${storeId}, ${key}, ${n}, ${periodStart.toISOString().slice(0, 10)}::date, ${at})
    on conflict (store_id, key) do update set
      used = case when store_usage.period_start = excluded.period_start then store_usage.used + excluded.used else excluded.used end,
      period_start = excluded.period_start, updated_at = excluded.updated_at
  `
}

/** A monthly meter's count in the month starting `periodStart`; 0 when it has counted nothing since. */
export const usedThisPeriod = async (tx: ScopedSql, storeId: string, key: AmountKey, periodStart: Date): Promise<number> =>
  (await tx<{ used: number }[]>`select used from store_usage where store_id = ${storeId} and key = ${key} and period_start = ${periodStart.toISOString().slice(0, 10)}::date`)[0]?.used ?? 0

/** One unit of a monthly allowance taken in one statement while fewer than `allowed` are used; false when none is left. */
export const reserveUsage = async (tx: ScopedSql, storeId: string, key: AmountKey, periodStart: Date, allowed: number, at: Date): Promise<boolean> => {
  if (allowed <= 0) return false
  const month = periodStart.toISOString().slice(0, 10)
  const taken = await tx`
    insert into store_usage (store_id, key, used, period_start, updated_at) values (${storeId}, ${key}, 1, ${month}::date, ${at})
    on conflict (store_id, key) do update set
      used = case when store_usage.period_start = excluded.period_start then store_usage.used + 1 else 1 end,
      period_start = excluded.period_start, updated_at = excluded.updated_at
    where store_usage.period_start is distinct from excluded.period_start or store_usage.used < ${allowed}
    returning used
  `
  return taken.count === 1
}

/** Gives back a unit `reserveUsage` took this period; an update, since an insert's negative row fails `used >= 0` first. */
export const releaseUsage = async (tx: ScopedSql, storeId: string, key: AmountKey, periodStart: Date, at: Date): Promise<void> => {
  await tx`update store_usage set used = used - 1, updated_at = ${at} where store_id = ${storeId} and key = ${key} and period_start = ${periodStart.toISOString().slice(0, 10)}::date and used > 0`
}

export interface StoreAccount {
  subscription: SubscriptionRow | null
  usage: { key: AmountKey; used: number; period_start: Date | null }[]
}

/** One store's subscription and usage, for a scope that reaches the store; empty otherwise. */
export const selectStoreAccount = async (tx: ScopedSql, storeId: string): Promise<StoreAccount> => {
  const [subscription] = await tx<SubscriptionRow[]>`
    select store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end, trial_ends_at,
           next_plan_id, next_plan_version, change_at, payment_method_last4
    from store_subscription where store_id = ${storeId}
  `
  const usage = await tx<StoreAccount['usage']>`select key, used, period_start from store_usage where store_id = ${storeId} order by key`
  return { subscription: subscription ?? null, usage }
}

export interface OverrideRow {
  id: string
  key: AmountKey
  amount: number
  duration: 'month' | 'always'
  month: Date | null
  reason: string
  created_by_label: string
  created_at: Date
}

// The partner's and staff's view, with why and who: a merchant is not granted those columns
// (0014), and its own read comes with the Store API. Newest first, a keyset page at a time.
export const selectOverrides = (tx: ScopedSql, storeId: string, after: Keyset | undefined, limit: number): Promise<OverrideRow[]> =>
  tx<OverrideRow[]>`
    select id, key, amount, duration, month, reason, created_by_label, created_at from store_limit_override
    where store_id = ${storeId} and removed_at is null
      ${after ? tx`and (created_at, id) < (${after.occurredAt}, ${after.id})` : tx``}
    order by created_at desc, id desc limit ${pageLimit(limit)}
  `

export interface TrialExtensionRow {
  id: string
  days: number
  ends_at: Date
  reason: string
  created_by_label: string
  created_at: Date
}

export const selectTrialExtensions = (tx: ScopedSql, storeId: string, after: Keyset | undefined, limit: number): Promise<TrialExtensionRow[]> =>
  tx<TrialExtensionRow[]>`
    select id, days, ends_at, reason, created_by_label, created_at from store_trial_extension
    where store_id = ${storeId}
      ${after ? tx`and (created_at, id) < (${after.occurredAt}, ${after.id})` : tx``}
    order by created_at desc, id desc limit ${pageLimit(limit)}
  `
