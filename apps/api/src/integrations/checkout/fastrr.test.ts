import { describe, expect, it } from 'vitest'
import type { FastrrAccount, FastrrCart } from '#core/fastrr'
import { PaymentRefused, PaymentUnavailable } from '#core/payments'
import { hmacBase64 } from '../payments/http'
import { fastrr } from './fastrr'

// The adapter against Fastrr's custom-platform API as THIRD-PARTY-ACCESS §3.1 records it, with fetch stubbed.

type Asked = { url: string; headers: Headers; body: string }
const stub = (answer: (asked: Asked) => Response) => {
  const asked: Asked[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), headers: new Headers(init?.headers), body: String(init?.body ?? '') }
    asked.push(call)
    return answer(call)
  }) as typeof fetch
  return { asked, fetchImpl }
}
const now = () => new Date('2026-12-14T10:00:00.000Z')
const account: FastrrAccount = { apiKey: 'key_abcdefgh', secretKey: 'secret_abcdefgh' }
const cart: FastrrCart = {
  items: [{ variantId: '5b1d0b6e-1111-4000-8000-000000000001', quantity: 2, unitAmount: 49950n, name: 'Indigo kurta · M', imageUrl: null }],
  discount: { label: 'DIWALI10', amount: 9990n },
  cartId: '0b8c9a5e-2222-4000-8000-000000000002',
  mobileApp: false,
  redirectUrl: 'https://jaipur.shops.example/order/0b8c9a5e-2222-4000-8000-000000000002/',
}

describe('Fastrr', () => {
  it('signs the exact body with the secret key, as base64, and sends the bare API key', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({ ok: true, result: { token: 'tok_0123456789', data: { order_id: '65a1b2c3d4e5f6a7b8c9d0e1' } } }))
    expect(await fastrr({ fetchImpl, now }).start(account, cart)).toEqual({ token: 'tok_0123456789', fastrrOrderId: '65a1b2c3d4e5f6a7b8c9d0e1' })
    const call = asked[0]
    expect(call?.url).toBe('https://checkout-api.shiprocket.com/api/v1/access-token/checkout')
    expect(call?.headers.get('x-api-key')).toBe('key_abcdefgh')
    expect(call?.headers.get('x-api-hmac-sha256')).toBe(await hmacBase64('secret_abcdefgh', call?.body ?? ''))
  })

  it('sends prices and our discount in rupees, with the cart id it hands back', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({ result: { token: 'tok_0123456789', data: { order_id: '65a1b2c3d4e5f6a7b8c9d0e1' } } }))
    await fastrr({ fetchImpl, now }).start(account, cart)
    expect(JSON.parse(asked[0]?.body ?? '')).toEqual({
      cart_data: {
        items: [{ variant_id: cart.items[0]?.variantId, quantity: 2, catalog_data: { price: 499.5, name: 'Indigo kurta · M', image_url: '' } }],
        custom_attributes: { df_cart_id: cart.cartId },
        mobile_app: false,
        cart_discount: { coupon_code: 'DIWALI10', amount: 99.9 },
      },
      redirect_url: cart.redirectUrl,
      timestamp: '2026-12-14T10:00:00.000Z',
    })
  })

  it('reads a cash-on-delivery order in paise, with India numbers as E.164', async () => {
    const { asked, fetchImpl } = stub(() =>
      Response.json({
        ok: true,
        result: {
          order_id: '65a1b2c3d4e5f6a7b8c9d0e1',
          status: 'SUCCESS',
          payment_type: 'CASH_ON_DELIVERY',
          cart_data: { items: [{ variant_id: cart.items[0]?.variantId, quantity: 2 }] },
          subtotal_price: 999,
          shipping_charges: '80.00',
          cod_charges: 40,
          total_discount: 0,
          prepaid_discount: 0,
          total_amount_payable: 1019,
          coupon_codes: [],
          shipping_plan: 'Standard',
          email: 'asha@example.com',
          phone: '9845022113',
          shipping_address: { first_name: 'Asha', last_name: 'Rao', line1: '12 MG Road', line2: null, landmark: 'Near the park', city: 'Bengaluru', state: 'Karnataka', pincode: 560001, country_code: 'in', phone: '9845022113' },
          billing_address: null,
        },
      }),
    )
    const order = await fastrr({ fetchImpl, now }).order(account, '65a1b2c3d4e5f6a7b8c9d0e1')
    expect(asked[0]?.url).toBe('https://checkout-api.shiprocket.com/api/v1/custom-platform-order/details')
    expect(order).toMatchObject({
      status: 'SUCCESS',
      paymentType: 'cod',
      subtotal: 99900n,
      shipping: 8000n,
      codCharges: 4000n,
      total: 101900n,
      phone: '+919845022113',
      shippingAddress: { name: 'Asha Rao', line1: '12 MG Road', line2: 'Near the park', city: 'Bengaluru', region: 'Karnataka', postalCode: '560001', country: 'IN', phone: '+919845022113' },
      billingAddress: null,
    })
  })

  it('reads rupees into paise by their digits, where float arithmetic would lose a paisa', async () => {
    const answer = (amounts: Record<string, unknown>) =>
      stub(() => Response.json({ ok: true, result: { order_id: 'abc123', status: 'SUCCESS', payment_type: 'CASH_ON_DELIVERY', cart_data: { items: [] }, ...amounts } })).fetchImpl
    const read = (amounts: Record<string, unknown>) => fastrr({ fetchImpl: answer(amounts), now }).order(account, 'abc123')
    // 1.005 * 100 is 100.49999… in floating point, so Math.round gave 100.
    expect(await read({ subtotal_price: 1.005, shipping_charges: '0.29', cod_charges: '1234567.89', total_amount_payable: 0.57 })).toMatchObject({ subtotal: 101n, shipping: 29n, codCharges: 123456789n, total: 57n })
  })

  it('takes 511 as refused keys and a 5xx or no answer as Fastrr being down', async () => {
    await expect(fastrr({ fetchImpl: stub(() => new Response(null, { status: 511 })).fetchImpl, now }).verify(account)).rejects.toBeInstanceOf(PaymentRefused)
    await expect(fastrr({ fetchImpl: stub(() => new Response(null, { status: 502 })).fetchImpl, now }).verify(account)).rejects.toBeInstanceOf(PaymentUnavailable)
    // Past the signature check, a request Fastrr won't answer still proves the keys.
    await expect(fastrr({ fetchImpl: stub(() => new Response('{"ok":false}', { status: 400 })).fetchImpl, now }).verify(account)).resolves.toBeUndefined()
    await expect(fastrr({ fetchImpl: stub(() => Response.json({ result: { token: 'short' } })).fetchImpl, now }).start(account, cart)).rejects.toBeInstanceOf(PaymentUnavailable)
  })
})
