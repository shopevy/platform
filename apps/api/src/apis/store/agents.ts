import { GraphQLError } from 'graphql'
import { agentSettingsAudit, createAgentSettingsService, type AgentSettings } from '#engine/modules/agents/settings'
import type { ReturnPolicy } from '#db/scoped/agentSettings'
import { forbidden } from '../graphql/scope'
import { actingCaller, type StoreContext } from './access'
import type { StoreBuilder } from './builder'

// Settings › AI agents (docs/api/AGENTS.md §2): read on the merchant side, written by the Owner (`settings`).

const words: Record<'INVALID_INPUT' | 'NOT_FOUND' | 'CROSS_STORE_OFF', string> = {
  INVALID_INPUT: 'Something here isn’t valid.',
  NOT_FOUND: 'That is no longer here.',
  CROSS_STORE_OFF: 'Your platform doesn’t list its stores in cross-store comparison.',
}

export const registerAgents = (builder: StoreBuilder) => {
  const service = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    return createAgentSettingsService({
      sql: ctx.sql,
      context: caller.context,
      actor: { id: caller.person.id, partnerId: caller.person.partnerId },
      shopDomain: ctx.domains?.shopDomain ?? null,
      activity: ctx.activity,
      facts: ctx.facts,
    })
  }

  const Returns = builder.objectRef<ReturnPolicy>('StoreReturnPolicy').implement({
    fields: (t) => ({
      // Null until the merchant says; false means no returns, and the rest stays empty.
      accepted: t.exposeBoolean('accepted', { nullable: true }),
      windowDays: t.exposeInt('windowDays', { nullable: true }),
      // customer or store
      shippingPaidBy: t.exposeString('shippingPaidBy', { nullable: true }),
      // original_payment, store_credit or exchange
      refundMethod: t.exposeString('refundMethod', { nullable: true }),
    }),
  })
  const Settings = builder.objectRef<AgentSettings>('StoreAgentSettings').implement({
    fields: (t) => ({
      agentAccess: t.exposeBoolean('agentAccess'),
      crossStoreListing: t.exposeBoolean('crossStoreListing'),
      partnerAllowsCrossStore: t.exposeBoolean('partnerAllowsCrossStore'),
      // What the merchant gives Claude or ChatGPT as a custom connector.
      mcpUrl: t.exposeString('mcpUrl', { nullable: true }),
      returns: t.field({ type: Returns, resolve: (s) => s.returns }),
    }),
  })
  const ReturnsInput = builder.inputType('StoreReturnPolicyInput', {
    fields: (t) => ({ accepted: t.boolean(), windowDays: t.int(), shippingPaidBy: t.string(), refundMethod: t.string() }),
  })
  const SettingsInput = builder.inputType('StoreAgentSettingsInput', {
    fields: (t) => ({
      agentAccess: t.boolean({ required: true }),
      crossStoreListing: t.boolean({ required: true }),
      returns: t.field({ type: ReturnsInput, required: true }),
    }),
  })

  builder.queryFields((t) => ({
    agentSettings: t.field({
      type: Settings,
      nullable: true,
      extensions: { access: { api: 'store', scope: 'store', permission: 'catalog.read', target: 'none' } },
      resolve: (_, __, ctx) => service(ctx).read(),
    }),
  }))

  builder.mutationFields((t) => ({
    saveAgentSettings: t.field({
      type: Settings,
      args: { input: t.arg({ type: SettingsInput, required: true }) },
      extensions: { access: { api: 'store', scope: 'store', permission: 'settings', target: 'none', audit: agentSettingsAudit.saved } },
      resolve: async (_, { input }, ctx) => {
        const r = input.returns
        const result = await service(ctx).save({
          agentAccess: input.agentAccess,
          crossStoreListing: input.crossStoreListing,
          returns: { accepted: r.accepted ?? null, windowDays: r.windowDays ?? null, shippingPaidBy: r.shippingPaidBy ?? null, refundMethod: r.refundMethod ?? null },
        })
        if (result.ok) return result.value
        throw new GraphQLError(words[result.reason], { extensions: { code: result.reason } })
      },
    }),
  }))
}
