import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CourierRejected, CourierUnavailable, type LabelRequest } from '#core/couriers'
import { shippingXpressCheck, shippingXpressFollow, shippingXpressSend, shippingXpressStatus } from './shippingxpress'

interface Sent {
  path: string
  bearer: string | null
  body: Record<string, unknown>
}
const answering = (answers: ({ status?: number; body: unknown } | 'down')[], seen: Sent[] = []) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    seen.push({ path: new URL(request.url).pathname, bearer: request.headers.get('authorization'), body: (await request.json()) as Record<string, unknown> })
    const next = answers.shift()
    if (!next || next === 'down') throw new Error('offline')
    return Response.json(next.body, { status: next.status ?? 200 })
  }) as typeof fetch
const token = 'token-for-tests-only'
const ok = (data: unknown) => ({ body: { status: true, message: 'ok', data } })
const no = (message: string) => ({ body: { status: false, message } })

const order: LabelRequest = {
  reference: 'KT-1042-0a1b2c3d4e',
  from: { locationId: '7f3c1e2f-4300-4000-8000-000000000001', name: 'Kesari Threads', line1: '4 Johari Bazaar', line2: null, city: 'Jaipur', region: 'Rajasthan', postal: '302003', country: 'IN', phone: '+919811111111', email: null },
  to: { name: 'Priya Shah', line1: '1 MG Road', line2: 'Flat 2', city: 'Pune', region: 'Maharashtra', postal: '411001', country: 'IN', phone: '+919800000001', email: 'priya@example.com' },
  weightGrams: 750,
  value: { amount: 149900n, currency: 'INR' },
  items: [{ name: 'Kurta', sku: 'KU-1', quantity: 2, unitAmount: 74950n, hsCode: null }],
  collect: null,
  labelSize: 'a6',
  pickup: 'scheduled',
}

let logged: string[] = []
beforeEach(() => {
  logged = []
  vi.spyOn(console, 'log').mockImplementation((line) => void logged.push(String(line)))
})
afterEach(() => vi.restoreAllMocks())

describe('a Shipping Xpress token', () => {
  it('works when an order that can’t exist is simply not found', async () => {
    const seen: Sent[] = []
    expect(await shippingXpressCheck({ token, fetchImpl: answering([no('Order not found')], seen) })).toBe('ok')
    expect(seen).toEqual([{ path: '/ship/api/order/details', bearer: `Bearer ${token}`, body: { order_id: 'connection-check' } }])
  })

  it.each([
    ['a refusal that says nothing of the order', 400, { status: false, message: 'Something went wrong' }],
    ['a refusal with no message', 422, { status: false }],
    ['a missing page in another shape', 404, { message: 'The route order/details could not be found.' }],
    ['an outage that names the order', 500, { status: false, message: 'Order not found' }],
  ])('is not taken as working on %s', async (_, status, body) => {
    expect(await shippingXpressCheck({ token, fetchImpl: answering([1, 2, 3, 4, 5].map(() => ({ status, body }))) })).toBe('unavailable')
  }, 20_000)

  it('is rejected by its status or its message, and unavailable when nobody answers', async () => {
    expect(await shippingXpressCheck({ token, fetchImpl: answering([{ status: 401, body: {} }]) })).toBe('rejected')
    expect(await shippingXpressCheck({ token, fetchImpl: answering([no('Invalid API token')]) })).toBe('rejected')
    expect(await shippingXpressCheck({ token, fetchImpl: answering(['down', 'down', 'down', 'down', 'down']) })).toBe('unavailable')
  }, 20_000)
})

