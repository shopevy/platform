// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cartOf, line, usd } from '../../test/cart'
import { later, Provided, shopAnswering, type Asked } from '../../test/shop'
import { createShopClient } from '../platform/api/client'
import { storedShopState } from '../platform/api/tokens'
import type { RenderMode } from '../platform/store/context'
import { rootOf } from '../sealed/element'
import { PaymentElement } from '../sealed/payment'
import { createI18n } from '../platform/i18n/i18n'
import { checkoutSdk, useCheckout, type CheckoutPage } from './checkout'
import { browserSdk, type Sdk } from './payments'

const { t } = createI18n('en-US')
const address = { name: 'Maya Chen', line1: '88 Neil Ave', line2: 'Apt 4', city: 'Columbus', region: 'OH', postalCode: '43215', country: 'US', phone: null }
const ready = cartOf([line('v1', 1)], { email: 'maya@example.com', shippingAddress: address, shippingOption: 'flat', shippingOptions: [{ id: 'flat', provider: null, service: null, amount: usd(0), before: null, minDays: 3, maxDays: 5, hours: null }], checkoutStep: 'pay', readyToPay: true })
const start = { providerRef: 'pi_1', publicKey: 'pk_test_1', accountId: 'acct_1', clientSecret: 'pi_1_secret', sessionId: 'session_1', redirectUrl: 'https://mercury.phonepe.com/transact/abc' }
const options = (mode: string) => [
  { provider: 'stripe', kind: 'card', instructions: null, mode, publicKey: 'pk_test_1' },
  { provider: 'razorpay', kind: 'card', instructions: null, mode, publicKey: 'rzp_test_1' },
  { provider: 'cashfree', kind: 'card', instructions: null, mode, publicKey: null },
  { provider: 'phonepe', kind: 'card', instructions: null, mode, publicKey: null },
  { provider: 'paypal', kind: 'card', instructions: null, mode, publicKey: 'client-1' },
  { provider: 'cod', kind: 'cod', instructions: null, mode, publicKey: null },
  { provider: 'bank_transfer', kind: 'bank_transfer', instructions: 'IFSC KKBK0000123', mode, publicKey: null },
]

/** A Shop API in preview mode: the cart above, each provider's start, and the order once confirmed. */
const shop = (mode = 'test', extra: (a: Asked) => unknown = () => undefined) =>
  shopAnswering((a) => {
    const own = extra(a)
    if (own) return own
    if (a.query.includes('paymentOptions')) return { data: { paymentOptions: options(mode), store: { markets: [{ id: 'm', countries: ['US'] }] } } }
    if (a.query.includes('placeOrder')) return { data: { placeOrder: { orderId: 'o-1', total: usd(2800), instructions: null, payment: ['cod', 'bank_transfer'].includes(String(a.variables['provider'])) ? null : start } } }
    if (a.query.includes('checkout {')) return { data: { checkout: ready } }
    if (a.query.includes('confirmPayment')) return { data: { confirmPayment: { id: 'o-1' } } }
    if (a.query.includes('payOrder')) return { data: { payOrder: { ...start, providerRef: 'pi_2' } } }
    return { data: { cart: ready } }
  })

