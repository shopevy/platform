import { graphql, type GraphQLSchema } from 'graphql'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { secretBox, type SecretBox } from '#auth/secretBox'
import { resolveStoreStanding, storeHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import type { CourierDirectory } from '#core/couriers'
import { withSystemScope } from '#db/scoped/index'
import { selectShipmentsToTrack } from '#db/scoped/tracking'
import type { AssetStore } from '#engine/modules/catalog/index'
import { applyFollowed } from '#engine/modules/orders/index'
import { storeCourierAccounts } from '#integrations/couriers/accounts'
import { courierDirectory } from '#integrations/couriers/index'
import { courierTrackDeliverer, courierTrackKind, queueCourierTracking } from '#jobs/queues/deliverers/courierTrack'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// THIRD-PARTY-ACCESS §3.2 end to end: a store connects Shipping Xpress with its API token, sends it an order, and the
// tracking job brings back the tracking number and then the delivery. Only Shipping Xpress's HTTP answers are faked.

let db: TestDatabase
let t: Tenants
let secrets: SecretBox
let ownerCookie = ''
let main = ''
let orderId = ''
let lineId = ''
let fulfilmentId = ''

const token = 'token-for-tests-only'
const hour = 60 * 60 * 1000
const now = new Date()

// Shipping Xpress: what it holds, and whether the next send's answer is lost after it was made.
const there = { orders: new Set<string>(), awb: '', status: 'In Transit', loseAnswer: false, sends: 0 }
const shippingXpress: typeof fetch = async (input, init) => {
  if (new Headers(init?.headers).get('authorization') !== `Bearer ${token}`) return Response.json({ status: false, message: 'Invalid token' }, { status: 401 })
  const body = JSON.parse(String(init?.body)) as { order_id?: string }
  const id = body.order_id ?? ''
  switch (new URL(String(input)).pathname) {
    case '/ship/api/order/store':
      there.sends += 1
      there.orders.add(id)
      if (there.loseAnswer) throw new Error('connection reset')
      return Response.json({ status: true, message: 'ok', data: { order_id: id } })
    case '/ship/api/order/details':
      return there.orders.has(id) ? Response.json({ status: true, message: 'ok', data: { order_id: id, awb_number: there.awb, courier_name: there.awb ? 'Delhivery' : null, shipment_status: 'new' } }) : Response.json({ status: false, message: 'Order not found' })
    case '/ship/api/order/tracking':
      return Response.json({ status: true, message: 'ok', data: { status: there.status, history: [{ event_time: '2026-12-07 12:05:10' }] } })
    default:
      return new Response(null, { status: 404 })
  }
}
const couriers = (): CourierDirectory => courierDirectory(storeCourierAccounts(db.sql, secrets), shippingXpress)
const files: AssetStore = { put: async () => undefined, get: async () => null }

const gql = async (source: string, variables: Record<string, unknown> = {}) => {
  const facts = { requestId: 'r', ip: null, userAgent: null }
  const headers = { cookie: `${storeCookieName}=${ownerCookie}`, [storeHeader]: t.storeA1 }
  const standing = await resolveStoreStanding(db.sql, new Request('https://store.example/api/', { headers }), t.partnerA, now, activityLog, facts)
  const contextValue: StoreContext = { standing, partnerId: t.partnerA, sql: db.sql, activity: activityLog, facts, couriers: couriers(), secrets, files, now: () => now }
  const result = await graphql({ schema: storeSchema as GraphQLSchema, source, contextValue, variableValues: variables })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}
const connect = (password: string) => gql('mutation C($p: String) { connectCourier(provider: "shippingxpress", password: $p) }', { p: password })
const send = () => gql(`mutation { bookLabel(orderId: "${orderId}", warehouseId: "${main}", courier: "shippingxpress", lines: [{ lineId: "${lineId}", quantity: 1 }]) }`)
const track = async (at: Date) => {
  await courierTrackDeliverer(db.sql, couriers(), activityLog, () => at).deliver({ id: crypto.randomUUID(), kind: courierTrackKind, idempotencyKey: crypto.randomUUID(), payload: {}, partnerId: t.partnerA, storeId: t.storeA1, attempt: 0 }, AbortSignal.timeout(20_000))
}
const shipment = async () => (await db.sql<{ tracking_number: string | null; courier_name: string | null; tracking_status: string | null }[]>`select tracking_number, courier_name, tracking_status from fulfilment where id = ${fulfilmentId}`)[0]
/** Another parcel sent to Shipping Xpress, never asked about. */
const alsoSent = (ref: string) => db.sql`insert into fulfilment (order_part_id, order_id, store_id, kind, warehouse_id, courier_name, shipped_at, created_by, courier_provider, provider_ref, booked_at)
  select order_part_id, order_id, store_id, kind, warehouse_id, courier_name, shipped_at, created_by, courier_provider, ${ref}, booked_at from fulfilment where id = ${fulfilmentId}`
const told = async () => (await db.sql<{ event: string }[]>`select payload->>'event' as event from outbox where payload->>'fulfilmentId' = ${fulfilmentId} order by created_at`).map((r) => r.event)

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  secrets = await secretBox(btoa('k'.repeat(32)))
  await db.sql`update store set country = 'IN', pricing_currency = 'INR', address = ${db.sql.json({ street: '4 Johari Bazaar', city: 'Jaipur', postal: '302003', region: 'Rajasthan' })} where id = ${t.storeA1}`
  main = (await db.sql<{ id: string }[]>`select id from warehouse where store_id = ${t.storeA1} and seller_id is null and is_default`)[0]?.id ?? ''
  const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${t.storeA1}, 'house', 'house', 'visible') returning id`
  const [v] = await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock, weight_grams) values (${t.storeA1}, ${p?.id ?? ''}, 'house', 0, false, 400) returning id`
  await db.sql`update store set contact_phone = '+919811111111' where id = ${t.storeA1}`
  const [o] = await db.sql<{ id: string }[]>`
    insert into "order" (store_id, state, payment_state, currency, number, placed_at, total_amount, payment_method, shipping_option, email, phone, shipping_address)
    values (${t.storeA1}, 'placed', 'paid', 'INR', 'JL-1', now(), 49900, 'stripe', 'flat', 'priya@example.com', '+919800000001',
      ${db.sql.json({ name: 'Priya Shah', line1: '1 MG Road', line2: null, city: 'Pune', region: 'Maharashtra', postalCode: '411001', country: 'IN', phone: '+919800000001' })}) returning id`
  orderId = o?.id ?? ''
  lineId = (await db.sql<{ id: string }[]>`insert into order_line (order_id, store_id, version_id, product_id, name, quantity, unit_amount, line_total_amount, position)
    values (${orderId}, ${t.storeA1}, ${v?.id ?? ''}, ${p?.id ?? ''}, 'Kurta', 1, 49900, 49900, 0) returning id`)[0]?.id ?? ''
  await db.sql`insert into order_part (order_id, store_id, seller_id, shipping_mode) values (${orderId}, ${t.storeA1}, null, 'store')`
  await db.sql`insert into payment (order_id, store_id, provider, kind, state, amount, currency, mode) values (${orderId}, ${t.storeA1}, 'stripe', 'card', 'captured', 49900, 'INR', 'live')`
  const [u] = await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, 'owner@jaipurlooms.example', 'Olivia', 'active') returning id`
  await db.sql`insert into membership (user_id, store_id, role_key, status) values (${u?.id ?? ''}, ${t.storeA1}, 'owner', 'active')`
  ownerCookie = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: u?.id ?? '', partnerId: t.partnerA }, now))
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('a store connects Shipping Xpress and sends it an order', () => {
  it('refuses a token it does not accept, and one that can’t be a token, saving nothing', async () => {
    expect((await connect('not-the-right-token')).code).toBe('LOGIN_REFUSED')
    expect((await connect('short')).code).toBe('INVALID_INPUT')
    expect(await db.sql`select 1 from courier_account where store_id = ${t.storeA1}`).toHaveLength(0)
  })

  it('connects with the token sealed, on standby, and never prices orders', async () => {
    expect((await connect(` ${token} `)).data?.['connectCourier']).toBe('standby')
    const [row] = await db.sql<{ email: string | null; credentials_sealed: string }[]>`select email, credentials_sealed from courier_account where store_id = ${t.storeA1}`
    expect(row?.email).toBeNull()
    expect(row?.credentials_sealed).not.toContain(token)
    expect((await gql('mutation { useCourierForPricing(provider: "shippingxpress") }')).code).toBe('INVALID_INPUT')
    expect((await gql('mutation { testCouriers { provider result } }')).data?.['testCouriers']).toEqual([{ provider: 'shippingxpress', result: 'ok' }])
  })

  it('sends an order once, even when the first answer is lost, and tells the shopper nothing yet', async () => {
    there.loseAnswer = true
    expect((await send()).code).toBe('COURIER_UNAVAILABLE')
    there.loseAnswer = false
    fulfilmentId = String((await send()).data?.['bookLabel'])
    expect(there.sends).toBe(1)
    expect(there.orders.size).toBe(1)
    expect([...there.orders][0]).toMatch(/^JL-1-[0-9a-f]{10}$/)
    expect(await shipment()).toEqual({ tracking_number: null, courier_name: 'Shipping Xpress', tracking_status: null })
    expect(await told()).toEqual([])
    expect((await gql(`mutation { requestPickup(shipmentId: "${fulfilmentId}") }`)).code).toBe('NOT_BOOKED')
  })

  it('changes nothing when another store’s run names this store’s parcel, before and after it has a tracking number', async () => {
    const [ref] = [...there.orders]
    const entries = async () => (await db.sql`select 1 from activity_log where target_id = ${orderId} and action in ('order.tracking_added', 'order.delivered')`).length
    const others = [
      { partnerId: t.partnerA, storeId: t.storeA2 },
      { partnerId: t.partnerB, storeId: t.storeB1 },
      { partnerId: t.partnerB, storeId: t.storeA1 },
    ]
    const attempt = async (trackingNumber: string) => {
      for (const scope of others)
        for (const providerRef of [ref ?? '', 'someone-else'])
          await applyFollowed({ sql: db.sql, activity: activityLog }, scope, 'shippingxpress', [{ providerRef, trackingNumber, courierName: 'Other', event: { providerRef, trackingNumber, status: 'delivered', at: now } }])
    }
    const toAsk = (storeId: string) => withSystemScope(db.sql, (tx) => selectShipmentsToTrack(tx, storeId, new Date(now.getTime() - 24 * hour), now, 40))
    expect(await toAsk(t.storeA1)).toHaveLength(1)
    for (const storeId of [t.storeA2, t.storeB1]) expect(await toAsk(storeId)).toEqual([])
    const before = await shipment()
    await attempt('STOLEN1')
    expect(await shipment()).toEqual(before)
    await db.sql`update fulfilment set tracking_number = '57001' where id = ${fulfilmentId}`
    await attempt('57001')
    expect(await shipment()).toEqual({ ...before, tracking_number: '57001' })
    await db.sql`update fulfilment set tracking_number = null where id = ${fulfilmentId}`
    expect(await told()).toEqual([])
    expect(await entries()).toBe(0)
  })

  it('brings back the tracking number once there is one, telling the shopper once, then the delivery', async () => {
    expect(await queueCourierTracking(db.sql, now)).toBe(1)
    await track(new Date(now.getTime() + hour))
    expect((await shipment())?.tracking_number).toBeNull()
    there.awb = '57001'
    await track(new Date(now.getTime() + 2 * hour))
    expect(await shipment()).toEqual({ tracking_number: '57001', courier_name: 'Delhivery', tracking_status: null })
    await track(new Date(now.getTime() + 3 * hour))
    expect((await shipment())?.tracking_status).toBe('in_transit')
    expect(await told()).toEqual(['shipped'])
    // Its next event is later than the last one, or it would be ignored as old news.
    there.status = 'Delivered'
    await db.sql`update fulfilment set tracking_status_at = tracking_status_at - interval '1 hour' where id = ${fulfilmentId}`
    await track(new Date(now.getTime() + 4 * hour))
    expect((await shipment())?.tracking_status).toBe('delivered')
    expect(await told()).toEqual(['shipped', 'delivered'])
  })

  it('keeps the parcels an outage left unasked due, and not the one that got no answer', async () => {
    const refs = ['OUT-1', 'OUT-2', 'OUT-3']
    for (const ref of refs) await alsoSent(ref)
    const real = couriers()
    let asked: string[] = []
    const directory: CourierDirectory = {
      ...real,
      forStore: async (id) => {
        const store = await real.forStore(id)
        return { ...store, gateway: { ...store.gateway, follow: async (_, parcels) => ((asked = parcels.map((p) => p.providerRef)), { found: [], unasked: asked.slice(1) }) } }
      },
    }
    await courierTrackDeliverer(db.sql, directory, activityLog, () => now).deliver({ id: crypto.randomUUID(), kind: courierTrackKind, idempotencyKey: crypto.randomUUID(), payload: {}, partnerId: t.partnerA, storeId: t.storeA1, attempt: 0 }, AbortSignal.timeout(20_000))
    expect([...asked].sort()).toEqual(refs)
    const due = await db.sql<{ provider_ref: string }[]>`select provider_ref from fulfilment where provider_ref like 'OUT-%' and tracking_polled_at is null order by provider_ref`
    expect(due.map((d) => d.provider_ref)).toEqual(asked.slice(1).sort())
    await db.sql`delete from fulfilment where provider_ref like 'OUT-%'`
  })

  describe('beside Shiprocket', () => {
    const roles = async () => Object.fromEntries((await db.sql<{ provider: string; role: string }[]>`select provider, role from store_courier where store_id = ${t.storeA1}`).map((r) => [r.provider, r.role]))
    const courierRate = async () => (await db.sql<{ on: boolean }[]>`select courier_enabled as "on" from store_shipping where store_id = ${t.storeA1}`)[0]?.on
    const disconnect = async (provider: string) => (await gql(`mutation { disconnectCourier(provider: "${provider}") }`)).data
    // Shiprocket pricing orders with its rate on, and Shipping Xpress connected on standby.
    const both = async () => {
      await db.sql`insert into store_courier (store_id, provider, role, label_size) values (${t.storeA1}, 'shiprocket', 'pricing', 'a6') on conflict (store_id, provider) do update set role = 'pricing'`
      await db.sql`insert into store_shipping (store_id, courier_enabled, currency) values (${t.storeA1}, true, 'INR') on conflict (store_id) do update set courier_enabled = true`
      expect((await connect(token)).data?.['connectCourier']).toBe('standby')
    }

    it('keeps what Test all found, asking Shipping Xpress for no rate', async () => {
      await db.sql`update store_courier set last_test_result = null where store_id = ${t.storeA1}`
      expect((await gql('mutation { testCouriers { provider result } }')).data?.['testCouriers']).toEqual([{ provider: 'shippingxpress', result: 'ok' }])
      expect(await db.sql`select last_test_result from store_courier where store_id = ${t.storeA1} and provider = 'shippingxpress'`).toEqual([{ last_test_result: 'ok' }])
    })

    it('is never made the pricing courier when Shiprocket goes, whose rate is switched off', async () => {
      await both()
      expect(await disconnect('shiprocket')).toEqual({ disconnectCourier: null })
      expect(await roles()).toEqual({ shiprocket: 'off', shippingxpress: 'standby' })
      expect(await courierRate()).toBe(false)
    })

    it('stops asking about parcels already sent once disconnected, and asks again when connected again', async () => {
      await both()
      await alsoSent('LEFT-1')
      expect(await queueCourierTracking(db.sql, now)).toBe(1)
      await disconnect('shippingxpress')
      expect(await queueCourierTracking(db.sql, now)).toBe(0)
      await both()
      expect(await queueCourierTracking(db.sql, now)).toBe(1)
      await db.sql`delete from fulfilment where provider_ref = 'LEFT-1'`
    })

    it('leaves Shiprocket pricing and its rate on when it goes itself', async () => {
      await both()
      expect(await disconnect('shippingxpress')).toEqual({ disconnectCourier: null })
      expect(await roles()).toEqual({ shiprocket: 'pricing', shippingxpress: 'off' })
      expect(await courierRate()).toBe(true)
      expect(await db.sql`select 1 from courier_account where store_id = ${t.storeA1}`).toHaveLength(0)
    })
  })

  it('records it all in the activity log, never the token', async () => {
    const all = JSON.stringify(await db.sql`select * from activity_log where store_id = ${t.storeA1}`)
    for (const action of ['courier.connected', 'order.tracking_added', 'order.delivered']) expect(all).toContain(action)
    expect(all).not.toContain(token)
  })
})
