import type { Money } from './money'

// The one contract every card provider's adapter keeps (THIRD-PARTY-ACCESS §3.1; PLATFORM-PROMPT §5.4 Payments): the
// merchant's own account, a payment started for a placed order, and its outcome read back from the provider.

export const cardProviders = ['stripe', 'paypal', 'razorpay', 'cashfree', 'phonepe'] as const
export type CardProvider = (typeof cardProviders)[number]
export const isCardProvider = (p: string): p is CardProvider => cardProviders.some((c) => c === p)

/** An order's: test on a preview storefront, live elsewhere (storefront ARCHITECTURE §4.1); an account's: its keys' own (PREVIEW §5 step 6). */
export type PaymentMode = 'test' | 'live'

/**
 * The merchant's account as an adapter acts with it: Stripe's connected id, or the store's pasted keys opened for the call
 * (the webhook's secret among them as `webhookSecret`).
 */
export interface GatewayAccount {
  mode: PaymentMode
  externalAccountId: string | null
  credentials: Readonly<Record<string, string>>
}

export interface PaymentRequest {
  /** Our payment row's id: the provider's idempotency key and its reference to us. */
  attemptId: string
  orderId: string
  amount: Money
  customer: { email: string | null; phone: string | null }
  /** Where a provider that takes the shopper away sends them back. */
  returnUrl: string
  /** How long until the order is let go unpaid: a provider's page closes by then where it can (THIRD-PARTY-ACCESS §3.1). */
  payWithinSeconds: number
  /** Set when the shop app pays with the provider's native sheet (mobile-app/shop/ARCHITECTURE §4). */
  app?: AppPayment
}

export interface AppPayment {
  /** PayPal: where the approval page sends the shopper back to the app, and where it sends a shopper who backed out. */
  returnUrl: string
  cancelUrl: string
  /** Stripe: the signed-in shopper's customer id in this store; null for a guest. */
  shopperId: string | null
  /** Stripe: the API version the app's SDK speaks, which an ephemeral key must be made for; null skips saved cards. */
  stripeApiVersion: string | null
}

/** What the storefront or the app needs to take the payment; which parts are set depends on the provider. */
export interface PaymentStart {
  /** The provider's own id for this payment, read back by `outcome`. */
  providerRef: string
  publicKey: string | null
  /** Stripe: the connected account the card field acts on. */
  accountId: string | null
  /** Stripe: the PaymentIntent's client secret. */
  clientSecret: string | null
  /** Cashfree: the payment session. */
  sessionId: string | null
  /** PhonePe: the page the shopper pays on; PayPal, for the app: its approval page. */
  redirectUrl: string | null
  /** Stripe, for the app: the shopper's Customer on the connected account and its short-lived ephemeral key's secret. */
  customerId?: string | null
  ephemeralKeySecret?: string | null
  /** PhonePe, for the app: its own order id and the order token its SDK takes; `publicKey` is then the merchant id. */
  providerOrderId?: string | null
  token?: string | null
  /** A payment link's page on the provider's site (`PaymentGateway.link`); null or absent for every other start. */
  paymentUrl?: string | null
  /** What the attempt is for and in which mode (the checkout fills both): Razorpay's amount and currency, Cashfree's environment. */
  amount?: Money
  mode?: PaymentMode
  /** The time left to pay (the checkout fills it), which Razorpay's window is opened with. */
  payWithinSeconds?: number
}

/** `paymentId`: the provider's own id for the captured payment, where its adapter reads one (#1858). */
export type PaymentOutcome = { state: 'captured'; amount: Money; paymentId?: string } | { state: 'pending' } | { state: 'failed' }

/** Money going back to the shopper on a payment: our refund's id is the provider's idempotency key and reference. */
export interface RefundRequest {
  refundId: string
  amount: Money
}

/** The provider's refund and where it stands: most stay pending until the bank answers (reading them again: open on #310). */
export interface RefundOutcome {
  providerRef: string
  state: 'done' | 'pending' | 'failed'
}

/** A webhook as it arrived on the store's own address (hooks/payments.ts), before anything trusts it. */
export interface WebhookDelivery {
  body: string
  headers: Headers
  now: Date
}

/** Not the provider's (refused 400), or the payment it is about (null for an event about none). */
/** `attemptId`: our own id for the payment, where the event carries it back, for one the provider's reference doesn't name. */
export type WebhookReading = { valid: false } | { valid: true; providerRef: string | null; attemptId?: string }

export interface PaymentGateway {
  /** Whether payments can be taken in this mode here: Stripe needs the platform's keys for it. */
  available: (mode: PaymentMode) => boolean
  /** Pasted keys tried once before they are saved; throws PaymentRefused for keys the provider refuses. */
  verify?: (account: GatewayAccount) => Promise<void>
  /** Checks a webhook's signature with the store's own secret; a webhook only says which payment to read back. */
  webhook?: (account: GatewayAccount, delivery: WebhookDelivery) => Promise<WebhookReading>
  start: (account: GatewayAccount, request: PaymentRequest) => Promise<PaymentStart>
  /**
   * A page on the provider's own site the customer pays on, closed at `expiresAt`, for an order an agent prepared
   * (docs/api/AGENTS.md §4): never charged here. `outcome`, `cancel` and `refund` take its `providerRef` as they take a payment's.
   */
  link?: (account: GatewayAccount, request: PaymentRequest & { title: string; expiresAt: Date }) => Promise<{ providerRef: string; url: string }>
  /** The payment as the provider has it now; a webhook only says when to look (saas/billing/webhook.ts does the same). */
  outcome: (account: GatewayAccount, providerRef: string) => Promise<PaymentOutcome>
  /** Closes an attempt so it can't be paid any more; does nothing to one already closed, and throws PaymentRefused for one paid or still being paid. */
  cancel?: (account: GatewayAccount, providerRef: string) => Promise<void>
  /** Gives part or all of a captured payment back; the same refund id twice is one refund. */
  refund: (account: GatewayAccount, providerRef: string, request: RefundRequest) => Promise<RefundOutcome>
}

export type PaymentGateways = Partial<Record<CardProvider, PaymentGateway>>

/** No answer in time, throttled, or the provider failed itself: the shopper tries again. */
export class PaymentUnavailable extends Error {
  override name = 'PaymentUnavailable'
}

/** The provider takes no payment without the shopper's mobile number (Cashfree): checkout asks for one. */
export class PaymentNeedsPhone extends Error {
  override name = 'PaymentNeedsPhone'
}

/** The provider refused the merchant's account or keys: Payment setup needs fixing, not the cart. */
export class PaymentRefused extends Error {
  override name = 'PaymentRefused'
}

export const paymentTimeoutMs = 10_000

/** Connect OAuth (Stripe Connect Standard): the merchant approves on the provider, which returns to the hooks host. */
export interface OAuthConnect {
  authorizeUrl: (state: string) => string
  /** The approved account's id. */
  exchange: (code: string) => Promise<{ accountId: string; livemode: boolean }>
  /** Ends the platform's access, as Disconnect asks. */
  deauthorize: (accountId: string) => Promise<void>
}