/** Each provider's SDK as the test drives it: what was loaded, and how each window or field was used. */
const fakeSdk = ({ declines = 0, dismiss = false, incomplete = 0, cashfreeFails = false, goFails = false }: { declines?: number; dismiss?: boolean; incomplete?: number; cashfreeFails?: boolean; goFails?: boolean } = {}) => {
  let declined = declines
  let unfinished = incomplete
  const confirms = { count: 0 }
  const loaded: string[] = []
  const went: string[] = []
  const g = globalThis as Record<string, unknown>
  const sdk: Sdk = {
    script: async (url) => {
      loaded.push(new URL(url).host)
    },
    go: (url) => {
      if (goFails) throw new Error('blocked')
      went.push(url)
    },
    stripe: async (key, opts) => {
      loaded.push(`stripe:${key}:${String(opts.stripeAccount)}`)
      return {
        elements: () => ({ create: (_: string, o: { wallets: unknown }) => ({ mount: () => void loaded.push(`wallets:${JSON.stringify(o.wallets)}`), destroy: () => undefined }) }),
        confirmPayment: async () => (confirms.count++, unfinished-- > 0 ? { error: { type: 'validation_error', message: 'Your card number is incomplete.' } } : declined-- > 0 ? { error: { type: 'card_error', message: 'Your card was declined.' } } : {}),
      } as never
    },
  }
  g['Razorpay'] = class {
    constructor(private o: { handler: () => void; order_id: string; timeout?: number; modal: { ondismiss: () => void } }) {}
    open() {
      went.push(`razorpay:${this.o.order_id}${this.o.timeout === undefined ? '' : `:${this.o.timeout}`}`)
      if (dismiss) this.o.modal.ondismiss()
      else this.o.handler()
    }
    close() {}
  }
  g['Cashfree'] = () => ({ checkout: async (o: { paymentSessionId: string }) => (cashfreeFails ? { error: { message: 'session expired' } } : void went.push(`cashfree:${o.paymentSessionId}`)) })
  g['paypal'] = { Buttons: (o: { createOrder: () => string; onApprove: () => void }) => ({ render: async () => (went.push(`paypal:${o.createOrder()}`), o.onApprove()), close: async () => undefined }) }
  checkoutSdk.current = sdk
  return { loaded, went, confirms }
}

let page: CheckoutPage
const Probe = () => {
  page = useCheckout()
  return <PaymentElement t={t} />
}
const mount = (mode: RenderMode = 'preview') => render(<Provided mode={mode} client={createShopClient({ state: storedShopState })}><Probe /></Provided>)

const assign = vi.fn()
beforeEach(() => {
  localStorage.setItem('df-cart', 'tok')
  assign.mockReset()
  vi.stubGlobal('location', { ...location, pathname: '/checkout/', origin: 'https://k7f3q9f2xa.webpreview.store', assign })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  checkoutSdk.current = browserSdk
  for (const k of ['Razorpay', 'Cashfree', 'paypal']) Reflect.deleteProperty(globalThis, k)
})

const payWith = async (provider: string) => {
  await act(async () => undefined)
  act(() => page.choosePayment(provider))
  await act(async () => void (await page.review()))
  // A card's place() settles only once its provider does, so it isn't awaited here.
  await act(async () => void page.place())
  await act(async () => undefined)
  await act(async () => undefined)
}

describe('a test purchase in preview mode', () => {
  it.each([
    ['stripe', ['stripe:pk_test_1:acct_1', 'wallets:{"applePay":"never","googlePay":"never"}'], []],
    ['razorpay', ['checkout.razorpay.com'], ['razorpay:pi_1']],
    ['paypal', ['www.paypal.com'], ['paypal:pi_1']],
  ])('completes with %s and lands on the order’s page', async (provider, loads, windows) => {
    const asked = shop()
    const { loaded, went } = fakeSdk()
    mount()
    await payWith(provider)
    if (provider === 'stripe') {
      expect(page.phase.kind).toBe('paying')
      await act(async () => (page.phase.kind === 'paying' ? page.phase.submit?.() : undefined))
      await act(async () => undefined)
    }
    expect(loaded).toEqual(loads)
    expect(went).toEqual(windows)
    expect(asked.filter((a) => a.query.includes('placeOrder')).map((a) => a.variables)).toEqual([{ provider }])
    expect(asked.some((a) => a.query.includes('confirmPayment'))).toBe(true)
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })

  it.each([
    ['cashfree', 'cashfree:session_1'],
    ['phonepe', 'https://mercury.phonepe.com/transact/abc'],
  ])('hands %s the shopper, who comes back to the order’s page', async (provider, away) => {
    shop()
    const { went } = fakeSdk()
    mount()
    await payWith(provider)
    expect(went).toEqual([away])
    expect(assign).not.toHaveBeenCalled()
  })

  it.each(['cod', 'bank_transfer'])('places a %s order with no provider at all', async (provider) => {
    shop()
    const { loaded } = fakeSdk()
    mount()
    await payWith(provider)
    expect(loaded).toEqual([])
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })

  it('says it is a test in the preview, and offers wallets only on a live shop', async () => {
    shop()
    const preview = fakeSdk()
    const shown = mount()
    await payWith('stripe')
    const sealed = (c: HTMLElement) => {
      const host = c.querySelector('[data-df-sealed="payment"]')
      return (host && rootOf(host)?.textContent) ?? ''
    }
    expect(sealed(shown.container)).toContain('Test mode. No real payment is taken on this preview.')
    expect(preview.loaded).toContain('wallets:{"applePay":"never","googlePay":"never"}')
    cleanup()
    shop('live')
    const live = fakeSdk()
    const { container } = mount('live')
    await payWith('stripe')
    expect(live.loaded).toContain('wallets:{"applePay":"auto","googlePay":"auto"}')
    expect(sealed(container)).not.toContain('Test mode')
  })

  it('asks for another attempt after a declined card, and pays with it', async () => {
    const asked = shop()
    fakeSdk({ declines: 1 })
    mount()
    await payWith('stripe')
    await act(async () => (page.phase.kind === 'paying' ? page.phase.submit?.() : undefined))
    await act(async () => undefined)
    expect(page.phase).toMatchObject({ kind: 'failed', code: 'PAYMENT_FAILED', message: 'Your card was declined.' })
    await act(async () => void page.payAgain())
    await act(async () => undefined)
    await act(async () => (page.phase.kind === 'paying' ? page.phase.submit?.() : undefined))
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('payOrder')).map((a) => a.variables)).toEqual([{ orderId: 'o-1' }])
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })
})

