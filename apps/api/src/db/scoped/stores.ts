import type { Keyset } from '#core/cursor'
import type {
  BuildState,
  CustomDomainRow,
  HostStatus,
  JobDetailRow,
  JobRow,
  JobState,
  MembershipRole,
  MembershipRow,
  ProvisioningStep,
  StoreNoteRow,
  StoreRow,
  StoreStatus,
  UserRow,
} from '../schema/saas'
import { maxPageSize, pageLimit, pgArray, type ScopedSql } from './index'

const one = <T extends { id: string }>(rows: T[], table: string): string => {
  const row = rows[0]
  if (!row) throw new Error(`${table} insert returned no row`)
  return row.id
}

/** A search term as an ILIKE pattern, its own `%` and `_` escaped so they match literally. */
export const likePattern = (term: string): string => `%${term.replaceAll(/[\\%_]/g, '\\$&')}%`

export const insertSeller = async (tx: ScopedSql, s: { storeId: string; name: string; accessLevel?: string; status?: string }): Promise<string> =>
  one(
    await tx<{ id: string }[]>`
      insert into seller (store_id, name, access_level, status)
      values (${s.storeId}, ${s.name}, ${s.accessLevel ?? 'vendor-stock'}, ${s.status ?? 'active'}) returning id
    `,
    'seller',
  )

/** The partner a store belongs to, or null when the caller's scope doesn't see it. */
export const partnerOfStore = async (tx: ScopedSql, storeId: string): Promise<string | null> => {
  const rows = await tx<{ partner_id: string }[]>`select partner_id from store where id = ${storeId}`
  return rows[0]?.partner_id ?? null
}

/** The names of these stores, by id: one query for a page of entries, never one per entry. */
export const selectStoreNames = async (tx: ScopedSql, ids: readonly string[]): Promise<Map<string, string>> =>
  new Map((ids.length ? await tx<{ id: string; name: string }[]>`select id, name from store where id = any(${pgArray(ids)}::uuid[])` : []).map((r) => [r.id, r.name]))

export interface NewStore {
  partnerId: string
  name: string
  code: string
  country?: string | null
  status?: StoreStatus
  planId?: string | null
  trialEndsAt?: Date | null
  pastDueSince?: Date | null
  cancelledAt?: Date | null
  storefrontKind?: 'ai' | 'own'
  buildState?: BuildState | null
  coreVersion?: string | null
  lastBuildAt?: Date | null
  lastPublishAt?: Date | null
  supportAccessAllowed?: boolean
  createdAt?: Date
}

export const insertStore = async (tx: ScopedSql, s: NewStore): Promise<string> => {
  const kind = s.storefrontKind ?? 'ai'
  return one(
    await tx<{ id: string }[]>`
      insert into store (partner_id, name, code, country, status, plan_id, trial_ends_at, past_due_since, cancelled_at,
                         storefront_kind, build_state, core_version, last_build_at, last_publish_at, support_access_allowed, created_at)
      values (${s.partnerId}, ${s.name}, ${s.code}, ${s.country ?? null}, ${s.status ?? 'trial'}, ${s.planId ?? null},
              ${s.trialEndsAt ?? null}, ${s.pastDueSince ?? null}, ${s.cancelledAt ?? null},
              ${kind}, ${kind === 'own' ? null : (s.buildState ?? null)}, ${s.coreVersion ?? null},
              ${s.lastBuildAt ?? null}, ${s.lastPublishAt ?? null}, ${s.supportAccessAllowed ?? true}, ${s.createdAt ?? new Date()})
      returning id
    `,
    'store',
  )
}

/** The columns a status change writes (saas/stores/states.ts decides which). */
export interface StoreStatusPatch {
  status: StoreStatus
  trialEndsAt?: Date | null
  pastDueSince?: Date | null
  suspendedAt?: Date | null
  suspendedReason?: string | null
  suspendedByLabel?: string | null
  suspendedPreviousStatus?: StoreRow['suspended_previous_status']
  cancelledAt?: Date | null
  closedAt?: Date | null
  closedByLabel?: string | null
}

