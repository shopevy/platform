import type postgres from 'postgres'
import type { PaymentMode } from '#core/payments'
import type { CartAddress } from './cart'
import type { ScopedSql } from './index'

// Shiprocket Checkout (migration 0455; THIRD-PARTY-ACCESS §3.1). The keys arrive sealed by the caller (auth/secretBox);
// the store's scope never selects them back, only system scope does. Checkouts are the engine's alone, in system scope.

export interface CheckoutAccountRow {
  mode: PaymentMode
  key_hint: string
  connected_at: Date
}

export const selectFastrrAccount = async (tx: ScopedSql, storeId: string): Promise<CheckoutAccountRow | null> =>
  (await tx<CheckoutAccountRow[]>`select mode, key_hint, connected_at from checkout_account where store_id = ${storeId} and provider = 'fastrr'`)[0] ?? null

/** Connecting again replaces the keys: delete then insert, since an upsert would need to select the sealed value. */
export const saveFastrrAccount = async (tx: ScopedSql, a: { storeId: string; mode: PaymentMode; keyHint: string; sealed: string; by: string; at: Date }): Promise<void> => {
  await tx`delete from checkout_account where store_id = ${a.storeId} and provider = 'fastrr'`
  await tx`
    insert into checkout_account (store_id, provider, mode, key_hint, credentials_sealed, connected_by, connected_at)
    values (${a.storeId}, 'fastrr', ${a.mode}, ${a.keyHint}, ${a.sealed}, ${a.by}, ${a.at})
  `
}

export const deleteFastrrAccount = async (tx: ScopedSql, storeId: string): Promise<boolean> =>
  (await tx`delete from checkout_account where store_id = ${storeId} and provider = 'fastrr' returning store_id`).length === 1

/** System scope: the sealed keys of the one store a checkout or an order acts for. */
export const selectSealedFastrrAccount = async (tx: ScopedSql, storeId: string): Promise<{ mode: PaymentMode; credentials_sealed: string } | null> =>
  (await tx<{ mode: PaymentMode; credentials_sealed: string }[]>`select mode, credentials_sealed from checkout_account where store_id = ${storeId} and provider = 'fastrr'`)[0] ?? null

export interface FastrrCheckoutRow {
  store_id: string
  partner_id: string
  fastrr_order_id: string
  order_id: string
  mode: PaymentMode
  customer_id: string | null
  snapshot: unknown
  state: 'open' | 'placed' | 'refused'
}

export const insertFastrrCheckout = async (tx: ScopedSql, c: { storeId: string; fastrrOrderId: string; orderId: string; mode: PaymentMode; customerId: string | null; snapshot: postgres.JSONValue; at: Date }): Promise<void> => {
  await tx`
    insert into fastrr_checkout (store_id, fastrr_order_id, order_id, mode, customer_id, snapshot, created_at)
    values (${c.storeId}, ${c.fastrrOrderId}, ${c.orderId}, ${c.mode}, ${c.customerId}, ${tx.json(c.snapshot)}, ${c.at})
  `
}

export const selectFastrrCheckout = async (tx: ScopedSql, storeId: string, fastrrOrderId: string): Promise<FastrrCheckoutRow | null> =>
  (
    await tx<FastrrCheckoutRow[]>`
      select c.store_id, s.partner_id, c.fastrr_order_id, c.order_id, c.mode, c.customer_id, c.snapshot, c.state
      from fastrr_checkout c join store s on s.id = c.store_id
      where c.store_id = ${storeId} and c.fastrr_order_id = ${fastrrOrderId}
    `
  )[0] ?? null

/** Under its lock, so two deliveries of one order never both place it. */
export const lockFastrrCheckout = async (tx: ScopedSql, storeId: string, fastrrOrderId: string): Promise<{ state: FastrrCheckoutRow['state'] } | null> =>
  (await tx<{ state: FastrrCheckoutRow['state'] }[]>`select state from fastrr_checkout where store_id = ${storeId} and fastrr_order_id = ${fastrrOrderId} for update`)[0] ?? null

export const settleFastrrCheckout = async (tx: ScopedSql, storeId: string, fastrrOrderId: string, outcome: { state: 'placed' } | { state: 'refused'; refusal: 'items_changed' | 'cart_gone' }, at: Date): Promise<void> => {
  await tx`
    update fastrr_checkout set state = ${outcome.state}, refusal = ${outcome.state === 'refused' ? outcome.refusal : null}, settled_at = ${at}
    where store_id = ${storeId} and fastrr_order_id = ${fastrrOrderId} and state = 'open'
  `
}

/** The contact and addresses the shopper gave Fastrr, on the cart it places; the cart's market and language stay its own. */
export const setFastrrContact = async (tx: ScopedSql, storeId: string, orderId: string, c: { email: string | null; phone: string | null; shippingAddress: CartAddress | null; billingAddress: CartAddress | null }): Promise<void> => {
  const json = (a: CartAddress | null) => (a ? tx.json(a as unknown as postgres.JSONValue) : null)
  await tx`
    update "order" set email = ${c.email}, phone = ${c.phone}, shipping_address = ${json(c.shippingAddress)}, billing_address = ${json(c.billingAddress)}, shipping_option = 'courier'
    where id = ${orderId} and store_id = ${storeId} and state = 'cart'
  `
}
