import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import type { SecretBox } from '#auth/secretBox'
import type { StoreCaller } from '#auth/storeCaller'
import { euCountries } from '#core/countries'
import { encodeCursor } from '#core/cursor'
import { pageWith, type PageWindow } from '#core/paging'
import { withScope, withSystemScope, type ScopedSql } from '#db/scoped/index'
import { selectStoreEntitlement } from '#db/scoped/entitlements'
import { countStoreProducts } from '#db/scoped/catalog'
import { countStaffSeats } from '#db/scoped/people'
import { countLiveSuppliers } from '#db/scoped/suppliers'
import { selectCurrentVersions } from '#db/scoped/partnerPlans'
import { planValuesOf, UNLIMITED } from '#db/scoped/planKeys'
import { selectStoreAccount } from '#db/scoped/storeAccount'
import { selectPlanProvider } from '#db/scoped/planProviders'
import { billingGatewayMode, hasBillingGateway, selectPlanPrice, type BillingProvider } from '#db/scoped/razorpayBilling'
import { selectStoreForUpdate } from '#db/scoped/stores'
import {
  applyPlan,
  bumpBillingRevision,
  claimBilling,
  clearScheduledChange,
  dropTrialBooking,
  saveKeepPicks,
  selectFreePlan,
  selectKeepSummary,
  selectPlanVersionAmount,
  selectStoreProductIds,
  setCancelAt,
  releaseBilling,
  saveCard,
  saveStripeCustomer,
  scheduleChange,
  selectBillingDetails,
  selectBillingSubscription,
  selectCataloguePlans,
  selectLivePlan,
  selectStoreInvoice,
  selectStoreInvoices,
  upsertBillingDetails,
  type BillingSubscriptionRow,
  type CataloguePlanRow,
} from '#db/scoped/storeBilling'
import { isRazorpayInvoiceUrl, type PlanMethod, type RazorpayBilling } from '#integrations/payments/index'
import { isStripeUrl, StripeRefused, StripeUnavailable, type StoreBillingStripe, type StripeApi, type StripePlanBilling, type StripeSubscription } from '#integrations/stripe/index'
import { taxIdOf } from '#engine/modules/storeInfo/index'
import { transitionStore } from '#saas/stores/index'
import { queueSideEffect } from '#saas/outbox/index'
import { keepAreaWithinPlan, keepWithinPlan } from './keep'
import { dismissPlanNotice as dismissNoticeRow } from '#db/scoped/planNotice'
import { countKeepPeople, keepAreas, saveKeepPeoplePicks, selectKeepPeople, selectKeepPeopleIds, selectKeepPeoplePicks, selectKeptPeople, type KeepArea } from '#db/scoped/keepPeople'
import { countKeepSelling, planKeyOf, saveKeepSellingPicks, selectKeepSelling, selectKeepSellingIds, selectKeepSellingPicks, selectKeptSelling, sellingAreas, type SellingArea } from '#db/scoped/keepSelling'
import { selectPlanDomain, selectSwitchesOnNow, selectVersionSwitchesOn } from '#db/scoped/planFeatures'
import { enforcedSwitches } from './features'
import { addInterval, offeredWays, quoteChange, type CurrentPlan, type Interval, type When } from './quote'
import { cancelBeforeStart, cancelSubscription, confirmSubscription, savedMethodOf, startSubscription, type CheckoutAnswer, type PlanBillingDeps, type PlanChange, type SubscriptionCheckout } from './razorpay'
import { cancelStripeBeforeStart, cardChangedAudit, confirmStripeCardSetup, confirmStripeCheckout, onPartnerStripe, openStripeGateway, startStripeCardSetup, startStripeCheckout } from './stripe'
import { firstChargeAt, firstChargeDue, paidInTrial } from './trialStart'

export { addInterval, offeredWays, quoteChange } from './quote'
export type { Interval, Quote, When } from './quote'
export { applyStoreSubscription, dunningLabel, suspendOverdueStores, suspendAfterDays } from './dunning'
export { endTrials, keepWithinPlan, planKeepKind } from './keep'
export { applyDueMoves } from './moves'
export { domainGraceDays, pauseEndedDomainGrace } from './features'
export { keepAfterPartnerChange, openPlanNotice, planChangeSchema, type PlanChangeMade, type PlanNoticeDto } from './planNotice'
export { createStoreDataExport, storeDataAudit, storeDataParts } from './exportData'
export { followStoreSubscription, planFollowKind, queueRenewalReminders, queueSubscriptionFollows, settleFromRazorpayWebhook } from './razorpay'
export type { PlanBillingDeps } from './razorpay'
export { settleFromStripePlanWebhook } from './stripe'
export { moveProviderKind, moveToChosenProvider, queueProviderMoves, switchProviderKind } from './providerMove'
export { storeInvoiceOf } from './stripeInvoice'

// The store's Billing (FIRST-RELEASE §16, SAAS §7; card #329): the partner's plans, the plan change with its
// proration, the card that pays for the plan, the details on invoices, the invoices and this month's usage. The
// Owner's alone (`billing`); Stripe is called outside any transaction, under the store's billing claim.

export const storeBillingAudit = {
  changePlan: 'billing.plan_changed',
  scheduleChange: 'billing.change_scheduled',
  cancelChange: 'billing.change_cancelled',
  keepProducts: 'billing.products_kept',
  keepStaff: 'billing.staff_kept',
  keepSuppliers: 'billing.suppliers_kept',
  keepRiders: 'billing.riders_kept',
  keepOffers: 'billing.offers_kept',
  keepCurrencies: 'billing.currencies_kept',
  keepLanguages: 'billing.languages_kept',
  cancelStore: 'store.cancelled',
  setPaymentMethod: cardChangedAudit,
  saveBillingDetails: 'billing.details_saved',
  dismissPlanNotice: 'billing.plan_notice_dismissed',
} as const

export type StoreBillingRefusal =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'NOT_CONNECTED'
  | 'PROVIDER_UNAVAILABLE'
  | 'CARD_REFUSED'
  | 'PAYMENT_FAILED'
  | 'BILLED_BY_PARTNER'
  | 'NO_SUBSCRIPTION'
  | 'SAME_PLAN'
  | 'PLAN_NOT_LIVE'
  | 'NOT_PRICED'
  | 'AT_PERIOD_END_ONLY'
  | 'NO_CARD'
  | 'CHANGE_IN_PROGRESS'
  | 'CANCELLED'
  | 'NO_PDF'
  | 'NOTHING_TO_KEEP'
  | 'TOO_MANY'
  | 'READ_ONLY'

export type StoreBillingResult<T> = { ok: true; value: T } | { ok: false; reason: StoreBillingRefusal }

const refused = (reason: StoreBillingRefusal): { ok: false; reason: StoreBillingRefusal } => ({ ok: false, reason })

/** How long a billing claim holds when its holder never lets go: well past Stripe's timeouts on every call it makes. */
const claimMs = 2 * 60_000

const cardToken = z.string().regex(/^pm_[A-Za-z0-9]{6,}$/)
const planChange = z.strictObject({ planId: z.guid(), interval: z.enum(['month', 'year']), when: z.enum(['now', 'period_end']) })

const text = (max: number) => z.string().trim().min(1).max(max)
const detailsInput = z.strictObject({
  legalName: text(200),
  email: z.email().max(254),
  address: z.strictObject({ line1: text(200), line2: text(200).nullish(), city: text(100), region: text(100).nullish(), postal: text(20), country: z.string().regex(/^[A-Z]{2}$/) }),
  taxId: z.string().max(30).nullish(),
})

/**
 * The tax number on invoices (SAAS §7.2: a GSTIN in India, a VAT number in the EU), read as Store info reads it;
 * `false` when it isn't one, or the country has no such number on Shopevy's invoices.
 */
export const invoiceTaxIdOf = (raw: string | null | undefined, country: string): { tax_id: string; tax_id_kind: 'gstin' | 'vat' } | null | false => {
  if ((raw ?? '').trim() === '') return null
  if (country !== 'IN' && !euCountries.has(country)) return false
  const read = taxIdOf(country, raw ?? '')
  if (read?.kind === 'gst') return { tax_id: read.number, tax_id_kind: 'gstin' }
  if (read?.kind === 'vat') return { tax_id: read.number, tax_id_kind: 'vat' }
  return false
}

