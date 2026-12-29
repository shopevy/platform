import { describe, expect, it } from 'vitest'
import { providersIn } from './providers'

describe('providersIn (#1933)', () => {
  it('keeps every Indian way to pay in a market including India, or with no market', () => {
    const all = ['razorpay', 'cashfree', 'phonepe', 'cod', 'bank_transfer']
    expect(providersIn('IN', ['IN'])).toEqual(all)
    expect(providersIn('IN', ['NP', 'IN'])).toEqual(all)
    expect(providersIn('IN', null)).toEqual(all)
  })

  it('leaves PhonePe and cash on delivery out of any other market', () => {
    expect(providersIn('IN', ['GB'])).toEqual(['razorpay', 'cashfree', 'bank_transfer'])
    expect(providersIn('IN', [])).toEqual(['razorpay', 'cashfree', 'bank_transfer'])
  })

  it('changes nothing for a US store', () => {
    expect(providersIn('US', ['GB'])).toEqual(['stripe', 'paypal', 'bank_transfer'])
  })
})
