import { describe, expect, it } from 'vitest'
import { PaymentNeedsPhone, PaymentRefused, PaymentUnavailable, type GatewayAccount, type PaymentRequest } from '#core/payments'
import { cashfree } from './cashfree'
import { hmacBase64, hmacHex, sha256Hex } from './http'
import { paypal } from './paypal'
import { phonepe } from './phonepe'
import { razorpay } from './razorpay'

// Each adapter against the provider's documented requests and answers (THIRD-PARTY-ACCESS §3.1), with fetch stubbed.

type Asked = { url: string; method: string; headers: Headers; body: string }
const stub = (answer: (asked: Asked) => Response | Promise<Response>) => {
  const asked: Asked[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), method: init?.method ?? 'GET', headers: new Headers(init?.headers), body: String(init?.body ?? '') }
    asked.push(call)
    return answer(call)
  }) as typeof fetch
  return { asked, fetchImpl }
}
const account = (credentials: Record<string, string>, mode: 'test' | 'live' = 'test'): GatewayAccount => ({ mode, externalAccountId: null, credentials })
const request: PaymentRequest = {
  attemptId: '7f1c1f0e-1111-4000-8000-000000000001',
  orderId: '0b8c9a5e-2222-4000-8000-000000000002',
  amount: { amount: 129950n, currency: 'INR' },
  customer: { email: 'asha@example.com', phone: '+919845022113' },
  returnUrl: 'https://jaipur.shops.example/order/o/',
  payWithinSeconds: 1800,
}
const reference = 'df_7f1c1f0e111140008000000000000001'

