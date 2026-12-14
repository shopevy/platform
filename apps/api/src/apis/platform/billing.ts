import { GraphQLError } from 'graphql'
import { billingAudit, planProvidersAudit, razorpayAudit, stripeAudit, type PartnerBillingService, type PartnerPlanProvidersService } from '#saas/billing/index'
import { builder } from './builder'
import { signedIn } from './fields'
import { MoneyType } from './money'

// Billing on the Platform API (ui/platform/FIRST-RELEASE.md §11, §14.3; card #201). Thin:
// saas/billing decides. Every field is the caller's own partner's; the payout account and card
// arrive only as Stripe tokens and stay with the partner, never a staff session (ACCESS §8.1–8.2).

type Payments = NonNullable<Awaited<ReturnType<PartnerBillingService['merchantPayments']>>>
type Payouts = NonNullable<Awaited<ReturnType<PartnerBillingService['payouts']>>>
type Invoices = NonNullable<Awaited<ReturnType<PartnerBillingService['partnerInvoices']>>>
type Next = Awaited<ReturnType<PartnerBillingService['nextPayout']>>
type Settings = Awaited<ReturnType<PartnerBillingService['billingSettings']>>

const iso = (d: Date | null) => d?.toISOString() ?? null

const PageInfoType = builder.objectRef<Payments['pageInfo']>('BillingPageInfo').implement({
  fields: (t) => ({
    hasNextPage: t.exposeBoolean('hasNextPage'),
    hasPreviousPage: t.exposeBoolean('hasPreviousPage'),
    startCursor: t.exposeString('startCursor', { nullable: true }),
    endCursor: t.exposeString('endCursor', { nullable: true }),
  }),
})

const Payment = builder.objectRef<Payments['items'][number]>('MerchantPayment').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    at: t.string({ resolve: (p) => p.at.toISOString() }),
    storeId: t.exposeID('storeId'),
    storeName: t.exposeString('storeName'),
    kind: t.exposeString('kind'),
    amount: t.field({ type: MoneyType, resolve: (p) => p.amount }),
    status: t.exposeString('status'),
    // Stripe's own sentence about a failure, as the fact the console shows.
    note: t.exposeString('note', { nullable: true }),
    cardLast4: t.exposeString('cardLast4', { nullable: true }),
  }),
})

const Retrying = builder.objectRef<Payments['failed'][number]>('RetryingPayment').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    storeId: t.exposeID('storeId'),
    storeName: t.exposeString('storeName'),
    amount: t.field({ type: MoneyType, resolve: (p) => p.amount }),
    why: t.exposeString('why', { nullable: true }),
    cardLast4: t.exposeString('cardLast4', { nullable: true }),
    retryAt: t.string({ nullable: true, resolve: (p) => iso(p.retryAt) }),
    attempt: t.exposeInt('attempt'),
    attempts: t.exposeInt('attempts'),
  }),
})

const PaymentsPage = builder.objectRef<Payments>('MerchantPaymentsPage').implement({
  fields: (t) => ({
    failed: t.field({ type: [Retrying], resolve: (p) => p.failed }),
    failedMore: t.exposeBoolean('failedMore'),
    items: t.field({ type: [Payment], resolve: (p) => p.items }),
    pageInfo: t.field({ type: PageInfoType, resolve: (p) => p.pageInfo }),
  }),
})

const Adjustment = builder.objectRef<NonNullable<Payouts['items'][number]['adjustment']>>('PayoutAdjustment').implement({
  fields: (t) => ({ amount: t.field({ type: MoneyType, resolve: (a) => a.amount }), note: t.exposeString('note', { nullable: true }) }),
})

const Payout = builder.objectRef<Payouts['items'][number]>('PartnerPayout').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    month: t.exposeString('month'),
    collected: t.field({ type: MoneyType, resolve: (p) => p.collected }),
    fee: t.field({ type: MoneyType, resolve: (p) => p.fee }),
    adjustment: t.field({ type: Adjustment, nullable: true, resolve: (p) => p.adjustment }),
    payout: t.field({ type: MoneyType, resolve: (p) => p.payout }),
    paidOn: t.string({ nullable: true, resolve: (p) => iso(p.paidOn) }),
    status: t.exposeString('status'),
    toLast4: t.exposeString('toLast4', { nullable: true }),
  }),
})

