import type postgres from 'postgres'
import type { JWTVerifyGetKey } from 'jose'
import { z } from 'zod'
import { withSystemScope, type ScopedSql } from '#db/scoped/index'
import { bindBuildRun, markUploaded, recordGate, selectBuildForUpdate, type BuildRow } from '#db/scoped/builds'
import { acceptRun, TokenRefused, verifyActionsToken, type TokenRefusal } from '#integrations/github/oidc'
import type { StorefrontR2 } from '#integrations/cloudflare/r2'
import type { SitesBucket } from './templates'
import { activityLog } from '#saas/activity/index'
import { buildFolder, manifestName, snapshotFile, sourceBundle, stagingFolder } from './layout'
import { digestOf, manifestSchema, maxBuildFiles, type Manifest } from './manifest'

// The build endpoints' rules (storefront LIVE-SHOP.md §4 steps 5–8, §9): each call proves its run by OIDC, names its
// build id, and finds that build in the one state its step belongs to. Anything else is refused the same way.

/** The run has this long from its dispatch: the job's 30 minutes plus a wait for a runner (decided on #517). */
export const buildLifetimeMs = 2 * 60 * 60 * 1000
/** Every link and credential a run is given lasts 15 minutes (LIVE-SHOP §4 steps 3 and 8). */
export const handoutSeconds = 15 * 60

export type BuildRefusal = TokenRefusal | 'unknown_build' | 'no_repo' | 'expired_build' | 'other_run' | 'wrong_state' | 'manifest_refused'

export class BuildRefused extends Error {
  override name = 'BuildRefused'
  constructor(readonly reason: BuildRefusal) {
    super(reason)
  }
}

/** GitHub's keys, Cloudflare or the bucket didn't answer: the run may try again. */
export class BuildUnavailable extends Error {
  override name = 'BuildUnavailable'
}

export interface BuildDeps {
  sql: postgres.Sql
  keys: JWTVerifyGetKey
  /** The audience every build token must name: this environment's hooks host. */
  audience: string
  org: string
  /** PUBLISH_CHECKS=off: a failing check no longer refuses the publish; the report is still kept. */
  checksOff?: boolean
  r2: StorefrontR2
  buckets: { sites: string; drafts: string }
  sites: SitesBucket
  /** Wakes the publish-storefront Workflow, named by the publish's own build id, on a build's report or "uploaded" (LIVE-SHOP §4 steps 7–9). */
  wake: (buildId: string, event: 'reported' | 'uploaded') => Promise<void>
  now: () => Date
}

export interface BoundBuild extends BuildRow {
  runId: string
}

const actor = (runId: string) => ({ actorKind: 'provider' as const, actorId: `github-actions:${runId}`, actorLabel: 'GitHub Actions' })

/** Staff only: a partner never learns which check failed in a merchant's theme (DATA-MODEL §5.3). */
const record = (tx: ScopedSql, build: Pick<BuildRow, 'id' | 'store_id' | 'partner_id'>, runId: string, action: string, result: 'success' | 'failed' | 'denied', reason: string | null) =>
  activityLog.record(tx, {
    category: result === 'denied' ? 'security' : 'system',
    action,
    result,
    ...actor(runId),
    partnerId: build.partner_id,
    storeId: build.store_id,
    target: { type: 'publish_run', id: build.id, label: `Build ${build.id.slice(0, 8)}` },
    reason,
    api: 'system',
    requestId: null,
    ip: null,
    userAgent: null,
    visibility: 'staff',
  })

/** A refusal whose run proved itself and named a real build: recorded on that store, after the work's rollback. */
class RefusedFor extends Error {
  constructor(
    readonly build: BuildRow,
    readonly runId: string,
    readonly reason: BuildRefusal,
  ) {
    super(reason)
  }
}

/**
 * The token first (no database for a forgery), then the build: unexpired, its store's repo, and bound to the first run
 * that uses it. Runs `work` in the same transaction, with the build locked.
 */
