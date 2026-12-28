import { type ShopDomain } from '#core/shopHosts'
import { pgArray, type ScopedSql } from './index'
import { addUsage } from './storeAccount'
import { primaryHostOf } from './shopCaller'

// Publish runs, the live pointer and the versions (DATA-MODEL §7.8, storefront LIVE-SHOP.md §4), always in system scope:
// only the publish-storefront Workflow and the jobs around it write them.

export type PublishKind = 'manual' | 'automatic' | 'staff' | 'design' | 'page' | 'upgrade' | 'security' | 'rollback' | 'repo'
export type RunState = 'queued' | 'building' | 'checking' | 'checked' | 'deploying' | 'live' | 'failed' | 'rolled_back'
export const activeStates = ['building', 'checking', 'deploying'] as const satisfies readonly RunState[]

export interface RunRow {
  id: string
  store_id: string
  partner_id: string
  kind: PublishKind
  state: RunState
  commit: string
  template: string
  core_version: string
  started_by_kind: 'user' | 'staff' | 'system'
  started_by_id: string | null
  /** Set once the pointer moved to this build; the run stays deploying until its post-deploy checks pass (LIVE-SHOP §4 step 10). */
  switched_at: Date | null
  previous_build_id: string | null
  /** A page run's input (LIVE-SHOP §7): the addresses it renders and those whose files it leaves out. */
  render: PageRender | null
}

export interface PageRender {
  pages: string[]
  drop: string[]
}

export interface QueuedRun {
  id: string
  kind: PublishKind
  render: PageRender | null
}

export interface NewRun {
  storeId: string
  kind: PublishKind
  commit: string
  template: string
  coreVersion: string
  usesAllowance: boolean
  startedBy: { kind: 'user' | 'staff' | 'system'; id: string | null }
  at: Date
  render?: PageRender | undefined
  /** The upgrade bot's builds (ARCHITECTURE §7): a major's, checked and never uploaded; the baseline fallback's. */
  checkOnly?: boolean | undefined
  baseline?: boolean | undefined
}

/** The store's storefront row, locked, so two publishes or a publish and a go back take turns. */
export const lockStorefront = async (tx: ScopedSql, storeId: string): Promise<{ live_build_id: string | null; partner_id: string } | null> =>
  (
    await tx<{ live_build_id: string | null; partner_id: string }[]>`
      select f.live_build_id, s.partner_id from storefront f join store s on s.id = f.store_id where f.store_id = ${storeId} for update of f`
  )[0] ?? null

/** The run waiting behind the running one, if there is one: a second press during a run is the same run (SAAS §9.1). */
export const selectQueuedRun = async (tx: ScopedSql, storeId: string): Promise<QueuedRun | null> =>
  (await tx<QueuedRun[]>`select id, kind, render from publish_run where store_id = ${storeId} and state = 'queued'`)[0] ?? null

/** A waiting page run takes more addresses (one render for a burst of saves, SAAS §9.1). */
export const setQueuedRender = async (tx: ScopedSql, storeId: string, runId: string, render: PageRender): Promise<void> => {
  await tx`update publish_run set render = ${tx.json({ pages: render.pages, drop: render.drop })} where id = ${runId} and store_id = ${storeId} and state = 'queued' and kind = 'page'`
}

/**
 * A page or catalogue run builds the live commit as it is when it starts, not as it was when asked for (LIVE-SHOP §7), so
 * one queued behind a pushed commit (#968) builds that commit.
 */
export const followLiveBuild = async (tx: ScopedSql, storeId: string, runId: string, live: Pick<RunRow, 'commit' | 'template' | 'core_version'>): Promise<void> => {
  await tx`
    update publish_run set commit = ${live.commit}, template = ${live.template}, core_version = ${live.core_version}
    where id = ${runId} and store_id = ${storeId} and kind in ('page', 'manual', 'automatic') and state = 'queued'`
}

/** A waiting run of the live commit, or an older push, becomes the push behind it, which builds a fresh snapshot anyway. */
export const takeQueuedRun = async (tx: ScopedSql, storeId: string, runId: string, commit: string): Promise<void> => {
  await tx`
    update publish_run set kind = 'repo', render = null, commit = ${commit}, uses_allowance = false
    where id = ${runId} and store_id = ${storeId} and state = 'queued' and kind in ('page', 'manual', 'automatic', 'repo')`
}

/** Whether `commit` is queued or building already, so a push GitHub delivers twice starts it once. */
export const hasRunOfCommit = async (tx: ScopedSql, storeId: string, commit: string): Promise<boolean> =>
  (await tx<{ id: string }[]>`select id from publish_run where store_id = ${storeId} and commit = ${commit} and state in ('queued', 'building', 'checking', 'deploying')`).length > 0

/** A waiting page run becomes the full publish pressed behind it, which renders every page anyway. */
export const widenQueuedRun = async (tx: ScopedSql, storeId: string, runId: string, run: Omit<NewRun, 'storeId' | 'at' | 'render'>): Promise<void> => {
  await tx`
    update publish_run set kind = ${run.kind}, render = null, commit = ${run.commit}, template = ${run.template}, core_version = ${run.coreVersion},
      uses_allowance = ${run.usesAllowance}, started_by_kind = ${run.startedBy.kind}, started_by_id = ${run.startedBy.id}
    where id = ${runId} and store_id = ${storeId} and state = 'queued' and kind = 'page'`
}

