import { ApiError, exportJobSchema } from '@dripfunnel/shared/graphql'
import { z } from 'zod'
import { allPages } from './allPages'
import { query } from './client'
import { moneySchema } from './orders'

// Billing (FIRST-RELEASE §16, PortalBilling; apps/api/schema/store.graphql, src/apis/store/billing.ts): the Owner's
// plan, usage, invoices and the details on them, Choose what to keep (PortalKeep) and closing the store. Every amount,
// limit and refusal is the API's.

export const billingIntervals = ['MONTH', 'YEAR'] as const
export type BillingInterval = (typeof billingIntervals)[number]
export type PlanChangeWhen = 'NOW' | 'PERIOD_END'

const named = z.object({ id: z.string(), name: z.string() })

const subscriptionSchema = z.object({
  plan: named,
  status: z.enum(['trial', 'active', 'past_due', 'cancelled']),
  interval: z.enum(billingIntervals),
  price: moneySchema,
  periodStart: z.string(),
  periodEnd: z.string(),
  trialEndsAt: z.string().nullable(),
  cancelAt: z.string().nullable(),
  scheduled: z.object({ plan: named, interval: z.enum(billingIntervals), at: z.string() }).nullable(),
  card: z.object({ brand: z.string(), last4: z.string(), expires: z.string().nullable() }).nullable(),
  // The saved Razorpay method, "Visa ending 4242" or a masked UPI handle (#1744); null on Stripe or with none.
  upiAutoPay: z.string().nullable(),
  collectedBy: z.enum(['dripfunnel', 'partner']),
  partnerName: z.string(),
  asOf: z.string().nullable(),
  // The store's own domain once the plan no longer includes one: serving until a date, then paused (SAAS §8, #1843).
  ownDomain: z.object({ host: z.string(), servesUntil: z.string().nullable(), paused: z.boolean() }).nullable(),
})
export type Subscription = z.infer<typeof subscriptionSchema>

const planValueSchema = z.object({ key: z.string(), kind: z.string(), enabled: z.boolean().nullable(), amount: z.number().int().nullable(), unlimited: z.boolean() })
export type PlanValue = z.infer<typeof planValueSchema>

const planSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  current: z.boolean(),
  monthly: moneySchema.nullable(),
  yearly: moneySchema.nullable(),
  values: z.array(planValueSchema),
})
export type CataloguePlan = z.infer<typeof planSchema>

const usageSchema = z.object({ key: z.string(), used: z.number().int(), limit: z.number().int().nullable(), unlimited: z.boolean(), monthly: z.boolean() })
export type Usage = z.infer<typeof usageSchema>

const addressSchema = z.object({ line1: z.string(), line2: z.string().nullable(), city: z.string(), region: z.string().nullable(), postal: z.string(), country: z.string() })
const detailsSchema = z.object({ legalName: z.string(), email: z.string(), address: addressSchema, taxId: z.string().nullable(), taxIdKind: z.enum(['gstin', 'vat']).nullable() })
export type BillingDetails = z.infer<typeof detailsSchema>
export type BillingDetailsInput = Omit<BillingDetails, 'taxIdKind'>

const invoiceSchema = z.object({
  id: z.string(),
  number: z.string().nullable(),
  kind: z.string(),
  status: z.enum(['paid', 'open', 'void', 'refunded']),
  amount: moneySchema,
  tax: moneySchema,
  issuedAt: z.string(),
  paidAt: z.string().nullable(),
  lines: z.array(z.object({ label: z.string(), kind: z.string() })),
})
export type Invoice = z.infer<typeof invoiceSchema>

const pageInfoSchema = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() })
const invoicePageSchema = z.object({ nodes: z.array(invoiceSchema), pageInfo: pageInfoSchema })

/** Where the store's own details stand, to start "On your invoices" from before any are saved (the prototype's). */
const storeInfoSchema = z.object({
  legalName: z.string().nullable(),
  name: z.string(),
  contactEmail: z.string().nullable(),
  country: z.string().nullable(),
  taxId: z.string().nullable(),
  address: z.object({ street: z.string().nullable(), city: z.string().nullable(), postal: z.string().nullable(), region: z.string().nullable() }).nullable(),
})
export type BillingStoreInfo = z.infer<typeof storeInfoSchema>

