// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { noPlanPayments, type PlanPayments, type Subscription } from '../../api/billing'
import { messages } from '../../messages'
import { PaymentMethodCard } from './PaymentMethodCard'

// Card that pays for your plan on a partner's own billing (#1744, #1949): the method its Razorpay or Stripe subscription
// charges, added in a paid plan's trial or updated later, never removed.
const words = messages.billing.card
const sub: Subscription = {
  plan: { id: 'growth', name: 'Growth' },
  status: 'trial',
  interval: 'MONTH',
  price: { amount: '99900', currency: 'INR' },
  periodStart: '2026-11-01T00:00:00.000Z',
  periodEnd: '2026-12-01T00:00:00.000Z',
  trialEndsAt: '2026-11-15T00:00:00.000Z',
  cancelAt: null,
  scheduled: null,
  card: null,
  upiAutoPay: null,
  collectedBy: 'partner',
  partnerName: 'Kesari Commerce',
  asOf: null,
  ownDomain: null,
}
const razorpay: PlanPayments = { available: true, provider: 'razorpay', mode: 'test', subscribed: false }
const saved: Subscription = { ...sub, status: 'active', trialEndsAt: null, card: { brand: 'visa', last4: '4242', expires: '2029-08' } }

afterEach(cleanup)

describe('the card that pays for the plan', () => {
  it('says the partner hasn’t set up card payments while it has no provider, with nothing to add', () => {
    render(<PaymentMethodCard sub={sub} payments={noPlanPayments} canChange />)
    expect(screen.getByText(words.none)).toBeTruthy()
    expect(screen.getByText(words.unavailable.replaceAll('{partner}', 'Kesari Commerce'))).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers Add card in a paid plan’s trial, and only to someone who may change billing', () => {
    render(<PaymentMethodCard sub={sub} payments={razorpay} canChange />)
    expect(screen.getByRole('button', { name: words.add })).toBeTruthy()
    expect(screen.queryByText(words.savedWithPlan)).toBeNull()
    expect(screen.getByText(words.testMode)).toBeTruthy()
    cleanup()
    render(<PaymentMethodCard sub={sub} payments={razorpay} canChange={false} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers no Add card outside the trial, or on a free plan, where the card comes with paying', () => {
    render(<PaymentMethodCard sub={{ ...sub, status: 'active', trialEndsAt: null }} payments={razorpay} canChange />)
    expect(screen.getByText(words.savedWithPlan)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    render(<PaymentMethodCard sub={{ ...sub, price: { amount: '0', currency: 'INR' } }} payments={razorpay} canChange />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows the saved card and offers Update card, never Remove', () => {
    render(<PaymentMethodCard sub={saved} payments={{ ...razorpay, mode: 'live', subscribed: true }} canChange />)
    expect(screen.getByText('Visa ending 4242 · expires 08/29')).toBeTruthy()
    expect(screen.getByRole('button', { name: words.update })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull()
    expect(screen.queryByText(words.testMode)).toBeNull()
  })

  it('shows UPI AutoPay as Razorpay names it, and says nothing is charged before the trial ends', () => {
    render(<PaymentMethodCard sub={{ ...sub, upiAutoPay: 'ma••••@okhdfc' }} payments={{ ...razorpay, subscribed: true }} canChange />)
    expect(screen.getByText('UPI AutoPay · ma••••@okhdfc')).toBeTruthy()
    expect(screen.getByText('Saved for your plan. Nothing is charged until your trial ends on Nov 15, 2026.')).toBeTruthy()
    expect(screen.getByRole('button', { name: words.update })).toBeTruthy()
  })

  it('offers no Update card while past due or closing', () => {
    render(<PaymentMethodCard sub={{ ...saved, status: 'past_due' }} payments={{ ...razorpay, subscribed: true }} canChange />)
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    render(<PaymentMethodCard sub={{ ...saved, cancelAt: '2026-12-01T00:00:00.000Z' }} payments={{ ...razorpay, subscribed: true }} canChange />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says a card was updated, or that it couldn’t be saved, in the box', () => {
    render(<PaymentMethodCard sub={saved} payments={{ ...razorpay, subscribed: true }} canChange status={{ tone: 'refused', text: words.refused }} />)
    expect(screen.getByRole('alert').textContent).toBe(words.refused)
    expect(screen.getByText('Visa ending 4242 · expires 08/29')).toBeTruthy()
    cleanup()
    render(<PaymentMethodCard sub={saved} payments={{ ...razorpay, subscribed: true }} canChange status={{ tone: 'done', text: words.updated }} />)
    expect(screen.getByRole('status').textContent).toBe(words.updated)
  })
})