export const hasActiveRun = async (tx: ScopedSql, storeId: string): Promise<boolean> =>
  (await tx<{ id: string }[]>`select id from publish_run where store_id = ${storeId} and state in ('building', 'checking', 'deploying')`).length > 0

export const insertQueuedRun = async (tx: ScopedSql, run: NewRun): Promise<string> => {
  const [row] = await tx<{ id: string }[]>`
    insert into publish_run (store_id, kind, commit, template, core_version, uses_allowance, started_by_kind, started_by_id, created_at, render, check_only, baseline)
    values (${run.storeId}, ${run.kind}, ${run.commit}, ${run.template}, ${run.coreVersion}, ${run.usesAllowance}, ${run.startedBy.kind}, ${run.startedBy.id}, ${run.at},
      ${run.render ? tx.json({ pages: run.render.pages, drop: run.render.drop }) : null}, ${run.checkOnly ?? false}, ${run.baseline ?? false})
    returning id`
  if (!row) throw new Error('publish_run: insert returned nothing')
  return row.id
}

export const selectRun = async (tx: ScopedSql, runId: string): Promise<RunRow | null> =>
  (
    await tx<RunRow[]>`
      select r.id, r.store_id, s.partner_id, r.kind, r.state, r.commit, r.template, r.core_version, r.started_by_kind, r.started_by_id,
        r.switched_at, r.previous_build_id, r.render
      from publish_run r join store s on s.id = r.store_id where r.id = ${runId}`
  )[0] ?? null

/** Queued → building, and the console's mirror with it (DATA-MODEL §7.8); the build id's 2 hours start here. */
export const startRun = async (tx: ScopedSql, run: RunRow, at: Date): Promise<void> => {
  await tx`update publish_run set state = 'building', started_at = ${at} where id = ${run.id} and state = 'queued'`
  // What a full publish froze: going live, it clears the store's change marks only if nothing changed since (#318).
  if (run.kind !== 'page') await tx`update publish_run set change_seq = (select change_seq from storefront where store_id = ${run.store_id}) where id = ${run.id}`
  await tx`update store set build_state = 'building', last_build_at = ${at} where id = ${run.store_id}`
}

/**
 * The switch (LIVE-SHOP §4 step 9 item 3): the pointer and the new version in one transaction; the run stays deploying
 * until its post-deploy checks pass (`confirmLive`) or fail (`rollBackRun`). Returns the version's number.
 */
export const switchLive = async (tx: ScopedSql, run: RunRow, previous: string | null, at: Date): Promise<number> => {
  await tx`update storefront set live_build_id = ${run.id} where store_id = ${run.store_id}`
  await tx`update publish_run set switched_at = ${at}, previous_build_id = ${previous} where id = ${run.id}`
  // A page render is the live version's own build again, not a version of its own (LIVE-SHOP §7).
  if (run.kind === 'page') {
    const [kept] = await tx<{ number: number }[]>`update design_version set build_id = ${run.id} where store_id = ${run.store_id} and state = 'live' returning number`
    if (!kept) throw new Error('design_version: a page render with no live version')
    return kept.number
  }
  await tx`update design_version set state = 'kept' where store_id = ${run.store_id} and state = 'live'`
  const [version] = await tx<{ number: number }[]>`
    insert into design_version (store_id, number, commit, template, core_version, build_id, published_by, published_at, state)
    select ${run.store_id}, coalesce(max(number), 0) + 1, ${run.commit}, ${run.template}, ${run.core_version}, ${run.id},
      ${run.started_by_kind === 'user' ? run.started_by_id : null}, ${at}, 'live'
    from design_version where store_id = ${run.store_id}
    returning number`
  if (!version) throw new Error('design_version: insert returned nothing')
  return version.number
}