export const withBuild = async <T>(deps: Pick<BuildDeps, 'sql' | 'keys' | 'audience' | 'org' | 'now'>, token: string, buildId: string, work: (tx: ScopedSql, build: BoundBuild) => Promise<T>): Promise<T> => {
  let run
  try {
    run = await verifyActionsToken(token, deps.keys, deps.audience, deps.now())
  } catch (error) {
    if (error instanceof TokenRefused && error.reason === 'keys_unavailable') throw new BuildUnavailable('keys_unavailable')
    throw new BuildRefused(error instanceof TokenRefused ? error.reason : 'bad_token')
  }
  const { runId } = run
  try {
    return await withSystemScope(deps.sql, async (tx) => {
      const row = await selectBuildForUpdate(tx, buildId)
      if (!row) throw new BuildRefused('unknown_build')
      const refuse = (reason: BuildRefusal) => new RefusedFor(row, runId, reason)
      if (!row.repo || !row.repo_id) throw refuse('no_repo')
      const refusal = acceptRun(run, { org: deps.org, repo: row.repo, repoId: row.repo_id })
      if (refusal) throw refuse(refusal)
      if (!row.started_at || deps.now().getTime() - row.started_at.getTime() > buildLifetimeMs) throw refuse('expired_build')
      if (row.github_run_id !== null && row.github_run_id !== runId) throw refuse('other_run')
      if (row.github_run_id === null) await bindBuildRun(tx, row.id, runId)
      try {
        return await work(tx, { ...row, github_run_id: runId, runId })
      } catch (error) {
        throw error instanceof BuildRefused ? refuse(error.reason) : error
      }
    })
  } catch (error) {
    if (!(error instanceof RefusedFor)) throw error
    await withSystemScope(deps.sql, (tx) => record(tx, error.build, error.runId, 'storefront.build_refused', 'denied', error.reason))
    throw new BuildRefused(error.reason)
  }
}

const expiresAt = (now: Date) => new Date(now.getTime() + handoutSeconds * 1000).toISOString()

/** A publish that mustn't change the look: a patch or minor upgrade, or a security fix on the store's own theme (ARCHITECTURE §7). */
const keepsLook = (build: Pick<BuildRow, 'kind' | 'check_only' | 'baseline'>) => (build.kind === 'upgrade' && !build.check_only) || (build.kind === 'security' && !build.baseline)
// Core's advisoryChecks, copied: the API imports nothing of core's (docs/code/ARCHITECTURE.md §3). Checked by build-uploads.test.ts.
export const advisoryChecks: readonly string[] = ['budgets', 'no-js', 'crawl', 'visual-diff']
/** The verdict is the API's own (#806): a failing check refuses unless advisory; a look that must stay refuses too. */
const blocks = (name: string, strictLook: boolean) => !advisoryChecks.includes(name) || (name === 'visual-diff' && strictLook)
export interface StartAnswer {
  source: string
  /** The commit in the source bundle to build, and the core version whose build image builds it. */
  commit: string
  core: string
  /** A publish that mustn't change the look: a patch or minor upgrade, or a security fix on the store's own theme (ARCHITECTURE §7). */
  strictLook: boolean
  snapshot: string
  /** The live build's files for the visual diff, by path; null before the store's first publish. */
  live: { path: string; url: string }[] | null
  expiresAt: string
}

