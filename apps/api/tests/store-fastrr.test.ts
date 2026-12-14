import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { secretBox, type SecretBox } from '#auth/secretBox'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { withSystemScope } from '#db/scoped/index'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { fakeFastrr, fastrrWebhookUrl, fastrrWiring } from './support/fastrr'
import { seedTenants, type Tenants } from './support/fixtures'

// Settings › Payment setup › Shiprocket Checkout (THIRD-PARTY-ACCESS §3.3): the store's own Fastrr keys, tried with Fastrr
// before they're saved, sealed, shown by their last four only, and changed by the Owner alone, never in a support session.

let db: TestDatabase
let t: Tenants
let secrets: SecretBox
const fake = fakeFastrr()
const stores = { jaipur: '', surat: '' }
type Who = 'owner' | 'staff' | 'other'
const cookies: Record<Who, string> = { owner: '', staff: '', other: '' }

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))))
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  const store = async (name: string, code: string) =>
    (await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, ${name}, ${code}, 'IN', 'INR', 'active') returning id`)[0]?.id ?? ''
  stores.jaipur = await store('Jaipur', 'jaipur')
  stores.surat = await store('Surat', 'surat')
  const person = async (storeId: string, email: string, role: string) => {
    const [u] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, ${email}, 'P', 'active') returning id`
    await db.sql`insert into membership (user_id, store_id, role_key, status) values (${u?.id ?? ''}, ${storeId}, ${role}, 'active')`
    return withSystemScope(db.sql, (tx) => createUserSession(tx, { id: u?.id ?? '', partnerId: t.partnerA }, new Date()))
  }
  cookies.owner = await person(stores.jaipur, 'owner@jaipur.example', 'owner')
  cookies.staff = await person(stores.jaipur, 'staff@jaipur.example', 'staff')
  cookies.other = await person(stores.surat, 'owner@surat.example', 'owner')
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

const merchant = async (source: string, who: Who, support?: 'read' | 'write') => {
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const headers = { cookie: `${storeCookieName}=${cookies[who]}`, [storeHeader]: who === 'other' ? stores.surat : stores.jaipur }
  const resolved = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, new Date(), activityLog, facts)
  const standing = support && resolved.kind === 'acting'
    ? { ...resolved, caller: { ...resolved.caller, context: { ...resolved.caller.context, caller: { kind: 'support' as const, supportSessionId: crypto.randomUUID(), partnerUserId: crypto.randomUUID(), access: support } } } }
    : resolved
  const contextValue: StoreContext = { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, payments: fastrrWiring(fake), secrets, host: 'store.acme.example', now: () => new Date() }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const connect = (apiKey: string, secretKey: string, who: Who = 'owner', support?: 'read' | 'write') =>
  merchant(`mutation { connectFastrr(apiKey: "${apiKey}", secretKey: "${secretKey}") }`, who, support)
const connection = async (who: Who = 'owner') => (await merchant('{ fastrrConnection { keyHint connectedAt webhookUrl } }', who)).data?.['fastrrConnection']
const accounts = (storeId: string) => db.sql<{ mode: string; key_hint: string; credentials_sealed: string }[]>`select mode, key_hint, credentials_sealed from checkout_account where store_id = ${storeId} and provider = 'fastrr'`
const turned = (action: string) => db.sql<{ reason: string | null; actor_kind: string; target_id: string }[]>`select reason, actor_kind, target_id from activity_log where store_id = ${stores.jaipur} and action = ${action} order by occurred_at`

