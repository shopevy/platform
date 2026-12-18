import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { platformSchema } from '#apis/platform/schema'
import type { PartnerCaller } from '#auth/partnerCaller'
import type { PartnerRole } from '#auth/partnerPermissions'
import { secretBox, type SecretBox } from '#auth/secretBox'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { PaymentRefused, PaymentUnavailable } from '#core/payments'
import { withSystemScope } from '#db/scoped/index'
import { razorpayBilling, type RazorpayBilling, type RazorpaySubscription } from '#integrations/payments/index'
import { signPayload, stripePlanBilling, StripeRefused, type StripeCheckoutSession, type StripeInvoice, type StripePlanApi, type StripePlanBilling, type StripeSubscription } from '#integrations/stripe/index'
import { activityLog } from '#saas/activity/index'
import { createPartnerPlanProvidersService, createPartnerStripeService } from '#saas/billing/index'
import { handleStripePlanHook } from '#hooks/stripePlanBilling'
import { endTrials, followStoreSubscription, moveToChosenProvider, planFollowKind, queueProviderMoves, queueSubscriptionFollows } from '#saas/storeBilling/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// Card #1943 (SAAS §7.5): a merchant whose plan is in any currency but INR pays its partner through Stripe Billing on the
// partner's own account. The partner connects its key; the Owner's first payment is Stripe Checkout; changes are #329's
// Stripe path with the partner's key; Stripe renews, and the platform follows it, read back from Stripe.

let db: TestDatabase
let t: Tenants
let secrets: SecretBox
let clock = new Date('2026-11-10T00:00:00Z')
const day = 86_400_000
const facts = { requestId: 'r', ip: null, userAgent: null }
const plans = { free: '', growth: '', big: '', inr: '', other: '' }
const people = { owner: '', trialOwner: '', otherOwner: '' }
const cookies = { owner: '', trialOwner: '', otherOwner: '' }
type Who = keyof typeof people
const keys = { secretKey: 'sk_test_AbCdEf1234567890', webhookSecret: 'whsec_TestSecretValue123' }
const otherKeys = { secretKey: 'sk_test_OtherAccount0000', webhookSecret: 'whsec_OtherSecretValue12' }

// ---- Stripe, as far as plan billing reads and writes it ----

let n = 0
const seconds = (d: Date) => Math.floor(d.getTime() / 1000)
const sid = (prefix: string) => `${prefix}_T${String((n += 1)).padStart(12, '0')}`
const st = {
  sessions: new Map<string, StripeCheckoutSession & { price: { amount: number; currency: string; interval: string }; trialEnd: Date | null }>(),
  subs: new Map<string, StripeSubscription>(),
  invoices: new Map<string, StripeInvoice>(),
  calls: [] as string[],
  refuseKeys: false,
  /** A restricted key without Subscriptions read: Stripe refuses it, though the subscription is on its account. */
  noSubscriptionRead: false,
  declineChange: false,
  refuseCancel: false,
  /** Objects the key of another account can't read. */
  account: new Map<string, string>(),
  /** Setup-mode sessions (#1949), the card each saves, and the card each subscription renews on. */
  setups: new Map<string, StripeCheckoutSession>(),
  intents: new Map<string, { id: string; status: string; customer: string | null; payment_method: string | null }>(),
  methods: new Map<string, { brand: string; last4: string; exp_month: number; exp_year: number }>(),
  renewsOn: new Map<string, string>(),
}
const invoiceFor = (sub: StripeSubscription, amount: number, reason: string, start: Date, end: Date): StripeInvoice => {
  const invoice: StripeInvoice = {
    id: sid('in'),
    number: `NS-${n}`,
    customer: sub.customer,
    status: 'paid',
    billing_reason: reason,
    amount_due: amount,
    amount_paid: amount,
    currency: 'usd',
    attempt_count: 1,
    created: seconds(clock),
    status_transitions: { paid_at: seconds(clock), finalized_at: seconds(clock) },
    metadata: {},
    lines: { data: [{ id: sid('il'), description: 'Growth plan', amount, proration: reason === 'subscription_update', period: { start: seconds(start), end: seconds(end) } }], has_more: false },
  }
  st.invoices.set(invoice.id, invoice)
  st.account.set(invoice.id, keys.secretKey)
  sub.latest_invoice = invoice.id
  return invoice
}
const own = (secretKey: string, id: string) => {
  if (st.account.get(id) !== secretKey) throw new StripeRefused('resource_missing')
}
const fakeFor: StripePlanBilling = (secretKey) => {
  const real = stripePlanBilling({ fetchImpl: () => Promise.reject(new Error('test: no network')) })(secretKey)
  const api: StripePlanApi = {
    ...real,
    verify: async () => {
      if (st.refuseKeys) throw new StripeRefused('api_key_expired')
    },
    createStoreCustomer: async ({ storeId }) => {
      const id = `cus_${storeId.replaceAll('-', '').slice(0, 12)}`
      st.account.set(id, secretKey)
      return { id }
    },
    updateCustomer: async () => undefined,
    ensurePlanProduct: async ({ id }) => `dfplan_${id.replaceAll('-', '')}`,
    createCheckout: async ({ customer, price, metadata, trialEnd: until }) => {
      if (until && until.getTime() < clock.getTime() + 2 * day) throw new StripeRefused('parameter_invalid_integer')
      const session = { id: sid('cs_test'), status: 'open' as const, payment_status: 'unpaid', customer, subscription: null, url: `https://checkout.stripe.com/c/pay/${n}`, metadata, price: { amount: price.amount, currency: price.currency, interval: price.interval }, trialEnd: until ?? null }
      st.sessions.set(session.id, session)
      st.account.set(session.id, secretKey)
      return session
    },
    checkoutSession: async (id) => {
      own(secretKey, id)
      const s = st.sessions.get(id) ?? st.setups.get(id)
      if (!s) throw new StripeRefused('resource_missing')
      return { ...s }
    },
    createCardSetup: async ({ customer, metadata }) => {
      const session: StripeCheckoutSession = { id: sid('cs_test'), mode: 'setup', status: 'open', customer, subscription: null, setup_intent: null, url: `https://checkout.stripe.com/c/pay/${n}`, metadata }
      st.setups.set(session.id, session)
      st.account.set(session.id, secretKey)
      return session
    },
    setupIntent: async (id) => {
      own(secretKey, id)
      const i = st.intents.get(id)
      if (!i) throw new StripeRefused('resource_missing')
      return { ...i }
    },
    setSubscriptionCard: async (subscriptionId, paymentMethodId) => {
      own(secretKey, subscriptionId)
      const changed = st.renewsOn.get(subscriptionId) !== paymentMethodId
      if (changed) st.calls.push(`renew_on:${subscriptionId}:${paymentMethodId}`)
      st.renewsOn.set(subscriptionId, paymentMethodId)
      return { card: st.methods.get(paymentMethodId) ?? null, changed }
    },
    subscription: async (id) => {
      if (st.noSubscriptionRead) throw new StripeRefused('invalid_request_error')
      own(secretKey, id)
      const s = st.subs.get(id)
      if (!s) throw new StripeRefused('resource_missing')
      return structuredClone(s)
    },
    subscriptionCard: async () => ({ brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 }),
    invoice: async (id) => {
      own(secretKey, id)
      const i = st.invoices.get(id)
      if (!i) throw new StripeRefused('resource_missing')
      return structuredClone({ ...i, invoice_pdf: `https://pay.stripe.com/invoice/${id}/pdf` })
    },
    changeSubscription: async (current, { price, metadata }) => {
      st.calls.push(`change:${current.id}:${price.amount}`)
      if (st.declineChange) throw new StripeRefused('card_declined')
      const s = st.subs.get(current.id)
      if (!s) throw new StripeRefused('resource_missing')
      s.metadata = metadata
      const item = s.items.data[0]
      if (item) item.price = { id: sid('price'), currency: price.currency.toLowerCase(), unit_amount: price.amount }
      invoiceFor(s, s.status === 'trialing' ? 0 : price.amount, 'subscription_update', clock, new Date((s.current_period_end ?? 0) * 1000))
      return structuredClone(s)
    },
    scheduleChange: async (current) => {
      st.calls.push(`schedule:${current.id}`)
      const s = st.subs.get(current.id)
      if (s) s.schedule = sid('sub_sched')
      return s?.schedule ?? ''
    },
    releaseSchedule: async (id) => {
      st.calls.push(`release:${id}`)
      for (const s of st.subs.values()) if (s.schedule === id) s.schedule = null
    },
    cancelNow: async (id) => {
      st.calls.push(`cancel_now:${id}`)
      const s = st.subs.get(id)
      if (s) s.status = 'canceled'
    },
    cancelAtPeriodEnd: async (id) => {
      st.calls.push(`cancel_at_period_end:${id}`)
      if (st.refuseCancel) throw new StripeRefused('invalid_request_error')
      const s = st.subs.get(id)
      if (!s) throw new StripeRefused('resource_missing')
      s.cancel_at_period_end = true
      return structuredClone(s)
    },
  }
  return api
}