export const updateStoreStatus = async (tx: ScopedSql, id: string, patch: StoreStatusPatch): Promise<boolean> => {
  const rows = await tx<{ id: string }[]>`
    update store set
      status = ${patch.status},
      trial_ends_at = ${patch.trialEndsAt === undefined ? tx`trial_ends_at` : patch.trialEndsAt},
      past_due_since = ${patch.pastDueSince === undefined ? tx`past_due_since` : patch.pastDueSince},
      suspended_at = ${patch.suspendedAt === undefined ? tx`suspended_at` : patch.suspendedAt},
      suspended_reason = ${patch.suspendedReason === undefined ? tx`suspended_reason` : patch.suspendedReason},
      suspended_by_label = ${patch.suspendedByLabel === undefined ? tx`suspended_by_label` : patch.suspendedByLabel},
      suspended_previous_status = ${patch.suspendedPreviousStatus === undefined ? tx`suspended_previous_status` : patch.suspendedPreviousStatus},
      cancelled_at = ${patch.cancelledAt === undefined ? tx`cancelled_at` : patch.cancelledAt},
      closed_at = ${patch.closedAt === undefined ? tx`closed_at` : patch.closedAt},
      closed_by_label = ${patch.closedByLabel === undefined ? tx`closed_by_label` : patch.closedByLabel}
    where id = ${id}
    returning id
  `
  return rows.length > 0
}

export interface NewUser {
  partnerId: string
  email: string
  name: string
  status: UserRow['status']
  lastSignInAt?: Date | null
}

export const insertUser = async (tx: ScopedSql, u: NewUser): Promise<string> =>
  one(
    await tx<{ id: string }[]>`
      insert into "user" (partner_id, email, name, status, last_sign_in_at)
      values (${u.partnerId}, ${u.email}, ${u.name}, ${u.status}, ${u.lastSignInAt ?? null})
      returning id
    `,
    'user',
  )

export interface NewMembership {
  userId: string
  storeId: string
  sellerId?: string | null
  role: MembershipRole
  status: MembershipRow['status']
}

export const insertMembership = async (tx: ScopedSql, m: NewMembership): Promise<string> =>
  one(
    await tx<{ id: string }[]>`
      insert into membership (user_id, store_id, seller_id, role_key, status)
      values (${m.userId}, ${m.storeId}, ${m.sellerId ?? null}, ${m.role}, ${m.status})
      returning id
    `,
    'membership',
  )

export interface NewCustomDomain {
  storeId: string
  host: string
  status: HostStatus
  expectedCname: string
  foundCname?: string | null
  ownershipToken: string
  ownershipFound?: string | null
  checkedAt?: Date | null
}

export const insertCustomDomain = async (tx: ScopedSql, d: NewCustomDomain): Promise<string> =>
  one(
    await tx<{ id: string }[]>`
      insert into custom_domain (store_id, host, status, expected_cname, found_cname, ownership_token, ownership_found, checked_at)
      values (${d.storeId}, ${d.host}, ${d.status}, ${d.expectedCname}, ${d.foundCname ?? null}, ${d.ownershipToken}, ${d.ownershipFound ?? null}, ${d.checkedAt ?? null})
      returning id
    `,
    'custom_domain',
  )

export interface NewJob {
  storeId: string
  state: JobState
  steps: readonly ProvisioningStep[]
  step: ProvisioningStep
  stepStartedAt?: Date
  attempts?: number
  startedAt?: Date
  finishedAt?: Date | null
  lastError?: string | null
  details?: string | null
}

export const insertJob = async (tx: ScopedSql, j: NewJob): Promise<string> => {
  const id = one(
    await tx<{ id: string }[]>`
      insert into job (store_id, kind, state, steps, step, step_started_at, attempts, started_at, finished_at, last_error)
      values (${j.storeId}, 'provision-store', ${j.state}, ${pgArray(j.steps)}::text[], ${j.step}, ${j.stepStartedAt ?? j.startedAt ?? new Date()},
              ${j.attempts ?? 1}, ${j.startedAt ?? new Date()}, ${j.finishedAt ?? null}, ${j.lastError ?? null})
      returning id
    `,
    'job',
  )
  if (j.details) await tx`insert into job_detail (job_id, details) values (${id}, ${j.details})`
  return id
}

