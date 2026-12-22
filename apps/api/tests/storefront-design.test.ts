import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { draftBundle, previewFolder } from '#saas/storefronts/index'
import { StudioRunner, type DraftsBucket } from '#saas/studio/index'
import { sandboxClient } from '#integrations/sandbox/index'
import { studioStorage } from './support/kept'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'
import { sandboxProcess, type SandboxProcess } from './support/sandboxProcess'
import { fakeSites, putText, type FakeSites } from './support/sites'
import { hashSessionId } from '#auth/session'
import { activityLog } from '#saas/activity/index'
import { exchangeSupportHandoff } from '#saas/storeSupport/index'
import { seedStoreWorld, type StoreWorld, type Who } from './support/storeWorld'
import { localStudio } from './support/studio'

// Card #318 (SAPI 17), part 1: the template gallery, choosing a template and the Storefront overview on the Store API
// (FIRST-RELEASE §14, §19; SAAS §9.2), against the real database and the real sandbox; R2 is in memory.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 })

const core = '0.4.0'
const baselineDir = fileURLToPath(new URL('../../../packages/storefront-core/src/guard/fixtures/baseline/', import.meta.url))
const now = () => new Date('2026-10-12T09:00:00.000Z')

const walk = async (dir: string, prefix = ''): Promise<{ path: string; content: string }[]> =>
  (
    await Promise.all(
      (await readdir(join(dir, prefix))).map(async (name) => {
        const rel = prefix ? `${prefix}/${name}` : name
        return (await stat(join(dir, rel))).isDirectory() ? walk(dir, rel) : [{ path: rel, content: await readFile(join(dir, rel), 'utf8') }]
      }),
    )
  ).flat()

const memoryDrafts = () => {
  const objects = new Map<string, ArrayBuffer>()
  const bucket: DraftsBucket = {
    get: async (key) => {
      const bytes = objects.get(key)
      return bytes ? { arrayBuffer: async () => bytes } : null
    },
    put: async (key, value) => void objects.set(key, value),
    delete: async (key) => objects.delete(key),
  }
  return { bucket, objects }
}

let db: TestDatabase
let t: Tenants
let w: StoreWorld
let sites: FakeSites
const le32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
// The smallest WebP core's validator accepts (storefront-core test/images.ts).
const vp8l = [...Buffer.from('VP8L'), ...le32(5), 0x2f, ...le32(3 | (2 << 14)), 0]
const hero = Buffer.from([...Buffer.from('RIFF'), ...le32(4 + vp8l.length), ...Buffer.from('WEBP'), ...vp8l])
const drafts = memoryDrafts()
const processes: SandboxProcess[] = []
const runners = new Map<string, StudioRunner>()
let host: SandboxProcess

const runnerOf = (storeId: string): StudioRunner => {
  const found = runners.get(storeId)
  if (found) return found
  const runner = new StudioRunner({
    db: (work) => work(db.sql),
    storeId,
    host: async () => host,
    drafts: drafts.bucket,
    sites,
    capacity: { acquire: async () => ({ granted: true }), release: async () => undefined },
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    onBundle: () => undefined,
    ...studioStorage(),
  })
  runners.set(storeId, runner)
  return runner
}
const local = localStudio(() => db.sql, runnerOf)

