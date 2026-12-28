import { shopHost, type ShopDomain } from '#core/shopHosts'
import { UNLIMITED } from '#db/scoped/planKeys'
import { redactSecretsInText } from '#core/secretText'
import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityLog, RequestFacts } from '#auth/activity'
import { type PartnerCaller, partnerContextOf } from '#auth/partnerCaller'
import { partnerRoleHas } from '#auth/partnerPermissions'
import { maxPageSize, withScope, type ScopedSql } from '#db/scoped/index'
import { selectBillingMode, selectPlanChoices } from '#db/scoped/partnerConsole'
import { selectPartner } from '#db/scoped/partners'
import { selectOverrides, selectStoreAccount, selectTrialExtensions } from '#db/scoped/storeAccount'
import { selectCustomDomains, selectStoreCounts, selectStoreForUpdate, selectStoreListRow, selectStorePeople, selectStores, selectStoreUsage, updateStoreBillingStatus, type StoreListRow } from '#db/scoped/stores'
import { selectCategoryChoices } from '#db/scoped/storeCategories'
import { listActivity, partnerEntry, type PageInfo } from '#saas/activity/index'
import { setupStateOf, stuckAfterMinutes } from '#saas/provisioning/index'
import { daysPastDue, trialDaysLeft } from '#saas/stores/index'
import { actionsFor, type ActionPermission } from './verdicts'
import { createPartnerCreateStore, createPermissionFor, type CreatePermission } from './create'
import { createPartnerStoresExport } from './export'
import { storeFilter, toStoreFilter } from './filter'
import { decodePage, pageOf, type PageRequest } from '#saas/staff/index'
import { trialChoices, trialEndAfter } from './trial'

export { storeFilter, toStoreFilter, type StoreFilterInput } from './filter'
export { createAudit, type CreatePermission } from './create'
export { storesCsv, storesExportAudit, storesExportLifetimeMs, storesExportMax } from './export'
export { actionsFor, permissionFor, storeActionPermission, storeActions, type ActionPermission, type ActionRefusal, type StoreAction } from './verdicts'
export { createPartnerStoreActions, storeActionAudit, type PartnerStoreActions, type StoreActionResult } from './actions'
export type { Proration } from './proration'

// Stores on the Platform API (ui/platform/FIRST-RELEASE.md §6.1, §6.3, §6.4; card #159): the
// partner's merchants at account level, never an order, a customer or a product.

export const storePageSize = 25
const detailListSize = 25

export type StoreState =
  | { kind: 'trial'; trialEndsAt: Date | null; daysLeft: number | null }
  | { kind: 'active' }
  | { kind: 'pastdue'; daysPastDue: number }
  | { kind: 'suspended'; reason: string }
  | { kind: 'cancelled'; since: Date | null }
  // Archived (#1056): SAAS §4.2's Closed, with when and who.
  | { kind: 'closed'; since: Date | null }

export interface StoreRowDto {
  id: string
  name: string
  code: string
  owner: { name: string | null; email: string | null }
  plan: { id: string; name: string } | null
  category: { id: string; name: string } | null
  near: { percent: number; limit: string } | null
  state: StoreState
  storefront: 'live' | 'building' | 'failed' | 'own'
  domain: { host: string; custom: boolean; status: string } | null
  createdAt: Date
  billingStatus: 'active' | 'past_due' | 'suspended' | null
}

export interface StorePageDto {
  items: StoreRowDto[]
  pageInfo: PageInfo
  plans: { id: string; name: string }[]
  categories: { id: string; name: string }[]
  billingMode: 'dripfunnel' | 'own'
  actions: { create: CreatePermission; export: ActionPermission; billingStatus: ActionPermission | null }
}

export const stateOf = (row: Pick<StoreListRow, 'status' | 'trial_ends_at' | 'past_due_since' | 'suspended_reason' | 'cancelled_at' | 'closed_at'>, now: Date): StoreState => {
  switch (row.status) {
    case 'trial':
      return { kind: 'trial', trialEndsAt: row.trial_ends_at, daysLeft: row.trial_ends_at ? trialDaysLeft(row.trial_ends_at, now) : null }
    case 'past_due':
      return { kind: 'pastdue', daysPastDue: row.past_due_since ? daysPastDue(row.past_due_since, now) : 0 }
    case 'suspended':
      return { kind: 'suspended', reason: row.suspended_reason ?? '' }
    case 'cancelled':
      return { kind: 'cancelled', since: row.cancelled_at }
    case 'closed':
      return { kind: 'closed', since: row.closed_at }
    default:
      return { kind: 'active' }
  }
}

export interface PartnerStoresDeps {
  sql: postgres.Sql
  caller: PartnerCaller
  facts: RequestFacts
  activity: ActivityLog
  /** The domain of every store's free address, `{slug}.<SHOP_DOMAIN>`; null where none is set. */
  shopDomain: ShopDomain | null
  now: () => Date
}