export const selectJobDetail = async (tx: ScopedSql, jobId: string): Promise<JobDetailRow | null> =>
  (await tx<JobDetailRow[]>`select * from job_detail where job_id = ${jobId}`)[0] ?? null

export const insertStoreNote = async (tx: ScopedSql, n: { storeId: string; staffUserId: string; text: string; createdAt?: Date }): Promise<string> =>
  one(
    await tx<{ id: string }[]>`
      insert into store_note (store_id, staff_user_id, text, created_at)
      values (${n.storeId}, ${n.staffUserId}, ${n.text}, ${n.createdAt ?? new Date()}) returning id
    `,
    'store_note',
  )

export interface StoreFilter {
  partnerId?: string | undefined
  status?: StoreStatus | readonly StoreStatus[] | undefined
  /** `own` is a store with its own frontend; the rest are build states (FIRST-RELEASE §5.1). */
  storefront?: BuildState | 'own' | undefined
  /** From the latest signup job, as saas/provisioning/stuck.ts derives it; `stuck` is a running step past its limit (decided on #43). */
  setup?: 'done' | 'running' | 'failed' | 'stuck' | 'cleaning' | undefined
  createdAfter?: Date | undefined
  /** Name, code, custom domain or owner email. */
  q?: string | undefined
  /** A Partner manager's list is their assigned partners' stores (ACCESS.md §5.4). */
  assignedTo?: string | undefined
  planId?: string | undefined
  /** What the store sells (store_category, DATA-MODEL §7.2). */
  categoryId?: string | undefined
  /** At 80% or more of some limit (ui/platform/FIRST-RELEASE.md §6.1). */
  nearLimit?: boolean | undefined
}

export interface KeysetPage {
  after?: Keyset | undefined
  before?: Keyset | undefined
}

/** FIRST-RELEASE §5.1's columns, one query, newest first by (created_at, id). */
export interface StoreListRow extends StoreRow {
  partner_name: string
  partner_state: string
  plan_name: string | null
  /** The store category's English name; null until the Owner picks. */
  category_name: string | null
  owner_id: string | null
  owner_name: string | null
  owner_email: string | null
  owner_status: UserRow['status'] | null
  owner_invitation_open: boolean
  domain_host: string | null
  domain_status: HostStatus | null
  job_id: string | null
  job_state: JobState | null
  job_step: ProvisioningStep | null
  job_steps: ProvisioningStep[] | null
  job_attempts: number | null
  job_step_started_at: Date | null
  job_started_at: Date | null
  job_last_error: string | null
  /** The limit the store is closest to, in percent of the plan version's value plus active overrides. */
  near_key: string | null
  near_percent: number | null
}

// The list's projection, shared with the single-row read so the two can never disagree.
const storeProjection = (tx: ScopedSql, now: Date) => tx`
  select s.*, p.name as partner_name, p.state as partner_state, pl.name as plan_name, sc.names ->> 'en' as category_name,
    o.id as owner_id, o.name as owner_name, o.email as owner_email, o.status as owner_status,
    exists (
      select 1 from invitation i where i.store_id = s.id and i.seller_id is null and i.role_key = 'owner' and i.accepted_at is null and i.revoked_at is null
    ) as owner_invitation_open,
    cd.host as domain_host, cd.status as domain_status,
    j.id as job_id, j.state as job_state, j.step as job_step, to_jsonb(j.steps) as job_steps, j.attempts as job_attempts,
    j.step_started_at as job_step_started_at, j.started_at as job_started_at, j.last_error as job_last_error,
    nr.key as near_key, nr.percent as near_percent
  from store s
  join partner p on p.id = s.partner_id
  left join plan pl on pl.id = s.plan_id
  left join store_category sc on sc.id = s.category_id
  left join lateral (
    select u.id, u.name, u.email, u.status from membership m join "user" u on u.id = m.user_id
    where m.store_id = s.id and m.seller_id is null and m.role_key = 'owner' and m.status <> 'removed' order by m.created_at limit 1
  ) o on true
  left join lateral (select host, status from custom_domain where store_id = s.id order by created_at desc limit 1) cd on true
  left join lateral (select * from job where store_id = s.id order by started_at desc limit 1) j on true
  left join lateral (${usageAgainstLimits(tx, tx`s.id`, tx`s.plan_id`, now)} order by percent desc nulls last limit 1) nr on true
`

