import { describe, expect, it } from 'vitest'
import { CourierBoughtUnfinished, CourierRejected, CourierUnavailable, type LabelRequest } from '#core/couriers'
import { localCouriers } from '../local/index'
import { easyPostBook, easyPostHook, easyPostPickup } from './easypost'
import { courierCall, fetchLabel, isLabelHost } from './request'
import { shiprocketBook, shiprocketHook, shiprocketPickup, shiprocketRemitted, shiprocketTrack } from './shiprocket'

// SAPI 12 (#311): booking a label and a pickup through each adapter, against answers shaped as Shiprocket's and EasyPost's.

const pdf = new TextEncoder().encode('%PDF-1.4 label')
type Answer = { status: number; body?: unknown; bytes?: Uint8Array }
const answering = (answers: Answer[], seen: Request[] = []) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(new Request(input, init))
    const next = answers.shift() ?? { status: 500, body: {} }
    if (next.bytes) return new Response(new Uint8Array(next.bytes), { status: next.status })
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch

const india: LabelRequest = {
  reference: '0b6c3c1e-2f43-4d1e-9a51-6f0c1b7d9e10',
  from: { locationId: '7d4f2a10-0000-4000-8000-000000000001', name: 'Juniper', line1: '4 Johari Bazaar', line2: null, city: 'Jaipur', region: 'Rajasthan', postal: '302003', country: 'IN', phone: '+911412000000', email: 'hi@juniper.example' },
  to: { name: 'Priya Shah', line1: '1 MG Road', line2: null, city: 'Pune', region: 'Maharashtra', postal: '411001', country: 'IN', phone: '+919800000001', email: 'priya@example.com' },
  weightGrams: 600,
  items: [{ name: 'Kurta', sku: 'KUR-1', quantity: 2, unitAmount: 49900n, hsCode: '6211' }],
  value: { amount: 99800n, currency: 'INR' },
  collect: null,
  labelSize: 'a6',
  pickup: 'scheduled',
}
const us: LabelRequest = {
  ...india,
  from: { ...india.from, line1: '1 High St', city: 'Columbus', region: 'OH', postal: '43215', country: 'US' },
  to: { ...india.to, line1: '2 Market St', city: 'San Francisco', region: 'CA', postal: '94103', country: 'US' },
  value: { amount: 4500n, currency: 'USD' },
  labelSize: '4x6',
  pickup: 'on_request',
}
const login = { status: 200, body: { token: 'tok-1' } }
// The account's pickup locations, as GET /settings/company/pickup answers: this location's already there, or none yet.
const listed = { status: 200, body: { data: { shipping_address: [{ pickup_location: 'df-7d4f2a10000040008000' }] } } }
const unlisted = { status: 200, body: { data: { shipping_address: [] } } }
const creds = { email: 'api@partner.example', password: 'secret' }

