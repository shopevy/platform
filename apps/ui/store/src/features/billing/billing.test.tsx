// @vitest-environment happy-dom
import { ApiError } from '@dripfunnel/shared/graphql'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noPlanPayments, type BillingRead, type CataloguePlan, type Invoice, type PlanChangeQuote, type Subscription } from '../../api/billing'
import type { Acting } from '../../api/shell'
import { messages } from '../../messages'
import { billToLines, cardText, includesRows, invoiceCsvRows, metersOf, planPoints } from './billingView'

// Billing driven as the Owner would (FIRST-RELEASE §16): plans and their limits, a change with its quote, usage, the
// card, the details on invoices and the invoices; and who is turned away or kept from changing anything.

const words = messages.billing

const api = vi.hoisted(() => ({
  loadBilling: vi.fn(),
  loadMoreInvoices: vi.fn(),
  loadAllInvoices: vi.fn(),
  quotePlanChange: vi.fn(),
  changePlan: vi.fn(),
  saveBillingDetails: vi.fn(),
  invoicePdf: vi.fn(),
  cancelStore: vi.fn(),
  exportStoreData: vi.fn(),
  startPlanPayment: vi.fn(),
  confirmPlanPayment: vi.fn(),
  startStripePlanPayment: vi.fn(),
  confirmStripePlanPayment: vi.fn(),
  startCardChange: vi.fn(),
  startStripeCardChange: vi.fn(),
  confirmStripeCardChange: vi.fn(),
  loadStoreDataExport: vi.fn(),
}))
vi.mock('../../api/billing', async (actual) => ({ ...(await actual<typeof import('../../api/billing')>()), ...api }))
const download = vi.hoisted(() => ({ downloadCsv: vi.fn() }))
vi.mock('../common/download', () => download)
const profile = vi.hoisted(() => ({ loadProfile: vi.fn() }))
vi.mock('../../api/profile', () => profile)

// Checkout's script loads once per page (razorpayCheckout.ts), so every test shares this stand-in and sets its answer.
const checkout = { opened: [] as Record<string, unknown>[], answer: {} as Record<string, string> }
class StandInCheckout {
  constructor(private readonly options: Record<string, unknown>) {
    checkout.opened.push(options)
  }
  open() {
    ;(this.options['handler'] as (r: unknown) => void)(checkout.answer)
  }
}
const standInCheckout = (answer: Record<string, string>) => {
  checkout.opened = []
  checkout.answer = answer
  window.Razorpay = StandInCheckout
}

const { BillingPage } = await import('./BillingPage')

const inr = (amount: string) => ({ amount, currency: 'INR' })
const limit = (key: string, amount: number | null) => ({ key, kind: 'amount', enabled: null, amount, unlimited: amount === null })

const free: CataloguePlan = { id: 'free', name: 'Free', description: null, current: false, monthly: inr('0'), yearly: inr('0'), values: [limit('products', 10), limit('staff', 0)] }
const growth: CataloguePlan = {
  id: 'growth',
  name: 'Growth',
  description: null,
  current: true,
  monthly: inr('83300'),
  yearly: inr('499900'),
  values: [limit('products', 100), limit('staff', 2), limit('markets', 2), limit('bandwidth_gb', 10), { key: 'custom_domain', kind: 'switch', enabled: true, amount: null, unlimited: false }],
}
const pro: CataloguePlan = {
  id: 'pro',
  name: 'Growth Pro',
  description: 'For shops selling abroad',
  current: false,
  monthly: inr('116600'),
  yearly: null,
  values: [limit('products', null), limit('staff', 5), limit('ai_prompts', 200), { key: 'support_level', kind: 'choice', enabled: null, amount: 2, unlimited: false }, { key: 'not_a_key', kind: 'switch', enabled: true, amount: null, unlimited: false }],
}

const sub: Subscription = {
  plan: { id: 'growth', name: 'Growth' },
  status: 'active',
  interval: 'MONTH',
  price: inr('83300'),
  periodStart: '2026-10-01T00:00:00.000Z',
  periodEnd: '2026-11-01T00:00:00.000Z',
  trialEndsAt: null,
  cancelAt: null,
  scheduled: null,
  card: { brand: 'visa', last4: '4242', expires: '2028-04' },
  upiAutoPay: null,
  collectedBy: 'dripfunnel',
  partnerName: 'Kesari Commerce',
  asOf: '2026-10-10T09:00:00.000Z',
  ownDomain: null,
}

const invoice = (id: string, number: string): Invoice => ({ id, number, kind: 'subscription', status: 'paid', amount: inr('83300'), tax: inr('14994'), issuedAt: '2026-10-01T00:00:00.000Z', paidAt: null, lines: [{ label: 'Growth plan', kind: 'plan' }] })

const read = (more: Partial<BillingRead> = {}): BillingRead => ({
  subscription: sub,
  payments: noPlanPayments,
  plans: [free, growth, pro],
  usage: [
    { key: 'products', used: 84, limit: 100, unlimited: false, monthly: false },
    { key: 'staff', used: 1, limit: null, unlimited: true, monthly: false },
  ],
  details: null,
  store: { legalName: null, name: 'Kesari', contactEmail: 'hello@kesari.example', country: 'IN', taxId: null, address: { street: '14 MG Road', city: 'Bengaluru', postal: '560001', region: 'KA' } },
  invoices: { rows: [invoice('i2', 'KC-0002')], next: 'c1' },
  ...more,
})

const quote = (more: Partial<PlanChangeQuote> = {}): PlanChangeQuote => ({ offered: ['NOW', 'PERIOD_END'], charge: inr('64000'), credit: inr('46000'), today: inr('18000'), from: '2026-10-10T00:00:00.000Z', nextPrice: inr('116600'), ...more })

/** What the API quotes in the trial: nothing today, the plan's price from the trial's end (SAAS §7.4). */
const inTrial = quote({ offered: ['NOW'], charge: inr('0'), credit: inr('0'), today: inr('0'), from: '2026-10-20T00:00:00.000Z', nextPrice: inr('83300') })
const fromTrialEnd = 'Nothing is charged today. Your free trial runs until Oct 20, 2026. This plan starts then, at ₹833.00 a month.'

const owner: Acting = { store: { id: 's1', name: 'Kesari' }, role: 'owner', tier: null, seller: null, plan: null, permissions: ['billing', 'settings'] }
const manager: Acting = { ...owner, role: 'manager', permissions: ['reports.read'] }
const supplier: Acting = { ...owner, role: 'supplier-admin', tier: 'vendor-catalogue', seller: { id: 'v1', name: 'Northwind' }, permissions: ['catalog.write', 'billing'] }

type ShellState = { readOnly: boolean; support: unknown }