const choose = (who: Parameters<StoreWorld['gql']>[0], key: string, keepWords: boolean) =>
  w.gql(who, 'mutation C($key: String!, $keep: Boolean!) { chooseTemplate(key: $key, keepWords: $keep) }', { key, keep: keepWords })

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  w = await seedStoreWorld(db.sql, t, { now, secrets: null, lookup: null, studio: local.studio })
  host = await sandboxProcess()
  processes.push(host)
  sites = fakeSites()
  const template = await walk(baselineDir)
  await putText(sites, `templates/${core}/skeleton.json`, JSON.stringify({ files: [{ path: 'package.json', content: '{"name":"store"}\n' }, { path: '.github/workflows/build.yml', content: 'on: workflow_dispatch\n' }] }))
  await putText(sites, `templates/${core}/themes/baseline/source.json`, JSON.stringify({ files: template }))
  // A second template under the jewelry key: words in English only, another headline, its own look.
  const second = template
    .filter((f) => !f.path.startsWith('content/hi/'))
    .map((f) => (f.path === 'content/en/pages.json' ? { ...f, content: f.content.replace('Made slowly, worn for years', 'Classic for every day') } : f))
    .map((f) => (f.path === 'src/theme/styles/page.module.css' ? { ...f, content: `${f.content}\n.classic {\n  letter-spacing: 0.02em;\n}\n` } : f))
  await putText(sites, `templates/${core}/themes/jewelry/source.json`, JSON.stringify({ files: second }))
  // A template with its own image (#1537), under a key the gallery already offers.
  await putText(sites, `templates/${core}/themes/grocery/source.json`, JSON.stringify({ files: [...second, { path: 'src/theme/media/hero.webp', content: hero.toString('base64'), encoding: 'base64' }] }))
  await putText(sites, `templates/${core}/themes/home/source.json`, JSON.stringify({ files: template }))
  for (const storeId of [t.storeA1, t.storeA2, t.storeB1]) {
    await db.sql`update store set core_version = ${core}, main_language = 'en-IN' where id = ${storeId}`
    await db.sql`insert into store_language (store_id, language) values (${storeId}, 'en-IN'), (${storeId}, 'hi-IN') on conflict do nothing`
  }
  for (const storeId of [t.storeA1, t.storeB1]) {
    const [logo] = await db.sql<{ id: string }[]>`insert into asset (store_id, r2_key, kind, mime, bytes, checksum) values (${storeId}, ${`stores/${storeId}/assets/${crypto.randomUUID()}.png`}, 'image', 'image/png', 10, ${'0'.repeat(64)}) returning id`
    await db.sql`insert into storefront_brand (store_id, logo_asset_id) values (${storeId}, ${logo?.id ?? ''})`
  }
  await db.sql`insert into plan_entitlement (plan_id, partner_id, version, key, amount) select plan_id, partner_id, 1, 'history_days', 30 from store where plan_id is not null`
}, 180_000)

afterAll(async () => {
  for (const p of processes) await p.close()
  await db?.drop()
})

describe('the template gallery', () => {
  it('lists the offered templates by key, without the retired "Start from scratch"; the Manager reads it, Staff and suppliers are refused', async () => {
    const read = await w.gql('owner', '{ storefrontTemplates { key name tag current demoUrl } }')
    const rows = read.data?.['storefrontTemplates'] as { key: string; current: boolean; demoUrl: string | null }[]
    expect(rows.map((r) => r.key)).toEqual(['accessories', 'auto', 'bags', 'beauty', 'beverages', 'books', 'cameras', 'crafts', 'electronics', 'fashion', 'footwear', 'furniture', 'garden', 'general', 'gifts', 'grocery', 'hobbies', 'home', 'jewelry', 'kids', 'kitchen', 'office', 'perfumes', 'pets', 'spiritual', 'sports', 'tools', 'toys', 'watches', 'wellness'])
    expect(rows.some((r) => r.current)).toBe(false)
    expect(rows.every((r) => r.demoUrl === null)).toBe(true)
    expect((await w.gql('manager', '{ storefrontTemplates { key } }')).code).toBeUndefined()
    for (const who of ['staff', 'supplier'] as const) expect((await w.gql(who, '{ storefrontTemplates { key } }')).code).toBe('FORBIDDEN')
  })

  it('lists the store category’s template first, for that store only (#1537)', async () => {
    const forCategory = async (who: 'owner' | 'bOwner') =>
      ((await w.gql(who, '{ storefrontTemplates { key forCategory } }')).data?.['storefrontTemplates'] as { key: string; forCategory: boolean }[])
    await db.sql`update store set category_id = (select id from store_category where key = 'fashion_apparel') where id = ${t.storeA1}`
    await db.sql`update store set category_id = (select id from store_category where key = 'religious_spiritual') where id = ${t.storeB1}`
    // Every category starts from a template since #1799, so storeB1's goes without one for this case.
    await db.sql`update store_category set template_key = null where key = 'religious_spiritual'`
    try {
      expect((await forCategory('owner'))[0]).toEqual({ key: 'fashion', forCategory: true })
      expect((await forCategory('owner')).filter((r) => r.forCategory)).toHaveLength(1)
      expect((await forCategory('bOwner')).map((r) => r.key)).toEqual(['accessories', 'auto', 'bags', 'beauty', 'beverages', 'books', 'cameras', 'crafts', 'electronics', 'fashion', 'footwear', 'furniture', 'garden', 'general', 'gifts', 'grocery', 'hobbies', 'home', 'jewelry', 'kids', 'kitchen', 'office', 'perfumes', 'pets', 'spiritual', 'sports', 'tools', 'toys', 'watches', 'wellness'])
      expect((await forCategory('bOwner')).some((r) => r.forCategory)).toBe(false)
    } finally {
      await db.sql`update store set category_id = null where id in (${t.storeA1}, ${t.storeB1})`
      await db.sql`update store_category set template_key = 'spiritual' where key = 'religious_spiritual'`
    }
  })
})

