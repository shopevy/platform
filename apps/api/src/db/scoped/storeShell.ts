import type { PageWindow } from '#core/paging'
import type { ScopedSql } from './index'

// What the portal's shell reads about the signed-in person and the acting store (FIRST-RELEASE
// §3, §19: `myStores`, `storeState`).

export interface MembershipChoiceRow {
  membership_id: string
  store_id: string
  store_name: string
  role_key: string
  seller_id: string | null
  seller_name: string | null
  access_level: string | null
  created_at: Date
}

/**
 * The person's memberships in this partner's open stores, newest first (`system` scope: a
 * person's stores span the partner, and the read is held to their own user id and partner).
 */
export const selectMyMemberships = async (tx: ScopedSql, userId: string, partnerId: string, window: PageWindow): Promise<MembershipChoiceRow[]> =>
  tx<MembershipChoiceRow[]>`
    select m.id as membership_id, s.id as store_id, s.name as store_name, m.role_key, m.seller_id, se.name as seller_name, se.access_level, m.created_at
    from membership m
    join store s on s.id = m.store_id
    left join seller se on se.id = m.seller_id
    where m.user_id = ${userId} and m.status = 'active' and m.paused_by is null and s.partner_id = ${partnerId} and s.status <> 'closed'
      and (m.seller_id is null or (se.status = 'active' and se.paused_by is null))
      and ${window.after ? tx`(m.created_at, m.id) < (${window.after.occurredAt}, ${window.after.id})` : tx`true`}
      and ${window.before ? tx`(m.created_at, m.id) > (${window.before.occurredAt}, ${window.before.id})` : tx`true`}
    order by m.created_at ${window.before && !window.after ? tx`asc` : tx`desc`}, m.id ${window.before && !window.after ? tx`asc` : tx`desc`}
    limit ${window.limit + 1}
  `

export interface StoreStateRow {
  status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled'
  /** On trial, or when a trial ended unpaid; null once a plan was paid for, though the store keeps the date. */
  trial_ends_at: Date | null
  past_due_since: Date | null
  job_state: 'running' | 'failed' | 'cleaning' | 'done' | 'undone' | null
  job_step: string | null
}

/** The acting store's own state, read in its scope, with its newest provisioning job. */
export const selectStoreState = async (tx: ScopedSql, storeId: string): Promise<StoreStateRow | null> => {
  const rows = await tx<StoreStateRow[]>`
    select s.status, case when s.status = 'trial' or sub.trial_ends_at is not null then s.trial_ends_at end as trial_ends_at, s.past_due_since, j.state as job_state, j.step as job_step
    from store s
    left join store_subscription sub on sub.store_id = s.id
    left join lateral (select state, step from job where store_id = s.id and kind = 'provision-store' order by started_at desc limit 1) j on true
    where s.id = ${storeId}
  `
  return rows[0] ?? null
}

/** The plan a trial store has paid for, starting when the trial ends (SAAS §7.4); system scope, for its Owners only. */
export const selectTrialPlan = async (tx: ScopedSql, storeId: string): Promise<string | null> =>
  (
    await tx<{ name: string }[]>`
      select p.name from store_subscription sub join plan p on p.id = sub.next_plan_id
      where sub.store_id = ${storeId} and sub.status = 'trial' and sub.paid_by_subscription
    `
  )[0]?.name ?? null

export interface OpenSupportRow {
  agent_name: string
  partner_name: string
  expires_at: Date
}

/** The acting store's open support session, read in its own scope (migrations/0036 `open_support_banner`). */
export const selectOpenSupportSession = async (tx: ScopedSql, now: Date): Promise<OpenSupportRow | null> => {
  const rows = await tx<OpenSupportRow[]>`select partner_name, agent_name, expires_at from open_support_banner(${now})`
  return rows[0] ?? null
}

/** The person's seats this partner's stores have paused for their plan (SAAS §6.2, #1841), by store name; `system` scope, as `selectMyMemberships`. */
export const selectMyPausedStores = async (tx: ScopedSql, userId: string, partnerId: string): Promise<string[]> =>
  (
    await tx<{ name: string }[]>`
      select distinct s.name from membership m join store s on s.id = m.store_id left join seller se on se.id = m.seller_id
      where m.user_id = ${userId} and m.status = 'active' and s.partner_id = ${partnerId} and s.status <> 'closed'
        and (m.paused_by is not null or (se.status = 'active' and se.paused_by is not null))
      order by s.name limit 20
    `
  ).map((r) => r.name)