/** The Owner saves a card on Stripe's setup page; `succeeded: false` is a card Stripe refused, leaving the session open. */
const saveOnStripe = (url: string, last4: string, succeeded = true) => {
  const session = [...st.setups.values()].find((s) => s.url === url)
  if (!session) throw new Error('no setup session')
  const pm = sid('pm')
  st.methods.set(pm, { brand: 'mastercard', last4, exp_month: 8, exp_year: 2029 })
  const seti = sid('seti')
  st.intents.set(seti, { id: seti, status: succeeded ? 'succeeded' : 'requires_payment_method', customer: session.customer ?? null, payment_method: succeeded ? pm : null })
  st.account.set(seti, keys.secretKey)
  Object.assign(session, { status: succeeded ? 'complete' : 'open', setup_intent: seti })
  return session.id
}

/** The Owner pays on Stripe's page: the session completes, its subscription active at the price it was made with, or trialing until its trial ends. */
const pay = (sessionId: string, override: { amount?: number } = {}) => {
  const session = st.sessions.get(sessionId)
  if (!session?.customer) throw new Error('no session')
  const amount = override.amount ?? session.price.amount
  const end = session.trialEnd ?? new Date(clock.getTime() + 30 * day)
  const sub: StripeSubscription = {
    id: sid('sub'),
    customer: session.customer,
    status: session.trialEnd ? 'trialing' : 'active',
    current_period_start: seconds(clock),
    current_period_end: seconds(end),
    metadata: session.metadata ?? {},
    schedule: null,
    latest_invoice: null,
    items: { data: [{ id: sid('si'), price: { id: sid('price'), currency: session.price.currency.toLowerCase(), unit_amount: amount } }] },
  }
  st.subs.set(sub.id, sub)
  st.account.set(sub.id, keys.secretKey)
  invoiceFor(sub, session.trialEnd ? 0 : amount, 'subscription_create', clock, end)
  Object.assign(session, { status: 'complete', payment_status: 'paid', subscription: sub.id })
  return sub.id
}

const signed = async (event: Record<string, unknown>, secret = keys.webhookSecret) => {
  const body = JSON.stringify(event)
  const ts = seconds(clock)
  return { body, header: `t=${ts},v1=${await signPayload(secret, ts, body)}` }
}
const hook = async (partnerId: string, event: Record<string, unknown>, secret = keys.webhookSecret) => {
  const { body, header } = await signed(event, secret)
  const request = new Request(`https://hooks.example/stripe/partner/${partnerId}`, { method: 'POST', body, headers: { 'stripe-signature': header } })
  return handleStripePlanHook(request, { partnerId }, deps(), async () => true)
}
const event = (type: string, objectId: string, object = 'subscription') => ({ id: sid('evt'), type, data: { object: { id: objectId, object } } })

// ---- The world ----

const user = async (partnerId: string, email: string) => (await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${partnerId}, ${email}, 'Owner', 'active') returning id`)[0]?.id ?? ''
const plan = async (partnerId: string, name: string, monthly: number, currency = 'USD') => {
  const pid = (await db.sql<{ id: string }[]>`insert into plan (partner_id, name, status) values (${partnerId}, ${name}, 'live') returning id`)[0]?.id ?? ''
  await db.sql`insert into plan_price (plan_id, partner_id, version, currency, monthly_amount, yearly_amount) values (${pid}, ${partnerId}, 1, ${currency}, ${monthly}, ${monthly * 10})`
  await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) values (${pid}, ${partnerId}, 1, 'products', 1000), (${pid}, ${partnerId}, 1, 'staff', 2147483647)`
  return pid
}
const subscribe = async (storeId: string, partnerId: string, planId: string, status: 'trial' | 'active', amount: number, periodStart: Date, periodEnd: Date, currency = 'USD') => {
  await db.sql`update store set plan_id = ${planId}, status = ${status}, past_due_since = null, trial_ends_at = ${status === 'trial' ? periodEnd : null} where id = ${storeId}`
  await db.sql`
    insert into store_subscription (store_id, partner_id, plan_id, plan_version, status, interval, currency, amount, period_start, period_end, trial_ends_at)
    values (${storeId}, ${partnerId}, ${planId}, 1, ${status}, 'month', ${currency}, ${amount}, ${periodStart}, ${periodEnd}, ${status === 'trial' ? periodEnd : null})
    on conflict (store_id) do update set plan_id = excluded.plan_id, plan_version = 1, status = excluded.status, amount = excluded.amount, interval = 'month', currency = excluded.currency,
      period_start = excluded.period_start, period_end = excluded.period_end, trial_ends_at = excluded.trial_ends_at, next_plan_id = null, next_plan_version = null,
      next_interval = null, change_at = null, cancel_at = null, razorpay_subscription_id = null, razorpay_customer_id = null, razorpay_mode = null, stripe_customer_id = null,
      stripe_subscription_id = null, stripe_mode = null, payment_method_label = null, payment_method_brand = null, payment_method_last4 = null, payment_method_expires = null,
      billing_claim = null, billing_claim_until = null`
}

