import { z } from 'zod'
import { PaymentRefused, PaymentUnavailable, type PaymentGateway, type PaymentMode, type PaymentOutcome } from '#core/payments'
import { stripeTimeoutMs } from './api'

// A shopper's card payment on the merchant's connected Stripe account (THIRD-PARTY-ACCESS §3.1): a PaymentIntent made
// with the platform's key in the checkout's mode, confirmed in the browser by Stripe's own field, and read back here.

const apiBase = 'https://api.stripe.com/v1'

export interface StripeKeys {
  secretKey: string
  publishableKey: string
}

const intentSchema = z
  .object({
    id: z.string().regex(/^pi_[A-Za-z0-9]+$/),
    status: z.string(),
    amount: z.number().int().nonnegative(),
    amount_received: z.number().int().nonnegative().nullish(),
    currency: z.string(),
    client_secret: z.string().nullish(),
  })
  .loose()

const sessionPattern = /^cs_(test|live)_[A-Za-z0-9]+$/
const sessionSchema = z
  .object({
    id: z.string().regex(sessionPattern),
    url: z.string().url().nullish(),
    status: z.string().nullish(),
    payment_status: z.string(),
    amount_total: z.number().int().nonnegative().nullish(),
    currency: z.string().nullish(),
    payment_intent: z.string().regex(/^pi_[A-Za-z0-9]+$/).nullish(),
  })
  .loose()
const refundSchema = z.object({ id: z.string().regex(/^re_[A-Za-z0-9]+$/), status: z.string() }).loose()
const customerSchema = z.object({ id: z.string().regex(/^cus_[A-Za-z0-9]+$/) }).loose()
const customersSchema = z.object({ data: z.array(customerSchema) }).loose()
const ephemeralKeySchema = z.object({ secret: z.string().min(1) }).loose()