describe('Razorpay', () => {
  const keys = account({ keyId: 'rzp_test_abcdef', keySecret: 'secret', webhookSecret: 'whsecret' })

  it('makes an Order for the amount in paise with our reference, and hands checkout the key id', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({ id: 'order_ABC123', status: 'created' }))
    expect(await razorpay({ fetchImpl }).start(keys, request)).toMatchObject({ providerRef: 'order_ABC123', publicKey: 'rzp_test_abcdef' })
    expect(asked[0]?.url).toBe('https://api.razorpay.com/v1/orders')
    expect(asked[0]?.headers.get('authorization')).toBe(`Basic ${btoa('rzp_test_abcdef:secret')}`)
    expect(JSON.parse(asked[0]?.body ?? '')).toEqual({ amount: 129950, currency: 'INR', receipt: reference, notes: { df_order_id: request.orderId, df_payment_id: request.attemptId } })
  })

  it('reads the order’s payments back: captured, an authorised one captured now, or still open', async () => {
    const captured = stub(() => Response.json({ items: [{ id: 'pay_1', status: 'failed', amount: 129950, currency: 'INR' }, { id: 'pay_2', status: 'captured', amount: 129950, currency: 'INR' }] }))
    expect(await razorpay({ fetchImpl: captured.fetchImpl }).outcome(keys, 'order_ABC123')).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' }, paymentId: 'pay_2' })
    const authorised = stub((a) => (a.url.endsWith('/capture') ? Response.json({ status: 'captured', amount: 129950, currency: 'INR' }) : Response.json({ items: [{ id: 'pay_3', status: 'authorized', amount: 129950, currency: 'INR' }] })))
    expect(await razorpay({ fetchImpl: authorised.fetchImpl }).outcome(keys, 'order_ABC123')).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' }, paymentId: 'pay_3' })
    expect(authorised.asked[1]?.url).toBe('https://api.razorpay.com/v1/payments/pay_3/capture')
    const open = stub(() => Response.json({ items: [{ id: 'pay_1', status: 'failed', amount: 129950, currency: 'INR' }] }))
    expect(await razorpay({ fetchImpl: open.fetchImpl }).outcome(keys, 'order_ABC123')).toEqual({ state: 'pending' })
    expect(await razorpay({ fetchImpl: open.fetchImpl }).outcome(keys, '../x')).toEqual({ state: 'failed' })
  })

  it('takes a webhook signed with the merchant’s secret only, and names the order it is about', async () => {
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_2', order_id: 'order_ABC123' } } } })
    const headers = new Headers({ 'x-razorpay-signature': await hmacHex('whsecret', body) })
    expect(await razorpay().webhook?.(keys, { body, headers, now: new Date() })).toEqual({ valid: true, providerRef: 'order_ABC123' })
    expect(await razorpay().webhook?.(keys, { body: `${body} `, headers, now: new Date() })).toEqual({ valid: false })
    expect(await razorpay().webhook?.(account({ keyId: 'k', keySecret: 's' }), { body, headers, now: new Date() })).toEqual({ valid: false })
  })

  it('ignores a signed webhook replayed after Razorpay’s retry window', async () => {
    const sentAt = new Date('2026-12-01T10:00:00Z')
    const body = JSON.stringify({ event: 'payment.captured', created_at: sentAt.getTime() / 1000, payload: { payment: { entity: { id: 'pay_2', order_id: 'order_ABC123' } } } })
    const headers = new Headers({ 'x-razorpay-signature': await hmacHex('whsecret', body) })
    expect(await razorpay().webhook?.(keys, { body, headers, now: new Date(sentAt.getTime() + 3_600_000) })).toEqual({ valid: true, providerRef: 'order_ABC123' })
    expect(await razorpay().webhook?.(keys, { body, headers, now: new Date(sentAt.getTime() + 3 * 86_400_000) })).toEqual({ valid: true, providerRef: null })
  })

  const linkRequest = { ...request, title: 'Jaipur Prints', expiresAt: new Date('2026-12-30T10:00:00Z') }

  it('makes a Payment Link that charges nothing itself, sends nothing and closes on time', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({ id: 'plink_L1', short_url: 'https://rzp.io/i/abc', status: 'created' }))
    expect(await razorpay({ fetchImpl }).link?.(keys, linkRequest)).toEqual({ providerRef: 'plink_L1', url: 'https://rzp.io/i/abc' })
    expect(asked[0]?.url).toBe('https://api.razorpay.com/v1/payment_links')
    expect(JSON.parse(asked[0]?.body ?? '')).toMatchObject({
      amount: 129950, currency: 'INR', accept_partial: false, expire_by: linkRequest.expiresAt.getTime() / 1000, reference_id: reference,
      notify: { sms: false, email: false }, notes: { df_order_id: request.orderId, df_payment_id: request.attemptId }, callback_url: request.returnUrl,
    })
  })

  it('reads a link through the order it made: unpaid, paid, or closed', async () => {
    const link = (status: string, orderId: string | null, items: object[] = []) =>
      razorpay({ fetchImpl: stub((a) => Response.json(a.url.includes('/payment_links/') ? { id: 'plink_L1', status, order_id: orderId } : { items })).fetchImpl }).outcome(keys, 'plink_L1')
    expect(await link('created', null)).toEqual({ state: 'pending' })
    expect(await link('paid', 'order_L1', [{ id: 'pay_9', status: 'captured', amount: 129950, currency: 'INR' }])).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' }, paymentId: 'pay_9' })
    expect(await link('expired', null)).toEqual({ state: 'failed' })
    expect(await link('cancelled', null)).toEqual({ state: 'failed' })
  })

  it('names our own payment from whichever event says a link was paid', async () => {
    const read = async (event: string, payload: object) => {
      const body = JSON.stringify({ event, payload })
      return razorpay().webhook?.(keys, { body, headers: new Headers({ 'x-razorpay-signature': await hmacHex('whsecret', body) }), now: new Date() })
    }
    const notes = { df_order_id: request.orderId, df_payment_id: request.attemptId }
    const payment = { entity: { id: 'pay_9', order_id: 'order_L1', notes } }
    const order = { entity: { id: 'order_L1', receipt: reference, notes } }
    expect(await read('payment_link.paid', { payment_link: { entity: { id: 'plink_L1' } }, order, payment })).toEqual({ valid: true, providerRef: 'plink_L1', attemptId: request.attemptId })
    expect(await read('order.paid', { order, payment })).toEqual({ valid: true, providerRef: 'order_L1', attemptId: request.attemptId })
    expect(await read('payment.captured', { payment })).toEqual({ valid: true, providerRef: 'order_L1', attemptId: request.attemptId })
    // Somebody else's: a receipt and notes that aren't ours, and the empty list Razorpay sends for none.
    expect(await read('order.paid', { order: { entity: { id: 'order_X', receipt: 'INV-23' } }, payment: { entity: { order_id: 'order_X', notes: [] } } })).toEqual({ valid: true, providerRef: 'order_X' })
  })

  it('tells refused keys from Razorpay being down', async () => {
    await expect(razorpay({ fetchImpl: stub(() => Response.json({}, { status: 401 })).fetchImpl }).verify?.(keys)).rejects.toBeInstanceOf(PaymentRefused)
    await expect(razorpay({ fetchImpl: stub(() => new Response('', { status: 503 })).fetchImpl }).verify?.(keys)).rejects.toBeInstanceOf(PaymentUnavailable)
    await expect(razorpay({ fetchImpl: stub(() => Response.json({ items: [] })).fetchImpl }).verify?.(keys)).resolves.toBeUndefined()
  })
})

