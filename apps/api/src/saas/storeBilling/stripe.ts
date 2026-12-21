import type { ActivityEntry } from '#auth/activity'
import { withSystemScope, type ScopedSql } from '#db/scoped/index'
import { insertBillingEvent } from '#db/scoped/partnerBilling'
import { selectPlanPrice, selectSealedBillingGateway, type GatewayMode } from '#db/scoped/razorpayBilling'
import { applyPlan, saveCard, selectBillingSubscription, selectLivePlan, selectStoreBySubscription, upsertStoreInvoice, type BillingSubscriptionRow, type CataloguePlanRow } from '#db/scoped/storeBilling'
import { saveStripePlanCustomer, selectStoreByStripeCustomer } from '#db/scoped/stripeBilling'
import { selectStoreForUpdate } from '#db/scoped/stores'
import { eventSchema, isStripeUrl, stripeKeysSchema, StripeRefused, StripeUnavailable, verifySignature, type StripeCheckoutSession, type StripeInvoice, type StripePlanKeys, type StripePlanApi, type StripeSubscription } from '#integrations/stripe/index'
import { transitionStore } from '#saas/stores/index'
import { applyStoreSubscription } from './dunning'
import { keepWithinPlan } from './keep'
import { bookTrial, paidInTrial, paidWhileSuspended } from './trialStart'
import type { CheckoutResult, PlanBillingDeps } from './razorpay'
import { storeInvoiceOf } from './stripeInvoice'

// A store's plan paid to its partner through Stripe Billing on the partner's own account (#1943; SAAS §7.5). The first
// payment is Stripe Checkout; changes and renewals are #329's Stripe path with the partner's key. Every outcome is read
// back from Stripe, whatever told the platform to look (the Owner's return, a webhook, the hourly run).

export interface StripeGateway {
  mode: GatewayMode
  keys: StripePlanKeys
  api: StripePlanApi
}

/** The partner's Stripe keys for plan billing, opened only for the call: live where connected, else test, or the mode asked for. */
export const openStripeGateway = async ({ sql, secrets, stripe }: Pick<PlanBillingDeps, 'sql' | 'secrets' | 'stripe'>, partnerId: string, mode?: GatewayMode): Promise<StripeGateway | null> => {
  if (!stripe) return null
  const row = await withSystemScope(sql, (tx) => selectSealedBillingGateway(tx, partnerId, mode, 'stripe'))
  const opened = row && secrets ? await secrets.open(row.key_enc) : null
  if (!row || !opened) return null
  let json: unknown
  try {
    json = JSON.parse(opened)
  } catch {
    return null
  }
  const keys = stripeKeysSchema.safeParse(json)
  return keys.success ? { mode: row.mode, keys: keys.data, api: stripe(keys.data.secretKey) } : null
}

/** On the partner's Stripe: a customer and subscription there, in a mode whose keys are connected. */
export const onPartnerStripe = (sub: BillingSubscriptionRow): sub is BillingSubscriptionRow & { stripe_mode: GatewayMode; stripe_subscription_id: string } =>
  sub.stripe_mode !== null && sub.stripe_subscription_id !== null

const refusalOf = (error: unknown): { ok: false; reason: 'PROVIDER_UNAVAILABLE' | 'PAYMENT_FAILED' } => {
  if (error instanceof StripeUnavailable) return { ok: false, reason: 'PROVIDER_UNAVAILABLE' }
  if (error instanceof StripeRefused) return { ok: false, reason: 'PAYMENT_FAILED' }
  throw error
}

const systemEntry = (store: { id: string; partner_id: string; name: string }, action: string, reason: string, changes: NonNullable<ActivityEntry['changes']>): ActivityEntry => ({
  category: 'system',
  action,
  result: 'success',
  actorKind: 'provider',
  actorId: null,
  actorLabel: 'Stripe',
  partnerId: store.partner_id,
  storeId: store.id,
  target: { type: 'store', id: store.id, label: store.name },
  reason,
  changes,
  api: null,
  visibility: 'store',
  requestId: null,
  ip: null,
  userAgent: null,
})

const periodOf = (s: StripeSubscription) => {
  const item = s.items.data[0]
  const start = s.current_period_start ?? item?.current_period_start
  const end = s.current_period_end ?? item?.current_period_end
  return start && end ? { periodStart: new Date(start * 1000), periodEnd: new Date(end * 1000) } : null
}

/** The invoice with all its lines, so the merchant's copy adds up to its amount however many Stripe embedded. */
const invoiceOf = async (api: StripePlanApi, invoiceId: string): Promise<StripeInvoice> => {
  const invoice = await api.invoice(invoiceId)
  return invoice.lines?.has_more ? { ...invoice, lines: { data: await api.invoiceLines(invoice.id), has_more: false } } : invoice
}

