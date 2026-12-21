import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import { agentOf, type PartnerCaller, partnerContextOf } from '#auth/partnerCaller'
import { partnerRoleHas } from '#auth/partnerPermissions'
import { decodeCursor, encodeCursor } from '#core/cursor'
import type { PlanStatus } from '#db/schema/saas'
import { partnerEntry } from '#saas/activity/index'
import { withScope, type ScopedSql } from '#db/scoped/index'
import { insertOutboxMany } from '#db/scoped/outbox'
import { insertPlan, lockPartnerForPlanSave } from '#db/scoped/partners'
import {
  cancelRetirementMoves,
  countPaidBySubscription,
  liveNameTaken,
  lockLivePlans,
  scheduleSubscriptionMoves,
  selectCatalogue,
  selectCataloguePlan,
  selectLivePlanChoices,
  selectLowestFee,
  selectPendingMove,
  selectPlanCurrencies,
  selectCeilings,
  selectContractTerms,
  selectCurrentVersions,
  updateDefaultPlan,
  updatePlanStatus,
  updatePlanText,
  type CatalogueRow,
  type ContractTerms,
} from '#db/scoped/partnerPlans'
import { amountKeys, defaultEntitlements, planKeyDefs, type AmountKey, type Entitlements, type PlanKey } from '#db/scoped/planKeys'
import { insertPlanVersion, type PlanVersionPrice } from '#db/scoped/plans'

// Plans on the Platform API (ui/platform/FIRST-RELEASE.md §7; card #161). The API computes the
// fee, the margin and every refusal; the console only displays them.

// A plan's rows are the catalogue's keys (db/scoped/planKeys.ts); the console names them the same.
export type EntitlementRow = PlanKey
export type RowEntitlements = Entitlements

// The columns are int4, so an amount or a value past it is unreadable input, not a database error.
const int4 = z.number().int().min(0).max(2_147_483_647)
const currency = z.string().regex(/^[A-Z]{3}$/)
const money = z.strictObject({ amount: int4, currency })
export const planInput = z.strictObject({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(140),
  trialDays: z.number().int().min(0).max(90),
  prices: z
    .array(z.strictObject({ currency, monthly: money.nullable(), yearly: money.nullable() }))
    .max(10)
    .refine((prices) => new Set(prices.map((p) => p.currency)).size === prices.length, 'one row per currency'),
  entitlements: z.strictObject(
    Object.fromEntries(planKeyDefs.map((d) => [d.key, d.kind === 'switch' ? z.boolean() : d.kind === 'choice' ? int4.max(d.choices.length - 1) : int4])),
  ) as unknown as z.ZodType<Entitlements>,
})
export type PlanInput = z.infer<typeof planInput>

export interface Money {
  amount: number
  currency: string
}

export type Margin = { kind: 'keep'; amount: Money; of: Money } | { kind: 'loss'; amount: Money } | { kind: 'unpriced' } | { kind: 'noFee' }

export interface PlanPrice {
  currency: string
  monthly: Money | null
  yearly: Money | null
  /** Null where the contract states no fee in this currency (no rate for it). */
  fee: Money | null
  converted: boolean
  margin: Margin
}

export type Refusal =
  | 'OWNERS_AND_ADMINS_ONLY' | 'PRICES_ONLY' | 'ABOVE_CEILING' | 'LAST_LIVE_PLAN' | 'DEFAULT_PLAN' | 'UNPRICED_CURRENCY' | 'NEEDS_APPLY_TO' | 'NAME_TAKEN'
  | 'NOT_FOUND' | 'INVALID_STATE' | 'INVALID_TARGET' | 'INVALID_CURRENCY' | 'INVALID_INPUT'
export type Permission = { allowed: true } | { allowed: false; reason: Refusal }
export type Result = { ok: true; id: string; leftOnPlan?: number } | { ok: false; reason: Refusal; row?: EntitlementRow; currency?: string }

export interface PlanRowDto {
  id: string
  name: string
  description: string
  status: PlanStatus
  trialDays: number
  prices: PlanPrice[]
  stores: number
  isDefault: boolean
}