describe('Cashfree', () => {
  const keys = account({ appId: 'app1', secretKey: 'cfsecret' })

  it('makes an order in rupees on the sandbox in test mode, with the shopper’s ten-digit number, and hands back its session', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({ order_id: reference, payment_session_id: 'session_xyz', order_status: 'ACTIVE' }))
    expect(await cashfree({ fetchImpl }).start(keys, request)).toMatchObject({ providerRef: reference, sessionId: 'session_xyz' })
    // The exact decimal, never through a float.
    expect(asked[0]?.body).toContain('"order_amount":1299.50')
    expect(asked[0]?.url).toBe('https://sandbox.cashfree.com/pg/orders')
    expect(asked[0]?.headers.get('x-api-version')).toBe('2023-08-01')
    expect(JSON.parse(asked[0]?.body ?? '')).toMatchObject({ order_id: reference, order_amount: 1299.5, order_currency: 'INR', customer_details: { customer_phone: '9845022113', customer_email: 'asha@example.com' }, order_meta: { return_url: request.returnUrl } })
    await cashfree({ fetchImpl }).start({ ...keys, mode: 'live' }, request)
    expect(asked[1]?.url).toBe('https://api.cashfree.com/pg/orders')
  })

  it('sends a large amount exactly', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({ order_id: reference, payment_session_id: 's', order_status: 'ACTIVE' }))
    await cashfree({ fetchImpl }).start(keys, { ...request, amount: { amount: 999999999999999n, currency: 'INR' } })
    expect(asked[0]?.body).toContain('"order_amount":9999999999999.99')
  })

  it('asks for the shopper’s number, which Cashfree requires, before calling it', async () => {
    const { asked, fetchImpl } = stub(() => Response.json({}))
    await expect(cashfree({ fetchImpl }).start(keys, { ...request, customer: { email: 'a@example.com', phone: null } })).rejects.toBeInstanceOf(PaymentNeedsPhone)
    expect(asked).toHaveLength(0)
  })

  it('reads the order’s status: paid with its amount, expired failed, otherwise open', async () => {
    const answer = (body: object) => cashfree({ fetchImpl: stub(() => Response.json(body)).fetchImpl }).outcome(keys, reference)
    expect(await answer({ order_status: 'PAID', order_amount: 1299.5, order_currency: 'INR' })).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' } })
    // The payment's own id is read from the order's payments; a read that fails never holds a paid order back.
    const routed = (payments: Response) => cashfree({ fetchImpl: stub((a) => (a.url.endsWith('/payments') ? payments : Response.json({ order_status: 'PAID', order_amount: 1299.5, order_currency: 'INR' }))).fetchImpl }).outcome(keys, reference)
    expect(await routed(Response.json([{ payment_status: 'FAILED', cf_payment_id: 1 }, { payment_status: 'SUCCESS', cf_payment_id: 5123456 }]))).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' }, paymentId: '5123456' })
    expect(await routed(new Response('', { status: 503 }))).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' } })
    expect(await answer({ order_status: 'EXPIRED', order_amount: 1, order_currency: 'INR' })).toEqual({ state: 'failed' })
    expect(await answer({ order_status: 'ACTIVE', order_amount: 1, order_currency: 'INR' })).toEqual({ state: 'pending' })
  })

  it('takes a webhook signed over its timestamp and body with the secret key, only while fresh', async () => {
    const now = new Date('2026-10-07T10:00:00Z')
    const body = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: reference }, payment: { payment_status: 'SUCCESS' } } })
    const timestamp = String(now.getTime())
    const headers = new Headers({ 'x-webhook-timestamp': timestamp, 'x-webhook-signature': await hmacBase64('cfsecret', timestamp + body) })
    expect(await cashfree().webhook?.(keys, { body, headers, now })).toEqual({ valid: true, providerRef: reference })
    expect(await cashfree().webhook?.(keys, { body, headers, now: new Date(now.getTime() + 10 * 60 * 1000) })).toEqual({ valid: false })
    expect(await cashfree().webhook?.(account({ appId: 'app1', secretKey: 'other' }), { body, headers, now })).toEqual({ valid: false })
  })

  it('closes an open order by terminating it, leaves a closed one alone, and refuses while it is paid or being paid', async () => {
    const answering = (now: string, after = now) => stub((a) => Response.json({ order_status: a.method === 'PATCH' ? after : now, order_amount: 1299.5, order_currency: 'INR' }))
    const cancel = (s: ReturnType<typeof stub>) => cashfree({ fetchImpl: s.fetchImpl }).cancel?.(keys, reference)
    const open = answering('ACTIVE', 'TERMINATED')
    await expect(cancel(open)).resolves.toBeUndefined()
    expect(open.asked[1]).toMatchObject({ method: 'PATCH', url: `https://sandbox.cashfree.com/pg/orders/${reference}` })
    expect(JSON.parse(open.asked[1]?.body ?? '')).toEqual({ order_status: 'TERMINATED' })
    for (const closed of ['TERMINATED', 'EXPIRED']) {
      const s = answering(closed)
      await expect(cancel(s)).resolves.toBeUndefined()
      expect(s.asked).toHaveLength(1)
    }
    await expect(cancel(answering('PAID'))).rejects.toBeInstanceOf(PaymentRefused)
    await expect(cancel(answering('ACTIVE', 'TERMINATION_REQUESTED'))).rejects.toBeInstanceOf(PaymentRefused)
    await expect(cancel(answering('ACTIVE'))).rejects.toBeInstanceOf(PaymentRefused)
  })

  it('makes a Payment Link for the exact amount, reads it back and names it from its webhook', async () => {
    const linkId = `dl_${request.attemptId.replaceAll('-', '')}`
    const link = (status: string, paid: string | null = null) => ({ link_id: linkId, link_url: 'https://payments.cashfree.com/links/abc', link_status: status, link_amount_paid: paid, link_currency: 'INR' })
    const { asked, fetchImpl } = stub(() => Response.json(link('ACTIVE')))
    const asking = { ...request, title: 'Jaipur Prints', expiresAt: new Date('2026-12-30T10:00:00Z') }
    expect(await cashfree({ fetchImpl }).link?.(keys, asking)).toEqual({ providerRef: linkId, url: 'https://payments.cashfree.com/links/abc' })
    expect(asked[0]?.url).toBe('https://sandbox.cashfree.com/pg/links')
    expect(asked[0]?.body).toContain('"link_amount":1299.50')
    expect(JSON.parse(asked[0]?.body ?? '')).toMatchObject({ link_id: linkId, link_currency: 'INR', link_expiry_time: '2026-12-30T10:00:00.000Z', link_notify: { send_sms: false, send_email: false }, customer_details: { customer_phone: '9845022113' } })
    await expect(cashfree({ fetchImpl }).link?.(keys, { ...asking, customer: { email: 'a@example.com', phone: null } })).rejects.toBeInstanceOf(PaymentNeedsPhone)
    const read = (body: object) => cashfree({ fetchImpl: stub(() => Response.json(body)).fetchImpl }).outcome(keys, linkId)
    expect(await read(link('ACTIVE'))).toEqual({ state: 'pending' })
    expect(await read(link('PAID', '1299.50'))).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' } })
    expect(await read(link('EXPIRED'))).toEqual({ state: 'failed' })
    const now = new Date('2026-12-29T10:00:00Z')
    const body = JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: linkId, link_status: 'PAID', order: { order_id: 'CFPay_x' } } })
    const timestamp = String(now.getTime())
    const headers = new Headers({ 'x-webhook-timestamp': timestamp, 'x-webhook-signature': await hmacBase64('cfsecret', timestamp + body) })
    expect(await cashfree().webhook?.(keys, { body, headers, now })).toEqual({ valid: true, providerRef: linkId })
  })

  it('takes keys Cashfree answers 404 to (an order that can’t exist), refuses those it answers 401', async () => {
    await expect(cashfree({ fetchImpl: stub(() => Response.json({ message: 'order not found' }, { status: 404 })).fetchImpl }).verify?.(keys)).resolves.toBeUndefined()
    await expect(cashfree({ fetchImpl: stub(() => Response.json({}, { status: 401 })).fetchImpl }).verify?.(keys)).rejects.toBeInstanceOf(PaymentRefused)
  })
})