const callerOf = (partnerId: string, role: PartnerRole): PartnerCaller => ({
  role,
  user: { id: crypto.randomUUID(), name: 'Maya Chen', email: 'maya@a.example' },
  staff: null,
  partner: { id: partnerId, name: partnerId === t.partnerA ? 'Northstar Commerce' : 'Bazaar Cloud', product: 'Shops', host: null, state: 'live' },
})
const platform = async <T>(source: string, caller: PartnerCaller, variables: Record<string, unknown> = {}) => {
  const stripeBilling = createPartnerStripeService({ sql: db.sql, caller, facts, activity: activityLog, secrets, stripe: fakeFor, hooksHost: 'hooks.example', now: () => clock })
  const planProviders = createPartnerPlanProvidersService({ sql: db.sql, caller, facts, activity: activityLog, now: () => clock })
  const result = await graphql({ schema: platformSchema as GraphQLSchema, source, variableValues: variables, contextValue: { caller, stripeBilling, planProviders } })
  return { data: (result.data ?? null) as T | null, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const listProviders = '{ planProviders { stripeConnected currencies { currency provider stores { razorpay stripe } } } }'
const setProvider = (partnerId: string, currency: string, provider: string, role: PartnerRole = 'partner-finance') =>
  platform<{ setPlanProvider: { ok: boolean; reason: string | null } }>('mutation P($c: String!, $p: String!) { setPlanProvider(currency: $c, provider: $p) { ok reason } }', callerOf(partnerId, role), { c: currency, p: provider })
const connect = (partnerId: string, role: PartnerRole = 'partner-finance', k = keys, mode = 'test') =>
  platform<{ connectStripeBilling: { ok: boolean; reason: string | null } }>(
    'mutation C($m: String!, $s: String!, $w: String!) { connectStripeBilling(mode: $m, secretKey: $s, webhookSecret: $w) { ok reason } }',
    callerOf(partnerId, role),
    { m: mode, s: k.secretKey, w: k.webhookSecret },
  )

const storeOf = (who: Who) => (who === 'trialOwner' ? t.storeA2 : who === 'otherOwner' ? t.storeB1 : t.storeA1)
const store = async (source: string, who: Who, variables: Record<string, unknown> = {}) => {
  const partnerId = who === 'otherOwner' ? t.partnerB : t.partnerA
  const headers = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: storeOf(who) }
  const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), partnerId, clock, activityLog, facts)
  const contextValue: StoreContext = { standing, partnerId, sql: db.sql, activity: activityLog, facts, secrets, host: 'store.example', razorpayBilling: razorpayBilling(), stripePlanBilling: fakeFor, now: () => clock }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue, variableValues: variables })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const q = {
  start: 'mutation S($p: ID!) { startStripePlanPayment(planId: $p, interval: MONTH) { url mode } }',
  confirm: 'mutation C($s: String!) { confirmStripePlanPayment(sessionId: $s) { outcome subscription { status plan { id } card { brand last4 } } } }',
  razorpayStart: 'mutation R($p: ID!) { startPlanPayment(planId: $p, interval: MONTH) { keyId } }',
  change: 'mutation P($p: ID!, $w: PlanChangeWhen!) { changePlan(planId: $p, interval: MONTH, when: $w) { status plan { id } scheduled { plan { id } } } }',
  payments: '{ planPayments { available provider mode subscribed } }',
  invoices: '{ invoices { nodes { id kind status amount { amount currency } } } }',
  close: 'mutation { cancelStore { cancelAt } }',
}
// The partner's Razorpay, as far as a provider move reads and cancels it.
const rzKeys = { keyId: 'rzp_test_AbCdEf123456', keySecret: 'secret_test_value', webhookSecret: 'hook_secret_value' }
const rz = { subs: new Map<string, RazorpaySubscription>(), calls: [] as string[], cancel: 'ok' as 'ok' | 'unavailable' | 'refused' }
const razorpayFake: RazorpayBilling = {
  ...razorpayBilling({ fetchImpl: () => Promise.reject(new Error('test: no network')) }),
  subscription: async (_k, id) => {
    const s = rz.subs.get(id)
    if (!s) throw new PaymentRefused('answered 404')
    return { ...s }
  },
  cancelAtCycleEnd: async (_k, id) => {
    rz.calls.push(`cancel_at_cycle_end:${id}`)
    if (rz.cancel === 'unavailable') throw new PaymentUnavailable('answered 503')
    const s = rz.subs.get(id)
    if (!s || rz.cancel === 'refused') throw new PaymentRefused('answered 400')
    return { ...s }
  },
  cancelNow: async (_k, id) => {
    rz.calls.push(`cancel_now:${id}`)
    const s = rz.subs.get(id)
    if (!s || rz.cancel === 'unavailable') throw new PaymentUnavailable('answered 503')
    s.status = 'cancelled'
    return { ...s }
  },
}
const connectRazorpay = async (partnerId: string) =>
  db.sql`insert into partner_credential (partner_id, kind, provider, name, key_enc, key_prefix, settings, status, created_by)
    values (${partnerId}, 'billing', 'razorpay', 'Razorpay test', ${await secrets.seal(JSON.stringify(rzKeys))}, 'rzp_test_••••3456', '{"mode":"test"}', 'ok', 'Maya')`
/** A running Razorpay subscription on the store, in the currency its subscription row already has. */
const onRazorpay = async (storeId: string) => {
  const id = `sub_T${String((n += 1)).padStart(6, '0')}`
  rz.subs.set(id, { id, status: 'active', plan_id: 'plan_T000001', customer_id: null, current_start: null, current_end: null, start_at: null, paid_count: 1, notes: { df_store_id: storeId } })
  await db.sql`update store_subscription set status = 'active', razorpay_subscription_id = ${id}, razorpay_mode = 'test' where store_id = ${storeId}`
  return id
}
const razorpayOf = async (storeId: string) =>
  (await db.sql<{ razorpay_subscription_id: string | null; plan_id: string }[]>`select razorpay_subscription_id, plan_id from store_subscription where store_id = ${storeId}`)[0]
const deps = () => ({ sql: db.sql, api: razorpayFake, stripe: fakeFor, secrets, activity: activityLog, now: () => clock })

const sessionOf = (url: string) => [...st.sessions.values()].find((s) => s.url === url)?.id ?? ''
/** The Owner picks a plan, pays on Stripe's page and comes back: the store is on it, with its subscription. */
const subscribeVia = async (who: Who, planId: string) => {
  const started = (await store(q.start, who, { p: planId })).data?.['startStripePlanPayment'] as { url: string }
  const session = sessionOf(started.url)
  const subscriptionId = pay(session)
  await store(q.confirm, who, { s: session })
  return subscriptionId
}
const subRow = async (storeId: string) =>
  (await db.sql<{ status: string; plan_id: string; period_end: Date; stripe_subscription_id: string | null; stripe_customer_id: string | null; stripe_mode: string | null; payment_method_last4: string | null; next_plan_id: string | null; cancel_at: Date | null }[]>`
    select status, plan_id, period_end, stripe_subscription_id, stripe_customer_id, stripe_mode, payment_method_last4, next_plan_id, cancel_at from store_subscription where store_id = ${storeId}`)[0]
/** The trial ended two days ago with nothing paid: the store is past due (SAAS §4.2). */
const endTrialUnpaid = async (storeId: string, endedAt = new Date(clock.getTime() - 2 * day)) => {
  await db.sql`update store_subscription set status = 'past_due', trial_ends_at = ${endedAt}, period_end = ${endedAt} where store_id = ${storeId}`
  await db.sql`update store set status = 'past_due', past_due_since = ${endedAt}, trial_ends_at = ${endedAt} where id = ${storeId}`
}
/** Where the store is in its trial, with any plan paid for in it. */
const trialRow = async (storeId: string) =>
  (await db.sql<{ status: string; plan_id: string; next_plan_id: string | null; trial_ends_at: Date | null; period_end: Date; subscription_id: string | null; store_status: string; store_trial_ends_at: Date | null }[]>`
    select sub.status, sub.plan_id, sub.next_plan_id, sub.trial_ends_at, sub.period_end, coalesce(sub.razorpay_subscription_id, sub.stripe_subscription_id) as subscription_id,
      s.status as store_status, s.trial_ends_at as store_trial_ends_at
    from store_subscription sub join store s on s.id = sub.store_id where sub.store_id = ${storeId}`)[0]
const trialEnd = new Date('2026-11-15T00:00:00Z')
const storeStatus = async (storeId: string) => (await db.sql<{ status: string }[]>`select status from store where id = ${storeId}`)[0]?.status
const invoiceCount = async (storeId: string) => (await db.sql`select 1 from invoice where store_id = ${storeId}`).length

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(Buffer.alloc(32, 7).toString('base64'))
  plans.free = await plan(t.partnerA, 'Free', 0)
  plans.growth = await plan(t.partnerA, 'Growth', 2_900)
  plans.big = await plan(t.partnerA, 'Big', 9_900)
  plans.inr = await plan(t.partnerA, 'Rupee', 99_900, 'INR')
  plans.other = await plan(t.partnerB, 'Other', 1_900)
  people.owner = await user(t.partnerA, 'owner@a1.example')
  people.trialOwner = await user(t.partnerA, 'owner@a2.example')
  people.otherOwner = await user(t.partnerB, 'owner@b1.example')
  await db.sql`insert into membership (user_id, store_id, role_key, status) values (${people.owner}, ${t.storeA1}, 'owner', 'active'), (${people.trialOwner}, ${t.storeA2}, 'owner', 'active'), (${people.otherOwner}, ${t.storeB1}, 'owner', 'active')`
  for (const who of Object.keys(people) as Who[]) cookies[who] = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: people[who], partnerId: who === 'otherOwner' ? t.partnerB : t.partnerA }, clock))
}, 120_000)