// The UTC month the service's clock is in, never the database's (SAAS §6.2 meters).
const monthOf = (now: Date): string => `${now.toISOString().slice(0, 7)}-01`

// Usage against the bought plan version plus active overrides, this UTC month (DATA-MODEL §2.4).
// A limit plus its overrides is added as bigint and capped at Unlimited (2147483647, planKeys.ts): a plan near the
// maximum never overflows, and an Unlimited one is never near.
const usageAgainstLimits = (tx: ScopedSql, storeId: ReturnType<ScopedSql>, planId: ReturnType<ScopedSql>, now: Date) => tx`
  select u.key, used.n as used,
    least(e.amount::bigint + coalesce(ov.extra, 0), 2147483647)::int as cap,
    case when e.amount >= 2147483647 then 0 else (used.n * 100 / nullif(least(e.amount::bigint + coalesce(ov.extra, 0), 2147483647), 0))::int end as percent
  from store_usage u
  cross join lateral (select case when u.period_start is null or u.period_start = ${monthOf(now)}::date then u.used else 0 end as n) used
  join plan_entitlement e on e.plan_id = ${planId} and e.key = u.key and e.amount is not null
    and e.version = coalesce((select plan_version from store_subscription x where x.store_id = ${storeId}), (select version from plan where id = ${planId}))
  left join lateral (
    select sum(amount) as extra from store_limit_override o
    where o.store_id = ${storeId} and o.key = u.key and o.removed_at is null and (o.duration = 'always' or o.month = ${monthOf(now)}::date)
  ) ov on true
  where u.store_id = ${storeId} and u.key in ('products', 'staff', 'suppliers', 'ai_prompts', 'publish_now')
`

export interface UsageRow {
  key: 'products' | 'staff' | 'suppliers' | 'ai_prompts' | 'publish_now'
  used: number
  cap: number
  percent: number | null
}

export interface NearestLimitRow {
  store_id: string
  store_name: string
  key: UsageRow['key']
  used: number
  cap: number
  percent: number
  total: number
}

/** The stores at 80% or more of a limit, closest first, by the same measure as the list's `near` filter. */
export const selectNearestLimits = (
  tx: ScopedSql,
  partnerId: string,
  now: Date,
  limit: number,
  only: { planId?: string | undefined; country?: string | undefined } = {},
): Promise<NearestLimitRow[]> =>
  tx<NearestLimitRow[]>`
    select s.id as store_id, s.name as store_name, nr.key, nr.used, nr.cap, nr.percent, count(*) over ()::int as total
    from store s
    join lateral (${usageAgainstLimits(tx, tx`s.id`, tx`s.plan_id`, now)} order by percent desc nulls last limit 1) nr on true
    where s.partner_id = ${partnerId} and nr.percent >= 80
      ${only.planId ? tx`and s.plan_id = ${only.planId}` : tx``}
      ${only.country ? tx`and s.country = ${only.country}` : tx``}
    order by nr.percent desc, s.name
    limit ${limit}
  `

export const selectStoreUsage = (tx: ScopedSql, storeId: string, planId: string, now: Date): Promise<UsageRow[]> =>
  tx<UsageRow[]>`${usageAgainstLimits(tx, tx`${storeId}::uuid`, tx`${planId}::uuid`, now)} order by u.key`

export const selectStoreListRow = async (tx: ScopedSql, id: string, now: Date): Promise<StoreListRow | null> =>
  (await tx<StoreListRow[]>`${storeProjection(tx, now)} where s.id = ${id}`)[0] ?? null

/** The store's repo, for the Admin console (0366); platform scope only. */
export const selectStaffStoreRepo = async (tx: ScopedSql, storeId: string): Promise<string | null> =>
  (await tx<{ repo: string | null }[]>`select staff_store_repo(${storeId}) as repo`)[0]?.repo ?? null