describe('PhonePe', () => {
  const keys = account({ clientId: 'cid', clientSecret: 'cs', clientVersion: '1', webhookUsername: 'user', webhookPassword: 'pass' })
  const answers = (pay: object) =>
    stub((a) => (a.url.endsWith('/oauth/token') ? Response.json({ access_token: 'tok', expires_at: 1 }) : Response.json(pay)))

  it('gets a token, then a payment page in paise with our reference, on the sandbox in test mode', async () => {
    const { asked, fetchImpl } = answers({ orderId: 'OMO1', state: 'PENDING', redirectUrl: 'https://mercury.phonepe.com/pay/abc' })
    expect(await phonepe({ fetchImpl }).start(keys, request)).toMatchObject({ providerRef: reference, redirectUrl: 'https://mercury.phonepe.com/pay/abc' })
    expect(asked[0]?.url).toBe('https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token')
    expect(Object.fromEntries(new URLSearchParams(asked[0]?.body))).toEqual({ client_id: 'cid', client_version: '1', client_secret: 'cs', grant_type: 'client_credentials' })
    expect(asked[1]?.url).toBe('https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay')
    expect(asked[1]?.headers.get('authorization')).toBe('O-Bearer tok')
    expect(JSON.parse(asked[1]?.body ?? '')).toMatchObject({ merchantOrderId: reference, amount: 129950, paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: request.returnUrl } } })
    await expect(phonepe({ fetchImpl }).start(keys, { ...request, amount: { amount: 100n, currency: 'USD' } })).rejects.toBeInstanceOf(PaymentRefused)
  })

  it('makes an SDK order for the app, handing on PhonePe’s order id, its token and the merchant id, and refuses without a merchant id', async () => {
    const app = { returnUrl: 'acmeshop://orders/o1', cancelUrl: 'acmeshop://checkout', shopperId: null, stripeApiVersion: null }
    const { asked, fetchImpl } = answers({ orderId: 'OMO2', state: 'CREATED', expireAt: 1, token: 'sdk_token' })
    const started = await phonepe({ fetchImpl }).start(account({ ...keys.credentials, merchantId: 'M123' }), { ...request, app })
    expect(started).toEqual({ providerRef: reference, publicKey: 'M123', accountId: null, clientSecret: null, sessionId: null, redirectUrl: null, providerOrderId: 'OMO2', token: 'sdk_token' })
    expect(asked[1]?.url).toBe('https://api-preprod.phonepe.com/apis/pg-sandbox/payments/v2/sdk/order')
    expect(asked[1]?.headers.get('authorization')).toBe('O-Bearer tok')
    expect(JSON.parse(asked[1]?.body ?? '')).toEqual({ merchantOrderId: reference, amount: 129950, expireAfter: 1200, metaInfo: { udf1: request.orderId }, paymentFlow: { type: 'PG' } })
    const none = answers({})
    await expect(phonepe({ fetchImpl: none.fetchImpl }).start(keys, { ...request, app })).rejects.toBeInstanceOf(PaymentRefused)
    await expect(phonepe({ fetchImpl: none.fetchImpl }).start(account({ ...keys.credentials, merchantId: 'M123' }), { ...request, amount: { amount: 100n, currency: 'USD' }, app })).rejects.toBeInstanceOf(PaymentRefused)
    expect(none.asked).toHaveLength(0)
  })

  it('closes its page when the order is due, within what PhonePe takes', async () => {
    const { asked, fetchImpl } = answers({ orderId: 'OMO1', state: 'PENDING', redirectUrl: 'https://mercury.phonepe.com/pay/abc' })
    for (const payWithinSeconds of [1800, 700, 60]) await phonepe({ fetchImpl }).start(keys, { ...request, payWithinSeconds })
    const pages = asked.filter((a) => a.url.endsWith('/pay')).map((a) => (JSON.parse(a.body) as { expireAfter: number }).expireAfter)
    expect(pages).toEqual([1200, 700, 300])
  })

  it('hands on its own payment page as the link, and refuses when it gives none', async () => {
    const asking = { ...request, title: 'Jaipur Prints', expiresAt: new Date('2026-12-30T10:00:00Z') }
    expect(await phonepe({ fetchImpl: answers({ orderId: 'OMO1', redirectUrl: 'https://mercury.phonepe.com/pay/abc' }).fetchImpl }).link?.(keys, asking)).toEqual({ providerRef: reference, url: 'https://mercury.phonepe.com/pay/abc' })
    await expect(phonepe({ fetchImpl: answers({ orderId: 'OMO1' }).fetchImpl }).link?.(keys, asking)).rejects.toThrow()
  })

  it('reads the status: completed with its amount, failed, or still pending', async () => {
    expect(await phonepe({ fetchImpl: answers({ state: 'COMPLETED', amount: 129950 }).fetchImpl }).outcome(keys, reference)).toEqual({ state: 'captured', amount: { amount: 129950n, currency: 'INR' } })
    expect(await phonepe({ fetchImpl: answers({ state: 'FAILED', amount: 129950 }).fetchImpl }).outcome(keys, reference)).toEqual({ state: 'failed' })
    expect(await phonepe({ fetchImpl: answers({ state: 'PENDING', amount: 129950 }).fetchImpl }).outcome(keys, reference)).toEqual({ state: 'pending' })
  })

  it('takes a webhook carrying the SHA-256 of the merchant’s username and password', async () => {
    const body = JSON.stringify({ event: 'checkout.order.completed', payload: { merchantOrderId: reference, state: 'COMPLETED' } })
    const ok = new Headers({ authorization: await sha256Hex('user:pass') })
    expect(await phonepe().webhook?.(keys, { body, headers: ok, now: new Date() })).toEqual({ valid: true, providerRef: reference })
    expect(await phonepe().webhook?.(keys, { body, headers: new Headers({ authorization: await sha256Hex('user:guess') }), now: new Date() })).toEqual({ valid: false })
  })
})