afterAll(async () => {
  await db?.drop()
})

beforeEach(async () => {
  clock = new Date('2026-11-10T00:00:00Z')
  Object.assign(st, { sessions: new Map(), subs: new Map(), invoices: new Map(), calls: [], refuseKeys: false, noSubscriptionRead: false, declineChange: false, refuseCancel: false, account: new Map(), setups: new Map(), intents: new Map(), methods: new Map(), renewsOn: new Map() })
  Object.assign(rz, { subs: new Map(), calls: [], cancel: 'ok' })
  await db.sql`delete from outbox where kind in ('plan.provider_switch', 'plan.provider_move')`
  await db.sql`delete from outbox where kind = ${planFollowKind}`
  await db.sql`delete from invoice`
  await db.sql`delete from billing_event`
  await db.sql`delete from partner_credential where kind = 'billing'`
  await db.sql`update partner set billing_mode = 'own', plan_providers = '{}'`
  await subscribe(t.storeA1, t.partnerA, plans.growth, 'trial', 2_900, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-15T00:00:00Z'))
  // A first payment starts today once the trial is over; storeA2 is the one still in its trial.
  await endTrialUnpaid(t.storeA1)
  await subscribe(t.storeA2, t.partnerA, plans.growth, 'trial', 2_900, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-15T00:00:00Z'))
  await subscribe(t.storeB1, t.partnerB, plans.other, 'trial', 1_900, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-15T00:00:00Z'))
})

describe('the partner’s Stripe account', () => {
  it('lets Owner and Finance connect a key Stripe accepts, sealed, shown only as its kind, mode and last four, and logged', async () => {
    expect((await connect(t.partnerA)).data?.connectStripeBilling).toEqual({ ok: true, reason: null })
    const account = (await platform<{ stripeBillingAccount: { webhookUrl: string; modes: { mode: string; connected: boolean; keyHint: string | null }[] } }>('{ stripeBillingAccount { webhookUrl modes { mode connected keyHint } } }', callerOf(t.partnerA, 'partner-read-only'))).data?.stripeBillingAccount
    expect(account?.webhookUrl).toBe(`https://hooks.example/stripe/partner/${t.partnerA}`)
    expect(account?.modes).toEqual([{ mode: 'live', connected: false, keyHint: null }, { mode: 'test', connected: true, keyHint: 'sk_test_••••7890' }])
    const [row] = await db.sql<{ key_enc: string; provider: string }[]>`select key_enc, provider from partner_credential where partner_id = ${t.partnerA} and kind = 'billing'`
    expect(row?.provider).toBe('stripe')
    expect(row?.key_enc).not.toContain(keys.secretKey)
    expect(JSON.stringify(account)).not.toContain(keys.secretKey)
    expect(await db.sql`select 1 from activity_log where partner_id = ${t.partnerA} and action = 'partner.stripe_connected'`).toHaveLength(1)
  })

  it('refuses a key of the other mode, a key Stripe refuses, and everyone but Owner and Finance', async () => {
    expect((await connect(t.partnerA, 'partner-finance', keys, 'live')).data?.connectStripeBilling.reason).toBe('INVALID_INPUT')
    expect((await connect(t.partnerA, 'partner-finance', { ...keys, webhookSecret: 'not-a-secret' })).data?.connectStripeBilling.reason).toBe('INVALID_INPUT')
    st.refuseKeys = true
    expect((await connect(t.partnerA)).data?.connectStripeBilling.reason).toBe('KEY_REJECTED')
    st.refuseKeys = false
    for (const role of ['partner-admin', 'partner-read-only', 'partner-support'] as const) expect((await connect(t.partnerA, role)).code).toBe('FORBIDDEN')
    expect(await db.sql`select 1 from partner_credential where kind = 'billing'`).toHaveLength(0)
  })

  it('shows one partner nothing of another’s, disconnects only its own, and forgets its stores’ subscriptions', async () => {
    await connect(t.partnerA)
    await subscribeVia('owner', plans.growth)
    const theirs = (await platform<{ stripeBillingAccount: { modes: { connected: boolean }[] } }>('{ stripeBillingAccount { modes { connected } } }', callerOf(t.partnerB, 'partner-owner'))).data?.stripeBillingAccount
    expect(theirs?.modes.every((m) => !m.connected)).toBe(true)
    const off = 'mutation D($m: String!) { disconnectStripeBilling(mode: $m) { ok reason } }'
    expect((await platform<{ disconnectStripeBilling: { reason: string } }>(off, callerOf(t.partnerB, 'partner-owner'), { m: 'test' })).data?.disconnectStripeBilling.reason).toBe('NOT_FOUND')
    expect((await subRow(t.storeA1))?.stripe_subscription_id).not.toBeNull()
    expect((await platform<{ disconnectStripeBilling: { ok: boolean } }>(off, callerOf(t.partnerA, 'partner-owner'), { m: 'test' })).data?.disconnectStripeBilling.ok).toBe(true)
    expect(await subRow(t.storeA1)).toMatchObject({ stripe_subscription_id: null, stripe_customer_id: null, stripe_mode: null })
  })

  it('keeps the stores’ subscriptions when the key is rotated on the same account, and forgets them for another account’s key', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    await connect(t.partnerA)
    expect((await subRow(t.storeA1))?.stripe_subscription_id).toBe(subscriptionId)
    await connect(t.partnerA, 'partner-finance', otherKeys)
    expect((await subRow(t.storeA1))?.stripe_subscription_id).toBeNull()
  })

  it('rejects a key Stripe refuses to read the subscriptions with, keeping the stores’ subscriptions', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    st.noSubscriptionRead = true
    expect((await connect(t.partnerA, 'partner-finance', { ...keys, secretKey: 'rk_test_NoSubsRead123456' })).data?.connectStripeBilling).toEqual({ ok: false, reason: 'KEY_REJECTED' })
    expect((await subRow(t.storeA1))?.stripe_subscription_id).toBe(subscriptionId)
    const [row] = await db.sql<{ key_prefix: string }[]>`select key_prefix from partner_credential where partner_id = ${t.partnerA} and kind = 'billing' and provider = 'stripe'`
    expect(row?.key_prefix).toBe('sk_test_••••7890')
  })
})

describe('which provider bills a store', () => {
  it('is Stripe for a plan in any currency but INR, and Razorpay for INR, until the partner chooses otherwise', async () => {
    expect((await store(q.payments, 'owner')).data?.['planPayments']).toEqual({ available: false, provider: 'stripe', mode: null, subscribed: false })
    expect((await store(q.start, 'owner', { p: plans.growth })).code).toBe('BILLED_BY_PARTNER')
    await connect(t.partnerA)
    expect((await store(q.payments, 'owner')).data?.['planPayments']).toEqual({ available: true, provider: 'stripe', mode: 'test', subscribed: false })
    // A USD store never goes through Razorpay's Checkout.
    expect((await store(q.razorpayStart, 'owner', { p: plans.growth })).code).toBe('INVALID_INPUT')
    await subscribe(t.storeA1, t.partnerA, plans.inr, 'trial', 99_900, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-15T00:00:00Z'), 'INR')
    expect((await store(q.payments, 'owner')).data?.['planPayments']).toEqual({ available: false, provider: 'razorpay', mode: null, subscribed: false })
    expect((await store(q.start, 'owner', { p: plans.inr })).code).toBe('BILLED_BY_PARTNER')
  })

  it('is the provider the partner chose for the currency (SAAS §7.6), set only by Owner and Finance, only to a connected one, and logged', async () => {
    await connect(t.partnerA)
    expect((await setProvider(t.partnerA, 'USD', 'razorpay')).data?.setPlanProvider.reason).toBe('NOT_CONNECTED')
    expect((await setProvider(t.partnerA, 'EUR', 'stripe')).data?.setPlanProvider.reason).toBe('NOT_FOUND')
    for (const role of ['partner-admin', 'partner-read-only', 'partner-support'] as const) expect((await setProvider(t.partnerA, 'INR', 'stripe', role)).code).toBe('FORBIDDEN')
    expect((await setProvider(t.partnerA, 'INR', 'stripe')).data?.setPlanProvider).toEqual({ ok: true, reason: null })
    const listed = (await platform<{ planProviders: { stripeConnected: boolean; currencies: { currency: string; provider: string }[] } }>(listProviders, callerOf(t.partnerA, 'partner-read-only'))).data?.planProviders
    expect(listed?.currencies.map((c) => [c.currency, c.provider])).toEqual([['INR', 'stripe'], ['USD', 'stripe']])
    expect(await db.sql`select 1 from activity_log where partner_id = ${t.partnerA} and action = 'partner.plan_provider_set'`).toHaveLength(1)
    // Another partner's choice and stores are its own.
    expect((await platform<{ planProviders: { currencies: { currency: string; provider: string }[] } }>(listProviders, callerOf(t.partnerB, 'partner-owner'))).data?.planProviders.currencies).toEqual([{ currency: 'USD', provider: 'stripe', stores: { razorpay: 0, stripe: 0 } }])
    await subscribe(t.storeA2, t.partnerA, plans.inr, 'trial', 99_900, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-15T00:00:00Z'), 'INR')
    expect((await store(q.payments, 'trialOwner')).data?.['planPayments']).toEqual({ available: true, provider: 'stripe', mode: 'test', subscribed: false })
    expect((await store(q.razorpayStart, 'trialOwner', { p: plans.inr })).code).toBe('INVALID_INPUT')
    await endTrialUnpaid(t.storeA2)
    await subscribeVia('trialOwner', plans.inr)
    expect(await subRow(t.storeA2)).toMatchObject({ status: 'active', plan_id: plans.inr, stripe_mode: 'test' })
  })

  it('moves every store still on the old provider: its subscription ends with its period there, and its Owners are asked to pay again', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    const before = await subRow(t.storeA1)
    await db.sql`insert into partner_credential (partner_id, kind, provider, name, key_enc, key_prefix, settings, status, created_by) values (${t.partnerA}, 'billing', 'razorpay', 'Razorpay test', 'v1.x.y', 'rzp_test_••••AbCd', '{"mode":"test"}', 'ok', 'Maya')`
    expect((await setProvider(t.partnerA, 'USD', 'razorpay')).data?.setPlanProvider.ok).toBe(true)
    const [queued] = await db.sql<{ payload: { currency: string; at: string } }[]>`select payload from outbox where partner_id = ${t.partnerA} and kind = 'plan.provider_switch'`
    expect(queued?.payload.currency).toBe('USD')
    // Until the move runs, the store makes no change on either provider.
    expect((await store(q.change, 'owner', { p: plans.big, w: 'NOW' })).code).toBe('CHANGE_IN_PROGRESS')
    expect(await queueProviderMoves(db.sql, t.partnerA, 'USD', queued?.payload.at ?? '')).toBe(1)
    expect(await moveToChosenProvider(deps(), t.storeA1)).toBe('moved')
    expect(st.calls).toContain(`cancel_at_period_end:${subscriptionId}`)
    expect(await subRow(t.storeA1)).toMatchObject({ status: 'active', plan_id: plans.growth, period_end: before?.period_end, stripe_subscription_id: null, stripe_customer_id: null, stripe_mode: null, payment_method_last4: null })
    expect(await db.sql`select 1 from activity_log where store_id = ${t.storeA1} and action = 'billing.provider_moved'`).toHaveLength(1)
    expect(await db.sql`select 1 from outbox where store_id = ${t.storeA1} and payload->>'template' = 'plan-provider-moved'`).toHaveLength(1)
    expect(await moveToChosenProvider(deps(), t.storeA1)).toBe('none')
    expect((await store(q.payments, 'owner')).data?.['planPayments']).toMatchObject({ provider: 'razorpay', subscribed: false })
    await db.sql`delete from outbox where kind in ('plan.provider_switch', 'plan.provider_move', 'email')`
  })

  it('moves each Razorpay store of the partner to Stripe, forgetting a subscription only once Razorpay shows it ending, and no other partner’s', async () => {
    const [start, end] = [new Date('2026-11-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z')]
    await connect(t.partnerA)
    await connectRazorpay(t.partnerA)
    await connectRazorpay(t.partnerB)
    await subscribe(t.storeA1, t.partnerA, plans.inr, 'active', 99_900, start, end, 'INR')
    await subscribe(t.storeA2, t.partnerA, plans.inr, 'active', 99_900, start, end, 'INR')
    await subscribe(t.storeB1, t.partnerB, plans.other, 'active', 1_900, start, end, 'INR')
    const [a1, a2, b1] = [await onRazorpay(t.storeA1), await onRazorpay(t.storeA2), await onRazorpay(t.storeB1)]
    expect((await setProvider(t.partnerA, 'INR', 'stripe')).data?.setPlanProvider.ok).toBe(true)
    const [queued] = await db.sql<{ payload: { at: string } }[]>`select payload from outbox where partner_id = ${t.partnerA} and kind = 'plan.provider_switch'`
    expect(await queueProviderMoves(db.sql, t.partnerA, 'INR', queued?.payload.at ?? '')).toBe(2)
    const moves = await db.sql<{ store_id: string }[]>`select store_id from outbox where kind = 'plan.provider_move'`
    expect(moves.map((m) => m.store_id).sort()).toEqual([t.storeA1, t.storeA2].sort())

    // Razorpay down, or refusing the cancel of a subscription still live: the move retries and the store keeps it.
    rz.cancel = 'unavailable'
    await expect(moveToChosenProvider(deps(), t.storeA1)).rejects.toThrow('razorpay unavailable')
    rz.cancel = 'refused'
    await expect(moveToChosenProvider(deps(), t.storeA1)).rejects.toThrow('razorpay refused the cancel')
    expect((await razorpayOf(t.storeA1))?.razorpay_subscription_id).toBe(a1)
    // A refusal for a subscription Razorpay shows cancelled is the move done.
    const ended = rz.subs.get(a1)
    if (ended) ended.status = 'cancelled'
    expect(await moveToChosenProvider(deps(), t.storeA1)).toBe('moved')
    // One started but never paid has no period to keep: Razorpay refuses a cycle-end cancel, so it is cancelled now.
    const unpaid = rz.subs.get(a2)
    if (unpaid) unpaid.status = 'created'
    expect(await moveToChosenProvider(deps(), t.storeA2)).toBe('moved')
    expect(rz.calls).toContain(`cancel_now:${a2}`)
    expect(rz.subs.get(a2)?.status).toBe('cancelled')
    for (const storeId of [t.storeA1, t.storeA2]) expect(await razorpayOf(storeId)).toEqual({ razorpay_subscription_id: null, plan_id: plans.inr })
    expect(await db.sql`select 1 from activity_log where store_id = ${t.storeA2} and action = 'billing.provider_moved'`).toHaveLength(1)
    // The other partner's store in the same currency is untouched.
    expect((await razorpayOf(t.storeB1))?.razorpay_subscription_id).toBe(b1)
    expect(rz.calls.some((c) => c.endsWith(b1))).toBe(false)
    expect(await moveToChosenProvider(deps(), t.storeB1)).toBe('none')
    expect((await store(q.payments, 'trialOwner')).data?.['planPayments']).toMatchObject({ provider: 'stripe', subscribed: false })
  })

  it('keeps a subscription it can’t show ending: a refused Stripe cancel, or the old provider’s keys disconnected', async () => {
    await connect(t.partnerA)
    await connectRazorpay(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    expect((await setProvider(t.partnerA, 'USD', 'razorpay')).data?.setPlanProvider.ok).toBe(true)
    st.refuseCancel = true
    await expect(moveToChosenProvider(deps(), t.storeA1)).rejects.toThrow('stripe refused')
    expect(await subRow(t.storeA1)).toMatchObject({ stripe_subscription_id: subscriptionId, stripe_mode: 'test' })
    expect((await store(q.change, 'owner', { p: plans.big, w: 'NOW' })).code).toBe('CHANGE_IN_PROGRESS')

    await subscribe(t.storeA2, t.partnerA, plans.inr, 'active', 99_900, new Date('2026-11-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'), 'INR')
    const running = await onRazorpay(t.storeA2)
    expect((await setProvider(t.partnerA, 'INR', 'stripe')).data?.setPlanProvider.ok).toBe(true)
    await db.sql`delete from partner_credential where partner_id = ${t.partnerA} and provider = 'razorpay'`
    await expect(moveToChosenProvider(deps(), t.storeA2)).rejects.toThrow('razorpay keys unavailable')
    expect((await razorpayOf(t.storeA2))?.razorpay_subscription_id).toBe(running)
  })
})

describe('the first payment', () => {
  it('opens Stripe Checkout on the plan’s own price; paid, the store is on the plan with its card and invoice', async () => {
    await connect(t.partnerA)
    await endTrialUnpaid(t.storeA2)
    const started = (await store(q.start, 'trialOwner', { p: plans.growth })).data?.['startStripePlanPayment'] as { url: string; mode: string }
    expect(started).toMatchObject({ mode: 'test', url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//) })
    expect(JSON.stringify(started)).not.toContain(keys.secretKey)
    const session = st.sessions.get(sessionOf(started.url))
    expect(session?.price).toEqual({ amount: 2_900, currency: 'USD', interval: 'month' })
    expect(session?.metadata).toMatchObject({ store_id: t.storeA2, plan_id: plans.growth })
    expect(await storeStatus(t.storeA2)).toBe('past_due')
    // Not paid yet: the return alone changes nothing.
    expect((await store(q.confirm, 'trialOwner', { s: session?.id })).code).toBe('PAYMENT_FAILED')
    const subscriptionId = pay(session?.id ?? '')
    const confirmed = await store(q.confirm, 'trialOwner', { s: session?.id })
    expect(confirmed.data?.['confirmStripePlanPayment']).toEqual({ outcome: 'captured', subscription: { status: 'active', plan: { id: plans.growth }, card: { brand: 'visa', last4: '4242' } } })
    expect(await subRow(t.storeA2)).toMatchObject({ stripe_subscription_id: subscriptionId, stripe_mode: 'test', payment_method_last4: '4242' })
    expect(await storeStatus(t.storeA2)).toBe('active')
    expect(await invoiceCount(t.storeA2)).toBe(1)
    expect((await store(q.payments, 'trialOwner')).data?.['planPayments']).toEqual({ available: true, provider: 'stripe', mode: 'test', subscribed: true })
    // Once subscribed, a paid plan is a change, never a second Checkout.
    expect((await store(q.start, 'trialOwner', { p: plans.big })).code).toBe('INVALID_INPUT')
  })

  it('takes the payment after the trial ended unpaid, starting today with no new trial (#1862)', async () => {
    await connect(t.partnerA)
    await endTrialUnpaid(t.storeA2)
    const subscriptionId = await subscribeVia('trialOwner', plans.growth)
    expect(await subRow(t.storeA2)).toMatchObject({ status: 'active', plan_id: plans.growth, stripe_subscription_id: subscriptionId })
    expect(await db.sql`select trial_ends_at from store_subscription where store_id = ${t.storeA2}`).toEqual([{ trial_ends_at: null }])
    expect(await storeStatus(t.storeA2)).toBe('active')
    expect(await invoiceCount(t.storeA2)).toBe(1)
  })

  it('takes the payment of a store past due after a scheduled move, with no subscription and no trial (#1862)', async () => {
    await connect(t.partnerA)
    await endTrialUnpaid(t.storeA2)
    await db.sql`update store_subscription set trial_ends_at = null where store_id = ${t.storeA2}`
    await db.sql`update store set trial_ends_at = null where id = ${t.storeA2}`
    const subscriptionId = await subscribeVia('trialOwner', plans.big)
    expect(await subRow(t.storeA2)).toMatchObject({ status: 'active', plan_id: plans.big, stripe_subscription_id: subscriptionId })
    expect(await storeStatus(t.storeA2)).toBe('active')
  })

  it('still refuses a plan change to a past-due store whose subscription Stripe is retrying (#1862)', async () => {
    await connect(t.partnerA)
    await subscribeVia('trialOwner', plans.growth)
    await db.sql`update store_subscription set status = 'past_due' where store_id = ${t.storeA2}`
    await db.sql`update store set status = 'past_due', past_due_since = ${clock} where id = ${t.storeA2}`
    expect((await store(q.start, 'trialOwner', { p: plans.big })).code).toBe('READ_ONLY')
    expect((await store(q.change, 'trialOwner', { p: plans.big, w: 'NOW' })).code).toBe('READ_ONLY')
  })

  it('settles once, whether the return, a repeated return or the webhook reports it first', async () => {
    await connect(t.partnerA)
    const paid = async () => (await db.sql`select 1 from activity_log where store_id = ${t.storeA1} and action = 'store.paid'`).length
    const paidBefore = await paid()
    const started = (await store(q.start, 'owner', { p: plans.growth })).data?.['startStripePlanPayment'] as { url: string }
    const session = sessionOf(started.url)
    pay(session)
    expect((await hook(t.partnerA, event('checkout.session.completed', session, 'checkout.session'))).status).toBe(200)
    expect(await storeStatus(t.storeA1)).toBe('active')
    expect(((await store(q.confirm, 'owner', { s: session })).data?.['confirmStripePlanPayment'] as { outcome: string }).outcome).toBe('already')
    expect(await invoiceCount(t.storeA1)).toBe(1)
    expect(await paid()).toBe(paidBefore + 1)
  })

  it('takes nothing a session could be made to say: another price, or another store’s session, saves nothing', async () => {
    await connect(t.partnerA)
    const mine = sessionOf(((await store(q.start, 'owner', { p: plans.growth })).data?.['startStripePlanPayment'] as { url: string }).url)
    pay(mine, { amount: 100 })
    expect((await store(q.confirm, 'owner', { s: mine })).code).toBe('PAYMENT_FAILED')
    expect(await storeStatus(t.storeA1)).toBe('past_due')
    const theirs = sessionOf(((await store(q.start, 'trialOwner', { p: plans.growth })).data?.['startStripePlanPayment'] as { url: string }).url)
    pay(theirs)
    expect((await store(q.confirm, 'owner', { s: theirs })).code).toBe('PAYMENT_FAILED')
    expect(await storeStatus(t.storeA1)).toBe('past_due')
    expect((await store(q.confirm, 'otherOwner', { s: theirs })).code).toBe('NOT_FOUND')
  })
})

// Card #1862: paying early never costs trial days. The plan picked starts, and is first charged, when the trial ends.
describe('a plan paid for in the trial', () => {
  const tell = async (subscriptionId: string) => hook(t.partnerA, event('customer.subscription.updated', subscriptionId))
  /** Stripe's trial ends and it charges the first period, or fails to. */
  const charge = (subscriptionId: string, status: 'active' | 'past_due' = 'active') => {
    const s = st.subs.get(subscriptionId)
    if (!s) throw new Error('no subscription')
    const start = new Date((s.current_period_end ?? 0) * 1000)
    Object.assign(s, { status, current_period_start: seconds(start), current_period_end: seconds(new Date(start.getTime() + 30 * day)) })
    const invoice = invoiceFor(s, s.items.data[0]?.price.unit_amount ?? 0, 'subscription_cycle', start, new Date(start.getTime() + 30 * day))
    if (status === 'past_due') invoice.status = 'open'
  }

  it.each([
    { plan: 'growth' as const, which: 'the trial’s own plan' },
    { plan: 'big' as const, which: 'another plan' },
  ])('keeps the trial and its plan to its end, then charges and starts $which', async ({ plan: picked }) => {
    await connect(t.partnerA)
    const quoted = await store('query Q($p: ID!) { planChangeQuote(planId: $p, interval: MONTH, when: NOW) { today { amount } from } }', 'trialOwner', { p: plans[picked] })
    expect(quoted.data?.['planChangeQuote']).toEqual({ today: { amount: '0' }, from: trialEnd.toISOString() })
    const started = (await store(q.start, 'trialOwner', { p: plans[picked] })).data?.['startStripePlanPayment'] as { url: string }
    const session = sessionOf(started.url)
    expect(st.sessions.get(session)?.trialEnd).toEqual(trialEnd)
    const subscriptionId = pay(session)
    expect((await store(q.confirm, 'trialOwner', { s: session })).data?.['confirmStripePlanPayment']).toMatchObject({ outcome: 'captured', subscription: { status: 'trial', plan: { id: plans.growth }, card: { last4: '4242' } } })
    // Stripe's own events for the trialing subscription, and its zero invoice, change and record nothing.
    await tell(subscriptionId)
    await hook(t.partnerA, event('invoice.paid', st.subs.get(subscriptionId)?.latest_invoice ?? '', 'invoice'))
    expect(await trialRow(t.storeA2)).toEqual({ status: 'trial', plan_id: plans.growth, next_plan_id: plans[picked], trial_ends_at: trialEnd, period_end: trialEnd, subscription_id: subscriptionId, store_status: 'trial', store_trial_ends_at: trialEnd })
    expect(await invoiceCount(t.storeA2)).toBe(0)
    expect((await store(q.confirm, 'trialOwner', { s: session })).data?.['confirmStripePlanPayment']).toMatchObject({ outcome: 'already' })

    clock = new Date(trialEnd.getTime() + 60_000)
    await endTrials(db.sql, activityLog, clock)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'trial', store_status: 'trial' })
    charge(subscriptionId)
    await tell(subscriptionId)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'active', plan_id: plans[picked], next_plan_id: null, trial_ends_at: null, store_status: 'active', store_trial_ends_at: trialEnd, period_end: new Date(trialEnd.getTime() + 30 * day) })
    expect(await invoiceCount(t.storeA2)).toBe(1)
  })

  it('is past due when the first charge fails, and active once it is paid', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('trialOwner', plans.big)
    clock = new Date(trialEnd.getTime() + 3_600_000)
    charge(subscriptionId, 'past_due')
    await tell(subscriptionId)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'past_due', store_status: 'past_due', plan_id: plans.big, trial_ends_at: null })
    const s = st.subs.get(subscriptionId)
    if (s) s.status = 'active'
    await tell(subscriptionId)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'active', store_status: 'active' })
  })

  it('takes another pick on the same subscription, with nothing charged and the trial’s end kept', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('trialOwner', plans.growth)
    expect((await store(q.change, 'trialOwner', { p: plans.big, w: 'NOW' })).data?.['changePlan']).toEqual({ status: 'trial', plan: { id: plans.growth }, scheduled: { plan: { id: plans.big } } })
    expect(st.calls).toContain(`change:${subscriptionId}:9900`)
    await tell(subscriptionId)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'trial', plan_id: plans.growth, next_plan_id: plans.big, trial_ends_at: trialEnd, subscription_id: subscriptionId })
    expect(await invoiceCount(t.storeA2)).toBe(0)
  })

  it.each([
    { what: 'the store closes', go: () => store(q.close, 'trialOwner'), status: 'cancelled' },
    { what: 'it moves to the free plan instead', go: () => store(q.change, 'trialOwner', { p: plans.free, w: 'NOW' }), status: 'active' },
  ])('never charges once $what', async ({ go, status }) => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('trialOwner', plans.big)
    expect((await go()).code).toBeUndefined()
    expect(st.calls).toContain(`cancel_now:${subscriptionId}`)
    expect(await trialRow(t.storeA2)).toMatchObject({ status, store_status: status, next_plan_id: null, subscription_id: null })
  })

  it.each([
    { what: 'closing the store', go: () => store(q.close, 'trialOwner') },
    { what: 'moving to the free plan', go: () => store(q.change, 'trialOwner', { p: plans.free, w: 'NOW' }) },
  ])('refuses $what once the trial has ended, until the first charge settles, so a charged plan is never cut short', async ({ go }) => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('trialOwner', plans.big)
    const ended = new Date(clock.getTime() - 60_000)
    await db.sql`update store_subscription set trial_ends_at = ${ended}, period_end = ${ended} where store_id = ${t.storeA2}`
    await db.sql`update store set trial_ends_at = ${ended} where id = ${t.storeA2}`
    expect((await go()).code).toBe('CHANGE_IN_PROGRESS')
    expect(st.calls).not.toContain(`cancel_now:${subscriptionId}`)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'trial', store_status: 'trial', next_plan_id: plans.big, subscription_id: subscriptionId })
  })

  it('goes on as an unpaid trial when the subscription is cancelled on Stripe', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('trialOwner', plans.big)
    const s = st.subs.get(subscriptionId)
    if (s) s.status = 'canceled'
    await tell(subscriptionId)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'trial', store_status: 'trial', next_plan_id: null, subscription_id: null, trial_ends_at: trialEnd })
  })

  it('runs a trial with under two days left on until Stripe can take the first charge', async () => {
    await connect(t.partnerA)
    const soon = new Date(clock.getTime() + day)
    await db.sql`update store_subscription set trial_ends_at = ${soon}, period_end = ${soon} where store_id = ${t.storeA2}`
    await db.sql`update store set trial_ends_at = ${soon} where id = ${t.storeA2}`
    const until = new Date(clock.getTime() + 49 * 3_600_000)
    await subscribeVia('trialOwner', plans.growth)
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'trial', trial_ends_at: until, store_trial_ends_at: until, period_end: until })
  })
})