export interface StoreBillingDeps {
  sql: postgres.Sql
  caller: StoreCaller
  facts: RequestFacts
  activity: ActivityLog
  /** Shopevy's platform Stripe account; null where its keys aren't set, and every Stripe write answers NOT_CONNECTED. */
  stripe: (StripeApi & StoreBillingStripe) | null
  /** Plan billing through the partner's own Razorpay account (#1744); absent where the Worker has no credentials key. */
  razorpay?: { api: RazorpayBilling; secrets: SecretBox | null } | null
  /** Plan billing through the partner's own Stripe account (#1943), with the Billing address Checkout comes back to. */
  partnerStripe?: { stripe: StripePlanBilling; returnUrl: string } | null
  now: () => Date
}

const money = (amount: number | bigint | string, currency: string) => ({ amount: String(amount), currency })

type Prices = { currency: string; monthly: number | null; yearly: number | null }[]
const priceOf = (prices: Prices, currency: string, interval: Interval): number | null => {
  const p = prices.find((x) => x.currency === currency)
  return (interval === 'year' ? p?.yearly : p?.monthly) ?? null
}
// Plans are ranked by their monthly price; one sold only yearly by a twelfth of it.
const rankOf = (prices: Prices, currency: string, fallback: number): number => {
  const p = prices.find((x) => x.currency === currency)
  return p?.monthly ?? (p?.yearly != null ? Math.round(p.yearly / 12) : fallback)
}

// A plan the partner bills by hand has no subscription and is a paid one (#1744), unless the store is past due: nothing
// pays for it, so it makes its first payment (SAAS §4.2, §6.3; #1862).
const paidOf = (sub: BillingSubscriptionRow) =>
  sub.status !== 'trial' && (sub.stripe_subscription_id !== null || (sub.billing_mode === 'own' && (sub.razorpay_subscription_id !== null || sub.store_status !== 'past_due')))

const subscriptionDto = (s: BillingSubscriptionRow) => ({
  plan: { id: s.plan_id, name: s.plan_name },
  status: s.status,
  interval: s.interval,
  price: money(s.amount, s.currency),
  periodStart: s.period_start,
  periodEnd: s.period_end,
  trialEndsAt: s.trial_ends_at,
  cancelAt: s.cancel_at,
  scheduled: s.next_plan_id && s.change_at ? { plan: { id: s.next_plan_id, name: s.next_plan_name ?? '' }, interval: s.next_interval ?? s.interval, at: s.change_at } : null,
  card: s.payment_method_last4 ? { brand: s.payment_method_brand ?? '', last4: s.payment_method_last4, expires: s.payment_method_expires ? s.payment_method_expires.toISOString().slice(0, 7) : null } : null,
  // UPI AutoPay's masked handle on a Razorpay subscription (#1744); a card shows in `card` as Stripe's does.
  upiAutoPay: s.razorpay_subscription_id && s.payment_method_brand === 'upi' ? s.payment_method_label : null,
  // FIRST-RELEASE §16: the screen says who charges (SAAS §7.1).
  collectedBy: s.billing_mode === 'own' ? ('partner' as const) : ('dripfunnel' as const),
  partnerName: s.partner_name,
  asOf: s.synced_at,
})
export type BillingSubscriptionDto = ReturnType<typeof subscriptionDto>

const usageKeys = ['products', 'staff', 'suppliers', 'ai_prompts', 'publish_now'] as const

