import type { Money } from './money'
import type { Pin } from './pin'

// The one contract every courier adapter keeps (THIRD-PARTY-ACCESS §3.2): Shiprocket and Shipping Xpress in India, and USPS,
// UPS and FedEx through EasyPost in the US. Shiprocket goes through the store's own login (#1489, in place of the partner's, #272);
// EasyPost's account is not connectable yet.

export const courierProviders = ['shiprocket', 'shippingxpress', 'usps', 'ups', 'fedex'] as const
export type CourierProvider = (typeof courierProviders)[number]

/** The account a courier goes through: Shiprocket and Shipping Xpress are their own, the US carriers are EasyPost's. */
export type CourierAccountKind = 'shiprocket' | 'shippingxpress' | 'easypost'
export const accountKindOf = (provider: CourierProvider): CourierAccountKind => (provider === 'shiprocket' || provider === 'shippingxpress' ? provider : 'easypost')

/** A courier that is only sent orders: no rates, label or pickup, and its tracking number comes later (THIRD-PARTY-ACCESS §3.2). */
export const ordersOnly = (provider: CourierProvider): boolean => provider === 'shippingxpress'

/** The couriers a store in this country may use; the EU's wait with the EU region (THIRD-PARTY-ACCESS §3.2). */
export const couriersFor = (country: string | null): readonly CourierProvider[] => (country === 'IN' ? ['shiprocket', 'shippingxpress'] : country === 'US' ? ['usps', 'ups', 'fedex'] : [])

export interface Parcel {
  from: { country: string; postal: string }
  to: { country: string; region: string | null; postal: string }
  weightGrams: number
  /** What's inside, for the courier's insurance and cash-on-delivery limits. */
  value: Money
}

export interface CourierRate {
  amount: Money
  /** The courier's own name for the service, e.g. "Priority" or "Delhivery Surface". */
  service: string
  minDays: number | null
  maxDays: number | null
}

export interface LabelAddress {
  name: string
  line1: string
  line2: string | null
  city: string
  region: string | null
  postal: string
  country: string
  phone: string | null
  email: string | null
}

export type LabelSize = 'a6' | 'a4' | '4x6' | 'letter'
export type PickupMode = 'scheduled' | 'on_request'

export interface LabelRequest {
  /** Our shipment's id: the courier's reference for it, so the same shipment is never two parcels there. */
  reference: string
  /** The location it leaves from; `locationId` names it at a courier that keeps pickup addresses (Shiprocket), `pin` is its map pin (#815). */
  from: LabelAddress & { locationId: string; pin?: Pin | null }
  to: LabelAddress
  weightGrams: number
  items: readonly { name: string; sku: string | null; quantity: number; unitAmount: bigint; hsCode: string | null }[]
  value: Money
  /** Cash on delivery: what the courier collects from the shopper; null for a paid order. */
  collect: Money | null
  labelSize: LabelSize
  /** `scheduled`: the courier collects every working day, so booking asks for this parcel's pickup at once. */
  pickup: PickupMode
}

export interface PickupBooked {
  ref: string | null
  /** The day the courier says it comes (YYYY-MM-DD), when it says. */
  date: string | null
}

export interface LabelFile {
  bytes: Uint8Array<ArrayBuffer>
  mime: 'application/pdf' | 'image/png'
}

export interface BookedLabel {
  /** The courier's own id for the shipment, which its tracking and pickups name. */
  providerRef: string
  /** Null from a courier only sent the order: `follow` finds it later. */
  trackingNumber: string | null
  trackingUrl: string | null
  /** The carrier and service as the shopper sees them, e.g. "Delhivery Surface" or "USPS Priority". */
  courierName: string
  /** Null where the merchant prints it at the courier. */
  label: LabelFile | null
  /** Asked for with the label when pickups are scheduled; null otherwise. */
  pickup: PickupBooked | null
}

/** Where a booked parcel is, as either courier's tracking says it in its own words (THIRD-PARTY-ACCESS §3.2). */
export const trackingStatuses = ['in_transit', 'out_for_delivery', 'delivered', 'exception', 'returned', 'cancelled'] as const
export type TrackingStatus = (typeof trackingStatuses)[number]