const show = async (acting: Acting, state: ShellState = { readOnly: false, support: null }, path = '/billing') => {
  const root = createRootRoute({ component: Outlet })
  const app = createRoute({ getParentRoute: () => root, id: '_app', loader: () => ({ acting, state }), component: Outlet })
  const page = createRoute({ getParentRoute: () => app, path: '/billing', component: BillingPage })
  const keep = createRoute({ getParentRoute: () => app, path: '/billing/keep', component: () => <p>keep screen</p> })
  const router = createRouter({ routeTree: root.addChildren([app.addChildren([page, keep])]), history: createMemoryHistory({ initialEntries: [path] }) })
  await act(async () => {
    render(<RouterProvider router={router} />)
  })
  await settle()
  return router
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const plan = (name: string) => within(screen.getByRole('article', { name }))
const dialog = () => within(screen.getByRole('dialog'))

beforeEach(() => {
  api.loadBilling.mockResolvedValue(read())
  api.changePlan.mockResolvedValue(sub)
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  sessionStorage.clear()
})

describe('what Billing says', () => {
  it('leads each plan with its limits, Unlimited as such and no staff as Owner only', () => {
    expect(planPoints(growth)).toEqual(['100 products', '2 staff accounts', '2 markets', '10 GB bandwidth'])
    expect(planPoints(pro)).toEqual(['Unlimited products', '5 staff accounts'])
    expect(planPoints(free)).toEqual(['10 products', 'Owner only'])
  })

  it('lists every setting a plan carries, a quota a month, a choice by name, and leaves out a key it has no words for', () => {
    const rows = includesRows([growth, pro])
    expect(rows.map((r) => r.key)).toEqual(['products', 'staff', 'markets', 'bandwidth_gb', 'custom_domain', 'ai_prompts', 'support_level'])
    expect(rows.find((r) => r.key === 'products')?.cells).toEqual(['100', 'Unlimited'])
    expect(rows.find((r) => r.key === 'custom_domain')?.cells).toEqual([words.includes.on, words.includes.off])
    expect(rows.find((r) => r.key === 'ai_prompts')?.cells).toEqual([words.includes.off, '200 a month'])
    expect(rows.find((r) => r.key === 'support_level')?.cells).toEqual([words.includes.off, 'Chat'])
  })

  it('draws a bar against a limit, none for Unlimited, and says when a monthly count starts again', () => {
    const meters = metersOf(
      [
        { key: 'products', used: 84, limit: 100, unlimited: false, monthly: false },
        { key: 'staff', used: 3, limit: null, unlimited: true, monthly: false },
        { key: 'suppliers', used: 0, limit: 0, unlimited: false, monthly: false },
        { key: 'publish_now', used: 10, limit: 10, unlimited: false, monthly: true },
      ],
      new Date('2026-10-10T12:00:00Z'),
    )
    expect(meters.map((m) => [m.key, m.value, m.percent, m.tone])).toEqual([
      ['products', '84 of 100', 84, 'near'],
      ['staff', '3 · no limit', null, 'ok'],
      ['publish_now', '10 of 10', 100, 'full'],
    ])
    expect(meters[2]?.note).toBe(`${words.usage.full} · Resets Nov 1, 2026`)
  })

  it('names the card by brand, last 4 and expiry only', () => {
    expect(cardText(sub.card)).toBe('Visa ending 4242 · expires 04/28')
    expect(cardText(null)).toBe(words.card.none)
  })

  it('starts the details from the store’s own until some are saved, with the tax number its country uses', () => {
    expect(billToLines(null, read().store)).toEqual({ lines: ['Kesari', 'GSTIN: Not added yet', 'hello@kesari.example'], kind: 'gstin' })
    const saved = billToLines({ legalName: 'Kesari GmbH', email: 'a@b.de', address: { line1: 'Hauptstr. 1', line2: null, city: 'Berlin', region: null, postal: '10115', country: 'DE' }, taxId: 'DE123456789', taxIdKind: 'vat' }, null)
    expect(saved).toEqual({ lines: ['Kesari GmbH', 'Hauptstr. 1, Berlin, 10115, DE', 'VAT number: DE123456789', 'a@b.de'], kind: 'vat' })
  })

  it('exports invoices with amounts in units of their currency', () => {
    expect(invoiceCsvRows([invoice('i1', 'KC-0001')])).toEqual([[...words.invoices.columns], ['KC-0001', '2026-10-01', 'Growth plan', '833.00', '149.94', 'INR', 'Paid']])
  })
})

describe('the Billing screen', () => {
  it('shows the partner’s plans, who charges, usage, the card, the details and the invoices', async () => {
    await show(owner)
    expect(screen.getByText(/What you pay Kesari Commerce for your shop/)).toBeTruthy()
    expect(screen.getByText(/Shopevy collects it on Kesari Commerce’s behalf/)).toBeTruthy()
    expect(plan('Growth').getByText(words.plans.yours)).toBeTruthy()
    expect(plan('Growth').getByText('₹833.00')).toBeTruthy()
    expect(plan('Growth').queryByRole('button')).toBeNull()
    expect(plan('Free').queryByRole('button')).toBeNull()
    expect(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade })).toBeTruthy()
    expect(screen.getByRole('meter', { name: 'Products' }).getAttribute('aria-valuenow')).toBe('84')
    expect(screen.getByText('Visa ending 4242 · expires 04/28')).toBeTruthy()
    expect(screen.getByText('GSTIN: Not added yet')).toBeTruthy()
    expect(screen.getByText('KC-0002')).toBeTruthy()
    expect(screen.queryByText(/4242 4242/)).toBeNull()
  })

  it('lists the plans cheapest first, whatever order the API sends', async () => {
    api.loadBilling.mockResolvedValue(read({ plans: [pro, growth, free] }))
    await show(owner)
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Free', 'Growth', 'Growth Pro'])
  })

  it('switches the prices to the yearly ones, and a plan with no yearly price offers nothing', async () => {
    await show(owner)
    fireEvent.click(within(screen.getByRole('group', { name: words.period.label })).getByRole('button', { name: words.period.YEAR }))
    expect(plan('Growth').getByText('₹4,999.00')).toBeTruthy()
    expect(plan('Growth').getByRole('button', { name: words.plans.switchTo.YEAR })).toBeTruthy()
    expect(plan('Growth Pro').getByText(words.plans.notOffered.YEAR)).toBeTruthy()
    expect(plan('Growth Pro').queryByRole('button')).toBeNull()
  })

  it('shows what each plan includes on asking', async () => {
    await show(owner)
    const toggle = screen.getByRole('button', { name: words.includes.show })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    const table = within(screen.getByRole('table'))
    expect(table.getByRole('rowheader', { name: 'Your own domain' })).toBeTruthy()
    expect(table.getAllByText('Unlimited').length).toBeGreaterThan(0)
  })

  it('quotes an upgrade now and at period end, states both amounts and the date, and changes it', async () => {
    api.quotePlanChange.mockResolvedValueOnce(quote()).mockResolvedValueOnce(quote({ charge: inr('0'), credit: inr('0'), today: inr('0'), from: sub.periodEnd }))
    await show(owner)
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    expect(api.quotePlanChange.mock.calls).toEqual([
      ['pro', 'MONTH', 'NOW'],
      ['pro', 'MONTH', 'PERIOD_END'],
    ])
    expect(dialog().getByText('Today: ₹180.00 — ₹640.00 for the rest of this period on Growth Pro, less ₹460.00 unused on Growth. From Oct 10, 2026, ₹1,166.00 a month.')).toBeTruthy()
    fireEvent.change(dialog().getByLabelText(words.change.when), { target: { value: 'PERIOD_END' } })
    expect(dialog().getByText(/Nothing changes until Nov 1, 2026/)).toBeTruthy()
    fireEvent.change(dialog().getByLabelText(words.change.when), { target: { value: 'NOW' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth Pro' }))
    await settle()
    expect(api.changePlan).toHaveBeenCalledWith('pro', 'MONTH', 'NOW')
    expect(api.loadBilling).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status').textContent).toContain('You’re on Growth.')
  })

  it('opens Razorpay on a new subscription for the first plan payment when the partner bills by Razorpay (#1744)', async () => {
    const own = { ...sub, collectedBy: 'partner' as const, card: null, upiAutoPay: null }
    api.loadBilling.mockResolvedValue(read({ subscription: own, payments: { available: true, provider: 'razorpay', mode: 'test', subscribed: false } }))
    api.quotePlanChange.mockResolvedValueOnce(quote({ offered: ['NOW'] }))
    api.startPlanPayment.mockResolvedValue({ keyId: 'rzp_test_AbCdEf123456', subscriptionId: 'sub_T1', amount: inr('116600'), mode: 'test', upi: true })
    api.confirmPlanPayment.mockResolvedValue({ subscription: { ...own, plan: { id: 'pro', name: 'Growth Pro' }, upiAutoPay: 'ja••••@okhdfc' }, outcome: 'captured' })
    profile.loadProfile.mockResolvedValue({ name: 'Asha Rao', email: 'asha@example.com', phone: '+919800000000' })
    standInCheckout({ razorpay_subscription_id: 'sub_T1', razorpay_payment_id: 'pay_T1', razorpay_signature: 'a'.repeat(64) })
    await show(owner)
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    expect(dialog().getByText(words.change.payNote)).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth Pro' }))
    await settle()
    await settle()
    expect(api.changePlan).not.toHaveBeenCalled()
    expect(api.startPlanPayment).toHaveBeenCalledWith('pro', 'MONTH', 'NOW')
    expect(checkout.opened).toHaveLength(1)
    expect(checkout.opened[0]).toMatchObject({ key: 'rzp_test_AbCdEf123456', subscription_id: 'sub_T1', prefill: { name: 'Asha Rao', email: 'asha@example.com', contact: '+919800000000' } })
    expect(api.confirmPlanPayment).toHaveBeenCalledWith({ subscriptionId: 'sub_T1', paymentId: 'pay_T1', signature: 'a'.repeat(64) })
    delete window.Razorpay
  })

  it('takes a subscribed store’s plan change through Checkout too, at the period’s end when chosen (#1744)', async () => {
    const own = { ...sub, collectedBy: 'partner' as const, card: { brand: 'visa', last4: '1111', expires: null }, upiAutoPay: null }
    api.loadBilling.mockResolvedValue(read({ subscription: own, payments: { available: true, provider: 'razorpay', mode: 'test', subscribed: true } }))
    api.quotePlanChange.mockResolvedValueOnce(quote()).mockResolvedValueOnce(quote({ charge: inr('0'), credit: inr('0'), today: inr('0'), from: sub.periodEnd }))
    api.startPlanPayment.mockResolvedValue({ keyId: 'rzp_test_AbCdEf123456', subscriptionId: 'sub_T2', amount: inr('0'), mode: 'test', upi: true })
    api.confirmPlanPayment.mockResolvedValue({ subscription: own, outcome: 'captured' })
    profile.loadProfile.mockResolvedValue({ name: 'Asha Rao', email: 'asha@example.com', phone: '+919800000000' })
    standInCheckout({ razorpay_subscription_id: 'sub_T2', razorpay_payment_id: 'pay_T2', razorpay_signature: 'b'.repeat(64) })
    await show(owner)
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    expect(dialog().getByText(words.change.changeNote)).toBeTruthy()
    fireEvent.change(dialog().getByLabelText(words.change.when), { target: { value: 'PERIOD_END' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth Pro' }))
    await settle()
    await settle()
    expect(api.changePlan).not.toHaveBeenCalled()
    expect(api.startPlanPayment).toHaveBeenCalledWith('pro', 'MONTH', 'PERIOD_END')
    expect(checkout.opened[0]).toMatchObject({ subscription_id: 'sub_T2' })
    expect(api.confirmPlanPayment).toHaveBeenCalledWith({ subscriptionId: 'sub_T2', paymentId: 'pay_T2', signature: 'b'.repeat(64) })
    delete window.Razorpay
  })

  it.each([
    { profileIs: 'unreadable', load: () => profile.loadProfile.mockRejectedValue(new Error('offline')), prefill: undefined },
    { profileIs: 'missing', load: () => profile.loadProfile.mockResolvedValue(null), prefill: undefined },
    { profileIs: 'without a phone', load: () => profile.loadProfile.mockResolvedValue({ name: 'Asha Rao', email: 'asha@example.com', phone: null }), prefill: { name: 'Asha Rao', email: 'asha@example.com', contact: undefined } },
  ])('opens Razorpay and takes the payment when the payer’s profile is $profileIs (#1970)', async ({ load, prefill }) => {
    const own = { ...sub, collectedBy: 'partner' as const, card: null, upiAutoPay: null }
    api.loadBilling.mockResolvedValue(read({ subscription: own, payments: { available: true, provider: 'razorpay', mode: 'test', subscribed: false } }))
    api.quotePlanChange.mockResolvedValueOnce(quote({ offered: ['NOW'] }))
    api.startPlanPayment.mockResolvedValue({ keyId: 'rzp_test_AbCdEf123456', subscriptionId: 'sub_T3', amount: inr('116600'), mode: 'test', upi: true })
    api.confirmPlanPayment.mockResolvedValue({ subscription: own, outcome: 'captured' })
    load()
    standInCheckout({ razorpay_subscription_id: 'sub_T3', razorpay_payment_id: 'pay_T3', razorpay_signature: 'c'.repeat(64) })
    await show(owner)
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth Pro' }))
    await settle()
    await settle()
    expect(checkout.opened).toHaveLength(1)
    expect(checkout.opened[0]?.['prefill']).toEqual(prefill)
    expect(api.confirmPlanPayment).toHaveBeenCalledWith({ subscriptionId: 'sub_T3', paymentId: 'pay_T3', signature: 'c'.repeat(64) })
    delete window.Razorpay
  })

  it('sends a store billed through Stripe to Stripe Checkout for its first paid plan, never to Razorpay (#1943)', async () => {
    const usd = (amount: string) => ({ amount, currency: 'USD' })
    const own = { ...sub, collectedBy: 'partner' as const, card: null, upiAutoPay: null, price: usd('2900') }
    api.loadBilling.mockResolvedValue(read({ subscription: own, payments: { available: true, provider: 'stripe', mode: 'test', subscribed: false } }))
    api.quotePlanChange.mockResolvedValueOnce(quote({ offered: ['NOW'], today: usd('9900') }))
    api.startStripePlanPayment.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_a1', mode: 'test' })
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    await show(owner)
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    expect(dialog().getByText(words.change.payNoteStripe)).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth Pro' }))
    await settle()
    expect(api.changePlan).not.toHaveBeenCalled()
    expect(api.startPlanPayment).not.toHaveBeenCalled()
    expect(api.startStripePlanPayment).toHaveBeenCalledWith('pro', 'MONTH')
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_a1')
  })

  it('confirms the session Stripe comes back with once, says the plan is on, and drops it from the address (#1943)', async () => {
    api.confirmStripePlanPayment.mockResolvedValue({ subscription: { ...sub, plan: { id: 'pro', name: 'Growth Pro' } }, outcome: 'captured' })
    const router = await show(owner, { readOnly: false, support: null }, '/billing?stripe_session=cs_test_a1B2c3')
    await settle()
    expect(api.confirmStripePlanPayment).toHaveBeenCalledTimes(1)
    expect(api.confirmStripePlanPayment).toHaveBeenCalledWith('cs_test_a1B2c3')
    expect(screen.getByRole('status').textContent).toContain('You’re on Growth Pro.')
    expect(router.state.location.search).not.toHaveProperty('stripe_session')
  })

  it('takes a smaller plan at the period’s end only, and says when', async () => {
    api.quotePlanChange.mockRejectedValueOnce(new ApiError('AT_PERIOD_END_ONLY', 'later')).mockResolvedValueOnce(quote({ offered: ['PERIOD_END'], charge: inr('0'), credit: inr('0'), today: inr('0'), from: sub.periodEnd, nextPrice: inr('0') }))
    api.loadBilling.mockResolvedValue(read({ plans: [free, { ...growth, current: false }, { ...pro, current: true }], subscription: { ...sub, plan: { id: 'pro', name: 'Growth Pro' } } }))
    api.changePlan.mockResolvedValue({ ...sub, scheduled: { plan: { id: 'growth', name: 'Growth' }, interval: 'MONTH', at: sub.periodEnd } })
    await show(owner)
    fireEvent.click(plan('Growth').getByRole('button', { name: words.plans.downgrade }))
    await settle()
    expect(dialog().queryByLabelText(words.change.when)).toBeNull()
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth' }))
    await settle()
    expect(api.changePlan).toHaveBeenCalledWith('growth', 'MONTH', 'PERIOD_END')
    expect(screen.getByRole('status').textContent).toContain('You’ll move to Growth on Nov 1, 2026.')
  })

  it('keeps a refusal in the dialog that asked, and a quote that fails on the page', async () => {
    api.quotePlanChange.mockResolvedValueOnce(quote({ offered: ['NOW'] }))
    api.changePlan.mockRejectedValueOnce(new ApiError('PAYMENT_FAILED', 'no'))
    await show(owner)
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Growth Pro' }))
    await settle()
    expect(dialog().getByRole('alert').textContent).toBe(words.refused.PAYMENT_FAILED)
    fireEvent.click(dialog().getByRole('button', { name: words.change.cancel }))
    expect(screen.queryByRole('alert')).toBeNull()
    api.quotePlanChange.mockRejectedValueOnce(new ApiError('CHANGE_IN_PROGRESS', 'busy'))
    fireEvent.click(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade }))
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe(words.refused.CHANGE_IN_PROGRESS)
  })

  it('in the trial, pays for a plan from the trial’s end, and asks for the card first when one is needed', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, status: 'trial', trialEndsAt: '2026-10-20T00:00:00.000Z', card: null, plan: { id: 'pro', name: 'Growth Pro' } }, plans: [free, { ...growth, current: false }, { ...pro, current: true }], invoices: { rows: [], next: null } }))
    api.quotePlanChange.mockResolvedValueOnce(inTrial)
    await show(owner)
    expect(plan('Growth Pro').getByText(words.plans.trial)).toBeTruthy()
    expect(screen.getByText(words.invoices.noneTrial)).toBeTruthy()
    expect(plan('Growth Pro').getByRole('button', { name: 'Pay for Growth Pro' })).toBeTruthy()
    fireEvent.click(plan('Growth').getByRole('button', { name: 'Pay for Growth' }))
    await settle()
    expect(dialog().getByRole('heading', { name: 'Pay for Growth' })).toBeTruthy()
    expect(dialog().getByText(fromTrialEnd)).toBeTruthy()
    expect(dialog().getByText(words.change.noCard)).toBeTruthy()
    expect((dialog().getByRole('button', { name: 'Switch to Growth' }) as HTMLButtonElement).disabled).toBe(true)
  })

  describe('a plan paid for in the trial (#1862)', () => {
    const trial: Subscription = { ...sub, status: 'trial', trialEndsAt: '2026-10-20T00:00:00.000Z', card: null, collectedBy: 'partner' }
    const booked: Subscription = { ...trial, card: sub.card, scheduled: { plan: { id: 'pro', name: 'Growth Pro' }, interval: 'MONTH', at: '2026-10-20T00:00:00.000Z' } }

    it('opens Razorpay though nothing is charged today, and says when the plan starts', async () => {
      api.loadBilling.mockResolvedValue(read({ subscription: trial, payments: { available: true, provider: 'razorpay', mode: 'test', subscribed: false } }))
      api.quotePlanChange.mockResolvedValueOnce(inTrial)
      api.startPlanPayment.mockResolvedValue({ keyId: 'rzp_test_AbCdEf123456', subscriptionId: 'sub_T3', amount: inr('0'), mode: 'test', upi: true })
      api.confirmPlanPayment.mockResolvedValue({ subscription: booked, outcome: 'captured' })
      profile.loadProfile.mockResolvedValue({ name: 'Asha Rao', email: 'asha@example.com', phone: '+919800000000' })
      standInCheckout({ razorpay_subscription_id: 'sub_T3', razorpay_payment_id: 'pay_T3', razorpay_signature: 'c'.repeat(64) })
      await show(owner)
      fireEvent.click(plan('Growth Pro').getByRole('button', { name: 'Pay for Growth Pro' }))
      await settle()
      expect(dialog().getByText(fromTrialEnd)).toBeTruthy()
      expect(dialog().getByText(words.change.trialNote)).toBeTruthy()
      fireEvent.click(dialog().getByRole('button', { name: words.change.confirmTrial }))
      await settle()
      await settle()
      expect(checkout.opened).toHaveLength(1)
      expect(api.changePlan).not.toHaveBeenCalled()
      expect(screen.getByRole('status').textContent).toContain('Growth Pro starts on Oct 20, 2026, when your free trial ends.')
      delete window.Razorpay
    })

    it('sends a Stripe store to save its card, and says on the way back when the plan starts', async () => {
      api.loadBilling.mockResolvedValue(read({ subscription: trial, payments: { available: true, provider: 'stripe', mode: 'test', subscribed: false } }))
      api.quotePlanChange.mockResolvedValueOnce(inTrial)
      api.startStripePlanPayment.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_a1', mode: 'test' })
      const assign = vi.fn()
      vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
      await show(owner)
      fireEvent.click(plan('Growth Pro').getByRole('button', { name: 'Pay for Growth Pro' }))
      await settle()
      expect(dialog().getByText(words.change.trialNoteStripe)).toBeTruthy()
      fireEvent.click(dialog().getByRole('button', { name: words.change.confirmTrial }))
      await settle()
      expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_a1')
      cleanup()
      api.confirmStripePlanPayment.mockResolvedValue({ subscription: booked, outcome: 'captured' })
      await show(owner, { readOnly: false, support: null }, '/billing?stripe_session=cs_test_a1B2c3')
      await settle()
      expect(screen.getByRole('status').textContent).toContain('Growth Pro starts on Oct 20, 2026, when your free trial ends. Nothing was charged today.')
    })

    it('marks the plan picked with its date and no button, and offers the others instead of it', async () => {
      api.loadBilling.mockResolvedValue(read({ subscription: booked, payments: { available: true, provider: 'stripe', mode: 'test', subscribed: true } }))
      await show(owner)
      expect(plan('Growth Pro').getByText('Starts Oct 20, 2026')).toBeTruthy()
      expect(plan('Growth Pro').queryByRole('button', { name: /Pay for|Choose|Switch|Upgrade/ })).toBeNull()
      expect(plan('Growth').getByRole('button', { name: 'Choose Growth instead' })).toBeTruthy()
      expect(screen.queryByText(/^Pay for/)).toBeNull()
    })
  })

  describe('not on a paid plan (#1862)', () => {
    const stripePayments = { available: true, provider: 'stripe' as const, mode: 'test' as const, subscribed: false }
    const lapsed: Subscription = { ...sub, status: 'past_due', trialEndsAt: '2026-10-20T00:00:00.000Z', card: null, collectedBy: 'partner' }
    const readOnly = { readOnly: true, support: null }
    const switching = /^(Switch to|Choose|Upgrade|Downgrade)/

    it('after the trial, says when it ended and pays for the only plan, the one it was on', async () => {
      api.loadBilling.mockResolvedValue(read({ subscription: lapsed, payments: stripePayments, plans: [growth], invoices: { rows: [], next: null } }))
      api.quotePlanChange.mockResolvedValueOnce(quote({ offered: ['NOW'], charge: inr('83300'), credit: inr('0'), today: inr('83300'), nextPrice: inr('83300') }))
      api.startStripePlanPayment.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_a1', mode: 'test' })
      const assign = vi.fn()
      vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
      await show(owner, readOnly)
      expect(screen.getByText('Your free trial ended on Oct 20, 2026.').parentElement?.textContent).toContain('Pay for Growth to keep your shop selling.')
      expect(screen.queryByText(words.readOnly)).toBeNull()
      fireEvent.click(plan('Growth').getByRole('button', { name: 'Pay for Growth' }))
      await settle()
      expect(dialog().getByText('It starts today. You pay ₹833.00 today, then ₹833.00 a month.')).toBeTruthy()
      expect(dialog().queryByText(/ends your free trial/)).toBeNull()
      fireEvent.click(dialog().getByRole('button', { name: 'Pay ₹833.00' }))
      await settle()
      expect(api.startStripePlanPayment).toHaveBeenCalledWith('growth', 'MONTH')
      expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_a1')
    })

    it.each([
      { store: 'after the trial, with several plans', subscription: lapsed, state: readOnly, notice: true },
      { store: 'on a free plan', subscription: { ...sub, plan: { id: 'free', name: 'Free' }, price: inr('0'), card: null, collectedBy: 'partner' as const }, state: { readOnly: false, support: null }, notice: false },
      { store: 'past due with no subscription after a scheduled move', subscription: { ...lapsed, trialEndsAt: null }, state: readOnly, notice: false },
    ])('pays for every paid plan $store', async ({ subscription, state, notice }) => {
      api.loadBilling.mockResolvedValue(read({ subscription, payments: stripePayments, plans: [free, growth, pro].map((p) => ({ ...p, current: p.id === subscription.plan.id })) }))
      await show(owner, state)
      expect(plan('Growth').getByRole('button', { name: 'Pay for Growth' })).toBeTruthy()
      expect(plan('Growth Pro').getByRole('button', { name: 'Pay for Growth Pro' })).toBeTruthy()
      expect(plan('Growth').queryByRole('button', { name: switching })).toBeNull()
      expect(plan('Growth Pro').queryByRole('button', { name: switching })).toBeNull()
      expect(Boolean(screen.queryByText(words.banners.trialEnded.many, { exact: false }))).toBe(notice)
    })

    it('pays for the trial’s own plan when a move is scheduled, rather than offering to keep it', async () => {
      const scheduled = { plan: { id: 'pro', name: 'Growth Pro' }, interval: 'MONTH' as const, at: sub.periodEnd }
      api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, status: 'trial', trialEndsAt: sub.periodEnd, scheduled, collectedBy: 'partner' }, payments: stripePayments }))
      api.quotePlanChange.mockResolvedValueOnce(inTrial)
      await show(owner)
      fireEvent.click(plan('Growth').getByRole('button', { name: 'Pay for Growth' }))
      await settle()
      expect(api.quotePlanChange).toHaveBeenCalledWith('growth', 'MONTH', 'NOW')
      expect(dialog().getByRole('button', { name: words.change.confirmTrial })).toBeTruthy()
    })

    it('keeps “Upgrade” and “Switch to” for a past-due store that has a subscription', async () => {
      api.loadBilling.mockResolvedValue(read({ subscription: { ...lapsed, trialEndsAt: null }, payments: { ...stripePayments, subscribed: true } }))
      await show(owner, readOnly)
      expect(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade })).toBeTruthy()
      expect(plan('Growth').queryByRole('button')).toBeNull()
      expect(screen.getByText(words.readOnly)).toBeTruthy()
    })
  })

  it('says until when the own domain works without it in the plan, and once it is paused', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, ownDomain: { host: 'shop.kesari.in', servesUntil: '2026-11-10T00:00:00.000Z', paused: false } } }))
    await show(owner)
    expect(screen.getByText('shop.kesari.in works until Nov 10, 2026.')).toBeTruthy()
    cleanup()
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, ownDomain: { host: 'shop.kesari.in', servesUntil: null, paused: true } } }))
    await show(owner)
    expect(screen.getByText('shop.kesari.in is paused.')).toBeTruthy()
  })

  it('keeps the plan it is on when a smaller one is scheduled', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, scheduled: { plan: { id: 'free', name: 'Free' }, interval: 'MONTH', at: sub.periodEnd } } }))
    await show(owner)
    expect(screen.getByText('You move to Free on Nov 1, 2026.')).toBeTruthy()
    expect(plan('Free').getByText('From Nov 1, 2026')).toBeTruthy()
    fireEvent.click(plan('Growth').getByRole('button', { name: 'Keep Growth' }))
    expect(dialog().getByText('Your move to Free is called off. You stay on Growth.')).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: 'Keep Growth' }))
    await settle()
    expect(api.quotePlanChange).not.toHaveBeenCalled()
    expect(api.changePlan).toHaveBeenCalledWith('growth', 'MONTH', 'NOW')
  })

  it('saves the details on invoices, checking what it can and keeping the API’s refusal in the dialog', async () => {
    api.saveBillingDetails.mockRejectedValueOnce(new ApiError('INVALID_INPUT', 'bad')).mockResolvedValueOnce({ legalName: 'Kesari', email: 'hello@kesari.example', address: { line1: '14 MG Road', line2: null, city: 'Bengaluru', region: 'KA', postal: '560001', country: 'IN' }, taxId: '29ABCDE1234F1Z5', taxIdKind: 'gstin' })
    await show(owner)
    fireEvent.click(screen.getByRole('button', { name: words.details.editLabel }))
    const form = dialog()
    expect((form.getByLabelText(new RegExp(`^${words.details.form.line1}\\s*$`)) as HTMLInputElement).value).toBe('14 MG Road')
    fireEvent.change(form.getByLabelText(new RegExp(words.details.form.email)), { target: { value: 'not-an-email' } })
    fireEvent.click(form.getByRole('button', { name: words.details.form.save }))
    expect(form.getByRole('alert').textContent).toBe(words.details.form.badEmail)
    fireEvent.change(form.getByLabelText(new RegExp(words.details.form.email)), { target: { value: ' hello@kesari.example ' } })
    fireEvent.change(form.getByLabelText(/GSTIN/), { target: { value: '29ABCDE1234F1Z5' } })
    fireEvent.click(form.getByRole('button', { name: words.details.form.save }))
    await settle()
    expect(form.getByRole('alert').textContent).toBe(words.refused.INVALID_INPUT)
    fireEvent.click(form.getByRole('button', { name: words.details.form.save }))
    await settle()
    expect(api.saveBillingDetails).toHaveBeenLastCalledWith({ legalName: 'Kesari', email: 'hello@kesari.example', address: { line1: '14 MG Road', line2: null, city: 'Bengaluru', region: 'KA', postal: '560001', country: 'IN' }, taxId: '29ABCDE1234F1Z5' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('GSTIN: 29ABCDE1234F1Z5')).toBeTruthy()
  })

  it('pages the invoices, exports them all and opens a PDF at its provider’s link', async () => {
    api.loadMoreInvoices.mockResolvedValue({ rows: [invoice('i1', 'KC-0001')], next: null })
    api.loadAllInvoices.mockResolvedValue([invoice('i2', 'KC-0002'), invoice('i1', 'KC-0001')])
    api.invoicePdf.mockResolvedValue('https://pay.stripe.com/invoice/x/pdf')
    const replace = vi.fn()
    vi.spyOn(window, 'open').mockReturnValue({ opener: null, location: { replace }, close: vi.fn() } as unknown as Window)
    await show(owner)
    fireEvent.click(screen.getByRole('button', { name: words.invoices.more }))
    await settle()
    expect(api.loadMoreInvoices).toHaveBeenCalledWith('c1')
    expect(screen.getByText('KC-0001')).toBeTruthy()
    expect(screen.queryByRole('button', { name: words.invoices.more })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: words.invoices.exportAll }))
    await settle()
    expect(download.downloadCsv).toHaveBeenCalledWith(expect.stringContaining('KC-0001'), words.invoices.file)
    fireEvent.click(screen.getByRole('button', { name: 'PDF of invoice KC-0002' }))
    await settle()
    expect(api.invoicePdf).toHaveBeenCalledWith('i2')
    expect(replace).toHaveBeenCalledWith('https://pay.stripe.com/invoice/x/pdf')
  })

  it('never lets a late first read replace the one after it', async () => {
    let answer: (r: BillingRead) => void = () => undefined
    api.loadBilling.mockReturnValueOnce(new Promise<BillingRead>((resolve) => (answer = resolve)))
    const router = await show(owner)
    await act(() => router.navigate({ to: '/billing', search: { state: 'trial' } }))
    await settle()
    answer(read())
    await settle()
    expect(screen.getAllByText(words.plans.trial).length).toBe(1)
    expect(screen.queryByText('KC-0002')).toBeNull()
  })
})