describe('changes on a running subscription', () => {
  it('upgrades now through the partner’s key, prorated and invoiced at once; a declined card leaves the plan', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    st.declineChange = true
    expect((await store(q.change, 'owner', { p: plans.big, w: 'NOW' })).code).toBe('PAYMENT_FAILED')
    expect((await subRow(t.storeA1))?.plan_id).toBe(plans.growth)
    st.declineChange = false
    const changed = await store(q.change, 'owner', { p: plans.big, w: 'NOW' })
    expect(changed.data?.['changePlan']).toMatchObject({ status: 'active', plan: { id: plans.big } })
    expect(st.calls.filter((c) => c.startsWith(`change:${subscriptionId}:9900`))).toHaveLength(2)
    expect(await hook(t.partnerA, event('invoice.paid', st.subs.get(subscriptionId)?.latest_invoice ?? '', 'invoice'))).toHaveProperty('status', 200)
    const kinds = ((await store(q.invoices, 'owner')).data?.['invoices'] as { nodes: { kind: string }[] }).nodes.map((i) => i.kind).sort()
    expect(kinds).toEqual(['proration', 'subscription'])
  })

  it('schedules a downgrade for the period’s end, and keeping the plan calls it off', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.big)
    expect((await store(q.change, 'owner', { p: plans.growth, w: 'PERIOD_END' })).data?.['changePlan']).toMatchObject({ plan: { id: plans.big }, scheduled: { plan: { id: plans.growth } } })
    expect(st.calls).toContain(`schedule:${subscriptionId}`)
    expect((await store(q.change, 'owner', { p: plans.big, w: 'NOW' })).data?.['changePlan']).toMatchObject({ plan: { id: plans.big }, scheduled: null })
    expect(st.calls.some((c) => c.startsWith('release:'))).toBe(true)
  })

  it('cancels at the period’s end on the partner’s Stripe when the store closes', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    expect((await store(q.close, 'owner')).data?.['cancelStore']).toBeTruthy()
    expect(st.calls).toContain(`cancel_at_period_end:${subscriptionId}`)
  })
})

