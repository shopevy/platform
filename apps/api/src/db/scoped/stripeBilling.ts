import type { ScopedSql } from './index'
import type { GatewayMode } from './razorpayBilling'
import { forgetTrialPick } from './storeBilling'

// Plan billing through Stripe Billing on the partner's own account (#1943; SAAS §7.5, DATA-MODEL §7.9). The store's
// customer and subscription there are stripe_customer_id and stripe_subscription_id, with stripe_mode set.

/** The store's customer on the partner's account, in the mode its keys are; a new account or mode forgets the old ids. */
export const saveStripePlanCustomer = async (tx: ScopedSql, storeId: string, customerId: string, mode: GatewayMode): Promise<void> => {
  await tx`
    update store_subscription set stripe_customer_id = ${customerId}, stripe_mode = ${mode},
      stripe_subscription_id = case when stripe_customer_id = ${customerId} then stripe_subscription_id else null end
    where store_id = ${storeId}`
}

/** One store subscription in a mode, to tell whether new keys are the same Stripe account. */
export const selectAnyStripeSubscription = async (tx: ScopedSql, partnerId: string, mode: GatewayMode): Promise<string | null> =>
  (await tx<{ id: string }[]>`select stripe_subscription_id as id from store_subscription where partner_id = ${partnerId} and stripe_mode = ${mode} and stripe_subscription_id is not null limit 1`)[0]?.id ?? null

/** Another Stripe account (or none) leaves the stores' subscriptions on the old one: they subscribe again (SAAS §7.5). */
export const forgetStripeSubscriptions = async (tx: ScopedSql, partnerId: string, mode: GatewayMode): Promise<void> => {
  await tx`
    update store_subscription set stripe_customer_id = null, stripe_subscription_id = null, stripe_mode = null, payment_method_brand = null,
      payment_method_last4 = null, payment_method_expires = null, ${forgetTrialPick(tx)}, billing_revision = billing_revision + 1
    where partner_id = ${partnerId} and stripe_mode = ${mode}`
}

/** The partner's store with this customer on its account, for an invoice read back from it. */
export const selectStoreByStripeCustomer = async (tx: ScopedSql, partnerId: string, customerId: string): Promise<{ store_id: string; stripe_mode: GatewayMode } | null> =>
  (await tx<{ store_id: string; stripe_mode: GatewayMode }[]>`select store_id, stripe_mode from store_subscription where partner_id = ${partnerId} and stripe_customer_id = ${customerId} and stripe_mode is not null`)[0] ?? null

export interface StripeStoreEnding {
  store_id: string
  partner_id: string
  period_end: Date
}

/** Stores on a subscription on their partner's Stripe whose period ends in (from, until], a page at a time after `after`. */
export const selectStripeStoresEnding = (tx: ScopedSql, from: Date, until: Date, limit: number, after: { periodEnd: Date; storeId: string } | null = null): Promise<StripeStoreEnding[]> =>
  tx<StripeStoreEnding[]>`
    select sub.store_id, sub.partner_id, sub.period_end
    from store_subscription sub
    join store s on s.id = sub.store_id
    where sub.stripe_mode is not null and sub.stripe_subscription_id is not null and sub.status in ('trial', 'active', 'past_due')
      and sub.period_end > ${from} and sub.period_end <= ${until} and s.status in ('trial', 'active', 'past_due', 'suspended', 'cancelled')
      ${after ? tx`and (sub.period_end, sub.store_id) > (${after.periodEnd}, ${after.storeId})` : tx``}
    order by sub.period_end, sub.store_id limit ${limit}`
