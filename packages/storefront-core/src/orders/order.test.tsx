// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { orderOf } from '../../test/order'
import { Provided, shopAnswering } from '../../test/shop'
import { checkoutSdk } from '../checkout/checkout'
import { browserSdk } from '../checkout/payments'
import { PaymentElement } from '../sealed/payment'
import { createI18n } from '../platform/i18n/i18n'
import { useOrder, type OrderPage } from './order'

const { t } = createI18n('en-US')

let seen: OrderPage | null = null
const Probe = () => {
  seen = useOrder()
  return null
}
const page = () => {
  if (!seen) throw new Error('not rendered')
  return seen
}
const show = async (address: string) => {
  history.replaceState(null, '', address)
  render(
    <Provided>
      <Probe />
      <PaymentElement t={t} />
    </Provided>,
  )
  await act(async () => undefined)
}

afterEach(() => {
  cleanup()
  history.replaceState(null, '', '/')
  seen = null
  vi.unstubAllGlobals()
  checkoutSdk.current = browserSdk
  Reflect.deleteProperty(globalThis, 'Razorpay')
})

describe('useOrder', () => {
  it('reads the order the address names through confirmPayment, so a card payment still pending is asked about', async () => {
    const asked = shopAnswering(() => ({ data: { confirmPayment: orderOf() } }))
    await show('/order/o-1/')
    expect(asked).toHaveLength(1)
    expect(asked[0]?.query).toContain('confirmPayment')
    expect(asked[0]?.variables).toEqual({ orderId: 'o-1' })
    const { status, order } = page()
    expect(status).toBe('ready')
    expect(order).toMatchObject({ number: '1051', payment: 'paid', method: 'stripe', delivery: 'Standard delivery', cancelled: false, instructions: null })
    expect(order?.tax).toEqual({ amount: { amount: '400', currency: 'USD' }, includesTax: false })
    expect(document.title).toContain('Order 1051')
  })

  it('says how each order waits: a card still confirming, cash on delivery or a transfer awaited, refunded', async () => {
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ paymentState: 'pending', paymentMethod: 'phonepe' }) } }))
    await show('/order/o-1/')
    expect(page().order?.payment).toBe('confirming')
    cleanup()
    vi.unstubAllGlobals()
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ id: 'o-2', paymentState: 'pending', paymentMethod: 'cod' }) } }))
    await show('/order/o-2/')
    expect(page().order?.payment).toBe('awaiting')
    cleanup()
    vi.unstubAllGlobals()
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ id: 'o-3', paymentState: 'refunded', state: 'cancelled' }) } }))
    await show('/order/o-3/')
    expect(page().order).toMatchObject({ payment: 'refunded', cancelled: true })
  })

  it('gives an awaited bank transfer the store’s bank details and its pay-by date', async () => {
    const asked = shopAnswering((a) =>
      a.query.includes('paymentOptions')
        ? { data: { paymentOptions: [{ provider: 'cod', instructions: null }, { provider: 'bank_transfer', instructions: 'IFSC KKBK0000123' }] } }
        : { data: { confirmPayment: orderOf({ id: 'o-4', paymentState: 'pending', paymentMethod: 'bank_transfer', paymentDueBy: '2026-10-16T06:00:00Z' }) } },
    )
    await show('/order/o-4/')
    expect(asked).toHaveLength(2)
    expect(page().order).toMatchObject({ payment: 'awaiting', instructions: 'IFSC KKBK0000123', payBy: 'Friday, October 16 at 6:00 AM UTC' })
  })

  it('is missing for an order the shopper can’t see or an address without one, and asks again after a failure', async () => {
    shopAnswering(() => ({ data: { confirmPayment: null } }))
    await show('/order/o-9/')
    expect(page().status).toBe('missing')
    cleanup()
    vi.unstubAllGlobals()
    const none = shopAnswering(() => ({ data: {} }))
    await show('/order/')
    expect(page().status).toBe('missing')
    expect(none).toHaveLength(0)
    cleanup()
    vi.unstubAllGlobals()
    let fail = true
    shopAnswering(() => (fail ? { errors: [{ message: 'down', extensions: { code: 'UNAVAILABLE' } }] } : { data: { confirmPayment: orderOf({ id: 'o-5' }) } }))
    await show('/order/o-5/')
    expect(page()).toMatchObject({ status: 'error', code: 'UNAVAILABLE' })
    fail = false
    await act(async () => page().retry())
    expect(page().status).toBe('ready')
  })

  it('carries the provider and its transaction id for a captured card payment, and null for any other order', async () => {
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ paymentMethod: 'razorpay', cardPayment: { provider: 'razorpay', transactionId: 'pay_Qm4xT8vKz2LrBn' } }) } }))
    await show('/order/o-1/')
    expect(page().order?.cardPayment).toEqual({ provider: 'razorpay', transactionId: 'pay_Qm4xT8vKz2LrBn' })
    cleanup()
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ cardPayment: null }) } }))
    await show('/order/o-1/')
    expect(page().order?.cardPayment).toBeNull()
    cleanup()
    shopAnswering(() => ({ data: { confirmPayment: orderOf() } }))
    await show('/order/o-1/')
    expect(page().order?.cardPayment).toBeNull()
  })

  it('offers Try paying again for a card payment that hasn’t gone through, and reads the order again once it has', async () => {
    let paid = false
    const asked = shopAnswering((a) =>
      a.query.includes('payOrder')
        ? { data: { payOrder: { providerRef: 'rzp_order_2', publicKey: 'rzp_test_1', accountId: null, clientSecret: null, sessionId: null, redirectUrl: null } } }
        : { data: { confirmPayment: orderOf({ paymentState: paid ? 'paid' : 'pending', paymentMethod: 'razorpay' }) } },
    )
    const went: string[] = []
    checkoutSdk.current = { script: async () => undefined, go: () => undefined, stripe: async () => ({}) as never }
    ;(globalThis as Record<string, unknown>)['Razorpay'] = class {
      constructor(private o: { handler: () => void; order_id: string }) {}
      open() {
        went.push(this.o.order_id)
        paid = true
        this.o.handler()
      }
      close() {}
    }
    await show('/order/o-1/')
    expect(page().order?.payment).toBe('confirming')
    expect(page().payAgain).not.toBeNull()
    await act(async () => page().payAgain?.())
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('payOrder')).map((a) => a.variables)).toEqual([{ orderId: 'o-1' }])
    expect(went).toEqual(['rzp_order_2'])
    expect(page().order?.payment).toBe('paid')
    expect(page().payAgain).toBeNull()
  })

  it('reads the order again when it was paid meanwhile, and offers no new attempt for cash on delivery or a transfer', async () => {
    let paid = false
    shopAnswering((a) => (a.query.includes('payOrder') ? ((paid = true), { errors: [{ message: 'paid', extensions: { code: 'ALREADY_PAID' } }] }) : { data: { confirmPayment: orderOf({ paymentState: paid ? 'paid' : 'pending', paymentMethod: 'phonepe' }) } }))
    await show('/order/o-1/')
    await act(async () => page().payAgain?.())
    await act(async () => undefined)
    expect(page().order?.payment).toBe('paid')
    cleanup()
    vi.unstubAllGlobals()
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ id: 'o-2', paymentState: 'pending', paymentMethod: 'cod' }) } }))
    await show('/order/o-2/')
    expect(page().payAgain).toBeNull()
  })

  it('gives a paid order’s downloads with their uses and date, its licence keys, a gift card’s recipient and what a gift card paid', async () => {
    shopAnswering(() => ({ data: { confirmPayment: orderOf({ giftCard: { amount: '1000', currency: 'USD' }, lines: [{ name: 'Gift card', versionName: null, quantity: 1, unitPrice: { amount: '5000', currency: 'USD' }, lineTotal: { amount: '5000', currency: 'USD' }, gift: { recipientName: 'Asha', sendOn: '2026-10-20' } }], downloads: [{ name: 'Pattern PDF', url: 'https://shop.example/dl/abc', usesLeft: 4, expiresAt: '2026-11-12T00:00:00Z' }], licenceKeys: [{ name: 'Font licence', key: 'AAAA-BBBB' }, { name: 'Empty', key: null }] }) } }))
    await show('/order/o-1/')
    const order = page().order
    expect(order?.giftCard).toEqual({ amount: '1000', currency: 'USD' })
    expect(order?.lines[0]?.gift).toEqual({ recipientName: 'Asha', sendOn: 'Tuesday, October 20' })
    expect(order?.downloads).toEqual([{ name: 'Pattern PDF', url: 'https://shop.example/dl/abc', usesLeft: 4, until: 'Thursday, November 12 at 12:00 AM UTC' }])
    expect(order?.licenceKeys).toEqual([{ name: 'Font licence', key: 'AAAA-BBBB' }])
  })

  it('gives where the order goes and each courier parcel with a tracking number, oldest first (#1691)', async () => {
    shopAnswering(() => ({
      data: {
        confirmPayment: orderOf({
          shippingAddress: { name: 'Asha', line1: '12 MG Road', line2: null, city: 'Pune', region: 'Maharashtra', postalCode: '411001', country: 'IN' },
          shipments: [{ courierName: 'Delhivery', trackingNumber: 'AWB1', trackingUrl: 'https://track.example/AWB1' }, { courierName: null, trackingNumber: 'M2', trackingUrl: null }, { courierName: 'Blue Dart', trackingNumber: null, trackingUrl: null }],
        }),
      },
    }))
    await show('/order/o-1/')
    const order = page().order
    expect(order?.shippingAddress).toEqual({ name: 'Asha', line1: '12 MG Road', line2: null, city: 'Pune', region: 'Maharashtra', postalCode: '411001', country: 'IN' })
    expect(order?.shipments).toEqual([{ courier: 'Delhivery', number: 'AWB1', url: 'https://track.example/AWB1' }, { courier: null, number: 'M2', url: null }])
  })

  it('gives an own-delivery order its delivery, asking the Shop API for no map, position or estimate, and an order with none no delivery', async () => {
    const asked = shopAnswering(() => ({
      data: {
        confirmPayment: orderOf({
          delivery: {
            state: 'picked_up',
            steps: [{ state: 'packing', at: '2026-10-27T10:14:00Z' }, { state: 'picked_up', at: '2026-10-27T10:40:00Z' }],
            rider: { firstName: 'Asha', phone: '+919700000001', vehicleType: 'scooter', vehicleNumber: 'RJ14 0001' },
            handoverCode: '2580',
          },
        }),
      },
    }))
    await show('/order/o-1/')
    expect(asked[0]?.query).toContain('delivery { state steps { state at } rider { firstName phone vehicleType vehicleNumber } handoverCode }')
    expect(asked[0]?.query).not.toMatch(/position|etaAt|latitude|longitude/i)
    const tracking = page().order?.tracking
    expect(tracking).toMatchObject({ state: 'picked_up', status: 'On the way', rider: { name: 'Asha', vehicle: 'Scooter · RJ14 0001' }, code: { value: '2580' } })
    expect(tracking?.steps[0]?.at).toMatch(/Oct 27.*(UTC|GMT)/)
    // The order's own delivery label is unchanged, so a courier order reads as before.
    expect(page().order?.delivery).toBe('Standard delivery')
    cleanup()
    seen = null
    shopAnswering(() => ({ data: { confirmPayment: orderOf() } }))
    await show('/order/o-1/')
    expect(page().order?.tracking).toBeNull()
  })
})