describe('the card that pays for the plan (#1949)', () => {
  const card = {
    start: 'mutation { startStripeCardChange { url mode } }',
    confirm: 'mutation C($s: String!) { confirmStripeCardChange(sessionId: $s) { outcome subscription { status plan { id } card { brand last4 expires } } } }',
  }
  const cardLogs = async (storeId: string) =>
    db.sql<{ actor_kind: string; changes: { field: string; before: string | null; after: string | null }[] }[]>`
      select actor_kind, changes from activity_log where store_id = ${storeId} and action = 'billing.payment_method_set' order by occurred_at`
  const startOf = async (who: Who) => ((await store(card.start, who)).data?.['startStripeCardChange'] as { url: string; mode: string }).url

  it('updates the card of a running subscription with nothing charged, and renewals go on it, logged once with the last 4 only', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    const invoices = await invoiceCount(t.storeA1)
    const session = saveOnStripe(await startOf('owner'), '4444')
    expect(st.setups.get(session)?.metadata).toEqual({ store_id: t.storeA1, partner_id: t.partnerA, subscription_id: subscriptionId })
    // The return alone is nothing until the session is read back.
    expect((await subRow(t.storeA1))?.payment_method_last4).toBe('4242')
    expect((await store(card.confirm, 'owner', { s: session })).data?.['confirmStripeCardChange']).toEqual({ outcome: 'captured', subscription: { status: 'active', plan: { id: plans.growth }, card: { brand: 'mastercard', last4: '4444', expires: '2029-08' } } })
    expect(st.renewsOn.get(subscriptionId)).toBe(st.intents.get(st.setups.get(session)?.setup_intent ?? '')?.payment_method)
    expect(st.calls.filter((c) => c.startsWith('change:'))).toEqual([])
    expect(await invoiceCount(t.storeA1)).toBe(invoices)
    expect(await subRow(t.storeA1)).toMatchObject({ stripe_subscription_id: subscriptionId, plan_id: plans.growth })
    expect((await store(card.confirm, 'owner', { s: session })).data?.['confirmStripeCardChange']).toMatchObject({ outcome: 'already' })
    expect((await hook(t.partnerA, event('checkout.session.completed', session, 'checkout.session'))).status).toBe(200)
    expect(await cardLogs(t.storeA1)).toEqual([{ actor_kind: 'person', changes: [{ field: 'card_last4', before: 'visa 4242', after: 'mastercard 4444' }] }])
    expect(JSON.stringify(await cardLogs(t.storeA1))).not.toMatch(/\d{12}/)
  })

  it('updates a card saved in the trial, which stays a trial with nothing charged', async () => {
    await connect(t.partnerA)
    const started = (await store(q.start, 'trialOwner', { p: plans.growth })).data?.['startStripePlanPayment'] as { url: string }
    const subscriptionId = pay(sessionOf(started.url))
    await store(q.confirm, 'trialOwner', { s: sessionOf(started.url) })
    const session = saveOnStripe(await startOf('trialOwner'), '5555')
    await store(card.confirm, 'trialOwner', { s: session })
    expect(await trialRow(t.storeA2)).toMatchObject({ status: 'trial', subscription_id: subscriptionId, store_status: 'trial' })
    expect((await subRow(t.storeA2))?.payment_method_last4).toBe('5555')
    expect(await invoiceCount(t.storeA2)).toBe(0)
  })

  it('settles from the webhook alone, logged as Stripe’s', async () => {
    await connect(t.partnerA)
    await subscribeVia('owner', plans.growth)
    const session = saveOnStripe(await startOf('owner'), '6666')
    expect((await hook(t.partnerA, event('checkout.session.completed', session, 'checkout.session'))).status).toBe(200)
    expect((await subRow(t.storeA1))?.payment_method_last4).toBe('6666')
    expect((await cardLogs(t.storeA1)).map((l) => l.actor_kind)).toEqual(['provider'])
  })

  it('keeps the old card when Stripe refuses the new one, or the session is another store’s', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    const refused = saveOnStripe(await startOf('owner'), '0002', false)
    expect((await store(card.confirm, 'owner', { s: refused })).code).toBe('PAYMENT_FAILED')
    expect((await subRow(t.storeA1))?.payment_method_last4).toBe('4242')
    expect(st.renewsOn.has(subscriptionId)).toBe(false)
    await subscribeVia('trialOwner', plans.growth)
    const theirs = saveOnStripe(await startOf('trialOwner'), '7777')
    expect((await store(card.confirm, 'owner', { s: theirs })).code).toBe('PAYMENT_FAILED')
    expect((await subRow(t.storeA1))?.payment_method_last4).toBe('4242')
    expect(await cardLogs(t.storeA1)).toEqual([])
  })

  it('refuses a store with no card yet, and one past due', async () => {
    await connect(t.partnerA)
    expect((await store(card.start, 'trialOwner')).code).toBe('NO_CARD')
    expect((await store(card.start, 'owner')).code).toBe('READ_ONLY')
    expect(st.setups.size).toBe(0)
  })
})