describe('who may see and change Billing', () => {
  it('turns away a Manager and a supplier without asking the API', async () => {
    for (const acting of [manager, supplier]) {
      await show(acting)
      expect(screen.getByText(words.denied.title)).toBeTruthy()
      cleanup()
    }
    expect(api.loadBilling).not.toHaveBeenCalled()
  })

  it('lets a support session read but change nothing', async () => {
    await show(owner, { readOnly: true, support: { partnerName: 'Kesari Commerce' } })
    expect(screen.getByText(words.readOnly)).toBeTruthy()
    expect(plan('Growth Pro').queryByRole('button')).toBeNull()
    expect(screen.queryByRole('button', { name: words.details.editLabel })).toBeNull()
  })

  it('while past due, still offers a plan but not the details', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, status: 'past_due' } }))
    await show(owner, { readOnly: true, support: null })
    expect(plan('Growth Pro').getByRole('button', { name: words.plans.upgrade })).toBeTruthy()
    expect(screen.queryByRole('button', { name: words.details.editLabel })).toBeNull()
  })

  it('offers no plan change where the partner bills, or once the store is closing', async () => {
    api.loadBilling.mockResolvedValueOnce(read({ subscription: { ...sub, collectedBy: 'partner' } })).mockResolvedValueOnce(read({ subscription: { ...sub, cancelAt: sub.periodEnd } }))
    await show(owner)
    expect(screen.getByText(/Kesari Commerce bills you directly/)).toBeTruthy()
    expect(plan('Growth Pro').queryByRole('button')).toBeNull()
    cleanup()
    await show(owner)
    expect(plan('Growth Pro').queryByRole('button')).toBeNull()
  })

  it('says when the store has no plan yet', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: null }))
    await show(owner)
    expect(screen.getByText(words.noPlan.title)).toBeTruthy()
  })

  it('says the plan didn’t load and reads again on Try again', async () => {
    api.loadBilling.mockRejectedValueOnce(new Error('down'))
    await show(owner)
    expect(screen.getByText(words.error.title)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: words.error.retry }))
    await settle()
    expect(screen.getByText('KC-0002')).toBeTruthy()
  })
})