describe('a Shiprocket label', () => {
  it('registers the location, makes the order, takes its courier and label, and asks the pickup when pickups are scheduled', async () => {
    const seen: Request[] = []
    const booked = await shiprocketBook(
      {
        ...creds,
        fetchImpl: answering([
          login,
          unlisted,
          { status: 200, body: { success: true } },
          { status: 200, body: { order_id: 991, shipment_id: 4411 } },
          { status: 200, body: { awb_assign_status: 1, response: { data: { awb_code: '1491234567', courier_name: 'Delhivery Surface' } } } },
          { status: 200, body: { label_created: 1, label_url: 'https://kr-shipmultichannel-mum.s3.ap-south-1.amazonaws.com/l/4411.pdf' } },
          { status: 200, bytes: pdf },
          { status: 200, body: { pickup_status: 1, response: { pickup_scheduled_date: '2026-10-12 10:00:00', pickup_token_number: 'Reference No: 77' } } },
        ], seen),
      },
      india,
    )
    expect(booked).toEqual({
      providerRef: '4411', trackingNumber: '1491234567', trackingUrl: 'https://shiprocket.co/tracking/1491234567', courierName: 'Delhivery Surface',
      label: { bytes: pdf, mime: 'application/pdf' }, pickup: { ref: 'Reference No: 77', date: '2026-10-12' },
    })
    expect(seen.map((r) => new URL(r.url).pathname)).toEqual([
      '/v1/external/auth/login', '/v1/external/settings/company/pickup', '/v1/external/settings/company/addpickup', '/v1/external/orders/create/adhoc', '/v1/external/courier/assign/awb',
      '/v1/external/courier/generate/label', '/l/4411.pdf', '/v1/external/courier/generate/pickup',
    ])
    const order = (await seen[3]?.json()) as Record<string, unknown>
    expect(order).toMatchObject({ order_id: india.reference, pickup_location: 'df-7d4f2a10000040008000', billing_pincode: '411001', billing_phone: '9800000001', payment_method: 'Prepaid', sub_total: '998.00', weight: '0.600' })
    expect(order['order_items']).toEqual([{ name: 'Kurta', sku: 'KUR-1', units: 2, selling_price: '499.00', hsn: '6211' }])
    expect(Object.keys(order)).not.toContain('channel_id')
    expect(await seen[2]?.json()).toMatchObject({ phone: '1412000000' })
  })

  it('books cash on delivery for what is due, into the account’s sales channel', async () => {
    const seen: Request[] = []
    await shiprocketBook({ ...creds, channelId: '4321', fetchImpl: answering([login, listed, { status: 400, body: {} }], seen) }, { ...india, collect: { amount: 104900n, currency: 'INR' } })
    expect(await seen[2]?.json()).toMatchObject({ channel_id: '4321', payment_method: 'COD', sub_total: '1049.00' })
  })

  it('adds a location the account hasn’t got, and takes any refusal of it as the address’s, booking nothing', async () => {
    const seen: Request[] = []
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([login, unlisted, { status: 422, body: { message: 'Not a valid mobile number', status_code: 422 } }], seen) }, india)).toBeNull()
    expect(seen.map((r) => new URL(r.url).pathname).at(-1)).toBe('/v1/external/settings/company/addpickup')
    expect(seen).toHaveLength(3)
  })

  it('adds no location the account already has', async () => {
    const seen: Request[] = []
    await shiprocketBook({ ...creds, fetchImpl: answering([login, listed, { status: 400, body: {} }], seen) }, india)
    expect(seen.map((r) => new URL(r.url).pathname)).toEqual(['/v1/external/auth/login', '/v1/external/settings/company/pickup', '/v1/external/orders/create/adhoc'])
  })

  it('answers null when Shiprocket answers the order with a message and no shipment', async () => {
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([login, listed, { status: 200, body: { message: 'x', data: { data: [] } } }]) }, india)).toBeNull()
  })

  it('answers null when Shiprocket assigns no courier, and for a number that isn’t an Indian one', async () => {
    const order = [login, listed, { status: 200, body: { shipment_id: 9 } }]
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([...order, { status: 200, body: { awb_assign_status: 0, response: { data: { awb_assign_error: 'no courier' } } } }]) }, india)).toBeNull()
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([...order, { status: 422, body: { message: 'wallet' } }]) }, india)).toBeNull()
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([]) }, { ...india, to: { ...india.to, phone: '+1 415 555 0100' } })).toBeNull()
  })

  it('registers a pinned location with its coordinates, and one without a pin with none (#815)', async () => {
    const pickupBody = async (from: LabelRequest['from']) => {
      const seen: Request[] = []
      await shiprocketBook({ ...creds, fetchImpl: answering([login, unlisted, { status: 200, body: {} }, { status: 400, body: {} }], seen) }, { ...india, from })
      return (await seen[2]?.json()) as Record<string, unknown>
    }
    expect(await pickupBody({ ...india.from, pin: { latitude: 26.9239, longitude: 75.8267 } })).toMatchObject({ pin_code: '302003', lat: '26.9239', long: '75.8267' })
    const unpinned = await pickupBody({ ...india.from, pin: null })
    expect(unpinned).toMatchObject({ pin_code: '302003' })
    expect(Object.keys(unpinned)).not.toContain('lat')
    expect(Object.keys(unpinned)).not.toContain('long')
  })

  it('asks no pickup on request, and answers null for a parcel it won’t take or a shopper with no number', async () => {
    const answers = [login, listed, { status: 200, body: { shipment_id: 1 } }, { status: 200, body: { response: { data: { awb_code: 'A1', courier_name: 'Ekart' } } } }, { status: 200, body: { label_url: 'https://x.s3.amazonaws.com/a.pdf' } }, { status: 200, bytes: pdf }]
    const seen: Request[] = []
    expect((await shiprocketBook({ ...creds, fetchImpl: answering(answers, seen) }, { ...india, pickup: 'on_request' }))?.pickup).toBeNull()
    expect(seen).toHaveLength(6)
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([login, listed, { status: 422, body: { message: 'Invalid pincode' } }]) }, india)).toBeNull()
    expect(await shiprocketBook({ ...creds, fetchImpl: answering([]) }, { ...india, to: { ...india.to, phone: null } })).toBeNull()
  })

  it('refuses a label link off the courier’s file store, and says a refused login is the account’s', async () => {
    const off = [login, listed, { status: 200, body: { shipment_id: 1 } }, { status: 200, body: { response: { data: { awb_code: 'A1', courier_name: 'Ekart' } } } }, { status: 200, body: { label_url: 'https://169.254.169.254/latest' } }]
    await expect(shiprocketBook({ ...creds, fetchImpl: answering(off) }, india)).rejects.toBeInstanceOf(CourierUnavailable)
    await expect(shiprocketBook({ ...creds, fetchImpl: answering([{ status: 400, body: {} }]) }, india)).rejects.toBeInstanceOf(CourierRejected)
  })

  it('names the shipment when the label fails once its courier is assigned, and books the label though a scheduled pickup fails', async () => {
    const assigned = [login, listed, { status: 200, body: { shipment_id: 77 } }, { status: 200, body: { response: { data: { awb_code: 'A7', courier_name: 'Ekart' } } } }]
    const failed = await shiprocketBook({ ...creds, fetchImpl: answering([...assigned, { status: 200, body: { label_url: 'https://x.s3.amazonaws.com/a.pdf' } }, { status: 200, bytes: new TextEncoder().encode('<html>') }]) }, india).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(CourierBoughtUnfinished)
    expect((failed as CourierBoughtUnfinished).providerRef).toBe('77')
    const booked = await shiprocketBook({ ...creds, fetchImpl: answering([...assigned, { status: 200, body: { label_url: 'https://x.s3.amazonaws.com/a.pdf' } }, { status: 200, bytes: pdf }, { status: 400, body: {} }]) }, india)
    expect(booked).toMatchObject({ providerRef: '77', trackingNumber: 'A7', pickup: null })
  })

  it('asks a booked parcel’s pickup by its shipment id', async () => {
    const seen: Request[] = []
    expect(await shiprocketPickup({ ...creds, fetchImpl: answering([login, { status: 200, body: { response: { pickup_scheduled_date: '2026-10-13 09:00:00' } } }], seen) }, { providerRef: '4411', from: india.from })).toEqual({ ref: null, date: '2026-10-13' })
    expect(await seen[1]?.json()).toEqual({ shipment_id: [4411] })
  })
})