/** The latest job `j` is running and its step has outlasted its allowance (SAAS.md §5). */
export const stuckJobPredicate = (tx: ScopedSql, stuckAfterMinutes: Readonly<Record<ProvisioningStep, number>>, now: Date) =>
  tx`(j.state = 'running' and j.step_started_at < ${now}::timestamptz - ((${JSON.stringify(stuckAfterMinutes)}::text::jsonb ->> j.step) || ' minutes')::interval)`

export const selectStores = async (
  tx: ScopedSql,
  filter: StoreFilter,
  page: KeysetPage,
  limit: number,
  stuckAfterMinutes: Readonly<Record<ProvisioningStep, number>>,
  now: Date,
): Promise<StoreListRow[]> => {
  const backwards = page.before !== undefined
  const q = filter.q ? likePattern(filter.q) : null
  const stuck = stuckJobPredicate(tx, stuckAfterMinutes, now)
  const rows = await tx<StoreListRow[]>`
    ${storeProjection(tx, now)}
    where true
      ${filter.partnerId !== undefined ? tx`and s.partner_id = ${filter.partnerId}` : tx``}
      ${filter.assignedTo !== undefined ? tx`and s.partner_id in (select partner_id from staff_partner_assignment a where a.staff_user_id = ${filter.assignedTo} and a.removed_at is null)` : tx``}
      ${typeof filter.status === 'string' ? tx`and s.status = ${filter.status}` : tx``}
      ${Array.isArray(filter.status) ? tx`and s.status = any(${pgArray(filter.status)}::text[])` : tx``}
      ${filter.storefront === 'own' ? tx`and s.storefront_kind = 'own'` : tx``}
      ${filter.storefront !== undefined && filter.storefront !== 'own' ? tx`and s.build_state = ${filter.storefront}` : tx``}
      ${filter.setup === 'done' ? tx`and (j.id is null or j.state in ('done', 'undone'))` : tx``}
      ${filter.setup === 'failed' ? tx`and j.state = 'failed'` : tx``}
      ${filter.setup === 'cleaning' ? tx`and j.state = 'cleaning'` : tx``}
      ${filter.setup === 'stuck' ? tx`and ${stuck}` : tx``}
      ${filter.setup === 'running' ? tx`and j.state = 'running' and not ${stuck}` : tx``}
      ${filter.createdAfter !== undefined ? tx`and s.created_at >= ${filter.createdAfter}` : tx``}
      ${filter.planId !== undefined ? tx`and s.plan_id = ${filter.planId}` : tx``}
      ${filter.categoryId !== undefined ? tx`and s.category_id = ${filter.categoryId}` : tx``}
      ${filter.nearLimit === true ? tx`and nr.percent >= 80` : tx``}
      ${q !== null ? tx`and (s.name ilike ${q} or s.code ilike ${q} or cd.host ilike ${q} or o.email ilike ${q})` : tx``}
      ${page.after !== undefined ? tx`and s.created_at <= ${page.after.occurredAt} and (s.created_at, s.id) < (${page.after.occurredAt}, ${page.after.id}::uuid)` : tx``}
      ${page.before !== undefined ? tx`and s.created_at >= ${page.before.occurredAt} and (s.created_at, s.id) > (${page.before.occurredAt}, ${page.before.id}::uuid)` : tx``}
    ${backwards ? tx`order by s.created_at asc, s.id asc` : tx`order by s.created_at desc, s.id desc`}
    limit ${pageLimit(limit) + 1}
  `
  return backwards ? rows.reverse() : rows
}

/** A store's Owners whose membership and account are both active, oldest first: who a store notice goes to. */
export const selectActiveStoreOwnerEmails = async (tx: ScopedSql, storeId: string, limit: number): Promise<string[]> =>
  (
    await tx<{ email: string }[]>`
      select u.email from membership m join "user" u on u.id = m.user_id
      where m.store_id = ${storeId} and m.seller_id is null and m.role_key = 'owner' and m.status = 'active' and u.status = 'active'
      order by m.created_at limit ${limit}
    `
  ).map((r) => r.email)

export interface UserPhoneRow {
  phone: string | null
  phone_verified_channel: 'whatsapp' | 'sms' | null
}