/** The switched build passed its post-deploy checks: the run and the console's mirror say live. */
export const confirmLive = async (tx: ScopedSql, run: RunRow, at: Date): Promise<void> => {
  await tx`update publish_run set state = 'live', finished_at = ${at} where id = ${run.id} and state = 'deploying'`
  // The draft's changes up to the published one stayed live; later ones stay to publish (ARCHITECTURE §4.2 step 4). Not
  // at the switch: a rollback must leave them all still to publish.
  await tx`
    update design_draft set commits = coalesce(commits[array_position(commits, ${run.commit}::text) + 1:], commits)
    where store_id = ${run.store_id} and array_position(commits, ${run.commit}::text) is not null`
  // A draft published to its head is the live version now: no draft, as after Discard (#318, AI-STUDIO §6 step 4).
  if (run.kind === 'design') await tx`delete from design_draft where store_id = ${run.store_id} and head_commit = ${run.commit}`
  await tx`update store set build_state = 'live', last_publish_at = ${at}, core_version = ${run.core_version} where id = ${run.store_id}`
  if (run.kind === 'page') return
  // SAAS §9.1: the changes the publish carried are no longer waiting; if more came after it froze them (#318), they wait
  // from the freeze (#1487), and the next automatic publish is worked out again from that.
  await tx`
    update storefront f set
      changes_since = case when f.change_seq = r.change_seq then null else coalesce(r.started_at, f.changes_since) end,
      changed_kinds = case when f.change_seq = r.change_seq then '{}' else f.changed_kinds end,
      changed_count = case when f.change_seq = r.change_seq then 0 else f.changed_count end,
      changed_product_ids = case when f.change_seq = r.change_seq then '{}' else f.changed_product_ids end,
      next_auto_publish_at = null
    from publish_run r
    where f.store_id = ${run.store_id} and r.id = (select coalesce(attempt_of, id) from publish_run where id = ${run.id})`
  // A "Publish now" press counts once it is live, never when refused, failed or rolled back (SAAS §6.2); an attempt
  // that went live in its place counts as its press.
  const [press] = await tx<{ uses_allowance: boolean }[]>`select uses_allowance from publish_run where id = (select coalesce(attempt_of, id) from publish_run where id = ${run.id})`
  if (press?.uses_allowance) await addUsage(tx, run.store_id, 'publish_now', 1, monthStart(at), at)
  // The merchant republished: their own theme is back, and a major it was waiting for is taken (ARCHITECTURE §7).
  if (run.kind === 'design') {
    await tx`
      update storefront set theme_mode = 'own', baseline_reason = null, baseline_from_build_id = null,
        core_upgrade_version = case when core_version_key(core_upgrade_version) <= core_version_key(${run.core_version}) then null else core_upgrade_version end,
        core_upgrade_commit = case when core_version_key(core_upgrade_version) <= core_version_key(${run.core_version}) then null else core_upgrade_commit end
      where store_id = ${run.store_id}`
  }
}

/** The build whose asset folder a new build's pages load from: the live build's own, or the one it inherited. */
export const selectAssetsBuild = async (tx: ScopedSql, buildId: string): Promise<string | null> =>
  (await tx<{ id: string }[]>`select coalesce(assets_build_id, id) as id from publish_run where id = ${buildId}`)[0]?.id ?? null

export const setAssetsBuild = async (tx: ScopedSql, runId: string, assetsBuildId: string): Promise<void> => {
  await tx`update publish_run set assets_build_id = ${assetsBuildId} where id = ${runId}`
}

/** Whether a build's folders are still in the buckets (clean-up hasn't removed them, LIVE-SHOP §4 step 11). */
export const buildFilesKept = async (tx: ScopedSql, buildId: string): Promise<boolean> =>
  (await tx<{ id: string }[]>`select id from publish_run where id = ${buildId} and files_deleted_at is null`).length > 0

/** The store's live build, the pointer itself (LIVE-SHOP §4 step 9), unlocked. */
export const selectLiveBuildId = async (tx: ScopedSql, storeId: string): Promise<string | null> =>
  (await tx<{ live_build_id: string | null }[]>`select live_build_id from storefront where store_id = ${storeId}`)[0]?.live_build_id ?? null

/** The store's IndexNow key, which its hosts serve at /{key}.txt (ARCHITECTURE §8). */
export const selectIndexNowKey = async (tx: ScopedSql, storeId: string): Promise<string | null> =>
  (await tx<{ indexnow_key: string }[]>`select indexnow_key from storefront where store_id = ${storeId}`)[0]?.indexnow_key ?? null

/** The number of the version a build is, if it is one. */
export const versionOfBuild = async (tx: ScopedSql, buildId: string): Promise<number | null> =>
  (await tx<{ number: number }[]>`select number from design_version where build_id = ${buildId} order by number desc limit 1`)[0]?.number ?? null

export const recordChecks = async (tx: ScopedSql, runId: string, checks: readonly { name: string; result: string; detail: string }[]): Promise<void> => {
  await tx`update publish_run set checks = ${tx.json(checks.map((c) => ({ name: c.name, result: c.result, detail: c.detail })))} where id = ${runId}`
}

/**
 * The automatic rollback (LIVE-SHOP §4 step 10): the pointer moves back to the build this run replaced, with no rebuild;
 * the run's version is withdrawn and the one before it is live again. Returns both versions' numbers, where there are any.
 */
export const rollBackRun = async (tx: ScopedSql, run: RunRow, error: string, at: Date): Promise<{ withdrawn: number | null; back: number | null }> => {
  const previous = run.previous_build_id
  const withdrawn = await versionOfBuild(tx, run.id)
  await tx`update storefront set live_build_id = ${previous} where store_id = ${run.store_id}`
  await tx`update publish_run set state = 'rolled_back', error = ${error}, rolled_back_at = ${at}, finished_at = ${at} where id = ${run.id}`
  if (run.kind === 'page' && previous) {
    await tx`update design_version set build_id = ${previous} where build_id = ${run.id}`
    return { withdrawn: null, back: withdrawn }
  }
  await tx`update design_version set state = 'kept' where build_id = ${run.id}`
  const [back] = previous
    ? await tx<{ id: string; number: number }[]>`
        update design_version set state = 'live'
        where id = (select id from design_version where store_id = ${run.store_id} and build_id = ${previous} order by number desc limit 1)
        returning id, number`
    : []
  // A draft based on the withdrawn version is based on the one live again.
  await tx`update design_draft set base_version_id = ${back?.id ?? null} where base_version_id in (select id from design_version where build_id = ${run.id})`
  await tx`delete from design_version where build_id = ${run.id}`
  await tx`
    update store set build_state = case when ${previous}::uuid is null then 'failed' else 'live' end,
      core_version = coalesce((select core_version from publish_run where id = ${previous}), core_version)
    where id = ${run.store_id}`
  return { withdrawn, back: back?.number ?? null }
}