describe('an order sent to Shipping Xpress', () => {
  it('goes with national phones, kilograms and rupees, and has no tracking number or label yet', async () => {
    const seen: Sent[] = []
    expect(await shippingXpressSend({ token, fetchImpl: answering([no('Order not found'), ok({ order_id: 5512 })], seen) }, order)).toEqual({ providerRef: '5512', trackingNumber: null, trackingUrl: null, courierName: 'Shipping Xpress', label: null, pickup: null })
    expect(seen.map((s) => s.path)).toEqual(['/ship/api/order/details', '/ship/api/order/store'])
    expect(seen[0]?.body).toEqual({ order_id: order.reference })
    expect(seen[1]?.body).toMatchObject({
      customer: { first_name: 'Priya', last_name: 'Shah', mobile: '9800000001', address: '1 MG Road, Flat 2', country: 'India', state: 'Maharashtra', city: 'Pune', zip_code: '411001' },
      pickup_location: { warehouse_name: 'Kesari Threads 7f3c1e', contact: '9811111111', pincode: '302003' },
      order_id: order.reference, order_type: 'prepaid', total_amount: 1499, weight: 0.75,
      items: [{ product_name: 'Kurta', product_discription: 'KU-1', amount: 749.5, quantity: 2 }],
    })
  })

  it.each([
    [7n, '0.07'],
    [123456789n, '1234567.89'],
    [999999999999n, '9999999999.99'],
  ])('writes %s paise as exactly %s rupees', async (amount, text) => {
    const bodies: string[] = []
    const answers = answering([no('Order not found'), ok({})])
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => (bodies.push(String(init?.body)), answers(input, init))) as typeof fetch
    await shippingXpressSend({ token, fetchImpl }, { ...order, value: { amount, currency: 'INR' }, items: [{ name: 'Kurta', sku: 'KU-1', quantity: 1, unitAmount: amount, hsCode: null }] })
    expect(bodies[1]).toContain(`"total_amount":${text},`)
    expect(bodies[1]).toContain(`"amount":${text},`)
  })

  it('collects cash on delivery for what is due', async () => {
    const seen: Sent[] = []
    await shippingXpressSend({ token, fetchImpl: answering([no('Order not found'), ok({})], seen) }, { ...order, collect: { amount: 159900n, currency: 'INR' } })
    expect(seen[1]?.body).toMatchObject({ order_type: 'cod', total_amount: 1599 })
  })

  it('is never sent twice: a lost answer is not retried, and an order already there is that same order', async () => {
    const lost: Sent[] = []
    const again: Sent[] = []
    await expect(shippingXpressSend({ token, fetchImpl: answering([no('Order not found'), 'down'], lost) }, order)).rejects.toBeInstanceOf(CourierUnavailable)
    expect(lost.filter((s) => s.path.endsWith('/store'))).toHaveLength(1)
    const there = answering([ok({ order_id: order.reference, awb_number: 'AWB9', courier_name: 'Delhivery' })], again)
    expect(await shippingXpressSend({ token, fetchImpl: there }, order)).toMatchObject({ providerRef: order.reference, trackingNumber: 'AWB9', courierName: 'Delhivery' })
    expect(again.map((s) => s.path)).toEqual(['/ship/api/order/details'])
  })

  it.each([[10n, '0.1'], [1999n, '19.99'], [99999999999999n, '999999999999.99']])('sends %s paise as %s', async (amount, written) => {
    const bodies: string[] = []
    const answers = answering([no('Order not found'), ok({})])
    const fetchImpl: typeof fetch = (url, init) => {
      bodies.push(String(init?.body))
      return answers(url, init)
    }
    await shippingXpressSend({ token, fetchImpl }, { ...order, value: { amount, currency: 'INR' }, items: order.items.map((i) => ({ ...i, unitAmount: amount })) })
    expect(bodies[1]).toContain(`"total_amount":${written},`)
    expect(bodies[1]).toContain(`"amount":${written},`)
  })

  it.each(['Order not found', 'No order found', 'This order does not exist', 'Order doesn’t exist'])('is sent when the lookup says "%s"', async (message) => {
    expect(await shippingXpressSend({ token, fetchImpl: answering([no(message), ok({ order_id: 5512 })]) }, order)).toMatchObject({ providerRef: '5512' })
  })

  it('is not sent while the lookup can’t say whether it is there already', async () => {
    const seen: Sent[] = []
    const down = { status: 500, body: { status: false, message: 'Order not found' } }
    for (const answers of [[down, down, down], [ok({})], [ok([])], [no('Order id already exists')], [no('Order details could not be loaded')]])
      await expect(shippingXpressSend({ token, fetchImpl: answering(answers, seen) }, order)).rejects.toBeInstanceOf(CourierUnavailable)
    expect(seen.some((s) => s.path.endsWith('/store'))).toBe(false)
  }, 20_000)

  it('is refused without a usable phone, outside India, or by Shipping Xpress, logging no address or message', async () => {
    const seen: Sent[] = []
    expect(await shippingXpressSend({ token, fetchImpl: answering([], seen) }, { ...order, to: { ...order.to, phone: null } })).toBeNull()
    expect(await shippingXpressSend({ token, fetchImpl: answering([], seen) }, { ...order, to: { ...order.to, country: 'US' } })).toBeNull()
    expect(seen).toEqual([])
    expect(await shippingXpressSend({ token, fetchImpl: answering([no('Order not found'), no('Pincode 411001 of Priya Shah is wrong')]) }, order)).toBeNull()
    expect(logged.join('\n')).toContain('shippingxpress')
    for (const secret of ['Priya', '411001', '9800000001', token]) expect(logged.join('\n')).not.toContain(secret)
  })

  it('says when the token is refused', async () => {
    await expect(shippingXpressSend({ token, fetchImpl: answering([{ status: 401, body: {} }]) }, order)).rejects.toBeInstanceOf(CourierRejected)
  })
})

