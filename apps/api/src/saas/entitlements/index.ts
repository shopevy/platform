import type postgres from 'postgres'
import type { TenantContext } from '#core/tenancy'
import { amountKeys, choiceKeys, selectStoreEntitlement, selectUnlockingPlan, type AmountKey, type ChoiceKey, type EntitlementKey, type SwitchKey, type UnlockingPlan } from '#db/scoped/entitlements'
import { isDemoStore } from '#db/scoped/demoStores'
import { withScope, withSystemScope } from '#db/scoped/index'
import { maxPhotos } from '#engine/modules/catalog/index'
import { maxSampleProducts } from '#saas/storeCategories/sample'

export type { EntitlementKey, UnlockingPlan } from '#db/scoped/entitlements'

/** A switch is on or off; a limit needs what the store would hold after the action, a choice the index it needs at least. */
export type PlanCheck = { key: SwitchKey } | { key: AmountKey | ChoiceKey; total: number }

/** Why a plan refuses: the facts the portal words as "upgrade to …" (FIRST-RELEASE §19, `PLAN_LIMIT`). */
export interface PlanLimit {
  key: EntitlementKey
  /** The limit reached, or null for a switch that is off. */
  limit: number | null
  /** The partner's cheapest live plan that allows it, or null when none does. */
  unlockedBy: UnlockingPlan | null
}


/**
 * Whether the store's plan allows this, checked on the server (AGENTS.md "Tenancy and access").
 * A switch or limit the plan doesn't set refuses: an entitlement is granted, never assumed.
 */
export const planLimitFor = async (sql: postgres.Sql, context: TenantContext, check: PlanCheck, now: Date): Promise<PlanLimit | null> => {
  const { key } = check
  const amount = ([...amountKeys, ...choiceKeys] as readonly string[]).includes(key)
  const total = 'total' in check ? check.total : null
  // The type already demands it; a caller that casts past it still fails closed.
  if (amount && (typeof total !== 'number' || !Number.isFinite(total))) throw new Error(`entitlements: ${key} is a limit and needs a total`)
  // A supplier's action counts against the store's plan too, which only the merchant side reads
  // (DATA-MODEL §5.2): the same store, so RLS still pins the read to app.store_id.
  const current = await withScope(sql, { ...context, sellerScope: { kind: 'all' } }, (tx) => selectStoreEntitlement(tx, context.storeId, key, now))
  if (amount ? (total ?? Infinity) <= (current.amount ?? 0) : current.enabled === true) return null
  const unlockedBy = await withSystemScope(sql, (tx) => selectUnlockingPlan(tx, context.storeId, key, amount ? total : null))
  return { key, limit: amount ? (current.amount ?? 0) : null, unlockedBy }
}

/** The store's current amount for a limit or index for a choice (its override or its plan's), 0 when neither sets one. */
export const allowanceFor = async (sql: postgres.Sql, context: TenantContext, key: AmountKey | ChoiceKey, now: Date): Promise<number> => {
  return withScope(sql, { ...context, sellerScope: { kind: 'all' } }, async (tx) => {
    const current = await selectStoreEntitlement(tx, context.storeId, key, now)
    // A template's demo has no plan; it holds its category's sample, never more (admin FIRST-RELEASE §11d).
    if (current.amount === null && key === 'products' && (await isDemoStore(tx, context.storeId))) return maxSampleProducts
    return current.amount ?? 0
  })
}

/** Photos a product may have: the plan's `photos_per_product` within DripFunnel's own maximum, so Unlimited reads as that (#1961). */
export const photosPerProductFor = async (sql: postgres.Sql, context: TenantContext, now: Date): Promise<number> =>
  withScope(sql, { ...context, sellerScope: { kind: 'all' } }, async (tx) => {
    const current = await selectStoreEntitlement(tx, context.storeId, 'photos_per_product', now)
    // A template's demo has no plan, as for products above.
    if (current.amount === null && (await isDemoStore(tx, context.storeId))) return maxPhotos
    return Math.min(current.amount ?? 0, maxPhotos)
  })

/** The plan switch behind each product page section, where one gates it (SAAS §6.1). */
export const featurePlanKey: Partial<Record<string, 'size_charts' | 'aplus' | 'badges' | 'faqs_related' | 'product_video'>> = { sizeCharts: 'size_charts', aplus: 'aplus', badges: 'badges', faqs: 'faqs_related', related: 'faqs_related', video: 'product_video' }

/** The store's switches with every section its plan doesn't include turned off: the plan decides as well as the switch (CATALOG P4, P5). */
export const featuresInPlan = async <K extends string>(sql: postgres.Sql, context: TenantContext, features: Readonly<Record<K, boolean>>, now: Date): Promise<Record<K, boolean>> => {
  const keys = Object.keys(features) as K[]
  const gated = keys.flatMap((key) => {
    const plan = featurePlanKey[key]
    return features[key] && plan ? [{ key, plan }] : []
  })
  // A shopper's scope can't read the plan, so it is read in system scope, by the store the request already resolved.
  const included = await withSystemScope(sql, async (tx) => {
    const plans = [...new Set(gated.map((g) => g.plan))]
    return new Map(await Promise.all(plans.map(async (plan) => [plan, (await selectStoreEntitlement(tx, context.storeId, plan, now)).enabled === true] as const)))
  })
  return Object.fromEntries(keys.map((key) => [key, features[key] && !gated.some((g) => g.key === key && !included.get(g.plan))])) as Record<K, boolean>
}
