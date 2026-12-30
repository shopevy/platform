import { z } from 'zod'
import { CourierRejected, CourierUnavailable, type BookedLabel, type Followed, type FollowedParcel, type LabelRequest, type LoginCheck, type SentParcel, type TrackingStatus } from '#core/couriers'
import { logEvent } from '#core/log'
import { toMajor, type Money } from '#core/money'
import { courierCall, istTime, shapeOf } from './request'
import { indianPhone } from './shiprocket'

// A store's Shipping Xpress account (THIRD-PARTY-ACCESS §3.2): an API token, and three calls only: send an order, its
// details, and its tracking. The merchant picks the courier and prints the label in Shipping Xpress's own dashboard.

export interface ShippingXpressCredentials {
  token: string
}
type Account = ShippingXpressCredentials & { fetchImpl?: typeof fetch }

const base = 'https://shippingxpress.in/ship/api/order'
const boxCm = 10

// Its amounts are sent as JSON numbers, made only here; up to 15 digits, one is written exactly as `toMajor` gives it.
const amountOf = (money: Money): number => Number(toMajor(money))

const answerSchema = z.object({ status: z.boolean(), message: z.string().nullish(), data: z.unknown().optional() }).loose()
const text = z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? '' : String(v).trim()))
const detailsSchema = z.object({ order_id: text, awb_number: text, shipment_status: text, courier_name: text }).loose()
const trackingSchema = z.object({ status: text, history: z.array(z.object({ event_time: z.string().nullish() }).loose()).nullish() }).loose()

interface Answer {
  ok: boolean
  status: number
  data: unknown
  json: unknown
}

const ask = async ({ token, fetchImpl = fetch }: Account, path: 'store' | 'details' | 'tracking', body: unknown, signal: AbortSignal | undefined): Promise<Answer> => {
  // Only a read is retried: a lost answer to `store` could mean an order already made there.
  const response = await courierCall(
    `${base}/${path}`,
    { method: 'POST', redirect: 'manual', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) },
    { fetchImpl, signal, retry: path !== 'store', name: 'shippingxpress' },
  )
  if (response.status === 401 || response.status === 403) throw new CourierRejected(`shippingxpress: ${path} refused`)
  const down = response.status === 429 || (response.status >= 300 && response.status < 400) || (path === 'store' && response.status >= 500)
  if (down) throw new CourierUnavailable(`shippingxpress: ${path} answered ${response.status}`)
  const json: unknown = await response.json().catch(() => null)
  const answer = answerSchema.safeParse(json)
  // Its refusals' status codes aren't documented, so a refused token is read from the message as well.
  if (answer.success && !answer.data.status && /token|unauthor|unauthenticated/i.test(answer.data.message ?? '')) throw new CourierRejected(`shippingxpress: ${path} refused`)
  return { ok: response.ok && answer.success && answer.data.status, status: response.status, data: answer.success ? answer.data.data : null, json }
}

const readDetails = (answer: Answer) => {
  const read = answer.ok ? detailsSchema.safeParse(answer.data) : null
  return read?.success ? read.data : null
}

