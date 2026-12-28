import { describe, expect, it } from 'vitest'
import { technicalLine } from '#core/log'
import { oldHooksHostLine } from './oldHost'

const id = '0b9f3c2e-6a41-4d5e-9c3a-1f2e3d4c5b6a'

describe('oldHooksHostLine (#2140)', () => {
  it('names the route kind and the store or partner its address holds', () => {
    expect(oldHooksHostLine(`/checkout/fastrr/${id}`)).toEqual({ event: 'old_hooks_host', api: 'hooks', code: 'fastrr', storeId: id })
    expect(oldHooksHostLine(`/couriers/shiprocket/${id}`)).toMatchObject({ code: 'couriers:shiprocket', storeId: id })
    expect(oldHooksHostLine(`/razorpay/partner/${id}`)).toMatchObject({ code: 'razorpay_partner', partnerId: id })
    expect(oldHooksHostLine(`/stripe/partner/${id}`)).toMatchObject({ code: 'stripe_partner', partnerId: id })
    expect(oldHooksHostLine(`/payments/razorpay/${id}`)).toEqual({ event: 'old_hooks_host', api: 'hooks', code: `payments:razorpay:${id}` })
    expect(oldHooksHostLine(`/maps/${id}/pin`)).toMatchObject({ code: 'maps', storeId: id })
  })

  it('names our own providers’ hooks by kind, and anything else as other', () => {
    expect(['/stripe', '/stripe/connect/callback', '/github', '/shopify/callback', '/ses', '/builds/x/start', '/nothing'].map((p) => oldHooksHostLine(p).code)).toEqual(['stripe', 'stripe_connect', 'github', 'shopify', 'ses', 'builds', 'other'])
  })

  it('never carries a query or a payload into the line (LOGGING §9)', () => {
    const line = technicalLine({ ...oldHooksHostLine('/shopify/callback'), requestId: 'r1' })
    expect(JSON.parse(line)).toEqual({ event: 'old_hooks_host', requestId: 'r1', api: 'hooks', code: 'shopify' })
  })
})