// Draft, or open before its first try, is nothing the merchant owes yet.
const keptInvoice = (invoice: StripeInvoice | null): invoice is StripeInvoice => !!invoice && invoice.status !== 'draft' && !(invoice.status === 'open' && invoice.attempt_count === 0)

// Stripe issues a zero invoice for a trial's subscription and each pick changed on it: nothing to show the merchant.
const trialsZero = (invoice: StripeInvoice) => invoice.amount_due === 0

// ---- The Owner's first payment, in Checkout ----

export interface StripeCheckoutStart {
  store: { id: string; partnerId: string; name: string; email: string | null }
  sub: BillingSubscriptionRow
  plan: CataloguePlanRow
  interval: 'month' | 'year'
  amount: number
  /** The trial's end, when the first charge is; null charges today. */
  trialEnd: Date | null
  /** The store's Billing, which Checkout comes back to. */
  returnUrl: string
}

/** Stripe Checkout on the partner's account for a first payment; the plan applies only once it is read back paid. */
export const startStripeCheckout = async (deps: PlanBillingDeps, s: StripeCheckoutStart): Promise<CheckoutResult<{ url: string; mode: GatewayMode }>> => {
  const gateway = await openStripeGateway(deps, s.store.partnerId)
  if (!gateway) return { ok: false, reason: 'BILLED_BY_PARTNER' }
  const { store, sub, plan, interval, amount, trialEnd } = s
  try {
    let customer = sub.stripe_mode === gateway.mode ? sub.stripe_customer_id : null
    if (!customer) {
      // Committed before anything that makes Stripe send events about it (SAAS §7.2).
      customer = (await gateway.api.createStoreCustomer({ storeId: store.id, partnerId: store.partnerId, name: store.name, email: store.email })).id
      const made = customer
      await withSystemScope(deps.sql, (tx) => saveStripePlanCustomer(tx, store.id, made, gateway.mode))
    }
    const product = await gateway.api.ensurePlanProduct({ id: plan.id, name: plan.name })
    const metadata = { store_id: store.id, partner_id: store.partnerId, plan_id: plan.id, plan_version: String(plan.version), interval }
    const session = await gateway.api.createCheckout(
      { customer, price: { product, currency: sub.currency, amount, interval }, metadata, trialEnd, successUrl: `${s.returnUrl}?stripe_session={CHECKOUT_SESSION_ID}`, cancelUrl: s.returnUrl },
      `plan-checkout:${store.id}:${sub.billing_revision}:${gateway.mode}:${plan.id}:${plan.version}:${interval}${trialEnd ? `:${trialEnd.getTime()}` : ''}`,
    )
    if (!session.url || !isStripeUrl(session.url)) return { ok: false, reason: 'PROVIDER_UNAVAILABLE' }
    return { ok: true, value: { url: session.url, mode: gateway.mode } }
  } catch (error) {
    return refusalOf(error)
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * A completed Checkout, read back: its subscription is this store's, on its customer, at its plan's own price. Null when
 * it isn't (or isn't paid); 'none' when it was settled already.
 */
const settleCheckout = async (deps: PlanBillingDeps, gateway: StripeGateway, partnerId: string, session: StripeCheckoutSession, storeId?: string): Promise<'started' | 'scheduled' | 'none' | null> => {
  const forStore = session.metadata?.['store_id'] ?? ''
  if (!uuid.test(forStore) || (storeId && forStore !== storeId) || session.status !== 'complete' || !session.subscription) return null
  const s = await gateway.api.subscription(session.subscription)
  if (s.status !== 'active' && s.status !== 'trialing') return null
  const card = await gateway.api.subscriptionCard(s.id)
  const invoice = s.latest_invoice ? await invoiceOf(gateway.api, s.latest_invoice) : null
  const at = deps.now()
  const settled = await withSystemScope(deps.sql, async (tx) => {
    const row = await selectBillingSubscription(tx, forStore, true)
    if (!row || row.partner_id !== partnerId || row.stripe_mode !== gateway.mode || row.stripe_customer_id !== s.customer) return null
    if (row.stripe_subscription_id === s.id) return 'none'
    const m = s.metadata
    const interval = m['interval'] === 'year' ? 'year' : 'month'
    const version = Number(m['plan_version'])
    const item = s.items.data[0]
    const planId = m['plan_id'] ?? ''
    const plan = uuid.test(planId) ? await selectLivePlan(tx, partnerId, planId) : null
    const price = plan && Number.isInteger(version) ? await selectPlanPrice(tx, plan.id, version, row.currency, interval) : null
    // What Stripe charges is the plan's own price, never what a session could have been made to say.
    if (!plan || price === null || item?.price.unit_amount !== price || item.price.currency.toUpperCase() !== row.currency) return null
    if (s.status === 'trialing' && row.trial_ends_at && row.cancel_at) return 'closing'
    if (s.status === 'trialing' && row.trial_ends_at) {
      const end = periodOf(s)?.periodEnd ?? row.trial_ends_at
      await bookTrial(tx, forStore, { planId: plan.id, planVersion: version, interval, amount: price, at: end, stripeSubscriptionId: s.id })
      if (card) await saveCard(tx, forStore, { brand: card.brand, last4: card.last4, expires: new Date(Date.UTC(card.exp_year, card.exp_month - 1, 1)) })
      return 'scheduled'
    }
    const period = periodOf(s) ?? { periodStart: at, periodEnd: row.period_end }
    await applyPlan(tx, forStore, { planId: plan.id, planVersion: version, interval, amount: price, subscriptionId: s.id, ...period, activate: true })
    if (card) await saveCard(tx, forStore, { brand: card.brand, last4: card.last4, expires: new Date(Date.UTC(card.exp_year, card.exp_month - 1, 1)) })
    if (keptInvoice(invoice) && invoice.customer === s.customer) await upsertStoreInvoice(tx, storeInvoiceOf(forStore, invoice, []))
    await toActive(deps, tx, forStore, at)
    return 'started'
  })
  if (settled !== 'closing') return settled
  // Paid for while its trial store was closing: ended now, so it never charges.
  await gateway.api.cancelNow(s.id)
  return 'none'
}

const toActive = async (deps: PlanBillingDeps, tx: ScopedSql, storeId: string, at: Date): Promise<void> => {
  const store = await selectStoreForUpdate(tx, storeId)
  if (store && (store.status === 'trial' || store.status === 'past_due')) {
    const done = await transitionStore(tx, store, { to: 'active' }, at)
    if (done.ok) await deps.activity.record(tx, systemEntry(store, 'store.paid', 'paid', [{ field: 'status', before: store.status, after: done.status }]))
  }
  await paidWhileSuspended(tx, storeId)
  await keepWithinPlan(tx, deps.activity, storeId, at)
}

/** The Owner back from Checkout: the session is read back from Stripe, and only then is the plan on. */
export const confirmStripeCheckout = async (deps: PlanBillingDeps, storeId: string, partnerId: string, mode: GatewayMode, sessionId: string): Promise<CheckoutResult<'started' | 'scheduled' | 'none'>> => {
  const gateway = await openStripeGateway(deps, partnerId, mode)
  if (!gateway) return { ok: false, reason: 'BILLED_BY_PARTNER' }
  try {
    const settled = await settleCheckout(deps, gateway, partnerId, await gateway.api.checkoutSession(sessionId), storeId)
    return settled ? { ok: true, value: settled } : { ok: false, reason: 'PAYMENT_FAILED' }
  } catch (error) {
    return refusalOf(error)
  }
}

// ---- Changing the card, nothing charged (#1949) ----

/** Every card saved or changed is logged under this action (storeBillingAudit.setPaymentMethod). */
export const cardChangedAudit = 'billing.payment_method_set'

/** Checkout in setup mode on the store's customer; the card applies only once the session is read back. */
export const startStripeCardSetup = async (deps: PlanBillingDeps, s: { storeId: string; partnerId: string; sub: BillingSubscriptionRow; returnUrl: string }): Promise<CheckoutResult<{ url: string; mode: GatewayMode }>> => {
  const { sub } = s
  if (!onPartnerStripe(sub) || !sub.stripe_customer_id) return { ok: false, reason: 'NO_SUBSCRIPTION' }
  const gateway = await openStripeGateway(deps, s.partnerId, sub.stripe_mode)
  if (!gateway) return { ok: false, reason: 'BILLED_BY_PARTNER' }
  try {
    const metadata = { store_id: s.storeId, partner_id: s.partnerId, subscription_id: sub.stripe_subscription_id }
    const session = await gateway.api.createCardSetup(
      { customer: sub.stripe_customer_id, metadata, successUrl: `${s.returnUrl}?stripe_card={CHECKOUT_SESSION_ID}`, cancelUrl: s.returnUrl },
      `card-setup:${s.storeId}:${sub.billing_revision}:${deps.now().getTime()}`,
    )
    if (!session.url || !isStripeUrl(session.url)) return { ok: false, reason: 'PROVIDER_UNAVAILABLE' }
    return { ok: true, value: { url: session.url, mode: gateway.mode } }
  } catch (error) {
    return refusalOf(error)
  }
}

export interface CardChanged {
  store: { id: string; partner_id: string; name: string }
  before: string | null
  after: string
}

/**
 * A completed setup Checkout, read back: its card becomes the one the store's subscription renews on. Null when it
 * isn't this store's (or isn't complete); 'none' when the subscription already renewed on it.
 */
const settleCardSetup = async (deps: PlanBillingDeps, gateway: StripeGateway, partnerId: string, session: StripeCheckoutSession, storeId?: string): Promise<CardChanged | 'none' | null> => {
  const forStore = session.metadata?.['store_id'] ?? ''
  const subscriptionId = session.metadata?.['subscription_id'] ?? ''
  if (!uuid.test(forStore) || (storeId && forStore !== storeId) || session.status !== 'complete' || !session.setup_intent || !session.customer) return null
  const intent = await gateway.api.setupIntent(session.setup_intent)
  if (intent.status !== 'succeeded' || !intent.payment_method || intent.customer !== session.customer) return null
  const row = await withSystemScope(deps.sql, (tx) => selectBillingSubscription(tx, forStore))
  if (!row || row.partner_id !== partnerId || row.stripe_mode !== gateway.mode || row.stripe_customer_id !== session.customer || row.stripe_subscription_id !== subscriptionId) return null
  const { card, changed } = await gateway.api.setSubscriptionCard(subscriptionId, intent.payment_method)
  if (!card) return null
  const expires = new Date(Date.UTC(card.exp_year, card.exp_month - 1, 1))
  // Saved again when the subscription took the card but the store's copy didn't, so a retry heals it; logged once.
  if (row.payment_method_brand !== card.brand || row.payment_method_last4 !== card.last4 || row.payment_method_expires?.getTime() !== expires.getTime()) {
    await withSystemScope(deps.sql, (tx) => saveCard(tx, forStore, { brand: card.brand, last4: card.last4, expires }))
  }
  if (!changed) return 'none'
  const store = { id: forStore, partner_id: partnerId, name: row.store_name }
  return { store, before: row.payment_method_last4 ? `${row.payment_method_brand ?? ''} ${row.payment_method_last4}` : null, after: `${card.brand} ${card.last4}` }
}

/** The card change logged as Stripe's when its webhook settles it before the Owner is back. */
const cardFromWebhook = async (deps: PlanBillingDeps, gateway: StripeGateway, partnerId: string, session: StripeCheckoutSession): Promise<'followed' | 'none' | null> => {
  const changed = await settleCardSetup(deps, gateway, partnerId, session)
  if (changed === null || changed === 'none') return changed
  await withSystemScope(deps.sql, (tx) => deps.activity.record(tx, systemEntry(changed.store, cardChangedAudit, 'card_updated', [{ field: 'card_last4', before: changed.before, after: changed.after }])))
  return 'followed'
}

/** The Owner back from a setup Checkout: read back from Stripe, and only then does the subscription renew on the new card. */
export const confirmStripeCardSetup = async (deps: PlanBillingDeps, storeId: string, partnerId: string, mode: GatewayMode, sessionId: string): Promise<CheckoutResult<CardChanged | 'none'>> => {
  const gateway = await openStripeGateway(deps, partnerId, mode)
  if (!gateway) return { ok: false, reason: 'BILLED_BY_PARTNER' }
  try {
    const session = await gateway.api.checkoutSession(sessionId)
    if (session.mode !== 'setup') return { ok: false, reason: 'INVALID_INPUT' }
    const settled = await settleCardSetup(deps, gateway, partnerId, session, storeId)
    return settled ? { ok: true, value: settled } : { ok: false, reason: 'PAYMENT_FAILED' }
  } catch (error) {
    return refusalOf(error)
  }
}

/** A subscription still in its trial, ended now: it never charges. */
export const cancelStripeBeforeStart = async (deps: PlanBillingDeps, sub: BillingSubscriptionRow): Promise<CheckoutResult<null>> => {
  if (!onPartnerStripe(sub)) return { ok: true, value: null }
  const gateway = await openStripeGateway(deps, sub.partner_id, sub.stripe_mode)
  if (!gateway) return { ok: false, reason: 'BILLED_BY_PARTNER' }
  try {
    await gateway.api.cancelNow(sub.stripe_subscription_id)
    return { ok: true, value: null }
  } catch (error) {
    return refusalOf(error)
  }
}

// ---- Following the subscription ----

/** The store as Stripe has its subscription now (dunning.ts's rules), with its latest invoice kept. */
const followSubscription = async (deps: PlanBillingDeps, gateway: StripeGateway, partnerId: string, subscriptionId: string): Promise<'followed' | 'unknown'> => {
  const s = await gateway.api.subscription(subscriptionId)
  const invoice = s.latest_invoice ? await invoiceOf(gateway.api, s.latest_invoice) : null
  const storeId = s.metadata['store_id'] ?? ''
  if (!uuid.test(storeId)) return 'unknown'
  return withSystemScope(deps.sql, async (tx) => {
    const row = await selectStoreBySubscription(tx, storeId, s.id)
    if (!row || row.partner_id !== partnerId || row.stripe_mode !== gateway.mode) return 'unknown'
    if (!(await applyStoreSubscription(tx, s, deps.activity, deps.now()))) return 'unknown'
    if (keptInvoice(invoice) && invoice.customer === s.customer && !(s.status === 'trialing' && trialsZero(invoice))) await upsertStoreInvoice(tx, storeInvoiceOf(storeId, invoice, []))
    return 'followed'
  })
}

/** One store's subscription on its partner's Stripe read back and followed; nothing when it has none or its keys are gone. */
export const followStripeStore = async (deps: PlanBillingDeps, sub: BillingSubscriptionRow): Promise<'followed' | 'unknown'> => {
  if (!onPartnerStripe(sub)) return 'unknown'
  const gateway = await openStripeGateway(deps, sub.partner_id, sub.stripe_mode)
  return gateway ? followSubscription(deps, gateway, sub.partner_id, sub.stripe_subscription_id) : 'unknown'
}

/** An invoice on the partner's account: kept for the store whose customer it is, and that store's subscription followed. */
const followInvoice = async (deps: PlanBillingDeps, gateway: StripeGateway, partnerId: string, invoiceId: string): Promise<'followed' | 'unknown'> => {
  const invoice = await invoiceOf(gateway.api, invoiceId)
  const store = await withSystemScope(deps.sql, (tx) => selectStoreByStripeCustomer(tx, partnerId, invoice.customer))
  if (!store || store.stripe_mode !== gateway.mode) return 'unknown'
  const sub = await withSystemScope(deps.sql, (tx) => selectBillingSubscription(tx, store.store_id))
  const beforeCharge = !sub?.stripe_subscription_id || paidInTrial(sub)
  if (keptInvoice(invoice) && !(beforeCharge && trialsZero(invoice))) await withSystemScope(deps.sql, (tx) => upsertStoreInvoice(tx, storeInvoiceOf(store.store_id, invoice, [])))
  return sub?.stripe_subscription_id ? followSubscription(deps, gateway, partnerId, sub.stripe_subscription_id) : 'followed'
}

/**
 * A webhook on the partner's own address (`hooks.<host>/stripe/partner/<partner>`), signed with the webhook secret of
 * whichever of its modes sent it. The event only says what to read back; its id is kept once handled.
 */
export const settleFromStripePlanWebhook = async (deps: PlanBillingDeps, partnerId: string, body: string, signature: string | null): Promise<'settled' | 'ignored' | 'duplicate' | 'invalid'> => {
  for (const mode of ['live', 'test'] as const) {
    const gateway = await openStripeGateway(deps, partnerId, mode)
    if (!gateway || !(await verifySignature(body, signature, gateway.keys.webhookSecret, deps.now()))) continue
    let json: unknown
    try {
      json = JSON.parse(body)
    } catch {
      return 'invalid'
    }
    const event = eventSchema.safeParse(json)
    if (!event.success || event.data.account) return 'ignored'
    const { type, data } = event.data
    let followed: 'started' | 'scheduled' | 'none' | 'followed' | 'unknown' | null = 'unknown'
    if (type === 'checkout.session.completed') {
      const session = await gateway.api.checkoutSession(data.object.id)
      followed = session.mode === 'setup' ? await cardFromWebhook(deps, gateway, partnerId, session) : await settleCheckout(deps, gateway, partnerId, session)
    } else if (type.startsWith('customer.subscription.')) followed = await followSubscription(deps, gateway, partnerId, data.object.id)
    else if (type.startsWith('invoice.')) followed = await followInvoice(deps, gateway, partnerId, data.object.id)
    if (followed === null || followed === 'unknown') return 'ignored'
    const recorded = await withSystemScope(deps.sql, (tx) => insertBillingEvent(tx, { id: event.data.id, type, partnerId, storeId: null, at: deps.now() }))
    return recorded ? 'settled' : 'duplicate'
  }
  return 'invalid'
}
