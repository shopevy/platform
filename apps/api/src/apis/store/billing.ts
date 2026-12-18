import { GraphQLError } from 'graphql'
import type { Page } from '#core/paging'
import type { BillingDetailsRow, StoreInvoiceRow } from '#db/scoped/storeBilling'
import type { CatalogExportDto } from '#engine/modules/catalog/index'
import { razorpayBilling } from '#integrations/payments/index'
import { stripePlanBilling } from '#integrations/stripe/index'
import { createStoreBillingService, createStoreDataExport, storeBillingAudit, storeDataAudit, type BillingSubscriptionDto, type StoreBillingRefusal, type StoreBillingResult } from '#saas/storeBilling/index'
import { forbidden } from '../graphql/scope'
import { actingCaller, supportBlocked, type StoreContext } from './access'
import { moneyType, pageInfoType, planValueType, type StoreBuilder } from './builder'
import { storePage } from './refusals'

// Billing (FIRST-RELEASE §16, PortalBilling, PortalKeep; SAAS §7): the Owner's (`billing`; the data export `store.export`).
// Paying works while the store is read-only, since that is how a past-due store pays (SAAS §4.2), as do closing and the export.

const words: Record<StoreBillingRefusal, string> = {
  INVALID_INPUT: 'Something here isn’t valid.',
  NOT_FOUND: 'That is no longer here.',
  NOT_CONNECTED: 'Billing isn’t set up yet. Try again later.',
  PROVIDER_UNAVAILABLE: 'We couldn’t reach our payment provider. Nothing was charged; try again in a minute.',
  CARD_REFUSED: 'That card was refused. Try another card.',
  PAYMENT_FAILED: 'The payment didn’t go through, so your plan stays as it is. Check your card and try again.',
  BILLED_BY_PARTNER: 'Your provider bills you directly. Ask them to change your plan.',
  NO_SUBSCRIPTION: 'Your store has no plan yet.',
  SAME_PLAN: 'You’re already on this plan.',
  PLAN_NOT_LIVE: 'That plan isn’t offered any more.',
  NOT_PRICED: 'That plan has no price in your currency for that period.',
  AT_PERIOD_END_ONLY: 'A smaller plan or a shorter period starts when this period ends.',
  NO_CARD: 'Add the card that pays for your plan first.',
  CHANGE_IN_PROGRESS: 'Another change to your plan is going through. Try again in a minute.',
  CANCELLED: 'Your store is closing, so its plan can’t change.',
  NO_PDF: 'That invoice’s PDF isn’t available.',
  NOTHING_TO_KEEP: 'Your plan holds all your products, so there’s nothing to choose.',
  TOO_MANY: 'That’s more products than the plan keeps. Untick some first.',
  READ_ONLY: 'This store is read-only.',
}

// Stripe Checkout comes back to the portal's Billing; only a local dev server on a port is plain http.
const billingUrlOf = (host: string) => `${/(^|\.)localhost:\d+$/.test(host) ? 'http' : 'https'}://${host}/billing`

const answered = <T>(result: StoreBillingResult<T>): T => {
  if (result.ok) return result.value
  throw new GraphQLError(words[result.reason], { extensions: { code: result.reason } })
}