describe('PayPal', () => {
  const keys = account({ clientId: 'AbC', clientSecret: 'sec', webhookId: 'WH123' })
  const routes = (routing: Record<string, object>) =>
    stub((a) => {
      if (a.url.endsWith('/v1/oauth2/token')) return Response.json({ access_token: 'tok' })
      const found = Object.entries(routing).find(([suffix]) => a.url.endsWith(suffix))
      return Response.json(found?.[1] ?? {}, { status: found ? 200 : 404 })
    })

  it('makes a CAPTURE order in dollars on the sandbox in test mode, once per attempt, and hands checkout the client id', async () => {
    const { asked, fetchImpl } = routes({ '/v2/checkout/orders': { id: '5O190127TN364715T', status: 'CREATED' } })
    expect(await paypal({ fetchImpl }).start(keys, { ...request, amount: { amount: 2599n, currency: 'USD' } })).toMatchObject({ providerRef: '5O190127TN364715T', publicKey: 'AbC' })
    expect(asked[1]?.url).toBe('https://api-m.sandbox.paypal.com/v2/checkout/orders')
    expect(asked[1]?.headers.get('paypal-request-id')).toBe(request.attemptId)
    expect(JSON.parse(asked[1]?.body ?? '')).toEqual({ intent: 'CAPTURE', purchase_units: [{ reference_id: request.orderId, custom_id: request.attemptId, amount: { currency_code: 'USD', value: '25.99' } }] })
  })

  it('asks for the app’s return and cancel URLs and hands on PayPal’s approval page, only a PayPal one', async () => {
    const app = { returnUrl: 'acmeshop://orders/o1', cancelUrl: 'acmeshop://checkout', shopperId: null, stripeApiVersion: null }
    const order = { id: '5O190127TN364715T', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'self', href: 'https://api.sandbox.paypal.com/v2/checkout/orders/5O190127TN364715T' }, { rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T' }] }
    const { asked, fetchImpl } = routes({ '/v2/checkout/orders': order })
    expect(await paypal({ fetchImpl }).start(keys, { ...request, amount: { amount: 2599n, currency: 'USD' }, app })).toMatchObject({ providerRef: '5O190127TN364715T', redirectUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T' })
    expect(asked[1]?.headers.get('paypal-request-id')).toBe(request.attemptId)
    expect(JSON.parse(asked[1]?.body ?? '').payment_source).toEqual({ paypal: { experience_context: { return_url: 'acmeshop://orders/o1', cancel_url: 'acmeshop://checkout', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING' } } })
    // A link that isn't PayPal's is never handed to the app.
    const elsewhere = routes({ '/v2/checkout/orders': { ...order, links: [{ rel: 'payer-action', href: 'https://evil.example/paypal.com' }] } })
    await expect(paypal({ fetchImpl: elsewhere.fetchImpl }).start(keys, { ...request, app })).rejects.toBeInstanceOf(PaymentUnavailable)
    // The web's order is unchanged: no payment source, no page.
    const web = routes({ '/v2/checkout/orders': order })
    expect(await paypal({ fetchImpl: web.fetchImpl }).start(keys, request)).toMatchObject({ redirectUrl: null })
    expect(JSON.parse(web.asked[1]?.body ?? '')).not.toHaveProperty('payment_source')
  })

  it('captures an approved order when it reads it back, and reads a completed one as captured', async () => {
    const done = { id: 'ORD1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ status: 'COMPLETED', amount: { value: '25.99', currency_code: 'USD' } }] } }] }
    const approved = routes({ '/v2/checkout/orders/ORD1': { id: 'ORD1', status: 'APPROVED' }, '/v2/checkout/orders/ORD1/capture': done })
    expect(await paypal({ fetchImpl: approved.fetchImpl }).outcome(keys, 'ORD1')).toEqual({ state: 'captured', amount: { amount: 2599n, currency: 'USD' } })
    expect(approved.asked.map((a) => `${a.method} ${a.url.split('paypal.com')[1]}`)).toEqual(['POST /v1/oauth2/token', 'GET /v2/checkout/orders/ORD1', 'POST /v2/checkout/orders/ORD1/capture'])
    expect(await paypal({ fetchImpl: routes({ '/v2/checkout/orders/ORD1': { id: 'ORD1', status: 'CREATED' } }).fetchImpl }).outcome(keys, 'ORD1')).toEqual({ state: 'pending' })
    expect(await paypal({ fetchImpl: routes({ '/v2/checkout/orders/ORD1': { id: 'ORD1', status: 'VOIDED' } }).fetchImpl }).outcome(keys, 'ORD1')).toEqual({ state: 'failed' })
  })

  it('reads the order again when it loses a capture race (PayPal answers 422)', async () => {
    const done = { id: 'ORD1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ status: 'COMPLETED', amount: { value: '25.99', currency_code: 'USD' } }] } }] }
    let reads = 0
    const race = stub((a) => {
      if (a.url.endsWith('/v1/oauth2/token')) return Response.json({ access_token: 'tok' })
      if (a.url.endsWith('/capture')) return Response.json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }, { status: 422 })
      reads += 1
      return Response.json(reads === 1 ? { id: 'ORD1', status: 'APPROVED' } : done)
    })
    expect(await paypal({ fetchImpl: race.fetchImpl }).outcome(keys, 'ORD1')).toEqual({ state: 'captured', amount: { amount: 2599n, currency: 'USD' } })
  })

  it('has PayPal check a webhook against the merchant’s webhook id, and names the order', async () => {
    const body = JSON.stringify({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'CAP1', supplementary_data: { related_ids: { order_id: 'ORD1' } } } })
    const signed = new Headers({ 'paypal-auth-algo': 'SHA256withRSA', 'paypal-transmission-id': 't1', 'paypal-transmission-sig': 'sig', 'paypal-transmission-time': '2026-10-07T10:00:00Z', 'paypal-cert-url': 'https://api-m.sandbox.paypal.com/v1/notifications/certs/CERT-1' })
    const yes = routes({ '/v1/notifications/verify-webhook-signature': { verification_status: 'SUCCESS' } })
    expect(await paypal({ fetchImpl: yes.fetchImpl }).webhook?.(keys, { body, headers: signed, now: new Date() })).toEqual({ valid: true, providerRef: 'ORD1' })
    expect(JSON.parse(yes.asked[1]?.body ?? '')).toMatchObject({ webhook_id: 'WH123', transmission_id: 't1' })
    const no = routes({ '/v1/notifications/verify-webhook-signature': { verification_status: 'FAILURE' } })
    expect(await paypal({ fetchImpl: no.fetchImpl }).webhook?.(keys, { body, headers: signed, now: new Date() })).toEqual({ valid: false })
    // Without PayPal's headers, or with a certificate from elsewhere, PayPal is never asked.
    const never = routes({})
    expect(await paypal({ fetchImpl: never.fetchImpl }).webhook?.(keys, { body, headers: new Headers({ 'paypal-transmission-id': 't1' }), now: new Date() })).toEqual({ valid: false })
    const elsewhere = new Headers(signed)
    elsewhere.set('paypal-cert-url', 'https://evil.example/cert')
    expect(await paypal({ fetchImpl: never.fetchImpl }).webhook?.(keys, { body, headers: elsewhere, now: new Date() })).toEqual({ valid: false })
    expect(never.asked).toHaveLength(0)
  })
})

describe('refunds', () => {
  const refund = { refundId: '7f1c1f0e-3333-4000-8000-000000000003', amount: { amount: 50000n, currency: 'INR' } }
  const refundRef = 'df_7f1c1f0e333340008000000000000003'

  it('Razorpay refunds the order’s captured payment in paise, and reads processed, pending or failed', async () => {
    const keys = account({ keyId: 'rzp_test_abcdef', keySecret: 'secret' })
    const at = (status: string, earlier: unknown[] = []) =>
      stub((a) => (a.url.endsWith('/refund') ? Response.json({ id: 'rfnd_1', status }) : a.url.includes('/refunds') ? Response.json({ items: earlier }) : Response.json({ items: [{ id: 'pay_2', status: 'captured', amount: 129950, currency: 'INR' }] })))
    const done = at('processed', [{ id: 'rfnd_0', status: 'processed', notes: [] }])
    expect(await razorpay({ fetchImpl: done.fetchImpl }).refund(keys, 'order_ABC123', refund)).toEqual({ providerRef: 'rfnd_1', state: 'done' })
    expect(done.asked[2]?.url).toBe('https://api.razorpay.com/v1/payments/pay_2/refund')
    expect(JSON.parse(done.asked[2]?.body ?? '')).toEqual({ amount: 50000, receipt: refundRef, notes: { df_refund_id: refund.refundId } })
    // A refund our id already made (the call timed out, then was asked again) is read back, never made twice.
    const again = at('processed', [{ id: 'rfnd_9', status: 'pending', notes: { df_refund_id: refund.refundId } }])
    expect(await razorpay({ fetchImpl: again.fetchImpl }).refund(keys, 'order_ABC123', refund)).toEqual({ providerRef: 'rfnd_9', state: 'pending' })
    expect(again.asked.some((a) => a.method === 'POST')).toBe(false)
    expect((await razorpay({ fetchImpl: at('pending').fetchImpl }).refund(keys, 'order_ABC123', refund)).state).toBe('pending')
    const nothing = stub(() => Response.json({ items: [{ id: 'pay_1', status: 'failed', amount: 1, currency: 'INR' }] }))
    await expect(razorpay({ fetchImpl: nothing.fetchImpl }).refund(keys, 'order_ABC123', refund)).rejects.toBeInstanceOf(PaymentRefused)
  })

  it('Cashfree refunds the order with our refund id, the amount as its exact decimal', async () => {
    const keys = account({ appId: 'app', secretKey: 'sec' })
    const { asked, fetchImpl } = stub(() => Response.json({ refund_status: 'PENDING', cf_refund_id: 9 }))
    expect(await cashfree({ fetchImpl }).refund(keys, reference, refund)).toEqual({ providerRef: refundRef, state: 'pending' })
    expect(asked[0]?.url).toBe(`https://sandbox.cashfree.com/pg/orders/${reference}/refunds`)
    expect(asked[0]?.body).toBe(`{"refund_id":"${refundRef}","refund_amount":500.00}`)
    expect(asked[0]?.headers.get('x-idempotency-key')).toBe(refund.refundId)
  })

  it('PhonePe refunds our order in paise by its v2 refund', async () => {
    const keys = account({ clientId: 'c', clientSecret: 's', clientVersion: '1' })
    const { asked, fetchImpl } = stub((a) => (a.url.endsWith('/oauth/token') ? Response.json({ access_token: 'tok' }) : Response.json({ refundId: 'R1', state: 'COMPLETED' })))
    expect(await phonepe({ fetchImpl }).refund(keys, reference, refund)).toEqual({ providerRef: refundRef, state: 'done' })
    expect(asked[1]?.url).toBe('https://api-preprod.phonepe.com/apis/pg-sandbox/payments/v2/refund')
    expect(JSON.parse(asked[1]?.body ?? '')).toEqual({ merchantRefundId: refundRef, originalMerchantOrderId: reference, amount: 50000 })
    await expect(phonepe({ fetchImpl }).refund(keys, reference, { ...refund, amount: { amount: 1n, currency: 'USD' } })).rejects.toBeInstanceOf(PaymentRefused)
  })

  it('PayPal refunds the order’s capture in dollars, once per refund id', async () => {
    const keys = account({ clientId: 'cid', clientSecret: 'cs' })
    const usd = { ...refund, amount: { amount: 1050n, currency: 'USD' } }
    const { asked, fetchImpl } = stub((a) =>
      a.url.endsWith('/oauth2/token') ? Response.json({ access_token: 'tok' })
        : a.url.endsWith('/refund') ? Response.json({ id: 'RF1', status: 'COMPLETED' })
          : Response.json({ id: 'ORD1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAP1', status: 'COMPLETED', amount: { value: '25.99', currency_code: 'USD' } }] } }] }))
    expect(await paypal({ fetchImpl }).refund(keys, 'ORD1', usd)).toEqual({ providerRef: 'RF1', state: 'done' })
    expect(asked[2]?.url).toBe('https://api-m.sandbox.paypal.com/v2/payments/captures/CAP1/refund')
    expect(asked[2]?.headers.get('paypal-request-id')).toBe(`refund-${refund.refundId}`)
    expect(JSON.parse(asked[2]?.body ?? '')).toEqual({ amount: { currency_code: 'USD', value: '10.50' }, invoice_id: refund.refundId })
  })
})
