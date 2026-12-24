import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { storePolicy, type StoreContext } from '#apis/store/access'
import { handleAssets } from '#apis/store/assets'
import { handleDocument } from '#apis/store/documents'
import { storeSchema } from '#apis/store/schema'
import { handleSupportSession, supportSessionPaths } from '#apis/store/supportSession'
import { hashSessionId } from '#auth/session'
import { storeRoleHas, type StorePermission } from '#auth/storePermissions'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { storeActivityFor, supportCookieName } from '#auth/storeSupport'
import { hiddenFromSupport } from '#apis/store/shopperDetails'
import { withScope, withSystemScope } from '#db/scoped/index'
import { markStoreDomainConnected } from '#db/scoped/stores'
import { activityLog } from '#saas/activity/index'
import { supportSessionMs } from '#saas/support/index'
import { prepareEmail } from '#saas/email/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'
import { homeAudit } from '#engine/modules/reports/index'

// Card #331 (SAPI 21): a partner support session on the store's side (ACCESS.md §8, §11): the
// exchange, read-only until the store allows writes, the "never" list, the switch, and isolation.

let db: TestDatabase
let t: Tenants
const start = new Date('2026-10-05T09:00:00Z')
let clock = start
const hosts = { a: 'store.partner-a.example', b: 'store.partner-b.example' }
const people = { owner: '', manager: '', staff: '', supplier: '', a2Owner: '', bOwner: '' }
const seats = { owner: '', manager: '', staff: '', supplier: '', a2Owner: '', bOwner: '' }
const cookies: Record<keyof typeof people, string> = { owner: '', manager: '', staff: '', supplier: '', a2Owner: '', bOwner: '' }
const agents = { priya: '', sam: '', bo: '' }

type Who = keyof typeof people
const partnerOf = (who: Who) => (who === 'bOwner' ? t.partnerB : t.partnerA)
const storeOf = (who: Who) => (who === 'bOwner' ? t.storeB1 : who === 'a2Owner' ? t.storeA2 : t.storeA1)

const user = async (partnerId: string, email: string, name: string) =>
  (await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${partnerId}, ${email}, ${name}, 'active') returning id`)[0]?.id ?? ''
const seat = async (userId: string, storeId: string, role: string, sellerId: string | null = null) =>
  (await db.sql<{ id: string }[]>`insert into membership (user_id, store_id, seller_id, role_key, status) values (${userId}, ${storeId}, ${sellerId}, ${role}, 'active') returning id`)[0]?.id ?? ''
const agent = async (partnerId: string, email: string) =>
  (await db.sql<{ id: string }[]>`insert into partner_user (partner_id, email, name, role_key, status) values (${partnerId}, ${email}, ${email.split('@')[0] ?? 'x'}, 'partner-support', 'active') returning id`)[0]?.id ?? ''

/** A session as #202's start leaves it, with a handoff token the test knows. */
const opened = async (who: Who, agentId: string, token: string, minutes = supportSessionMs / 60_000) => {
  const [row] = await db.sql<{ id: string }[]>`
    insert into support_session (partner_id, store_id, membership_id, partner_user_id, reason, ticket, started_at, expires_at, handoff_hash, handoff_expires_at)
    values (${partnerOf(who)}, ${storeOf(who)}, ${seats[who]}, ${agentId}, 'Photos look blurry', 'ZD-4821', ${clock}, ${new Date(clock.getTime() + minutes * 60_000)}, ${await hashSessionId(token)}, ${new Date(clock.getTime() + 5 * 60_000)})
    returning id
  `
  return row?.id ?? ''
}

const portal = (host: string, path: string, body: unknown, cookie?: string) =>
  handleSupportSession(
    new Request(`https://${host}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: `https://${host}`, 'cf-connecting-ip': '203.0.113.7', ...(cookie ? { cookie: `${supportCookieName}=${cookie}` } : {}) } }),
    new URL(`https://${host}${path}`),
    { sql: db.sql, partnerId: host === hosts.a ? t.partnerA : t.partnerB, activity: activityLog, now: () => clock, allowExchange: async () => true, allowRead: async () => true },
  )

/** The support cookie the exchange sets, or '' when it refused. */
const enter = async (token: string, host = hosts.a): Promise<string> => {
  const response = await portal(host, supportSessionPaths.handoff, { token })
  return /__Host-portal_support=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1] ?? ''
}

type PortalView = { session: { state: string; endedBy: string | null; writeRequest: { state: string } | null } & Record<string, unknown> }
const currentOf = async (cookie: string) => (await (await portal(hosts.a, supportSessionPaths.current, {}, cookie)).json()) as PortalView

type Caller = { person: Who } | { support: string; partnerId?: string; store?: string }

const contextFor = async (caller: Caller): Promise<StoreContext> => {
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const partnerId = 'person' in caller ? partnerOf(caller.person) : (caller.partnerId ?? t.partnerA)
  const headers: Record<string, string> = 'person' in caller ? { cookie: `${storeCookieName}=${cookies[caller.person]}`, [storeHeader]: storeOf(caller.person) } : { cookie: `${supportCookieName}=${caller.support}`, ...(caller.store ? { [storeHeader]: caller.store } : {}) }
  const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), partnerId, clock, activityLog, facts)
  return { standing, partnerId, sql: db.sql, activity: storeActivityFor(standing, activityLog), facts, now: () => clock }
}

const gql = async <T = Record<string, unknown>>(source: string, caller: Caller, variables: Record<string, unknown> = {}) => {
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, variableValues: variables, contextValue: await contextFor(caller) })
  const error = result.errors?.[0]
  if (error && error.extensions['code'] === undefined) throw error
  return { data: (result.data ?? null) as T | null, code: error?.extensions['code'] as string | undefined }
}

const q = {
  access: `{ supportAccess { allowed sessions { nodes { id agentName partnerName actingAs { name role } reason ticket endedBy endedByName access allowedBy writeRequest { note state } } } } }`,
  banner: `{ storeState { support { partnerName agentFirstName sessionId access allowedBy writeRequest { note state } } } }`,
  set: `mutation($a: Boolean!) { setSupportAccess(allowed: $a) { allowed ended } }`,
  allow: `mutation($id: ID!) { allowSupportWrite(sessionId: $id) }`,
  deny: `mutation($id: ID!) { denySupportWrite(sessionId: $id) }`,
  ask: `mutation($n: String!) { requestSupportWrite(note: $n) }`,
  issue: `mutation($id: ID!) { issueSupportWriteCode(sessionId: $id) { code expiresAt } }`,
  redeem: `mutation($c: String!) { redeemSupportWriteCode(code: $c) }`,
  taxSetup: `{ taxSetup { pricesIncludeTax } }`,
  includeTax: `mutation($i: Boolean!) { setPricesIncludeTax(included: $i) }`,
}