/** Step `fetch` (LIVE-SHOP §4 step 5): 15-minute links to this build's frozen input, and only to its own. */
export const startBuild = (deps: BuildDeps, token: string, buildId: string): Promise<StartAnswer> =>
  withBuild(deps, token, buildId, async (tx, build) => {
    if (build.state !== 'building' || build.gate !== null) throw new BuildRefused('wrong_state')
    const now = deps.now()
    const link = (bucket: string, key: string) => deps.r2.readLink(bucket, key, handoutSeconds, now)
    let live: StartAnswer['live'] = null
    if (build.live_build_id) {
      const folder = buildFolder(build.store_id, build.live_build_id)
      const files = await liveFiles(deps.sites, `${folder}${manifestName}`)
      live = await Promise.all(files.map(async (path) => ({ path, url: await link(deps.buckets.sites, `${folder}${path}`) })))
    }
    const answer = {
      source: await link(deps.buckets.drafts, sourceBundle(build.store_id, build.id)),
      commit: build.commit,
      core: build.core_version,
      strictLook: keepsLook(build),
      snapshot: await link(deps.buckets.drafts, snapshotFile(build.store_id, build.id)),
      live,
      expiresAt: expiresAt(now),
    }
    await record(tx, build, build.runId, 'storefront.build_started', 'success', null)
    return answer
  })

const liveFiles = async (sites: SitesBucket, key: string): Promise<string[]> => {
  // The live build's manifest is the API's own copy (§4 step 9): missing or unreadable is ours to fix, not the run's.
  const object = await sites.get(key)
  const json: unknown = object ? await object.text().then((text) => JSON.parse(text) as unknown).catch(() => null) : null
  const parsed = manifestSchema.safeParse(json)
  if (!parsed.success) throw new BuildUnavailable('live_manifest')
  return parsed.data.files.map((f) => f.path).filter((path) => !itemPage.test(path))
}

// A product's or collection's own page (#1011): the check compares only a sample, which then has no live page to diff.
const itemPage = /^(?:[a-z-]+\/)?(?:products|collections)\/[^/]+\/(?:[^/]+\/)?index\.html$/

const checkName = /^[a-z0-9][a-z0-9_.-]{0,63}$/

export const gateReport = z
  .strictObject({
    build: z.guid(),
    passed: z.boolean(),
    digest: z.string().regex(/^[0-9a-f]{64}$/),
    checks: z.array(z.strictObject({ name: z.string().regex(checkName), passed: z.boolean(), detail: z.string().max(500).optional() })).min(1).max(100),
  })
export type GateReport = z.infer<typeof gateReport>

// jsonb keeps no key order, so a stored report is compared field by field.
const checksOf = (gate: Record<string, unknown>) => JSON.stringify((Array.isArray(gate['checks']) ? (gate['checks'] as Record<string, unknown>[]) : []).map((c) => [c['name'], c['passed'], c['detail'] ?? null]))
// The decision is not compared: a retry is answered with the stored one, whatever PUBLISH_CHECKS says now.
const sameGate = (stored: Record<string, unknown>, sent: Record<string, unknown>) => checksOf(stored) === checksOf(sent)

/**
 * Step `check` (LIVE-SHOP §4 step 7): the report, once; a retry of the same report is answered as the first was, and wakes
 * the publish run again. `upload` tells the workflow whether to upload the site.
 */
export const reportBuild = async (deps: BuildDeps, token: string, report: GateReport): Promise<{ passed: boolean; upload: boolean }> => {
  const answer = await withBuild(deps, token, report.build, async (tx, build) => {
    const wouldPass = report.checks.every((c) => c.passed || !blocks(c.name, keepsLook(build)))
    // A build that wrote no site has nothing to publish, so PUBLISH_CHECKS can't pass it (#1869).
    const hasSite = report.digest !== (await digestOf([]))
    const passed = hasSite && (deps.checksOff === true || wouldPass)
    const gate = { passed, checks: report.checks }
    if (build.gate !== null) {
      if (build.gate_digest === report.digest && sameGate(build.gate, gate)) return { answer: answerTo(build, build.gate['passed'] === true), wake: build.attempt_of ?? build.id }
      throw new BuildRefused('wrong_state')
    }
    if (build.state !== 'building' && build.state !== 'checking') throw new BuildRefused('wrong_state')
    await recordGate(tx, { buildId: build.id, gate, digest: report.digest, passed, at: deps.now() })
    const failed = report.checks.filter((c) => !c.passed).map((c) => c.name)
    await record(tx, build, build.runId, passed ? 'storefront.build_passed' : 'storefront.build_failed', passed ? 'success' : 'failed', failed.length > 0 ? `${failed.join(', ')}${passed && !wouldPass ? ' (PUBLISH_CHECKS off)' : ''}` : null)
    return { answer: answerTo(build, passed), wake: build.attempt_of ?? build.id }
  })
  await deps.wake(answer.wake, 'reported').catch(() => {
    throw new BuildUnavailable('workflow_unavailable')
  })
  return answer.answer
}