export const createPartnerStoresService = ({ sql, caller, facts, activity, shopDomain, now }: PartnerStoresDeps) => {
  const partnerId = caller.partner.id
  const context = partnerContextOf(caller)
  const role = caller.role
  const billers = partnerRoleHas(role, 'stores.billingStatus')
  const creatingPermission = (state: string | null) => createPermissionFor(role, state)

  const rowDto = (row: StoreListRow, mode: 'dripfunnel' | 'own'): StoreRowDto => ({
    id: row.id,
    name: row.name,
    code: row.code,
    owner: { name: row.owner_name, email: row.owner_email },
    plan: row.plan_id && row.plan_name ? { id: row.plan_id, name: row.plan_name } : null,
    category: row.category_id && row.category_name ? { id: row.category_id, name: row.category_name } : null,
    near: row.near_key !== null && row.near_percent !== null && row.near_percent >= 80 ? { percent: row.near_percent, limit: row.near_key } : null,
    state: stateOf(row, now()),
    storefront: row.storefront_kind === 'own' ? 'own' : (row.build_state ?? 'building'),
    domain: row.domain_host ? { host: row.domain_host, custom: true, status: row.domain_status ?? 'waiting' } : null,
    createdAt: row.created_at,
    billingStatus: mode === 'own' ? row.billing_status : null,
  })

  const modeOf = (tx: ScopedSql) => selectBillingMode(tx, partnerId)

  /** Null for a filter or cursor it cannot read: refused, never read as no filter. */
  const stores = (rawFilter: unknown, page: PageRequest): Promise<StorePageDto | null> => {
    const parsed = storeFilter.safeParse(rawFilter ?? {})
    if (!parsed.success) return Promise.resolve(null)
    const decoded = decodePage(page, storePageSize)
    if (!decoded.ok) return Promise.resolve(null)
    const at = now()
    return withScope(sql, context, async (tx) => {
      const rows = await selectStores(
        tx,
        toStoreFilter(partnerId, parsed.data, at),
        decoded,
        decoded.limit,
        stuckAfterMinutes,
        at,
      )
      const { rows: pageRows, pageInfo } = pageOf(rows, decoded, (r) => ({ occurredAt: r.created_at, id: r.id }))
      const mode = await modeOf(tx)
      const plans = await selectPlanChoices(tx, partnerId)
      const categories = await selectCategoryChoices(tx)
      return {
        items: pageRows.map((r) => rowDto(r, mode)),
        pageInfo,
        plans,
        categories,
        billingMode: mode,
        actions: {
          create: creatingPermission((await selectPartner(tx, partnerId))?.state ?? null),
          export: partnerRoleHas(role, 'exports') ? { allowed: true } : { allowed: false, reason: 'OWNERS_AND_ADMINS_ONLY' },
          billingStatus: mode === 'own' ? (billers ? { allowed: true } : { allowed: false, reason: 'BILLING_ROLES_ONLY' }) : null,
        },
      }
    })
  }

  const store = (id: string) =>
    withScope(sql, context, async (tx) => {
      if (!z.guid().safeParse(id).success) return null
      const at = now()
      const row = await selectStoreListRow(tx, id, at)
      if (!row || row.partner_id !== partnerId) return null
      const mode = await modeOf(tx)
      const account = await selectStoreAccount(tx, id)
      const listed = await selectStorePeople(tx, id, maxPageSize + 1)
      const people = listed.slice(0, maxPageSize)
      const domains = await selectCustomDomains(tx, id)
      const partner = await selectPartner(tx, partnerId)
      const activityPage = await listActivity(sql, context, { storeId: id }, { first: detailListSize })
      const overrides = await selectOverrides(tx, id, undefined, detailListSize + 1)
      const extensions = await selectTrialExtensions(tx, id, undefined, detailListSize + 1)
      const counts = await selectStoreCounts(tx, id)
      // The same computation as the list's near-limit, so the two never disagree.
      const measured = row.plan_id ? await selectStoreUsage(tx, id, row.plan_id, at) : []
      const usage = (['products', 'staff', 'suppliers', 'ai_prompts', 'publish_now'] as const).map((key) => {
        const m = measured.find((u) => u.key === key)
        // Unlimited reads as no cap, which the console already words "no limit" and draws without a bar.
        const unlimited = m?.cap === UNLIMITED
        return { limit: key, used: m?.used ?? 0, cap: unlimited ? null : (m?.cap ?? null), percent: unlimited ? null : (m?.percent ?? null), monthly: key === 'ai_prompts' || key === 'publish_now' }
      })
      const merchantSide = people.filter((p) => p.seller_id === null)
      return {
        ...rowDto(row, mode),
        country: row.country,
        price: account.subscription ? { amount: account.subscription.amount, currency: account.subscription.currency } : null,
        people: { count: counts.people, suppliers: counts.suppliers },
        contacts: merchantSide.map((p) => ({ name: p.name, email: p.email, role: p.role_key })),
        usage,
        overrides: overrides.slice(0, detailListSize).map((o) => ({ id: o.id, limit: o.key, amount: o.amount, duration: o.duration, reason: o.reason, by: o.created_by_label, at: o.created_at })),
        billing: {
          interval: account.subscription?.interval ?? null,
          nextChargeAt: account.subscription ? (account.subscription.status === 'trial' ? account.subscription.trial_ends_at : account.subscription.period_end) : null,
          cardLast4: account.subscription?.payment_method_last4 ?? null,
          mode,
          partnerName: partner?.name ?? caller.partner.name,
        },
        site: {
          liveHost: domains.find((d) => d.status === 'live')?.host ?? (shopDomain ? shopHost(shopDomain, row.slug) : null),
          lastPublishAt: row.last_publish_at,
        },
        records: domains.map((d) => ({ host: d.host, status: d.status, type: 'CNAME', value: d.expected_cname, found: d.found_cname, since: d.created_at })),
        setup: {
          steps: row.job_steps ?? [],
          step: row.job_step,
          state: setupStateOf(row.job_state && row.job_step && row.job_step_started_at ? { state: row.job_state, step: row.job_step, step_started_at: row.job_step_started_at } : null, at),
          error: redactSecretsInText(row.job_last_error),
        },
        trialExtensions: extensions.slice(0, detailListSize).map((e) => ({ days: e.days, endsAt: e.ends_at })),
        // What Extend trial would grant now, on the server's clock (§6.4).
        trialOffers: row.status === 'trial' ? trialChoices.map((days) => ({ days, endsAt: trialEndAfter(row.trial_ends_at, days, at) })) : [],
        support: {
          allowed: row.support_access_allowed,
          people: people.map((p) => ({ id: p.user_id, name: p.name, email: p.email, role: p.role_key, supplier: p.seller_name, status: p.user_status, lastSignInAt: p.last_sign_in_at })),
        },
        activity: activityPage.ok ? activityPage.page.items.map((e) => ({ id: e.id, at: e.occurred_at, who: e.actor_label, action: e.action, result: e.result })) : [],
        // A tab shows its newest rows and says when there are more (FIRST-RELEASE §16).
        more: {
          overrides: overrides.length > detailListSize,
          trialExtensions: extensions.length > detailListSize,
          people: listed.length > maxPageSize,
          activity: activityPage.ok && activityPage.page.pageInfo.hasNextPage,
        },
        actions: actionsFor(row, role, at),
      }
    })

  // Only a partner that bills its merchants itself sets this (SAAS §7.1), never on a cancelled store.
  const billingStatusInput = z.enum(['active', 'past_due', 'suspended'])
  type BillingResult = { ok: true } | { ok: false; reason: 'BILLING_ROLES_ONLY' | 'NOT_SELF_BILLING' | 'CANCELLED' | 'NOT_FOUND' | 'INVALID_INPUT' }

  const setStoreBillingStatus = (id: string, raw: unknown): Promise<BillingResult> => {
    if (!billers) return Promise.resolve({ ok: false, reason: 'BILLING_ROLES_ONLY' })
    if (!z.guid().safeParse(id).success) return Promise.resolve({ ok: false, reason: 'NOT_FOUND' })
    const parsed = billingStatusInput.safeParse(raw)
    if (!parsed.success) return Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
    return withScope(sql, context, async (tx): Promise<BillingResult> => {
      // Locked, as the store actions are, so the check, the write and the entry's "before" agree.
      const row = await selectStoreForUpdate(tx, id)
      if (!row || row.partner_id !== partnerId) return { ok: false, reason: 'NOT_FOUND' }
      if ((await modeOf(tx)) !== 'own') return { ok: false, reason: 'NOT_SELF_BILLING' }
      if (row.status === 'cancelled' || row.status === 'closed' || !(await updateStoreBillingStatus(tx, id, parsed.data))) return { ok: false, reason: 'CANCELLED' }
      await activity.record(
        tx,
        partnerEntry(caller, facts)({
          action: storeAudit.setStoreBillingStatus,
          storeId: id,
          target: { type: 'store', id, label: row.name ?? '' },
          changes: [{ field: 'billing_status', before: row.billing_status, after: parsed.data }],
          reason: null,
        }),
      )
      return { ok: true }
    })
  }

  const creating = createPartnerCreateStore({ sql, caller, facts, activity, now })
  return { stores, store, setStoreBillingStatus, ...creating, ...createPartnerStoresExport({ sql, caller, facts, activity, now }) }
}

export const storeAudit = { setStoreBillingStatus: 'store.billing_status_set' } as const
export type PartnerStoresService = ReturnType<typeof createPartnerStoresService>
export type StoreDetailDto = NonNullable<Awaited<ReturnType<PartnerStoresService['store']>>>