const PayoutsPage = builder.objectRef<Payouts>('PartnerPayoutsPage').implement({
  fields: (t) => ({ items: t.field({ type: [Payout], resolve: (p) => p.items }), pageInfo: t.field({ type: PageInfoType, resolve: (p) => p.pageInfo }) }),
})

const NextPayoutType = builder.objectRef<Next>('NextPayout').implement({
  fields: (t) => ({
    state: t.exposeString('state'),
    date: t.string({ nullable: true, resolve: (n) => (n.state === 'scheduled' ? n.date : null) }),
    soFar: t.field({ type: MoneyType, nullable: true, resolve: (n) => (n.state === 'scheduled' ? n.soFar : null) }),
    toLast4: t.string({ nullable: true, resolve: (n) => (n.state === 'scheduled' ? n.toLast4 : null) }),
  }),
})

const Invoice = builder.objectRef<Invoices['items'][number]>('PartnerInvoice').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    number: t.exposeString('number', { nullable: true }),
    at: t.string({ resolve: (i) => i.at.toISOString() }),
    what: t.exposeString('what'),
    amount: t.field({ type: MoneyType, resolve: (i) => i.amount }),
    status: t.exposeString('status'),
  }),
})

const InvoicesPage = builder.objectRef<Invoices>('PartnerInvoicesPage').implement({
  fields: (t) => ({ items: t.field({ type: [Invoice], resolve: (p) => p.items }), pageInfo: t.field({ type: PageInfoType, resolve: (p) => p.pageInfo }) }),
})

const PayoutAccountType = builder.objectRef<Settings['payoutAccount']>('PayoutAccount').implement({
  fields: (t) => ({
    bank: t.exposeString('bank', { nullable: true }),
    // Only the last four digits ever leave the API (§14.3).
    last4: t.exposeString('last4', { nullable: true }),
    status: t.exposeString('status'),
    failure: t.exposeString('failure', { nullable: true }),
  }),
})

const PaymentMethodType = builder.objectRef<Awaited<ReturnType<PartnerBillingService['paymentMethod']>>>('PaymentMethod').implement({
  fields: (t) => ({
    brand: t.exposeString('brand', { nullable: true }),
    last4: t.exposeString('last4', { nullable: true }),
    expires: t.exposeString('expires', { nullable: true }),
    status: t.exposeString('status'),
  }),
})

const billingRead = { api: 'platform', scope: 'partner', permission: 'billing.read', target: 'none' } as const
// Payout and card details stay with the partner, so no staff session reads them either (ACCESS §8.1, §8.2).
const moneyRead = { ...billingRead, blockedFor: ['impersonation', 'setup'] } as const
const SettingsType = builder.objectRef<Settings>('BillingSettings').implement({
  fields: (t) => ({
    mode: t.exposeString('mode'),
    // Null for a staff session, like the payoutAccount query.
    payoutAccount: t.field({ type: PayoutAccountType, nullable: true, extensions: { access: moneyRead }, resolve: (s) => s.payoutAccount }),
    asOf: t.string({ nullable: true, resolve: (s) => iso(s.asOf) }),
    staleSince: t.string({ nullable: true, resolve: (s) => iso(s.staleSince) }),
  }),
})

const Result = builder.objectRef<{ ok: boolean; reason?: string }>('BillingResult').implement({
  fields: (t) => ({ ok: t.exposeBoolean('ok'), reason: t.string({ nullable: true, resolve: (r) => r.reason ?? null }) }),
})

const InvoiceLink = builder.objectRef<{ ok: boolean; reason?: string; url?: string }>('InvoiceLink').implement({
  fields: (t) => ({
    ok: t.exposeBoolean('ok'),
    reason: t.string({ nullable: true, resolve: (r) => r.reason ?? null }),
    url: t.string({ nullable: true, resolve: (r) => r.url ?? null }),
  }),
})

const ClientConfig = builder.objectRef<{ publishableKey: string | null }>('BillingClientConfig').implement({
  fields: (t) => ({ publishableKey: t.exposeString('publishableKey', { nullable: true }) }),
})
const pageArgs = (t: Parameters<Parameters<typeof builder.queryFields>[0]>[0]) => ({ after: t.arg.string(), before: t.arg.string(), first: t.arg.int() })