describe('in the studio frame', () => {
  it('shows the placeholder, loads no payment SDK and places nothing', async () => {
    const asked = shop()
    const { loaded } = fakeSdk()
    const { container } = mount('studio')
    await payWith('stripe')
    const host = container.querySelector('[data-df-sealed="payment"]')
    expect(host && rootOf(host)?.textContent).toBe('Checkout works in Open preview')
    expect(loaded).toEqual([])
    expect(asked.some((a) => a.query.includes('placeOrder'))).toBe(false)
  })
})

describe('one order per cart', () => {
  const placed = (asked: Asked[]) => asked.filter((a) => a.query.includes('placeOrder')).length
  const sealedText = (c: HTMLElement) => {
    const host = c.querySelector('[data-df-sealed="payment"]')
    return (host && rootOf(host)?.textContent) ?? ''
  }

  it('places nothing more while a card is being paid or its payment confirmed', async () => {
    const held = later<unknown>()
    const asked = shop('test', (a) => (a.query.includes('confirmPayment') ? held.promise : undefined))
    fakeSdk()
    mount()
    await payWith('stripe')
    expect(page.phase.kind).toBe('paying')
    await act(async () => void page.place())
    expect(placed(asked)).toBe(1)
    await act(async () => (page.phase.kind === 'paying' ? page.phase.submit?.() : undefined))
    await act(async () => undefined)
    expect(page.phase.kind).toBe('confirming')
    await act(async () => void page.place())
    expect(placed(asked)).toBe(1)
    held.settle({ data: { confirmPayment: { id: 'o-1' } } })
    await act(async () => undefined)
  })

  it('after a closed payment window, says so, and only another attempt goes on', async () => {
    const asked = shop()
    fakeSdk({ dismiss: true })
    const { container } = mount()
    await payWith('razorpay')
    expect(page.phase).toMatchObject({ kind: 'failed', orderId: 'o-1', code: 'PAYMENT_CANCELLED' })
    expect(sealedText(container)).toContain('The payment was closed before it finished.')
    await act(async () => void page.place())
    expect(placed(asked)).toBe(1)
  })

  it('says an order the engine refused wasn’t placed, not that a payment failed', async () => {
    shop('test', (a) => (a.query.includes('placeOrder') ? { errors: [{ message: 'sold out', extensions: { code: 'OUT_OF_STOCK' } }] } : undefined))
    fakeSdk()
    const { container } = mount()
    await payWith('cod')
    expect(page.phase).toMatchObject({ kind: 'failed', orderId: null, code: 'OUT_OF_STOCK' })
    expect(sealedText(container)).toContain('Your order wasn’t placed and nothing was charged.')
    expect(sealedText(container)).not.toContain('payment didn’t go through')
  })

  it('keeps Stripe’s field open for a number to correct, saying what, then pays', async () => {
    shop()
    fakeSdk({ incomplete: 1 })
    const { container } = mount()
    await payWith('stripe')
    await act(async () => (page.phase.kind === 'paying' ? page.phase.submit?.() : undefined))
    await act(async () => undefined)
    expect(page.phase).toMatchObject({ kind: 'paying', note: 'Your card number is incomplete.' })
    expect(sealedText(container)).toContain('Your card number is incomplete.')
    await act(async () => (page.phase.kind === 'paying' ? page.phase.submit?.() : undefined))
    await act(async () => undefined)
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })

  it('says so when Cashfree or PhonePe can’t take the shopper away, and offers another attempt', async () => {
    for (const [provider, opts] of [['cashfree', { cashfreeFails: true }], ['phonepe', { goFails: true }]] as const) {
      shop()
      fakeSdk(opts)
      mount()
      await payWith(provider)
      expect(page.phase).toMatchObject({ kind: 'failed', orderId: 'o-1', code: 'PAYMENT_FAILED' })
      cleanup()
    }
  })

  it('tells a shopper leaving for Cashfree where they are going', async () => {
    shop()
    fakeSdk()
    const { container } = mount()
    await payWith('cashfree')
    expect(page.phase).toMatchObject({ kind: 'leaving', orderId: 'o-1' })
    expect(sealedText(container)).toContain('Taking you to the payment page…')
  })

  it('opens Razorpay for only as long as the order can be paid', async () => {
    const asked = shop('test', (a) => (a.query.includes('placeOrder') ? { data: { placeOrder: { orderId: 'o-1', total: usd(2800), instructions: null, payment: { ...start, payWithinSeconds: 1800 } } } } : undefined))
    const { went } = fakeSdk()
    mount()
    await payWith('razorpay')
    expect(went).toEqual(['razorpay:pi_1:1800'])
    expect(asked.find((a) => a.query.includes('placeOrder'))?.query).toContain('payWithinSeconds')
  })

  it('refuses to open Razorpay without its key', async () => {
    shop('test', (a) => (a.query.includes('placeOrder') ? { data: { placeOrder: { orderId: 'o-1', total: usd(2800), instructions: null, payment: { ...start, publicKey: null } } } } : undefined))
    const { went } = fakeSdk()
    mount()
    await payWith('razorpay')
    expect(went).toEqual([])
    expect(page.phase).toMatchObject({ kind: 'failed', orderId: 'o-1', code: 'PAYMENT_UNAVAILABLE' })
  })

  it('confirms once however often Pay is pressed while it is answered', async () => {
    shop()
    const { confirms } = fakeSdk()
    mount()
    await payWith('stripe')
    const first = page.phase.kind === 'paying' ? page.phase.submit : null
    act(() => first?.())
    expect(page.phase).toMatchObject({ kind: 'paying', submitting: true, submit: null })
    act(() => first?.())
    await act(async () => undefined)
    expect(confirms.count).toBe(1)
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })

  it('sends a shopper to PhonePe only at an https address', async () => {
    shop('test', (a) => (a.query.includes('placeOrder') ? { data: { placeOrder: { orderId: 'o-1', total: usd(2800), instructions: null, payment: { ...start, redirectUrl: 'javascript:alert(1)' } } } } : undefined))
    const { went } = fakeSdk()
    mount()
    await payWith('phonepe')
    expect(went).toEqual([])
    expect(page.phase).toMatchObject({ kind: 'failed', orderId: 'o-1', code: 'PAYMENT_UNAVAILABLE' })
  })
})

