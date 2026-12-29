import { z } from 'zod'
import { PaymentRefused, type GatewayAccount, type PaymentGateway, type PaymentMode, type PaymentOutcome } from '#core/payments'
import { callProvider, referenceOf, sameText, sha256Hex } from './http'

// PhonePe on its current PG API only (THIRD-PARTY-ACCESS §3.1, decided on #309): a token, a payment page the shopper is
// sent to, its status read back; webhooks carry the SHA-256 of the merchant's username and password.

const hosts = {
  live: { auth: 'https://api.phonepe.com/apis/identity-manager', pg: 'https://api.phonepe.com/apis/pg' },
  test: { auth: 'https://api-preprod.phonepe.com/apis/pg-sandbox', pg: 'https://api-preprod.phonepe.com/apis/pg-sandbox' },
} as const satisfies Record<PaymentMode, { auth: string; pg: string }>
// How long the shopper has on PhonePe's page, in seconds: 20 minutes, less where the order is due sooner; PhonePe takes 300 at the least.
const expireAfterOf = (payWithinSeconds: number) => Math.max(300, Math.min(1200, payWithinSeconds))

const tokenSchema = z.object({ access_token: z.string().min(1) }).loose()
const payment = z.object({ orderId: z.string(), redirectUrl: z.string().url() }).loose()
const sdkOrder = z.object({ orderId: z.string().min(1), token: z.string().min(1) }).loose()
const statusSchema = z.object({ state: z.string(), amount: z.number().int().nonnegative() }).loose()
const eventSchema = z.object({ payload: z.object({ merchantOrderId: z.string() }).loose() }).loose()

export const phonepe = ({ fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): PaymentGateway => {
  const token = async (account: GatewayAccount) => {
    const { clientId, clientSecret, clientVersion } = account.credentials
    if (!clientId || !clientSecret || !clientVersion) throw new PaymentRefused('keys missing')
    const body = new URLSearchParams({ client_id: clientId, client_version: clientVersion, client_secret: clientSecret, grant_type: 'client_credentials' })
    const answer = await callProvider(fetchImpl, `${hosts[account.mode].auth}/v1/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() }, tokenSchema)
    return `O-Bearer ${answer.access_token}`
  }

  const gateway: PaymentGateway = {
    available: () => true,
    verify: async (account) => {
      await token(account)
    },
    start: async (account, request) => {
      // PhonePe takes rupees only; another currency is a set-up the store can't use here.
      if (request.amount.currency !== 'INR') throw new PaymentRefused('INR only')
      const reference = referenceOf(request.attemptId)
      if (request.app) {
        // The app's SDK takes an order token, not a page; a store that hasn't saved its merchant id can't pay this way.
        const merchantId = account.credentials['merchantId']
        if (!merchantId) throw new PaymentRefused('merchant id missing')
        const order = await callProvider(
          fetchImpl,
          `${hosts[account.mode].pg}/payments/v2/sdk/order`,
          {
            method: 'POST',
            headers: { authorization: await token(account), 'content-type': 'application/json' },
            body: JSON.stringify({ merchantOrderId: reference, amount: Number(request.amount.amount), expireAfter: expireAfterOf(request.payWithinSeconds), metaInfo: { udf1: request.orderId }, paymentFlow: { type: 'PG' } }),
          },
          sdkOrder,
        )
        return { providerRef: reference, publicKey: merchantId, accountId: null, clientSecret: null, sessionId: null, redirectUrl: null, providerOrderId: order.orderId, token: order.token }
      }
      const started = await callProvider(
        fetchImpl,
        `${hosts[account.mode].pg}/checkout/v2/pay`,
        {
          method: 'POST',
          headers: { authorization: await token(account), 'content-type': 'application/json' },
          body: JSON.stringify({
            merchantOrderId: reference,
            amount: Number(request.amount.amount),
            expireAfter: expireAfterOf(request.payWithinSeconds),
            metaInfo: { udf1: request.orderId },
            paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: request.returnUrl } },
          }),
        },
        payment,
      )
      return { providerRef: reference, publicKey: null, accountId: null, clientSecret: null, sessionId: null, redirectUrl: started.redirectUrl }
    },
    outcome: async (account, providerRef): Promise<PaymentOutcome> => {
      if (!/^df_[0-9a-f]{32}$/.test(providerRef)) return { state: 'failed' }
      const status = await callProvider(fetchImpl, `${hosts[account.mode].pg}/checkout/v2/order/${providerRef}/status`, { headers: { authorization: await token(account) } }, statusSchema)
      if (status.state === 'COMPLETED') return { state: 'captured', amount: { amount: BigInt(status.amount), currency: 'INR' } }
      return status.state === 'FAILED' ? { state: 'failed' } : { state: 'pending' }
    },
    refund: async (account, providerRef, request) => {
      if (!/^df_[0-9a-f]{32}$/.test(providerRef)) throw new PaymentRefused('not our order')
      if (request.amount.currency !== 'INR') throw new PaymentRefused('INR only')
      const reference = referenceOf(request.refundId)
      const refund = await callProvider(
        fetchImpl,
        `${hosts[account.mode].pg}/payments/v2/refund`,
        {
          method: 'POST',
          headers: { authorization: await token(account), 'content-type': 'application/json' },
          body: JSON.stringify({ merchantRefundId: reference, originalMerchantOrderId: providerRef, amount: Number(request.amount.amount) }),
        },
        z.object({ state: z.string() }).loose(),
      )
      return { providerRef: reference, state: refund.state === 'COMPLETED' ? 'done' : refund.state === 'FAILED' ? 'failed' : 'pending' }
    },
    webhook: async (account, delivery) => {
      const { webhookUsername, webhookPassword } = account.credentials
      if (!webhookUsername || !webhookPassword) return { valid: false }
      const sent = (delivery.headers.get('authorization') ?? '').replace(/^SHA256\s*/i, '').toLowerCase()
      if (!sameText(await sha256Hex(`${webhookUsername}:${webhookPassword}`), sent)) return { valid: false }
      let json: unknown
      try {
        json = JSON.parse(delivery.body)
      } catch {
        return { valid: false }
      }
      const event = eventSchema.safeParse(json)
      return { valid: true, providerRef: event.success ? event.data.payload.merchantOrderId : null }
    },
  }
  // PhonePe's own page, as the storefront's; it closes after `expireAfter`, well before the order is due (docs/api/AGENTS.md §4).
  gateway.link = async (account, { attemptId, orderId, amount, customer, returnUrl, payWithinSeconds }) => {
    const started = await gateway.start(account, { attemptId, orderId, amount, customer, returnUrl, payWithinSeconds })
    if (!started.redirectUrl) throw new PaymentRefused('no payment page')
    return { providerRef: started.providerRef, url: started.redirectUrl }
  }
  return gateway
}
