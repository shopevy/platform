import type { SecretBox } from '#auth/secretBox'
import { isCardProvider, type GatewayAccount, type PaymentMode } from '#core/payments'
import type { GatewayAccountRow } from '#db/scoped/payments'

// The first release's seven ways to pay (FIRST-RELEASE §1; THIRD-PARTY-ACCESS §3.1), by region.

export const paymentProviders = ['stripe', 'paypal', 'razorpay', 'cashfree', 'phonepe', 'cod', 'bank_transfer'] as const
export type PaymentProvider = (typeof paymentProviders)[number]
export const isPaymentProvider = (p: string): p is PaymentProvider => paymentProviders.some((q) => q === p)

/** Paid later, so the order is accepted and holds its stock when placed (decided 2026-10-05 on #284). */
const manualProviders = ['cod', 'bank_transfer'] as const
export type ManualProvider = (typeof manualProviders)[number]
export const isManual = (p: string): p is ManualProvider => manualProviders.some((m) => m === p)

/** Who may take payment where (FIRST-RELEASE §1): India's and the US's providers, and Stripe in the UAE (decided 2026-12-29). */
const byCountry: Readonly<Record<string, readonly PaymentProvider[]>> = {
  IN: ['razorpay', 'cashfree', 'phonepe', 'cod', 'bank_transfer'],
  US: ['stripe', 'paypal', 'bank_transfer'],
  AE: ['stripe', 'bank_transfer'],
}
// Own keys only: a stored country such as `constructor` must not reach the object's prototype.
export const providersFor = (country: string | null): readonly PaymentProvider[] => (country !== null && Object.hasOwn(byCountry, country) ? (byCountry[country] ?? []) : [])

/** Ways to pay that work only in India: offered only in a market including India, or with none (decided on #1933). */
const indiaOnly: readonly PaymentProvider[] = ['phonepe', 'cod']

/** The store country's providers for a shopper in a market with these countries; null when the store has no market. */
export const providersIn = (country: string | null, marketCountries: readonly string[] | null): readonly PaymentProvider[] =>
  marketCountries === null || marketCountries.includes('IN') ? providersFor(country) : providersFor(country).filter((p) => !indiaOnly.includes(p))

export type PaymentKind = 'card' | 'cod' | 'bank_transfer'
export const kindOf = (p: PaymentProvider): PaymentKind => (p === 'cod' ? 'cod' : p === 'bank_transfer' ? 'bank_transfer' : 'card')

export const providerLabels: Record<PaymentProvider, string> = {
  stripe: 'Stripe',
  paypal: 'PayPal',
  razorpay: 'Razorpay',
  cashfree: 'Cashfree',
  phonepe: 'PhonePe',
  cod: 'Cash on delivery',
  bank_transfer: 'Bank transfer',
}

/** A transfer is due in 3 days (decided 2026-10-05 on #284); a card payment not completed in 30 minutes lets its held stock go (decided 2026-12-29). */
export const transferDaysMs = 3 * 86_400_000
export const cardPaymentMs = 30 * 60_000

/** The account as an adapter acts with it: the store's pasted keys opened only for the call (THIRD-PARTY-ACCESS §3.1). */
export const openAccount = async (row: GatewayAccountRow, mode: PaymentMode, secrets: SecretBox | null): Promise<GatewayAccount | null> => {
  if (!isCardProvider(row.provider)) return null
  // Stripe's connected account holds no keys and serves both modes: the caller's mode picks the platform's key.
  if (!row.credentials_enc) return { mode, externalAccountId: row.external_account_id, credentials: {} }
  const opened = secrets ? await secrets.open(row.credentials_enc) : null
  if (!opened) return null
  const parsed: unknown = JSON.parse(opened)
  if (typeof parsed !== 'object' || parsed === null) return null
  const credentials = Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'))
  // Pasted keys talk to the provider in their own mode, whichever storefront uses them (storefront/PREVIEW.md §5 step 6).
  return { mode: row.mode, externalAccountId: row.external_account_id, credentials }
}