describe('the sole delivery option', () => {
  type Opt = { id: string; provider: null; service: null; amount: ReturnType<typeof usd>; before: null; minDays: number | null; maxDays: number | null; hours: string | null }
  const flat: Opt = { id: 'flat', provider: null, service: null, amount: usd(0), before: null, minDays: 3, maxDays: 5, hours: null }
  const pickup: Opt = { id: 'pickup', provider: null, service: null, amount: usd(0), before: null, minDays: null, maxDays: null, hours: 'Mon–Fri' }
  const cartWith = (shippingOptions: Opt[], shippingOption: string | null) =>
    cartOf([line('v1', 1)], { email: 'maya@example.com', shippingAddress: address, shippingOption, shippingOptions, checkoutStep: shippingOption ? 'pay' : 'delivery', readyToPay: shippingOption !== null })
  // A Shop API whose cart starts at `initial` and becomes `chosen` once setShippingOption is applied.
  const answering = (initial: ReturnType<typeof cartWith>, chosen: ReturnType<typeof cartWith> = initial) => {
    let current = initial
    return shopAnswering((a) => {
      if (a.query.includes('setShippingOption')) return (current = chosen), { data: { setShippingOption: { cart: current } } }
      if (a.query.includes('paymentOptions')) return { data: { paymentOptions: options('test'), store: { markets: [{ id: 'm', countries: ['US'] }] } } }
      if (a.query.includes('placeOrder') || a.query.includes('checkout {') || a.query.includes('confirmPayment') || a.query.includes('payOrder')) return undefined
      return { data: { cart: current } }
    })
  }

  it('drops the delivery step once the sole option is applied', async () => {
    answering(cartWith([flat], 'flat'))
    mount()
    await act(async () => undefined)
    expect(page.steps.map((s) => s.id)).toEqual(['contact', 'address', 'payment', 'review'])
  })

  it('applies the sole option for the shopper when it is unchosen, once', async () => {
    const asked = answering(cartWith([flat], null), cartWith([flat], 'flat'))
    mount()
    await act(async () => undefined)
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('setShippingOption')).map((a) => a.variables)).toEqual([{ option: 'flat' }])
    expect(page.steps.map((s) => s.id)).not.toContain('delivery')
  })

  it('applies the sole option once when several components use the checkout', async () => {
    const asked = answering(cartWith([flat], null), cartWith([flat], 'flat'))
    const Step = () => (useCheckout(), null)
    render(<Provided client={createShopClient({ state: storedShopState })}><Probe /><Step /><Step /></Provided>)
    await act(async () => undefined)
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('setShippingOption')).length).toBe(1)
    expect(page.steps.map((s) => s.id)).not.toContain('delivery')
  })

  it('keeps the delivery step and does not auto-apply when several options are offered', async () => {
    const asked = answering(cartWith([flat, pickup], null))
    mount()
    await act(async () => undefined)
    await act(async () => undefined)
    expect(page.steps.map((s) => s.id)).toContain('delivery')
    expect(asked.some((a) => a.query.includes('setShippingOption'))).toBe(false)
  })

  it('keeps the delivery step and sends nothing when nothing can be delivered', async () => {
    const asked = answering(cartWith([], null))
    mount()
    await act(async () => undefined)
    await act(async () => undefined)
    expect(page.steps.map((s) => s.id)).toContain('delivery')
    expect(asked.some((a) => a.query.includes('setShippingOption'))).toBe(false)
  })

  it('re-applies the sole option after an address edit clears it', async () => {
    let current = cartWith([flat], 'flat')
    const asked = shopAnswering((a) => {
      if (a.query.includes('setShippingAddress')) return (current = cartWith([flat], null)), { data: { setShippingAddress: { cart: current } } }
      if (a.query.includes('setShippingOption')) return (current = cartWith([flat], 'flat')), { data: { setShippingOption: { cart: current } } }
      if (a.query.includes('paymentOptions')) return { data: { paymentOptions: options('test'), store: { markets: [{ id: 'm', countries: ['US'] }] } } }
      if (a.query.includes('placeOrder') || a.query.includes('checkout {') || a.query.includes('confirmPayment') || a.query.includes('payOrder')) return undefined
      return { data: { cart: current } }
    })
    mount()
    await act(async () => undefined)
    expect(asked.some((a) => a.query.includes('setShippingOption'))).toBe(false)
    await act(async () => void (await page.saveAddress({ ...address, phone: '+16145550100' })))
    await act(async () => undefined)
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('setShippingOption')).map((a) => a.variables)).toEqual([{ option: 'flat' }])
  })

  it('never shows the delivery step for the sole option while it is being applied', async () => {
    const held = later<null>()
    const asked = shopAnswering(async (a) => {
      if (a.query.includes('setShippingOption')) return held.promise.then(() => ({ data: { setShippingOption: { cart: cartWith([flat], 'flat') } } }))
      if (a.query.includes('paymentOptions')) return { data: { paymentOptions: options('test'), store: { markets: [{ id: 'm', countries: ['US'] }] } } }
      if (a.query.includes('placeOrder') || a.query.includes('checkout {') || a.query.includes('confirmPayment') || a.query.includes('payOrder')) return undefined
      return { data: { cart: cartWith([flat], null) } }
    })
    mount()
    await act(async () => undefined)
    expect(asked.some((a) => a.query.includes('setShippingOption'))).toBe(true)
    expect(page.steps.map((s) => s.id)).toEqual(['contact', 'address', 'payment', 'review'])
    await act(async () => held.settle(null))
    expect(page.steps.map((s) => s.id)).toEqual(['contact', 'address', 'payment', 'review'])
  })

  it('re-applies the sole option after an address edit sent while applying it', async () => {
    const held = later<null>()
    let current = cartWith([flat], null)
    const asked = shopAnswering(async (a) => {
      if (a.query.includes('setShippingAddress')) return (current = cartWith([flat], null)), { data: { setShippingAddress: { cart: current } } }
      if (a.query.includes('setShippingOption')) {
        if (asked.filter((q) => q.query.includes('setShippingOption')).length === 1) await held.promise
        return (current = cartWith([flat], 'flat')), { data: { setShippingOption: { cart: current } } }
      }
      if (a.query.includes('paymentOptions')) return { data: { paymentOptions: options('test'), store: { markets: [{ id: 'm', countries: ['US'] }] } } }
      if (a.query.includes('placeOrder') || a.query.includes('checkout {') || a.query.includes('confirmPayment') || a.query.includes('payOrder')) return undefined
      return { data: { cart: current } }
    })
    mount()
    await act(async () => undefined)
    let saved: Promise<unknown> = Promise.resolve()
    act(() => void (saved = page.saveAddress({ ...address, phone: '+16145550100' })))
    await act(async () => held.settle(null))
    await act(async () => void (await saved))
    await act(async () => undefined)
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('setShippingOption')).map((a) => a.variables)).toEqual([{ option: 'flat' }, { option: 'flat' }])
    expect(page.steps.map((s) => s.id)).not.toContain('delivery')
  })

  it('does not loop when applying the sole option fails: one send, delivery step stays', async () => {
    const asked = shopAnswering((a) => {
      if (a.query.includes('setShippingOption')) return { errors: [{ message: 'nope', extensions: { code: 'UNAVAILABLE' } }] }
      if (a.query.includes('paymentOptions')) return { data: { paymentOptions: options('test'), store: { markets: [{ id: 'm', countries: ['US'] }] } } }
      if (a.query.includes('placeOrder') || a.query.includes('checkout {') || a.query.includes('confirmPayment') || a.query.includes('payOrder')) return undefined
      return { data: { cart: cartWith([flat], null) } }
    })
    mount()
    await act(async () => undefined)
    await act(async () => undefined)
    await act(async () => undefined)
    expect(asked.filter((a) => a.query.includes('setShippingOption')).length).toBe(1)
    expect(page.steps.map((s) => s.id)).toContain('delivery')
  })
})

