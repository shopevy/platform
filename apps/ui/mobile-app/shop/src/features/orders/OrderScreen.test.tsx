import { Linking } from 'react-native'
import { act } from 'react-test-renderer'
import { ApiError } from '@dripfunnel/mobile-shared/graphql'
import { t } from '../../messages'
import { fakeShop, flush, hasText, press, render, texts } from '../../testing/harness'
import { deliveryRead, orderRead, rider } from '../../testing/orders'
import { OrderScreen } from './OrderScreen'
import { confirmEveryMs, confirmLimitMs } from './useConfirming'

jest.setTimeout(60_000)

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
const mockPush = jest.fn()
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react')
  return {
    useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  }
})
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

const open = (answer: unknown) => render(<OrderScreen orderId="o-1" />, fakeShop(() => answer, { signedIn: true }))

beforeEach(() => mockPush.mockClear())

describe('an order', () => {
  it('shows its number, status, date, lines and the totals the API worked out', async () => {
    const screen = await open(orderRead({ discounts: [{ name: 'WELCOME', amount: { amount: '10000', currency: 'INR' } }] }))
    expect(hasText(screen, t('orders.order', { number: 'ORD-1005' }))).toBe(true)
    expect(hasText(screen, t('orders.status.paid'))).toBe(true)
    expect(hasText(screen, t('orders.placedOn', { date: 'Oct 27, 2026' }))).toBe(true)
    expect(hasText(screen, 'Linen Shirt')).toBe(true)
    expect(hasText(screen, 'Sand / M')).toBe(true)
    expect(hasText(screen, t('orders.quantity', { count: 2 }))).toBe(true)
    expect(hasText(screen, '₹1,499.00')).toBe(true)
    expect(hasText(screen, '₹398.00')).toBe(true)
    expect(hasText(screen, '−₹100.00')).toBe(true)
    expect(hasText(screen, '₹49.00')).toBe(true)
    expect(hasText(screen, '₹1,946.00')).toBe(true)
    expect(hasText(screen, t('orders.summary.taxIncluded', { tax: '₹296.00' }))).toBe(true)
  })

  it('adds the tax as its own row when prices do not include it', async () => {
    const screen = await open(orderRead({ pricesIncludeTax: false }))
    expect(hasText(screen, t('orders.summary.tax'))).toBe(true)
    expect(hasText(screen, t('orders.summary.taxIncluded', { tax: '₹296.00' }))).toBe(false)
  })

  it('names how it is paid and delivered, as the API gives them', async () => {
    const screen = await open(orderRead())
    expect(hasText(screen, 'Razorpay')).toBe(true)
    expect(hasText(screen, 'Own delivery')).toBe(true)
  })

  it('has no delivery to follow when it is not an own delivery', async () => {
    const screen = await open(orderRead({ shippingMethod: 'Standard delivery · Delhivery' }, null))
    expect(hasText(screen, t('orders.delivery.track'))).toBe(false)
  })

  it('shows where an own delivery stands, and opens its tracking', async () => {
    const screen = await open(orderRead({}, deliveryRead('assigned', { rider, handoverCode: '2580' })))
    expect(hasText(screen, t('orders.delivery.title'))).toBe(true)
    expect(hasText(screen, t('tracking.lead.assigned', { name: 'Asha' }))).toBe(true)
    await press(screen, t('orders.delivery.track'))
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/orders/[id]/track', params: { id: 'o-1' } })
  })

  it('never shows the handover code or the rider’s number here: they are on the tracking screen, for the order’s own reader', async () => {
    const screen = await open(orderRead({}, deliveryRead('assigned', { rider, handoverCode: '2580' })))
    expect(texts(screen).join(' ')).not.toContain('2580')
    expect(texts(screen).join(' ')).not.toContain('98765')
  })

  it('says a delivery was not made, and that one was', async () => {
    expect(hasText(await open(orderRead({}, deliveryRead('failed'))), t('tracking.state.failed'))).toBe(true)
    expect(hasText(await open(orderRead({}, deliveryRead('delivered'))), t('tracking.state.delivered'))).toBe(true)
  })

  it('says it was cancelled, and asks for no payment', async () => {
    const screen = await open(orderRead({ state: 'cancelled', paymentState: 'pending', paymentMethod: 'bank_transfer', paymentDueBy: '2026-10-30T00:00:00Z' }))
    expect(hasText(screen, t('orders.cancelledNote'))).toBe(true)
    expect(hasText(screen, t('orders.status.cancelled'))).toBe(true)
    expect(hasText(screen, t('orders.payBy', { date: 'Oct 30, 2026' }))).toBe(false)
  })

  it('says when a transfer is due, and that cash is paid on delivery', async () => {
    const bank = await open(orderRead({ paymentState: 'pending', paymentMethod: 'bank_transfer', paymentDueBy: '2026-10-30T00:00:00Z' }))
    expect(hasText(bank, t('orders.status.bankWaiting'))).toBe(true)
    expect(hasText(bank, t('orders.payBy', { date: 'Oct 30, 2026' }))).toBe(true)
    const cod = await open(orderRead({ paymentState: 'pending', paymentMethod: 'cod' }))
    expect(hasText(cod, t('orders.status.payOnDelivery'))).toBe(true)
  })

  it('is not found for a shopper the API finds no such order for', async () => {
    const screen = await open({ order: null, store: { timeZone: null } })
    expect(hasText(screen, t('orders.notFound.title'))).toBe(true)
  })

  it('shows where it goes and each courier parcel, with a way to track it where the courier gives one (#1691)', async () => {
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(true)
    const shipped = orderRead({
      shippingAddress: { name: 'Asha', line1: '12 MG Road', line2: null, city: 'Pune', region: 'Maharashtra', postalCode: '411001', country: 'IN' },
      shipments: [{ courierName: 'Delhivery', trackingNumber: 'AWB1', trackingUrl: 'https://track.example/AWB1' }, { courierName: null, trackingNumber: 'M2', trackingUrl: null }],
    })
    const screen = await open(shipped)
    expect(hasText(screen, 'Asha, 12 MG Road, Pune, Maharashtra, 411001')).toBe(true)
    expect(hasText(screen, t('orders.shipment.line', { courier: 'Delhivery', number: 'AWB1' }))).toBe(true)
    expect(hasText(screen, t('orders.shipment.lineNoCourier', { number: 'M2' }))).toBe(true)
    expect(hasText(screen, t('orders.shipment.trackNoCourier'))).toBe(false)
    await press(screen, t('orders.shipment.track', { courier: 'Delhivery' }))
    expect(openUrl).toHaveBeenCalledWith('https://track.example/AWB1')

    const cancelled = await open({ ...shipped, order: { ...shipped.order, state: 'cancelled' } })
    expect(hasText(cancelled, t('orders.details.deliverTo'))).toBe(false)
    expect(hasText(cancelled, t('orders.shipment.line', { courier: 'Delhivery', number: 'AWB1' }))).toBe(false)
  })

  it('offers its GST/VAT invoice once issued, opening the signed link the order was read with', async () => {
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(true)
    const screen = await open(orderRead({ invoice: { number: '2026-27/0001', url: 'https://shop.example/invoices/1?sig=abc' } }))
    expect(hasText(screen, t('orders.invoice.number', { number: '2026-27/0001' }))).toBe(true)
    await press(screen, t('orders.invoice.download'))
    expect(openUrl).toHaveBeenCalledWith('https://shop.example/invoices/1?sig=abc')
  })

  it('offers no invoice before one is issued', async () => {
    const screen = await open(orderRead({ invoice: null }))
    expect(hasText(screen, t('orders.invoice.download'))).toBe(false)
  })

  it('has its error and offline states, each with a way to try again', async () => {
    const failing = await render(<OrderScreen orderId="o-1" />, fakeShop(() => { throw new ApiError('SERVER', 'x') }, { signedIn: true }))
    expect(hasText(failing, t('states.error.title'))).toBe(true)
    const offline = await render(<OrderScreen orderId="o-1" />, fakeShop(() => { throw new ApiError('NO_RESPONSE', 'x') }, { signedIn: true }))
    expect(hasText(offline, t('states.offline.title'))).toBe(true)
  })
})