/** A check-only build passed (ARCHITECTURE §7): nothing went live, so the mirror says what it said before the run. */
export const finishChecked = async (tx: ScopedSql, run: RunRow, at: Date): Promise<void> => {
  await tx`update publish_run set finished_at = coalesce(finished_at, ${at}) where id = ${run.id}`
  await tx`
    update store set build_state = case when (select live_build_id from storefront where store_id = ${run.store_id}) is null then 'failed' else 'live' end
    where id = ${run.store_id}
      and not exists (select 1 from publish_run where store_id = ${run.store_id} and id <> ${run.id} and state in ('building', 'checking', 'deploying'))`
}

/** Where a run ended, or stands, for the upgrade bot that waits on it. */
export const selectRunOutcome = async (tx: ScopedSql, storeId: string, runId: string): Promise<{ state: RunState; error: string | null } | null> =>
  (await tx<{ state: RunState; error: string | null }[]>`select state, error from publish_run where id = ${runId} and store_id = ${storeId}`)[0] ?? null

/** A failed run leaves the live build as it was; the mirror says live again when there is one (SAAS §9.1). */
export const failRun = async (tx: ScopedSql, run: RunRow, error: string, at: Date): Promise<void> => {
  await tx`update publish_run set state = 'failed', error = ${error}, finished_at = ${at} where id = ${run.id} and state not in ('live', 'failed', 'rolled_back')`
  // While another run builds, the mirror keeps saying so.
  await tx`
    update store set build_state = case when (select live_build_id from storefront where store_id = ${run.store_id}) is null then 'failed' else 'live' end
    where id = ${run.store_id}
      and not exists (select 1 from publish_run where store_id = ${run.store_id} and id <> ${run.id} and state in ('building', 'checking', 'deploying'))`
}

export interface VersionRow {
  id: string
  number: number
  commit: string
  template: string
  core_version: string
  build_id: string
  state: 'live' | 'kept'
  files_deleted: boolean
}

export const selectVersion = async (tx: ScopedSql, storeId: string, versionId: string): Promise<VersionRow | null> =>
  (
    await tx<VersionRow[]>`
      select v.id, v.number, v.commit, v.template, v.core_version, v.build_id, v.state, r.files_deleted_at is not null as files_deleted
      from design_version v join publish_run r on r.id = v.build_id
      where v.store_id = ${storeId} and v.id = ${versionId}`
  )[0] ?? null

/** Go back (SAAS §9.2): the pointer moves to a kept build, which becomes the live version, and the draft starts from it. */
export const moveLiveTo = async (tx: ScopedSql, storeId: string, version: VersionRow, at: Date): Promise<void> => {
  await tx`update storefront set live_build_id = ${version.build_id} where store_id = ${storeId}`
  await tx`update design_version set state = 'kept' where store_id = ${storeId} and state = 'live'`
  await tx`update design_version set state = 'live' where id = ${version.id}`
  // The draft is now the live version, as after Discard: no row, so the preview shows the live code (#318, AI-STUDIO §5).
  await tx`delete from design_draft where store_id = ${storeId}`
  await tx`update store set build_state = 'live', last_publish_at = ${at}, core_version = ${version.core_version} where id = ${storeId}`
}

/** The newest security release of core above `version`, which a version gone back to is rebuilt on (SAAS §9.2). */
export const selectNewerSecurityCore = async (tx: ScopedSql, version: string): Promise<string | null> =>
  (
    await tx<{ version: string }[]>`
      select version from core_release where security and core_version_key(version) > core_version_key(${version})
      order by core_version_key(version) desc limit 1`
  )[0]?.version ?? null

/** The address a shopper reaches the store on: its primary one (SAAS §8), else a live domain of its own. */
export const selectStorefrontHost = async (tx: ScopedSql, storeId: string, shopDomain: ShopDomain | null): Promise<string | null> => {
  const [row] = await tx<{ host: string | null }[]>`select ${storefrontHostOf(tx, shopDomain)} as host from store s where s.id = ${storeId}`
  return row?.host ?? null
}

/** `selectStorefrontHost`'s answer for the store `s` in the query around it, so a list asks once for every row. */
export const storefrontHostOf = (tx: ScopedSql, shopDomain: ShopDomain | null) =>
  tx`coalesce(${primaryHostOf(tx, shopDomain)}, (select lower(c.host) from custom_domain c where c.store_id = s.id and c.status = 'live' order by c.created_at, c.id limit 1))`

