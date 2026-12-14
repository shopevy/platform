import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CallerContext, SellerScope } from '#core/tenancy'
import { deleteFastrrAccount, insertFastrrCheckout, saveFastrrAccount, selectFastrrAccount, selectFastrrCheckout, selectSealedFastrrAccount } from '#db/scoped/fastrr'
import { withScope, withSystemScope } from '#db/scoped/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// The isolation matrix (ACCESS.md §11.1) for Shiprocket Checkout's tables (migration 0455): a store's own Fastrr keys are
// reached by that store's own scope only, never sealed values, never changed in a read-only support session; the opened
// checkouts are the system's alone. `withScope` sets each caller kind's role: the test connection would bypass row security.

let db: TestDatabase
let t: Tenants

const by = '00000000-0000-4000-8000-0000000000aa'
const storeCaller = (partnerId: string, storeId: string, sellerScope: SellerScope = { kind: 'all' }): CallerContext => ({
  caller: { kind: 'person', userId: by, sessionId: 's' },
  partnerId,
  storeId,
  sellerScope,
  subscription: 'active',
})
const shopper = (partnerId: string, storeId: string): CallerContext => ({ caller: { kind: 'shopper', customerId: null }, partnerId, storeId, sellerScope: { kind: 'all' }, subscription: 'active' })
const support = (partnerId: string, storeId: string, access: 'read' | 'write'): CallerContext => ({
  caller: { kind: 'support', supportSessionId: 'ss', partnerUserId: 'pu', access },
  partnerId,
  storeId,
  sellerScope: { kind: 'all' },
  subscription: 'active',
})
const partnerUser = (partnerId: string): CallerContext => ({ caller: { kind: 'partner-user', partnerUserId: 'pu' }, partnerId })
const staff: CallerContext = { caller: { kind: 'staff', staffId: 'st' } }

const connect = (storeId: string, keyHint: string) => (tx: Parameters<typeof saveFastrrAccount>[0]) => saveFastrrAccount(tx, { storeId, mode: 'live', keyHint, sealed: 'v1.sealed', by, at: new Date() })
const owner = () => storeCaller(t.partnerA, t.storeA1)
const hintsOf = (context: CallerContext) => withScope(db.sql, context, async (tx) => (await tx<{ key_hint: string }[]>`select key_hint from checkout_account order by key_hint`).map((r) => r.key_hint))

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  for (const [storeId, hint, customerId] of [[t.storeA1, 'aaa1', t.customerA1], [t.storeA2, 'aaa2', t.customerA2], [t.storeB1, 'bbb1', t.customerB1]] as const) {
    await db.sql`insert into checkout_account (store_id, provider, mode, key_hint, credentials_sealed, connected_by) values (${storeId}, 'fastrr', 'live', ${hint}, 'v1.sealed', ${by})`
    const cart = (await db.sql<{ id: string }[]>`insert into "order" (store_id, state, currency, customer_id) values (${storeId}, 'cart', 'INR', ${customerId}) returning id`)[0]?.id ?? ''
    await db.sql`insert into fastrr_checkout (store_id, fastrr_order_id, order_id, mode, snapshot) values (${storeId}, ${`fastrr_${hint}`}, ${cart}, 'live', ${db.sql.json({})})`
  }
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('who reads a store’s Fastrr keys', () => {
  it('shows a store its own and no other store’s, a sibling store of the same partner included, counts too', async () => {
    expect(await hintsOf(owner())).toEqual(['aaa1'])
    expect(await hintsOf(storeCaller(t.partnerA, t.storeA2))).toEqual(['aaa2'])
    expect(await hintsOf(storeCaller(t.partnerB, t.storeB1))).toEqual(['bbb1'])
    expect(await withScope(db.sql, owner(), async (tx) => Number((await tx<{ n: string }[]>`select count(*)::text as n from checkout_account`)[0]?.n))).toBe(1)
    expect(await withScope(db.sql, owner(), (tx) => selectFastrrAccount(tx, t.storeA2))).toBeNull()
    expect(await withScope(db.sql, owner(), (tx) => selectFastrrAccount(tx, t.storeB1))).toBeNull()
  })

  it('refuses a shopper, a supplier, a partner user and the platform outright', async () => {
    for (const context of [shopper(t.partnerA, t.storeA1), storeCaller(t.partnerA, t.storeA1, { kind: 'seller', sellerId: t.sellerA1First }), partnerUser(t.partnerA), staff]) {
      await expect(hintsOf(context)).rejects.toThrow(/permission denied/)
    }
  })

  it('never lets a store’s own scope select the sealed keys, by name or with *', async () => {
    await expect(withScope(db.sql, owner(), (tx) => tx`select credentials_sealed from checkout_account`)).rejects.toThrow(/permission denied/)
    await expect(withScope(db.sql, owner(), (tx) => tx`select * from checkout_account`)).rejects.toThrow(/permission denied/)
  })

  it('lets system scope read the sealed keys of the one store asked for', async () => {
    expect(await withSystemScope(db.sql, (tx) => selectSealedFastrrAccount(tx, t.storeA1))).toEqual({ mode: 'live', credentials_sealed: 'v1.sealed' })
  })

  it('lets a read-only support session see which key is connected, as the store would', async () => {
    expect(await hintsOf(support(t.partnerA, t.storeA1, 'read'))).toEqual(['aaa1'])
  })
})