type AccessView = { supportAccess: { allowed: boolean; sessions: { nodes: { id: string; agentName: string; endedBy: string | null; endedByName: string | null; access: string; allowedBy: string | null; writeRequest: { note: string; state: string } | null }[] } } }

const entries = (sessionId: string) =>
  db.sql<{ action: string; actor_kind: string; actor_id: string | null; on_behalf_of_id: string | null; reason: string | null; target_label: string | null; visibility: string }[]>`
    select action, actor_kind, actor_id, on_behalf_of_id, reason, target_label, visibility from activity_log where access_ref = ${sessionId} order by occurred_at, id
  `

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  await db.sql`insert into partner_domain (partner_id, kind, host, status, record_type, expected) values (${t.partnerA}, 'portal', ${hosts.a}, 'live', 'CNAME', 'x'), (${t.partnerB}, 'portal', ${hosts.b}, 'live', 'CNAME', 'x')`
  people.owner = await user(t.partnerA, 'owner@a.example', 'Olivia Owner')
  people.manager = await user(t.partnerA, 'manager@a.example', 'Mo Manager')
  people.staff = await user(t.partnerA, 'staff@a.example', 'Sam Staff')
  people.supplier = await user(t.partnerA, 'nadia@anand.example', 'Nadia Tran')
  people.a2Owner = await user(t.partnerA, 'owner@a2.example', 'Ada Owner')
  people.bOwner = await user(t.partnerB, 'owner@b.example', 'Bea Owner')
  seats.owner = await seat(people.owner, t.storeA1, 'owner')
  seats.manager = await seat(people.manager, t.storeA1, 'manager')
  seats.staff = await seat(people.staff, t.storeA1, 'staff')
  seats.supplier = await seat(people.supplier, t.storeA1, 'supplier-admin', t.sellerA1First)
  seats.a2Owner = await seat(people.a2Owner, t.storeA2, 'owner')
  seats.bOwner = await seat(people.bOwner, t.storeB1, 'owner')
  agents.priya = await agent(t.partnerA, 'priya@partner-a.example')
  agents.sam = await agent(t.partnerA, 'sam@partner-a.example')
  agents.bo = await agent(t.partnerB, 'bo@partner-b.example')
}, 120_000)

afterAll(async () => {
  await db?.drop()
})

beforeEach(async () => {
  // Each test starts with no open session, support on, the stores' own domains connected (#1340), and a fresh clock step.
  clock = new Date(clock.getTime() + 60 * 60_000)
  await db.sql`update support_session set ended_at = ${clock} where ended_at is null`
  await db.sql`update store set support_access_allowed = true, status = 'trial', domain_connected_at = ${start}`
  await db.sql`update membership set status = 'active'`
  // Fresh person sessions at the test's clock, inside their idle bound (ACCESS.md §4).
  for (const who of Object.keys(people) as Who[]) cookies[who] = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: people[who], partnerId: partnerOf(who) }, clock))
})

