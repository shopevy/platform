import { z } from 'zod'
import { logEvent } from '#core/log'
import { fromDecimalRounded, toMajor } from '#core/money'
import { PaymentNeedsPhone, PaymentRefused, type GatewayAccount, type PaymentGateway, type PaymentMode, type PaymentOutcome } from '#core/payments'
import { callProvider, hmacBase64, referenceOf, sameText } from './http'

// Cashfree Payment Gateway on the merchant's own app id and secret (THIRD-PARTY-ACCESS §3.1), API version 2023-08-01: an
// order whose payment session Cashfree's checkout opens, read back by its status. Webhooks are signed with the secret key.

const apiVersion = '2023-08-01'
const baseFor = (mode: PaymentMode) => (mode === 'live' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg')
// Cashfree's own window for a webhook's timestamp is not published; five minutes, as Stripe's.
const toleranceMs = 5 * 60 * 1000

const headersOf = (account: GatewayAccount) => {
  const appId = account.credentials['appId']
  const secretKey = account.credentials['secretKey']
  if (!appId || !secretKey) throw new PaymentRefused('keys missing')
  return { 'x-client-id': appId, 'x-client-secret': secretKey, 'x-api-version': apiVersion }
}

/** An Indian number as Cashfree takes it, its ten digits; another country's in E.164 as given. */
const phoneFor = (phone: string) => (/^\+91[6-9]\d{9}$/.test(phone) ? phone.slice(3) : phone)

const orderSchema = z.object({ order_id: z.string(), payment_session_id: z.string().min(1) }).loose()
const statusSchema = z.object({ order_status: z.string(), order_amount: z.union([z.number(), z.string()]), order_currency: z.string() }).loose()
const closedStatuses: ReadonlySet<string> = new Set(['EXPIRED', 'TERMINATED'])
const eventSchema = z.object({ data: z.object({ link_id: z.string().optional(), order: z.object({ order_id: z.string() }).loose().optional() }).loose() }).loose()

// A Payment Link (docs/api/AGENTS.md §4): Cashfree's own page; our id for it is `dl_` and the attempt's id.
const linkPattern = /^dl_[0-9a-f]{32}$/
const linkSchema = z.object({ link_id: z.string(), link_url: z.string().url().nullish(), link_status: z.string(), link_amount_paid: z.union([z.number(), z.string()]).nullish(), link_currency: z.string() }).loose()
const linkOrdersSchema = z.array(z.object({ order_id: z.string(), order_status: z.string() }).loose())

const paymentsSchema = z.array(z.object({ payment_status: z.string(), cf_payment_id: z.union([z.string(), z.number()]) }).loose())

/** The successful payment's id; an order paid is never held back by failing to read it. */
const paidPaymentId = async (fetchImpl: typeof fetch, account: GatewayAccount, providerRef: string): Promise<string | null> => {
  try {
    const payments = await callProvider(fetchImpl, `${baseFor(account.mode)}/orders/${providerRef}/payments`, { headers: headersOf(account) }, paymentsSchema)
    const paid = payments.find((p) => p.payment_status === 'SUCCESS')
    return paid ? String(paid.cf_payment_id) : null
  } catch {
    logEvent({ event: 'payment_unreadable', api: 'system', code: 'cashfree_payment_id' })
    return null
  }
}

export const cashfree = ({ fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): PaymentGateway => ({
  available: () => true,
  verify: async (account) => {
    // An order that can't exist: Cashfree answers 404 to keys it takes and 401 to keys it doesn't.
    await callProvider(fetchImpl, `${baseFor(account.mode)}/orders/df_key_check`, { headers: headersOf(account) }, z.unknown(), [404])
  },
  start: async (account, request) => {
    if (!request.customer.phone) throw new PaymentNeedsPhone('cashfree needs a phone')
    const reference = referenceOf(request.attemptId)
    const amountToken = `df-amount-${request.attemptId}`
    const order = await callProvider(
      fetchImpl,
      `${baseFor(account.mode)}/orders`,
      {
        method: 'POST',
        headers: { ...headersOf(account), 'content-type': 'application/json', 'x-idempotency-key': request.attemptId },
        // The amount goes as its exact decimal, never through a float (AGENTS "Data").
        body: JSON.stringify({
          order_id: reference,
          order_amount: amountToken,
          order_currency: request.amount.currency,
          customer_details: { customer_id: reference, customer_phone: phoneFor(request.customer.phone), ...(request.customer.email ? { customer_email: request.customer.email } : {}) },
          order_meta: { return_url: request.returnUrl },
          order_tags: { df_order_id: request.orderId },
        }).replace(`"${amountToken}"`, toMajor(request.amount)),
      },
      orderSchema,
    )
    return { providerRef: order.order_id, publicKey: null, accountId: null, clientSecret: null, sessionId: order.payment_session_id, redirectUrl: null }
  },
  link: async (account, request) => {
    if (!request.customer.phone) throw new PaymentNeedsPhone('cashfree needs a phone')
    const linkId = `dl_${request.attemptId.replaceAll('-', '')}`
    const amountToken = `df-amount-${request.attemptId}`
    const link = await callProvider(
      fetchImpl,
      `${baseFor(account.mode)}/links`,
      {
        method: 'POST',
        headers: { ...headersOf(account), 'content-type': 'application/json', 'x-idempotency-key': request.attemptId },
        body: JSON.stringify({
          link_id: linkId,
          link_amount: amountToken,
          link_currency: request.amount.currency,
          link_purpose: request.title,
          customer_details: { customer_phone: phoneFor(request.customer.phone), ...(request.customer.email ? { customer_email: request.customer.email } : {}) },
          link_expiry_time: request.expiresAt.toISOString(),
          link_notify: { send_sms: false, send_email: false },
          link_meta: { return_url: request.returnUrl },
          link_notes: { df_order_id: request.orderId },
        }).replace(`"${amountToken}"`, toMajor(request.amount)),
      },
      linkSchema,
    )
    if (!link.link_url) throw new PaymentRefused('no link page')
    return { providerRef: linkId, url: link.link_url }
  },
  cancel: async (account, providerRef) => {
    if (linkPattern.test(providerRef)) {
      // Cashfree refuses to cancel a paid link, which the caller reads as paid.
      await callProvider(fetchImpl, `${baseFor(account.mode)}/links/${providerRef}/cancel`, { method: 'POST', headers: headersOf(account) }, linkSchema)
      return
    }
    if (!/^df_[0-9a-f]{32}$/.test(providerRef)) return
    const url = `${baseFor(account.mode)}/orders/${providerRef}`
    let order = await callProvider(fetchImpl, url, { headers: headersOf(account) }, statusSchema)
    if (order.order_status === 'ACTIVE') {
      order = await callProvider(fetchImpl, url, { method: 'PATCH', headers: { ...headersOf(account), 'content-type': 'application/json' }, body: JSON.stringify({ order_status: 'TERMINATED' }) }, statusSchema)
    }
    // Cashfree may leave it open while a payment on it is under way, and says so only in the status it answers.
    if (!closedStatuses.has(order.order_status)) throw new PaymentRefused('order not closed')
  },
  outcome: async (account, providerRef): Promise<PaymentOutcome> => {
    if (linkPattern.test(providerRef)) {
      const link = await callProvider(fetchImpl, `${baseFor(account.mode)}/links/${providerRef}`, { headers: headersOf(account) }, linkSchema)
      if (link.link_status === 'PAID' && link.link_amount_paid != null) {
        const amount = fromDecimalRounded(String(link.link_amount_paid), link.link_currency)
        return amount ? { state: 'captured', amount } : { state: 'pending' }
      }
      return link.link_status === 'EXPIRED' || link.link_status === 'CANCELLED' ? { state: 'failed' } : { state: 'pending' }
    }
    if (!/^df_[0-9a-f]{32}$/.test(providerRef)) return { state: 'failed' }
    const order = await callProvider(fetchImpl, `${baseFor(account.mode)}/orders/${providerRef}`, { headers: headersOf(account) }, statusSchema)
    if (order.order_status === 'PAID') {
      const amount = fromDecimalRounded(String(order.order_amount), order.order_currency)
      if (!amount) return { state: 'pending' }
      const paymentId = await paidPaymentId(fetchImpl, account, providerRef)
      return paymentId ? { state: 'captured', amount, paymentId } : { state: 'captured', amount }
    }
    return closedStatuses.has(order.order_status) ? { state: 'failed' } : { state: 'pending' }
  },
  // Our refund id is Cashfree's, so a second call with it is the same refund; the amount as its exact decimal.
  refund: async (account, linkOrOrder, request) => {
    // A link is paid through an order Cashfree makes for it; that order is the one refunded.
    const providerRef = linkPattern.test(linkOrOrder)
      ? (await callProvider(fetchImpl, `${baseFor(account.mode)}/links/${linkOrOrder}/orders`, { headers: headersOf(account) }, linkOrdersSchema)).find((o) => o.order_status === 'PAID')?.order_id
      : linkOrOrder
    if (!providerRef || !/^[A-Za-z0-9_-]{1,50}$/.test(providerRef)) throw new PaymentRefused('not our order')
    if (!linkPattern.test(linkOrOrder) && !/^df_[0-9a-f]{32}$/.test(providerRef)) throw new PaymentRefused('not our order')
    const reference = referenceOf(request.refundId)
    const amountToken = `df-amount-${request.refundId}`
    const refund = await callProvider(
      fetchImpl,
      `${baseFor(account.mode)}/orders/${providerRef}/refunds`,
      {
        method: 'POST',
        headers: { ...headersOf(account), 'content-type': 'application/json', 'x-idempotency-key': request.refundId },
        body: JSON.stringify({ refund_id: reference, refund_amount: amountToken }).replace(`"${amountToken}"`, toMajor(request.amount)),
      },
      z.object({ refund_status: z.string() }).loose(),
    )
    return { providerRef: reference, state: refund.refund_status === 'SUCCESS' ? 'done' : refund.refund_status === 'CANCELLED' ? 'failed' : 'pending' }
  },
  webhook: async (account, delivery) => {
    const secret = account.credentials['secretKey']
    const timestamp = delivery.headers.get('x-webhook-timestamp') ?? ''
    const signature = delivery.headers.get('x-webhook-signature') ?? ''
    if (!secret || !/^\d{10,13}$/.test(timestamp)) return { valid: false }
    const at = Number(timestamp) * (timestamp.length <= 10 ? 1000 : 1)
    if (Math.abs(delivery.now.getTime() - at) > toleranceMs) return { valid: false }
    if (!sameText(await hmacBase64(secret, timestamp + delivery.body), signature)) return { valid: false }
    let json: unknown
    try {
      json = JSON.parse(delivery.body)
    } catch {
      return { valid: false }
    }
    const event = eventSchema.safeParse(json)
    return { valid: true, providerRef: event.success ? (event.data.data.link_id ?? event.data.data.order?.order_id ?? null) : null }
  },
})
