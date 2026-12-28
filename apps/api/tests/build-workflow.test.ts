import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { withSystemScope } from '#db/scoped/index'
import { createGitHubApp, GitHubUnavailable, storeRepos, type StoreRepos } from '#integrations/github/index'
import { lockedWorkflowFile } from '#integrations/github/oidc'
import { localGitHub, type LocalGitHub } from '#integrations/local/github'
import { dispatchBuild, FreezeRefused, pushToRepo, refreshWorkflow, sameWorkflow, startPublish, type FreezeDeps } from '#saas/storefronts/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'
import { fakeSites, putText, type FakeSites } from './support/sites'

// #2035: a build runs the repo's own build.yml, so one made before the template's changed is brought up to date first
// (storefront LIVE-SHOP.md §3 step 4).

let db: TestDatabase
let t: Tenants
let github: LocalGitHub
let repos: StoreRepos
let sites: FakeSites
/** build.yml on `main` at each dispatch, as GitHub would run it. */
let ran: (string | undefined)[]

const repoOf = { A1: 'sf-workflow01', A2: 'sf-workflow02' }
const old = 'IMAGE=ghcr.io/dripfunnel/storefront-build\n'
const current = 'IMAGE=ghcr.io/shopevy/storefront-build\n'
const core = '4.1.0'

const deps = (): FreezeDeps => ({
  sql: db.sql,
  drafts: fakeSites(),
  assetOrigin: null,
  shopDomain: { domain: 'shop.example', suffix: '' },
  mapsFrameOrigin: null,
  dispatch: async (repo) => (ran.push(workflowOf(repo)), true),
  workflowIntact: async (repo, known) => sameWorkflow(repos, repo, known, (await repos.head(repo)) ?? ''),
  refreshWorkflow: (storeId) => refreshWorkflow({ sql: db.sql, repos, sites, now: () => new Date() }, storeId),
  now: () => new Date(),
})

const workflowOf = (repo: string) => github.files(repo)?.get(lockedWorkflowFile)
const commits = (repo: string) => github.history(repo).length
const repoHead = async (storeId: string) => (await db.sql<{ repo_head: string }[]>`select repo_head from storefront where store_id = ${storeId}`)[0]?.repo_head

const entries = (storeId: string) =>
  db.sql<{ actor_kind: string; result: string; reason: string; changes: unknown }[]>`select actor_kind, result, reason, changes from activity_log where store_id = ${storeId} and action = 'storefront.workflow_updated' order by occurred_at`

const release = async (workflow: string) => {
  await putText(sites, 'templates/current.json', JSON.stringify({ core }))
  await putText(sites, `templates/${core}/skeleton.json`, JSON.stringify({ files: [{ path: 'package.json', content: '{}\n' }, { path: lockedWorkflowFile, content: workflow }] }))
}

const seedRepo = async (storeId: string, repo: string) => {
  await repos.create(repo)
  const tree = await repos.writeTree(repo, null, [
    { path: 'package.json', content: '{"name":"store"}\n' },
    { path: lockedWorkflowFile, content: old },
  ])
  const head = await repos.commit(repo, { tree, parent: (await repos.head(repo)) ?? '', message: 'Start from the classic template', at: new Date() })
  await repos.advance(repo, head)
  await db.sql`update storefront set repo = ${repo}, repo_state = 'ready', repo_head = ${head}, template = 'classic' where store_id = ${storeId}`
}

/** A person's push to `main`. */
const push = async (repo: string, path: string, content: string) => {
  const head = (await repos.head(repo)) ?? ''
  const tree = await repos.writeTree(repo, await repos.treeOf(repo, head), [{ path, content }])
  await repos.advance(repo, await repos.commit(repo, { tree, parent: head, message: 'A hand edit', at: new Date() }))
}

const build = async (storeId: string, kind: 'manual' | 'page' | 'upgrade' = 'manual') => {
  await db.sql`update publish_run set state = 'failed', error = 'deploy_failed' where store_id = ${storeId} and state <> 'failed'`
  const started = await withSystemScope(db.sql, (tx) =>
    startPublish(tx, { storeId, kind, commit: 'a'.repeat(40), template: 'classic', coreVersion: '3.5.0', usesAllowance: false, startedBy: { kind: 'system', id: null }, at: new Date(), ...(kind === 'page' ? { render: { pages: ['/'], drop: [] } } : {}) }),
  )
  if (!started.ok) throw new Error('the publish did not start')
  return started.runId
}

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`update store set status = 'active' where id in (${t.storeA1}, ${t.storeA2})`
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

