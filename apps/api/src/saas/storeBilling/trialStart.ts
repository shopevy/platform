import { bookAfterTrial, type BillingSubscriptionRow, type PlanMove } from '#db/scoped/storeBilling'
import type { ScopedSql } from '#db/scoped/index'
import type { BillingProvider } from '#db/scoped/razorpayBilling'
import { selectStoreForUpdate, updateStoreStatus } from '#db/scoped/stores'
import { reopenTrial, trialLapsed } from '#saas/stores/index'

// A plan paid for in the trial starts, and is first charged, when the trial ends (SAAS §7.4, #1862).

const hourMs = 3_600_000
/** The soonest a provider takes a first charge: Razorpay needs a start still ahead when approved, Stripe 48 hours. */
const leadMs: Record<BillingProvider, number> = { razorpay: hourMs, stripe: 49 * hourMs }

/** On trial with a subscription waiting to charge at its end. */
export const paidInTrial = (sub: BillingSubscriptionRow): boolean => sub.status === 'trial' && (sub.razorpay_subscription_id !== null || sub.stripe_subscription_id !== null)

/** Its trial is over and the provider is charging for the plan picked, or just has: that settles before anything else changes. */
export const firstChargeDue = (sub: BillingSubscriptionRow, now: Date): boolean => paidInTrial(sub) && sub.trial_ends_at !== null && sub.trial_ends_at <= now

/** When a plan picked now is first charged; null when that is today. A trial ending sooner than the provider takes runs on until then. */
export const firstChargeAt = (sub: BillingSubscriptionRow, provider: BillingProvider, now: Date): Date | null => {
  if (sub.billing_mode !== 'own' || sub.status !== 'trial' || !sub.trial_ends_at || sub.trial_ends_at <= now) return null
  // A pick changed on a Stripe subscription keeps that subscription's own trial end.
  if (provider === 'stripe' && paidInTrial(sub)) return sub.trial_ends_at
  return new Date(Math.max(sub.trial_ends_at.getTime(), now.getTime() + leadMs[provider]))
}

/** The pick waits for the trial's end; a trial that lapsed while it was being paid for is on again until then. */
export const bookTrial = async (tx: ScopedSql, storeId: string, move: PlanMove & { at: Date; stripeSubscriptionId: string | null }): Promise<void> => {
  const store = await selectStoreForUpdate(tx, storeId)
  if (store && trialLapsed(store)) await reopenTrial(tx, store, move.at)
  await bookAfterTrial(tx, storeId, move)
}

/** A store suspended in its trial that has since paid: restoring it makes it active, not on trial again. */
export const paidWhileSuspended = async (tx: ScopedSql, storeId: string): Promise<void> => {
  const store = await selectStoreForUpdate(tx, storeId)
  if (store?.status === 'suspended' && store.suspended_previous_status === 'trial') await updateStoreStatus(tx, storeId, { status: 'suspended', suspendedPreviousStatus: 'active' })
}