describe('each store’s own storefront', () => {
  it('answers the caller’s store only, and a choice in one store leaves another’s draft and outbox alone', async () => {
    const [run] = await db.sql<{ id: string }[]>`
      insert into publish_run (store_id, kind, state, commit, template, core_version, uses_allowance, started_by_kind, created_at)
      values (${t.storeB1}, 'design', 'live', ${'b'.repeat(40)}, 'bloom', ${core}, false, 'system', now()) returning id`
    await db.sql`insert into design_version (store_id, number, commit, template, core_version, build_id, published_at, state) values (${t.storeB1}, 999, ${'b'.repeat(40)}, 'bloom', ${core}, ${run?.id ?? ''}, now(), 'live')`
    const read = async (who: Who) => (await w.gql(who, '{ storefront { status template live { number } history { number } } }')).data?.['storefront']
    expect(await read('bOwner')).toEqual({ status: 'not_started', template: 'bloom', live: { number: 999 }, history: [{ number: 999 }] })
    for (const who of ['owner', 'a2Owner'] as const) {
      const mine = (await read(who)) as { live: { number: number } | null; history: { number: number }[] }
      expect(mine.live?.number).not.toBe(999)
      expect(mine.history.map((v) => v.number)).not.toContain(999)
    }
    const outbox = async () => (await db.sql<{ n: number }[]>`select count(*)::int as n from outbox where store_id = ${t.storeB1}`)[0]?.n
    const before = await outbox()
    await choose('a2Owner', 'jewelry', false)
    expect(await outbox()).toBe(before)
    expect(await db.sql`select 1 from design_draft where store_id = ${t.storeB1}`).toHaveLength(0)
    await db.sql`delete from design_version where store_id = ${t.storeB1}`
    await db.sql`delete from publish_run where store_id = ${t.storeB1}`
  })

  it('refuses the choice to a partner’s support session until the store allows changes', async () => {
    const [agent] = await db.sql<{ id: string }[]>`insert into partner_user (partner_id, email, name, role_key, status) values (${t.partnerA}, 'ravi@partner-a.example', 'Ravi', 'partner-support', 'active') returning id`
    const [seat] = await db.sql<{ id: string }[]>`select id from membership where user_id = ${w.people.owner}`
    const at = now()
    // Once the store's own domain has connected, a support session waits for an Allow (#1340).
    await db.sql`update store set domain_connected_at = ${at} where id = ${t.storeA1}`
    await db.sql`
      insert into support_session (partner_id, store_id, membership_id, partner_user_id, reason, started_at, expires_at, handoff_hash, handoff_expires_at, access)
      values (${t.partnerA}, ${t.storeA1}, ${seat?.id ?? ''}, ${agent?.id ?? ''}, 'Help', ${at}, ${new Date(at.getTime() + 30 * 60_000)}, ${await hashSessionId('tok-studio')}, ${new Date(at.getTime() + 5 * 60_000)}, 'read')`
    const entered = await exchangeSupportHandoff({ sql: db.sql, partnerId: t.partnerA, activity: activityLog, facts: { requestId: 'r', ip: null, userAgent: null }, now }, 'tok-studio')
    const cookie = entered?.cookie ?? ''
    expect((await w.support(cookie, t.partnerA, '{ storefront { status } }')).code).toBeUndefined()
    expect((await w.support(cookie, t.partnerA, 'mutation { chooseTemplate(key: "jewelry", keepWords: false) }')).code).toBe('SUPPORT_READ_ONLY')
  })
})

