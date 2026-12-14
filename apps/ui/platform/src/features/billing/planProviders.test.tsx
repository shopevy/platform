// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fill, messages } from '../../messages'
import { PlanProviders } from './PlanProviders'

// Billing › How merchants pay (SAAS §7.6): a provider per currency, and what a switch says before it moves stores.
const words = messages.billing.providers
let providers = {
  razorpayConnected: true,
  stripeConnected: true,
  currencies: [
    { currency: 'INR', provider: 'razorpay', stores: { razorpay: 3, stripe: 0 } },
    { currency: 'USD', provider: 'stripe', stores: { razorpay: 0, stripe: 0 } },
  ],
}
const sent: { query: string; variables?: Record<string, unknown> }[] = []

beforeEach(() => {
  sent.length = 0
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { query: string; variables?: Record<string, unknown> }
    sent.push(body)
    const data = body.query.includes('setPlanProvider') ? { setPlanProvider: { ok: true, reason: null } } : { planProviders: providers }
    return Promise.resolve(new Response(JSON.stringify({ data })))
  })
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('how merchants pay', () => {
  it('shows each currency’s provider and offers to switch it', async () => {
    render(<PlanProviders mayChange onToast={vi.fn()} />)
    expect(await screen.findByText('INR')).toBeTruthy()
    expect(screen.getByText(fill(words.through, { provider: 'Razorpay' }))).toBeTruthy()
    expect(screen.getByText('3 stores pay this way now')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Switch to Stripe' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Switch to Razorpay' })).toBeTruthy()
  })

  it('says how many stores move before switching, and sends the currency and provider', async () => {
    const user = userEvent.setup()
    const toast = vi.fn()
    render(<PlanProviders mayChange onToast={toast} />)
    await user.click(await screen.findByRole('button', { name: 'Switch to Stripe' }))
    expect(screen.getByText(/3 stores pay in INR through Razorpay now/)).toBeTruthy()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Switch to Stripe' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Merchants now pay in INR through Stripe.'))
    expect(sent.find((s) => s.query.includes('setPlanProvider'))?.variables).toEqual({ currency: 'INR', provider: 'stripe' })
  })

  it('asks for the other account first when it isn’t connected, and offers nothing to read-only people', async () => {
    providers = { ...providers, stripeConnected: false }
    const { unmount } = render(<PlanProviders mayChange onToast={vi.fn()} />)
    expect(await screen.findByText(fill(words.connectFirst, { provider: 'Stripe' }))).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Switch to Stripe' })).toBeNull()
    unmount()
    render(<PlanProviders mayChange={false} onToast={vi.fn()} />)
    expect(await screen.findByText(words.ownersAndFinance)).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    providers = { ...providers, stripeConnected: true }
  })
})
