import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityLog, RequestFacts } from '#auth/activity'
import { type PartnerCaller, partnerContextOf } from '#auth/partnerCaller'
import { serialise, withScope, withSystemScope, type ScopedSql } from '#db/scoped/index'
import { countStoresByProvider, defaultPlanProvider, savePlanProvider, selectPlanCurrencies, selectPlanProvider, selectPlanProviders } from '#db/scoped/planProviders'
import { selectBillingGateways, type BillingProvider } from '#db/scoped/razorpayBilling'
import { partnerEntry } from '#saas/activity/index'
import { queueSideEffect } from '#saas/outbox/index'
import { switchProviderKind } from '#saas/storeBilling/index'

// Billing › How merchants pay (SAAS §7.6): Razorpay or Stripe for each currency the partner's plans are priced in. A
// switch moves the stores still paying through the other one (saas/storeBilling/providerMove).

export const planProvidersAudit = { set: 'partner.plan_provider_set' } as const

export type PlanProviderRefusal = 'INVALID_INPUT' | 'NOT_FOUND' | 'NOT_CONNECTED'
export type PlanProviderResult = { ok: true } | { ok: false; reason: PlanProviderRefusal }

const input = z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), provider: z.enum(['razorpay', 'stripe']) })

export interface PlanProvidersDeps {
  sql: postgres.Sql
  caller: PartnerCaller
  facts: RequestFacts
  activity: ActivityLog
  now: () => Date
}

export const createPartnerPlanProvidersService = ({ sql, caller, facts, activity, now }: PlanProvidersDeps) => {
  const partnerId = caller.partner.id
  const context = partnerContextOf(caller)
  const entry = partnerEntry(caller, facts)
  const connectedOf = async (tx: ScopedSql, provider: BillingProvider) => (await selectBillingGateways(tx, partnerId, provider)).length > 0

  /** Each priced currency with its provider and how many stores pay through each now; whether each provider is connected. */
  const list = async () => {
    const chosen = await withScope(sql, context, async (tx) => ({
      currencies: await selectPlanCurrencies(tx, partnerId),
      providers: await selectPlanProviders(tx, partnerId),
      connected: { razorpay: await connectedOf(tx, 'razorpay'), stripe: await connectedOf(tx, 'stripe') },
    }))
    // The partner's own stores, counted only (store_subscription isn't the partner role's to read).
    const counts = await withSystemScope(sql, (tx) => countStoresByProvider(tx, partnerId))
    return {
      connected: chosen.connected,
      currencies: chosen.currencies.map((currency) => {
        const count = counts.find((c) => c.currency === currency)
        return { currency, provider: chosen.providers[currency] ?? defaultPlanProvider(currency), stores: { razorpay: count?.razorpay ?? 0, stripe: count?.stripe ?? 0 } }
      }),
    }
  }

  const set = async (raw: unknown): Promise<PlanProviderResult> => {
    const parsed = input.safeParse(raw)
    if (!parsed.success) return { ok: false, reason: 'INVALID_INPUT' }
    const { currency, provider } = parsed.data
    return withScope(sql, context, async (tx): Promise<PlanProviderResult> => {
      await serialise(tx, `partner_plan_providers:${partnerId}`)
      if (!(await selectPlanCurrencies(tx, partnerId)).includes(currency)) return { ok: false, reason: 'NOT_FOUND' }
      // Moving stores to a provider with no keys would end what they pay with and leave them nothing to pay on.
      if (!(await connectedOf(tx, provider))) return { ok: false, reason: 'NOT_CONNECTED' }
      const before = await selectPlanProvider(tx, partnerId, currency)
      if (before === provider) return { ok: true }
      const at = now().toISOString()
      await savePlanProvider(tx, partnerId, currency, provider)
      await activity.record(tx, entry({ action: planProvidersAudit.set, target: { type: 'partner', id: partnerId, label: currency }, reason: currency, changes: [{ field: 'provider', before, after: provider }] }))
      await queueSideEffect(tx, { kind: switchProviderKind, idempotencyKey: `${currency}:${at}`, payload: { currency, at }, partnerId, storeId: null })
      return { ok: true }
    })
  }

  return { list, set }
}

export type PartnerPlanProvidersService = ReturnType<typeof createPartnerPlanProvidersService>
