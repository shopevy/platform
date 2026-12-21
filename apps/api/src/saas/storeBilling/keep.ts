import type postgres from 'postgres'
import type { ActivityEntry, ActivityLog } from '#auth/activity'
import { withSystemScope, type ScopedSql } from '#db/scoped/index'
import { selectStoreEntitlement } from '#db/scoped/entitlements'
import { UNLIMITED } from '#db/scoped/planKeys'
import { selectStoreForUpdate } from '#db/scoped/stores'
import { applyPlan, applyProductKeep, keepPartnerMove, markTrialEndFailed, markTrialUnpaid, saveKeepPicks, selectBillingSubscription, selectEndedTrials, selectFreePlan } from '#db/scoped/storeBilling'
import { selectCurrentVersions } from '#db/scoped/partnerPlans'
import { applyPeopleKeep, keepAreas, saveKeepPeoplePicks, selectKeepPeoplePicks, type KeepArea } from '#db/scoped/keepPeople'
import { keepFeaturesWithinPlan } from './features'
import { applyGroupOfferPause, applySellingKeep, planKeyOf, saveKeepSellingPicks, selectKeepSellingPicks, sellingAreas, type SellingArea } from '#db/scoped/keepSelling'
import { endRiderSessions } from '#db/scoped/riders'
import { deleteRiderDevices } from '#db/scoped/pushDevices'
import { releaseRiderDeliveries } from '#engine/modules/ownDelivery/index'
import { transitionStore } from '#saas/stores/index'
import { addInterval } from './quote'
import { paidInTrial } from './trialStart'

// Choose what to keep (SAAS §6.2, PortalKeep): a plan whose product, people, live offer, currency or language limit is below what the
// store has pauses the rest, never deletes it, the Owner's picks first; an upgrade brings it back. Trials that end without a plan move to the
// partner's free plan this way, or, where it has none, to past due (FIRST-RELEASE §3.3).

/** The product limit of the plan the store is on now, with its overrides; null when the plan sets none, which pauses nothing. */
export const productLimitOf = async (tx: ScopedSql, storeId: string, at: Date): Promise<number | null> => {
  const { amount } = await selectStoreEntitlement(tx, storeId, 'products', at)
  return amount === null ? null : Math.min(amount, UNLIMITED)
}

/** The `Billing` job's entry, for what a plan does by itself (LOGGING §3). */
export const billingJob = (partnerId: string, storeId: string) =>
  ({ category: 'system', result: 'success', actorKind: 'job', actorId: null, actorLabel: 'Billing', partnerId, storeId, api: null, visibility: 'store', requestId: null, ip: null, userAgent: null }) as const

/** A people area's limit on the plan the store is on now; a plan that sets none holds everyone. */
export const peopleLimitOf = async (tx: ScopedSql, storeId: string, area: KeepArea, at: Date): Promise<number> => {
  // A plan without suppliers at all pauses every one (#1843).
  if (area === 'suppliers' && (await selectStoreEntitlement(tx, storeId, 'suppliers_enabled', at)).enabled !== true) return 0
  const { amount } = await selectStoreEntitlement(tx, storeId, area, at)
  return Math.min(amount ?? UNLIMITED, UNLIMITED)
}

const peopleAudit = {
  staff: { type: 'member', paused: 'member.plan_paused', back: 'member.plan_restored' },
  suppliers: { type: 'supplier', paused: 'supplier.plan_paused', back: 'supplier.plan_restored' },
  riders: { type: 'rider', paused: 'rider.plan_paused', back: 'rider.plan_restored' },
} as const