export const createStoreBillingService = ({ sql, caller, facts, activity, stripe, razorpay = null, partnerStripe = null, now }: StoreBillingDeps) => {
  const storeId = caller.store.id
  const partnerId = caller.context.partnerId
  const system = <T>(work: (tx: ScopedSql) => Promise<T>) => withSystemScope(sql, work)
  const inStore = <T>(work: (tx: ScopedSql) => Promise<T>) => withScope(sql, caller.context, work)
  const subscriptionRow = () => system((tx) => selectBillingSubscription(tx, storeId))
  const planBilling: PlanBillingDeps | null = razorpay ? { sql, api: razorpay.api, stripe: partnerStripe?.stripe ?? null, secrets: razorpay.secrets, activity, now } : null
  // The Stripe a store's plan is on: the partner's own key where its subscription is there (#1943), else Shopevy's (#329).
  const stripeOf = async (sub: BillingSubscriptionRow): Promise<(StripeApi & StoreBillingStripe) | null> => {
    if (sub.billing_mode !== 'own') return stripe
    if (!sub.stripe_mode || !planBilling) return null
    return (await openStripeGateway(planBilling, partnerId, sub.stripe_mode))?.api ?? null
  }

  const entry = (action: string, changes: NonNullable<ActivityEntry['changes']>): ActivityEntry => ({
    category: 'write',
    action,
    result: 'success',
    actorKind: 'person',
    actorId: caller.person.id,
    actorLabel: null,
    partnerId,
    storeId,
    sellerId: null,
    target: { type: 'store', id: storeId, label: caller.store.name },
    reason: null,
    changes,
    api: 'store',
    visibility: 'store',
    ...facts,
  })

  const subscription = async (): Promise<BillingSubscriptionDto | null> => {
    const row = await subscriptionRow()
    return row ? subscriptionDto(row) : null
  }

  /** The store's own domain the plan counts down or has paused (SAAS §8). */
  const planDomain = async () => {
    const row = await system((tx) => selectPlanDomain(tx, storeId))
    return row ? { host: row.host, servesUntil: row.paused ? null : row.plan_ends_at, paused: row.paused } : null
  }

  // Whether the partner takes the plan through Razorpay (#1744) or Stripe (#1943), as it chose for the store's currency
  // (SAAS §7.6), and whether the store already has its subscription there.
  const planPayments = async () => {
    const row = await subscriptionRow()
    const provider: BillingProvider = row ? await system((tx) => selectPlanProvider(tx, partnerId, row.currency)) : 'razorpay'
    if (!row || row.billing_mode !== 'own') return { available: false, provider, mode: null, subscribed: false }
    const mode = planBilling && (provider === 'razorpay' || planBilling.stripe) ? await system((tx) => billingGatewayMode(tx, partnerId, provider)) : null
    const subscribed = mode !== null && (provider === 'stripe' ? onPartnerStripe(row) : row.razorpay_subscription_id !== null)
    // A subscribed store is charged in its subscription's mode; a new payment in the mode its partner's keys give.
    return { available: mode !== null, provider, mode: subscribed ? (provider === 'stripe' ? row.stripe_mode : row.razorpay_mode) : mode, subscribed }
  }

  // The partner's Live plans priced in the store's billing currency, each with everything it includes (SAAS §6.1).
  const planCatalogue = () =>
    system(async (tx) => {
      const sub = await selectBillingSubscription(tx, storeId)
      if (!sub) return []
      const plans = await selectCataloguePlans(tx, partnerId)
      const versions = await selectCurrentVersions(tx, plans.map((p) => p.id))
      return plans.flatMap((p) => {
        const v = versions.get(p.id)
        const monthly = priceOf(v?.prices ?? [], sub.currency, 'month')
        const yearly = priceOf(v?.prices ?? [], sub.currency, 'year')
        if (monthly === null && yearly === null) return []
        return [
          {
            id: p.id,
            name: p.name,
            description: p.description,
            current: p.id === sub.plan_id,
            monthly: monthly === null ? null : money(monthly, sub.currency),
            yearly: yearly === null ? null : money(yearly, sub.currency),
            values: planValuesOf(v?.entitlements ?? {}),
          },
        ]
      })
    })

  // This month's meters against the plan and its overrides; Unlimited has no cap and is never near (FIRST-RELEASE §16).
  const usage = () =>
    inStore(async (tx) => {
      const at = now()
      const month = `${at.toISOString().slice(0, 7)}-01`
      const stored = (await selectStoreAccount(tx, storeId)).usage
      const used: Record<(typeof usageKeys)[number], number> = {
        products: await countStoreProducts(tx),
        staff: await countStaffSeats(tx, storeId, null),
        suppliers: await countLiveSuppliers(tx, storeId),
        ...(Object.fromEntries(
          (['ai_prompts', 'publish_now'] as const).map((k) => {
            const u = stored.find((s) => s.key === k)
            return [k, u && u.period_start && u.period_start.toISOString().slice(0, 10) === month ? u.used : 0]
          }),
        ) as Record<'ai_prompts' | 'publish_now', number>),
      }
      const rows = []
      for (const key of usageKeys) {
        const { amount } = await selectStoreEntitlement(tx, storeId, key, at)
        const unlimited = (amount ?? 0) >= UNLIMITED
        rows.push({ key, used: used[key], limit: unlimited ? null : (amount ?? 0), unlimited, monthly: key === 'ai_prompts' || key === 'publish_now' })
      }
      return rows
    })

  const billingDetails = () => inStore((tx) => selectBillingDetails(tx, storeId))

  const invoices = (window: PageWindow) =>
    inStore(async (tx) => {
      const rows = await selectStoreInvoices(tx, storeId, { after: window.after ?? undefined, before: window.before ?? undefined }, window.limit)
      return pageWith(rows, window, (r) => encodeCursor({ occurredAt: r.issued_at, id: r.id }))
    })

  /** Stripe's answer as a refusal the screen words; anything else is a real error. */
  const providerRefusal = (error: unknown, refusal: StoreBillingRefusal): { ok: false; reason: StoreBillingRefusal } => {
    if (error instanceof StripeUnavailable) return refused('PROVIDER_UNAVAILABLE')
    if (error instanceof StripeRefused) return refused(refusal)
    throw error
  }

  /** Runs `work` holding the store's billing claim, so a second tab waits its turn instead of charging again. */
  const claimed = async <T>(work: () => Promise<StoreBillingResult<T>>): Promise<StoreBillingResult<T>> => {
    const at = now()
    const claim = await system((tx) => claimBilling(tx, storeId, at, new Date(at.getTime() + claimMs)))
    if (!claim) return refused('CHANGE_IN_PROGRESS')
    try {
      return await work()
    } finally {
      await system((tx) => releaseBilling(tx, storeId, claim))
    }
  }

  // The store's Stripe customer, committed before anything that makes Stripe send events about it (SAAS §7.2).
  const customerOf = async (api: StoreBillingStripe, sub: BillingSubscriptionRow): Promise<string> => {
    if (sub.stripe_customer_id) return sub.stripe_customer_id
    const details = await billingDetails()
    const created = await api.createStoreCustomer({ storeId, partnerId, name: details?.legal_name ?? caller.store.name, email: details?.email ?? caller.person.email })
    await system((tx) => saveStripeCustomer(tx, storeId, created.id))
    return created.id
  }

  // FIRST-RELEASE §16: the card from Stripe's hosted field, never a number. A past-due store's open invoice is tried
  // again with it at once, which is how the Owner pays while the store is read-only (SAAS §4.2).
  const setPaymentMethod = async (raw: unknown): Promise<StoreBillingResult<BillingSubscriptionDto>> => {
    const token = cardToken.safeParse(raw)
    if (!token.success) return refused('INVALID_INPUT')
    if (!stripe) return refused('NOT_CONNECTED')
    return claimed(async () => {
      const sub = await subscriptionRow()
      if (!sub) return refused('NO_SUBSCRIPTION')
      if (sub.billing_mode === 'own') return refused('BILLED_BY_PARTNER')
      let card
      try {
        const customer = await customerOf(stripe, sub)
        card = await stripe.attachCard(customer, token.data)
      } catch (error) {
        return providerRefusal(error, 'CARD_REFUSED')
      }
      const { brand, last4, exp_month, exp_year } = card.card
      await system(async (tx) => {
        await saveCard(tx, storeId, { brand, last4, expires: new Date(Date.UTC(exp_year, exp_month - 1, 1)) })
        await activity.record(tx, entry(storeBillingAudit.setPaymentMethod, [{ field: 'card_last4', before: sub.payment_method_last4, after: last4 }]))
      })
      if (sub.status === 'past_due' && sub.stripe_subscription_id) {
        try {
          const current = await stripe.subscription(sub.stripe_subscription_id)
          const open = current.latest_invoice ? await stripe.invoice(current.latest_invoice) : null
          // Stripe's answer reaches the store through the webhook, which lifts the read-only state when it's paid.
          if (open?.status === 'open') await stripe.payInvoice(open.id, `pay:${open.id}:${token.data}`)
        } catch (error) {
          if (!(error instanceof StripeRefused || error instanceof StripeUnavailable)) throw error
        }
      }
      const after = await subscriptionRow()
      return after ? { ok: true, value: subscriptionDto(after) } : refused('NO_SUBSCRIPTION')
    })
  }

  /** The current plan and the target, as the quote reads them (`firstCharge`: the trial's end, for a plan paid for in it); a refusal when the change isn't one this store can make. */
  const planned = async (raw: unknown): Promise<StoreBillingResult<{ sub: BillingSubscriptionRow; plan: CataloguePlanRow; current: CurrentPlan; amount: number; rank: number; interval: Interval; when: When; provider: BillingProvider; firstCharge: Date | null }>> => {
    const input = planChange.safeParse(raw)
    if (!input.success) return refused('INVALID_INPUT')
    const { planId, interval, when } = input.data
    return system(async (tx) => {
      const sub = await selectBillingSubscription(tx, storeId)
      if (!sub) return refused('NO_SUBSCRIPTION')
      const provider = await selectPlanProvider(tx, partnerId, sub.currency)
      if (sub.billing_mode === 'own' && !(planBilling && (await hasBillingGateway(tx, partnerId, provider)))) return refused('BILLED_BY_PARTNER')
      // The partner moved this currency to the other provider; the move ends the old subscription first (SAAS §7.6).
      if (sub.billing_mode === 'own' && (provider === 'stripe' ? sub.razorpay_subscription_id !== null : onPartnerStripe(sub))) return refused('CHANGE_IN_PROGRESS')
      if (sub.status === 'cancelled' || sub.cancel_at) return refused('CANCELLED')
      // Read-only, the only plan change is the one that pays: a store no subscription pays for choosing a plan (SAAS §4.2).
      if (sub.store_status === 'past_due' && paidOf(sub)) return refused('READ_ONLY')
      if (firstChargeDue(sub, now())) return refused('CHANGE_IN_PROGRESS')
      const plan = await selectLivePlan(tx, partnerId, planId)
      if (!plan) return refused('PLAN_NOT_LIVE')
      if (paidInTrial(sub) && plan.id === sub.next_plan_id && interval === sub.next_interval) return refused('SAME_PLAN')
      const versions = await selectCurrentVersions(tx, [plan.id, sub.plan_id])
      const prices = versions.get(plan.id)?.prices ?? []
      const amount = priceOf(prices, sub.currency, interval)
      if (amount === null) return refused('NOT_PRICED')
      // Billed by hand before Razorpay or Stripe was connected, a paid plan is a first payment, from today (SAAS §7.4).
      const paid = paidOf(sub) && !(sub.billing_mode === 'own' && !sub.razorpay_subscription_id && !onPartnerStripe(sub) && amount > 0)
      if (paid && plan.id === sub.plan_id && interval === sub.interval && !sub.next_plan_id) return refused('SAME_PLAN')
      const currentRank = rankOf(versions.get(sub.plan_id)?.prices ?? [], sub.currency, sub.interval === 'year' ? Math.round(sub.amount / 12) : sub.amount)
      const current: CurrentPlan = { paid, amount: sub.amount, interval: sub.interval, rank: currentRank, periodStart: sub.period_start, periodEnd: sub.period_end }
      const rank = rankOf(prices, sub.currency, amount)
      if (!offeredWays(current, { amount, interval, rank }).includes(when)) return refused('AT_PERIOD_END_ONLY')
      return { ok: true, value: { sub, plan, current, amount, rank, interval, when, provider, firstCharge: amount > 0 ? firstChargeAt(sub, provider, now()) : null } }
    })
  }

  // PortalBilling's confirmation: both amounts and the date, before anything is charged (SAAS §7.2).
  const quotePlanChange = async (raw: unknown) => {
    const p = await planned(raw)
    if (!p.ok) return p
    const { sub, current, amount, rank, interval, when, firstCharge } = p.value
    const q = quoteChange(current, { amount, interval, rank }, when, now(), firstCharge)
    return { ok: true as const, value: { offered: q.offered, charge: money(q.charge, sub.currency), credit: money(q.credit, sub.currency), today: money(q.today, sub.currency), from: q.from, nextPrice: money(q.nextAmount, sub.currency) } }
  }

  const metadataOf = (plan: CataloguePlanRow, interval: Interval) => ({ store_id: storeId, partner_id: partnerId, plan_id: plan.id, plan_version: String(plan.version), interval })
  const periodOf = (s: StripeSubscription) => {
    const item = s.items.data[0]
    const start = s.current_period_start ?? item?.current_period_start
    const end = s.current_period_end ?? item?.current_period_end
    return start && end ? { periodStart: new Date(start * 1000), periodEnd: new Date(end * 1000) } : null
  }

  /** A free plan on the partner's own billing (SAAS §7.4); anything Razorpay charges goes through startPlanPayment. */
  const changeByRazorpay = async (
    v: { sub: BillingSubscriptionRow; plan: CataloguePlanRow; current: CurrentPlan; amount: number; rank: number; interval: Interval; when: When },
    changes: NonNullable<ActivityEntry['changes']>,
    at: Date,
  ): Promise<StoreBillingResult<BillingSubscriptionDto>> => {
    const { sub, plan, amount, interval, when } = v
    const move = { planId: plan.id, planVersion: plan.version, interval, amount }
    const running = planBilling && sub.razorpay_subscription_id && sub.razorpay_mode ? { id: sub.razorpay_subscription_id, mode: sub.razorpay_mode, deps: planBilling } : null
    const done = async () => {
      const after = await subscriptionRow()
      return after ? { ok: true as const, value: subscriptionDto(after) } : refused('NO_SUBSCRIPTION')
    }
    const keeps = paidOf(sub) && plan.id === sub.plan_id && interval === sub.interval
    if (keeps && !running) {
      await system(async (tx) => {
        await clearScheduledChange(tx, storeId)
        await activity.record(tx, entry(storeBillingAudit.cancelChange, changes))
      })
      return done()
    }
    if (amount > 0 || keeps) return refused('NO_CARD')
    if (when === 'period_end') {
      if (running) {
        // A free plan has no Razorpay plan: the subscription ends with the period, and the free plan follows.
        const cancelled = await cancelSubscription(running.deps, partnerId, running.id, running.mode)
        if (!cancelled.ok) return refused(cancelled.reason === 'PROVIDER_UNAVAILABLE' ? 'PROVIDER_UNAVAILABLE' : 'PAYMENT_FAILED')
      }
      await system(async (tx) => {
        await scheduleChange(tx, storeId, { ...move, at: sub.period_end })
        await activity.record(tx, entry(storeBillingAudit.scheduleChange, changes))
      })
      return done()
    }
    if (running) {
      if (!paidInTrial(sub)) return refused('AT_PERIOD_END_ONLY')
      const ended = await cancelBeforeStart(running.deps, partnerId, running.id, running.mode)
      if (!ended.ok) return refused(ended.reason === 'PROVIDER_UNAVAILABLE' ? 'PROVIDER_UNAVAILABLE' : 'PAYMENT_FAILED')
    }
    await system(async (tx) => {
      await dropTrialBooking(tx, storeId)
      await applyPlan(tx, storeId, { ...move, subscriptionId: null, periodStart: at, periodEnd: addInterval(at, interval), activate: true })
      const store = await selectStoreForUpdate(tx, storeId)
      if (store?.status === 'trial' || store?.status === 'past_due') await transitionStore(tx, store, { to: 'active' }, at)
      await keepWithinPlan(tx, activity, storeId, at)
      await activity.record(tx, entry(storeBillingAudit.changePlan, changes))
    })
    return done()
  }

  const changePlan = async (raw: unknown): Promise<StoreBillingResult<BillingSubscriptionDto>> =>
    claimed(async () => {
      const p = await planned(raw)
      if (!p.ok) return p
      const { sub, plan, amount, interval, when } = p.value
      // The same change from the same recorded state is the same request to Stripe, however often it is retried.
      const key = (kind: string) => `${kind}:${storeId}:${sub.billing_revision}:${plan.id}:${plan.version}:${interval}`
      const move = { planId: plan.id, planVersion: plan.version, interval, amount }
      const changes = [
        { field: 'plan', before: sub.plan_id, after: plan.id },
        { field: 'interval', before: sub.interval, after: interval },
        { field: 'when', before: null, after: when },
      ]
      const at = now()
      // On the partner's Stripe a change is #329's, made with the partner's key (#1943; SAAS §7.5).
      const partnerApi = sub.billing_mode === 'own' && onPartnerStripe(sub) ? await stripeOf(sub) : null
      if (sub.billing_mode === 'own' && !partnerApi) return changeByRazorpay(p.value, changes, at)
      const api = partnerApi ?? stripe
      let applied: { subscriptionId: string | null; periodStart: Date; periodEnd: Date } | null = null
      let released = false
      // Asking for the plan it has, with a change scheduled, keeps it: the change is cancelled (SAAS §6.3).
      const keeps = paidOf(sub) && plan.id === sub.plan_id && interval === sub.interval
      if (!paidOf(sub) && amount === 0) {
        // A free plan out of the trial needs no card and nothing on Stripe (FIRST-RELEASE §16 "Move to Free"); a plan paid for in it is let go.
        if (paidInTrial(sub)) {
          if (!planBilling) return refused('NOT_CONNECTED')
          const ended = await cancelStripeBeforeStart(planBilling, sub)
          if (!ended.ok) return refused(ended.reason === 'PROVIDER_UNAVAILABLE' ? 'PROVIDER_UNAVAILABLE' : 'PAYMENT_FAILED')
        }
        applied = { subscriptionId: null, periodStart: at, periodEnd: addInterval(at, interval) }
      } else {
        if (!api) return refused('NOT_CONNECTED')
        if (amount > 0 && !sub.payment_method_last4) return refused('NO_CARD')
        try {
          const price = { product: await api.ensurePlanProduct({ id: plan.id, name: plan.name }), currency: sub.currency, amount, interval }
          if (paidInTrial(sub) && sub.stripe_subscription_id) {
            // Another pick in the trial: the same subscription, still charging first at the trial's end.
            await api.changeSubscription(await api.subscription(sub.stripe_subscription_id), { price, metadata: metadataOf(plan, interval) }, key('trial-pick'))
          } else if (!paidOf(sub) || !sub.stripe_subscription_id) {
            const customer = await customerOf(api, sub)
            const made = await api.createSubscription({ customer, price, metadata: metadataOf(plan, interval) }, key('plan-start'))
            const period = periodOf(made)
            applied = { subscriptionId: made.id, periodStart: period?.periodStart ?? at, periodEnd: period?.periodEnd ?? addInterval(at, interval) }
          } else {
            const current = await api.subscription(sub.stripe_subscription_id)
            // A change already scheduled gives way to this one.
            if (current.schedule) {
              await api.releaseSchedule(current.schedule)
              released = true
            }
            if (keeps) {
              // Nothing more on Stripe: the release was the change.
            } else if (when === 'now') {
              const changed = await api.changeSubscription(current, { price, metadata: metadataOf(plan, interval) }, key('plan-change'))
              const period = periodOf(changed)
              applied = { subscriptionId: changed.id, periodStart: period?.periodStart ?? sub.period_start, periodEnd: period?.periodEnd ?? sub.period_end }
            } else {
              await api.scheduleChange(current, { price, metadata: metadataOf(plan, interval) }, key('plan-schedule'))
            }
          }
        } catch (error) {
          await system(async (tx) => {
            if (error instanceof StripeRefused) await bumpBillingRevision(tx, storeId)
            // Stripe has no scheduled change any more, so neither does the store: the change asked for replaced it.
            if (released && sub.next_plan_id) {
              await clearScheduledChange(tx, storeId)
              await activity.record(tx, entry(storeBillingAudit.cancelChange, [{ field: 'plan', before: sub.next_plan_id, after: sub.plan_id }]))
            }
          })
          return providerRefusal(error, 'PAYMENT_FAILED')
        }
      }
      await system(async (tx) => {
        if (applied) {
          if (paidInTrial(sub)) await dropTrialBooking(tx, storeId)
          await applyPlan(tx, storeId, { ...move, ...applied, activate: !paidOf(sub) })
          // Out of the trial the store is active too (SAAS §4.2: Active is a paid subscription, or a free plan).
          const store = paidOf(sub) ? null : await selectStoreForUpdate(tx, storeId)
          if (store?.status === 'trial' || store?.status === 'past_due') await transitionStore(tx, store, { to: 'active' }, at)
          // A smaller limit pauses what is over it, a larger one brings it back (SAAS §6.2).
          await keepWithinPlan(tx, activity, storeId, at)
        } else if (keeps) await clearScheduledChange(tx, storeId)
        else await scheduleChange(tx, storeId, { ...move, at: sub.period_end })
        await activity.record(tx, entry(applied ? storeBillingAudit.changePlan : keeps ? storeBillingAudit.cancelChange : storeBillingAudit.scheduleChange, changes))
      })
      const after = await subscriptionRow()
      return after ? { ok: true, value: subscriptionDto(after) } : refused('NO_SUBSCRIPTION')
    })

  // SAAS §7.2: new invoices follow new details; issued ones keep the details they were issued with.
  const saveBillingDetails = async (raw: unknown): Promise<StoreBillingResult<NonNullable<Awaited<ReturnType<typeof billingDetails>>>>> => {
    const input = detailsInput.safeParse(raw)
    if (!input.success) return refused('INVALID_INPUT')
    const { legalName, email, address, taxId } = input.data
    const tax = invoiceTaxIdOf(taxId, address.country)
    if (tax === false) return refused('INVALID_INPUT')
    const sub = await subscriptionRow()
    if (!sub) return refused('NO_SUBSCRIPTION')
    const clean = Object.fromEntries(Object.entries(address).filter((e): e is [string, string] => typeof e[1] === 'string'))
    if (sub.stripe_customer_id && (sub.billing_mode === 'dripfunnel' || sub.stripe_mode)) {
      const api = await stripeOf(sub)
      if (!api) return refused('NOT_CONNECTED')
      try {
        await api.updateCustomer(sub.stripe_customer_id, {
          name: legalName,
          email,
          address: { line1: address.line1, line2: address.line2 ?? '', city: address.city, state: address.region ?? '', postal_code: address.postal, country: address.country },
        })
      } catch (error) {
        return providerRefusal(error, 'INVALID_INPUT')
      }
    }
    return inStore(async (tx) => {
      const before = await selectBillingDetails(tx, storeId)
      await upsertBillingDetails(tx, storeId, { legal_name: legalName, address: clean, email, tax_id: tax?.tax_id ?? null, tax_id_kind: tax?.tax_id_kind ?? null }, now())
      // The fields that changed, never their values (LOGGING §5, as store.info_saved).
      const changed = (['legal_name', 'email', 'address', 'tax_id'] as const).filter((f) => {
        const next = { legal_name: legalName, email, address: clean, tax_id: tax?.tax_id ?? null }[f]
        return JSON.stringify(before?.[f] ?? null) !== JSON.stringify(next)
      })
      await activity.record(tx, entry(storeBillingAudit.saveBillingDetails, changed.map((field) => ({ field, before: null, after: 'changed' }))))
      const saved = await selectBillingDetails(tx, storeId)
      return saved ? { ok: true as const, value: saved } : refused('NOT_FOUND')
    })
  }

  // Razorpay's invoice page as recorded (SAAS §7.4); Stripe's link to the PDF, read fresh because it expires.
  const downloadInvoice = async (rawId: unknown): Promise<StoreBillingResult<string>> => {
    if (!z.guid().safeParse(rawId).success) return refused('NOT_FOUND')
    const invoice = await inStore((tx) => selectStoreInvoice(tx, storeId, String(rawId)))
    if (!invoice) return refused('NOT_FOUND')
    if (invoice.razorpay_invoice_id) return invoice.invoice_url && isRazorpayInvoiceUrl(invoice.invoice_url) ? { ok: true, value: invoice.invoice_url } : refused('NO_PDF')
    if (!invoice.stripe_invoice_id) return refused('NO_PDF')
    const sub = await subscriptionRow()
    // A partner's Stripe invoice is read with its key; after another account is connected, its old PDFs are Stripe's to give.
    const api = sub ? await stripeOf(sub) : stripe
    if (!api) return refused(sub?.billing_mode === 'own' ? 'NO_PDF' : 'NOT_CONNECTED')
    try {
      const url = (await api.invoice(invoice.stripe_invoice_id)).invoice_pdf ?? null
      if (!url || !isStripeUrl(url)) return refused('NO_PDF')
      return { ok: true, value: url }
    } catch (error) {
      return providerRefusal(error, 'NO_PDF')
    }
  }

  // Choose what to keep (SAAS §6.2): the plan the picks are for is a scheduled smaller one, the free plan a trial
  // ends on, or else the plan the store is on now, whose limits apply at once.
  type ListArea = KeepArea | SellingArea
  type KeepKey = 'products' | ListArea
  const listAreas = [...keepAreas, ...sellingAreas] as const
  const isSelling = (area: ListArea): area is SellingArea => (sellingAreas as readonly string[]).includes(area)
  const planKey = (key: KeepKey) => (key !== 'products' && isSelling(key) ? planKeyOf[key] : key)
  const keptAudit = { products: 'keepProducts', staff: 'keepStaff', suppliers: 'keepSuppliers', riders: 'keepRiders', offers: 'keepOffers', currencies: 'keepCurrencies', languages: 'keepLanguages' } as const
  interface KeepTarget {
    plan: { id: string; name: string }
    from: Date | null
    limitOf: (key: KeepKey) => Promise<number | null>
    /** The enforced switches the plan has on (#1843). */
    switchesOn: () => Promise<string[]>
  }
  const keepTarget = async (tx: ScopedSql, sub: BillingSubscriptionRow): Promise<KeepTarget | null> => {
    const version = (planId: string, v: number) => ({
      limitOf: async (key: KeepKey) => selectPlanVersionAmount(tx, planId, v, planKey(key)),
      switchesOn: () => selectVersionSwitchesOn(tx, planId, v, enforcedSwitches),
    })
    if (sub.next_plan_id && sub.next_plan_version !== null && sub.change_at) return { plan: { id: sub.next_plan_id, name: sub.next_plan_name ?? '' }, from: sub.change_at, ...version(sub.next_plan_id, sub.next_plan_version) }
    if (sub.status === 'trial') {
      const free = await selectFreePlan(tx, partnerId, sub.currency)
      return free ? { plan: { id: free.id, name: free.name }, from: sub.trial_ends_at, ...version(free.id, free.version) } : null
    }
    return {
      plan: { id: sub.plan_id, name: sub.plan_name },
      from: null,
      limitOf: async (key) => (await selectStoreEntitlement(tx, storeId, planKey(key), now())).amount,
      switchesOn: () => selectSwitchesOnNow(tx, storeId, enforcedSwitches),
    }
  }
  /** A plan without offers or suppliers at all pauses every one, with nothing to choose; without `group_offers`, group offers aren't listed. */
  interface KeepScope {
    off: ListArea[]
    groupOffers: boolean
  }
  const scopeOf = async (target: KeepTarget): Promise<KeepScope> => {
    const on = await target.switchesOn()
    const off: ListArea[] = [...(on.includes('offers') ? [] : ['offers' as const]), ...(on.includes('suppliers_enabled') ? [] : ['suppliers' as const])]
    return { off, groupOffers: on.includes('group_offers') }
  }
  const groupOf = (scope: KeepScope, area: ListArea) => area !== 'offers' || scope.groupOffers
  const capped = (limit: number | null) => Math.min(limit ?? UNLIMITED, UNLIMITED)

  const keepListMax = 200
  const keepPeoplePage = 100
  const keepPeopleKeptMax = 10_000

  // Each listed area's reads: people (#1841), or live offers, currencies and languages (#1842).
  const countIn = (tx: ScopedSql, area: ListArea, groupOffers = true) => (isSelling(area) ? countKeepSelling(tx, area, storeId, now(), groupOffers) : countKeepPeople(tx, area, storeId))
  const keptOf = (tx: ScopedSql, area: ListArea, picks: readonly string[], limit: number, max: number, groupOffers = true) =>
    isSelling(area) ? selectKeptSelling(tx, area, storeId, picks, limit, now(), max, groupOffers) : selectKeptPeople(tx, area, storeId, picks, limit, max)
  const picksOf = async (tx: ScopedSql): Promise<Record<ListArea, string[]>> => ({ ...(await selectKeepPeoplePicks(tx, storeId)), ...(await selectKeepSellingPicks(tx, storeId)) })

  // A page of the area from `offset`, and the offset of the next one, or null on the last.
  const pageOf = async (tx: ScopedSql, area: ListArea, picks: readonly string[], limit: number, offset: number, groupOffers = true) => {
    const rows = isSelling(area)
      ? await selectKeepSelling(tx, area, storeId, picks, limit, now(), offset, keepPeoplePage + 1, groupOffers)
      : await selectKeepPeople(tx, area, storeId, picks, limit, offset, keepPeoplePage + 1)
    return { people: rows.slice(0, keepPeoplePage), next: rows.length > keepPeoplePage ? offset + keepPeoplePage : null }
  }

  const listArea = async (tx: ScopedSql, area: ListArea, limitOf: (key: KeepKey) => Promise<number | null>, picks: readonly string[], scope: KeepScope) => {
    if (scope.off.includes(area)) return null
    const group = groupOf(scope, area)
    const limit = capped(await limitOf(area))
    const total = await countIn(tx, area, group)
    if (total <= limit) return null
    const kept = await keptOf(tx, area, picks, limit, keepPeopleKeptMax, group)
    const page = await pageOf(tx, area, picks, limit, 0, group)
    return { limit, total, paused: total - kept.length, kept: kept.map((p) => p.id), always: kept.filter((p) => p.always).map((p) => p.id), ...page }
  }

  /** The next page of one area of Choose what to keep, after the first `planKeep` gives; null when it fits. */
  const planKeepPeople = (rawArea: unknown, rawAfter: unknown) =>
    system(async (tx) => {
      const area = z.enum(listAreas).safeParse(rawArea)
      const after = z.number().int().min(0).max(1_000_000).safeParse(rawAfter)
      if (!area.success || !after.success) return null
      const sub = await selectBillingSubscription(tx, storeId)
      const target = sub ? await keepTarget(tx, sub) : null
      if (!target) return null
      const scope = await scopeOf(target)
      const group = groupOf(scope, area.data)
      const limit = capped(await target.limitOf(area.data))
      if (scope.off.includes(area.data) || (await countIn(tx, area.data, group)) <= limit) return null
      return pageOf(tx, area.data, (await picksOf(tx))[area.data], limit, after.data, group)
    })

  const planKeep = () =>
    system(async (tx) => {
      const sub = await selectBillingSubscription(tx, storeId)
      const target = sub ? await keepTarget(tx, sub) : null
      if (!sub || !target) return null
      const productLimit = await target.limitOf('products')
      const picks = await picksOf(tx)
      const scope = await scopeOf(target)
      const [staff, suppliers, riders, offers, currencies, languages] = await Promise.all(listAreas.map((a) => listArea(tx, a, target.limitOf, picks[a], scope)))
      const areas = { staff: staff ?? null, suppliers: suppliers ?? null, riders: riders ?? null, offers: offers ?? null, currencies: currencies ?? null, languages: languages ?? null }
      // The on/off features a plan to come turns off, each paused when it takes effect (#1843); one already on applied them.
      const targetOn = target.from === null ? null : await target.switchesOn()
      const features = targetOn ? (await selectSwitchesOnNow(tx, storeId, enforcedSwitches)).filter((k) => !targetOn.includes(k)) : []
      if (productLimit === null && features.length === 0 && Object.values(areas).every((a) => a === null)) return null
      const limit = capped(productLimit)
      const summary = await selectKeepSummary(tx, storeId, sub.keep_products ?? [], limit, keepListMax)
      return { plan: target.plan, from: target.from, limit, products: summary.products, paused: summary.over, kept: summary.kept, waiting: summary.waiting, features, ...areas }
    })

  const keepInput = z.array(z.guid().transform((id) => id.toLowerCase())).max(10_000)
  const codesInput = { currencies: z.array(z.string().regex(/^[A-Z]{3}$/)).max(200), languages: z.array(z.string().regex(/^[a-z]{2,3}-[A-Z]{2}$/)).max(200) }

  /** One area's picks: refused like keepProducts, applied now on the plan the store is on, else when the smaller plan takes effect. */
  const keepIn = async (
    raw: unknown,
    area: KeepKey,
    check: (tx: ScopedSql, picks: string[], limit: number, groupOffers: boolean) => Promise<StoreBillingRefusal | null>,
    save: (tx: ScopedSql, picks: string[]) => Promise<void>,
    input: z.ZodType<string[], unknown> = keepInput,
  ): Promise<StoreBillingResult<NonNullable<Awaited<ReturnType<typeof planKeep>>>>> => {
    const ids = input.safeParse(raw)
    if (!ids.success) return refused('INVALID_INPUT')
    const picks = [...new Set(ids.data)]
    const done = await system(async (tx): Promise<StoreBillingResult<null>> => {
      const sub = await selectBillingSubscription(tx, storeId, true)
      if (!sub) return refused('NO_SUBSCRIPTION')
      const target = await keepTarget(tx, sub)
      const limit = target ? capped(await target.limitOf(area)) : UNLIMITED
      if (!target || limit >= UNLIMITED) return refused('NOTHING_TO_KEEP')
      const scope = area === 'products' ? null : await scopeOf(target)
      if (scope && area !== 'products' && scope.off.includes(area)) return refused('NOTHING_TO_KEEP')
      const refusal = await check(tx, picks, limit, scope === null || area === 'products' || groupOf(scope, area))
      if (refusal) return refused(refusal)
      await save(tx, picks)
      // On the plan it is on, the picks apply now; a smaller plan to come applies them when it takes effect.
      if (target.from === null) await keepAreaWithinPlan(tx, activity, storeId, area, now())
      await activity.record(tx, entry(storeBillingAudit[keptAudit[area]], [{ field: 'kept', before: null, after: String(picks.length) }]))
      return { ok: true, value: null }
    })
    if (!done.ok) return done
    const after = await planKeep()
    return after ? { ok: true, value: after } : refused('NOTHING_TO_KEEP')
  }

  const keepProducts = (raw: unknown) =>
    keepIn(
      raw,
      'products',
      async (tx, picks, limit) => {
        if ((await selectKeepSummary(tx, storeId, [], limit, 0)).products <= limit) return 'NOTHING_TO_KEEP'
        if (picks.length > limit) return 'TOO_MANY'
        return (await selectStoreProductIds(tx, storeId, picks)).length !== picks.length ? 'NOT_FOUND' : null
      },
      (tx, picks) => saveKeepPicks(tx, storeId, picks),
    )

  const keepPeopleOf = (area: KeepArea) => (raw: unknown) =>
    keepIn(
      raw,
      area,
      async (tx, picks, limit) => {
        if ((await countKeepPeople(tx, area, storeId)) <= limit) return 'NOTHING_TO_KEEP'
        if (picks.length > limit) return 'TOO_MANY'
        return (await selectKeepPeopleIds(tx, area, storeId, picks)).length !== picks.length ? 'NOT_FOUND' : null
      },
      (tx, picks) => saveKeepPeoplePicks(tx, area, storeId, picks),
    )

  // The main currency or language always stays and takes one of the limit's places, picked or not.
  const keepSellingOf = (area: SellingArea) => (raw: unknown) =>
    keepIn(
      raw,
      area,
      async (tx, picks, limit, group) => {
        if ((await countKeepSelling(tx, area, storeId, now(), group)) <= limit) return 'NOTHING_TO_KEEP'
        if ((await selectKeepSellingIds(tx, area, storeId, picks, now(), group)).length !== picks.length) return 'NOT_FOUND'
        const always = await selectKeptSelling(tx, area, storeId, [], 0, now(), keepListMax, group)
        return new Set([...always.map((a) => a.id), ...picks]).size > limit ? 'TOO_MANY' : null
      },
      (tx, picks) => saveKeepSellingPicks(tx, area, storeId, picks),
      area === 'offers' ? keepInput : codesInput[area],
    )

  // Close my store (SAAS §4.2): cancelled now and read-only; a paid plan ends at its period's end on Stripe, and the
  // storefront sells until then; a trial ends at once, with any plan paid for in it. Data is kept 90 days, with the export offered (#337).
  const cancelStore = async (): Promise<StoreBillingResult<BillingSubscriptionDto>> =>
    claimed(async () => {
      const sub = await subscriptionRow()
      if (!sub) return refused('NO_SUBSCRIPTION')
      if (sub.status === 'cancelled' || sub.cancel_at || sub.store_status === 'cancelled' || sub.store_status === 'closed') return refused('CANCELLED')
      if (firstChargeDue(sub, now())) return refused('CHANGE_IN_PROGRESS')
      let until = now()
      const booked = paidInTrial(sub)
      if (booked) {
        if (!planBilling) return refused('NOT_CONNECTED')
        // Nothing was charged: the plan paid for in the trial ends with it, so it never is.
        const ended = sub.razorpay_subscription_id && sub.razorpay_mode ? await cancelBeforeStart(planBilling, partnerId, sub.razorpay_subscription_id, sub.razorpay_mode) : await cancelStripeBeforeStart(planBilling, sub)
        if (!ended.ok) return refused(ended.reason === 'PROVIDER_UNAVAILABLE' ? 'PROVIDER_UNAVAILABLE' : 'PAYMENT_FAILED')
      } else if (sub.billing_mode === 'own' && planBilling && sub.razorpay_subscription_id && sub.razorpay_mode && paidOf(sub)) {
        // Razorpay charges nothing after the period paid for; the storefront sells until then (#1744).
        const cancelled = await cancelSubscription(planBilling, partnerId, sub.razorpay_subscription_id, sub.razorpay_mode)
        if (!cancelled.ok) return refused(cancelled.reason === 'PROVIDER_UNAVAILABLE' ? 'PROVIDER_UNAVAILABLE' : 'PAYMENT_FAILED')
        until = cancelled.value ?? sub.period_end
      } else if (paidOf(sub) && sub.stripe_subscription_id && (sub.billing_mode === 'dripfunnel' || onPartnerStripe(sub))) {
        const api = await stripeOf(sub)
        if (!api) return refused('NOT_CONNECTED')
        try {
          const current = await api.subscription(sub.stripe_subscription_id)
          if (current.schedule) await api.releaseSchedule(current.schedule)
          const cancelled = await api.cancelAtPeriodEnd(current.id, `cancel:${storeId}:${sub.billing_revision}`)
          until = periodOf(cancelled)?.periodEnd ?? sub.period_end
        } catch (error) {
          return providerRefusal(error, 'PROVIDER_UNAVAILABLE')
        }
      }
      await system(async (tx) => {
        if (booked) await dropTrialBooking(tx, storeId)
        await setCancelAt(tx, storeId, until)
        const store = await selectStoreForUpdate(tx, storeId)
        if (store) await transitionStore(tx, store, { to: 'cancelled' }, now())
        await activity.record(tx, entry(storeBillingAudit.cancelStore, [{ field: 'live_until', before: null, after: until.toISOString() }]))
        await queueSideEffect(tx, { kind: 'email', idempotencyKey: `store-cancelled:${storeId}`, payload: { template: 'store-cancelled', storeId, until: until.toISOString() }, partnerId, storeId })
      })
      const after = await subscriptionRow()
      return after ? { ok: true, value: subscriptionDto(after) } : refused('NO_SUBSCRIPTION')
    })

  const answerInput = z.strictObject({ paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/), subscriptionId: z.string().regex(/^sub_[A-Za-z0-9]+$/), signature: z.string().regex(/^[0-9a-f]{64}$/) })

  /** A paid plan through Razorpay Checkout: a first payment, or a change as a new subscription from the period's end (SAAS §7.4). */
  const startPlanPayment = async (raw: unknown) => {
    const input = z.strictObject({ planId: z.guid(), interval: z.enum(['month', 'year']), when: z.enum(['now', 'period_end']).optional() }).safeParse(raw)
    if (!input.success) return refused('INVALID_INPUT')
    const billing = planBilling
    if (!billing) return refused('BILLED_BY_PARTNER')
    // One billing change at a time, as changePlan and cancelStore (claimed).
    return claimed<SubscriptionCheckout>(async () => {
      const p = await planned({ planId: input.data.planId, interval: input.data.interval, when: input.data.when ?? 'now' })
      if (!p.ok) return p
      const { sub, plan, current, amount, rank, interval, when, provider, firstCharge } = p.value
      if (sub.billing_mode !== 'own') return refused('BILLED_BY_PARTNER')
      // A currency the partner takes through Stripe is paid with startStripeCheckout.
      if (amount === 0 || provider !== 'razorpay') return refused('INVALID_INPUT')
      const pick = { planId: plan.id, planVersion: plan.version, planName: plan.name, interval, currency: sub.currency, amount }
      // In the trial, the first pick or another: charged from the trial's end, nothing today (SAAS §7.4).
      if (firstCharge) return startSubscription(billing, storeId, partnerId, pick, { when: 'period_end', startAt: firstCharge, periodStart: firstCharge, periodEnd: addInterval(firstCharge, interval), today: 0 })
      if (!sub.razorpay_subscription_id) return when === 'now' ? startSubscription(billing, storeId, partnerId, pick) : refused('INVALID_INPUT')
      const at = now()
      const keeps = plan.id === sub.plan_id && interval === sub.interval
      let change: PlanChange
      if (keeps || when === 'period_end') {
        change = { when: 'period_end', startAt: sub.period_end, periodStart: sub.period_end, periodEnd: addInterval(sub.period_end, interval), today: 0 }
      } else {
        // A longer period starts today (quote.ts), so its first renewal is a period from now.
        const periodStart = interval === sub.interval ? sub.period_start : at
        const periodEnd = interval === sub.interval ? sub.period_end : addInterval(at, interval)
        change = { when: 'now', startAt: periodEnd, periodStart, periodEnd, today: quoteChange(current, { amount, interval, rank }, 'now', at).today }
      }
      return startSubscription(billing, storeId, partnerId, pick, change)
    })
  }

  /** Checkout's answer: checked, read back from Razorpay, and only then is the subscription the store's and its plan on. */
  const confirmPlanPayment = async (raw: unknown) => {
    const input = answerInput.safeParse(raw)
    if (!input.success) return refused('INVALID_INPUT')
    const billing = planBilling
    if (!billing) return refused('BILLED_BY_PARTNER')
    const answer: CheckoutAnswer = input.data
    return claimed(async () => {
      const before = await subscriptionRow()
      const result = await confirmSubscription(billing, storeId, partnerId, answer)
      if (!result.ok) return result
      const { applied } = result.value
      const audit = applied === 'none' ? null : { started: storeBillingAudit.changePlan, now: storeBillingAudit.changePlan, scheduled: storeBillingAudit.scheduleChange, kept: storeBillingAudit.cancelChange }[applied]
      if (audit) await system(async (tx) => {
        const after = await selectBillingSubscription(tx, storeId)
        // A card change (#1949) leaves the plan and any change to come as they were: only the card is logged.
        const samePlan = !!before && !!after && before.plan_id === after.plan_id && before.interval === after.interval && before.next_plan_id === after.next_plan_id && before.next_interval === after.next_interval
        const cardChange = samePlan && (applied === 'kept' || applied === 'scheduled')
        if (!cardChange) await activity.record(tx, entry(audit, [{ field: 'plan', before: before?.plan_id ?? null, after: after?.next_plan_id ?? after?.plan_id ?? null }]))
        const was = before ? savedMethodOf(before) : null
        const now = result.value.method
        const asText = (m: PlanMethod | null) => (m === null ? null : m.kind === 'upi' ? `upi ${m.handle}` : `${m.brand} ${m.last4}`)
        if (now !== null && (cardChange || asText(now) !== asText(was))) await activity.record(tx, entry(storeBillingAudit.setPaymentMethod, [{ field: 'payment_method', before: asText(was), after: asText(now) }]))
      })
      const settled = await subscriptionRow()
      if (settled?.cancel_at && settled.razorpay_subscription_id && settled.razorpay_mode && applied !== 'none') {
        // Approved while the store was closing: the new subscription ends with the period too, never charging after it.
        await cancelSubscription(billing, partnerId, settled.razorpay_subscription_id, settled.razorpay_mode)
      }
      return settled ? { ok: true as const, value: { subscription: subscriptionDto(settled), outcome: 'captured' } } : refused('NO_SUBSCRIPTION')
    })
  }

  // Update card (#1949; SAAS §7.4, §7.5): the saved card or UPI AutoPay replaced, nothing charged. Not while past due,
  // closing, or with the first charge out of the trial still settling.
  const cardChangeable = () =>
    system(async (tx): Promise<StoreBillingResult<{ sub: BillingSubscriptionRow; provider: BillingProvider }>> => {
      const sub = await selectBillingSubscription(tx, storeId)
      if (!sub) return refused('NO_SUBSCRIPTION')
      if (sub.billing_mode !== 'own') return refused('BILLED_BY_PARTNER')
      const provider = await selectPlanProvider(tx, partnerId, sub.currency)
      if (!(await hasBillingGateway(tx, partnerId, provider))) return refused('BILLED_BY_PARTNER')
      if (sub.status === 'cancelled' || sub.cancel_at) return refused('CANCELLED')
      if (sub.status === 'past_due' || sub.store_status === 'past_due') return refused('READ_ONLY')
      if (firstChargeDue(sub, now())) return refused('CHANGE_IN_PROGRESS')
      const subscribed = provider === 'stripe' ? onPartnerStripe(sub) : sub.razorpay_subscription_id !== null
      if (!subscribed || (!sub.payment_method_last4 && !sub.payment_method_label)) return refused('NO_CARD')
      return { ok: true, value: { sub, provider } }
    })

  /** Razorpay changes no subscription's card: a new one on the plan charged next, from when it is due, ends the old once approved. */
  const startCardChange = async () => {
    const billing = planBilling
    if (!billing) return refused('BILLED_BY_PARTNER')
    return claimed<SubscriptionCheckout>(async () => {
      const ok = await cardChangeable()
      if (!ok.ok) return ok
      const { sub, provider } = ok.value
      if (provider !== 'razorpay') return refused('INVALID_INPUT')
      const next = sub.next_plan_id !== null && sub.next_plan_version !== null
      const planId = next ? (sub.next_plan_id ?? sub.plan_id) : sub.plan_id
      const planVersion = next ? (sub.next_plan_version ?? sub.plan_version) : sub.plan_version
      const interval = sub.next_interval ?? sub.interval
      const amount = next ? await system((tx) => selectPlanPrice(tx, planId, planVersion, sub.currency, interval)) : sub.amount
      if (!amount) return refused('NOT_PRICED')
      const from = firstChargeAt(sub, provider, now()) ?? sub.change_at ?? sub.period_end
      const pick = { planId, planVersion, planName: next ? (sub.next_plan_name ?? sub.plan_name) : sub.plan_name, interval, currency: sub.currency, amount }
      return startSubscription(billing, storeId, partnerId, pick, { when: 'period_end', startAt: from, periodStart: from, periodEnd: addInterval(from, interval), today: 0 })
    })
  }

  /** Stripe Checkout in setup mode; the subscription renews on the card once the session is read back (confirmStripeCardChange). */
  const startStripeCardChange = async () => {
    const billing = planBilling
    if (!billing || !partnerStripe) return refused('BILLED_BY_PARTNER')
    return claimed(async () => {
      const ok = await cardChangeable()
      if (!ok.ok) return ok
      if (ok.value.provider !== 'stripe') return refused('INVALID_INPUT')
      return startStripeCardSetup(billing, { storeId, partnerId, sub: ok.value.sub, returnUrl: partnerStripe.returnUrl })
    })
  }

  const confirmStripeCardChange = async (raw: unknown) => {
    const sessionId = z.string().regex(/^cs_(live|test)_[A-Za-z0-9]{10,200}$/).safeParse(raw)
    if (!sessionId.success) return refused('INVALID_INPUT')
    const billing = planBilling
    if (!billing) return refused('BILLED_BY_PARTNER')
    return claimed(async () => {
      const before = await subscriptionRow()
      if (!before?.stripe_mode) return refused('NOT_FOUND')
      const result = await confirmStripeCardSetup(billing, storeId, partnerId, before.stripe_mode, sessionId.data)
      if (!result.ok) return result
      const changed = result.value
      if (changed !== 'none') await system((tx) => activity.record(tx, entry(storeBillingAudit.setPaymentMethod, [{ field: 'card_last4', before: changed.before, after: changed.after }])))
      const after = await subscriptionRow()
      return after ? { ok: true as const, value: { subscription: subscriptionDto(after), outcome: changed === 'none' ? 'already' : 'captured' } } : refused('NO_SUBSCRIPTION')
    })
  }

  /** Hides the partner's plan-change notice for every Owner (#1942); false when none is open. */
  const dismissPlanNotice = () =>
    system(async (tx) => {
      const at = now()
      if (!(await dismissNoticeRow(tx, storeId, caller.person.id, at))) return false
      await activity.record(tx, entry(storeBillingAudit.dismissPlanNotice, [{ field: 'plan_notice', before: 'open', after: 'dismissed' }]))
      return true
    })

  /** A first paid plan through Stripe Checkout on the partner's account (#1943; SAAS §7.5); later changes are changePlan's. */
  const startStripePayment = async (raw: unknown) => {
    const input = z.strictObject({ planId: z.guid(), interval: z.enum(['month', 'year']) }).safeParse(raw)
    if (!input.success) return refused('INVALID_INPUT')
    const billing = planBilling
    if (!billing || !partnerStripe) return refused('BILLED_BY_PARTNER')
    return claimed(async () => {
      const p = await planned({ ...input.data, when: 'now' })
      if (!p.ok) return p
      const { sub, plan, amount, interval, provider, firstCharge } = p.value
      if (sub.billing_mode !== 'own') return refused('BILLED_BY_PARTNER')
      if (amount === 0 || provider !== 'stripe' || onPartnerStripe(sub)) return refused('INVALID_INPUT')
      const details = await billingDetails()
      const store = { id: storeId, partnerId, name: details?.legal_name ?? caller.store.name, email: details?.email ?? caller.person.email }
      return startStripeCheckout(billing, { store, sub, plan, interval, amount, trialEnd: firstCharge, returnUrl: partnerStripe.returnUrl })
    })
  }

  /** Back from Checkout: the session read back from Stripe; only then is the plan on (SAAS §7.5). */
  const confirmStripePayment = async (raw: unknown) => {
    const sessionId = z.string().regex(/^cs_(live|test)_[A-Za-z0-9]{10,200}$/).safeParse(raw)
    if (!sessionId.success) return refused('INVALID_INPUT')
    const billing = planBilling
    if (!billing) return refused('BILLED_BY_PARTNER')
    return claimed(async () => {
      const before = await subscriptionRow()
      if (!before?.stripe_mode) return refused('NOT_FOUND')
      const result = await confirmStripeCheckout(billing, storeId, partnerId, before.stripe_mode, sessionId.data)
      if (!result.ok) return result
      const after = await subscriptionRow()
      if (!after) return refused('NO_SUBSCRIPTION')
      if (result.value !== 'none') {
        const audit = result.value === 'started' ? storeBillingAudit.changePlan : storeBillingAudit.scheduleChange
        await system((tx) =>
          activity.record(tx, entry(audit, [{ field: 'plan', before: before.plan_id, after: after.next_plan_id ?? after.plan_id }, { field: 'payment_method', before: null, after: after.payment_method_last4 ? `${after.payment_method_brand ?? ''} ${after.payment_method_last4}` : null }])),
        )
      }
      return { ok: true as const, value: { subscription: subscriptionDto(after), outcome: result.value === 'none' ? 'already' : 'captured' } }
    })
  }

  return { subscription, planDomain, planPayments, planCatalogue, usage, billingDetails, invoices, quotePlanChange, changePlan, setPaymentMethod, startPlanPayment, confirmPlanPayment, startStripePayment, confirmStripePayment, startCardChange, startStripeCardChange, confirmStripeCardChange, saveBillingDetails, downloadInvoice, planKeep, planKeepPeople, keepProducts, keepStaff: keepPeopleOf('staff'), keepSuppliers: keepPeopleOf('suppliers'), keepRiders: keepPeopleOf('riders'), keepOffers: keepSellingOf('offers'), keepCurrencies: keepSellingOf('currencies'), keepLanguages: keepSellingOf('languages'), cancelStore, dismissPlanNotice }
}

export type StoreBillingService = ReturnType<typeof createStoreBillingService>