// Card #1105 (checkout part): checkout asks the Shop API only what it needs.
describe('a cart with an age-restricted product (#1443)', () => {
  const aged = cartOf([line('v1', 1)], { email: 'maya@example.com', shippingAddress: address, shippingOption: 'flat', shippingOptions: [], checkoutStep: 'pay', readyToPay: true, needsAgeConfirmation: true })
  const answeringAged = () =>
    shop('test', (a) => {
      if (a.query.includes('placeOrder') || a.query.includes('paymentOptions') || a.query.includes('confirmPayment') || a.query.includes('payOrder')) return undefined
      return a.query.includes('checkout {') ? { data: { checkout: aged } } : { data: { cart: aged } }
    })
  const placed = (asked: Asked[]) => asked.filter((a) => a.query.includes('placeOrder'))
  const toReview = async () => {
    await act(async () => undefined)
    act(() => page.choosePayment('cod'))
    await act(async () => void (await page.review()))
  }

  it('asks for the confirmation, and places nothing until it is given', async () => {
    const asked = answeringAged()
    mount()
    await toReview()
    expect(page.needsAgeConfirmation).toBe(true)
    expect(page.ageConfirmed).toBe(false)
    await act(async () => void (await page.place()))
    expect(placed(asked)).toHaveLength(0)
  })

  it('sends the confirmation with the order once it is given', async () => {
    const asked = answeringAged()
    mount()
    await toReview()
    act(() => page.confirmAge(true))
    await act(async () => void (await page.place()))
    expect(placed(asked).map((a) => a.variables)).toEqual([{ provider: 'cod', ageConfirmed: true }])
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })

  it('asks for nothing, and sends nothing extra, for a cart without one', async () => {
    const asked = shop()
    mount()
    await toReview()
    expect(page.needsAgeConfirmation).toBe(false)
    await act(async () => void (await page.place()))
    expect(placed(asked).map((a) => a.variables)).toEqual([{ provider: 'cod' }])
  })
})