describe('an EasyPost label', () => {
  const created = { id: 'shp_1', rates: [{ id: 'rate_a', carrier: 'USPS', service: 'Priority', rate: '9.10', currency: 'USD' }, { id: 'rate_b', carrier: 'USPS', service: 'GroundAdvantage', rate: '6.85', currency: 'USD' }, { id: 'rate_c', carrier: 'UPSDAP', service: 'Ground', rate: '5.00', currency: 'USD' }] }
  const bought = { id: 'shp_1', tracking_code: '9400100000000000000000', postage_label: { label_pdf_url: 'https://easypost-files.s3.us-west-2.amazonaws.com/l.pdf' }, selected_rate: { carrier: 'USPS', service: 'GroundAdvantage' }, tracker: { public_url: 'https://track.easypost.com/abc' } }

  it('buys this carrier’s cheapest rate, never another carrier’s, and reads its PDF label and tracker', async () => {
    const seen: Request[] = []
    const label = await easyPostBook({ apiKey: 'EZK', fetchImpl: answering([{ status: 201, body: created }, { status: 200, body: bought }, { status: 200, bytes: pdf }], seen) }, 'usps', us)
    expect(label).toEqual({ providerRef: 'shp_1', trackingNumber: '9400100000000000000000', trackingUrl: 'https://track.easypost.com/abc', courierName: 'USPS GroundAdvantage', label: { bytes: pdf, mime: 'application/pdf' }, pickup: null })
    expect(await seen[1]?.json()).toEqual({ rate: { id: 'rate_b' } })
    expect(((await seen[0]?.json()) as { shipment: { reference: string; options: unknown } }).shipment).toMatchObject({ reference: us.reference, options: { label_format: 'PDF', label_size: '4x6' } })
  })

  it('sends a pinned location as its text address alone: EasyPost takes no coordinates (#815)', async () => {
    const seen: Request[] = []
    await easyPostBook({ apiKey: 'EZK', fetchImpl: answering([{ status: 201, body: created }, { status: 200, body: bought }, { status: 200, bytes: pdf }], seen) }, 'usps', { ...us, from: { ...us.from, pin: { latitude: 39.9612, longitude: -82.9988 } } })
    const from = ((await seen[0]?.json()) as { shipment: { from_address: Record<string, unknown> } }).shipment.from_address
    expect(from).toMatchObject({ street1: '1 High St', city: 'Columbus', zip: '43215' })
    expect(JSON.stringify(from)).not.toMatch(/39\.9612|-82\.9988|lat|lng|long/)
  })

  it('names the bought shipment when its label can’t be fetched, so it can be refunded', async () => {
    const failed = await easyPostBook({ apiKey: 'EZK', fetchImpl: answering([{ status: 201, body: created }, { status: 200, body: bought }, { status: 200, bytes: new TextEncoder().encode('<html>') }]) }, 'usps', us).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(CourierBoughtUnfinished)
    expect((failed as CourierBoughtUnfinished).providerRef).toBe('shp_1')
  })

  it('answers null for an address it can’t use or no rate from this carrier, and a refused key is the account’s', async () => {
    expect(await easyPostBook({ apiKey: 'EZK', fetchImpl: answering([{ status: 422, body: {} }]) }, 'usps', us)).toBeNull()
    expect(await easyPostBook({ apiKey: 'EZK', fetchImpl: answering([{ status: 201, body: created }]) }, 'fedex', us)).toBeNull()
    await expect(easyPostBook({ apiKey: 'EZK', fetchImpl: answering([{ status: 401, body: {} }]) }, 'usps', us)).rejects.toBeInstanceOf(CourierRejected)
  })

  it('buys the cheapest pickup offered for a booked parcel', async () => {
    const seen: Request[] = []
    const pickup = await easyPostPickup(
      { apiKey: 'EZK', fetchImpl: answering([{ status: 201, body: { id: 'pickup_1', pickup_rates: [{ carrier: 'USPS', service: 'NextDay', rate: '0.00', currency: 'USD' }, { carrier: 'USPS', service: 'Future', rate: '1.00', currency: 'USD' }] } }, { status: 200, body: { confirmation: 'WTC123', min_datetime: '2026-10-13T09:00:00Z' } }], seen) },
      { providerRef: 'shp_1', from: us.from },
    )
    expect(pickup).toEqual({ ref: 'WTC123', date: '2026-10-13' })
    expect(await seen[1]?.json()).toEqual({ carrier: 'USPS', service: 'NextDay' })
    await expect(easyPostPickup({ apiKey: 'EZK', fetchImpl: answering([{ status: 201, body: { id: 'pickup_2', pickup_rates: [] } }]) }, { providerRef: 'shp_1', from: us.from })).rejects.toBeInstanceOf(CourierUnavailable)
  })
})

