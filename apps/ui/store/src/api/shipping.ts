import { z } from 'zod'
import { query } from './client'

// Settings › Shipping (SetOps "shipping", FIRST-RELEASE §15; apps/api/src/apis/store/shipping.ts, #305). Amounts are
// minor units of `currency`.

export const courierStatuses = ['pricing', 'standby', 'failed', 'off'] as const
const courierSchema = z.object({
  provider: z.string(),
  status: z.enum(courierStatuses),
  offered: z.boolean(),
  accountEmail: z.string().nullable(),
  accountChannelId: z.string().nullable(),
  pickupMode: z.enum(['scheduled', 'on_request']),
  labelSize: z.string(),
  trackingEmails: z.boolean(),
  lastTestedAt: z.string().nullable(),
  lastTestResult: z.string().nullable(),
})
export type Courier = z.infer<typeof courierSchema>

/** Sent orders only: no checkout rate, label or pickup from here (THIRD-PARTY-ACCESS §3.2). */
export const takesOrdersOnly = (provider: string): boolean => provider === 'shippingxpress'

export const dispatchTimes = ['placed', 'ready'] as const

const settingsSchema = z.object({
  revision: z.number().int(),
  savedAt: z.string().nullable(),
  currency: z.string(),
  courierRate: z.boolean(),
  flatRate: z.boolean(),
  flatAmount: z.string().nullable(),
  pickup: z.boolean(),
  pickupHours: z.string().nullable(),
  pickupAddress: z.string().nullable(),
  freeMode: z.enum(['never', 'always', 'over']),
  freeThresholdAmount: z.string().nullable(),
  areaMode: z.enum(['everywhere', 'list']),
  areaFileName: z.string().nullable(),
  areaCount: z.number().int(),
  areaSample: z.array(z.string()),
  ownDelivery: z.boolean(),
  dispatchWhen: z.enum(dispatchTimes),
  offerMinutes: z.number().int(),
  labelSizes: z.array(z.string()),
  couriers: z.array(courierSchema),
})
export type ShippingSettings = z.infer<typeof settingsSchema>

const fields =
  'revision savedAt currency courierRate flatRate flatAmount pickup pickupHours pickupAddress freeMode freeThresholdAmount areaMode areaFileName areaCount areaSample ownDelivery dispatchWhen offerMinutes labelSizes couriers { provider status offered accountEmail accountChannelId pickupMode labelSize trackingEmails lastTestedAt lastTestResult }'

export const loadShipping = async (): Promise<ShippingSettings> => (await query(`{ shippingSettings { ${fields} } }`, z.object({ shippingSettings: settingsSchema }))).shippingSettings

export interface ShippingInput {
  courierRate: boolean
  flatRate: boolean
  flatAmount: string | null
  pickup: boolean
  pickupHours: string | null
  freeMode: ShippingSettings['freeMode']
  freeThresholdAmount: string | null
  areaMode: ShippingSettings['areaMode']
  /** Left out, the saved own-delivery settings stay (DELIVERY.md §2). */
  ownDelivery?: boolean
  dispatchWhen?: ShippingSettings['dispatchWhen']
  offerMinutes?: number
}

/** Saved over `revision` (STALE when someone saved since); answers the new revision. */
export const saveShipping = async (revision: number, input: ShippingInput): Promise<number> =>
  (await query('mutation S($r: Int!, $i: ShippingInput!) { saveShipping(revision: $r, input: $i) }', z.object({ saveShipping: z.number().int() }), { r: revision, i: input })).saveShipping

/** The codes read from the merchant's file, replacing the list; answers how many were kept. */
export const replaceDeliveryArea = async (fileName: string, codes: readonly string[]): Promise<number> =>
  (await query('mutation A($f: String!, $c: [String!]!) { replaceDeliveryArea(fileName: $f, codes: $c) }', z.object({ replaceDeliveryArea: z.number().int() }), { f: fileName, c: codes })).replaceDeliveryArea

/** Shiprocket's API user as typed in the form; the password is sent once and never read back (#1489). Shipping Xpress has only its API token, as the password. */
export interface CourierLogin {
  email: string | null
  password: string
  webhookToken: string | null
  /** Shiprocket's sales channel its booked orders land in; null for its default channel. */
  channelId: string | null
}

/** Answers its status: pricing when no other courier prices orders, otherwise standby (or what it was, if connected). */
export const connectCourier = async (provider: string, login?: CourierLogin): Promise<Courier['status']> =>
  (
    await query(
      'mutation C($p: String!, $e: String, $w: String, $t: String, $c: String) { connectCourier(provider: $p, email: $e, password: $w, webhookToken: $t, channelId: $c) }',
      z.object({ connectCourier: z.enum(courierStatuses) }),
      { p: provider, e: login?.email ?? null, w: login?.password ?? null, t: login?.webhookToken ?? null, c: login?.channelId ?? null },
    )
  ).connectCourier

export const useCourierForPricing = async (provider: string): Promise<void> => {
  await query('mutation U($p: String!) { useCourierForPricing(provider: $p) }', z.object({ useCourierForPricing: z.boolean() }), { p: provider })
}

/** Answers the courier that prices orders now, if one took over. */
export const disconnectCourier = async (provider: string): Promise<string | null> =>
  (await query('mutation D($p: String!) { disconnectCourier(provider: $p) }', z.object({ disconnectCourier: z.string().nullable() }), { p: provider })).disconnectCourier

export const saveCourierOptions = async (provider: string, input: { pickupMode: Courier['pickupMode']; labelSize: string; trackingEmails: boolean }): Promise<void> => {
  await query('mutation O($p: String!, $i: CourierOptionsInput!) { saveCourierOptions(provider: $p, input: $i) }', z.object({ saveCourierOptions: z.boolean() }), { p: provider, i: input })
}

const testSchema = z.object({ provider: z.string(), result: z.enum(['ok', 'rejected', 'unavailable', 'unserved']), ms: z.number().int() })
export type CourierTest = z.infer<typeof testSchema>

export const testCouriers = async (): Promise<CourierTest[]> =>
  (await query('mutation { testCouriers { provider result ms } }', z.object({ testCouriers: z.array(testSchema) }))).testCouriers
