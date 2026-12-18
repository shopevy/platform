import { describe, expect, it } from 'vitest'
import { StripeRefused } from './api'
import { isStripeUrl, stripeKeyHintOf, stripeKeysSchema, stripePlanBilling } from './planBilling'

const recording = (answers: { status: number; json: unknown }[], seen: Request[]) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(new Request(input, init))
    const a = answers[seen.length - 1] ?? answers[answers.length - 1]
    return Response.json(a?.json, { status: a?.status ?? 200 })
  }) as typeof fetch

const session = { id: 'cs_test_a1B2c3D4e5', status: 'open', customer: 'cus_1', url: 'https://checkout.stripe.com/c/pay/cs_test_a1B2c3D4e5' }

describe('plan billing on the partner’s Stripe account', () => {
  it('takes a secret or restricted key and a webhook secret, and shows only the kind, mode and last four', () => {
    expect(stripeKeysSchema.safeParse({ secretKey: 'rk_live_AbCdEf123456', webhookSecret: 'whsec_AbCdEf123456' }).success).toBe(true)
    expect(stripeKeysSchema.safeParse({ secretKey: 'pk_live_AbCdEf123456', webhookSecret: 'whsec_AbCdEf123456' }).success).toBe(false)
    expect(stripeKeysSchema.safeParse({ secretKey: 'sk_test_AbCdEf123456', webhookSecret: 'secret' }).success).toBe(false)
    expect(stripeKeyHintOf('sk_live_AbCdEf123456')).toBe('sk_live_••••3456')
  })

  it('opens Checkout for a subscription at the plan’s price, with the metadata on the subscription too', async () => {
    const seen: Request[] = []
    const api = stripePlanBilling({ fetchImpl: recording([{ status: 200, json: session }], seen) })('sk_test_AbCdEf123456')
    const made = await api.createCheckout(
      { customer: 'cus_1', price: { product: 'dfplan_1', currency: 'USD', amount: 2900, interval: 'month' }, metadata: { store_id: 's1' }, successUrl: 'https://s.example/billing?x', cancelUrl: 'https://s.example/billing' },
      'plan-checkout:k1',
    )
    const body = new URLSearchParams(await seen[0]?.text())
    expect(made.id).toBe(session.id)
    expect(seen[0]?.headers.get('idempotency-key')).toBe('plan-checkout:k1')
    expect(body.get('mode')).toBe('subscription')
    expect(body.get('line_items[0][price_data][currency]')).toBe('usd')
    expect(body.get('line_items[0][price_data][unit_amount]')).toBe('2900')
    expect(body.get('metadata[store_id]')).toBe('s1')
    expect(body.get('subscription_data[metadata][store_id]')).toBe('s1')
    expect(body.has('subscription_data[trial_end]')).toBe(false)
  })

  it('opens Checkout with the first charge at the trial’s end (#1862)', async () => {
    const seen: Request[] = []
    const api = stripePlanBilling({ fetchImpl: recording([{ status: 200, json: session }], seen) })('sk_test_AbCdEf123456')
    await api.createCheckout(
      { customer: 'cus_1', price: { product: 'dfplan_1', currency: 'USD', amount: 2900, interval: 'month' }, metadata: {}, trialEnd: new Date('2026-11-15T00:00:00.500Z'), successUrl: 'https://s.example/billing?x', cancelUrl: 'https://s.example/billing' },
      'plan-checkout:k2',
    )
    expect(new URLSearchParams(await seen[0]?.text()).get('subscription_data[trial_end]')).toBe(String(Date.UTC(2026, 10, 15) / 1000))
  })

  it('reads the subscription’s card, none when it has no default, and names a refused key', async () => {
    const seen: Request[] = []
    const fetchImpl = recording([{ status: 200, json: { default_payment_method: 'pm_1' } }, { status: 200, json: { id: 'pm_1', card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 } } }], seen)
    expect(await stripePlanBilling({ fetchImpl })('sk_test_AbCdEf123456').subscriptionCard('sub_1')).toMatchObject({ last4: '4242' })
    expect(await stripePlanBilling({ fetchImpl: recording([{ status: 200, json: { default_payment_method: null } }], []) })('sk_test_AbCdEf123456').subscriptionCard('sub_1')).toBeNull()
    const refused = stripePlanBilling({ fetchImpl: recording([{ status: 401, json: { error: { code: 'api_key_expired', type: 'invalid_request_error' } } }], []) })('sk_test_AbCdEf123456')
    await expect(refused.verify()).rejects.toBeInstanceOf(StripeRefused)
  })

  it('opens Checkout in setup mode for a card alone, nothing to charge (#1949)', async () => {
    const seen: Request[] = []
    const api = stripePlanBilling({ fetchImpl: recording([{ status: 200, json: { ...session, mode: 'setup' } }], seen) })('sk_test_AbCdEf123456')
    await api.createCardSetup({ customer: 'cus_1', metadata: { store_id: 's1' }, successUrl: 'https://s.example/billing?x', cancelUrl: 'https://s.example/billing' }, 'card-setup:k1')
    const body = new URLSearchParams(await seen[0]?.text())
    expect(seen[0]?.headers.get('idempotency-key')).toBe('card-setup:k1')
    expect(body.get('mode')).toBe('setup')
    expect(body.get('payment_method_types[0]')).toBe('card')
    expect(body.has('line_items[0][price_data][unit_amount]')).toBe(false)
    expect(body.get('metadata[store_id]')).toBe('s1')
  })

  it('makes the subscription renew on a card, and leaves it when it already does', async () => {
    const card = { id: 'pm_2', card: { brand: 'visa', last4: '4444', exp_month: 8, exp_year: 2029 } }
    const seen: Request[] = []
    const changed = await stripePlanBilling({ fetchImpl: recording([{ status: 200, json: { default_payment_method: 'pm_1' } }, { status: 200, json: {} }, { status: 200, json: card }], seen) })('sk_test_AbCdEf123456').setSubscriptionCard('sub_1', 'pm_2')
    expect(changed).toEqual({ card: card.card, changed: true })
    expect(seen.map((r) => r.method)).toEqual(['GET', 'POST', 'GET'])
    expect(new URLSearchParams(await seen[1]?.text()).get('default_payment_method')).toBe('pm_2')
    const again: Request[] = []
    expect((await stripePlanBilling({ fetchImpl: recording([{ status: 200, json: { default_payment_method: 'pm_2' } }, { status: 200, json: card }], again) })('sk_test_AbCdEf123456').setSubscriptionCard('sub_1', 'pm_2')).changed).toBe(false)
    expect(again.map((r) => r.method)).toEqual(['GET', 'GET'])
  })

  it('trusts only Stripe’s own https pages', () => {
    expect(isStripeUrl('https://checkout.stripe.com/c/pay/x')).toBe(true)
    expect(isStripeUrl('https://pay.stripe.com/invoice/x/pdf')).toBe(true)
    expect(isStripeUrl('http://checkout.stripe.com/x')).toBe(false)
    expect(isStripeUrl('https://stripe.com.evil.example/x')).toBe(false)
  })
})