/** A merchant's number and how it was proven; staff only, the one role granted these columns (migration 0459). */
export const selectUserPhone = async (tx: ScopedSql, userId: string): Promise<UserPhoneRow | null> =>
  (await tx<UserPhoneRow[]>`select phone, phone_verified_channel from "user" where id = ${userId}`)[0] ?? null

export const selectStore = async (tx: ScopedSql, id: string): Promise<StoreRow | null> =>
  (await tx<StoreRow[]>`select * from store where id = ${id}`)[0] ?? null

export interface StorePerson extends MembershipRow {
  name: string
  email: string
  user_status: UserRow['status']
  last_sign_in_at: Date | null
  seller_name: string | null
}

/** Everyone in the store, merchant side and each supplier's team (FIRST-RELEASE §5.2 Users). */
export const selectStorePeople = (tx: ScopedSql, storeId: string, limit = maxPageSize): Promise<StorePerson[]> =>
  tx<StorePerson[]>`
    select m.*, u.name, u.email, u.status as user_status, u.last_sign_in_at, se.name as seller_name
    from membership m
    join "user" u on u.id = m.user_id
    left join seller se on se.id = m.seller_id
    where m.store_id = ${storeId} and m.status <> 'removed'
    order by case m.role_key when 'owner' then 0 when 'manager' then 1 when 'staff' then 2 when 'supplier-admin' then 3 else 4 end,
      se.name nulls first, u.name
    limit ${limit}
  `

export const selectCustomDomains = (tx: ScopedSql, storeId: string): Promise<CustomDomainRow[]> =>
  tx<CustomDomainRow[]>`select * from custom_domain where store_id = ${storeId} order by created_at desc limit ${maxPageSize}`

export const selectStoreNotes = (tx: ScopedSql, storeId: string): Promise<(StoreNoteRow & { by_name: string })[]> =>
  tx<(StoreNoteRow & { by_name: string })[]>`
    select n.*, st.name as by_name from store_note n join staff_user st on st.id = n.staff_user_id
    where n.store_id = ${storeId} order by n.created_at desc limit ${maxPageSize}
  `

/** The partners the Stores filter offers, those the caller's scope sees, capped like every list. */
export const selectPartnerNames = (tx: ScopedSql, assignedTo?: string): Promise<{ id: string; name: string }[]> =>
  tx<{ id: string; name: string }[]>`
    select id, name from partner
    where true
      ${assignedTo !== undefined ? tx`and id in (select partner_id from staff_partner_assignment a where a.staff_user_id = ${assignedTo} and a.removed_at is null)` : tx``}
    order by name
    limit ${maxPageSize}
  `

export interface StoreInvitationRow {
  id: string
  store_id: string
  email: string
  role_key: string
  expires_at: Date
  accepted_at: Date | null
  revoked_at: Date | null
  created_at: Date
}

/** The store Owner's open invitation, if they have not accepted yet. */
export const selectOpenStoreInvitation = async (tx: ScopedSql, storeId: string): Promise<StoreInvitationRow | null> =>
  (
    await tx<StoreInvitationRow[]>`
      select id, store_id, email, role_key, expires_at, accepted_at, revoked_at, created_at from invitation
      where store_id = ${storeId} and seller_id is null and role_key = 'owner' and accepted_at is null and revoked_at is null
      order by created_at desc limit 1
    `
  )[0] ?? null

export const revokeStoreInvitation = async (tx: ScopedSql, id: string, now: Date): Promise<void> => {
  await tx`update invitation set revoked_at = ${now} where id = ${id} and revoked_at is null`
}

export const insertStoreInvitation = async (tx: ScopedSql, i: { storeId: string; email: string; role: string; expiresAt: Date; invitedByLabel: string }): Promise<string> =>
  one(
    await tx<{ id: string }[]>`
      insert into invitation (store_id, email, role_key, expires_at, invited_by_label)
      values (${i.storeId}, ${i.email}, ${i.role}, ${i.expiresAt}, ${i.invitedByLabel}) returning id
    `,
    'invitation',
  )

export const selectCustomDomainById = async (tx: ScopedSql, id: string): Promise<CustomDomainRow | null> =>
  (await tx<CustomDomainRow[]>`select * from custom_domain where id = ${id}`)[0] ?? null