const page = <T>(found: T | null): T => {
  if (!found) throw new GraphQLError('That page link does not work.', { extensions: { code: 'INVALID_INPUT' } })
  return found
}

builder.queryFields((t) => ({
  merchantPayments: t.field({ type: PaymentsPage, args: pageArgs(t), extensions: { access: billingRead }, resolve: async (_, args, ctx) => page(await signedIn(ctx.billing).merchantPayments(args)) }),
  payouts: t.field({ type: PayoutsPage, args: pageArgs(t), extensions: { access: billingRead }, resolve: async (_, args, ctx) => page(await signedIn(ctx.billing).payouts(args)) }),
  nextPayout: t.field({ type: NextPayoutType, extensions: { access: billingRead }, resolve: (_, __, ctx) => signedIn(ctx.billing).nextPayout() }),
  partnerInvoices: t.field({ type: InvoicesPage, args: pageArgs(t), extensions: { access: billingRead }, resolve: async (_, args, ctx) => page(await signedIn(ctx.billing).partnerInvoices(args)) }),
  billingSettings: t.field({ type: SettingsType, extensions: { access: billingRead }, resolve: (_, __, ctx) => signedIn(ctx.billing).billingSettings() }),
  billingClientConfig: t.field({ type: ClientConfig, extensions: { access: billingRead }, resolve: (_, __, ctx) => signedIn(ctx.billing).billingClientConfig() }),
  payoutAccount: t.field({ type: PayoutAccountType, extensions: { access: moneyRead }, resolve: (_, __, ctx) => signedIn(ctx.billing).payoutAccount() }),
  paymentMethod: t.field({ type: PaymentMethodType, extensions: { access: moneyRead }, resolve: (_, __, ctx) => signedIn(ctx.billing).paymentMethod() }),
  // A fresh link to Stripe's PDF; reading it changes nothing, so it is a query.
  downloadInvoice: t.field({ type: InvoiceLink, args: { id: t.arg.id({ required: true }) }, extensions: { access: billingRead }, resolve: (_, { id }, ctx) => signedIn(ctx.billing).downloadInvoice(String(id)) }),
}))

// ACCESS §8.1, §8.2: payment and payout details stay with the partner, never a staff session.
const moneyDetails = (permission: 'payout.write' | 'card.write', audit: string) => ({
  access: { api: 'platform' as const, scope: 'partner' as const, permission, target: 'none' as const, audit, blockedFor: ['impersonation' as const, 'setup' as const] },
})

const RazorpayMode = builder.objectRef<{ mode: 'live' | 'test'; connected: boolean; keyHint: string | null; checkedAt: Date | null }>('RazorpayMode').implement({
  fields: (t) => ({
    mode: t.exposeString('mode'),
    connected: t.exposeBoolean('connected'),
    // "rzp_live_••••AbCd": the mode and the last four, never the key (#1744).
    keyHint: t.exposeString('keyHint', { nullable: true }),
    checkedAt: t.string({ nullable: true, resolve: (m) => iso(m.checkedAt) }),
  }),
})
const RazorpayAccount = builder.objectRef<{ webhookUrl: string; modes: { mode: 'live' | 'test'; connected: boolean; keyHint: string | null; checkedAt: Date | null }[] }>('RazorpayAccount').implement({
  fields: (t) => ({ webhookUrl: t.exposeString('webhookUrl'), modes: t.field({ type: [RazorpayMode], resolve: (a) => a.modes }) }),
})

builder.queryFields((t) => ({
  razorpayAccount: t.field({ type: RazorpayAccount, extensions: { access: billingRead }, resolve: (_, __, ctx) => signedIn(ctx.razorpay).account() }),
}))

// The partner's own Razorpay keys (#1744): Owner and Finance, never a staff session, as the other money details (ACCESS §8.2).
const razorpayWrite = (audit: string) => ({ access: { api: 'platform' as const, scope: 'partner' as const, permission: 'billing.write' as const, target: 'none' as const, audit, blockedFor: ['impersonation' as const, 'setup' as const] } })