/** Whether the order asked for is there. Any answer that says neither, an outage included, is `unknown`: its "not found" wording isn't documented. */
const lookedUp = (answer: Answer): 'found' | 'missing' | 'unknown' => {
  const read = answerSchema.safeParse(answer.json)
  if (answer.status >= 500 || !read.success) return 'unknown'
  const details = readDetails(answer)
  if (read.data.status) return details && (details.order_id || details.awb_number || details.shipment_status) ? 'found' : 'unknown'
  return /\bno (such )?order\b|\border\b.*(\bnot found|\bnot exist|n['’]t exist)/i.test(read.data.message ?? '') ? 'missing' : 'unknown'
}

/** Whether a token works: an order that can't exist is asked for, so nothing is read or made. */
export const shippingXpressCheck = async (account: Account, signal?: AbortSignal): Promise<LoginCheck> => {
  try {
    const answer = await ask(account, 'details', { order_id: 'connection-check' }, signal)
    if (lookedUp(answer) !== 'unknown') return 'ok'
    logEvent({ event: 'courier_login_check', api: 'store', code: `shippingxpress:${answer.status}:${shapeOf(answer.json)}` })
    return 'unavailable'
  } catch (error) {
    if (error instanceof CourierRejected) return 'rejected'
    if (!(error instanceof CourierUnavailable)) throw error
    logEvent({ event: 'courier_login_check', api: 'store', code: error.message })
    return 'unavailable'
  }
}

const refused = (step: string, status: number, shape = ''): null => {
  logEvent({ event: 'courier_refused', api: 'store', code: ['shippingxpress', step, status, shape].join(':') })
  return null
}

/** Sends the order; its tracking number comes later, once the merchant has picked a courier there (`shippingXpressFollow`). */
export const shippingXpressSend = async (account: Account, request: LabelRequest, signal?: AbortSignal): Promise<BookedLabel | null> => {
  const { from, to } = request
  if (from.country !== 'IN' || to.country !== 'IN') return null
  const mobile = indianPhone(to.phone)
  const contact = indianPhone(from.phone)
  if (!mobile || !contact) return refused(mobile ? 'pickup_phone' : 'phone', 0)
  const [firstName = to.name, ...rest] = to.name.trim().split(/\s+/)
  const sent = (details: { awb_number: string; courier_name: string } | null): BookedLabel => ({
    // Ours, never the id it answers: `details` finds an order by the id it was sent with (THIRD-PARTY-ACCESS §3.2).
    providerRef: request.reference,
    trackingNumber: details?.awb_number.slice(0, 80) || null,
    trackingUrl: null,
    courierName: details?.courier_name.slice(0, 80) || 'Shipping Xpress',
    label: null,
    pickup: null,
  })
  // Asked for first, as a send whose answer was lost may have been made: nothing says a repeated order id is refused.
  const found = await ask(account, 'details', { order_id: request.reference }, signal)
  if (lookedUp(found) === 'unknown') {
    logEvent({ event: 'courier_order_lookup', api: 'store', code: `shippingxpress:${found.status}:${shapeOf(found.json)}` })
    throw new CourierUnavailable(`shippingxpress: details answered ${found.status}`)
  }
  const existing = readDetails(found)
  if (existing) return sent(existing)
  const answer = await ask(account, 'store', {
    customer: { first_name: firstName, last_name: rest.join(' '), email: to.email ?? '', mobile, address: [to.line1, to.line2].filter(Boolean).join(', '), country: 'India', state: to.region ?? '', city: to.city, zip_code: to.postal },
    // Named per location, since two of a store's locations share the store's name.
    pickup_location: { warehouse_name: `${from.name} ${from.locationId.slice(0, 6)}`, contact, address_line_1: from.line1, address_line_2: from.line2 ?? '', city: from.city, state: from.region ?? '', pincode: from.postal },
    shipping_mode: 'Surface',
    order_date: new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10),
    order_id: request.reference,
    order_type: request.collect ? 'cod' : 'prepaid',
    total_amount: amountOf(request.collect ?? request.value),
    weight: Math.max(request.weightGrams, 1) / 1000,
    length: boxCm, width: boxCm, height: boxCm,
    // `product_discription` is their spelling.
    items: request.items.map((i) => ({ product_name: i.name, product_discription: i.sku ?? i.name, amount: amountOf({ amount: i.unitAmount, currency: request.value.currency }), quantity: i.quantity })),
  }, signal)
  if (answer.ok) {
    const made = detailsSchema.safeParse(answer.data)
    return sent(made.success ? made.data : null)
  }
  return refused('order', answer.status, shapeOf(answer.json))
}

const words: Record<Exclude<TrackingStatus, 'returned'>, readonly string[]> = {
  delivered: ['delivered'],
  out_for_delivery: ['out for delivery', 'ofd'],
  cancelled: ['cancelled', 'cancelled by seller', 'seller cancelled'],
  exception: ['exception', 'undelivered', 'not delivered', 'delivery attempted', 'attempted', 'not contactable', 'unable to deliver today', 'lost', 'damaged', 'fc lost'],
  in_transit: ['in transit', 'intransit', 'intransittohub', 'bag in transit', 'bag received', 'dispatched', 'shipped', 'picked', 'picked up', 'pickup completed', 'inscan at hub', 'received at forward hub', 'received from client warehouse', 'reattempt delivery', 'shipment delayed'],
}

/** Its couriers' own words, as its dashboard's status filter lists them; one not known here is null, never guessed. */
export const shippingXpressStatus = (raw: string): TrackingStatus | null => {
  const s = raw.trim().toLowerCase().replaceAll('_', ' ')
  if (/\brt[os]\b|^return (delivered|to origin)/.test(s)) return 'returned'
  if (s.startsWith('shipment out for delivery')) return 'out_for_delivery'
  return (Object.keys(words) as (keyof typeof words)[]).find((status) => words[status].includes(s)) ?? null
}

const unread = (step: string, answer: Answer) => logEvent({ event: 'courier_track_unread', api: 'system', code: `shippingxpress:${step}:${answer.status}:${shapeOf(answer.json)}` })

const follow = async (account: Account, parcel: SentParcel, signal: AbortSignal | undefined, now: Date): Promise<FollowedParcel | null> => {
  const { providerRef } = parcel
  if (!parcel.trackingNumber) {
    const answer = await ask(account, 'details', { order_id: providerRef }, signal)
    const details = readDetails(answer)
    if (!details || lookedUp(answer) !== 'found') {
      unread('details', answer)
      return null
    }
    if (details.awb_number) return { providerRef, trackingNumber: details.awb_number.slice(0, 80), courierName: details.courier_name.slice(0, 80) || null, event: null }
    // Cancelled before it had a courier: there is no tracking to give the time.
    return shippingXpressStatus(details.shipment_status) === 'cancelled' ? { providerRef, trackingNumber: null, courierName: null, event: { providerRef, trackingNumber: null, status: 'cancelled', at: now } } : null
  }
  const answer = await ask(account, 'tracking', { awb_number: parcel.trackingNumber }, signal)
  const read = answer.ok ? trackingSchema.safeParse(answer.data) : null
  if (!read?.success) {
    unread('tracking', answer)
    return null
  }
  const status = shippingXpressStatus(read.data.status)
  const latest = (read.data.history ?? []).map((h) => istTime(h.event_time)).reduce<Date | null>((a, b) => (b && (!a || b > a) ? b : a), null)
  const at = latest ?? (status === 'cancelled' ? now : null)
  return status && at ? { providerRef, trackingNumber: parcel.trackingNumber, courierName: null, event: { providerRef, trackingNumber: parcel.trackingNumber, status, at } } : null
}

/** Each sent order's tracking number once it has one, then its parcel's status; one not answered is left for the next run. */
export const shippingXpressFollow = async (account: Account, parcels: readonly SentParcel[], signal?: AbortSignal, now = new Date()): Promise<Followed> => {
  const found: FollowedParcel[] = []
  for (const [i, parcel] of parcels.entries()) {
    try {
      const one = await follow(account, parcel, signal, now)
      if (one) found.push(one)
    } catch (error) {
      // The parcel that got no answer counts as asked, so it can't hold up the others every run.
      if (error instanceof CourierUnavailable) return { found, unasked: parcels.slice(i + 1).map((p) => p.providerRef) }
      throw error
    }
  }
  return { found, unasked: [] }
}
