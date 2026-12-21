import { describe, expect, it } from 'vitest'
import { deliveryAlwaysFree } from './deliveryFree'

const flatZero = { freeMode: 'never', courierRate: false, flatRate: true, flatAmount: '0', ownDelivery: false } as const

describe('deliveryAlwaysFree (#1957)', () => {
  it('is free with only a zero flat rate, only collection in person, or free delivery on every order', () => {
    expect(deliveryAlwaysFree(flatZero)).toBe(true)
    expect(deliveryAlwaysFree({ ...flatZero, flatRate: false, flatAmount: '9900' })).toBe(true)
    expect(deliveryAlwaysFree({ ...flatZero, flatAmount: '9900', courierRate: true, freeMode: 'always' })).toBe(true)
  })

  it('is not free with a flat rate above zero, a courier pricing orders, or own delivery’s fees', () => {
    expect(deliveryAlwaysFree({ ...flatZero, flatAmount: '9900' })).toBe(false)
    expect(deliveryAlwaysFree({ ...flatZero, freeMode: 'over', flatAmount: '9900' })).toBe(false)
    expect(deliveryAlwaysFree({ ...flatZero, courierRate: true })).toBe(false)
    expect(deliveryAlwaysFree({ ...flatZero, ownDelivery: true })).toBe(false)
  })
})