describe('Connecting Shiprocket Checkout', () => {
  it('shows nothing connected, and refuses keys in the wrong shape or that Fastrr refuses, saving nothing', async () => {
    expect(await connection()).toBeNull()
    expect((await connect('short', 'fastrr-secret-key')).code).toBe('INVALID_KEYS')
    expect((await connect('fastrr-api-key-1234', 'wrong-secret-key')).code).toBe('KEYS_REFUSED')
    expect((await connect('fastrr-api-key-1234', 'unreachable-secret')).code).toBe('PROVIDER_UNAVAILABLE')
    // The refused keys were tried with Fastrr; the ones in the wrong shape never left.
    expect(fake.calls.verify).toEqual([
      { apiKey: 'fastrr-api-key-1234', secretKey: 'wrong-secret-key' },
      { apiKey: 'fastrr-api-key-1234', secretKey: 'unreachable-secret' },
    ])
    expect(await accounts(stores.jaipur)).toEqual([])
    expect(await turned('payment_method.turned_on')).toEqual([])
  })

  it('is the Owner’s: Staff are refused by permission, and a support session, read or write, by its kind', async () => {
    const tried = fake.calls.verify.length
    expect((await connect('fastrr-api-key-1234', 'fastrr-secret-key', 'staff')).code).toBe('FORBIDDEN')
    expect((await merchant('{ fastrrConnection { keyHint } }', 'staff')).code).toBe('FORBIDDEN')
    for (const access of ['read', 'write'] as const) {
      expect((await connect('fastrr-api-key-1234', 'fastrr-secret-key', 'owner', access)).code).toBe('SUPPORT_SESSION')
    }
    expect(fake.calls.verify).toHaveLength(tried)
    expect(await accounts(stores.jaipur)).toEqual([])
  })

  it('seals the keys once Fastrr takes them, shows their last four and the store’s webhook address, and logs it', async () => {
    expect((await connect('fastrr-api-key-1234', 'fastrr-secret-key')).data?.['connectFastrr']).toBe(true)
    expect(fake.calls.verify.at(-1)).toEqual({ apiKey: 'fastrr-api-key-1234', secretKey: 'fastrr-secret-key' })
    const [row] = await accounts(stores.jaipur)
    expect(row).toMatchObject({ mode: 'live', key_hint: '1234' })
    expect(row?.credentials_sealed.startsWith('v1.')).toBe(true)
    expect(row?.credentials_sealed).not.toMatch(/fastrr-api-key|fastrr-secret-key/)
    expect(JSON.parse(await secrets.open(row?.credentials_sealed ?? '') ?? '{}')).toEqual({ apiKey: 'fastrr-api-key-1234', secretKey: 'fastrr-secret-key' })
    expect(await connection()).toEqual({ keyHint: '1234', connectedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), webhookUrl: fastrrWebhookUrl(stores.jaipur) })
    expect(JSON.stringify(await connection())).not.toMatch(/fastrr-secret-key|fastrr-api-key/)
    expect(await turned('payment_method.turned_on')).toEqual([{ reason: null, actor_kind: 'person', target_id: 'fastrr' }])
    // Another store's Owner sees none of it.
    expect(await connection('other')).toBeNull()
  })

  it('replaces the keys when connected again, one row per store', async () => {
    expect((await connect('fastrr-new-key-9876', 'fastrr-new-secret')).data?.['connectFastrr']).toBe(true)
    expect((await accounts(stores.jaipur)).map((r) => [r.mode, r.key_hint])).toEqual([['live', '9876']])
    expect(await connection()).toMatchObject({ keyHint: '9876' })
    expect((await turned('payment_method.turned_on')).map((r) => r.reason)).toHaveLength(2)
  })

  it('lets a support session read the connection but never disconnect it', async () => {
    expect((await merchant('{ fastrrConnection { keyHint } }', 'owner', 'read')).data?.['fastrrConnection']).toEqual({ keyHint: '9876' })
    for (const access of ['read', 'write'] as const) {
      expect((await merchant('mutation { disconnectFastrr }', 'owner', access)).code).toBe('SUPPORT_SESSION')
    }
    expect(await accounts(stores.jaipur)).toHaveLength(1)
  })

  it('disconnects for the Owner only, logs it, and has nothing left to disconnect after', async () => {
    expect((await merchant('mutation { disconnectFastrr }', 'staff')).code).toBe('FORBIDDEN')
    // Another store's Owner disconnecting reaches only their own store, which has nothing connected.
    expect((await merchant('mutation { disconnectFastrr }', 'other')).code).toBe('NOT_FOUND')
    expect(await accounts(stores.jaipur)).toHaveLength(1)
    expect((await merchant('mutation { disconnectFastrr }', 'owner')).data?.['disconnectFastrr']).toBe(true)
    expect(await accounts(stores.jaipur)).toEqual([])
    expect(await connection()).toBeNull()
    expect(await turned('payment_method.turned_off')).toEqual([{ reason: null, actor_kind: 'person', target_id: 'fastrr' }])
    expect((await merchant('mutation { disconnectFastrr }', 'owner')).code).toBe('NOT_FOUND')
  })
})