export const registerBilling = (builder: StoreBuilder) => {
  const Money = moneyType(builder)
  const PageInfo = pageInfoType(builder)

  const service = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    return createStoreBillingService({
      sql: ctx.sql,
      caller,
      facts: ctx.facts,
      activity: ctx.activity,
      stripe: ctx.billing ?? null,
      razorpay: ctx.secrets ? { api: ctx.razorpayBilling ?? razorpayBilling(), secrets: ctx.secrets } : null,
      partnerStripe: ctx.host ? { stripe: ctx.stripePlanBilling ?? stripePlanBilling(), returnUrl: billingUrlOf(ctx.host) } : null,
      now: ctx.now,
    })
  }

  const Interval = builder.enumType('BillingInterval', { values: { MONTH: { value: 'month' }, YEAR: { value: 'year' } } as const })
  const When = builder.enumType('PlanChangeWhen', { values: { NOW: { value: 'now' }, PERIOD_END: { value: 'period_end' } } as const })
  const Named = builder.objectRef<{ id: string; name: string }>('BillingPlanName').implement({ fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name') }) })
  const Scheduled = builder.objectRef<NonNullable<BillingSubscriptionDto['scheduled']>>('ScheduledPlanChange').implement({
    fields: (t) => ({ plan: t.field({ type: Named, resolve: (s) => s.plan }), interval: t.field({ type: Interval, resolve: (s) => s.interval }), at: t.string({ resolve: (s) => s.at.toISOString() }) }),
  })
  const Card = builder.objectRef<NonNullable<BillingSubscriptionDto['card']>>('BillingCard').implement({
    // Stripe's brand and last 4 only (SAAS §7.2); `expires` is YYYY-MM.
    fields: (t) => ({ brand: t.exposeString('brand'), last4: t.exposeString('last4'), expires: t.exposeString('expires', { nullable: true }) }),
  })
  const OwnDomain = builder.objectRef<{ host: string; servesUntil: Date | null; paused: boolean }>('BillingOwnDomain').implement({
    fields: (t) => ({
      host: t.exposeString('host'),
      // When it stops serving; null once it has, and shoppers there go to the free address.
      servesUntil: t.string({ nullable: true, resolve: (d) => d.servesUntil?.toISOString() ?? null }),
      paused: t.exposeBoolean('paused'),
    }),
  })
  const Subscription = builder.objectRef<BillingSubscriptionDto>('BillingSubscription').implement({
    fields: (t) => ({
      plan: t.field({ type: Named, resolve: (s) => s.plan }),
      // trial, active, past_due or cancelled
      status: t.exposeString('status'),
      interval: t.field({ type: Interval, resolve: (s) => s.interval }),
      price: t.field({ type: Money, resolve: (s) => s.price }),
      periodStart: t.string({ resolve: (s) => s.periodStart.toISOString() }),
      periodEnd: t.string({ resolve: (s) => s.periodEnd.toISOString() }),
      trialEndsAt: t.string({ nullable: true, resolve: (s) => s.trialEndsAt?.toISOString() ?? null }),
      cancelAt: t.string({ nullable: true, resolve: (s) => s.cancelAt?.toISOString() ?? null }),
      scheduled: t.field({ type: Scheduled, nullable: true, resolve: (s) => s.scheduled }),
      card: t.field({ type: Card, nullable: true, resolve: (s) => s.card }),
      // The saved Razorpay method as a person reads it, "Visa ending 4242" or a masked UPI handle (#1744).
      upiAutoPay: t.exposeString('upiAutoPay', { nullable: true }),
      // dripfunnel (on the partner's behalf) or partner: who charges, which the screen says (SAAS §7.1).
      collectedBy: t.exposeString('collectedBy'),
      partnerName: t.exposeString('partnerName'),
      // When Stripe last told us anything: the status may be minutes behind it (SAAS §7.2).
      asOf: t.string({ nullable: true, resolve: (s) => s.asOf?.toISOString() ?? null }),
      // The store's own domain once its plan no longer includes one (SAAS §8, #1843); null otherwise.
      ownDomain: t.field({ type: OwnDomain, nullable: true, resolve: (_, __, ctx) => service(ctx).planDomain() }),
    }),
  })

  type PlanDto = Awaited<ReturnType<ReturnType<typeof createStoreBillingService>['planCatalogue']>>[number]
  const PlanValue = planValueType(builder)
  const Plan = builder.objectRef<PlanDto>('BillingPlan').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      name: t.exposeString('name'),
      description: t.exposeString('description', { nullable: true }),
      current: t.exposeBoolean('current'),
      monthly: t.field({ type: Money, nullable: true, resolve: (p) => p.monthly }),
      yearly: t.field({ type: Money, nullable: true, resolve: (p) => p.yearly }),
      values: t.field({ type: [PlanValue], resolve: (p) => p.values }),
    }),
  })

  type UsageDto = Awaited<ReturnType<ReturnType<typeof createStoreBillingService>['usage']>>[number]
  const Usage = builder.objectRef<UsageDto>('BillingUsage').implement({
    fields: (t) => ({
      // products, staff, suppliers, ai_prompts or publish_now
      key: t.exposeString('key'),
      used: t.exposeInt('used'),
      // Null when unlimited, which is never near a limit (FIRST-RELEASE §16).
      limit: t.exposeInt('limit', { nullable: true }),
      unlimited: t.exposeBoolean('unlimited'),
      // Counted this month, from the 1st (UTC).
      monthly: t.exposeBoolean('monthly'),
    }),
  })

  type QuoteDto = Extract<Awaited<ReturnType<ReturnType<typeof createStoreBillingService>['quotePlanChange']>>, { ok: true }>['value']
  const Quote = builder.objectRef<QuoteDto>('PlanChangeQuote').implement({
    fields: (t) => ({
      offered: t.field({ type: [When], resolve: (q) => [...q.offered] }),
      // The new plan for the days left, the unused part of the old, and what is charged today.
      charge: t.field({ type: Money, resolve: (q) => q.charge }),
      credit: t.field({ type: Money, resolve: (q) => q.credit }),
      today: t.field({ type: Money, resolve: (q) => q.today }),
      from: t.string({ resolve: (q) => q.from.toISOString() }),
      nextPrice: t.field({ type: Money, resolve: (q) => q.nextPrice }),
    }),
  })

  const Address = builder.objectRef<Record<string, string>>('BillingAddress').implement({
    fields: (t) => ({
      line1: t.string({ resolve: (a) => a['line1'] ?? '' }),
      line2: t.string({ nullable: true, resolve: (a) => a['line2'] ?? null }),
      city: t.string({ resolve: (a) => a['city'] ?? '' }),
      region: t.string({ nullable: true, resolve: (a) => a['region'] ?? null }),
      postal: t.string({ resolve: (a) => a['postal'] ?? '' }),
      country: t.string({ resolve: (a) => a['country'] ?? '' }),
    }),
  })
  const Details = builder.objectRef<BillingDetailsRow>('BillingDetails').implement({
    fields: (t) => ({
      legalName: t.exposeString('legal_name'),
      email: t.exposeString('email'),
      address: t.field({ type: Address, resolve: (d) => d.address }),
      taxId: t.exposeString('tax_id', { nullable: true }),
      // gstin or vat
      taxIdKind: t.exposeString('tax_id_kind', { nullable: true }),
    }),
  })
  const AddressInput = builder.inputType('BillingAddressInput', {
    fields: (t) => ({ line1: t.string({ required: true }), line2: t.string(), city: t.string({ required: true }), region: t.string(), postal: t.string({ required: true }), country: t.string({ required: true }) }),
  })
  const DetailsInput = builder.inputType('BillingDetailsInput', {
    fields: (t) => ({ legalName: t.string({ required: true }), email: t.string({ required: true }), address: t.field({ type: AddressInput, required: true }), taxId: t.string() }),
  })

  const Line = builder.objectRef<StoreInvoiceRow['lines'][number]>('InvoiceLine').implement({
    fields: (t) => ({
      label: t.exposeString('label'),
      // A credit is below zero.
      amount: t.field({ type: Money, resolve: (l) => ({ amount: l.amount, currency: l.currency }) }),
      // plan, proration_charge or proration_credit
      kind: t.exposeString('kind'),
      periodStart: t.exposeString('period_start', { nullable: true }),
      periodEnd: t.exposeString('period_end', { nullable: true }),
    }),
  })
  const Invoice = builder.objectRef<StoreInvoiceRow>('StoreInvoice').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      number: t.exposeString('number', { nullable: true }),
      // subscription or proration
      kind: t.exposeString('kind'),
      // paid, open, void or refunded
      status: t.exposeString('status'),
      amount: t.field({ type: Money, resolve: (i) => ({ amount: i.amount, currency: i.currency }) }),
      tax: t.field({ type: Money, resolve: (i) => ({ amount: i.tax_amount, currency: i.currency }) }),
      issuedAt: t.string({ resolve: (i) => i.issued_at.toISOString() }),
      paidAt: t.string({ nullable: true, resolve: (i) => i.paid_at?.toISOString() ?? null }),
      lines: t.field({ type: [Line], resolve: (i) => i.lines }),
    }),
  })
  const InvoicePage = builder.objectRef<Page<StoreInvoiceRow>>('StoreInvoicePage').implement({
    fields: (t) => ({ nodes: t.field({ type: [Invoice], resolve: (p) => p.nodes }), pageInfo: t.field({ type: PageInfo, resolve: (p) => p.pageInfo }) }),
  })

  const read = { api: 'store', scope: 'store', permission: 'billing', target: 'none' } as const

  builder.queryFields((t) => ({
    subscription: t.field({ type: Subscription, nullable: true, extensions: { access: read }, resolve: (_, __, ctx) => service(ctx).subscription() }),
    planCatalogue: t.field({ type: [Plan], extensions: { access: read }, resolve: (_, __, ctx) => service(ctx).planCatalogue() }),
    usage: t.field({ type: [Usage], extensions: { access: read }, resolve: (_, __, ctx) => service(ctx).usage() }),
    billingDetails: t.field({ type: Details, nullable: true, extensions: { access: read }, resolve: (_, __, ctx) => service(ctx).billingDetails() }),
    invoices: t.field({
      type: InvoicePage,
      args: { first: t.arg.int(), after: t.arg.string(), before: t.arg.string() },
      extensions: { access: read },
      resolve: (_, args, ctx) => service(ctx).invoices(storePage(args)),
    }),
    // Stripe's short-lived PDF link, read fresh, or Razorpay's invoice page (SAAS §7.4): a read, as the partner's is.
    downloadInvoice: t.string({
      args: { id: t.arg.id({ required: true }) },
      extensions: { access: read },
      resolve: async (_, { id }, ctx) => answered(await service(ctx).downloadInvoice(String(id))),
    }),
    planChangeQuote: t.field({
      type: Quote,
      args: { planId: t.arg.id({ required: true }), interval: t.arg({ type: Interval, required: true }), when: t.arg({ type: When, required: true }) },
      extensions: { access: read },
      resolve: async (_, args, ctx) => answered(await service(ctx).quotePlanChange({ planId: String(args.planId), interval: args.interval, when: args.when })),
    }),
  }))

  // The plan paid to the partner on its own account: Razorpay for INR (#1744; SAAS §7.4), Stripe otherwise (#1943; §7.5).
  const PlanPayments = builder.objectRef<{ available: boolean; provider: string; mode: string | null; subscribed: boolean }>('PlanPayments').implement({
    fields: (t) => ({
      available: t.exposeBoolean('available'),
      // razorpay or stripe, by the store's currency
      provider: t.exposeString('provider'),
      mode: t.exposeString('mode', { nullable: true }),
      subscribed: t.exposeBoolean('subscribed'),
    }),
  })
  // Stripe's hosted Checkout page on the partner's account, which comes back to Billing; never a key.
  const StripeCheckout = builder.objectRef<{ url: string; mode: string }>('StripePlanCheckout').implement({
    fields: (t) => ({ url: t.exposeString('url'), mode: t.exposeString('mode') }),
  })
  // What Razorpay Checkout opens with: the partner's public key id and the subscription; never a secret.
  const Checkout = builder.objectRef<{ keyId: string; subscriptionId: string; amount: number; currency: string; mode: string; upi: boolean }>('PlanCheckout').implement({
    fields: (t) => ({
      keyId: t.exposeString('keyId'),
      subscriptionId: t.exposeString('subscriptionId'),
      amount: t.field({ type: Money, resolve: (c) => ({ amount: String(c.amount), currency: c.currency }) }),
      mode: t.exposeString('mode'),
      // UPI AutoPay only for a charge under ₹15,000 (Razorpay's rule for Subscriptions); a card always.
      upi: t.exposeBoolean('upi'),
    }),
  })
  const Confirmed = builder.objectRef<{ subscription: BillingSubscriptionDto; outcome: string }>('PlanPaymentConfirmed').implement({
    fields: (t) => ({ subscription: t.field({ type: Subscription, resolve: (c) => c.subscription }), outcome: t.exposeString('outcome') }),
  })

  builder.queryFields((t) => ({
    planPayments: t.field({ type: PlanPayments, extensions: { access: read }, resolve: (_, __, ctx) => service(ctx).planPayments() }),
  }))

  builder.mutationFields((t) => ({
    startPlanPayment: t.field({
      type: Checkout,
      // On a subscribed store a change is a new subscription, so `when` matters as it does for changePlan (#1744).
      args: { planId: t.arg.id({ required: true }), interval: t.arg({ type: Interval, required: true }), when: t.arg({ type: When, required: false }) },
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.changePlan } },
      resolve: async (_, args, ctx) => answered(await service(ctx).startPlanPayment({ planId: String(args.planId), interval: args.interval, ...(args.when ? { when: args.when } : {}) })),
    }),
    confirmPlanPayment: t.field({
      type: Confirmed,
      args: { paymentId: t.arg.string({ required: true }), subscriptionId: t.arg.string({ required: true }), signature: t.arg.string({ required: true }) },
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.changePlan } },
      resolve: async (_, args, ctx) => answered(await service(ctx).confirmPlanPayment(args)),
    }),
    // A first paid plan in Stripe Checkout (#1943); a subscribed store changes plan through changePlan.
    startStripePlanPayment: t.field({
      type: StripeCheckout,
      args: { planId: t.arg.id({ required: true }), interval: t.arg({ type: Interval, required: true }) },
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.changePlan } },
      resolve: async (_, args, ctx) => answered(await service(ctx).startStripePayment({ planId: String(args.planId), interval: args.interval })),
    }),
    confirmStripePlanPayment: t.field({
      type: Confirmed,
      args: { sessionId: t.arg.string({ required: true }) },
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.changePlan } },
      resolve: async (_, { sessionId }, ctx) => answered(await service(ctx).confirmStripePayment(sessionId)),
    }),
    // Update card (#1949): Razorpay Checkout on a new subscription, approved with confirmPlanPayment; nothing charged.
    startCardChange: t.field({
      type: Checkout,
      extensions: { access: { ...read, audit: storeBillingAudit.setPaymentMethod } },
      resolve: async (_, __, ctx) => answered(await service(ctx).startCardChange()),
    }),
    // Update card on Stripe: its Checkout in setup mode, which comes back to Billing with `stripe_card`.
    startStripeCardChange: t.field({
      type: StripeCheckout,
      extensions: { access: { ...read, audit: storeBillingAudit.setPaymentMethod } },
      resolve: async (_, __, ctx) => answered(await service(ctx).startStripeCardChange()),
    }),
    confirmStripeCardChange: t.field({
      type: Confirmed,
      args: { sessionId: t.arg.string({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.setPaymentMethod } },
      resolve: async (_, { sessionId }, ctx) => answered(await service(ctx).confirmStripeCardChange(sessionId)),
    }),
  }))

  builder.mutationFields((t) => ({
    changePlan: t.field({
      type: Subscription,
      args: { planId: t.arg.id({ required: true }), interval: t.arg({ type: Interval, required: true }), when: t.arg({ type: When, required: true }) },
      // While read-only only a trial that ended with no plan may choose one, which the service decides (SAAS §4.2).
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.changePlan } },
      resolve: async (_, args, ctx) => answered(await service(ctx).changePlan({ planId: String(args.planId), interval: args.interval, when: args.when })),
    }),
    // The token from Stripe's hosted card field (`pm_…`); a card number is refused before anything reads it.
    setPaymentMethod: t.field({
      type: Subscription,
      args: { token: t.arg.string({ required: true }) },
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.setPaymentMethod } },
      resolve: async (_, { token }, ctx) => answered(await service(ctx).setPaymentMethod(token)),
    }),
    saveBillingDetails: t.field({
      type: Details,
      args: { input: t.arg({ type: DetailsInput, required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.saveBillingDetails } },
      resolve: async (_, { input }, ctx) => answered(await service(ctx).saveBillingDetails(input)),
    }),
  }))

  // ---- Part 2: Choose what to keep, close the store, take the store's data (FIRST-RELEASE §16) ----

  type KeepDto = Awaited<ReturnType<ReturnType<typeof createStoreBillingService>['planKeep']>>
  type KeepAreaDto = NonNullable<NonNullable<KeepDto>['staff']>
  const KeepPerson = builder.objectRef<KeepAreaDto['people'][number]>('PlanKeepPerson').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      name: t.exposeString('name'),
      // Stays whatever is ticked: a rider with a delivery on the way, the main currency or language.
      always: t.exposeBoolean('always'),
      // Paused by the plan now.
      paused: t.exposeBoolean('paused'),
      // Kept by the Owner's picks, else by the default (SAAS §6.2).
      kept: t.exposeBoolean('kept'),
    }),
  })
  const KeepArea = builder.objectRef<KeepAreaDto>('PlanKeepArea').implement({
    fields: (t) => ({
      limit: t.exposeInt('limit'),
      total: t.exposeInt('total'),
      paused: t.exposeInt('paused'),
      // Every id kept, and those of them who always stay, so ticks hold on pages not read yet.
      kept: t.exposeIDList('kept'),
      always: t.exposeIDList('always'),
      people: t.field({ type: [KeepPerson], resolve: (a) => a.people }),
      // The offset `planKeepPeople` takes for the next page; null on the last.
      next: t.exposeInt('next', { nullable: true }),
    }),
  })
  type KeepPageDto = NonNullable<Awaited<ReturnType<ReturnType<typeof createStoreBillingService>['planKeepPeople']>>>
  const KeepPeoplePage = builder.objectRef<KeepPageDto>('PlanKeepPeoplePage').implement({
    fields: (t) => ({
      people: t.field({ type: [KeepPerson], resolve: (p) => p.people }),
      next: t.exposeInt('next', { nullable: true }),
    }),
  })
  const Keep = builder.objectRef<NonNullable<KeepDto>>('PlanKeep').implement({
    fields: (t) => ({
      // The plan the picks are for: a scheduled smaller one, the free plan a trial ends on, or the plan it is on.
      plan: t.field({ type: Named, resolve: (k) => k.plan }),
      limit: t.exposeInt('limit'),
      // When the smaller plan takes effect; null when it already has.
      from: t.string({ nullable: true, resolve: (k) => k.from?.toISOString() ?? null }),
      products: t.exposeInt('products'),
      // How many would be paused, never deleted.
      paused: t.exposeInt('paused'),
      // The products kept (at most 200): those with an order waiting to ship, the Owner's picks, then the best sellers.
      kept: t.exposeIDList('kept'),
      waiting: t.exposeIDList('waiting'),
      // Each people area over the plan's limit, null when it fits (#1841).
      staff: t.field({ type: KeepArea, nullable: true, resolve: (k) => k.staff }),
      suppliers: t.field({ type: KeepArea, nullable: true, resolve: (k) => k.suppliers }),
      riders: t.field({ type: KeepArea, nullable: true, resolve: (k) => k.riders }),
      // The enforced on/off settings (plan keys) the plan to come turns off, each paused when it takes effect (#1843).
      features: t.exposeStringList('features'),
      // Live offers, currencies and languages over the plan's limit, null when they fit (#1842). A currency's or
      // language's id is its code; the main one always stays.
      offers: t.field({ type: KeepArea, nullable: true, resolve: (k) => k.offers }),
      currencies: t.field({ type: KeepArea, nullable: true, resolve: (k) => k.currencies }),
      languages: t.field({ type: KeepArea, nullable: true, resolve: (k) => k.languages }),
    }),
  })
  const DataPart = builder.objectRef<CatalogExportDto>('StoreDataPart').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      // products, orders or customers
      kind: t.exposeString('kind'),
      // queued, done, failed or expired
      state: t.exposeString('state'),
      rows: t.exposeInt('rows', { nullable: true }),
      truncated: t.exposeBoolean('truncated'),
      csv: t.exposeString('csv', { nullable: true }),
      expiresAt: t.string({ nullable: true, resolve: (e) => e.expiresAt?.toISOString() ?? null }),
    }),
  })
  const exportAccess = { api: 'store', scope: 'store', permission: 'store.export', target: 'none' } as const
  const dataExport = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    // The bundle holds the shoppers, which never reach a partner's support agent (ACCESS §8).
    if (caller.context.caller.kind === 'support') throw supportBlocked()
    return createStoreDataExport({ sql: ctx.sql, caller, facts: ctx.facts, activity: ctx.activity, now: ctx.now })
  }

  builder.queryFields((t) => ({
    planKeep: t.field({ type: Keep, nullable: true, extensions: { access: read }, resolve: (_, __, ctx) => service(ctx).planKeep() }),
    planKeepPeople: t.field({
      type: KeepPeoplePage,
      nullable: true,
      args: { area: t.arg.string({ required: true }), after: t.arg.int({ required: true }) },
      extensions: { access: read },
      resolve: (_, { area, after }, ctx) => service(ctx).planKeepPeople(area, after),
    }),
    storeDataExport: t.field({ type: [DataPart], args: { id: t.arg.id({ required: true }) }, extensions: { access: exportAccess }, resolve: (_, { id }, ctx) => dataExport(ctx).read(String(id)) }),
  }))

  builder.mutationFields((t) => ({
    keepProducts: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepProducts } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepProducts(ids.map(String))),
    }),
    // Who stays on a smaller plan, by membership, supplier or rider id, like keepProducts (#1841).
    keepStaff: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepStaff } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepStaff(ids.map(String))),
    }),
    keepSuppliers: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepSuppliers } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepSuppliers(ids.map(String))),
    }),
    keepRiders: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepRiders } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepRiders(ids.map(String))),
    }),
    // What the store sells with on a smaller plan, by offer id, currency code or language tag (#1842).
    keepOffers: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepOffers } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepOffers(ids.map(String))),
    }),
    keepCurrencies: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepCurrencies } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepCurrencies(ids.map(String))),
    }),
    keepLanguages: t.field({
      type: Keep,
      args: { ids: t.arg.idList({ required: true }) },
      extensions: { access: { ...read, audit: storeBillingAudit.keepLanguages } },
      resolve: async (_, { ids }, ctx) => answered(await service(ctx).keepLanguages(ids.map(String))),
    }),
    // Hides the partner's plan-change notice for every Owner (#1942); false when none is open.
    dismissPlanNotice: t.boolean({
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.dismissPlanNotice, blockedFor: ['support'] } },
      resolve: (_, __, ctx) => service(ctx).dismissPlanNotice(),
    }),
    // Close my store: read-only now, the storefront selling until the paid period ends (SAAS §4.2); paying works while read-only.
    cancelStore: t.field({
      type: Subscription,
      extensions: { access: { ...read, whileReadOnly: true, audit: storeBillingAudit.cancelStore } },
      resolve: async (_, __, ctx) => answered(await service(ctx).cancelStore()),
    }),
    // A job of three parts; taking data away is a read, so a read-only or closing store may (SAAS §4.2 "export only").
    exportStoreData: t.id({
      extensions: { access: { ...exportAccess, whileReadOnly: true, audit: storeDataAudit } },
      resolve: async (_, __, ctx) => {
        const bundle = await dataExport(ctx).request()
        if (!bundle) throw forbidden()
        return bundle
      },
    }),
  }))
}
