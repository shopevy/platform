import type { ShopDomain } from '#core/shopHosts'
import type { ScopedSql } from './index'
import { primaryHostOf } from './shopCaller'

// Settings › AI agents (docs/api/AGENTS.md §2, §5, §6; migration 0461), in system scope: the Store API has authorised the
// Owner, and these read and write the store it names only.

export type ReturnShippingPaidBy = 'customer' | 'store'
export type RefundMethod = 'original_payment' | 'store_credit' | 'exchange'

export interface ReturnPolicy {
  accepted: boolean | null
  windowDays: number | null
  shippingPaidBy: ReturnShippingPaidBy | null
  refundMethod: RefundMethod | null
}

export interface AgentSettingsRow {
  agent_access: boolean
  cross_store_listing: boolean
  /** Whether the store's partner lets its stores into cross-store comparison at all. */
  partner_allows_cross_store: boolean
  /** The storefront's own address, where its MCP server answers; null before the store has one. */
  primary_host: string | null
  returns_accepted: boolean | null
  return_window_days: number | null
  return_shipping_paid_by: ReturnShippingPaidBy | null
  refund_method: RefundMethod | null
}

export const selectAgentSettings = async (tx: ScopedSql, storeId: string, shopDomain: ShopDomain | null): Promise<AgentSettingsRow | null> =>
  (
    await tx<AgentSettingsRow[]>`
      select s.agent_access, s.cross_store_listing, p.cross_store_allowed as partner_allows_cross_store,
        ${primaryHostOf(tx, shopDomain)} as primary_host,
        s.returns_accepted, s.return_window_days, s.return_shipping_paid_by, s.refund_method
      from store s join partner p on p.id = s.partner_id
      where s.id = ${storeId}
    `
  )[0] ?? null

export const updateAgentSettings = async (tx: ScopedSql, storeId: string, input: { agentAccess: boolean; crossStoreListing: boolean; returns: ReturnPolicy }): Promise<void> => {
  await tx`
    update store set agent_access = ${input.agentAccess}, cross_store_listing = ${input.crossStoreListing},
      returns_accepted = ${input.returns.accepted}, return_window_days = ${input.returns.windowDays},
      return_shipping_paid_by = ${input.returns.shippingPaidBy}, refund_method = ${input.returns.refundMethod}
    where id = ${storeId}
  `
}

/** The return policy a shopper or an agent reads (docs/api/AGENTS.md §5); null where the merchant hasn't said. */
export const selectReturnPolicy = async (tx: ScopedSql, storeId: string): Promise<ReturnPolicy | null> => {
  const row = (await tx<Pick<AgentSettingsRow, 'returns_accepted' | 'return_window_days' | 'return_shipping_paid_by' | 'refund_method'>[]>`
    select returns_accepted, return_window_days, return_shipping_paid_by, refund_method from store where id = ${storeId}
  `)[0]
  if (!row || row.returns_accepted === null) return null
  return { accepted: row.returns_accepted, windowDays: row.return_window_days, shippingPaidBy: row.return_shipping_paid_by, refundMethod: row.refund_method }
}