describe('the exchange', () => {
  it('spends a link once for a cookie that acts as the user, read-only, and logs the entry', async () => {
    const id = await opened('owner', agents.priya, 'tok-enter')
    const cookie = await enter('tok-enter')
    expect(cookie).not.toBe('')
    expect(await enter('tok-enter')).toBe('')
    const current = await currentOf(cookie)
    expect(current.session).toMatchObject({ id, state: 'open', endedBy: null, agentName: 'priya', actingAs: { name: 'Olivia Owner', role: 'owner' }, access: 'read', writeRequest: null })
    expect((await gql(q.taxSetup, { support: cookie })).code).toBeUndefined()
    expect((await gql(q.access, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await entries(id)).map((e) => e.action)).toEqual(['support_session.entered', 'support_session.viewed'])
    const viewed = (await entries(id))[1]
    expect(viewed).toMatchObject({ actor_kind: 'support_session', actor_id: id, on_behalf_of_id: agents.priya, target_label: 'taxSetup', visibility: 'store' })
  })

  it('logs a file it opens through the asset and document routes, by the file’s id (LOGGING.md §3)', async () => {
    const id = await opened('owner', agents.priya, 'tok-files')
    const ctx = await contextFor({ support: await enter('tok-files') })
    const photo = crypto.randomUUID()
    const label = crypto.randomUUID()
    await handleAssets(new Request(`https://store.example/api/assets/${photo}`), ctx, null)
    await handleDocument(new Request(`https://store.example/api/documents/${label}`), ctx, null)
    const viewed = await db.sql<{ target_id: string; target_label: string }[]>`select target_id, target_label from activity_log where access_ref = ${id} and action = 'support_session.viewed' order by occurred_at, id`
    expect(viewed).toEqual([{ target_id: photo, target_label: 'assets' }, { target_id: label, target_label: 'documents' }])
  })

  it('refuses a link past its five minutes, on another partner’s host, or once support is off', async () => {
    await opened('owner', agents.priya, 'tok-late')
    clock = new Date(clock.getTime() + 6 * 60_000)
    expect(await enter('tok-late')).toBe('')
    await db.sql`update support_session set ended_at = ${clock} where ended_at is null`
    await opened('owner', agents.priya, 'tok-host')
    expect(await enter('tok-host', hosts.b)).toBe('')
    await db.sql`update store set support_access_allowed = false where id = ${t.storeA1}`
    expect(await enter('tok-host')).toBe('')
    const bad = await portal(hosts.a, supportSessionPaths.handoff, { token: 'tok-host' })
    expect(await bad.json()).toEqual({ ok: false, code: 'HANDOFF_INVALID' })
  })

  it('lets one of two exchanges of the same link win', async () => {
    await opened('owner', agents.priya, 'tok-race')
    const both = await Promise.all([enter('tok-race'), enter('tok-race')])
    expect(both.filter((c) => c !== '')).toHaveLength(1)
  })
})

describe('read-only until the store allows writes', () => {
  it('refuses every mutation a read-only session reaches, except asking for writes or typing a code', async () => {
    await opened('owner', agents.priya, 'tok-every')
    const ctx = await contextFor({ support: await enter('tok-every') })
    const mutation = storeSchema.getMutationType()
    const codes = new Map<string, string>()
    for (const field of Object.values(mutation?.getFields() ?? {})) {
      const access = field.extensions.access
      if (!access) throw new Error(`${field.name} declares no access`)
      const code = await storePolicy.authorize(access, ctx, {}, 'mutation', { name: field.name, root: true }).then(
        () => 'admitted',
        (error: { extensions?: { code?: string } }) => error.extensions?.code ?? 'error',
      )
      codes.set(field.name, code)
    }
    expect([...codes].filter(([, code]) => code === 'admitted').map(([name]) => name).sort()).toEqual(['redeemSupportWriteCode', 'renewStudioSession', 'requestSupportWrite'])
    // FORBIDDEN is a supplier's own field, which the Owner's seat never holds.
    expect([...codes].filter(([, c]) => !['admitted', 'SUPPORT_READ_ONLY', 'BLOCKED_FOR_SUPPORT', 'FORBIDDEN'].includes(c))).toEqual([])
    const fields = mutation?.getFields() ?? {}
    const forbiddenHeld = [...codes].filter(([name, c]) => c === 'FORBIDDEN' && storeRoleHas({ side: 'merchant', role: 'owner' }, String(fields[name]?.extensions.access?.permission) as StorePermission))
    expect(forbiddenHeld).toEqual([])
    expect(codes.get('setPricesIncludeTax')).toBe('SUPPORT_READ_ONLY')
    expect(codes.get('changePassword')).toBe('BLOCKED_FOR_SUPPORT')
    expect(codes.get('inviteMember')).toBe('BLOCKED_FOR_SUPPORT')
    // What #1344 opened still waits for an Allow.
    for (const name of ['chooseTemplate', 'askDesign', 'publishDesign', 'previewLink', 'endPreviewLinks', 'changePlan', 'setPaymentMethod', 'keepProducts', 'cancelStore', 'connectStoreAiAccount']) expect(codes.get(name), name).toBe('SUPPORT_READ_ONLY')
  })

  it('refuses a real write end to end and the database refuses it too', async () => {
    await opened('owner', agents.priya, 'tok-write')
    const cookie = await enter('tok-write')
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBe('SUPPORT_READ_ONLY')
    expect((await gql(`{ profile { email } }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(`{ myStores { pageInfo { hasNextPage } } }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
  })
})

describe('write elevation', () => {
  it('shows the request in the banner, lets a Manager allow it, emails the Owners and attributes the write', async () => {
    const id = await opened('owner', agents.priya, 'tok-allow')
    const cookie = await enter('tok-allow')
    expect((await gql(q.ask, { support: cookie }, { n: 'Fix the product photos for ZD-4821' })).data?.['requestSupportWrite']).toBe(true)
    expect((await gql(q.ask, { support: cookie }, { n: 'Again' })).code).toBe('ALREADY_ASKED')
    expect((await gql(q.ask, { person: 'owner' }, { n: 'Not mine' })).code).toBe('FORBIDDEN')
    const banner = (await gql<{ storeState: { support: Record<string, unknown> } }>(q.banner, { person: 'staff' })).data?.storeState.support
    expect(banner).toMatchObject({ sessionId: id, access: 'read', writeRequest: { note: 'Fix the product photos for ZD-4821', state: 'pending' } })
    expect((await gql(q.allow, { person: 'staff' }, { id })).code).toBe('FORBIDDEN')
    expect((await gql(q.allow, { person: 'supplier' }, { id })).code).toBe('FORBIDDEN')
    expect((await gql(q.allow, { person: 'bOwner' }, { id })).code).toBe('NOT_PENDING')
    expect((await gql(q.allow, { person: 'a2Owner' }, { id })).code).toBe('NOT_PENDING')
    expect((await gql(q.allow, { person: 'manager' }, { id })).data?.['allowSupportWrite']).toBe(true)
    expect((await gql(q.allow, { person: 'owner' }, { id })).code).toBe('NOT_PENDING')

    const [email] = await db.sql<{ payload: { template: string }; store_id: string }[]>`select payload, store_id from outbox where idempotency_key like ${`%support-write-allowed:${id}%`}`
    expect(email).toMatchObject({ payload: { template: 'support-write-allowed' }, store_id: t.storeA1 })
    const prepared = await withSystemScope(db.sql, (tx) => prepareEmail(tx, { payload: email?.payload, partnerId: t.partnerA, storeId: t.storeA1 }, { adminHost: 'admin.example', platformHost: 'platform.example', shopDomain: { domain: 'shop.example', suffix: '' } }, clock))
    expect(prepared.send && prepared.to).toEqual(['owner@a.example'])

    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBeUndefined()
    const write = (await entries(id)).find((e) => e.action !== 'support_session.viewed' && e.actor_kind === 'support_session' && !e.action.startsWith('support_session.'))
    expect(write).toMatchObject({ actor_kind: 'support_session', actor_id: id, on_behalf_of_id: agents.priya })
    expect((await entries(id)).map((e) => e.action)).toEqual(expect.arrayContaining(['support_session.write_requested', 'support_session.write_allowed']))
    // Setting the store up: skipping a Home step is the Owner's, logged as the session with its agent (#1344).
    expect((await gql(`mutation { skipSetupStep(step: shipping, skipped: true) }`, { support: cookie })).code).toBeUndefined()
    expect((await entries(id)).find((e) => e.action === homeAudit.setupStepSkipped)).toMatchObject({ actor_kind: 'support_session', actor_id: id, on_behalf_of_id: agents.priya })
    // The database refuses a support session API keys, webhooks and apps (migrations 0150-0152).
    expect((await gql(`mutation { createApiKey(name: "Feed", scopes: ["catalog.read"]) { id } }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
  })

  it('keeps the "never" list refused once allowed: people, its own access, the switch, the person’s account', async () => {
    const id = await opened('owner', agents.priya, 'tok-never')
    const cookie = await enter('tok-never')
    await gql(q.ask, { support: cookie }, { n: 'Shipping rates' })
    await gql(q.allow, { person: 'owner' }, { id })
    expect((await gql(q.set, { support: cookie }, { a: false })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(q.allow, { support: cookie }, { id })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(`mutation { inviteMember(email: "x@a.example", role: "staff") }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(`mutation { changeRole(membershipId: "${seats.manager}", role: "owner") }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(`mutation { removeMember(membershipId: "${seats.owner}") }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(`mutation { changePassword(current: "a", next: "b") }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    // An Owner's own Allow sends no email: only a Manager's does.
    expect(await db.sql`select 1 from outbox where idempotency_key like ${`%support-write-allowed:${id}%`}`).toHaveLength(0)
  })

  it('denies: the session stays read-only, and may ask again', async () => {
    const id = await opened('owner', agents.priya, 'tok-deny')
    const cookie = await enter('tok-deny')
    await gql(q.ask, { support: cookie }, { n: 'Edit a product' })
    expect((await gql(q.deny, { person: 'manager' }, { id })).data?.['denySupportWrite']).toBe(true)
    expect((await gql(q.includeTax, { support: cookie }, { i: false })).code).toBe('SUPPORT_READ_ONLY')
    const current = await currentOf(cookie)
    expect(current.session.writeRequest?.state).toBe('denied')
    expect((await gql(q.ask, { support: cookie }, { n: 'Please, one product' })).data?.['requestSupportWrite']).toBe(true)
  })
})

describe('a write code (ACCESS.md §8)', () => {
  const issue = async (who: Who, id: string) => (await gql<{ issueSupportWriteCode: { code: string; expiresAt: string } }>(q.issue, { person: who }, { id })).data?.issueSupportWriteCode
  const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0')

  it('lets a Manager issue one the agent types to make changes, emails the Owners, and never stores or logs the code', async () => {
    const id = await opened('owner', agents.priya, 'tok-code')
    const cookie = await enter('tok-code')
    expect((await gql(q.issue, { person: 'staff' }, { id })).code).toBe('FORBIDDEN')
    expect((await gql(q.issue, { person: 'bOwner' }, { id })).code).toBe('NOT_PENDING')
    expect((await gql(q.issue, { support: cookie }, { id })).code).toBe('BLOCKED_FOR_SUPPORT')
    const given = await issue('manager', id)
    expect(given?.code).toMatch(/^\d{6}$/)
    expect(given?.expiresAt).toBe(new Date(clock.getTime() + 10 * 60_000).toISOString())
    expect((await gql(q.redeem, { person: 'owner' }, { c: given?.code ?? '' })).code).toBe('FORBIDDEN')
    expect((await gql(q.redeem, { support: cookie }, { c: given?.code ?? '' })).data?.['redeemSupportWriteCode']).toBe(true)
    expect((await gql(q.redeem, { support: cookie }, { c: given?.code ?? '' })).code).toBe('ALREADY_ALLOWED')
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBeUndefined()

    const banner = (await gql<{ storeState: { support: Record<string, unknown> } }>(q.banner, { person: 'owner' })).data?.storeState.support
    expect(banner).toMatchObject({ access: 'write', allowedBy: 'Mo Manager' })
    expect(await db.sql`select 1 from outbox where idempotency_key like ${`%support-write-allowed:${id}%`}`).toHaveLength(1)
    const [row] = await db.sql<{ write_code_hash: string | null }[]>`select write_code_hash from support_session where id = ${id}`
    expect(row?.write_code_hash).toBeNull()
    expect((await entries(id)).map((e) => e.action)).toEqual(expect.arrayContaining(['support_session.write_code_issued', 'support_session.write_code_used']))
    const logged = await db.sql<{ reason: string | null; changes: unknown }[]>`select reason, changes from activity_log where access_ref = ${id} and action like 'support_session.write_code%'`
    expect(logged.map((e) => [e.reason, e.changes])).toEqual([[null, []], [null, []]])
  })

  it('voids a code after five wrong tries, refuses an expired one, and a new code replaces the last', async () => {
    const id = await opened('owner', agents.priya, 'tok-code-wrong')
    const cookie = await enter('tok-code-wrong')
    const first = await issue('owner', id)
    const second = await issue('owner', id)
    expect((await gql(q.redeem, { support: cookie }, { c: first?.code === second?.code ? wrong(first?.code ?? '0') : first?.code ?? '' })).code).toBe('CODE_INVALID')
    expect((await gql(q.redeem, { support: cookie }, { c: 'abc' })).code).toBe('INVALID_INPUT')
    for (let i = 0; i < 4; i += 1) expect((await gql(q.redeem, { support: cookie }, { c: wrong(second?.code ?? '0') })).code).toBe('CODE_INVALID')
    expect((await gql(q.redeem, { support: cookie }, { c: second?.code ?? '' })).code).toBe('CODE_INVALID')
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBe('SUPPORT_READ_ONLY')

    const late = await issue('owner', id)
    clock = new Date(clock.getTime() + 11 * 60_000)
    expect((await gql(q.redeem, { support: cookie }, { c: late?.code ?? '' })).code).toBe('CODE_INVALID')
    // An Owner's code, like an Owner's Allow, sends no email.
    expect(await db.sql`select 1 from outbox where idempotency_key like ${`%support-write-allowed:${id}%`}`).toHaveLength(0)
  })

  it('stops working once its issuer is no longer an active Owner or Manager of the store', async () => {
    const id = await opened('owner', agents.priya, 'tok-code-demoted')
    const cookie = await enter('tok-code-demoted')
    const given = await issue('manager', id)
    await db.sql`update membership set role_key = 'staff' where id = ${seats.manager}`
    try {
      expect((await gql(q.redeem, { support: cookie }, { c: given?.code ?? '' })).code).toBe('CODE_INVALID')
      expect((await db.sql<{ access: string }[]>`select access from support_session where id = ${id}`)[0]?.access).toBe('read')
      expect(await db.sql`select 1 from outbox where idempotency_key like ${`%support-write-allowed:${id}%`}`).toHaveLength(0)
    } finally {
      await db.sql`update membership set role_key = 'manager' where id = ${seats.manager}`
    }
    const again = await issue('manager', id)
    await db.sql`update membership set status = 'suspended' where id = ${seats.manager}`
    expect((await gql(q.redeem, { support: cookie }, { c: again?.code ?? '' })).code).toBe('CODE_INVALID')
  })

  it('works only while the session is open and support is on', async () => {
    const id = await opened('owner', agents.priya, 'tok-code-off')
    const cookie = await enter('tok-code-off')
    const given = await issue('owner', id)
    await gql(q.set, { person: 'owner' }, { a: false })
    expect((await gql(q.redeem, { support: cookie }, { c: given?.code ?? '' })).data?.['redeemSupportWriteCode']).toBeFalsy()
    await gql(q.set, { person: 'owner' }, { a: true })
    expect((await gql(q.issue, { person: 'owner' }, { id })).code).toBe('NOT_PENDING')
    expect((await db.sql<{ access: string }[]>`select access from support_session where id = ${id}`)[0]?.access).toBe('read')
  })
})

describe('a new store whose Owner hasn’t accepted (ACCESS.md §8)', () => {
  it('writes as the invited Owner without an Allow, keeps the "never" list, and is read-only once the Owner accepts', async () => {
    // A new store: its Owner and its one Manager haven't accepted, so nobody can give an Allow.
    await db.sql`update membership set status = 'invited' where id in (${seats.owner}, ${seats.manager})`
    await db.sql`update "user" set status = 'invited' where id = ${people.owner}`
    try {
      const id = await opened('owner', agents.priya, 'tok-new-store')
      const cookie = await enter('tok-new-store')
      expect(cookie).not.toBe('')
      expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBeUndefined()
      expect((await entries(id)).some((e) => e.actor_kind === 'support_session' && !e.action.startsWith('support_session.'))).toBe(true)
      // The merchant side says so too: Staff see that support can make changes, not "Read-only" (#1328).
      type Banner = { storeState: { support: { access: string } } }
      expect((await gql<Banner>(`{ storeState { support { access } } }`, { person: 'staff' })).data?.storeState.support.access).toBe('write')
      expect((await gql(`mutation { inviteMember(email: "x@a.example", role: "staff") }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
      expect((await gql(q.set, { support: cookie }, { a: false })).code).toBe('BLOCKED_FOR_SUPPORT')
      await db.sql`update membership set status = 'active' where id = ${seats.owner}`
      await db.sql`update "user" set status = 'active' where id = ${people.owner}`
      expect((await gql(q.includeTax, { support: cookie }, { i: false })).code).toBe('SUPPORT_READ_ONLY')
      expect((await gql<Banner>(`{ storeState { support { access } } }`, { person: 'staff' })).data?.storeState.support.access).toBe('read')
    } finally {
      await db.sql`update "user" set status = 'active' where id = ${people.owner}`
    }
  })

  it('gives an invited second Owner’s seat nothing while the store has an active Owner: the link opens nothing', async () => {
    const second = await user(t.partnerA, 'second.owner@a.example', 'Sid Second')
    const [row] = await db.sql<{ id: string }[]>`insert into membership (user_id, store_id, role_key, status) values (${second}, ${t.storeA1}, 'owner', 'invited') returning id`
    const membership = row?.id ?? ''
    try {
      await db.sql`
        insert into support_session (partner_id, store_id, membership_id, partner_user_id, reason, started_at, expires_at, handoff_hash, handoff_expires_at)
        values (${t.partnerA}, ${t.storeA1}, ${membership}, ${agents.priya}, 'Setting up', ${clock}, ${new Date(clock.getTime() + 30 * 60_000)}, ${await hashSessionId('tok-second-owner')}, ${new Date(clock.getTime() + 5 * 60_000)})
      `
      expect(await enter('tok-second-owner')).toBe('')
    } finally {
      await db.sql`delete from support_session where membership_id = ${membership}`
      await db.sql`delete from membership where id = ${membership}`
      await db.sql`delete from "user" where id = ${second}`
    }
  })

  it('still refuses any other invited seat: the link opens nothing', async () => {
    await db.sql`update membership set status = 'invited' where id = ${seats.manager}`
    await opened('manager', agents.sam, 'tok-new-manager')
    expect(await enter('tok-new-manager')).toBe('')
  })
})

describe('before the store’s own domain connects (#1340)', () => {
  const unconnected = () => db.sql`update store set domain_connected_at = null where id = ${t.storeA1}`

  it('admits every write but the "never" list, shoppers and their exports included', async () => {
    await unconnected()
    await opened('owner', agents.priya, 'tok-setup-every')
    const ctx = await contextFor({ support: await enter('tok-setup-every') })
    const codes = new Map<string, string>()
    for (const field of Object.values(storeSchema.getMutationType()?.getFields() ?? {})) {
      const access = field.extensions.access
      if (!access) throw new Error(`${field.name} declares no access`)
      codes.set(field.name, await storePolicy.authorize(access, ctx, {}, 'mutation', { name: field.name, root: true }).then(() => 'admitted', (error: { extensions?: { code?: string } }) => error.extensions?.code ?? 'error'))
    }
    expect([...codes].filter(([, code]) => code === 'SUPPORT_READ_ONLY')).toEqual([])
    for (const name of ['setPricesIncludeTax', 'cancelOrder', 'refund', 'markOrderPaid', 'addOrderNote']) expect(codes.get(name)).toBe('admitted')
    for (const name of ['addCustomer', 'updateCustomer', 'setCustomerNote', 'exportCustomers', 'exportOrders', 'inviteMember', 'changePassword', 'setSupportAccess']) expect(codes.get(name)).toBe('BLOCKED_FOR_SUPPORT')
  })

  it('makes a change without an Allow, says so in the banner, and has nothing to ask for', async () => {
    await unconnected()
    const id = await opened('owner', agents.priya, 'tok-setup')
    const cookie = await enter('tok-setup')
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBeUndefined()
    expect((await entries(id)).some((e) => e.actor_kind === 'support_session' && e.on_behalf_of_id === agents.priya && !e.action.startsWith('support_session.'))).toBe(true)
    const banner = (await gql<{ storeState: { support: Record<string, unknown> } }>(q.banner, { person: 'staff' })).data?.storeState.support
    expect(banner).toMatchObject({ sessionId: id, access: 'write', allowedBy: null })
    expect((await gql(q.ask, { support: cookie }, { n: 'Shipping rates' })).code).toBe('ALREADY_ALLOWED')
    expect((await gql(`{ orderExports { id } }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
    expect((await gql(`{ customerExports { id } }`, { support: cookie })).code).toBe('BLOCKED_FOR_SUPPORT')
  })

  it('asks from the next request once the domain connects, and the domain going away doesn’t undo it', async () => {
    await unconnected()
    await opened('owner', agents.priya, 'tok-connects')
    const cookie = await enter('tok-connects')
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBeUndefined()
    await withSystemScope(db.sql, (tx) => markStoreDomainConnected(tx, t.storeA1, clock))
    expect((await gql(q.includeTax, { support: cookie }, { i: false })).code).toBe('SUPPORT_READ_ONLY')
    // Connecting again later never moves the first time.
    await withSystemScope(db.sql, (tx) => markStoreDomainConnected(tx, t.storeA1, new Date(clock.getTime() + 86_400_000)))
    const [row] = await db.sql<{ domain_connected_at: Date }[]>`select domain_connected_at from store where id = ${t.storeA1}`
    expect(row?.domain_connected_at.toISOString()).toBe(clock.toISOString())
    expect((await gql(q.includeTax, { support: cookie }, { i: false })).code).toBe('SUPPORT_READ_ONLY')
  })

  it('leaves the switch with the store: Off still ends the session', async () => {
    await unconnected()
    await opened('owner', agents.priya, 'tok-setup-off')
    const cookie = await enter('tok-setup-off')
    await gql(q.set, { person: 'owner' }, { a: false })
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBe('UNAUTHENTICATED')
  })
})

describe('shoppers’ details (#1340)', () => {
  const shopper = { customer: '', order: '', number: 'A1-90001' }
  beforeAll(async () => {
    shopper.customer = (await db.sql<{ id: string }[]>`insert into customer (store_id, email, phone, name, status, note) values (${t.storeA1}, 'jenna@shopper.example', '+919800000002', 'Jenna Rao', 'active', 'Prefers a call after 6') returning id`)[0]?.id ?? ''
    await db.sql`insert into customer_address (customer_id, store_id, name, line1, city, region, postal_code, country, phone, is_default_shipping) values (${shopper.customer}, ${t.storeA1}, 'Jenna Rao', '12 MG Road', 'Pune', 'MH', '411001', 'IN', '+919800000002', true)`
    shopper.order = (await db.sql<{ id: string }[]>`
      insert into "order" (store_id, customer_id, state, payment_state, currency, number, placed_at, subtotal_amount, shipping_amount, total_amount, payment_method, stock_reserved, email, phone, shopper_note, shipping_address)
      values (${t.storeA1}, ${shopper.customer}, 'placed', 'pending', 'INR', ${shopper.number}, ${start}, 4500, 500, 5000, 'cod', true, 'jenna@shopper.example', '+919800000002', 'Ring twice',
        ${db.sql.json({ name: 'Jenna Rao', line1: '12 MG Road', line2: null, city: 'Pune', region: 'MH', postalCode: '411001', country: 'IN', phone: '+919800000002' })})
      returning id`)[0]?.id ?? ''
  })

  const order = `query($id: ID!) { order(id: $id) { number customerName email phone shopperNote shippingAddress { name line1 city postalCode region country phone } } }`
  const customer = `query($id: ID!) { customer(id: $id) { name email phone note addresses { name line1 city } lastShipTo { address { line1 } } } }`
  const ordersBy = `query($s: String) { orders(search: $s) { nodes { number customerName city } } }`
  const customersBy = `query($s: String) { customers(search: $s) { nodes { name email phone } } }`

  it('are hidden from support, allowed or not, and shown to the store’s own people', async () => {
    const id = await opened('owner', agents.priya, 'tok-shopper')
    const cookie = await enter('tok-shopper')
    type O = { order: Record<string, unknown> & { shippingAddress: Record<string, unknown> } }
    const own = (await gql<O>(order, { person: 'owner' }, { id: shopper.order })).data?.order
    expect(own).toMatchObject({ customerName: 'Jenna Rao', email: 'jenna@shopper.example', shopperNote: 'Ring twice', shippingAddress: { line1: '12 MG Road', city: 'Pune' } })
    for (const allowed of [false, true]) {
      if (allowed) {
        await gql(q.ask, { support: cookie }, { n: 'Order question' })
        await gql(q.allow, { person: 'owner' }, { id })
      }
      const seen = (await gql<O>(order, { support: cookie }, { id: shopper.order })).data?.order
      expect(seen).toMatchObject({ number: shopper.number, customerName: hiddenFromSupport, email: hiddenFromSupport, phone: hiddenFromSupport, shopperNote: hiddenFromSupport })
      expect(seen?.shippingAddress).toEqual({ name: hiddenFromSupport, line1: hiddenFromSupport, city: hiddenFromSupport, postalCode: hiddenFromSupport, region: 'MH', country: 'IN', phone: hiddenFromSupport })
      type C = { customer: { name: string; email: string; phone: string; note: string; addresses: { line1: string }[]; lastShipTo: { address: { line1: string } } | null } }
      const c = (await gql<C>(customer, { support: cookie }, { id: shopper.customer })).data?.customer
      expect(c).toMatchObject({ name: hiddenFromSupport, email: hiddenFromSupport, phone: hiddenFromSupport, note: hiddenFromSupport, lastShipTo: { address: { line1: hiddenFromSupport } } })
      expect(c?.addresses.every((a) => a.line1 === hiddenFromSupport)).toBe(true)
      expect(JSON.stringify(seen) + JSON.stringify(c)).not.toMatch(/Jenna|jenna@|9800000002|MG Road|Pune|411001/)
    }
    expect((await gql(`mutation($id: ID!) { setCustomerNote(id: $id, note: "x") }`, { support: cookie }, { id: shopper.customer })).code).toBe('BLOCKED_FOR_SUPPORT')
  })

  it('are never found by support’s search, while an order number still is', async () => {
    await opened('owner', agents.priya, 'tok-search')
    const cookie = await enter('tok-search')
    type Os = { orders: { nodes: { number: string; customerName: string }[] } }
    type Cs = { customers: { nodes: unknown[] } }
    expect((await gql<Os>(ordersBy, { person: 'owner' }, { s: 'Jenna' })).data?.orders.nodes.map((o) => o.number)).toContain(shopper.number)
    expect((await gql<Os>(ordersBy, { support: cookie }, { s: 'Jenna' })).data?.orders.nodes).toEqual([])
    expect((await gql<Os>(ordersBy, { support: cookie }, { s: shopper.number })).data?.orders.nodes).toEqual([{ number: shopper.number, customerName: hiddenFromSupport, city: hiddenFromSupport }])
    expect((await gql<Cs>(customersBy, { person: 'owner' }, { s: 'jenna@shopper.example' })).data?.customers.nodes).toHaveLength(1)
    expect((await gql<Cs>(customersBy, { support: cookie }, { s: 'jenna@shopper.example' })).data?.customers.nodes).toEqual([])
    expect((await gql<Cs>(customersBy, { support: cookie }, { s: '+919800000002' })).data?.customers.nodes).toEqual([])
  })

  it('stay hidden in the activity log, even in an entry that carries them', async () => {
    await opened('owner', agents.priya, 'tok-log-shopper')
    const cookie = await enter('tok-log-shopper')
    expect((await gql(`mutation($id: ID!) { updateCustomer(id: $id, name: "Jenna R. Rao", phone: "+919800000003") }`, { person: 'owner' }, { id: shopper.customer })).code).toBeUndefined()
    await withSystemScope(db.sql, (tx) =>
      activityLog.record(tx, {
        category: 'write', action: 'customer.test_slip', result: 'success', actorKind: 'customer', actorId: shopper.customer, actorLabel: 'Jenna Rao jenna@shopper.example',
        partnerId: t.partnerA, storeId: t.storeA1, customerId: shopper.customer, target: { type: 'customer_address', id: shopper.customer, label: '12 MG Road, Pune' },
        changes: [{ field: 'phone', before: '+919800000002', after: '+919800000003' }], reason: 'Ring twice', api: 'shop', visibility: 'store', requestId: null, ip: null, userAgent: null,
      }),
    )
    const log = `{ activityLog(first: 20, filter: { what: "shoppers" }) { items { action actor { label } target { label } changes { before after } reason } } } `
    const edits = `{ activityLog(first: 20) { items { action changes { field before after } } } }`
    type L = { activityLog: { items: { action: string }[] } }
    const own = JSON.stringify((await gql<L>(log, { person: 'owner' })).data?.activityLog.items)
    expect(own).toMatch(/Jenna Rao jenna@shopper\.example/)
    const seen = (await gql<L>(log, { support: cookie })).data?.activityLog.items
    expect(seen?.find((e) => e.action === 'customer.test_slip')).toEqual({ action: 'customer.test_slip', actor: { label: hiddenFromSupport }, target: { label: hiddenFromSupport }, changes: [{ before: hiddenFromSupport, after: hiddenFromSupport }], reason: hiddenFromSupport })
    const all = JSON.stringify([seen, (await gql<L>(edits, { support: cookie })).data?.activityLog.items])
    expect(all).toMatch(/customer\.edited/)
    expect(all).not.toMatch(/Jenna|jenna@|980000000|MG Road|Pune|Ring twice/)
    const search = `query($s: String) { activityLog(first: 20, filter: { search: $s }) { items { action } } }`
    for (const s of ['jenna@shopper.example', 'MG Road']) {
      expect((await gql<L>(search, { person: 'owner' }, { s })).data?.activityLog.items.map((e) => e.action)).toContain('customer.test_slip')
      expect((await gql<L>(search, { support: cookie }, { s })).data?.activityLog.items).toEqual([])
    }
  })
})

describe('the switch and the log', () => {
  it('Off ends every open session at once; the cookie acts as nobody; the log says the store ended it', async () => {
    const id = await opened('owner', agents.priya, 'tok-off')
    const other = await opened('staff', agents.sam, 'tok-off-2')
    const cookie = await enter('tok-off')
    expect((await gql(q.set, { person: 'manager' }, { a: false })).code).toBe('FORBIDDEN')
    expect((await gql<{ setSupportAccess: { ended: number } }>(q.set, { person: 'owner' }, { a: false })).data?.setSupportAccess).toEqual({ allowed: false, ended: 2 })
    expect((await gql(q.taxSetup, { support: cookie })).code).toBe('UNAUTHENTICATED')
    expect(await enter('tok-off-2')).toBe('')
    const log = (await gql<AccessView>(q.access, { person: 'owner' })).data?.supportAccess
    expect(log?.allowed).toBe(false)
    expect(log?.sessions.nodes.find((s) => s.id === id)).toMatchObject({ endedBy: 'store', endedByName: 'Olivia Owner', agentName: 'priya' })
    expect((await entries(other)).map((e) => [e.action, e.reason])).toEqual([['support_session.ended', 'support_off']])
    const current = await currentOf(cookie)
    expect(current.session).toMatchObject({ state: 'ended', endedBy: 'store' })
  })

  it('lists only the acting store’s sessions, to the Owner alone', async () => {
    const a1 = await opened('owner', agents.priya, 'tok-log-a1')
    const a2 = await opened('a2Owner', agents.sam, 'tok-log-a2')
    const b1 = await opened('bOwner', agents.bo, 'tok-log-b1')
    const ids = async (who: Who) => (await gql<AccessView>(q.access, { person: who })).data?.supportAccess.sessions.nodes.map((s) => s.id) ?? []
    expect(await ids('owner')).toContain(a1)
    expect(await ids('owner')).not.toEqual(expect.arrayContaining([a2]))
    expect(await ids('owner')).not.toEqual(expect.arrayContaining([b1]))
    expect(await ids('a2Owner')).toEqual([a2])
    expect(await ids('bOwner')).toEqual([b1])
    for (const who of ['manager', 'staff', 'supplier'] as const) expect((await gql(q.access, { person: who })).code).toBe('FORBIDDEN')
  })
})

describe('ends and races', () => {
  it('runs out at its end unless extended: the cookie, the request and the Allow all stop', async () => {
    const id = await opened('owner', agents.priya, 'tok-expire')
    const cookie = await enter('tok-expire')
    await gql(q.ask, { support: cookie }, { n: 'Change a price' })
    clock = new Date(clock.getTime() + supportSessionMs - 60_000)
    expect((await gql(q.taxSetup, { support: cookie })).code).toBeUndefined()
    clock = new Date(clock.getTime() + 2 * 60_000)
    expect((await gql(q.taxSetup, { support: cookie })).code).toBe('UNAUTHENTICATED')
    expect((await gql(q.allow, { person: 'owner' }, { id })).code).toBe('NOT_PENDING')
    const current = await currentOf(cookie)
    expect(current.session).toMatchObject({ state: 'expired', endedBy: 'expired' })
  })

  it('an Allow racing the switch going Off never leaves a session that writes', async () => {
    const id = await opened('owner', agents.priya, 'tok-race-off')
    const cookie = await enter('tok-race-off')
    await gql(q.ask, { support: cookie }, { n: 'Fix it' })
    await Promise.all([gql(q.allow, { person: 'manager' }, { id }), gql(q.set, { person: 'owner' }, { a: false })])
    expect((await gql(q.includeTax, { support: cookie }, { i: true })).code).toBe('UNAUTHENTICATED')
    const [row] = await db.sql<{ ended_at: Date | null }[]>`select ended_at from support_session where id = ${id}`
    expect(row?.ended_at).not.toBeNull()
  })

  it('a start that raced Off ends on first use; a user gone ends it as target gone', async () => {
    const raced = await opened('owner', agents.priya, 'tok-raced')
    const cookie = await enter('tok-raced')
    await db.sql`update store set support_access_allowed = false where id = ${t.storeA1}`
    expect((await gql(q.taxSetup, { support: cookie })).code).toBe('UNAUTHENTICATED')
    expect((await entries(raced)).at(-1)).toMatchObject({ action: 'support_session.ended', actor_kind: 'job', reason: 'support_off' })
    await db.sql`update store set support_access_allowed = true where id = ${t.storeA1}`
    const gone = await opened('manager', agents.sam, 'tok-gone')
    const managerCookie = await enter('tok-gone')
    await db.sql`update membership set status = 'suspended' where id = ${seats.manager}`
    expect((await gql(q.taxSetup, { support: managerCookie })).code).toBe('UNAUTHENTICATED')
    expect((await entries(gone)).at(-1)).toMatchObject({ action: 'support_session.ended', reason: 'target_gone' })
  })

  it('Extend in the bar adds 30 minutes once, shows in the banner, and is logged (ACCESS.md §8)', async () => {
    const id = await opened('owner', agents.priya, 'tok-extend')
    const cookie = await enter('tok-extend')
    const [before] = await db.sql<{ expires_at: Date }[]>`select expires_at from support_session where id = ${id}`
    const own = async () => (await gql<{ storeState: { support: { extendable: boolean | null; endsAt: string } } }>(`{ storeState { support { extendable endsAt } } }`, { support: cookie })).data?.storeState.support
    expect((await own())?.extendable).toBe(true)
    expect(await (await portal(hosts.a, supportSessionPaths.extend, { id: crypto.randomUUID() }, cookie)).json()).toEqual({ ok: false, code: 'SESSION_NOT_EXTENDED' })
    const extended = (await (await portal(hosts.a, supportSessionPaths.extend, { id }, cookie)).json()) as { ok: boolean; expiresAt: string }
    expect(extended.ok).toBe(true)
    expect(new Date(extended.expiresAt).getTime() - (before?.expires_at.getTime() ?? 0)).toBe(30 * 60_000)
    expect(await (await portal(hosts.a, supportSessionPaths.extend, { id }, cookie)).json()).toEqual({ ok: false, code: 'SESSION_NOT_EXTENDED' })
    expect(await own()).toEqual({ extendable: false, endsAt: extended.expiresAt })
    expect((await gql<{ storeState: { support: { extendable: boolean | null } } }>(`{ storeState { support { extendable } } }`, { person: 'owner' })).data?.storeState.support.extendable).toBeNull()
    expect((await entries(id)).map((e) => e.action)).toContain('support_session.extended')
  })

  it('End now in the bar ends it as the agent, once', async () => {
    const id = await opened('owner', agents.priya, 'tok-end')
    const cookie = await enter('tok-end')
    expect(await (await portal(hosts.a, supportSessionPaths.end, { id }, cookie)).json()).toEqual({ ok: true })
    expect(await (await portal(hosts.a, supportSessionPaths.end, { id }, cookie)).json()).toEqual({ ok: false, code: 'SESSION_NOT_ENDED' })
    expect((await currentOf(cookie)).session).toMatchObject({ state: 'ended', endedBy: 'agent' })
    expect((await gql(q.taxSetup, { support: cookie })).code).toBe('UNAUTHENTICATED')
  })
})

describe('isolation (ACCESS.md §11)', () => {
  it('a session never reaches another store, another partner’s host, or past its supplier seat', async () => {
    await opened('owner', agents.priya, 'tok-iso')
    const cookie = await enter('tok-iso')
    expect((await gql(q.taxSetup, { support: cookie, store: t.storeA2 })).code).toBe('FORBIDDEN')
    const [crossing] = await db.sql<{ actor_kind: string; visibility: string }[]>`select actor_kind, visibility from activity_log where action = 'store.crossing_refused' and actor_kind = 'support_session'`
    expect(crossing).toEqual({ actor_kind: 'support_session', visibility: 'staff' })
    // Capped at five a minute, as a person's crossings are.
    for (let i = 0; i < 7; i += 1) expect((await gql(q.taxSetup, { support: cookie, store: t.storeA2 })).code).toBe('FORBIDDEN')
    expect(await db.sql`select 1 from activity_log where action = 'store.crossing_refused' and actor_kind = 'support_session'`).toHaveLength(5)
    expect((await gql(q.taxSetup, { support: cookie, partnerId: t.partnerB })).code).toBe('UNAUTHENTICATED')

    const supplierSession = await opened('supplier', agents.sam, 'tok-iso-supplier')
    const supplierCookie = await enter('tok-iso-supplier')
    expect((await gql(q.taxSetup, { support: supplierCookie })).code).toBe('FORBIDDEN')
    expect((await gql(q.access, { support: supplierCookie })).code).toBe('FORBIDDEN')
    const banner = (await gql<{ storeState: { support: { sessionId: string | null } | null } }>(q.banner, { support: supplierCookie })).data?.storeState.support
    expect(banner?.sessionId).toBe(supplierSession)
  })

  it('two agents in one store: each session’s banner is its own, a person’s is the newest, and the log refuses both', async () => {
    const first = await opened('owner', agents.priya, 'tok-two-a')
    const priya = await enter('tok-two-a')
    await gql(q.ask, { support: priya }, { n: 'Priya’s note' })
    clock = new Date(clock.getTime() + 60_000)
    const second = await opened('staff', agents.sam, 'tok-two-b')
    const sam = await enter('tok-two-b')
    type Banner = { storeState: { support: { sessionId: string; agentFirstName: string; writeRequest: { note: string } | null } } }
    expect((await gql<Banner>(q.banner, { support: priya })).data?.storeState.support).toMatchObject({ sessionId: first, agentFirstName: 'priya', writeRequest: { note: 'Priya’s note' } })
    expect((await gql<Banner>(q.banner, { support: sam })).data?.storeState.support).toMatchObject({ sessionId: second, writeRequest: null })
    expect((await gql<Banner>(q.banner, { person: 'owner' })).data?.storeState.support.sessionId).toBe(second)
    expect((await gql(q.access, { support: priya })).code).toBe('BLOCKED_FOR_SUPPORT')
    // Sam acts as Staff, whose seat never holds Settings.
    expect((await gql(q.access, { support: sam })).code).toBe('FORBIDDEN')
    // The database refuses it too, whatever a resolver declares (0160).
    const asSession = { caller: { kind: 'support' as const, supportSessionId: first, partnerUserId: agents.priya, access: 'write' as const }, partnerId: t.partnerA, storeId: t.storeA1, sellerScope: { kind: 'all' as const }, subscription: 'trial' as const }
    await expect(withScope(db.sql, asSession, (tx) => tx`select * from store_support_sessions(null, null, null, null, null, null, 10)`)).rejects.toThrow(/merchant side/)
  })

  it('a person’s banner shows only an open session on their own store', async () => {
    await opened('a2Owner', agents.sam, 'tok-iso-banner')
    expect((await gql<{ storeState: { support: unknown } }>(q.banner, { person: 'owner' })).data?.storeState.support).toBeNull()
    expect((await gql<{ storeState: { support: { partnerName: string } | null } }>(q.banner, { person: 'a2Owner' })).data?.storeState.support?.partnerName).toBe('Partner A')
    expect((await gql<{ storeState: { support: unknown } }>(q.banner, { person: 'bOwner' })).data?.storeState.support).toBeNull()
  })
})