describe('who changes a store’s Fastrr keys', () => {
  it('lets a store replace and remove its own, and refuses a write for another store', async () => {
    await withScope(db.sql, storeCaller(t.partnerA, t.storeA2), connect(t.storeA2, 'new2'))
    expect(await hintsOf(storeCaller(t.partnerA, t.storeA2))).toEqual(['new2'])
    await expect(withScope(db.sql, owner(), connect(t.storeA2, 'xxxx'))).rejects.toThrow()
    await expect(withScope(db.sql, owner(), connect(t.storeB1, 'xxxx'))).rejects.toThrow()
    expect(await withScope(db.sql, owner(), (tx) => deleteFastrrAccount(tx, t.storeA2))).toBe(false)
    expect(await withScope(db.sql, owner(), (tx) => deleteFastrrAccount(tx, t.storeB1))).toBe(false)
    expect((await db.sql<{ key_hint: string }[]>`select key_hint from checkout_account where store_id in (${t.storeA2}, ${t.storeB1}) order by key_hint`).map((r) => r.key_hint)).toEqual(['bbb1', 'new2'])
  })

  it('refuses a read-only support session a write, and a shopper, a supplier, a partner user and the platform outright', async () => {
    const readOnly = support(t.partnerA, t.storeA1, 'read')
    await expect(withScope(db.sql, readOnly, connect(t.storeA1, 'xxxx'))).rejects.toThrow()
    expect(await withScope(db.sql, readOnly, (tx) => deleteFastrrAccount(tx, t.storeA1))).toBe(false)
    const supplier = storeCaller(t.partnerA, t.storeA1, { kind: 'seller', sellerId: t.sellerA1First })
    for (const context of [shopper(t.partnerA, t.storeA1), supplier, partnerUser(t.partnerA), staff]) {
      await expect(withScope(db.sql, context, connect(t.storeA1, 'xxxx'))).rejects.toThrow(/permission denied/)
      await expect(withScope(db.sql, context, (tx) => deleteFastrrAccount(tx, t.storeA1))).rejects.toThrow(/permission denied/)
    }
    expect((await db.sql<{ key_hint: string }[]>`select key_hint from checkout_account where store_id = ${t.storeA1}`).map((r) => r.key_hint)).toEqual(['aaa1'])
  })
})

describe('who reaches an opened Fastrr checkout', () => {
  it('is the system alone: every request, supplier, shopper, partner and staff caller is refused outright', async () => {
    const supplier = storeCaller(t.partnerA, t.storeA1, { kind: 'seller', sellerId: t.sellerA1First })
    for (const context of [owner(), support(t.partnerA, t.storeA1, 'write'), shopper(t.partnerA, t.storeA1), supplier, partnerUser(t.partnerA), staff]) {
      await expect(withScope(db.sql, context, (tx) => tx`select fastrr_order_id from fastrr_checkout`)).rejects.toThrow(/permission denied/)
      await expect(withScope(db.sql, context, (tx) => tx`update fastrr_checkout set state = 'placed'`)).rejects.toThrow(/permission denied/)
    }
  })

  it('answers the system an order only on the store that opened it', async () => {
    expect(await withSystemScope(db.sql, (tx) => selectFastrrCheckout(tx, t.storeA1, 'fastrr_aaa1'))).toMatchObject({ store_id: t.storeA1, partner_id: t.partnerA, state: 'open' })
    expect(await withSystemScope(db.sql, (tx) => selectFastrrCheckout(tx, t.storeA1, 'fastrr_bbb1'))).toBeNull()
    expect(await withSystemScope(db.sql, (tx) => selectFastrrCheckout(tx, t.storeB1, 'fastrr_aaa1'))).toBeNull()
  })

  it('never ties a checkout to another store’s cart', async () => {
    const otherCart = (await db.sql<{ order_id: string }[]>`select order_id from fastrr_checkout where store_id = ${t.storeB1}`)[0]?.order_id ?? ''
    await expect(withSystemScope(db.sql, (tx) => insertFastrrCheckout(tx, { storeId: t.storeA1, fastrrOrderId: 'fastrr_cross', orderId: otherCart, mode: 'live', customerId: null, snapshot: {}, at: new Date() }))).rejects.toThrow()
  })
})