describe('following sent orders', () => {
  const now = new Date('2026-12-10T00:00:00Z')

  it('finds the tracking number once a courier is picked, and nothing before that', async () => {
    const fetchImpl = answering([ok({ order_id: 'A', awb_number: null, shipment_status: 'new' }), ok({ order_id: 'B', awb_number: '570434', courier_name: 'Delhivery-Surface', shipment_status: 'manifested' })])
    expect(await shippingXpressFollow({ token, fetchImpl }, [{ providerRef: 'A', trackingNumber: null }, { providerRef: 'B', trackingNumber: null }], undefined, now)).toEqual({
      found: [{ providerRef: 'B', trackingNumber: '570434', courierName: 'Delhivery-Surface', event: null }],
      unasked: [],
    })
  })

  it('reads a parcel’s status at its newest event, in Indian time', async () => {
    const fetchImpl = answering([ok({ status: 'Delivered', history: [{ event_time: '2026-12-07 12:05:10' }, { event_time: '2026-12-06 09:00:00' }] })])
    const { found: [found] } = await shippingXpressFollow({ token, fetchImpl }, [{ providerRef: 'B', trackingNumber: '570434' }], undefined, now)
    expect(found?.event).toEqual({ providerRef: 'B', trackingNumber: '570434', status: 'delivered', at: new Date('2026-12-07T06:35:10Z') })
  })

  it('logs an order it can’t read or find, and not one still waiting for its courier', async () => {
    const parcels = ['A', 'B', 'C'].map((providerRef) => ({ providerRef, trackingNumber: null }))
    const answers = [ok({ order_id: 'A', awb_number: null, shipment_status: 'New' }), no('Order not found'), ok({ renamed: 'AWB9' })]
    expect(await shippingXpressFollow({ token, fetchImpl: answering(answers) }, parcels, undefined, now)).toEqual({ found: [], unasked: [] })
    expect(logged.filter((line) => line.includes('courier_track_unread'))).toHaveLength(2)
    expect(logged.join()).not.toContain('AWB9')
  })

  it('ends an order cancelled before it had a courier', async () => {
    const { found: [found] } = await shippingXpressFollow({ token, fetchImpl: answering([ok({ order_id: 'A', awb_number: '', shipment_status: 'Cancelled' })]) }, [{ providerRef: 'A', trackingNumber: null }], undefined, now)
    expect(found?.event).toEqual({ providerRef: 'A', trackingNumber: null, status: 'cancelled', at: now })
  })

  it('leaves a status it doesn’t know, and keeps what it found when the answers stop, naming the parcels never asked about', async () => {
    const known = ok({ status: 'In Transit', history: [{ event_time: '2026-12-07 12:05:10' }] })
    const parcels = ['1', '2', '3', '4', '5'].map((n) => ({ providerRef: n, trackingNumber: `AWB${n}` }))
    const { found, unasked } = await shippingXpressFollow({ token, fetchImpl: answering([ok({ status: 'something new', history: [{ event_time: '2026-12-07 12:05:10' }] }), known, 'down', 'down', 'down', 'down', 'down']) }, parcels, undefined, now)
    expect(found.map((f) => f.providerRef)).toEqual(['2'])
    expect(unasked).toEqual(['4', '5'])
  }, 20_000)
})

describe('Shipping Xpress’s statuses', () => {
  it.each([
    ['Delivered', 'delivered'],
    ['OUT_FOR_DELIVERY', 'out_for_delivery'],
    ['shipment out for delivery, assigned to employee X', 'out_for_delivery'],
    ['picked_up', 'in_transit'],
    ['Undelivered', 'exception'],
    ['cancelled by seller', 'cancelled'],
    ['RTO Delivered', 'returned'],
    ['fc rto delivered', 'returned'],
    ['return_delivered', 'returned'],
    ['return to origin initiated', 'returned'],
    ['fc delivered', null],
    ['New', null],
    ['ready to ship', null],
  ])('%s is %s', (raw, status) => expect(shippingXpressStatus(raw)).toBe(status))
})