describe('following Stripe', () => {
  it('makes the store past due when a renewal fails, and active again once it is paid, from the webhook or the backstop', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    const sub = st.subs.get(subscriptionId)
    if (!sub) throw new Error('no subscription')
    sub.status = 'past_due'
    expect((await hook(t.partnerA, event('customer.subscription.updated', subscriptionId))).status).toBe(200)
    expect(await storeStatus(t.storeA1)).toBe('past_due')
    // The webhook for the payment never arrives; the hourly run reads it back after the period ends.
    const end = new Date((sub.current_period_end ?? 0) * 1000)
    clock = new Date(end.getTime() + 3_600_000)
    Object.assign(sub, { status: 'active', current_period_start: seconds(end), current_period_end: seconds(new Date(end.getTime() + 30 * day)) })
    await queueSubscriptionFollows(db.sql, clock)
    const jobs = await db.sql<{ store_id: string }[]>`select store_id from outbox where kind = ${planFollowKind} and delivered_at is null`
    expect(jobs.map((j) => j.store_id)).toContain(t.storeA1)
    expect(await followStoreSubscription(deps(), t.storeA1)).toBe('followed')
    expect(await storeStatus(t.storeA1)).toBe('active')
    expect((await subRow(t.storeA1))?.period_end.getTime()).toBe(end.getTime() + 30 * day)
  })

  it('counts an event once, and answers 400 to a signature that isn’t the partner’s own', async () => {
    await connect(t.partnerA)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    const e = event('customer.subscription.updated', subscriptionId)
    expect((await hook(t.partnerA, e)).status).toBe(200)
    expect((await hook(t.partnerA, e)).status).toBe(200)
    expect(await db.sql`select 1 from billing_event where id = ${e.id as string}`).toHaveLength(1)
    expect((await hook(t.partnerA, event('customer.subscription.updated', subscriptionId), otherKeys.webhookSecret)).status).toBe(400)
    // Another partner's address with no keys answers the same as a bad signature.
    expect((await hook(t.partnerB, event('customer.subscription.updated', subscriptionId))).status).toBe(400)
  })

  it('never follows another partner’s store from this partner’s account', async () => {
    await connect(t.partnerA)
    await connect(t.partnerB)
    const subscriptionId = await subscribeVia('owner', plans.growth)
    const sub = st.subs.get(subscriptionId)
    if (sub) sub.status = 'past_due'
    await hook(t.partnerB, event('customer.subscription.updated', subscriptionId))
    expect(await storeStatus(t.storeA1)).toBe('active')
  })
})
