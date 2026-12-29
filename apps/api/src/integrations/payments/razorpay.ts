import { z } from 'zod'
import { PaymentRefused, type GatewayAccount, type PaymentGateway, type PaymentOutcome } from '#core/payments'
import { attemptOf, callProvider, hmacHex, referenceOf, sameText } from './http'

// Razorpay on the merchant's own keys (THIRD-PARTY-ACCESS §3.1): an Order made for the amount, opened by Razorpay's
// checkout with the key id, and read back by its payments. Webhooks are signed with the secret the merchant sets there.

const apiBase = 'https://api.razorpay.com/v1'

const keysOf = (account: GatewayAccount) => {
  const keyId = account.credentials['keyId']
  const keySecret = account.credentials['keySecret']
  if (!keyId || !keySecret) throw new PaymentRefused('keys missing')
  return { keyId, authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}` }
}

const orderSchema = z.object({ id: z.string().regex(/^order_[A-Za-z0-9]+$/) }).loose()
const refundSchema = z.object({ id: z.string(), status: z.string(), notes: z.record(z.string(), z.unknown()).or(z.array(z.unknown())).nullish() }).loose()
const refundsSchema = z.object({ items: z.array(refundSchema) }).loose()
const paymentsSchema = z.object({ items: z.array(z.object({ id: z.string(), status: z.string(), amount: z.number().int().nonnegative(), currency: z.string() }).loose()) }).loose()
const eventSchema = z
  .object({
    event: z.string(),
    created_at: z.number().int().optional(),
    payload: z
      .object({
        order: z.object({ entity: z.object({ id: z.string(), receipt: z.string().nullish() }).loose() }).loose().optional(),
        payment: z.object({ entity: z.object({ order_id: z.string().nullish(), notes: z.unknown().optional() }).loose() }).loose().optional(),
        payment_link: z.object({ entity: z.object({ id: z.string() }).loose() }).loose().optional(),
      })
      .loose(),
  })
  .loose()

// A Payment Link (docs/api/AGENTS.md §4): Razorpay's own page, which makes an order of its own once the customer pays there.
const linkPattern = /^plink_[A-Za-z0-9]+$/
const linkSchema = z.object({ id: z.string().regex(linkPattern), short_url: z.string().url().nullish(), status: z.string(), order_id: z.string().regex(/^order_[A-Za-z0-9]+$/).nullish() }).loose()
const closedLink = (status: string) => status === 'expired' || status === 'cancelled'

/** The order behind our reference: a link's own once paid, else the order we made. */
const orderBehind = async (fetchImpl: typeof fetch, authorization: string, providerRef: string): Promise<{ orderId: string | null; closed: boolean }> => {
  if (!linkPattern.test(providerRef)) return { orderId: providerRef, closed: false }
  const link = await callProvider(fetchImpl, `${apiBase}/payment_links/${providerRef}`, { headers: { authorization } }, linkSchema)
  return { orderId: link.order_id ?? null, closed: closedLink(link.status) }
}

const notedSchema = z.object({ df_payment_id: z.uuid() }).loose()

// Razorpay retries a webhook for up to a day; anything older is a replay, answered and ignored.
const webhookWindowSeconds = 2 * 86_400

export const razorpay = ({ fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): PaymentGateway => ({
  available: () => true,
  verify: async (account) => {
    const { authorization } = keysOf(account)
    await callProvider(fetchImpl, `${apiBase}/orders?count=1`, { headers: { authorization } }, z.unknown())
  },
  start: async (account, request) => {
    const { keyId, authorization } = keysOf(account)
    const order = await callProvider(
      fetchImpl,
      `${apiBase}/orders`,
      {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify({ amount: Number(request.amount.amount), currency: request.amount.currency, receipt: referenceOf(request.attemptId), notes: { df_order_id: request.orderId, df_payment_id: request.attemptId } }),
      },
      orderSchema,
    )
    return { providerRef: order.id, publicKey: keyId, accountId: null, clientSecret: null, sessionId: null, redirectUrl: null }
  },
  link: async (account, request) => {
    const { authorization } = keysOf(account)
    const link = await callProvider(
      fetchImpl,
      `${apiBase}/payment_links`,
      {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify({
          amount: Number(request.amount.amount),
          currency: request.amount.currency,
          accept_partial: false,
          expire_by: Math.floor(request.expiresAt.getTime() / 1000),
          reference_id: referenceOf(request.attemptId),
          description: request.title,
          ...(request.customer.email || request.customer.phone ? { customer: { ...(request.customer.email ? { email: request.customer.email } : {}), ...(request.customer.phone ? { contact: request.customer.phone } : {}) } } : {}),
          notify: { sms: false, email: false },
          reminder_enable: false,
          notes: { df_order_id: request.orderId, df_payment_id: request.attemptId },
          callback_url: request.returnUrl,
          callback_method: 'get',
        }),
      },
      linkSchema,
    )
    if (!link.short_url) throw new PaymentRefused('no link page')
    return { providerRef: link.id, url: link.short_url }
  },
  cancel: async (account, providerRef) => {
    if (!linkPattern.test(providerRef)) return
    const { authorization } = keysOf(account)
    // Razorpay refuses to cancel a paid link (400), which the caller reads as paid.
    await callProvider(fetchImpl, `${apiBase}/payment_links/${providerRef}/cancel`, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: '{}' }, linkSchema)
  },
  outcome: async (account, providerRef): Promise<PaymentOutcome> => {
    if (!/^(order|plink)_[A-Za-z0-9]+$/.test(providerRef)) return { state: 'failed' }
    const { authorization } = keysOf(account)
    const { orderId, closed } = await orderBehind(fetchImpl, authorization, providerRef)
    if (!orderId) return closed ? { state: 'failed' } : { state: 'pending' }
    const { items } = await callProvider(fetchImpl, `${apiBase}/orders/${orderId}/payments`, { headers: { authorization } }, paymentsSchema)
    const captured = items.find((p) => p.status === 'captured')
    if (captured) return { state: 'captured', amount: { amount: BigInt(captured.amount), currency: captured.currency.toUpperCase() }, paymentId: captured.id }
    // An account without automatic capture leaves the payment authorised: capture it, as the shopper has paid.
    const authorised = items.find((p) => p.status === 'authorized')
    if (authorised) {
      const done = await callProvider(
        fetchImpl,
        `${apiBase}/payments/${encodeURIComponent(authorised.id)}/capture`,
        { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify({ amount: authorised.amount, currency: authorised.currency }) },
        z.object({ status: z.string(), amount: z.number().int(), currency: z.string() }).loose(),
      )
      if (done.status === 'captured') return { state: 'captured', amount: { amount: BigInt(done.amount), currency: done.currency.toUpperCase() }, paymentId: authorised.id }
    }
    // A failed attempt leaves the order open for another in Razorpay's checkout; a link closed unpaid is over.
    return closed ? { state: 'failed' } : { state: 'pending' }
  },
  // The order's captured payment gives the money back; Razorpay answers processed, pending (most) or failed. Its receipt
  // isn't an idempotency key, so a refund already made with our id (a retry after a timeout) is read back, not made again.
  refund: async (account, providerRef, request) => {
    if (!/^(order|plink)_[A-Za-z0-9]+$/.test(providerRef)) throw new PaymentRefused('not an order')
    const { authorization } = keysOf(account)
    const { orderId } = await orderBehind(fetchImpl, authorization, providerRef)
    if (!orderId) throw new PaymentRefused('nothing captured')
    const { items } = await callProvider(fetchImpl, `${apiBase}/orders/${orderId}/payments`, { headers: { authorization } }, paymentsSchema)
    const paid = items.find((p) => p.status === 'captured' || p.status === 'refunded')
    if (!paid) throw new PaymentRefused('nothing captured')
    const made = await callProvider(fetchImpl, `${apiBase}/payments/${encodeURIComponent(paid.id)}/refunds?count=100`, { headers: { authorization } }, refundsSchema)
    const refund = made.items.find((r) => !Array.isArray(r.notes) && r.notes?.['df_refund_id'] === request.refundId) ?? await callProvider(
      fetchImpl,
      `${apiBase}/payments/${encodeURIComponent(paid.id)}/refund`,
      { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify({ amount: Number(request.amount.amount), receipt: referenceOf(request.refundId), notes: { df_refund_id: request.refundId } }) },
      refundSchema,
    )
    return { providerRef: refund.id, state: refund.status === 'processed' ? 'done' : refund.status === 'failed' ? 'failed' : 'pending' }
  },
  webhook: async (account, delivery) => {
    const secret = account.credentials['webhookSecret']
    const signature = delivery.headers.get('x-razorpay-signature') ?? ''
    if (!secret || !sameText(await hmacHex(secret, delivery.body), signature)) return { valid: false }
    let json: unknown
    try {
      json = JSON.parse(delivery.body)
    } catch {
      return { valid: false }
    }
    const event = eventSchema.safeParse(json)
    if (!event.success) return { valid: true, providerRef: null }
    const age = event.data.created_at === undefined ? null : delivery.now.getTime() / 1000 - event.data.created_at
    if (age !== null && (age > webhookWindowSeconds || age < -300)) return { valid: true, providerRef: null }
    const { payload } = event.data
    const providerRef = payload.payment_link?.entity.id ?? payload.order?.entity.id ?? payload.payment?.entity.order_id ?? null
    // A link's payment is on an order Razorpay made, which we never saw: it carries our receipt, and the payment our notes.
    const noted = notedSchema.safeParse(payload.payment?.entity.notes)
    const attemptId = attemptOf(payload.order?.entity.receipt) ?? (noted.success ? noted.data.df_payment_id : null)
    return { valid: true, providerRef, ...(attemptId ? { attemptId } : {}) }
  },
})