describe('the version history', () => {
  it('comes newest first, 50 at a time, the live version always and the rest within the plan’s days', async () => {
    await db.sql`
      with runs as (
        insert into publish_run (store_id, kind, state, commit, template, core_version, uses_allowance, started_by_kind, created_at)
        select ${t.storeA2}, 'design', 'live', lpad(to_hex(n), 40, '0'), 'jewelry', ${core}, false, 'system', now() from generate_series(1, 53) n
        returning id, commit)
      insert into design_version (store_id, number, commit, template, core_version, build_id, published_at, state)
      select ${t.storeA2}, ('x' || right(commit, 8))::bit(32)::int, commit, 'jewelry', ${core}, id,
        case when commit = lpad(to_hex(1), 40, '0') then now() - interval '400 days' else now() end, case when commit = lpad(to_hex(1), 40, '0') then 'live' else 'kept' end
      from runs`
    const page = async (before?: number) => ((await w.gql('a2Owner', 'query H($b: Int) { storefront { history(before: $b) { number live } } }', { b: before ?? null })).data?.['storefront'] as { history: { number: number; live: boolean }[] }).history
    const first = await page()
    expect(first.map((v) => v.number)).toEqual(Array.from({ length: 50 }, (_, i) => 53 - i))
    const rest = await page(first.at(-1)?.number)
    expect(rest).toEqual([{ number: 3, live: false }, { number: 2, live: false }, { number: 1, live: true }])
  })
})