/** Builds whose folders clean-up deletes: past the newest `keep` that went live, never live, never a version's; every failed run and bisect probe (LIVE-SHOP §4 step 11). */
export const selectExpiredBuilds = async (tx: ScopedSql, keep: number, limit: number): Promise<{ id: string; store_id: string }[]> =>
  tx<{ id: string; store_id: string }[]>`
    select id, store_id from (
      select r.id, r.store_id, r.created_at from (
        select id, store_id, created_at, files_deleted_at,
          row_number() over (partition by store_id order by finished_at desc nulls last, created_at desc) as rank
        from publish_run where state in ('live', 'rolled_back')
      ) r
      where r.rank > ${keep} and r.files_deleted_at is null
        and not exists (select 1 from storefront f where f.live_build_id = r.id)
        and not exists (select 1 from design_version v where v.build_id = r.id)
        -- A page render's pages load this build's JS and CSS (LIVE-SHOP §7).
        and not exists (select 1 from publish_run x where x.assets_build_id = r.id and x.id <> r.id and x.files_deleted_at is null)
      union all
      select id, store_id, created_at from publish_run where state in ('failed', 'checked') and files_deleted_at is null
    ) due
    order by created_at, id
    limit ${limit}`

export const markFilesDeleted = async (tx: ScopedSql, runId: string, at: Date): Promise<void> => {
  await tx`update publish_run set files_deleted_at = ${at} where id = ${runId}`
}

/** Stores with a live publish their preview folders haven't been tidied against yet, the longest waiting first. */
export const selectPreviewCleanups = async (tx: ScopedSql, limit: number): Promise<{ store_id: string; current: string | null; published_at: Date }[]> =>
  tx<{ store_id: string; current: string | null; published_at: Date }[]>`
    select store_id, current, published_at from (
      select f.store_id, d.preview_deploy_ref as current, f.previews_tidied_at,
        (select max(r.finished_at) from publish_run r where r.store_id = f.store_id and r.state = 'live') as published_at
      from storefront f left join design_draft d on d.store_id = f.store_id
    ) s
    where published_at is not null and (previews_tidied_at is null or previews_tidied_at < published_at)
    order by published_at, store_id
    limit ${limit}`

export const markPreviewsTidied = async (tx: ScopedSql, storeId: string, publishedAt: Date): Promise<void> => {
  await tx`update storefront set previews_tidied_at = ${publishedAt} where store_id = ${storeId}`
}

/** Stores closed for longer than SAAS §4.2's 90 days whose files are still in the buckets. */
export const selectClosedStoresToErase = async (tx: ScopedSql, closedBefore: Date, limit: number): Promise<string[]> =>
  (
    await tx<{ id: string }[]>`
      select s.id from store s join storefront f on f.store_id = s.id
      where s.status = 'closed' and s.closed_at < ${closedBefore} and f.files_deleted_at is null
      order by s.closed_at limit ${limit}`
  ).map((r) => r.id)

export const markStoreFilesDeleted = async (tx: ScopedSql, storeId: string, at: Date): Promise<void> => {
  await tx`update storefront set files_deleted_at = ${at} where store_id = ${storeId}`
  await tx`update publish_run set files_deleted_at = ${at} where store_id = ${storeId} and files_deleted_at is null`
}

export interface BuildInputRow {
  kind: PublishKind
  commit: string
  core_version: string
  repo: string | null
  repo_head: string | null
  live_build_id: string | null
  dispatched_at: Date | null
  reported: boolean
  render: PageRender | null
}

/** What freezing and dispatching a build need (storefront LIVE-SHOP §4 steps 3–4). */
export const selectBuildInput = async (tx: ScopedSql, storeId: string, runId: string): Promise<BuildInputRow | null> =>
  (
    await tx<BuildInputRow[]>`
      select r.kind, r.commit, r.core_version, f.repo, f.repo_head, f.live_build_id, r.dispatched_at, r.gate is not null as reported, r.render
      from publish_run r join storefront f on f.store_id = r.store_id where r.id = ${runId} and r.store_id = ${storeId}`
  )[0] ?? null

/** Claims the build's one dispatch; false when another attempt already holds it. */
export const markDispatched = async (tx: ScopedSql, storeId: string, runId: string, at: Date): Promise<boolean> =>
  (await tx`update publish_run set dispatched_at = ${at} where id = ${runId} and store_id = ${storeId} and dispatched_at is null`).count === 1

/** GitHub refused the dispatch, so no run started and the next attempt may ask again. */
export const unmarkDispatched = async (tx: ScopedSql, storeId: string, runId: string): Promise<void> => {
  await tx`update publish_run set dispatched_at = null where id = ${runId} and store_id = ${storeId} and gate is null`
}

/** The report's verdict, or null before one came (LIVE-SHOP §4 step 7). */
export const selectGateVerdict = async (tx: ScopedSql, storeId: string, runId: string): Promise<boolean | null> =>
  (await tx<{ passed: boolean | null }[]>`select (gate->>'passed')::boolean as passed from publish_run where id = ${runId} and store_id = ${storeId}`)[0]?.passed ?? null