export interface PlansPage {
  items: PlanRowDto[]
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
  chargedBy: string
  actions: { create: Permission; makeDefault: Permission }
}

export const maxPlansPage = 50

export interface PlanEditorDto {
  plan: (PlanRowDto & { entitlements: RowEntitlements }) | null
  ceilings: Partial<Record<AmountKey, number | null>>
  powered: { allowed: boolean; note: 'contract' | 'firstYear' | null }
  currencies: string[]
  trials: number[]
  chargedBy: string
  permission: { edit: Permission; price: Permission }
  retireTargets: { id: string; name: string }[]
  retireDates: Date[]
  /** The stores a retired plan was to move on a date still to come; Make live cancels it (FIRST-RELEASE §7.3). */
  pendingMove: { stores: number; to: { id: string; name: string }; on: Date } | null
}

export const planAudit = { createPlan: 'plan.created', updatePlan: 'plan.updated', makePlanLive: 'plan.made_live', makeDefaultPlan: 'plan.made_default', retirePlan: 'plan.retired' } as const

// FIRST-RELEASE §7.2's trial choices; the house partner's 10 days is set by staff.
const trials = [0, 7, 14, 30]
// FIRST-RELEASE §7.3: "Everyone, at their next renewal (they get an email 30 days ahead)".
const noticeMs = 30 * 24 * 60 * 60 * 1000

// A version written before a key existed reads as that key's default.
const toRows = (e: Partial<Entitlements>): RowEntitlements => ({ ...defaultEntitlements(), ...e })
const fromRows = (r: PlanInput['entitlements']): Entitlements => ({ ...defaultEntitlements(), ...r })
const firstOfMonths = (now: Date, count: number): Date[] =>
  Array.from({ length: count }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1 + i, 1)))

export interface PartnerPlansDeps {
  sql: postgres.Sql
  caller: PartnerCaller
  facts: RequestFacts
  activity: ActivityLog
  now: () => Date
}

/** `amount × rate`, the rate a decimal string, rounded half up: integer arithmetic only (AGENTS.md "Data"). */
const convert = (amount: number, rate: string): number => {
  const [whole = '0', fraction = ''] = rate.split('.')
  const scale = 10n ** BigInt(fraction.length)
  const scaled = BigInt(amount) * BigInt(whole + fraction)
  return Number((scaled * 2n + scale) / (scale * 2n))
}