beforeEach(async () => {
  github = localGitHub({ org: 'dripfunnel', installationId: '42', appId: '7' })
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))))}\n-----END PRIVATE KEY-----`
  repos = storeRepos(createGitHubApp({ appId: '7', installationId: '42', privateKey: pem, fetchImpl: github.fetch, sleep: async () => undefined }).session(), 'dripfunnel')
  sites = fakeSites()
  ran = []
  await db.sql`delete from storefront_push`
  await seedRepo(t.storeA1, repoOf.A1)
  await seedRepo(t.storeA2, repoOf.A2)
  await release(current)
})

describe('a store whose build.yml is older than the template’s', () => {
  it.each(['manual', 'page', 'upgrade'] as const)('builds a %s run with the template’s, in one commit the platform knows as its own', async (kind) => {
    const before = commits(repoOf.A1)
    expect(await dispatchBuild(deps(), t.storeA1, await build(t.storeA1, kind))).toBe('dispatched')
    expect(ran).toEqual([current])
    expect(commits(repoOf.A1)).toBe(before + 1)
    expect(github.files(repoOf.A1)?.get('package.json')).toBe('{"name":"store"}\n')
    expect(await repoHead(t.storeA1)).toBe(await repos.head(repoOf.A1))
  })

  it('records the update once in the store’s activity log, with the commits and never the file', async () => {
    const count = (await entries(t.storeA1)).length
    const before = await repoHead(t.storeA1)
    await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))
    await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))
    const added = (await entries(t.storeA1)).slice(count)
    expect(added).toEqual([{ actor_kind: 'job', result: 'success', reason: 'template_changed', changes: [{ field: 'commit', before, after: await repoHead(t.storeA1), redacted: false }] }])
    expect(await entries(t.storeA2)).toEqual([])
  })

  it('makes no commit once the file matches, and follows the next change to it', async () => {
    await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))
    const updated = commits(repoOf.A1)
    await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))
    expect(commits(repoOf.A1)).toBe(updated)
    await release(`${current}# next\n`)
    await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))
    expect(ran.at(-1)).toBe(`${current}# next\n`)
  })

  it('touches no other store’s repo', async () => {
    const before = await repos.head(repoOf.A2)
    await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))
    expect(await repos.head(repoOf.A2)).toBe(before)
    expect(workflowOf(repoOf.A2)).toBe(old)
  })

  it('leaves a build already dispatched alone', async () => {
    const runId = await build(t.storeA1)
    await dispatchBuild(deps(), t.storeA1, runId)
    await release(`${current}# next\n`)
    expect(await dispatchBuild(deps(), t.storeA1, runId)).toBe('skipped')
    expect(workflowOf(repoOf.A1)).toBe(current)
  })

  it('builds with the file it has when the template can’t be read', async () => {
    await sites.delete(['templates/current.json'])
    expect(await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))).toBe('dispatched')
    expect(ran).toEqual([old])
  })

  it.each([['the tree', /POST .*\/git\/trees$/], ['the move of main', /PATCH .*\/git\/refs\/heads\/main$/]])('builds with the file it has when GitHub refuses %s, and updates it at the next build', async (_, request) => {
    github.fail(request, 403)
    expect(await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))).toBe('dispatched')
    expect(ran).toEqual([old])
    expect(await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))).toBe('dispatched')
    expect(ran).toEqual([old, current])
  })

  it('starts no build while GitHub is down, and the retried step updates and builds', async () => {
    const runId = await build(t.storeA1)
    // The client's three attempts.
    github.fail(/POST .*\/git\/trees$/, 503, 3)
    await expect(dispatchBuild(deps(), t.storeA1, runId)).rejects.toThrow(GitHubUnavailable)
    expect(ran).toEqual([])
    expect(await dispatchBuild(deps(), t.storeA1, runId)).toBe('dispatched')
    expect(ran).toEqual([current])
  })
})

describe('a person’s push', () => {
  it('that changed the workflow is still refused, and never overwritten', async () => {
    await push(repoOf.A1, lockedWorkflowFile, 'on: push\n')
    await expect(dispatchBuild(deps(), t.storeA1, await build(t.storeA1))).rejects.toThrow(new FreezeRefused('workflow_changed'))
    expect(workflowOf(repoOf.A1)).toBe('on: push\n')
    expect(ran).toEqual([])
  })

  it('not live yet keeps its place on main: the build runs as it would have', async () => {
    await push(repoOf.A1, 'src/theme/components/Banner.tsx', 'export const Banner = () => null\n')
    const main = await repos.head(repoOf.A1)
    expect(await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))).toBe('dispatched')
    expect(await repos.head(repoOf.A1)).toBe(main)
    expect(ran).toEqual([old])
  })
})

describe('an update that was cut short', () => {
  it('is finished by a later build, with no second commit', async () => {
    const before = commits(repoOf.A1)
    const parent = await repoHead(t.storeA1)
    await refreshWorkflow({ sql: db.sql, repos, sites, now: () => new Date() }, t.storeA1)
    // Landed on GitHub, but never recorded here.
    await db.sql`update storefront set repo_head = ${parent ?? ''} where store_id = ${t.storeA1}`
    await db.sql`update storefront_push set state = 'pending', finished_at = null where store_id = ${t.storeA1}`
    expect(await dispatchBuild(deps(), t.storeA1, await build(t.storeA1))).toBe('dispatched')
    expect(commits(repoOf.A1)).toBe(before + 1)
    expect(await repoHead(t.storeA1)).toBe(await repos.head(repoOf.A1))
  })
})

it('the push API still refuses .github', async () => {
  const pushed = await pushToRepo({ sql: db.sql, repos, now: () => new Date() }, { storeId: t.storeA1, key: 'upgrade:x', reason: { kind: 'upgrade', coreVersion: core }, files: [{ path: lockedWorkflowFile, content: current }] })
  expect(pushed).toEqual({ ok: false, code: 'PATH_NOT_ALLOWED' })
})