export interface SnapshotSourceRow {
  primary_host: string | null
  powered_by: string | null
}

/** The store's address and its "Powered by Shopevy" line, beside the Shop API's own store read; a plan with
 *  `powered_by_removal` removes the line, and one without it shows it again (#1843). */
export const selectSnapshotSource = async (tx: ScopedSql, storeId: string, shopDomain: ShopDomain | null): Promise<SnapshotSourceRow | null> =>
  (
    await tx<SnapshotSourceRow[]>`
      select case when p.powered_by = 'off' or exists (
          select 1 from store_subscription sub join plan_entitlement e on e.plan_id = sub.plan_id and e.version = sub.plan_version
          where sub.store_id = s.id and e.key = 'powered_by_removal' and e.enabled
        ) then null else 'Shopevy' end as powered_by,
        ${primaryHostOf(tx, shopDomain)} as primary_host
      from store s join partner p on p.id = s.partner_id
      where s.id = ${storeId}`
  )[0] ?? null

/** "Publish now" presses that went live since `since`; a refused, failed or rolled-back one never counts (SAAS §9.1). #318 reads it. */
export const allowanceUsed = async (tx: ScopedSql, storeId: string, since: Date): Promise<number> =>
  (
    await tx<{ used: number }[]>`
      select count(*)::int as used from publish_run
      where store_id = ${storeId} and uses_allowance and state = 'live' and created_at >= ${since}`
  )[0]?.used ?? 0

/** A repair's or a bisect's build for the publish `root`, building at once beside it (ARCHITECTURE §4.2 step 4). */
export const insertAttempt = async (tx: ScopedSql, root: RunRow, attempt: 'repair' | 'bisect', commit: string, at: Date): Promise<string> => {
  const [row] = await tx<{ id: string }[]>`
    insert into publish_run (store_id, kind, state, commit, template, core_version, uses_allowance, started_by_kind, started_by_id, created_at, started_at, attempt_of, attempt)
    values (${root.store_id}, ${root.kind}, 'building', ${commit}, ${root.template}, ${root.core_version}, false, ${root.started_by_kind}, ${root.started_by_id}, ${at}, ${at}, ${root.id}, ${attempt})
    returning id`
  if (!row) throw new Error('publish_run: insert returned nothing')
  return row.id
}

/** An attempt whose report failed ends here; its publish goes on deciding. */
export const failAttempt = async (tx: ScopedSql, storeId: string, id: string, at: Date): Promise<void> => {
  await tx`update publish_run set state = 'failed', error = 'gate_failed', finished_at = ${at} where id = ${id} and store_id = ${storeId} and attempt_of is not null and state in ('building', 'checking')`
}

export const setRepairAttempts = async (tx: ScopedSql, storeId: string, rootId: string, attempts: number): Promise<void> => {
  await tx`update publish_run set repair_attempts = ${attempts} where id = ${rootId} and store_id = ${storeId}`
}

export const setBisectCommit = async (tx: ScopedSql, storeId: string, rootId: string, commit: string): Promise<void> => {
  await tx`update publish_run set bisect_commit = ${commit} where id = ${rootId} and store_id = ${storeId}`
}

/** The publish went live through its repair's build, which the pointer names; the publish itself is done. */
export const finishRepaired = async (tx: ScopedSql, storeId: string, rootId: string, at: Date): Promise<void> => {
  await tx`update publish_run set state = 'live', finished_at = ${at} where id = ${rootId} and store_id = ${storeId} and state = 'checking'`
}

/** The draft's accepted changes since the live version, oldest first. */
export const selectDraftCommits = async (tx: ScopedSql, storeId: string): Promise<string[]> =>
  (await tx<{ commits: string[] }[]>`select to_jsonb(commits) as commits from design_draft where store_id = ${storeId}`)[0]?.commits ?? []

/** The store's latest design publish that bisect stopped at `commit`, the change "publish everything before" leaves out. */
export const selectBisectedRun = async (tx: ScopedSql, storeId: string, commit: string): Promise<RunRow | null> =>
  (
    await tx<RunRow[]>`
      select r.id, r.store_id, s.partner_id, r.kind, r.state, r.commit, r.template, r.core_version, r.started_by_kind, r.started_by_id,
        r.switched_at, r.previous_build_id, r.render
      from publish_run r join store s on s.id = r.store_id
      where r.store_id = ${storeId} and r.kind = 'design' and r.attempt_of is null and r.state = 'failed' and r.bisect_commit = ${commit}
      order by r.created_at desc limit 1`
  )[0] ?? null

/** The names of the checks that failed in a build's report, and so of its suggestions once it went live (#806). */
export const selectFailedCheckNames = async (tx: ScopedSql, storeId: string, runId: string): Promise<string[]> =>
  (
    await tx<{ name: string }[]>`
      select c->>'name' as name from publish_run r, jsonb_array_elements(coalesce(r.gate->'checks', '[]'::jsonb)) c
      where r.id = ${runId} and r.store_id = ${storeId} and (c->>'passed')::boolean is false`
  ).map((r) => r.name)