export const createPartnerPlansService = ({ sql, caller, facts, activity, now }: PartnerPlansDeps) => {
  const partnerId = caller.partner.id
  const context = partnerContextOf(caller)
  const may = (permission: 'plans.write' | 'plans.price'): Permission =>
    partnerRoleHas(caller.role, permission) ? { allowed: true } : { allowed: false, reason: 'OWNERS_AND_ADMINS_ONLY' }

  // The fee in a price's currency: the contract's own, or converted at its rate exactly (a
  // decimal string, scaled to integers; never a float). Unknown where the contract has no rate.
  const feeIn = (terms: ContractTerms, fee: number | null, currencyCode: string): { fee: Money | null; converted: boolean } => {
    if (fee === null) return { fee: null, converted: false }
    const base = terms.fee_currency ?? currencyCode
    if (currencyCode === base) return { fee: { amount: fee, currency: currencyCode }, converted: false }
    const rate = terms.rates[currencyCode]
    return rate ? { fee: { amount: convert(fee, rate), currency: currencyCode }, converted: true } : { fee: null, converted: false }
  }

  const priceOf = (terms: ContractTerms, fee: number | null, p: PlanVersionPrice): PlanPrice => {
    const { fee: f, converted } = feeIn(terms, fee, p.currency)
    const monthly = p.monthly === null ? null : { amount: p.monthly, currency: p.currency }
    const margin: Margin =
      monthly === null
        ? { kind: 'unpriced' }
        : f === null
          ? { kind: 'noFee' }
          : monthly.amount < f.amount
            ? { kind: 'loss', amount: { amount: f.amount - monthly.amount, currency: p.currency } }
            : { kind: 'keep', amount: { amount: monthly.amount - f.amount, currency: p.currency }, of: monthly }
    return { currency: p.currency, monthly, yearly: p.yearly === null ? null : { amount: p.yearly, currency: p.currency }, fee: f, converted, margin }
  }

  const chargedBy = () => `Shopevy for ${caller.partner.name}`

  // A plan's own fee, or for a new one, until Shopevy sets it, the lowest the contract charges
  // (read once per request: `lowest`); null when no fee is known, so the margin reads `noFee`.
  const feeOf = (row: CatalogueRow | null, lowest: number | null): number | null => row?.fee ?? lowest

  const dtoOf = (terms: ContractTerms, lowest: number | null, row: CatalogueRow, prices: readonly PlanVersionPrice[]): PlanRowDto => {
    const fee = feeOf(row, lowest)
    return {
      id: row.id,
      name: row.name,
      description: row.description ?? '',
      status: row.status,
      trialDays: row.trial_days,
      prices: prices.map((p) => priceOf(terms, fee, p)),
      stores: row.stores,
      isDefault: row.is_default,
    }
  }

  /** Null for a cursor that does not decode: refused, never read as the first page. */
  const plans = (afterCursor: string | null, limit: number): Promise<PlansPage | null> =>
    withScope(sql, context, async (tx) => {
      const size = Math.min(Math.max(Math.floor(limit), 1), maxPlansPage)
      const after = afterCursor === null ? undefined : decodeCursor(afterCursor)
      if (after === null) return null
      const rows = await selectCatalogue(tx, partnerId, after, size + 1)
      const page = rows.slice(0, size)
      const versions = await selectCurrentVersions(tx, page.map((r) => r.id))
      const terms = await selectContractTerms(tx, partnerId)
      const lowest = await selectLowestFee(tx, partnerId)
      const last = page[page.length - 1]
      return {
        items: page.map((r) => dtoOf(terms, lowest, r, versions.get(r.id)?.prices ?? [])),
        pageInfo: { hasNextPage: rows.length > size, endCursor: last ? encodeCursor({ occurredAt: last.created_at, id: last.id }) : null },
        chargedBy: chargedBy(),
        actions: { create: may('plans.write'), makeDefault: may('plans.write') },
      }
    })

  // What the partner sells in: its contract's currencies, or with no contract yet those its plans use.
  const currenciesOf = async (tx: ScopedSql, terms: ContractTerms): Promise<string[]> =>
    terms.fee_currency ? [terms.fee_currency, ...Object.keys(terms.rates)] : selectPlanCurrencies(tx, partnerId)

  const pendingMoveOf = async (tx: ScopedSql, row: CatalogueRow | null): Promise<PlanEditorDto['pendingMove']> => {
    const move = row?.status === 'retired' ? await selectPendingMove(tx, partnerId, row.id, now()) : null
    return move ? { stores: move.stores, to: { id: move.toId, name: move.toName }, on: move.on } : null
  }

  const planEditor = (id: string | null): Promise<PlanEditorDto | null> =>
    withScope(sql, context, async (tx) => {
      const row = id === null ? null : await selectCataloguePlan(tx, partnerId, id)
      if (id !== null && !row) return null
      const terms = await selectContractTerms(tx, partnerId)
      const version = row ? (await selectCurrentVersions(tx, [row.id])).get(row.id) : undefined
      const ceilings = await selectCeilings(tx)
      return {
        plan: row ? { ...dtoOf(terms, await selectLowestFee(tx, partnerId), row, version?.prices ?? []), entitlements: toRows(version?.entitlements ?? {}) } : null,
        ceilings: Object.fromEntries(amountKeys.map((key) => [key, ceilings[key] ?? null])) as Partial<Record<AmountKey, number | null>>,
        powered: { allowed: terms.powered_by_removable, note: terms.powered_by_note },
        currencies: await currenciesOf(tx, terms),
        trials,
        chargedBy: chargedBy(),
        permission: { edit: may('plans.write'), price: row ? may('plans.price') : may('plans.write') },
        retireTargets: (await selectLivePlanChoices(tx, partnerId, id)).map(({ id: target, name }) => ({ id: target, name })),
        retireDates: firstOfMonths(now(), 3),
        pendingMove: await pendingMoveOf(tx, row),
      }
    })

  /** Null for prices a save would refuse: the same schema, so a quote never shows what cannot be saved. */
  const quotePlanPrices = (id: string | null, raw: unknown): Promise<PlanPrice[] | null> => {
    const parsed = planInput.shape.prices.safeParse(raw)
    if (!parsed.success) return Promise.resolve(null)
    const prices = parsed.data
    return withScope(sql, context, async (tx) => {
      const row = id === null ? null : await selectCataloguePlan(tx, partnerId, id)
      const terms = await selectContractTerms(tx, partnerId)
      const fee = feeOf(row, await selectLowestFee(tx, partnerId))
      return prices.map((p) => priceOf(terms, fee, { currency: p.currency, monthly: p.monthly?.amount ?? null, yearly: p.yearly?.amount ?? null }))
    })
  }

  // The ceilings and the contract's "Powered by" rule, named by row; the database refuses the same (0013).
  const aboveCeiling = async (tx: ScopedSql, e: PlanInput['entitlements']): Promise<EntitlementRow | null> => {
    const ceilings = await selectCeilings(tx)
    const over = amountKeys.find((key) => ceilings[key] !== undefined && e[key] > (ceilings[key] ?? 0))
    if (over) return over
    return e.powered_by_removal && !(await selectContractTerms(tx, partnerId)).powered_by_removable ? 'powered_by_removal' : null
  }

  const entry = (action: string, plan: { id: string; name: string }, reason: string | null): ActivityEntry =>
    partnerEntry(caller, facts)({ action, target: { type: 'plan', id: plan.id, label: plan.name }, reason })

  const by = agentOf(caller)
  // Each amount is in its row's currency, and every row in a currency the contract states a fee in.
  const badCurrency = (input: PlanInput, terms: ContractTerms): string | null =>
    input.prices.find((p) => (p.monthly && p.monthly.currency !== p.currency) || (p.yearly && p.yearly.currency !== p.currency))?.currency ??
    (terms.fee_currency ? (input.prices.find((p) => p.currency !== terms.fee_currency && !Object.hasOwn(terms.rates, p.currency))?.currency ?? null) : null)

  const pricesOf = (input: PlanInput): PlanVersionPrice[] => input.prices.map((p) => ({ currency: p.currency, monthly: p.monthly?.amount ?? null, yearly: p.yearly?.amount ?? null }))

  const createPlan = async (raw: unknown): Promise<Result> => {
    const refused = may('plans.write')
    if (!refused.allowed) return { ok: false, reason: refused.reason }
    const parsed = planInput.safeParse(raw)
    if (!parsed.success) return { ok: false, reason: 'INVALID_INPUT' }
    const input = parsed.data
    return withScope(sql, context, async (tx): Promise<Result> => {
      const row = await aboveCeiling(tx, input.entitlements)
      if (row) return { ok: false, reason: 'ABOVE_CEILING', row }
      await lockPartnerForPlanSave(tx, partnerId)
      const bad = badCurrency(input, await selectContractTerms(tx, partnerId))
      if (bad) return { ok: false, reason: 'INVALID_CURRENCY', currency: bad }
      if (await liveNameTaken(tx, partnerId, input.name, null)) return { ok: false, reason: 'NAME_TAKEN' }
      const id = await insertPlan(tx, { partnerId, name: input.name, description: input.description, status: 'draft', trialDays: input.trialDays, prices: pricesOf(input), entitlements: fromRows(input.entitlements) })
      await activity.record(tx, entry(planAudit.createPlan, { id, name: input.name }, null))
      return { ok: true, id }
    })
  }

  const updatePlan = async (id: string, raw: unknown, applyTo: 'new' | 'renewal' | null): Promise<Result> => {
    const parsed = planInput.safeParse(raw)
    if (!parsed.success) return { ok: false, reason: 'INVALID_INPUT' }
    const input = parsed.data
    return withScope(sql, context, async (tx): Promise<Result> => {
      const row = await selectCataloguePlan(tx, partnerId, id)
      if (!row) return { ok: false, reason: 'NOT_FOUND' }
      await lockPartnerForPlanSave(tx, partnerId)
      const terms = await selectContractTerms(tx, partnerId)
      if (!may('plans.write').allowed) {
        // Finance changes prices only (ACCESS.md §5.3): everything else must match the saved plan.
        const current = (await selectCurrentVersions(tx, [id])).get(id)
        const sameRest = row.name === input.name && (row.description ?? '') === input.description && row.trial_days === input.trialDays && JSON.stringify(toRows(current?.entitlements ?? {})) === JSON.stringify(input.entitlements)
        if (!may('plans.price').allowed) return { ok: false, reason: 'OWNERS_AND_ADMINS_ONLY' }
        if (!sameRest) return { ok: false, reason: 'PRICES_ONLY' }
      }
      const over = await aboveCeiling(tx, input.entitlements)
      if (over) return { ok: false, reason: 'ABOVE_CEILING', row: over }
      const bad = badCurrency(input, terms)
      if (bad) return { ok: false, reason: 'INVALID_CURRENCY', currency: bad }
      if (row.name !== input.name && (await liveNameTaken(tx, partnerId, input.name, id))) return { ok: false, reason: 'NAME_TAKEN' }
      if (row.stores > 0 && applyTo === null) return { ok: false, reason: 'NEEDS_APPLY_TO' }
      await updatePlanText(tx, id, partnerId, input.name, input.description)
      const version = await insertPlanVersion(tx, { planId: id, partnerId, trialDays: input.trialDays, prices: pricesOf(input), entitlements: fromRows(input.entitlements), by })
      await activity.record(tx, entry(planAudit.updatePlan, { id, name: input.name }, applyTo === 'renewal' ? 'everyone at renewal' : applyTo === 'new' ? 'new signups only' : null))
      if (applyTo === 'renewal') return { ok: true, id, leftOnPlan: await moveAtRenewal(tx, id, version) }
      return { ok: true, id }
    })
  }

  // In the same transaction as the change (0015 grants the schedule columns); each store hears 30 days ahead. Answers how many
  // stores a subscription keeps on the plan (SAAS §7.4).
  const moveAtRenewal = async (tx: ScopedSql, planId: string, version: number): Promise<number> => {
    const moved = await scheduleSubscriptionMoves(tx, partnerId, planId, { planId, version }, { atRenewalAfter: new Date(now().getTime() + noticeMs) })
    await insertOutboxMany(
      tx,
      moved.map((m) => ({
        kind: 'email',
        idempotencyKey: `plan-change-at-renewal:${m.store_id}:${planId}:${version}`,
        payload: { template: 'plan-change-at-renewal', storeId: m.store_id, planId, version, changeAt: m.change_at.toISOString() },
        partnerId,
        storeId: m.store_id,
      })),
    )
    return countPaidBySubscription(tx, partnerId, planId)
  }

  const makePlanLive = (id: string): Promise<Result> =>
    withScope(sql, context, async (tx): Promise<Result> => {
      const row = await selectCataloguePlan(tx, partnerId, id)
      if (!row) return { ok: false, reason: 'NOT_FOUND' }
      if (row.status !== 'draft' && row.status !== 'retired') return { ok: false, reason: 'INVALID_STATE' }
      const prices = (await selectCurrentVersions(tx, [id])).get(id)?.prices ?? []
      const terms = await selectContractTerms(tx, partnerId)
      // The contract's currencies; with no contract yet, the draft's own (other plans never block it).
      const required = terms.fee_currency ? await currenciesOf(tx, terms) : prices.map((p) => p.currency)
      const unpriced = required.find((cur) => (prices.find((p) => p.currency === cur)?.monthly ?? null) === null)
      if (unpriced) return { ok: false, reason: 'UNPRICED_CURRENCY', currency: unpriced }
      // Nothing to charge at all is never Live, contract or not.
      if (!prices.some((p) => p.monthly !== null)) return { ok: false, reason: 'UNPRICED_CURRENCY' }
      if (await liveNameTaken(tx, partnerId, row.name, id)) return { ok: false, reason: 'NAME_TAKEN' }
      // Before the status changes: the moves are found by the retirement it clears.
      const cancelled = row.status === 'retired' ? await cancelRetirementMoves(tx, partnerId, id, now()) : []
      await updatePlanStatus(tx, id, partnerId, 'live', null)
      await activity.record(tx, entry(planAudit.makePlanLive, row, cancelled.length > 0 ? 'cancelled the move of its stores' : null))
      return { ok: true, id }
    })

  // Locked as retirePlan locks, so a plan can't be retired while it becomes the default.
  const makeDefaultPlan = (id: string): Promise<Result> => {
    const refused = may('plans.write')
    if (!refused.allowed) return Promise.resolve({ ok: false, reason: refused.reason })
    return withScope(sql, context, async (tx): Promise<Result> => {
      await lockLivePlans(tx, partnerId)
      const row = await selectCataloguePlan(tx, partnerId, id)
      if (!row) return { ok: false, reason: 'NOT_FOUND' }
      if (row.status !== 'live') return { ok: false, reason: 'INVALID_STATE' }
      if (row.is_default) return { ok: true, id }
      await updateDefaultPlan(tx, partnerId, id)
      await activity.record(tx, entry(planAudit.makeDefaultPlan, row, null))
      return { ok: true, id }
    })
  }

  const retireInput = z.discriminatedUnion('keep', [z.strictObject({ keep: z.literal(true) }), z.strictObject({ keep: z.literal(false), moveTo: z.string().uuid(), on: z.iso.datetime() })])

  const retirePlan = (id: string, raw: unknown): Promise<Result> => {
    const parsed = retireInput.safeParse(raw)
    if (!parsed.success) return Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
    const input = parsed.data
    return withScope(sql, context, async (tx): Promise<Result> => {
      const row = await selectCataloguePlan(tx, partnerId, id)
      if (!row) return { ok: false, reason: 'NOT_FOUND' }
      if (row.status !== 'live') return { ok: false, reason: 'INVALID_STATE' }
      // Locked, so two retirements at once cannot leave the partner with no Live plan.
      if ((await lockLivePlans(tx, partnerId)).length === 1) return { ok: false, reason: 'LAST_LIVE_PLAN' }
      if ((await selectCataloguePlan(tx, partnerId, id))?.is_default) return { ok: false, reason: 'DEFAULT_PLAN' }
      const at = now()
      let leftOnPlan: number | undefined
      if (input.keep) {
        await updatePlanStatus(tx, id, partnerId, 'retired', { at, moveTo: null })
      } else {
        const candidate = input.moveTo === id ? null : await selectCataloguePlan(tx, partnerId, input.moveTo)
        const target = candidate?.status === 'live' ? candidate : null
        const on = new Date(input.on)
        if (!target || !firstOfMonths(at, 3).some((d) => d.getTime() === on.getTime())) return { ok: false, reason: 'INVALID_TARGET' }
        await updatePlanStatus(tx, id, partnerId, 'retired', { at: on, moveTo: target.id })
        leftOnPlan = await countPaidBySubscription(tx, partnerId, id)
        const moved = await scheduleSubscriptionMoves(tx, partnerId, id, { planId: target.id, version: target.version }, { on })
        // §7.3 offers the dates; the merchant hears of the move as a renewal move is announced.
        await insertOutboxMany(
          tx,
          moved.map((m) => ({
            kind: 'email',
            idempotencyKey: `plan-retired-move:${m.store_id}:${id}:${target.id}`,
            payload: { template: 'plan-retired-move', storeId: m.store_id, planId: target.id, version: target.version, changeAt: m.change_at.toISOString() },
            partnerId,
            storeId: m.store_id,
          })),
        )
      }
      await activity.record(tx, entry(planAudit.retirePlan, row, input.keep ? 'stores keep it' : 'stores move on a date'))
      return leftOnPlan === undefined ? { ok: true, id } : { ok: true, id, leftOnPlan }
    })
  }

  return { plans, planEditor, quotePlanPrices, createPlan, updatePlan, makePlanLive, makeDefaultPlan, retirePlan }
}

export type PartnerPlansService = ReturnType<typeof createPartnerPlansService>