/** Locks the row for the rest of the transaction, so two checks at once agree on what changed. */
export const selectCustomDomainForUpdate = async (tx: ScopedSql, id: string): Promise<CustomDomainRow | null> =>
  (await tx<CustomDomainRow[]>`select * from custom_domain where id = ${id} for update`)[0] ?? null

export const updateCustomDomainCheck = async (tx: ScopedSql, id: string, check: { status: HostStatus; foundCname: string | null; ownershipFound: string | null; checkedAt: Date }): Promise<void> => {
  await tx`
    update custom_domain set status = ${check.status}, found_cname = ${check.foundCname}, ownership_found = ${check.ownershipFound}, checked_at = ${check.checkedAt}
    where id = ${id}
  `
}

/** Merchant domains Cloudflare is still verifying or issuing, not checked since `before` (SAAS §8). */
export const selectDueCustomDomains = (tx: ScopedSql, before: Date, limit: number): Promise<{ id: string; store_id: string; partner_id: string | null }[]> =>
  tx<{ id: string; store_id: string; partner_id: string | null }[]>`
    select d.id, d.store_id, s.partner_id from custom_domain d join store s on s.id = d.store_id
    where d.status in ('verifying', 'issuing') and (d.checked_at is null or d.checked_at < ${before})
    order by d.checked_at nulls first, d.id
    limit ${limit}
  `

/** The first time a store's own domain connects; never moved or cleared after (ACCESS.md §8, #1340). */
export const markStoreDomainConnected = async (tx: ScopedSql, storeId: string, at: Date): Promise<void> => {
  await tx`update store set domain_connected_at = ${at} where id = ${storeId} and domain_connected_at is null`
}

/** Locks the row for the rest of the transaction, so two staff cannot both suspend or restore at once. */
export const selectStoreForUpdate = async (tx: ScopedSql, id: string): Promise<StoreRow | null> =>
  (await tx<StoreRow[]>`select * from store where id = ${id} for update`)[0] ?? null

/** Who is in the store, by role (FIRST-RELEASE §5.2 Overview), one query. */
export const selectStoreCounts = async (tx: ScopedSql, storeId: string): Promise<{ people: number; owners: number; managers: number; staff: number; suppliers: number }> => {
  const [row] = await tx<{ people: number; owners: number; managers: number; staff: number; suppliers: number }[]>`
    select
      count(*)::int as people,
      count(*) filter (where m.seller_id is null and m.role_key = 'owner')::int as owners,
      count(*) filter (where m.seller_id is null and m.role_key = 'manager')::int as managers,
      count(*) filter (where m.seller_id is null and m.role_key = 'staff')::int as staff,
      (select count(*)::int from seller se where se.store_id = ${storeId}) as suppliers
    from membership m where m.store_id = ${storeId} and m.status not in ('suspended', 'removed')
  `
  return row ?? { people: 0, owners: 0, managers: 0, staff: 0, suppliers: 0 }
}

export const updateStorePlan = async (tx: ScopedSql, storeId: string, planId: string): Promise<void> => {
  await tx`update store set plan_id = ${planId} where id = ${storeId}`
}

export const selectLatestJobForUpdate = async (tx: ScopedSql, storeId: string): Promise<JobRow | null> =>
  (await tx<JobRow[]>`select * from job where store_id = ${storeId} order by started_at desc limit 1 for update`)[0] ?? null

/** The job's current step starts again; the steps before it, and the store's data, stay as they are. */
export const restartJobStep = async (tx: ScopedSql, jobId: string, at: Date): Promise<number> =>
  (await tx<{ attempts: number }[]>`
    update job set state = 'running', step_started_at = ${at}, attempts = attempts + 1, finished_at = null, last_error = null
    where id = ${jobId} returning attempts
  `)[0]?.attempts ?? 0

/** Only a partner that bills its merchants itself sets this; the caller checks the mode, 0014's trigger too. */
export const updateStoreBillingStatus = async (tx: ScopedSql, storeId: string, status: 'active' | 'past_due' | 'suspended'): Promise<boolean> =>
  (await tx`update store set billing_status = ${status} where id = ${storeId} and status not in ('cancelled', 'closed') returning id`).length > 0