/** The failing checks' words of a build's report, for the repair (never code: LIVE-SHOP §4 step 7). */
export const selectFailingChecks = async (tx: ScopedSql, storeId: string, runId: string): Promise<string[]> =>
  (
    await tx<{ words: string }[]>`
      select concat(c->>'name', ': ', coalesce(c->>'detail', '')) as words
      from publish_run r, jsonb_array_elements(coalesce(r.gate->'checks', '[]'::jsonb)) c
      where r.id = ${runId} and r.store_id = ${storeId} and (c->>'passed')::boolean is false`
  ).map((r) => r.words)
/** When the build id's lifetime started (its claim), which every wait for the build counts down from. */
export const selectStartedAt = async (tx: ScopedSql, storeId: string, runId: string): Promise<Date | null> =>
  (await tx<{ started_at: Date | null }[]>`select started_at from publish_run where id = ${runId} and store_id = ${storeId}`)[0]?.started_at ?? null

/** A publish ending ends its repair and bisect builds still open, so none holds the store's slot (one running per store). */
export const failOpenAttempts = async (tx: ScopedSql, storeId: string, rootId: string, error: string, at: Date): Promise<string[]> =>
  (
    await tx<{ id: string }[]>`
      update publish_run set state = 'failed', error = ${error}, finished_at = ${at}
      where attempt_of = ${rootId} and store_id = ${storeId} and state in ('building', 'checking', 'deploying')
      returning id`
  ).map((r) => r.id)

export interface PublishRunView {
  id: string
  kind: PublishKind
  state: RunState
  error: string | null
  repair_attempts: number
  build_minutes: number | null
  created_at: Date
  finished_at: Date | null
  /** The full gate's report (LIVE-SHOP §4 step 7): each check's name, pass or fail, and plain words. */
  gate: { passed?: boolean; checks?: { name: string; passed: boolean; detail?: string }[] } | null
  /** The post-deploy checks (LIVE-SHOP §4 step 10). */
  checks: { name: string; result: string; detail: string }[] | null
  /** The chat's message for the change bisect named, which "Publish everything before this change" names. */
  bisect_message_id: string | null
  version: number | null
}

/** `publishRun(id)` as the merchant side reads it: its own store's publish only, never a repair's or bisect's build. */
export const selectPublishRun = async (tx: ScopedSql, storeId: string, id: string): Promise<PublishRunView | null> =>
  (
    await tx<PublishRunView[]>`
      select r.id, r.kind, r.state, r.error, r.repair_attempts, r.build_minutes, r.created_at, r.finished_at,
        -- A repaired publish went live as its attempt, so that build's gate is the one that counts.
        coalesce((select a.gate from publish_run a where a.attempt_of = r.id and a.state = 'live' limit 1), r.gate) as gate, r.checks,
        (select m.id from design_message m where m.store_id = r.store_id and m.role = 'ai' and m.commit = r.bisect_commit order by m.created_at desc limit 1) as bisect_message_id,
        (select v.number from design_version v where v.store_id = r.store_id and v.build_id in (r.id, (select a.id from publish_run a where a.attempt_of = r.id and a.state = 'live' limit 1)) order by v.number desc limit 1) as version
      from publish_run r where r.store_id = ${storeId} and r.id = ${id} and r.attempt_of is null`
  )[0] ?? null

export interface LastPublishRow {
  state: 'live' | 'failed' | 'rolled_back'
  error: string | null
  version: number | null
  finished_at: Date
}

/**
 * `storefront.lastPublish`: the store's newest finished design or catalogue publish, never a page render; one whose
 * repair's build went live and was rolled back reads rolled back (LIVE-SHOP §4 step 10).
 */
export const selectLastPublish = async (tx: ScopedSql, storeId: string): Promise<LastPublishRow | null> =>
  (
    await tx<LastPublishRow[]>`
      select case when a.state = 'rolled_back' then a.state else r.state end as state, case when a.state = 'rolled_back' then a.error else r.error end as error,
        greatest(r.finished_at, a.finished_at) as finished_at,
        -- switchLive stamps the version with the switch's time; a later page render moves its build_id, never that.
        case when r.state = 'live' and a.state is distinct from 'rolled_back' then (
          select v.number from design_version v where v.store_id = r.store_id and v.published_at = coalesce(a.switched_at, r.switched_at)
        ) end as version
      from publish_run r
      left join lateral (
        select x.state, x.error, x.finished_at, x.switched_at from publish_run x
        where x.store_id = r.store_id and x.attempt_of = r.id and x.switched_at is not null limit 1
      ) a on true
      where r.store_id = ${storeId} and r.attempt_of is null and r.kind in ('design', 'manual', 'automatic')
        and r.state in ('live', 'failed', 'rolled_back') and r.finished_at is not null
      order by greatest(r.finished_at, a.finished_at) desc, r.created_at desc limit 1`
  )[0] ?? null