export interface InvoicePage {
  rows: Invoice[]
  next: string | null
}

export interface BillingRead {
  subscription: Subscription | null
  plans: CataloguePlan[]
  usage: Usage[]
  details: BillingDetails | null
  store: BillingStoreInfo | null
  invoices: InvoicePage
  /** Card or UPI AutoPay paid to the partner through its Razorpay (#1744), and a charge waiting on Razorpay or the Owner. */
  payments: PlanPayments
}

const planPaymentsSchema = z.object({
  // razorpay for a plan in INR (#1744), stripe for any other currency (#1943)
  provider: z.enum(['razorpay', 'stripe']),
  available: z.boolean(),
  mode: z.enum(['live', 'test']).nullable(),
  // The store already has its Razorpay subscription: a plan change replaces it with a new one; without one, the first payment starts it.
  subscribed: z.boolean(),
})
export type PlanPayments = z.infer<typeof planPaymentsSchema>
export const noPlanPayments: PlanPayments = { available: false, provider: 'razorpay', mode: null, subscribed: false }

export const invoicePageSize = 10

const invoiceFields = 'nodes { id number kind status amount { amount currency } tax { amount currency } issuedAt paidAt lines { label kind } } pageInfo { hasNextPage endCursor }'
const subscriptionFields =
  'plan { id name } status interval price { amount currency } periodStart periodEnd trialEndsAt cancelAt scheduled { plan { id name } interval at } card { brand last4 expires } upiAutoPay collectedBy partnerName asOf ownDomain { host servesUntil paused }'

export const loadBilling = async (): Promise<BillingRead> => {
  const r = await query(
    `query B($first: Int) {
      subscription { ${subscriptionFields} }
      planCatalogue { id name description current monthly { amount currency } yearly { amount currency } values { key kind enabled amount unlimited } }
      usage { key used limit unlimited monthly }
      billingDetails { legalName email address { line1 line2 city region postal country } taxId taxIdKind }
      storeInfo { legalName name contactEmail country taxId address { street city postal region } }
      invoices(first: $first) { ${invoiceFields} }
      planPayments { available provider mode subscribed }
    }`,
    z.object({
      subscription: subscriptionSchema.nullable(),
      planCatalogue: z.array(planSchema).nullable(),
      usage: z.array(usageSchema).nullable(),
      billingDetails: detailsSchema.nullable(),
      storeInfo: storeInfoSchema.nullable(),
      invoices: invoicePageSchema,
      planPayments: planPaymentsSchema,
    }),
    { first: invoicePageSize },
  )
  return {
    subscription: r.subscription,
    plans: r.planCatalogue ?? [],
    usage: r.usage ?? [],
    details: r.billingDetails,
    store: r.storeInfo,
    invoices: { rows: r.invoices.nodes, next: r.invoices.pageInfo.hasNextPage ? r.invoices.pageInfo.endCursor : null },
    payments: r.planPayments,
  }
}

/** The plan's staff seats for People (#1936): Billing's own meter, which never counts an Owner (ACCESS.md §14). */
export const loadStaffSeats = async (): Promise<Usage | null> =>
  (await query('{ usage { key used limit unlimited monthly } }', z.object({ usage: z.array(usageSchema).nullable() }))).usage?.find((u) => u.key === 'staff') ?? null

const readInvoices = async (after: string | null, first: number) =>
  (await query(`query I($first: Int, $after: String) { invoices(first: $first, after: $after) { ${invoiceFields} } }`, z.object({ invoices: invoicePageSchema }), { first, after })).invoices

export const loadMoreInvoices = async (after: string): Promise<InvoicePage> => {
  const page = await readInvoices(after, invoicePageSize)
  return { rows: page.nodes, next: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null }
}

