import type postgres from 'postgres'
import type { ActivityEntry } from '#auth/activity'
import { PaymentRefused, PaymentUnavailable } from '#core/payments'
import { withSystemScope } from '#db/scoped/index'
import { insertOutboxMany } from '#db/scoped/outbox'
import { forgetProviderSubscription, selectPlanProvider, selectStoresOnProvider } from '#db/scoped/planProviders'
import type { BillingProvider } from '#db/scoped/razorpayBilling'
import { selectBillingSubscription, type BillingSubscriptionRow } from '#db/scoped/storeBilling'
import { StripeRefused, StripeUnavailable } from '#integrations/stripe/index'
import { queueSideEffect } from '#saas/outbox/index'
import { openGateway, type PlanBillingDeps } from './razorpay'
import { onPartnerStripe, openStripeGateway } from './stripe'

// A partner moving a currency to the other provider (SAAS §7.6): each store there still on the old one has that
// subscription cancelled at its period's end and forgotten, and its Owners are asked to pay again on the new one.

/** The job kind that queues one move per store in a currency (payload: the currency and when it was switched). */
export const switchProviderKind = 'plan.provider_switch'
/** The job kind that moves one store (payload: the store and the switch it follows). */
export const moveProviderKind = 'plan.provider_move'

const providerMovedAudit = 'billing.provider_moved'

/** Every store of the partner in the currency still on the provider it no longer takes it through, one job each. */
export const queueProviderMoves = (sql: postgres.Sql, partnerId: string, currency: string, at: string): Promise<number> =>
  withSystemScope(sql, async (tx) => {
    const chosen = await selectPlanProvider(tx, partnerId, currency)
    const rows = await selectStoresOnProvider(tx, partnerId, currency, chosen === 'stripe' ? 'razorpay' : 'stripe')
    await insertOutboxMany(tx, rows.map((r) => ({ kind: moveProviderKind, idempotencyKey: `${currency}:${at}`, payload: { storeId: r.store_id, at }, partnerId, storeId: r.store_id })))
    return rows.length
  })

/** Thrown while the old subscription can't be shown to be ending: the relay tries the move again later. */
class ProviderMoveRetry extends Error {}

const razorpayEnded = new Set(['cancelled', 'completed', 'expired'])
const stripeEnded = new Set(['canceled', 'incomplete_expired'])

/** Ends the subscription where it runs now. Only a subscription shown to be ending counts: anything else retries, never forgets a live one. */
const endAtProvider = async (deps: PlanBillingDeps, sub: BillingSubscriptionRow, from: BillingProvider): Promise<void> => {
  if (from === 'razorpay') {
    if (!sub.razorpay_subscription_id || !sub.razorpay_mode) return
    const gateway = await openGateway(deps, sub.partner_id, sub.razorpay_mode)
    if (!gateway) throw new ProviderMoveRetry('razorpay keys unavailable')
    const id = sub.razorpay_subscription_id
    try {
      await deps.api.cancelAtCycleEnd(gateway.keys, id)
    } catch (error) {
      if (error instanceof PaymentUnavailable) throw new ProviderMoveRetry('razorpay unavailable')
      if (!(error instanceof PaymentRefused)) throw error
      const current = await deps.api.subscription(gateway.keys, id).catch(() => null)
      // Not charged yet, approved (a trial's pick, say) or not: no period to keep, so it ends now rather than holding the move for good.
      if (current?.status === 'created' || current?.status === 'authenticated') await deps.api.cancelNow(gateway.keys, id).catch(() => Promise.reject(new ProviderMoveRetry('razorpay refused the cancel')))
      else if (!current || !razorpayEnded.has(current.status)) throw new ProviderMoveRetry('razorpay refused the cancel')
    }
    return
  }
  if (!onPartnerStripe(sub)) return
  const gateway = await openStripeGateway(deps, sub.partner_id, sub.stripe_mode)
  if (!gateway) throw new ProviderMoveRetry('stripe keys unavailable')
  const id = sub.stripe_subscription_id
  try {
    const current = await gateway.api.subscription(id)
    if (stripeEnded.has(current.status)) return
    if (current.schedule) await gateway.api.releaseSchedule(current.schedule)
    await gateway.api.cancelAtPeriodEnd(current.id, `provider-move:${sub.store_id}:${sub.billing_revision}`)
  } catch (error) {
    if (error instanceof StripeUnavailable) throw new ProviderMoveRetry('stripe unavailable')
    if (!(error instanceof StripeRefused)) throw error
    const current = await gateway.api.subscription(id).catch(() => null)
    if (!current || !(stripeEnded.has(current.status) || current.cancel_at_period_end)) throw new ProviderMoveRetry(`stripe refused: ${error.code}`)
  }
}

const runningOn = (sub: BillingSubscriptionRow, provider: BillingProvider) => (provider === 'razorpay' ? sub.razorpay_subscription_id : onPartnerStripe(sub) ? sub.stripe_subscription_id : null)

const movedEntry = (sub: BillingSubscriptionRow, from: BillingProvider, to: BillingProvider): ActivityEntry => ({
  category: 'system',
  action: providerMovedAudit,
  result: 'success',
  actorKind: 'job',
  actorId: null,
  actorLabel: null,
  partnerId: sub.partner_id,
  storeId: sub.store_id,
  target: { type: 'store', id: sub.store_id, label: sub.store_name },
  reason: 'partner_changed_provider',
  changes: [{ field: 'provider', before: from, after: to }],
  api: 'system',
  visibility: 'store',
  requestId: null,
  ip: null,
  userAgent: null,
})

/** One store onto the provider its partner now takes its currency through; 'none' when it is there already. */
export const moveToChosenProvider = async (deps: PlanBillingDeps, storeId: string): Promise<'moved' | 'none'> => {
  const sub = await withSystemScope(deps.sql, (tx) => selectBillingSubscription(tx, storeId))
  if (!sub || sub.billing_mode !== 'own') return 'none'
  const to = await withSystemScope(deps.sql, (tx) => selectPlanProvider(tx, sub.partner_id, sub.currency))
  const from: BillingProvider = to === 'stripe' ? 'razorpay' : 'stripe'
  const running = runningOn(sub, from)
  if (!running) return 'none'
  await endAtProvider(deps, sub, from)
  return withSystemScope(deps.sql, async (tx) => {
    const now = await selectBillingSubscription(tx, storeId, true)
    // A payment that settled meanwhile on the same subscription is still this move's to forget, never a newer one.
    if (!now || runningOn(now, from) !== running) return 'none'
    await forgetProviderSubscription(tx, storeId, from)
    await deps.activity.record(tx, movedEntry(now, from, to))
    await queueSideEffect(tx, { kind: 'email', idempotencyKey: `plan-provider-moved:${storeId}:${running}`, payload: { template: 'plan-provider-moved', storeId, provider: to, until: now.period_end.toISOString() }, partnerId: now.partner_id, storeId })
    return 'moved'
  })
}