describe('a cart with a gift card (#2070)', () => {
  it.each([
    ['covers it all', 2800, 0, 'gift_card'],
    ['covers part of it', 1000, 1800, 'cod'],
  ])('places the order the way the engine takes it when the card %s', async (_, applied, due, provider) => {
    const gifted = { ...ready, giftCard: { applied: usd(applied), balance: usd(0), expiresAt: null, last4: '5678' }, amountDue: usd(due) }
    const asked = shop('live', (a) => {
      if (a.query.includes('checkout {')) return { data: { checkout: gifted } }
      if (a.query.startsWith('query Cart ')) return { data: { cart: gifted } }
      if (a.query.includes('placeOrder')) return { data: { placeOrder: { orderId: 'o-1', total: usd(2800), instructions: null, payment: null } } }
      return undefined
    })
    mount('live')
    await payWith('cod')
    expect(asked.filter((a) => a.query.includes('placeOrder')).map((a) => a.variables)).toEqual([{ provider }])
    expect(assign).toHaveBeenCalledWith('/order/o-1/')
  })
})

describe('the calls checkout makes', () => {
  const names = (asked: readonly Asked[]) => asked.map((a) => a.query.split(' ')[1])

  it('asks for the ways to pay alongside the cart, not after it', async () => {
    const cart = later<unknown>()
    const asked = shop('test', (a) => (a.query.startsWith('query Cart ') ? cart.promise : undefined))
    mount()
    await act(async () => undefined)
    expect(names(asked)).toEqual(expect.arrayContaining(['Cart', 'PaymentOptions']))
    await act(async () => cart.settle({ data: { cart: ready } }))
    expect(page.status).toBe('ready')
    expect(page.payments.length).toBeGreaterThan(0)
  })

  it('shows the cart Review answers with, and reads it no second time', async () => {
    const asked = shop('test', (a) => (a.query.includes('checkout {') ? { data: { checkout: { ...ready, email: 'new@example.com' } } } : undefined))
    mount()
    await act(async () => undefined)
    act(() => page.choosePayment('cod'))
    const before = asked.length
    await act(async () => void (await page.review()))
    expect(names(asked.slice(before))).toEqual(['Checkout'])
    expect(page.cart?.email).toBe('new@example.com')
  })

  it('reads the cart again after Review is refused', async () => {
    const asked = shop('test', (a) => (a.query.includes('checkout {') ? { errors: [{ message: 'not ready', extensions: { code: 'NOT_READY' } }] } : undefined))
    mount()
    await act(async () => undefined)
    act(() => page.choosePayment('cod'))
    const before = asked.length
    await act(async () => void (await page.review()))
    expect(names(asked.slice(before))).toEqual(['Checkout', 'Cart'])
    expect(page.error).toBe('NOT_READY')
  })

  it('keeps a change made while Review is answered, since Review takes its turn', async () => {
    const reviewed = later<unknown>()
    shop('test', (a) => {
      if (a.query.includes('checkout {')) return reviewed.promise
      if (a.query.includes('setCartContact')) return { data: { setCartContact: { cart: { ...ready, email: 'later@example.com' } } } }
      return undefined
    })
    mount()
    await act(async () => undefined)
    act(() => page.choosePayment('cod'))
    let review: Promise<boolean> = Promise.resolve(false)
    let contact: Promise<unknown> = Promise.resolve()
    act(() => {
      review = page.review()
      contact = page.saveContact({ email: 'later@example.com', phone: '' })
    })
    await act(async () => reviewed.settle({ data: { checkout: ready } }))
    await act(async () => void (await Promise.all([review, contact])))
    expect(page.cart?.email).toBe('later@example.com')
  })
})

describe('checkout with no cart in this browser', () => {
  it('asks neither for a cart nor for the ways to pay', async () => {
    localStorage.clear()
    const asked = shop()
    mount()
    await act(async () => undefined)
    expect(asked).toEqual([])
    expect(page.status).toBe('empty')
  })
})