/** Every invoice, for "Export all". */
export const loadAllInvoices = (): Promise<Invoice[]> => allPages((after) => readInvoices(after, 50))

const quoteSchema = z.object({ offered: z.array(z.enum(['NOW', 'PERIOD_END'])), charge: moneySchema, credit: moneySchema, today: moneySchema, from: z.string(), nextPrice: moneySchema })
export type PlanChangeQuote = z.infer<typeof quoteSchema>

export const quotePlanChange = async (planId: string, interval: BillingInterval, when: PlanChangeWhen): Promise<PlanChangeQuote> =>
  (
    await query(
      'query Q($p: ID!, $i: BillingInterval!, $w: PlanChangeWhen!) { planChangeQuote(planId: $p, interval: $i, when: $w) { offered charge { amount currency } credit { amount currency } today { amount currency } from nextPrice { amount currency } } }',
      z.object({ planChangeQuote: quoteSchema }),
      { p: planId, i: interval, w: when },
    )
  ).planChangeQuote

export const changePlan = async (planId: string, interval: BillingInterval, when: PlanChangeWhen): Promise<Subscription> => {
  const { changePlan: sub } = await query(
    `mutation C($p: ID!, $i: BillingInterval!, $w: PlanChangeWhen!) { changePlan(planId: $p, interval: $i, when: $w) { ${subscriptionFields} } }`,
    z.object({ changePlan: subscriptionSchema.nullable() }),
    { p: planId, i: interval, w: when },
  )
  if (!sub) throw new ApiError('BAD_RESPONSE', 'The plan change answered nothing.')
  return sub
}

export const saveBillingDetails = async (input: BillingDetailsInput): Promise<BillingDetails> => {
  const { saveBillingDetails: saved } = await query(
    'mutation D($input: BillingDetailsInput!) { saveBillingDetails(input: $input) { legalName email address { line1 line2 city region postal country } taxId taxIdKind } }',
    z.object({ saveBillingDetails: detailsSchema.nullable() }),
    { input },
  )
  if (!saved) throw new ApiError('BAD_RESPONSE', 'The details answered nothing.')
  return saved
}

// Stripe's link to the PDF, read fresh because it expires, or Razorpay's invoice page (SAAS §7.4); only their https hosts open.
const invoiceHost = /^https:\/\/(([a-z0-9-]+\.)*stripe\.com|rzp\.io|([a-z0-9-]+\.)*razorpay\.com)\//
export const invoicePdf = async (id: string): Promise<string> => {
  const { downloadInvoice: url } = await query('query P($id: ID!) { downloadInvoice(id: $id) }', z.object({ downloadInvoice: z.string().nullable() }), { id })
  if (!url || !invoiceHost.test(url)) throw new ApiError('NO_PDF', 'The invoice link is not one of Stripe’s or Razorpay’s.')
  return url
}

// People (#1841), then what the store sells with (#1842): a currency's or language's id is its code.
export const keepAreas = ['staff', 'suppliers', 'riders', 'offers', 'currencies', 'languages'] as const
export type KeepArea = (typeof keepAreas)[number]
const keepPersonSchema = z.object({ id: z.string(), name: z.string(), always: z.boolean(), paused: z.boolean(), kept: z.boolean() })
export type KeepPerson = z.infer<typeof keepPersonSchema>
// `people` is the first page; `kept` and `always` are every kept id, so the ticks hold on pages not yet shown.
const keepAreaSchema = z.object({
  limit: z.number().int(),
  total: z.number().int(),
  paused: z.number().int(),
  kept: z.array(z.string()),
  always: z.array(z.string()),
  people: z.array(keepPersonSchema),
  next: z.number().int().nullable(),
})
export type KeepAreaView = z.infer<typeof keepAreaSchema>
const keepSchema = z.object({
  plan: named,
  limit: z.number().int(),
  from: z.string().nullable(),
  products: z.number().int(),
  paused: z.number().int(),
  kept: z.array(z.string()),
  waiting: z.array(z.string()),
  staff: keepAreaSchema.nullable(),
  suppliers: keepAreaSchema.nullable(),
  riders: keepAreaSchema.nullable(),
  offers: keepAreaSchema.nullable(),
  currencies: keepAreaSchema.nullable(),
  languages: keepAreaSchema.nullable(),
  // The on/off settings (plan keys) the plan to come turns off: nothing to pick, each paused when it takes effect (#1843).
  features: z.array(z.string()),
})
export type PlanKeep = z.infer<typeof keepSchema>
const personFields = 'people { id name always paused kept } next'
const areaFields = `{ limit total paused kept always ${personFields} }`
const keepFields = `plan { id name } limit from products paused kept waiting features ${keepAreas.map((a) => `${a} ${areaFields}`).join(' ')}`