/** A bisect's build and a major's upgrade are only checked, never uploaded (ARCHITECTURE §4.2 step 4, §7). */
const answerTo = (build: Pick<BuildRow, 'attempt' | 'check_only'>, passed: boolean) => ({ passed, upload: passed && build.attempt !== 'bisect' && !build.check_only })

export interface UploadCredential {
  endpoint: string
  bucket: string
  prefix: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  expiresAt: string
}

/**
 * Step `upload` (LIVE-SHOP §4 step 8): only after a passing report and before "uploaded", a credential for this build's
 * staging folder in the private bucket, for 15 minutes. It never names a build folder or the public bucket.
 */
export const issueCredentials = (deps: BuildDeps, token: string, buildId: string): Promise<UploadCredential> =>
  withBuild(deps, token, buildId, async (tx, build) => {
    if (build.state !== 'deploying' || build.gate?.['passed'] !== true || build.uploaded_at !== null) throw new BuildRefused('wrong_state')
    const prefix = stagingFolder(build.store_id, build.id)
    const credential = await deps.r2.mintPrefix(deps.buckets.sites, prefix, handoutSeconds, deps.now())
    await record(tx, build, build.runId, 'storefront.build_credentials_issued', 'success', null)
    return { endpoint: deps.r2.endpoint, bucket: deps.buckets.sites, prefix, ...credential, expiresAt: expiresAt(deps.now()) }
  })

// The manifest's own size: a path, a hash, a size and a CSP per file at most.
const maxManifestBytes = maxBuildFiles * 9_000

/** The staged manifest, read once; null when it is missing, too large or not one. */
const stagedManifest = async (sites: SitesBucket, key: string): Promise<Manifest | null> => {
  const object = await sites.get(key)
  if (!object || object.size > maxManifestBytes) return null
  const bytes = await object.arrayBuffer()
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * "Uploaded" (LIVE-SHOP §4 step 9 item 1): the staged manifest is read once and kept only if its digest is the passing
 * report's. Either way the upload is over: no credential after it, and the Workflow verifies or fails the build.
 */
export const reportUploaded = async (deps: BuildDeps, token: string, buildId: string): Promise<{ uploaded: true }> => {
  const outcome = await withBuild(deps, token, buildId, async (tx, build) => {
    const wake = build.attempt_of ?? build.id
    if (build.uploaded_at !== null) return { ok: build.manifest_ok, wake }
    if (build.state !== 'deploying' || build.gate?.['passed'] !== true) throw new BuildRefused('wrong_state')
    const manifest = await stagedManifest(deps.sites, `${stagingFolder(build.store_id, build.id)}${manifestName}`)
    const accepted = manifest !== null && (await digestOf(manifest.files)) === build.gate_digest ? manifest : null
    await markUploaded(tx, build.id, accepted, deps.now())
    await record(tx, build, build.runId, accepted ? 'storefront.build_uploaded' : 'storefront.build_failed', accepted ? 'success' : 'failed', accepted ? `${accepted.files.length} files` : 'manifest')
    return { ok: accepted !== null, wake }
  })
  await deps.wake(outcome.wake, 'uploaded').catch(() => {
    throw new BuildUnavailable('workflow_unavailable')
  })
  if (!outcome.ok) throw new BuildRefused('manifest_refused')
  return { uploaded: true }
}