describe('choosing a template', () => {
  it('is refused until the brand is ready, and for a template that isn’t offered', async () => {
    expect((await choose('a2Owner', 'jewelry', false)).code).toBe('BRAND_NOT_READY')
    expect((await choose('owner', 'nope', false)).code).toBe('INVALID_TEMPLATE')
    expect((await choose('owner', 'baseline', false)).code).toBe('INVALID_TEMPLATE')
  })

  it('passes the brand check without a logo once the Owner has skipped Home’s logo step (#2131)', async () => {
    const skip = (skipped: boolean) => w.gql('a2Owner', 'mutation K($s: Boolean!) { skipSetupStep(step: brand, skipped: $s) }', { s: skipped })
    await skip(true)
    // An unknown key is checked after the brand, so the choice starts nothing.
    expect((await choose('a2Owner', 'nope', false)).code).toBe('INVALID_TEMPLATE')
    await skip(false)
    expect((await choose('a2Owner', 'nope', false)).code).toBe('BRAND_NOT_READY')
  })

  it('is refused to a store with its own storefront, which never gets a repo (PLATFORM-PROMPT §5.6)', async () => {
    await db.sql`update store set storefront_kind = 'own' where id = ${t.storeA1}`
    expect((await choose('owner', 'jewelry', false)).code).toBe('OWN_FRONTEND')
    await db.sql`update store set storefront_kind = 'ai' where id = ${t.storeA1}`
    expect(await db.sql`select 1 from outbox where kind = 'storefront.create' and store_id = ${t.storeA1}`).toHaveLength(0)
  })

  it('is the Owner’s: the Manager, Staff and a supplier are refused', async () => {
    for (const who of ['manager', 'staff', 'supplier'] as const) expect((await choose(who, 'jewelry', false)).code).toBe('FORBIDDEN')
  })

  it('the first time starts the create-storefront Workflow through the outbox, once', async () => {
    const first = await choose('owner', 'jewelry', false)
    expect(first).toMatchObject({ code: undefined, data: { chooseTemplate: 'creating' } })
    const queued = await db.sql<{ payload: { template: string; storeId: string } }[]>`select payload from outbox where kind = 'storefront.create' and store_id = ${t.storeA1}`
    expect(queued.map((q) => q.payload)).toEqual([expect.objectContaining({ template: 'jewelry', storeId: t.storeA1 })])
    expect((await choose('owner', 'home', false)).code).toBe('IN_PROGRESS')
    const [logged] = await db.sql<{ action: string; changes: unknown }[]>`select action, changes from activity_log where store_id = ${t.storeA1} and action = 'storefront.template_chosen'`
    expect(logged?.changes).toEqual([expect.objectContaining({ field: 'template', before: null, after: 'jewelry' })])
    const notes = await db.sql<{ role: string; text: string }[]>`select role, text from design_message where store_id = ${t.storeA1}`
    expect(notes).toEqual([{ role: 'note', text: 'template:jewelry' }])
    const status = await w.gql('owner', '{ storefront { status template draft { template } live { number } history { number } } }')
    expect(status.data?.['storefront']).toEqual({ status: 'creating', template: null, draft: null, live: null, history: [] })
  })

  it('later is a commit to the private draft with its preview, through the store’s own studio; nothing is pushed', async () => {
    await db.sql`update job set state = 'done' where store_id = ${t.storeB1} or store_id = ${t.storeA1}`
    await db.sql`update storefront set repo_state = 'ready', template = 'home', repo = 'sf-b1aaaaaaaa', repo_head = ${'a'.repeat(40)} where store_id = ${t.storeB1}`
    const pushes = async () => (await db.sql<{ n: number }[]>`select count(*)::int as n from storefront_push`)[0]?.n
    const before = await pushes()
    const chosen = await choose('bOwner', 'jewelry', true)
    expect(chosen).toMatchObject({ code: undefined, data: { chooseTemplate: 'not_published' } })
    const [draft] = await db.sql<{ head_commit: string; template: string; preview_deploy_ref: string; changed_by: string }[]>`
      select head_commit, template, preview_deploy_ref, changed_by from design_draft where store_id = ${t.storeB1}`
    expect(draft).toMatchObject({ template: 'jewelry', changed_by: w.people.bOwner })
    expect(drafts.objects.has(draftBundle(t.storeB1))).toBe(true)
    expect(sites.keys(previewFolder(t.storeB1, draft?.preview_deploy_ref ?? '')).length).toBeGreaterThan(0)
    expect(await pushes()).toBe(before)
    expect(local.calls.every((c) => c.storeId === c.contextStore)).toBe(true)
    expect(local.calls.some((c) => c.storeId === t.storeB1)).toBe(true)

    const entries = (await db.sql<{ n: number }[]>`select count(*)::int as n from activity_log where store_id = ${t.storeB1} and action = 'storefront.template_chosen'`)[0]?.n
    // The template the draft already uses changes nothing and records nothing.
    expect((await choose('bOwner', 'jewelry', true)).code).toBeUndefined()
    expect((await db.sql<{ n: number }[]>`select count(*)::int as n from activity_log where store_id = ${t.storeB1} and action = 'storefront.template_chosen'`)[0]?.n)
      .toBe(entries)
    const again = await choose('bOwner', 'home', false)
    expect(again.code).toBeUndefined()
    const [moved] = await db.sql<{ head_commit: string; template: string }[]>`select head_commit, template from design_draft where store_id = ${t.storeB1}`
    expect(moved?.template).toBe('home')
    expect(moved?.head_commit).not.toBe(draft?.head_commit)
    const read = await w.gql('bOwner', '{ storefront { status template draft { template previewReady } } storefrontTemplates { key current } }')
    expect(read.data?.['storefront']).toEqual({ status: 'not_published', template: 'home', draft: { template: 'home', previewReady: true } })
    expect((read.data?.['storefrontTemplates'] as { key: string; current: boolean }[]).filter((r) => r.current).map((r) => r.key)).toEqual(['home'])
  })

  it('brings a template’s own images with Change template, and takes them away again with the next one (#1537)', async () => {
    const mediaAtHead = async () => {
      const [draft] = await db.sql<{ head_commit: string }[]>`select head_commit from design_draft where store_id = ${t.storeB1}`
      return sandboxClient(host.send, t.storeB1).media(draft?.head_commit ?? '')
    }
    expect((await choose('bOwner', 'grocery', false)).code).toBeUndefined()
    expect((await mediaAtHead()).media).toEqual([expect.objectContaining({ path: 'src/theme/media/hero.webp', content: hero.toString('base64') })])
    expect((await choose('bOwner', 'jewelry', false)).code).toBeUndefined()
    const after = await mediaAtHead()
    expect(after.media).toEqual([])
    expect(after.removed).toEqual([expect.objectContaining({ path: 'src/theme/media/hero.webp' })])
  })
})