/** What a smaller plan keeps (SAAS §6.2); null when nothing is over its limit, so nothing pauses. */
export const loadPlanKeep = async (): Promise<PlanKeep | null> => (await query(`{ planKeep { ${keepFields} } }`, z.object({ planKeep: keepSchema.nullable() }))).planKeep

export interface KeepPeoplePage {
  people: KeepPerson[]
  next: number | null
}

/** The area's people after the first `after`, for "Show more". */
export const loadKeepPeople = async (area: KeepArea, after: number): Promise<KeepPeoplePage> => {
  const { planKeepPeople: page } = await query(
    `query P($area: String!, $after: Int!) { planKeepPeople(area: $area, after: $after) { ${personFields} } }`,
    z.object({ planKeepPeople: z.object({ people: z.array(keepPersonSchema), next: z.number().int().nullable() }).nullable() }),
    { area, after },
  )
  return page ?? { people: [], next: null }
}

const keepMutation = (field: string) => async (ids: readonly string[]): Promise<PlanKeep> => {
  const answer = await query(`mutation K($ids: [ID!]!) { ${field}(ids: $ids) { ${keepFields} } }`, z.object({ [field]: keepSchema.nullable() }), { ids })
  const keep = answer[field]
  if (!keep) throw new ApiError('BAD_RESPONSE', 'The picks answered nothing.')
  return keep
}
export const keepProducts = keepMutation('keepProducts')
export const keepPeople: Record<KeepArea, (ids: readonly string[]) => Promise<PlanKeep>> = {
  staff: keepMutation('keepStaff'),
  suppliers: keepMutation('keepSuppliers'),
  riders: keepMutation('keepRiders'),
  offers: keepMutation('keepOffers'),
  currencies: keepMutation('keepCurrencies'),
  languages: keepMutation('keepLanguages'),
}

export const cancelStore = async (): Promise<Subscription> => {
  const { cancelStore: sub } = await query(`mutation { cancelStore { ${subscriptionFields} } }`, z.object({ cancelStore: subscriptionSchema.nullable() }))
  if (!sub) throw new ApiError('BAD_RESPONSE', 'Closing answered nothing.')
  return sub
}

export const storeDataKinds = ['products', 'orders', 'customers'] as const
const dataPartSchema = exportJobSchema.extend({ kind: z.enum(storeDataKinds) })
export type StoreDataPart = z.infer<typeof dataPartSchema>

/** "Download my data first": one job of three parts, products, orders and customers (`store.export`). */
export const exportStoreData = async (): Promise<string> => {
  const { exportStoreData: id } = await query('mutation { exportStoreData }', z.object({ exportStoreData: z.string().nullable() }))
  if (!id) throw new ApiError('BAD_RESPONSE', 'The export answered nothing.')
  return id
}

export const loadStoreDataExport = async (id: string): Promise<StoreDataPart[]> =>
  (await query('query X($id: ID!) { storeDataExport(id: $id) { id kind state rows truncated csv expiresAt } }', z.object({ storeDataExport: z.array(dataPartSchema).nullable() }), { id })).storeDataExport ?? []

// ---- Card or UPI AutoPay through Razorpay Subscriptions on the partner's account (#1744) ----