const keepPeopleIn = async (tx: ScopedSql, activity: ActivityLog, sub: { partner_id: string; plan_name: string }, storeId: string, area: KeepArea, picks: readonly string[], at: Date): Promise<void> => {
  const changes = await applyPeopleKeep(tx, area, storeId, picks, await peopleLimitOf(tx, storeId, area, at))
  for (const c of changes) {
    // A paused rider is offline and signed out (DELIVERY §5); a rider on the way is never paused.
    if (area === 'riders' && c.change === 'paused') {
      await releaseRiderDeliveries(tx, { storeId, partnerId: sub.partner_id, activity, now: at }, c.id, 'plan')
      await endRiderSessions(tx, storeId, c.id, at)
      await deleteRiderDevices(tx, storeId, c.id)
    }
    await activity.record(tx, {
      ...billingJob(sub.partner_id, storeId),
      action: peopleAudit[area][c.change],
      target: { type: peopleAudit[area].type, id: c.id, label: c.name },
      reason: sub.plan_name,
    })
  }
  await saveKeepPeoplePicks(tx, area, storeId, null)
}

/** A live offer, currency or language limit on the plan the store is on now; a plan that sets none holds them all. */
export const sellingLimitOf = async (tx: ScopedSql, storeId: string, area: SellingArea, at: Date): Promise<number> => {
  // A plan without offers at all pauses every one (#1843).
  if (area === 'offers' && (await selectStoreEntitlement(tx, storeId, 'offers', at)).enabled !== true) return 0
  const { amount } = await selectStoreEntitlement(tx, storeId, planKeyOf[area], at)
  return Math.min(amount ?? UNLIMITED, UNLIMITED)
}

const sellingAudit = {
  offers: { type: 'offer', paused: 'offer.plan_paused', back: 'offer.plan_restored' },
  currencies: { type: 'currency', paused: 'currency.plan_paused', back: 'currency.plan_restored' },
  languages: { type: 'language', paused: 'language.plan_paused', back: 'language.plan_restored' },
} as const

const keepSellingIn = async (tx: ScopedSql, activity: ActivityLog, sub: { partner_id: string; plan_name: string }, storeId: string, area: SellingArea, picks: readonly string[], at: Date): Promise<void> => {
  const groupOffers = area !== 'offers' || (await selectStoreEntitlement(tx, storeId, 'group_offers', at)).enabled === true
  const changes = await applySellingKeep(tx, area, storeId, picks, await sellingLimitOf(tx, storeId, area, at), at, groupOffers)
  if (!groupOffers) changes.push(...(await applyGroupOfferPause(tx, storeId, at)))
  for (const c of changes) {
    await activity.record(tx, {
      ...billingJob(sub.partner_id, storeId),
      action: sellingAudit[area][c.change],
      target: { type: sellingAudit[area].type, id: c.id, label: c.name },
      reason: sub.plan_name,
    })
  }
  await saveKeepSellingPicks(tx, area, storeId, null)
}

const isSellingArea = (area: string): area is SellingArea => (sellingAreas as readonly string[]).includes(area)

/** The outbox kind that runs `keepWithinPlan` for a store, queued with a partner's plan change so the relay retries it. */
export const planKeepKind = 'plan.keep'

/** Keeps the catalogue, people, live offers, currencies and languages within the plan the store is on now, with the
 * Owner's picks, which it then forgets. */
export const keepWithinPlan = async (tx: ScopedSql, activity: ActivityLog, storeId: string, at: Date): Promise<void> => {
  const sub = await selectBillingSubscription(tx, storeId)
  if (!sub) return
  const limit = await productLimitOf(tx, storeId, at)
  if (limit !== null) await applyProductKeep(tx, storeId, sub.keep_products ?? [], limit, at)
  await saveKeepPicks(tx, storeId, null)
  const picks = await selectKeepPeoplePicks(tx, storeId)
  for (const area of keepAreas) await keepPeopleIn(tx, activity, sub, storeId, area, picks[area], at)
  const selling = await selectKeepSellingPicks(tx, storeId)
  for (const area of sellingAreas) await keepSellingIn(tx, activity, sub, storeId, area, selling[area], at)
  await keepFeaturesWithinPlan(tx, activity, sub, storeId, at)
}