describe('Close my store', () => {
  const close = async () => {
    fireEvent.click(screen.getByRole('button', { name: words.close.open }))
    return dialog()
  }

  it('restates what closing does to a paid plan, and closes', async () => {
    api.cancelStore.mockRejectedValueOnce(new ApiError('PROVIDER_UNAVAILABLE', 'down')).mockResolvedValueOnce({ ...sub, cancelAt: sub.periodEnd })
    await show(owner)
    const d = await close()
    expect(d.getByText('Kesari')).toBeTruthy()
    expect(d.getByText('Your shop keeps selling until Nov 1, 2026, then goes offline. The portal becomes view-only now.')).toBeTruthy()
    expect(d.getByText(words.close.kept)).toBeTruthy()
    expect(d.getByText('Or move to Free instead and keep selling 10 products.')).toBeTruthy()
    fireEvent.change(d.getByLabelText(words.close.next), { target: { value: 'close' } })
    fireEvent.click(d.getByRole('button', { name: words.close.confirm }))
    await settle()
    expect(d.getByRole('alert').textContent).toBe(words.refused.PROVIDER_UNAVAILABLE)
    fireEvent.click(d.getByRole('button', { name: words.close.confirm }))
    await settle()
    expect(api.cancelStore).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('Your store is closing. It sells until Nov 1, 2026.')
    expect(api.loadBilling).toHaveBeenCalledTimes(2)
  })

  it('says a trial closes at once, and offers no free plan the store can’t move to', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, status: 'trial', collectedBy: 'partner' } }))
    await show(owner)
    const d = await close()
    expect(d.getByText(words.close.now)).toBeTruthy()
    expect(within(d.getByLabelText(words.close.next)).queryByText('Move to Free instead')).toBeNull()
  })

  it('takes the data first: three parts, read back until done, each a download, and the job outlives a reload', async () => {
    api.exportStoreData.mockResolvedValue('x1')
    const part = (kind: 'products' | 'orders' | 'customers', state: 'queued' | 'done') => ({ id: kind, kind, state, rows: state === 'done' ? 2 : null, truncated: false, csv: state === 'done' ? 'a\n1\n2\n' : null, expiresAt: null })
    api.loadStoreDataExport.mockResolvedValueOnce([part('products', 'queued'), part('orders', 'queued'), part('customers', 'queued')]).mockResolvedValue([part('products', 'done'), part('orders', 'done'), part('customers', 'done')])
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await show(owner)
      const d = await close()
      fireEvent.click(d.getByRole('button', { name: words.close.confirm }))
      await settle()
      expect(api.cancelStore).not.toHaveBeenCalled()
      expect(sessionStorage.getItem('df-store-data-export:s1')).toBe('x1')
      expect(screen.getByText(words.data.preparing)).toBeTruthy()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3100)
      })
      const panel = within(screen.getByRole('region', { name: words.data.title }))
      expect(panel.getAllByRole('link', { name: words.data.download }).map((a) => a.getAttribute('download'))).toEqual(['store-products.csv', 'store-orders.csv', 'store-customers.csv'])
      expect(panel.queryByText(words.data.preparing)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
    cleanup()
    api.loadStoreDataExport.mockClear()
    await show(owner)
    expect(api.loadStoreDataExport).toHaveBeenCalledWith('x1')
  })

  it('forgets a remembered export the API no longer answers for, so Download my data works again', async () => {
    sessionStorage.setItem('df-store-data-export:s1', 'gone')
    api.loadStoreDataExport.mockResolvedValue([])
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, cancelAt: sub.periodEnd } }))
    await show(owner, { readOnly: true, support: null })
    expect(api.loadStoreDataExport).toHaveBeenCalledWith('gone')
    expect(screen.queryByText(words.data.preparing)).toBeNull()
    expect((screen.getByRole('button', { name: words.banners.closing.action }) as HTMLButtonElement).disabled).toBe(false)
    expect(sessionStorage.getItem('df-store-data-export:s1')).toBeNull()
  })

  it('remembers an export per store', async () => {
    sessionStorage.setItem('df-store-data-export:other', 'x9')
    await show(owner)
    expect(api.loadStoreDataExport).not.toHaveBeenCalled()
  })

  it('moves to the free plan instead, from its quote, and goes on to choose what to keep', async () => {
    api.quotePlanChange.mockRejectedValueOnce(new ApiError('AT_PERIOD_END_ONLY', 'later')).mockResolvedValueOnce(quote({ offered: ['PERIOD_END'], charge: inr('0'), credit: inr('0'), today: inr('0'), from: sub.periodEnd, nextPrice: inr('0') }))
    api.changePlan.mockResolvedValue({ ...sub, scheduled: { plan: { id: 'free', name: 'Free' }, interval: 'MONTH', at: sub.periodEnd } })
    const router = await show(owner)
    const d = await close()
    fireEvent.change(d.getByLabelText(words.close.next), { target: { value: 'free' } })
    fireEvent.click(d.getByRole('button', { name: words.close.confirm }))
    await settle()
    expect(api.quotePlanChange).toHaveBeenLastCalledWith('free', 'MONTH', 'PERIOD_END')
    fireEvent.click(dialog().getByRole('button', { name: 'Switch to Free' }))
    await settle()
    expect(api.changePlan).toHaveBeenCalledWith('free', 'MONTH', 'PERIOD_END')
    expect(router.state.location.pathname).toBe('/billing/keep')
  })

  it('once closing, says until when, offers the data and not closing again; a support session gets neither', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: { ...sub, cancelAt: sub.periodEnd } }))
    await show(owner, { readOnly: true, support: null })
    expect(screen.getByText('Your shop closes on Nov 1, 2026.')).toBeTruthy()
    expect(screen.getByRole('button', { name: words.banners.closing.action })).toBeTruthy()
    expect(screen.queryByRole('button', { name: words.close.open })).toBeNull()
    cleanup()
    await show(owner, { readOnly: true, support: { partnerName: 'Kesari Commerce' } })
    expect(screen.queryByRole('button', { name: words.banners.closing.action })).toBeNull()
    expect(screen.queryByRole('button', { name: words.close.open })).toBeNull()
  })

  it('leads to Choose what to keep from a scheduled change and from the trial', async () => {
    api.loadBilling.mockResolvedValueOnce(read({ subscription: { ...sub, scheduled: { plan: { id: 'free', name: 'Free' }, interval: 'MONTH', at: sub.periodEnd } } })).mockResolvedValueOnce(read({ subscription: { ...sub, status: 'trial' } }))
    await show(owner)
    expect(screen.getByRole('link', { name: words.banners.scheduled.action }).getAttribute('href')).toBe('/billing/keep')
    cleanup()
    await show(owner)
    expect(screen.getByRole('link', { name: 'Or choose what to keep on Free' }).getAttribute('href')).toBe('/billing/keep')
  })
})