describe('useOrder after Shiprocket Checkout', () => {
  afterEach(() => {
    vi.useRealTimers()
    sessionStorage.clear()
  })
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  it('waits for the order Fastrr’s webhook places, asking again, and shows it once it is there', async () => {
    vi.useFakeTimers()
    let placed = false
    const asked = shopAnswering(() => ({ data: { confirmPayment: placed ? orderOf({ id: 'c1' }) : null } }))
    await show('/order/c1/?oid=SR123&ost=SUCCESS')
    expect(page()).toMatchObject({ status: 'loading', awaitingOrder: true })
    const first = asked.length
    await wait(2_500)
    expect(asked.length).toBeGreaterThan(first)
    expect(page().status).toBe('loading')
    placed = true
    await wait(2_500)
    expect(page()).toMatchObject({ status: 'ready', awaitingOrder: false })
    expect(page().order?.id).toBe('c1')
  })

  it('knows Fastrr by the mark its button left for that cart, and gives up after 90 s', async () => {
    vi.useFakeTimers()
    sessionStorage.setItem('df-fastrr:c2', '1')
    shopAnswering(() => ({ data: { confirmPayment: null } }))
    await show('/order/c2/')
    expect(page().awaitingOrder).toBe(true)
    await wait(91_000)
    await wait(2_500)
    expect(page()).toMatchObject({ status: 'missing', awaitingOrder: false })
  })

  it('shows a failed read as an error at once, and waits only through NOT_FOUND', async () => {
    vi.useFakeTimers()
    let code = 'NOT_FOUND'
    const asked = shopAnswering(() => ({ errors: [{ message: 'no', extensions: { code } }] }))
    await show('/order/c4/?oid=SR124')
    expect(page()).toMatchObject({ status: 'loading', awaitingOrder: true })
    code = 'INTERNAL'
    await wait(2_500)
    expect(page()).toMatchObject({ status: 'error', awaitingOrder: false })
    const after = asked.length
    await wait(5_000)
    expect(asked).toHaveLength(after)
  })

  it('says a missing order is missing at once for any other visit', async () => {
    const asked = shopAnswering(() => ({ data: { confirmPayment: null } }))
    await show('/order/c3/')
    expect(page()).toMatchObject({ status: 'missing', awaitingOrder: false })
    expect(asked).toHaveLength(1)
  })
})
