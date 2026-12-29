import type { ShopDomain } from '#core/shopHosts'
import { revokeStoreAgentAuth } from '#db/scoped/agentAuth'
import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import type { TenantContext } from '#core/tenancy'
import { selectAgentSettings, updateAgentSettings, type AgentSettingsRow, type ReturnPolicy } from '#db/scoped/agentSettings'
import { withSystemScope } from '#db/scoped/index'

// Settings › AI agents (docs/api/AGENTS.md §2): the Owner turns agents off or on, opts into cross-store comparison and
// states the return policy agents and feeds read.

export const agentSettingsAudit = { saved: 'store.agents_saved' } as const

export const agentSettingsInput = z.strictObject({
  agentAccess: z.boolean(),
  crossStoreListing: z.boolean(),
  returns: z
    .strictObject({
      accepted: z.boolean().nullable(),
      windowDays: z.number().int().min(0).max(365).nullable(),
      shippingPaidBy: z.enum(['customer', 'store']).nullable(),
      refundMethod: z.enum(['original_payment', 'store_credit', 'exchange']).nullable(),
    })
    // Not taking returns leaves nothing else to say (migration 0461's check).
    .refine((r) => r.accepted !== false || (r.windowDays === null && r.shippingPaidBy === null)),
})
export type AgentSettingsInput = z.infer<typeof agentSettingsInput>

export interface AgentSettings {
  agentAccess: boolean
  crossStoreListing: boolean
  partnerAllowsCrossStore: boolean
  /** The store's MCP server, for "Connect to Claude" (§2); null before the store has an address. */
  mcpUrl: string | null
  returns: ReturnPolicy
}

export type AgentSettingsResult = { ok: true; value: AgentSettings } | { ok: false; reason: 'INVALID_INPUT' | 'NOT_FOUND' | 'CROSS_STORE_OFF' }

export interface AgentSettingsDeps {
  sql: postgres.Sql
  context: TenantContext
  actor: { id: string; partnerId: string }
  shopDomain: ShopDomain | null
  activity: ActivityLog
  facts: RequestFacts
}

const viewOf = (row: AgentSettingsRow): AgentSettings => ({
  agentAccess: row.agent_access,
  crossStoreListing: row.cross_store_listing && row.partner_allows_cross_store,
  partnerAllowsCrossStore: row.partner_allows_cross_store,
  mcpUrl: row.primary_host ? `https://${row.primary_host}/mcp` : null,
  returns: { accepted: row.returns_accepted, windowDays: row.return_window_days, shippingPaidBy: row.return_shipping_paid_by, refundMethod: row.refund_method },
})

export const createAgentSettingsService = ({ sql, context, actor, shopDomain, activity, facts }: AgentSettingsDeps) => {
  const { storeId } = context

  const read = async (): Promise<AgentSettings | null> => {
    const row = await withSystemScope(sql, (tx) => selectAgentSettings(tx, storeId, shopDomain))
    return row ? viewOf(row) : null
  }

  const save = async (raw: unknown): Promise<AgentSettingsResult> => {
    const parsed = agentSettingsInput.safeParse(raw)
    if (!parsed.success) return { ok: false, reason: 'INVALID_INPUT' }
    const input = parsed.data
    return withSystemScope(sql, async (tx): Promise<AgentSettingsResult> => {
      const before = await selectAgentSettings(tx, storeId, shopDomain)
      if (!before) return { ok: false, reason: 'NOT_FOUND' }
      if (input.crossStoreListing && !before.partner_allows_cross_store) return { ok: false, reason: 'CROSS_STORE_OFF' }
      await updateAgentSettings(tx, storeId, input)
      // Ended, not paused: turning agents on again gives none of them back their customers' orders (docs/api/AGENTS.md §2).
      if (before.agent_access && !input.agentAccess) await revokeStoreAgentAuth(tx, storeId, new Date())
      const changed = [
        before.agent_access !== input.agentAccess ? 'agentAccess' : null,
        before.cross_store_listing !== input.crossStoreListing ? 'crossStoreListing' : null,
        before.returns_accepted !== input.returns.accepted || before.return_window_days !== input.returns.windowDays || before.return_shipping_paid_by !== input.returns.shippingPaidBy || before.refund_method !== input.returns.refundMethod ? 'returns' : null,
      ].filter((c): c is string => c !== null)
      const entry: ActivityEntry = {
        category: 'write',
        action: agentSettingsAudit.saved,
        result: 'success',
        actorKind: 'person',
        actorId: actor.id,
        actorLabel: null,
        partnerId: actor.partnerId,
        storeId,
        target: { type: 'store', id: storeId, label: 'AI agents' },
        reason: changed.length > 0 ? changed.join(', ') : null,
        api: 'store',
        visibility: 'store',
        ...facts,
      }
      await activity.record(tx, entry)
      const after = await selectAgentSettings(tx, storeId, shopDomain)
      return after ? { ok: true, value: viewOf(after) } : { ok: false, reason: 'NOT_FOUND' }
    })
  }

  return { read, save }
}