builder.mutationFields((t) => ({
  connectRazorpay: t.field({
    type: Result,
    args: { mode: t.arg.string({ required: true }), keyId: t.arg.string({ required: true }), keySecret: t.arg.string({ required: true }), webhookSecret: t.arg.string({ required: true }) },
    extensions: razorpayWrite(razorpayAudit.connected),
    resolve: (_, { mode, ...keys }, ctx) => signedIn(ctx.razorpay).connect(mode, keys),
  }),
  disconnectRazorpay: t.field({ type: Result, args: { mode: t.arg.string({ required: true }) }, extensions: razorpayWrite(razorpayAudit.disconnected), resolve: (_, { mode }, ctx) => signedIn(ctx.razorpay).disconnect(mode) }),
}))

// The partner's own Stripe keys (#1943; SAAS §7.5), for plans in any currency but INR: as Razorpay's, Owner and Finance only.
const StripeBillingAccount = builder.objectRef<{ webhookUrl: string; modes: { mode: 'live' | 'test'; connected: boolean; keyHint: string | null; checkedAt: Date | null }[] }>('StripeBillingAccount').implement({
  // keyHint is "sk_live_••••AbCd": the kind, the mode and the last four, never the key.
  fields: (t) => ({ webhookUrl: t.exposeString('webhookUrl'), modes: t.field({ type: [RazorpayMode], resolve: (a) => a.modes }) }),
})

builder.queryFields((t) => ({
  stripeBillingAccount: t.field({ type: StripeBillingAccount, extensions: { access: billingRead }, resolve: (_, __, ctx) => signedIn(ctx.stripeBilling).account() }),
}))

builder.mutationFields((t) => ({
  connectStripeBilling: t.field({
    type: Result,
    args: { mode: t.arg.string({ required: true }), secretKey: t.arg.string({ required: true }), webhookSecret: t.arg.string({ required: true }) },
    extensions: razorpayWrite(stripeAudit.connected),
    resolve: (_, { mode, ...keys }, ctx) => signedIn(ctx.stripeBilling).connect(mode, keys),
  }),
  disconnectStripeBilling: t.field({ type: Result, args: { mode: t.arg.string({ required: true }) }, extensions: razorpayWrite(stripeAudit.disconnected), resolve: (_, { mode }, ctx) => signedIn(ctx.stripeBilling).disconnect(mode) }),
}))

// Billing › How merchants pay (SAAS §7.6): Razorpay or Stripe per currency; a switch moves the stores on the other one.
type Providers = Awaited<ReturnType<PartnerPlanProvidersService['list']>>
const ProviderCounts = builder.objectRef<Providers['currencies'][number]['stores']>('PlanProviderStores').implement({
  fields: (t) => ({ razorpay: t.exposeInt('razorpay'), stripe: t.exposeInt('stripe') }),
})
const PlanProviderType = builder.objectRef<Providers['currencies'][number]>('PlanProvider').implement({
  fields: (t) => ({
    currency: t.exposeString('currency'),
    provider: t.exposeString('provider'),
    stores: t.field({ type: ProviderCounts, resolve: (p) => p.stores }),
  }),
})
const PlanProvidersType = builder.objectRef<Providers>('PlanProviders').implement({
  fields: (t) => ({
    razorpayConnected: t.boolean({ resolve: (p) => p.connected.razorpay }),
    stripeConnected: t.boolean({ resolve: (p) => p.connected.stripe }),
    currencies: t.field({ type: [PlanProviderType], resolve: (p) => p.currencies }),
  }),
})

builder.queryFields((t) => ({
  planProviders: t.field({ type: PlanProvidersType, extensions: { access: billingRead }, resolve: (_, __, ctx) => signedIn(ctx.planProviders).list() }),
}))

builder.mutationFields((t) => ({
  setPlanProvider: t.field({
    type: Result,
    args: { currency: t.arg.string({ required: true }), provider: t.arg.string({ required: true }) },
    extensions: razorpayWrite(planProvidersAudit.set),
    resolve: (_, args, ctx) => signedIn(ctx.planProviders).set(args),
  }),
}))

builder.mutationFields((t) => ({
  setPayoutAccount: t.field({ type: Result, args: { token: t.arg.string({ required: true }) }, extensions: moneyDetails('payout.write', billingAudit.setPayoutAccount), resolve: (_, { token }, ctx) => signedIn(ctx.billing).setPayoutAccount(token) }),
  setPaymentMethod: t.field({ type: Result, args: { token: t.arg.string({ required: true }) }, extensions: moneyDetails('card.write', billingAudit.setPaymentMethod), resolve: (_, { token }, ctx) => signedIn(ctx.billing).setPaymentMethod(token) }),
}))