export interface TrackingEvent {
  /** The courier's id for the parcel, or its tracking number: each courier's hook names one or both. */
  providerRef: string | null
  trackingNumber: string | null
  status: TrackingStatus
  at: Date
}

/** An order sent to a courier (`ordersOnly`), and what asking after it found. */
export interface SentParcel {
  providerRef: string
  trackingNumber: string | null
}
export interface FollowedParcel extends SentParcel {
  /** The carrier the merchant picked, when this ask found it. */
  courierName: string | null
  event: TrackingEvent | null
}
/** `unasked`: the refs an outage left for the next run. */
export interface Followed {
  found: FollowedParcel[]
  unasked: string[]
}

/** A tracking hook as it arrived, read once and verified with the account's own secret. */
export interface CourierHook {
  body: string
  headers: Headers
}

export interface CourierGateway {
  /** The cheapest rate this courier offers for the parcel; null when it serves no such route. */
  quote: (provider: CourierProvider, parcel: Parcel, signal?: AbortSignal) => Promise<CourierRate | null>
  /** Buys the cheapest service's label; null when the courier won't take the parcel (route, address or weight). */
  book: (provider: CourierProvider, request: LabelRequest, signal?: AbortSignal) => Promise<BookedLabel | null>
  /** Each booked parcel's latest status, asked of the courier when its hook may not have come; Shiprocket's only. */
  track: (provider: CourierProvider, providerRefs: readonly string[], signal?: AbortSignal) => Promise<TrackingEvent[]>
  /** Each sent order's tracking number once it has one, then its status; Shipping Xpress's only. */
  follow: (provider: CourierProvider, parcels: readonly SentParcel[], signal?: AbortSignal) => Promise<Followed>
  /** Whether the kept login still works, for a courier with no rate to ask for; Shipping Xpress's only. */
  ping: (provider: CourierProvider, signal?: AbortSignal) => Promise<LoginCheck>
  /** The booked parcels whose cash on delivery the courier has paid out to the store; Shiprocket's only. */
  remitted: (provider: CourierProvider, providerRefs: readonly string[], signal?: AbortSignal) => Promise<string[]>
  /** Asks the courier to collect a booked parcel from where it left. */
  pickup: (provider: CourierProvider, shipment: { providerRef: string; from: LabelAddress }, signal?: AbortSignal) => Promise<PickupBooked>
  /** A tracking hook's events, or null when the account has no secret or the hook doesn't prove it was signed with it. */
  readHook: (account: CourierAccountKind, hook: CourierHook) => Promise<TrackingEvent[] | null>
}

/** The courier's login or key was refused: the store's account needs fixing, not the parcel. */
export class CourierRejected extends Error {
  override name = 'CourierRejected'
}

/** No answer in time, throttled, or the courier failed itself. */
export class CourierUnavailable extends Error {
  override name = 'CourierUnavailable'
}

/** Bought at the courier, then a later step failed: its id is what support needs to cancel it there. */
export class CourierBoughtUnfinished extends CourierUnavailable {
  override name = 'CourierBoughtUnfinished'
  constructor(message: string, readonly providerRef: string) {
    super(message)
  }
}

export const courierTimeoutMs = 6_000
/** A whole booking's calls together, which run inside the shipment's transaction (FIRST-RELEASE §19 `bookLabel`). */
export const bookingDeadlineMs = 20_000
/** A label file's cap: a courier's PDF is tens of kilobytes. */
export const maxLabelBytes = 2 * 1024 * 1024

/** A store's couriers: the accounts it goes through (its own Shiprocket login once connected, #1489), and a gateway quoting through them. */
export interface StoreCouriers {
  accounts: ReadonlySet<CourierAccountKind>
  /** The accounts a merchant can connect itself: Shiprocket's and Shipping Xpress's. */
  connectable: ReadonlySet<CourierAccountKind>
  gateway: CourierGateway
}

/** Whether a login works at the courier, asked before it is kept. */
export type LoginCheck = 'ok' | 'rejected' | 'unavailable'

export interface CourierDirectory {
  forStore: (storeId: string) => Promise<StoreCouriers>
  /** Shipping Xpress's API token arrives as the password, with no email. */
  check: (provider: CourierProvider, login: { email: string; password: string }, signal?: AbortSignal) => Promise<LoginCheck>
}
