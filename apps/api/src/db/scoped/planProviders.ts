import type { ScopedSql } from './index'
import type { BillingProvider } from './razorpayBilling'
import { forgetTrialPick } from './storeBilling'

// Which provider takes a partner's merchants' plans in each currency (SAAS §7.6; DATA-MODEL partner.plan_providers).

/** SAAS §7.5's rule, for a currency the partner hasn't chosen for. */
export const defaultPlanProvider = (currency: string): BillingProvider => (currency === 'INR' ? 'razorpay' : 'stripe')

const isProvider = (value: unknown): value is BillingProvider => value === 'razorpay' || value === 'stripe'

export const selectPlanProviders = async (tx: ScopedSql, partnerId: string): Promise<Record<string, BillingProvider>> => {
  const raw = (await tx<{ plan_providers: Record<string, unknown> }[]>`select plan_providers from partner where id = ${partnerId}`)[0]?.plan_providers ?? {}
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, BillingProvider] => isProvider(e[1])))
}

export const selectPlanProvider = async (tx: ScopedSql, partnerId: string, currency: string): Promise<BillingProvider> =>
  (await selectPlanProviders(tx, partnerId))[currency] ?? defaultPlanProvider(currency)

export const savePlanProvider = async (tx: ScopedSql, partnerId: string, currency: string, provider: BillingProvider): Promise<void> => {
  await tx`update partner set plan_providers = jsonb_set(plan_providers, array[${currency}]::text[],${JSON.stringify(provider)}::text::jsonb) where id = ${partnerId}`
}

/** Every currency the partner's plans are priced in, any version. */
export const selectPlanCurrencies = async (tx: ScopedSql, partnerId: string): Promise<string[]> =>
  (await tx<{ currency: string }[]>`select distinct currency from plan_price where partner_id = ${partnerId} order by currency`).map((r) => r.currency)

/** System scope: the stores in a currency whose subscription runs on the provider given. */
export const selectStoresOnProvider = (tx: ScopedSql, partnerId: string, currency: string, provider: BillingProvider): Promise<{ store_id: string }[]> =>
  provider === 'razorpay'
    ? tx<{ store_id: string }[]>`select store_id from store_subscription where partner_id = ${partnerId} and currency = ${currency} and razorpay_subscription_id is not null`
    : tx<{ store_id: string }[]>`select store_id from store_subscription where partner_id = ${partnerId} and currency = ${currency} and stripe_mode is not null and stripe_subscription_id is not null`

/** System scope: how many stores pay in each currency through each provider now, for the switch's confirmation. */
export const countStoresByProvider = async (tx: ScopedSql, partnerId: string): Promise<{ currency: string; razorpay: number; stripe: number }[]> =>
  tx<{ currency: string; razorpay: number; stripe: number }[]>`
    select currency, count(*) filter (where razorpay_subscription_id is not null)::int as razorpay,
      count(*) filter (where stripe_mode is not null and stripe_subscription_id is not null)::int as stripe
    from store_subscription where partner_id = ${partnerId} group by currency`

/** A store moved off a provider keeps its plan to the period's end, with nothing left there: it pays again on the new one. */
export const forgetProviderSubscription = async (tx: ScopedSql, storeId: string, provider: BillingProvider): Promise<void> => {
  if (provider === 'razorpay') {
    await tx`
      update store_subscription set razorpay_subscription_id = null, razorpay_customer_id = null, razorpay_mode = null, payment_method_label = null,
        payment_method_brand = null, payment_method_last4 = null, payment_method_expires = null, ${forgetTrialPick(tx)}, billing_revision = billing_revision + 1
      where store_id = ${storeId}`
    return
  }
  await tx`
    update store_subscription set stripe_customer_id = null, stripe_subscription_id = null, stripe_mode = null, payment_method_label = null,
      payment_method_brand = null, payment_method_last4 = null, payment_method_expires = null, ${forgetTrialPick(tx)}, billing_revision = billing_revision + 1
    where store_id = ${storeId}`
}
