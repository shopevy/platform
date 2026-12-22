import { z } from 'zod'
import { form, stripeClient, stripeId, stripeRequester, type StripeApi } from './api'
import { storeBillingStripe, type StoreBillingStripe, type SubscriptionPrice } from './subscriptions'

// Plan billing on the partner's own Stripe account (#1943; SAAS §7.5): the same calls as Shopevy's account (#329),
// made with the partner's key, plus its keys' check and Stripe Checkout for the first payment.

export const stripeKeysSchema = z.strictObject({
  secretKey: z.string().trim().regex(/^(sk|rk)_(live|test)_[A-Za-z0-9]{10,250}$/),
  webhookSecret: z.string().trim().regex(/^whsec_[A-Za-z0-9+/=]{10,200}$/),
})
export type StripePlanKeys = z.infer<typeof stripeKeysSchema>

/** "sk_live_••••AbCd": the kind, the mode and the last four, never the key. */
export const stripeKeyHintOf = (secretKey: string) => `${secretKey.slice(0, 8)}••••${secretKey.slice(-4)}`

const sessionSchema = z
  .object({
    id: stripeId('cs_live|cs_test'),
    mode: z.enum(['payment', 'setup', 'subscription']).nullish(),
    status: z.enum(['open', 'complete', 'expired']).nullish(),
    payment_status: z.string().nullish(),
    customer: z.string().nullish(),
    subscription: z.string().nullish(),
    setup_intent: z.string().nullish(),
    url: z.string().nullish(),
    metadata: z.record(z.string(), z.string()).nullish(),
  })
  .loose()
export type StripeCheckoutSession = z.infer<typeof sessionSchema>

const paymentMethodSchema = z
  .object({ id: stripeId('pm'), card: z.object({ brand: z.string(), last4: z.string().regex(/^[0-9]{4}$/), exp_month: z.number().int(), exp_year: z.number().int() }).nullish() })
  .loose()
export type StripePaymentMethod = z.infer<typeof paymentMethodSchema>

const defaultMethodSchema = z.object({ default_payment_method: z.string().nullish() }).loose()

const setupIntentSchema = z.object({ id: stripeId('seti'), status: z.string(), customer: z.string().nullish(), payment_method: z.string().nullish() }).loose()
export type StripeSetupIntent = z.infer<typeof setupIntentSchema>

/** Stripe's hosted pages: Checkout and its own domains, over https only. */
export const isStripeUrl = (url: string): boolean => /^https:\/\/([a-z0-9-]+\.)*stripe\.com\//.test(url)

export interface CheckoutInput {
  customer: string
  price: SubscriptionPrice
  metadata: Record<string, string>
  /** The subscription's trial runs until then and nothing is charged before; Stripe refuses one under 48 hours away. */
  trialEnd?: Date | null
  successUrl: string
  cancelUrl: string
}

export interface StripePlanApi extends StripeApi, StoreBillingStripe {
  /** One read with the key before it is saved; throws StripeRefused for a key Stripe refuses. */
  verify: () => Promise<void>
  createCheckout: (input: CheckoutInput, idempotencyKey: string) => Promise<StripeCheckoutSession>
  checkoutSession: (sessionId: string) => Promise<StripeCheckoutSession>
  /** The card the subscription charges, as brand, last four and expiry; null when it has none. */
  subscriptionCard: (subscriptionId: string) => Promise<StripePaymentMethod['card'] | null>
  /** Checkout in setup mode: a card saved on the customer, nothing charged (#1949). */
  createCardSetup: (input: CardSetupInput, idempotencyKey: string) => Promise<StripeCheckoutSession>
  setupIntent: (setupIntentId: string) => Promise<StripeSetupIntent>
  /** The subscription renews on this card from now on; `changed` is false when it already did. */
  setSubscriptionCard: (subscriptionId: string, paymentMethodId: string) => Promise<{ card: StripePaymentMethod['card'] | null; changed: boolean }>
}

export interface CardSetupInput {
  customer: string
  metadata: Record<string, string>
  successUrl: string
  cancelUrl: string
}

export type StripePlanBilling = (secretKey: string) => StripePlanApi

export const stripePlanBilling =
  ({ fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): StripePlanBilling =>
  (secretKey) => {
    const call = stripeRequester({ secretKey, fetchImpl })
    return {
      ...stripeClient({ secretKey, fetchImpl }),
      ...storeBillingStripe({ secretKey, fetchImpl }),
      verify: async () => {
        await call(z.unknown(), 'GET', '/customers?limit=1')
      },
      createCheckout: ({ customer, price, metadata, trialEnd, successUrl, cancelUrl }, idempotencyKey) =>
        call(sessionSchema, 'POST', '/checkout/sessions', {
          body: form({
            mode: 'subscription',
            customer,
            'line_items[0][price_data][product]': price.product,
            'line_items[0][price_data][currency]': price.currency.toLowerCase(),
            'line_items[0][price_data][unit_amount]': String(price.amount),
            'line_items[0][price_data][recurring][interval]': price.interval,
            'line_items[0][quantity]': '1',
            success_url: successUrl,
            cancel_url: cancelUrl,
            metadata,
            'subscription_data[trial_end]': trialEnd ? String(Math.floor(trialEnd.getTime() / 1000)) : undefined,
            // The subscription carries the same, which renewals and the scheduled change are read by (dunning.ts).
            ...Object.fromEntries(Object.entries(metadata).map(([k, v]) => [`subscription_data[metadata][${k}]`, v])),
          }),
          idempotencyKey,
        }),
      checkoutSession: (sessionId) => call(sessionSchema, 'GET', `/checkout/sessions/${encodeURIComponent(sessionId)}`),
      createCardSetup: ({ customer, metadata, successUrl, cancelUrl }, idempotencyKey) =>
        call(sessionSchema, 'POST', '/checkout/sessions', {
          body: form({ mode: 'setup', customer, 'payment_method_types[0]': 'card', success_url: successUrl, cancel_url: cancelUrl, metadata }),
          idempotencyKey,
        }),
      setupIntent: (setupIntentId) => call(setupIntentSchema, 'GET', `/setup_intents/${encodeURIComponent(setupIntentId)}`),
      setSubscriptionCard: async (subscriptionId, paymentMethodId) => {
        const path = `/subscriptions/${encodeURIComponent(subscriptionId)}`
        const changed = (await call(defaultMethodSchema, 'GET', path)).default_payment_method !== paymentMethodId
        if (changed) await call(defaultMethodSchema, 'POST', path, { body: form({ default_payment_method: paymentMethodId }) })
        return { card: (await call(paymentMethodSchema, 'GET', `/payment_methods/${encodeURIComponent(paymentMethodId)}`)).card ?? null, changed }
      },
      subscriptionCard: async (subscriptionId) => {
        const s = await call(defaultMethodSchema, 'GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`)
        if (!s.default_payment_method) return null
        return (await call(paymentMethodSchema, 'GET', `/payment_methods/${encodeURIComponent(s.default_payment_method)}`)).card ?? null
      },
    }
  }