const checkoutSchema = z.object({ keyId: z.string(), subscriptionId: z.string(), amount: moneySchema, mode: z.enum(['live', 'test']), upi: z.boolean() })
export type PlanCheckout = z.infer<typeof checkoutSchema>

/** A paid plan through Razorpay: a new subscription Checkout opens on, the first one or the one a plan change starts. */
export const startPlanPayment = async (planId: string, interval: BillingInterval, when: PlanChangeWhen = 'NOW'): Promise<PlanCheckout> =>
  (
    await query('mutation F($p: ID!, $i: BillingInterval!, $w: PlanChangeWhen) { startPlanPayment(planId: $p, interval: $i, when: $w) { keyId subscriptionId amount { amount currency } mode upi } }', z.object({ startPlanPayment: checkoutSchema }), {
      p: planId,
      i: interval,
      w: when,
    })
  ).startPlanPayment

/** Checkout's answer: the API checks it and reads the subscription back from Razorpay before anything is saved. */
export const confirmPlanPayment = async (answer: { paymentId: string; subscriptionId: string; signature: string }): Promise<{ subscription: Subscription; outcome: string }> =>
  (
    await query(
      `mutation C($p: String!, $s: String!, $g: String!) { confirmPlanPayment(paymentId: $p, subscriptionId: $s, signature: $g) { outcome subscription { ${subscriptionFields} } } }`,
      z.object({ confirmPlanPayment: z.object({ outcome: z.string(), subscription: subscriptionSchema }) }),
      { p: answer.paymentId, s: answer.subscriptionId, g: answer.signature },
    )
  ).confirmPlanPayment

/** Update card on Razorpay (#1949): a new subscription on the same plan, approved in Checkout with confirmPlanPayment. */
export const startCardChange = async (): Promise<PlanCheckout> =>
  (await query('mutation { startCardChange { keyId subscriptionId amount { amount currency } mode upi } }', z.object({ startCardChange: checkoutSchema }))).startCardChange

// ---- Card through Stripe Billing on the partner's account (#1943; SAAS §7.5) ----

const stripeCheckoutSchema = z.object({ url: z.string().regex(/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//), mode: z.enum(['live', 'test']) })

/** A first paid plan through Stripe: the hosted Checkout page to go to, which comes back to Billing with its session. */
export const startStripePlanPayment = async (planId: string, interval: BillingInterval): Promise<z.infer<typeof stripeCheckoutSchema>> =>
  (await query('mutation S($p: ID!, $i: BillingInterval!) { startStripePlanPayment(planId: $p, interval: $i) { url mode } }', z.object({ startStripePlanPayment: stripeCheckoutSchema }), { p: planId, i: interval })).startStripePlanPayment

/** Back from Checkout: the API reads the session back from Stripe before anything is saved. */
export const confirmStripePlanPayment = async (sessionId: string): Promise<{ subscription: Subscription; outcome: string }> =>
  (
    await query(
      `mutation C($s: String!) { confirmStripePlanPayment(sessionId: $s) { outcome subscription { ${subscriptionFields} } } }`,
      z.object({ confirmStripePlanPayment: z.object({ outcome: z.string(), subscription: subscriptionSchema }) }),
      { s: sessionId },
    )
  ).confirmStripePlanPayment

/** Update card on Stripe (#1949): its Checkout in setup mode, which comes back to Billing with `stripe_card`. */
export const startStripeCardChange = async (): Promise<z.infer<typeof stripeCheckoutSchema>> =>
  (await query('mutation { startStripeCardChange { url mode } }', z.object({ startStripeCardChange: stripeCheckoutSchema }))).startStripeCardChange

export const confirmStripeCardChange = async (sessionId: string): Promise<{ subscription: Subscription; outcome: string }> =>
  (
    await query(
      `mutation C($s: String!) { confirmStripeCardChange(sessionId: $s) { outcome subscription { ${subscriptionFields} } } }`,
      z.object({ confirmStripeCardChange: z.object({ outcome: z.string(), subscription: subscriptionSchema }) }),
      { s: sessionId },
    )
  ).confirmStripeCardChange