describe('courier calls', () => {
  it('retry a read with backoff up to a limit, and never a purchase', async () => {
    const seen: Request[] = []
    const down = answering([{ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }], seen)
    expect((await courierCall('https://api.example/read', {}, { fetchImpl: down, signal: undefined, retry: true, name: 'x' })).status).toBe(503)
    expect(seen).toHaveLength(3)
    const once: Request[] = []
    expect((await courierCall('https://api.example/buy', { method: 'POST' }, { fetchImpl: answering([{ status: 503 }], once), signal: undefined, name: 'x' })).status).toBe(503)
    expect(once).toHaveLength(1)
  }, 10_000)

  it('give up as no answer once the caller’s deadline passes', async () => {
    const hanging = ((_: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as typeof fetch
    await expect(courierCall('https://api.example/buy', {}, { fetchImpl: hanging, signal: AbortSignal.timeout(20), name: 'x' })).rejects.toBeInstanceOf(CourierUnavailable)
  })

  it('take a label only from a courier’s file store over https, and only a PDF or PNG within the cap', async () => {
    expect(['https://easypost-files.s3.us-west-2.amazonaws.com/a.pdf', 'https://kr-shipmultichannel.s3.amazonaws.com/a.pdf'].every(isLabelHost)).toBe(true)
    expect(['http://easypost-files.s3.amazonaws.com/a.pdf', 'https://169.254.169.254/a', 'https://amazonaws.com.evil.example/a', 'https://x.s3.amazonaws.com:8443/a', 'not a url'].some(isLabelHost)).toBe(false)
    await expect(fetchLabel('https://x.s3.amazonaws.com/a.pdf', { fetchImpl: answering([{ status: 200, bytes: new TextEncoder().encode('<html>') }]), signal: undefined, name: 'x' })).rejects.toBeInstanceOf(CourierUnavailable)
  })
})

describe('the local stand-in', () => {
  it('books a label with a made-up tracking number and a real PDF, in the courier’s own country only', async () => {
    const { gateway } = await localCouriers().forStore('s')
    const booked = await gateway.book('shiprocket', india)
    expect(booked).toMatchObject({ providerRef: `local-${india.reference}`, trackingNumber: 'LOCAL0B6C3C1E2F43', trackingUrl: 'https://track.localhost/LOCAL0B6C3C1E2F43', pickup: { ref: `local-pickup-${india.reference}`, date: null } })
    expect(new TextDecoder().decode(booked?.label?.bytes.slice(0, 5))).toBe('%PDF-')
    expect(await gateway.book('usps', india)).toBeNull()
    expect(await gateway.pickup('usps', { providerRef: 'local-1', from: us.from })).toEqual({ ref: 'local-pickup-local-1', date: null })
  })
})

describe('tracking hooks', () => {
  const hook = (body: unknown, headers: Record<string, string>) => ({ body: JSON.stringify(body), headers: new Headers(headers) })

  it('take Shiprocket’s status only with the partner’s token, in India’s time, ignoring what happens before the courier has it', async () => {
    expect(await shiprocketHook('tok', hook({ awb: 149, current_status: 'OUT FOR DELIVERY', current_timestamp: '12 10 2026 09:15:00' }, { 'x-api-key': 'tok' }))).toEqual([
      { providerRef: null, trackingNumber: '149', status: 'out_for_delivery', at: new Date('2026-10-12T03:45:00Z') },
    ])
    expect(await shiprocketHook('tok', hook({ awb: '149', current_status: 'RTO DELIVERED', current_timestamp: '2026-10-14 10:00:00' }, { 'x-api-key': 'tok' }))).toEqual([{ providerRef: null, trackingNumber: '149', status: 'returned', at: new Date('2026-10-14T04:30:00Z') }])
    // No time of the courier's own, or one it can't be read from: it can't be ordered, so it moves nothing.
    for (const time of [undefined, 'yesterday', '2026-13-45 99:00:00']) expect(await shiprocketHook('tok', hook({ awb: '149', current_status: 'IN TRANSIT', current_timestamp: time }, { 'x-api-key': 'tok' })), String(time)).toEqual([])
    expect(await shiprocketHook('tok', hook({ awb: '149', current_status: 'MANIFEST GENERATED' }, { 'x-api-key': 'tok' }))).toEqual([])
    expect(await shiprocketHook('tok', hook({ awb: '149', current_status: 'DELIVERED' }, { 'x-api-key': 'tok2' }))).toBeNull()
    expect(await shiprocketHook(null, hook({ awb: '149', current_status: 'DELIVERED' }, { 'x-api-key': '' }))).toBeNull()
  })

  it('take EasyPost’s tracker events only when signed with the secret as EasyPost normalises it', async () => {
    const body = { description: 'tracker.updated', result: { tracking_code: 'EZ1', shipment_id: 'shp_1', status: 'delivered', updated_at: '2026-10-12T08:00:00Z' } }
    const sign = async (text: string, secret: string) => {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      return `hmac-sha256-hex=${[...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
    }
    // "ﬁ" is one character that NFKD writes as "fi".
    const signature = await sign(JSON.stringify(body), 'fine-secret')
    expect(await easyPostHook('ﬁne-secret', hook(body, { 'x-hmac-signature': signature }))).toEqual([{ providerRef: 'shp_1', trackingNumber: 'EZ1', status: 'delivered', at: new Date('2026-10-12T08:00:00Z') }])
    expect(await easyPostHook('other', hook(body, { 'x-hmac-signature': signature }))).toBeNull()
    for (const updated of [null, 'not a time']) {
      const timeless = { ...body, result: { ...body.result, status: 'in_transit', updated_at: updated } }
      expect(await easyPostHook('fine-secret', hook(timeless, { 'x-hmac-signature': await sign(JSON.stringify(timeless), 'fine-secret') })), String(updated)).toEqual([])
    }
    expect(await easyPostHook('fine-secret', hook(body, {}))).toBeNull()
    const other = { description: 'batch.created', result: { status: 'created' } }
    expect(await easyPostHook('fine-secret', hook(other, { 'x-hmac-signature': await sign(JSON.stringify(other), 'fine-secret') }))).toEqual([])
  })
})

describe('Shiprocket tracking asked for', () => {
  // Shiprocket's documented answers to GET /courier/track/shipment/{id} (apidocs.shiprocket.in), trimmed of agents' details.
  const pickedUp = {"tracking_data": {"track_status": 1, "shipment_status": 42, "shipment_track": [{"id": 185584215, "awb_code": "1091188857722", "shipment_id": 168347943, "current_status": "PICKED UP", "delivered_date": null}], "shipment_track_activities": [{"date": "2021-12-23 14:23:18", "status": "X-PPOM", "activity": "In Transit - Shipment picked up", "sr-status": "42"}, {"date": "2021-12-23 14:19:37", "status": "FMPUR-101", "activity": "Manifested - Pickup scheduled", "sr-status": "NA"}, {"date": "2021-12-23 14:19:34", "status": "X-UCI", "activity": "Manifested - Consignment Manifested", "sr-status": "5"}]}}
  const noActivity = {"tracking_data": {"track_status": 0, "error": "Aahh! There is no activities found in our DB. Please have some patience it will be updated soon."}}
  const cancelled = { tracking_data: { track_status: 1, shipment_track: [{ current_status: 'Canceled' }] } }

  it('reads the current status at its latest activity’s time, one login for all, and skips a parcel with nothing yet', async () => {
    const seen: Request[] = []
    const events = await shiprocketTrack(
      { ...creds, fetchImpl: answering([login, { status: 200, body: pickedUp }, { status: 200, body: noActivity }, { status: 404, body: { message: '404 Not Found', status_code: 404 } }, { status: 500, body: {} }], seen) },
      ['168347943', '4412', '4413', '4414'],
    )
    expect(events).toEqual([{ providerRef: '168347943', trackingNumber: null, status: 'in_transit', at: new Date('2021-12-23T08:53:18Z') }])
    expect(seen.map((r) => new URL(r.url).pathname)).toEqual(['/v1/external/auth/login', ...['168347943', '4412', '4413', '4414'].map((id) => `/v1/external/courier/track/shipment/${id}`)])
  })

  it('takes a cancellation with no activity at the time it was asked, since nothing can overtake it', async () => {
    const now = new Date('2026-11-23T11:00:00Z')
    expect(await shiprocketTrack({ ...creds, fetchImpl: answering([login, { status: 200, body: cancelled }]) }, ['9'], undefined, now)).toEqual([{ providerRef: '9', trackingNumber: null, status: 'cancelled', at: now }])
  })

  it('stops at a login Shiprocket refuses', async () => {
    await expect(shiprocketTrack({ ...creds, fetchImpl: answering([login, { status: 401, body: {} }]) }, ['4411'])).rejects.toBeInstanceOf(CourierRejected)
  })
})

describe('Shiprocket COD remittance asked for', () => {
  // As GET /shipments/{id} and GET /orders/show/{id} answer (apidocs.shiprocket.in): only a transfer's UTR counts as paid out.
  const shipment = (orderId: number) => ({ status: 200, body: { data: { id: 16016920, order_id: orderId, status: 7 } } })
  const order = (utr: string) => ({ status: 200, body: { data: { id: 1, payment_method: 'cod', remittance_date: utr ? '2026-11-30' : '', remittance_utr: utr, remittance_status: '' } } })

  it('answers the shipments whose order has a remittance UTR, asking each order by the shipment’s order id', async () => {
    const seen: Request[] = []
    const remitted = await shiprocketRemitted(
      { ...creds, fetchImpl: answering([login, shipment(901), order('UTR123'), shipment(902), order(''), { status: 200, body: {} }], seen) },
      ['16016920', '16016921', '16016922'],
    )
    expect(remitted).toEqual(['16016920'])
    expect(seen.map((r) => new URL(r.url).pathname)).toEqual(['/v1/external/auth/login', '/v1/external/shipments/16016920', '/v1/external/orders/show/901', '/v1/external/shipments/16016921', '/v1/external/orders/show/902', '/v1/external/shipments/16016922'])
  })

  it('stops at a login Shiprocket refuses', async () => {
    await expect(shiprocketRemitted({ ...creds, fetchImpl: answering([login, { status: 401, body: {} }]) }, ['1'])).rejects.toBeInstanceOf(CourierRejected)
  })
})