/** `storefront.publishing`: the store's design or "Publish now" run still queued or under way, so a page opened fresh follows it. */
export const selectRunningPublish = async (tx: ScopedSql, storeId: string): Promise<string | null> =>
  (
    await tx<{ id: string }[]>`
      select id from publish_run
      where store_id = ${storeId} and attempt_of is null and kind in ('design', 'manual') and state in ('queued', 'building', 'checking', 'deploying')
      order by created_at desc limit 1`
  )[0]?.id ?? null

/** Whether a push to the store repo's `main` is still going live: its `repo` run not live yet, or still in the outbox (#1411). */
export const pushGoingLive = async (tx: ScopedSql, storeId: string, pushKind: string): Promise<boolean> =>
  (
    await tx<{ pending: boolean }[]>`
      select exists (select 1 from publish_run where store_id = ${storeId} and kind = 'repo' and state in ('queued', 'building', 'checking', 'deploying'))
        or exists (select 1 from outbox where store_id = ${storeId} and kind = ${pushKind} and delivered_at is null and failed_at is null) as pending`
  )[0]?.pending ?? false

export const selectVersionByNumber = async (tx: ScopedSql, storeId: string, number: number): Promise<{ id: string } | null> =>
  (await tx<{ id: string }[]>`select id from design_version where store_id = ${storeId} and number = ${number}`)[0] ?? null

/** The UTC month a monthly meter counts in (DATA-MODEL §7.8 `store_usage`). */
export const monthStart = (at: Date): Date => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))

export interface CatalogueStateRow {
  live_build_id: string | null
  live_commit: string | null
  live_template: string | null
  live_core_version: string | null
  changes_since: Date | null
  changed_kinds: string[]
  changed_count: number
  next_auto_publish_at: Date | null
}

/** What waits for a catalogue publish (SAAS §9.1) and the live build it would rebuild. */
export const selectCatalogueState = async (tx: ScopedSql, storeId: string): Promise<CatalogueStateRow | null> =>
  (
    await tx<CatalogueStateRow[]>`
      select f.live_build_id, r.commit as live_commit, r.template as live_template, r.core_version as live_core_version, f.changes_since,
        to_jsonb(f.changed_kinds) as changed_kinds, f.changed_count, f.next_auto_publish_at
      from storefront f left join publish_run r on r.id = f.live_build_id where f.store_id = ${storeId}`
  )[0] ?? null

/** "Publish now" presses queued or running, which hold a press until they end (SAAS §9.1). */
export const pressesInFlight = async (tx: ScopedSql, storeId: string): Promise<number> =>
  (await tx<{ n: number }[]>`select count(*)::int as n from publish_run where store_id = ${storeId} and uses_allowance and state in ('queued', 'building', 'checking', 'deploying')`)[0]?.n ?? 0

/** Stores with changes waiting whose automatic publish is due, a live build to rebuild and no publish queued or running. */
export const selectDueAutomatic = (tx: ScopedSql, now: Date, intervalMs: number, limit: number): Promise<{ store_id: string }[]> =>
  tx<{ store_id: string }[]>`
    select f.store_id from storefront f join store s on s.id = f.store_id
    where f.changes_since is not null and f.live_build_id is not null and s.status not in ('closed', 'suspended')
      and coalesce(f.next_auto_publish_at, f.changes_since + ${`${intervalMs} milliseconds`}::interval) <= ${now}
      and not exists (select 1 from publish_run r where r.store_id = f.store_id and r.state in ('queued', 'building', 'checking', 'deploying'))
    order by f.changes_since limit ${limit}`

export const setNextAutoPublish = async (tx: ScopedSql, storeId: string, at: Date): Promise<void> => {
  await tx`update storefront set next_auto_publish_at = ${at} where store_id = ${storeId}`
}

/**
 * The history the plan keeps (SAAS §9.2): versions older than the store's `history_days` go, never the live one, and with
 * them the hold they kept on their builds (clean-up's to remove, LIVE-SHOP §4 step 11). Answers how many went.
 */
export const pruneVersionHistory = async (tx: ScopedSql, now: Date, limit: number): Promise<number> => {
  const old = await tx<{ id: string }[]>`
    select v.id from design_version v
      join store_subscription sub on sub.store_id = v.store_id
      left join plan_entitlement e on e.plan_id = sub.plan_id and e.version = sub.plan_version and e.key = 'history_days'
      -- The store's live override first, as selectStoreEntitlement reads it (SAAS §6.4).
      left join lateral (
        select o.amount from store_limit_override o
        where o.store_id = v.store_id and o.key = 'history_days' and o.removed_at is null
          and (o.duration = 'always' or o.month = date_trunc('month', ${now}::timestamptz)::date)
        order by o.created_at desc limit 1) o on true
    where v.state <> 'live' and v.published_at < ${now}::timestamptz - make_interval(days => least(coalesce(o.amount, e.amount, 0), 36500))
    order by v.published_at limit ${limit}`
  if (old.length === 0) return 0
  const ids = old.map((v) => v.id)
  await tx`update design_draft set base_version_id = null where base_version_id = any(${pgArray(ids)}::uuid[])`
  await tx`delete from design_version where id = any(${pgArray(ids)}::uuid[])`
  return ids.length
}