describe('adding and updating the card that pays for the plan (#1949)', () => {
  const card = () => within(screen.getByRole('region', { name: words.card.title }))
  const trial: Subscription = { ...sub, status: 'trial', trialEndsAt: '2026-10-20T00:00:00.000Z', card: null, collectedBy: 'partner' }
  const paying: Subscription = { ...sub, collectedBy: 'partner' }
  const razorpay = { available: true, provider: 'razorpay', mode: 'test', subscribed: true } as const
  const answer = { razorpay_subscription_id: 'sub_T9', razorpay_payment_id: 'pay_T9', razorpay_signature: 'c'.repeat(64) }
  const start = { keyId: 'rzp_test_AbCdEf123456', subscriptionId: 'sub_T9', amount: inr('0'), mode: 'test' as const, upi: true }

  beforeEach(() => profile.loadProfile.mockResolvedValue(null))

  it('adds a card in the trial through Razorpay as the trial’s own plan from its end, nothing charged', async () => {
    api.loadBilling.mockResolvedValueOnce(read({ subscription: trial, payments: { ...razorpay, subscribed: false } }))
    const booked: Subscription = { ...trial, card: { brand: 'visa', last4: '4242', expires: '2029-08' }, scheduled: { plan: { id: 'growth', name: 'Growth' }, interval: 'MONTH', at: '2026-10-20T00:00:00.000Z' } }
    api.loadBilling.mockResolvedValue(read({ subscription: booked, payments: razorpay }))
    api.startPlanPayment.mockResolvedValue(start)
    api.confirmPlanPayment.mockResolvedValue({ subscription: booked, outcome: 'captured' })
    standInCheckout(answer)
    await show(owner)
    fireEvent.click(card().getByRole('button', { name: words.card.add }))
    await settle()
    await settle()
    expect(api.startPlanPayment).toHaveBeenCalledWith('growth', 'MONTH', 'NOW')
    expect(checkout.opened[0]?.['description']).toBe('The card for your Growth plan')
    expect(api.confirmPlanPayment).toHaveBeenCalledWith({ paymentId: 'pay_T9', subscriptionId: 'sub_T9', signature: 'c'.repeat(64) })
    expect(card().getByText('Visa ending 4242 · expires 08/29')).toBeTruthy()
    expect(card().getByText('Saved for your plan. Nothing is charged until your trial ends on Oct 20, 2026.')).toBeTruthy()
    expect(card().getByRole('button', { name: words.card.update })).toBeTruthy()
    delete window.Razorpay
  })

  it('updates the card through Razorpay and says so, with no Remove', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: paying, payments: razorpay }))
    api.startCardChange.mockResolvedValue(start)
    api.confirmPlanPayment.mockResolvedValue({ subscription: paying, outcome: 'captured' })
    standInCheckout(answer)
    await show(owner)
    expect(card().queryByRole('button', { name: /remove/i })).toBeNull()
    fireEvent.click(card().getByRole('button', { name: words.card.update }))
    await settle()
    await settle()
    expect(api.startCardChange).toHaveBeenCalledTimes(1)
    expect(api.startPlanPayment).not.toHaveBeenCalled()
    expect(checkout.opened).toHaveLength(1)
    expect(card().getByRole('status').textContent).toBe(words.card.updated)
    delete window.Razorpay
  })

  it('keeps the old card and says so when the provider refuses the new one', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: paying, payments: razorpay }))
    api.startCardChange.mockResolvedValue(start)
    api.confirmPlanPayment.mockRejectedValue(new ApiError('PAYMENT_FAILED', 'refused'))
    standInCheckout(answer)
    await show(owner)
    fireEvent.click(card().getByRole('button', { name: words.card.update }))
    await settle()
    await settle()
    expect(card().getByRole('alert').textContent).toBe(words.card.refused)
    expect(card().getByText('Visa ending 4242 · expires 04/28')).toBeTruthy()
    delete window.Razorpay
  })

  it('sends a Stripe store to Stripe’s card form, and confirms the card it comes back with once', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: paying, payments: { ...razorpay, provider: 'stripe' } }))
    api.startStripeCardChange.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_c1', mode: 'test' })
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    await show(owner)
    fireEvent.click(card().getByRole('button', { name: words.card.update }))
    await settle()
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_c1')
    cleanup()
    api.confirmStripeCardChange.mockResolvedValue({ subscription: paying, outcome: 'captured' })
    const router = await show(owner, { readOnly: false, support: null }, '/billing?stripe_card=cs_test_c1D2e3')
    await settle()
    expect(api.confirmStripeCardChange).toHaveBeenCalledTimes(1)
    expect(api.confirmStripeCardChange).toHaveBeenCalledWith('cs_test_c1D2e3')
    expect(api.confirmStripePlanPayment).not.toHaveBeenCalled()
    expect(card().getByRole('status').textContent).toBe(words.card.updated)
    expect(router.state.location.search).not.toHaveProperty('stripe_card')
  })

  it('offers no card buttons while the store is view-only, and nothing of the box to a Manager', async () => {
    api.loadBilling.mockResolvedValue(read({ subscription: paying, payments: razorpay }))
    await show(owner, { readOnly: true, support: null })
    expect(card().queryByRole('button')).toBeNull()
    cleanup()
    await show(manager)
    expect(screen.queryByRole('region', { name: words.card.title })).toBeNull()
  })
})