describe('an order just paid through Shiprocket Checkout', () => {
  // A clock the test moves by hand: each wait ends only when the test moves it on.
  const manualClock = () => {
    let now = 0
    const waiting: (() => void)[] = []
    return {
      clock: { now: () => now, wait: () => new Promise<void>((resolve) => void waiting.push(resolve)) },
      tick: async (ms: number) => {
        now += ms
        await act(async () => waiting.splice(0).forEach((resolve) => resolve()))
        await flush()
      },
    }
  }
  const missing = { order: null, store: { timeZone: null } }

  it('says it is confirming while the order is not placed yet, and shows it once it is', async () => {
    const { clock, tick } = manualClock()
    let placed = false
    const screen = await render(<OrderScreen orderId="o-1" confirming clock={clock} />, fakeShop(() => (placed ? orderRead() : missing), { signedIn: true }))
    expect(hasText(screen, t('orders.confirming.title'))).toBe(true)
    expect(hasText(screen, t('orders.notFound.title'))).toBe(false)
    await tick(confirmEveryMs)
    expect(hasText(screen, t('orders.confirming.title'))).toBe(true)
    placed = true
    await tick(confirmEveryMs)
    expect(hasText(screen, t('orders.confirming.title'))).toBe(false)
    expect(hasText(screen, t('orders.order', { number: 'ORD-1005' }))).toBe(true)
  })

  it('is not found once the wait is over with no order', async () => {
    const { clock, tick } = manualClock()
    const shop = fakeShop(() => missing, { signedIn: true })
    const screen = await render(<OrderScreen orderId="o-1" confirming clock={clock} />, shop)
    const asked = shop.requests.length
    await tick(confirmEveryMs)
    expect(shop.requests.length).toBeGreaterThan(asked)
    await tick(confirmLimitMs)
    expect(hasText(screen, t('orders.confirming.title'))).toBe(false)
    expect(hasText(screen, t('orders.notFound.title'))).toBe(true)
  })

  it('is not found at once when it was not just paid', async () => {
    const screen = await render(<OrderScreen orderId="o-1" />, fakeShop(() => missing, { signedIn: true }))
    expect(hasText(screen, t('orders.confirming.title'))).toBe(false)
    expect(hasText(screen, t('orders.notFound.title'))).toBe(true)
  })
})