export const stripePayments = ({ keys, fetchImpl = fetch }: { keys: Partial<Record<PaymentMode, StripeKeys>>; fetchImpl?: typeof fetch }): PaymentGateway => {
  const call = async <S extends z.ZodType = typeof intentSchema>(mode: PaymentMode, accountId: string, method: 'GET' | 'POST', path: string, opts: { body?: URLSearchParams; idempotencyKey?: string; version?: string } = {}, schema?: S) => {
    const key = keys[mode]
    if (!key) throw new PaymentUnavailable(`no ${mode} key`)
    let response: Response
    try {
      response = await fetchImpl(`${apiBase}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${key.secretKey}`,
          'stripe-account': accountId,
          ...(opts.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
          ...(opts.idempotencyKey ? { 'idempotency-key': opts.idempotencyKey } : {}),
          ...(opts.version ? { 'stripe-version': opts.version } : {}),
        },
        ...(opts.body ? { body: opts.body.toString() } : {}),
        signal: AbortSignal.timeout(stripeTimeoutMs),
      })
    } catch {
      throw new PaymentUnavailable('no answer')
    }
    if (response.status >= 500 || response.status === 429) throw new PaymentUnavailable(`answered ${response.status}`)
    // The connected account was disconnected or never granted this mode.
    if (response.status === 401 || response.status === 403) throw new PaymentRefused(`answered ${response.status}`)
    const json: unknown = await response.json().catch(() => null)
    if (!response.ok) throw new PaymentRefused(`answered ${response.status}`)
    const parsed = (schema ?? intentSchema).safeParse(json)
    if (!parsed.success) throw new PaymentUnavailable('answered in a shape we do not read')
    return { intent: parsed.data as z.infer<S>, key }
  }

  const accountOf = (externalAccountId: string | null) => {
    if (!externalAccountId) throw new PaymentRefused('no connected account')
    return externalAccountId
  }

  /** The shopper's Customer on the merchant's account, found by our id in its metadata or made; nothing else of theirs is sent. */
  const customerOf = async (mode: PaymentMode, accountId: string, shopperId: string): Promise<string> => {
    const query = new URLSearchParams({ query: `metadata['df_customer_id']:'${shopperId}'`, limit: '1' })
    const { intent: found } = await call(mode, accountId, 'GET', `/customers/search?${query.toString()}`, {}, customersSchema)
    if (found.data[0]) return found.data[0].id
    // The key keeps two quick payments from making two Customers while Stripe's search catches up.
    const body = new URLSearchParams({ 'metadata[df_customer_id]': shopperId })
    const { intent: made } = await call(mode, accountId, 'POST', '/customers', { body, idempotencyKey: `df-customer:${shopperId}` }, customerSchema)
    return made.id
  }

  return {
    available: (mode) => keys[mode] !== undefined,
    start: async (account, request) => {
      const accountId = accountOf(account.externalAccountId)
      const { shopperId, stripeApiVersion } = request.app ?? { shopperId: null, stripeApiVersion: null }
      const saved = shopperId && stripeApiVersion && /^[0-9a-f-]{36}$/.test(shopperId) ? { shopperId, version: stripeApiVersion } : null
      const customerId = saved ? await customerOf(account.mode, accountId, saved.shopperId) : null
      const ephemeral =
        saved && customerId
          ? (await call(account.mode, accountId, 'POST', '/ephemeral_keys', { body: new URLSearchParams({ customer: customerId }), idempotencyKey: `df-ephemeral-key:${request.attemptId}`, version: saved.version }, ephemeralKeySchema)).intent.secret
          : null
      const body = new URLSearchParams({
        amount: request.amount.amount.toString(),
        currency: request.amount.currency.toLowerCase(),
        'automatic_payment_methods[enabled]': 'true',
        'metadata[df_order_id]': request.orderId,
        'metadata[df_payment_id]': request.attemptId,
      })
      if (request.customer.email) body.set('receipt_email', request.customer.email)
      if (customerId) body.set('customer', customerId)
      const { intent, key } = await call(account.mode, accountId, 'POST', '/payment_intents', { body, idempotencyKey: `df-payment:${request.attemptId}` }, intentSchema)
      if (!intent.client_secret) throw new PaymentUnavailable('no client secret')
      return { providerRef: intent.id, publicKey: key.publishableKey, accountId, clientSecret: intent.client_secret, sessionId: null, redirectUrl: null, ...(customerId && ephemeral ? { customerId, ephemeralKeySecret: ephemeral } : {}) }
    },
    // A Checkout Session on the connected account: Stripe's own page, which can't be opened before 30 minutes or after 24 hours.
    link: async (account, request) => {
      const accountId = accountOf(account.externalAccountId)
      const body = new URLSearchParams({
        mode: 'payment',
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': request.amount.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': request.amount.amount.toString(),
        'line_items[0][price_data][product_data][name]': request.title,
        success_url: request.returnUrl,
        cancel_url: request.returnUrl,
        expires_at: Math.floor(request.expiresAt.getTime() / 1000).toString(),
        client_reference_id: request.orderId,
        'metadata[df_order_id]': request.orderId,
        'metadata[df_payment_id]': request.attemptId,
        'payment_intent_data[metadata][df_order_id]': request.orderId,
        'payment_intent_data[metadata][df_payment_id]': request.attemptId,
      })
      if (request.customer.email) body.set('customer_email', request.customer.email)
      const { intent: session } = await call(account.mode, accountId, 'POST', '/checkout/sessions', { body, idempotencyKey: `df-payment:${request.attemptId}` }, sessionSchema)
      if (!session.url) throw new PaymentUnavailable('no checkout page')
      return { providerRef: session.id, url: session.url }
    },
    cancel: async (account, providerRef) => {
      if (sessionPattern.test(providerRef)) {
        // Stripe refuses to expire a completed session (400), which the caller reads as paid.
        await call(account.mode, accountOf(account.externalAccountId), 'POST', `/checkout/sessions/${providerRef}/expire`, { body: new URLSearchParams(), idempotencyKey: `df-cancel:${providerRef}` }, sessionSchema)
        return
      }
      if (!/^pi_[A-Za-z0-9]+$/.test(providerRef)) return
      // Stripe refuses to cancel a succeeded intent (400), which the caller reads as paid.
      await call(account.mode, accountOf(account.externalAccountId), 'POST', `/payment_intents/${providerRef}/cancel`, { body: new URLSearchParams(), idempotencyKey: `df-cancel:${providerRef}` })
    },
    outcome: async (account, providerRef): Promise<PaymentOutcome> => {
      if (sessionPattern.test(providerRef)) {
        const { intent: session } = await call(account.mode, accountOf(account.externalAccountId), 'GET', `/checkout/sessions/${providerRef}`, {}, sessionSchema)
        if (session.payment_status === 'paid' && session.amount_total != null && session.currency) {
          const amount = { amount: BigInt(session.amount_total), currency: session.currency.toUpperCase() }
          return session.payment_intent ? { state: 'captured', amount, paymentId: session.payment_intent } : { state: 'captured', amount }
        }
        return session.status === 'expired' ? { state: 'failed' } : { state: 'pending' }
      }
      if (!/^pi_[A-Za-z0-9]+$/.test(providerRef)) return { state: 'failed' }
      const { intent } = await call(account.mode, accountOf(account.externalAccountId), 'GET', `/payment_intents/${providerRef}`, {}, intentSchema)
      if (intent.status === 'succeeded') return { state: 'captured', amount: { amount: BigInt(intent.amount_received ?? intent.amount), currency: intent.currency.toUpperCase() } }
      // A declined card leaves the intent waiting for another, which the shopper may still give.
      return intent.status === 'canceled' ? { state: 'failed' } : { state: 'pending' }
    },
    refund: async (account, providerRef, request) => {
      const intentId = sessionPattern.test(providerRef)
        ? (await call(account.mode, accountOf(account.externalAccountId), 'GET', `/checkout/sessions/${providerRef}`, {}, sessionSchema)).intent.payment_intent
        : providerRef
      if (!intentId || !/^pi_[A-Za-z0-9]+$/.test(intentId)) throw new PaymentRefused('not a payment intent')
      const body = new URLSearchParams({ payment_intent: intentId, amount: request.amount.amount.toString(), 'metadata[df_refund_id]': request.refundId })
      const { intent: refund } = await call(account.mode, accountOf(account.externalAccountId), 'POST', '/refunds', { body, idempotencyKey: `df-refund:${request.refundId}` }, refundSchema)
      // succeeded, or pending / requires_action until the bank answers; failed and canceled never reach the shopper.
      return { providerRef: refund.id, state: refund.status === 'succeeded' ? 'done' : refund.status === 'failed' || refund.status === 'canceled' ? 'failed' : 'pending' }
    },
  }
}
