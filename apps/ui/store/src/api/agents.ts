import { z } from 'zod'
import { query } from './client'

// Settings › AI agents (docs/api/AGENTS.md §2; apps/api/src/apis/store/agents.ts).

export const shippingPayers = ['customer', 'store'] as const
export const refundMethods = ['original_payment', 'store_credit', 'exchange'] as const

const returnsSchema = z.object({
  accepted: z.boolean().nullable(),
  windowDays: z.number().int().nullable(),
  shippingPaidBy: z.enum(shippingPayers).nullable(),
  refundMethod: z.enum(refundMethods).nullable(),
})
const settingsSchema = z.object({
  agentAccess: z.boolean(),
  crossStoreListing: z.boolean(),
  partnerAllowsCrossStore: z.boolean(),
  mcpUrl: z.string().nullable(),
  returns: returnsSchema,
})
export type AgentSettings = z.infer<typeof settingsSchema>
export type ReturnPolicy = z.infer<typeof returnsSchema>

const fields = 'agentAccess crossStoreListing partnerAllowsCrossStore mcpUrl returns { accepted windowDays shippingPaidBy refundMethod }'

export const loadAgentSettings = async (): Promise<AgentSettings | null> => (await query(`{ agentSettings { ${fields} } }`, z.object({ agentSettings: settingsSchema.nullable() }))).agentSettings

export const saveAgentSettings = async (input: { agentAccess: boolean; crossStoreListing: boolean; returns: ReturnPolicy }): Promise<AgentSettings> =>
  (await query(`mutation S($input: StoreAgentSettingsInput!) { saveAgentSettings(input: $input) { ${fields} } }`, z.object({ saveAgentSettings: settingsSchema }), { input })).saveAgentSettings