/** One area kept within the plan the store is on now: an Owner's save touches only what they chose (#1841). */
export const keepAreaWithinPlan = async (tx: ScopedSql, activity: ActivityLog, storeId: string, area: KeepArea | SellingArea | 'products', at: Date): Promise<void> => {
  const sub = await selectBillingSubscription(tx, storeId)
  if (!sub) return
  if (isSellingArea(area)) return keepSellingIn(tx, activity, sub, storeId, area, (await selectKeepSellingPicks(tx, storeId))[area], at)
  if (area !== 'products') return keepPeopleIn(tx, activity, sub, storeId, area, (await selectKeepPeoplePicks(tx, storeId))[area], at)
  const limit = await productLimitOf(tx, storeId, at)
  if (limit !== null) await applyProductKeep(tx, storeId, sub.keep_products ?? [], limit, at)
  await saveKeepPicks(tx, storeId, null)
}

const sweepSize = 100

const trialEntry = (store: { id: string; partner_id: string; name: string }, reason: 'free_plan' | 'no_free_plan', changes: NonNullable<ActivityEntry['changes']>): ActivityEntry => ({
  ...billingJob(store.partner_id, store.id),
  action: 'store.trial_ended',
  target: { type: 'store', id: store.id, label: store.name },
  reason,
  changes,
})

const endTrial = async (tx: ScopedSql, activity: ActivityLog, storeId: string, now: Date): Promise<boolean> => {
  const sub = await selectBillingSubscription(tx, storeId, true)
  if (!sub || sub.status !== 'trial' || !sub.trial_ends_at || sub.trial_ends_at > now || paidInTrial(sub)) return false
  // A move due by the trial's end is the move step's, unless it failed (SAAS §4.2).
  if (sub.next_plan_id && sub.change_at && sub.change_at <= sub.trial_ends_at && !sub.move_failed_at) return false
  const store = await selectStoreForUpdate(tx, storeId)
  if (!store || store.status !== 'trial') return false
  const free = await selectFreePlan(tx, sub.partner_id, sub.currency)
  if (free) {
    const version = (await selectCurrentVersions(tx, [free.id])).get(free.id)
    const amount = version?.prices.find((p) => p.currency === sub.currency)?.monthly ?? 0
    await applyPlan(tx, storeId, { planId: free.id, planVersion: free.version, interval: 'month', amount, subscriptionId: null, periodStart: now, periodEnd: addInterval(now, 'month'), activate: true })
    if (sub.next_plan_id && sub.next_plan_version && sub.change_at && sub.change_at > sub.trial_ends_at && !sub.move_failed_at) {
      await keepPartnerMove(tx, storeId, { planId: sub.next_plan_id, version: sub.next_plan_version, interval: sub.next_interval, at: sub.change_at })
    }
    await transitionStore(tx, store, { to: 'active' }, now)
    await keepWithinPlan(tx, activity, storeId, now)
    await activity.record(tx, trialEntry(store, 'free_plan', [{ field: 'plan', before: sub.plan_id, after: free.id }]))
  } else {
    await markTrialUnpaid(tx, storeId)
    await transitionStore(tx, store, { to: 'past_due' }, now)
    await activity.record(tx, trialEntry(store, 'no_free_plan', [{ field: 'status', before: 'trial', after: 'past_due' }]))
  }
  return true
}

/** The cron's trial step: each trial past its end with no plan chosen moves to the free plan, or is past due without one.
 * Each store is its own transaction; one that fails is counted and goes behind the rest, so it never holds them up. */
export const endTrials = async (sql: postgres.Sql, activity: ActivityLog, now: Date, limit = sweepSize): Promise<{ ended: number; failed: number }> => {
  const due = await withSystemScope(sql, (tx) => selectEndedTrials(tx, now, limit))
  const done = { ended: 0, failed: 0 }
  for (const { store_id: storeId } of due) {
    try {
      if (await withSystemScope(sql, (tx) => endTrial(tx, activity, storeId, now))) done.ended += 1
    } catch {
      done.failed += 1
      // Unmarked, it is tried first again next time; the stores behind it still end now.
      await withSystemScope(sql, (tx) => markTrialEndFailed(tx, storeId, now)).catch(() => undefined)
    }
  }
  return done
}
