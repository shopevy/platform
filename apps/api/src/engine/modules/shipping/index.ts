import type postgres from 'postgres'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import { isCountry } from '#core/countries'
import { failureCode, logEvent } from '#core/log'
import type { SecretBox } from '#auth/secretBox'
import { accountKindOf, CourierRejected, couriersFor, ordersOnly, type CourierDirectory, type CourierProvider, type Parcel, type StoreCouriers } from '#core/couriers'
import { isUuid } from '#core/ids'
import { isCurrency, type Money } from '#core/money'
import type { TenantContext } from '#core/tenancy'
import { deleteCourierAccount, saveCourierAccount, selectCourierAccounts, selectSealedCourierAccounts, type CourierAccountRow } from '#db/scoped/courierAccounts'
import { selectRates } from '#db/scoped/rates'
import { moneyIn } from '#engine/modules/markets/index'
import { selectStoreEntitlement } from '#db/scoped/entitlements'
import { serialise, withScope, withSystemScope, type ScopedSql } from '#db/scoped/index'
import {
  courierRateOff,
  postalCodeListed,
  recordCourierTest,
  replacePostalCodes,
  saveCourier,
  saveShippingRow,
  selectCouriers,
  selectDeliveringWarehouse,
  selectMarketDelivery,
  selectOwnDeliveryParts,
  selectParcelVersions,
  selectQuoteCouriers,
  selectQuoteSettings,
  selectShipping,
  type CourierRow,
  type ShippingStoreRow,
} from '#db/scoped/shipping'
import { cleanOwnDelivery, cleanShipping, defaultWeightGrams, deliveryOptions, labelSizesFor, maxPostalCodes, normalisePostal, type DeliveryOption, type ShippingInput, type ShippingRefusal } from './rules'

export { defaultWeightGrams } from './rules'
export type { DeliveryOption, ShippingInput, ShippingRefusal } from './rules'

/** What turning own delivery on still needs (DELIVERY §2), named in `OWN_DELIVERY_NOT_READY`. */
export type OwnDeliveryMissing = 'plan' | 'rider' | 'warehouse'

// Settings › Shipping (SetOps) and what delivery costs a cart (SAPI 23, #305; DATA-MODEL §7.2): couriers on the
// store's own accounts (THIRD-PARTY-ACCESS §4, #1489). Carts (SAPI 9) price delivery with `quote`.

export const shippingAudit = {
  saved: 'shipping.saved',
  areaReplaced: 'shipping.area_replaced',
  courierConnected: 'courier.connected',
  courierDisconnected: 'courier.disconnected',
  courierPricing: 'courier.pricing_changed',
  courierOptions: 'courier.options_saved',
  couriersTested: 'courier.tested',
} as const

export type ShippingResult<T> = { ok: true; value: T } | { ok: false; reason: ShippingRefusal; missing?: OwnDeliveryMissing[] }

class Refused extends Error {
  constructor(
    readonly reason: ShippingRefusal,
    readonly missing?: OwnDeliveryMissing[],
  ) {
    super(reason)
  }
}

export interface ShippingDeps {
  sql: postgres.Sql
  context: TenantContext
  actor: { id: string; partnerId: string }
  activity: ActivityLog
  facts: RequestFacts
  now: () => Date
  /** The store's couriers; null where none can be reached. */
  couriers: StoreCouriers | null
  /** What connecting a login needs: the courier's check of it, and the key that seals it. Left out where a store can't connect (a cart's quote). */
  login?: { check: CourierDirectory['check']; secrets: SecretBox | null } | null
}

/** A merchant's Shiprocket API user, as typed in the form (#1489); Shipping Xpress's API token comes as the password alone. */
export interface CourierLogin {
  email: string
  password: string
  /** The token the merchant set on its Shiprocket webhook, so tracking reaches this store; optional. */
  webhookToken?: string | null | undefined
  /** Shiprocket's sales channel id for booked orders; optional. */
  channelId?: string | null | undefined
}

export type CourierStatus = 'pricing' | 'standby' | 'failed' | 'off'

export interface CourierView {
  provider: CourierProvider
  status: CourierStatus
  /** Whether the store can connect the account it goes through; one it can't is the platform's to set up. */
  offered: boolean
  /** The email of the store's own login, for the connected card; never the password. */
  accountEmail: string | null
  accountChannelId: string | null
  pickupMode: CourierRow['pickup_mode']
  labelSize: CourierRow['label_size']
  trackingEmails: boolean
  lastTestedAt: Date | null
  lastTestResult: CourierRow['last_test_result']
}

export interface ShippingSettings {
  revision: number
  savedAt: Date | null
  currency: string
  courierRate: boolean
  flatRate: boolean
  flatAmount: string | null
  pickup: boolean
  pickupHours: string | null
  /** What collection in person shows at checkout: the store's street and city (Store info). */
  pickupAddress: string | null
  freeMode: 'never' | 'always' | 'over'
  freeThresholdAmount: string | null
  areaMode: 'everywhere' | 'list'
  areaFileName: string | null
  areaCount: number
  areaSample: string[]
  ownDelivery: boolean
  dispatchWhen: 'placed' | 'ready'
  offerMinutes: number
  labelSizes: readonly CourierRow['label_size'][]
  couriers: CourierView[]
}

export interface QuoteRequest {
  lines: readonly { versionId: string; quantity: number }[]
  shipTo: { country: string; region: string | null; postal: string | null; latitude?: number | null; longitude?: number | null }
  /** The goods' value after discounts, in the cart's currency: the free-delivery threshold reads it. */
  subtotal: Money
  /** The market the cart is in, whose own delivery charge wins when it sells in the cart's currency. */
  marketId: string | null
}

export interface DeliveryQuote {
  currency: string
  /** False when the address is outside where the store delivers: only collection in person is offered. */
  deliverable: boolean
  /** Whether the flat rate is switched on, not just kept as the courier's fallback: only then is it shown before an address (#1521). */
  flatRate: boolean
  options: DeliveryOption[]
}

const maxLines = 100
/** The shortest tracking token kept: the store's hook address is guessable, so the token is what protects it. */
const minTokenLength = 16
const testParcelGrams = 500

// A courier kept on but with no account to go through (a login lost, or one the key no longer opens) needs fixing, not quoting.
const statusOf = (row: CourierRow | undefined, held = true): CourierStatus => (!row || row.role === 'off' ? 'off' : row.last_test_result === 'rejected' || !held ? 'failed' : row.role)

/** The couriers connected with the store's own login, checked and sealed here. */
const ownLogin = (provider: CourierProvider) => provider === 'shiprocket' || provider === 'shippingxpress'

export const createShippingService = ({ sql, context, actor, activity, facts, now, couriers, login: loginCheck = null }: ShippingDeps) => {
  const { storeId } = context
  const inScope = <T>(work: (tx: ScopedSql) => Promise<T>) => withScope(sql, context, work)

  const entry = (action: string, target: { type: string; id: string; label: string }, reason: string | null): ActivityEntry => ({
    category: 'write',
    action,
    result: 'success',
    actorKind: 'person',
    actorId: actor.id,
    actorLabel: null,
    partnerId: actor.partnerId,
    storeId,
    target,
    reason,
    api: 'store',
    visibility: 'store',
    ...facts,
  })

  const run = async <T>(work: (tx: ScopedSql) => Promise<T>): Promise<ShippingResult<T>> => {
    try {
      return {
        ok: true,
        value: await inScope(async (tx) => {
          await serialise(tx, `store_shipping:${storeId}`)
          return work(tx)
        }),
      }
    } catch (error) {
      if (error instanceof Refused) return { ok: false, reason: error.reason, ...(error.missing ? { missing: error.missing } : {}) }
      throw error
    }
  }

  const loadStore = async (tx: ScopedSql): Promise<ShippingStoreRow & { pricing_currency: string }> => {
    const row = await selectShipping(tx, storeId)
    if (!row?.pricing_currency) throw new Refused('NOT_FOUND')
    return { ...row, pricing_currency: row.pricing_currency }
  }

  const viewOf = (row: ShippingStoreRow & { pricing_currency: string }, rows: CourierRow[], accounts: CourierAccountRow[]): ShippingSettings => {
    const s = row.shipping
    return {
      revision: s?.revision ?? 0,
      savedAt: s?.saved_at ? new Date(s.saved_at) : null,
      currency: s?.currency ?? row.pricing_currency,
      courierRate: s?.courier_enabled ?? false,
      flatRate: s?.flat_enabled ?? false,
      flatAmount: s?.flat_amount ?? null,
      pickup: s?.pickup_enabled ?? false,
      pickupHours: s?.pickup_hours ?? null,
      pickupAddress: [row.street, row.city].filter(Boolean).join(', ') || null,
      freeMode: s?.free_mode ?? 'never',
      freeThresholdAmount: s?.free_threshold_amount ?? null,
      areaMode: s?.area_mode ?? 'everywhere',
      areaFileName: s?.area_file_name ?? null,
      areaCount: row.area_count,
      areaSample: row.area_sample,
      ownDelivery: s?.own_delivery_enabled ?? false,
      dispatchWhen: s?.dispatch_when ?? 'ready',
      offerMinutes: s?.offer_minutes ?? 5,
      labelSizes: labelSizesFor(row.country),
      couriers: couriersFor(row.country).map((provider) => {
        const found = rows.find((r) => r.provider === provider)
        return {
          provider,
          status: statusOf(found, couriers?.accounts.has(accountKindOf(provider)) ?? false),
          offered: (couriers?.connectable.has(accountKindOf(provider)) && (!ownLogin(provider) || loginCheck?.secrets != null)) ?? false,
          accountEmail: accounts.find((a) => a.provider === provider)?.email ?? null,
          accountChannelId: accounts.find((a) => a.provider === provider)?.channel_id ?? null,
          pickupMode: found?.pickup_mode ?? 'scheduled',
          labelSize: found?.label_size ?? labelSizesFor(row.country)[0] ?? 'a6',
          trackingEmails: found?.tracking_emails ?? true,
          lastTestedAt: found?.last_tested_at ?? null,
          lastTestResult: found?.last_test_result ?? null,
        }
      }),
    }
  }

  const settings = () => inScope(async (tx) => viewOf(await loadStore(tx), await selectCouriers(tx, storeId), await selectCourierAccounts(tx, storeId)))

  const save = (revision: number, input: ShippingInput) =>
    run(async (tx) => {
      const store = await loadStore(tx)
      const cleaned = cleanShipping(input, store.pricing_currency)
      if (typeof cleaned === 'string') throw new Refused(cleaned)
      if (cleaned.courierEnabled) {
        if (!store.postal) throw new Refused('NO_ADDRESS')
        if (!(await selectCouriers(tx, storeId)).some((c) => c.role === 'pricing')) throw new Refused('NO_COURIER')
      }
      if (cleaned.areaMode === 'list' && store.area_count === 0) throw new Refused('NO_AREA_LIST')
      const own = cleanOwnDelivery(input, {
        ownDeliveryEnabled: store.shipping?.own_delivery_enabled ?? false,
        dispatchWhen: store.shipping?.dispatch_when ?? 'ready',
        offerMinutes: store.shipping?.offer_minutes ?? 5,
      })
      if (own === 'INVALID_INPUT') throw new Refused(own)
      // Only turning it on is refused (decided on #841): checkout itself stops offering it when a part lapses.
      if (own.ownDeliveryEnabled && !store.shipping?.own_delivery_enabled) {
        const parts = await selectOwnDeliveryParts(tx, storeId)
        const missing: OwnDeliveryMissing[] = []
        if ((await selectStoreEntitlement(tx, storeId, 'own_delivery', now())).enabled !== true) missing.push('plan')
        if (parts.riders === 0) missing.push('rider')
        if (parts.warehouses === 0) missing.push('warehouse')
        if (missing.length > 0) throw new Refused('OWN_DELIVERY_NOT_READY', missing)
      }
      if (!(await saveShippingRow(tx, storeId, revision, { ...cleaned, ...own, currency: store.pricing_currency }, now()))) throw new Refused('STALE')
      const methods = [cleaned.courierEnabled && 'courier', cleaned.flatEnabled && 'flat', cleaned.pickupEnabled && 'pickup', own.ownDeliveryEnabled && 'own_delivery'].filter(Boolean).join(', ')
      await activity.record(tx, entry(shippingAudit.saved, { type: 'store', id: storeId, label: 'Shipping' }, `${methods}; free ${cleaned.freeMode}; ${cleaned.areaMode}`))
      return revision + 1
    })

  /** "Upload list": the postcodes the store delivers to, replacing the list; codes not in the store's own country's form are refused. */
  const replaceArea = (fileName: string, codes: readonly string[]) =>
    run(async (tx) => {
      const store = await loadStore(tx)
      const name = fileName.trim()
      if (name === '' || name.length > 200 || !store.country) throw new Refused('INVALID_INPUT')
      if (codes.length > maxPostalCodes) throw new Refused('TOO_MANY')
      const read = codes.map((c) => normalisePostal(store.country ?? '', c))
      if (read.length === 0 || read.some((c) => c === null)) throw new Refused('INVALID_INPUT')
      const unique = [...new Set(read.filter((c): c is string => c !== null))]
      await replacePostalCodes(tx, storeId, unique, name, store.pricing_currency, now())
      await activity.record(tx, entry(shippingAudit.areaReplaced, { type: 'store', id: storeId, label: name }, `${unique.length} codes`))
      return unique.length
    })

  const courierOf = async (tx: ScopedSql, provider: string): Promise<{ provider: CourierProvider; rows: CourierRow[]; row: CourierRow | undefined; country: string | null }> => {
    const store = await loadStore(tx)
    const offered = couriersFor(store.country)
    const found = offered.find((p) => p === provider)
    if (!found) throw new Refused('INVALID_INPUT')
    const rows = await selectCouriers(tx, storeId)
    return { provider: found, rows, row: rows.find((r) => r.provider === found), country: store.country }
  }

  const defaultsOf = (provider: CourierProvider, country: string | null, row: CourierRow | undefined) => ({
    pickupMode: row?.pickup_mode ?? ('scheduled' as const),
    labelSize: row?.label_size ?? labelSizesFor(country)[0] ?? ('a6' as const),
    trackingEmails: row?.tracking_emails ?? true,
    position: Math.max(0, couriersFor(country).indexOf(provider)),
  })

  /** What a connect's login may hold; the password is never trimmed, since it is typed as it is, but a pasted token is. */
  const cleanLogin = (provider: CourierProvider, input: CourierLogin | null): { email: string | null; password: string; webhookToken: string | null; channelId: string | null } => {
    if (provider === 'shippingxpress') {
      const apiToken = input?.password.trim() ?? ''
      if (!/^[\x21-\x7e]{16,200}$/.test(apiToken)) throw new Refused('INVALID_INPUT')
      return { email: null, password: apiToken, webhookToken: null, channelId: null }
    }
    const email = input?.email.trim() ?? ''
    const token = input?.webhookToken?.trim() ?? ''
    const channel = input?.channelId?.trim() ?? ''
    if (!input || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || input.password === '' || input.password.length > 200 || token.length > 200 || !/^[0-9]{0,20}$/.test(channel)) throw new Refused('INVALID_INPUT')
    // The hook's address holds the store's id, which is no secret, so the token alone keeps anyone from forging its tracking.
    if (token !== '' && token.length < minTokenLength) throw new Refused('WEAK_TOKEN')
    return { email, password: input.password, webhookToken: token === '' ? null : token, channelId: channel === '' ? null : channel }
  }

  /** The tracking token already sealed for this store, read in system scope since the store's own scope never selects it. */
  const keptToken = async (): Promise<string | null> => {
    if (!loginCheck?.secrets) return null
    const row = (await withSystemScope(sql, (tx) => selectSealedCourierAccounts(tx, storeId))).find((r) => r.provider === 'shiprocket')
    const opened = row ? await loginCheck.secrets.open(row.credentials_sealed) : null
    try {
      const kept = opened ? (JSON.parse(opened) as { webhookToken?: unknown }).webhookToken : null
      return typeof kept === 'string' && kept !== '' ? kept : null
    } catch {
      return null
    }
  }

  /**
   * "Connect": Shiprocket takes the merchant's own API user and Shipping Xpress its API token, checked before anything is kept; the
   * courier then prices orders when no other courier does, otherwise it is on standby. Connecting again replaces the login.
   */
  const connect = async (provider: string, input: CourierLogin | null = null): Promise<ShippingResult<CourierRow['role']>> => {
    const first = await run((tx) => courierOf(tx, provider))
    if (!first.ok) return first
    const kind = accountKindOf(first.value.provider)
    if (!couriers?.connectable.has(kind)) return { ok: false, reason: 'COURIER_NOT_OFFERED' }
    const own = ownLogin(first.value.provider)
    if (own && !loginCheck?.secrets) return { ok: false, reason: 'COURIER_NOT_OFFERED' }
    let login: ReturnType<typeof cleanLogin> | null = null
    if (own) {
      try {
        login = cleanLogin(first.value.provider, input)
      } catch (error) {
        if (error instanceof Refused) return { ok: false, reason: error.reason }
        throw error
      }
      // A login connected again without a token keeps the one saved, so Fix never stops tracking.
      if (first.value.provider === 'shiprocket' && login.webhookToken === null) login = { ...login, webhookToken: await keptToken() }
      // Asked outside any transaction, so a slow courier never holds a connection; a refused login saves nothing.
      const checked = await loginCheck?.check(first.value.provider, { email: login.email ?? '', password: login.password }).catch((error: unknown) => {
        logEvent({ event: 'courier_login_check', api: 'store', storeId, code: failureCode(error) })
        return 'unavailable' as const
      })
      if (checked === 'rejected') return { ok: false, reason: 'LOGIN_REFUSED' }
      if (checked !== 'ok') return { ok: false, reason: 'COURIER_UNAVAILABLE' }
    }
    return run(async (tx) => {
      const c = await courierOf(tx, provider)
      if (login && loginCheck?.secrets) {
        const sealed = await loginCheck.secrets.seal(JSON.stringify({ password: login.password, webhookToken: login.webhookToken }))
        await saveCourierAccount(tx, { storeId, provider: c.provider, email: login.email, channelId: login.channelId, sealed, by: actor.id, at: now() })
      }
      if (c.row && c.row.role !== 'off') {
        if (login) await recordCourierTest(tx, storeId, c.provider, 'ok', now())
        await activity.record(tx, entry(shippingAudit.courierConnected, { type: 'courier', id: c.provider, label: c.provider }, c.row.role))
        return c.row.role
      }
      // One that quotes nothing is never the pricing courier, so it stays on standby.
      const role = ordersOnly(c.provider) || c.rows.some((r) => r.role === 'pricing') ? ('standby' as const) : ('pricing' as const)
      await saveCourier(tx, storeId, c.provider, { ...defaultsOf(c.provider, c.country, c.row), role }, now())
      if (login) await recordCourierTest(tx, storeId, c.provider, 'ok', now())
      await activity.record(tx, entry(shippingAudit.courierConnected, { type: 'courier', id: c.provider, label: c.provider }, role))
      return role
    })
  }

  /** "Use for pricing": this courier quotes checkout; the one that did goes on standby. */
  const usePricing = (provider: string) =>
    run(async (tx) => {
      const c = await courierOf(tx, provider)
      if (!c.row || c.row.role === 'off') throw new Refused('NOT_CONNECTED')
      if (ordersOnly(c.provider)) throw new Refused('INVALID_INPUT')
      if (c.row.role === 'pricing') return true as const
      for (const other of c.rows.filter((r) => r.role === 'pricing')) {
        await saveCourier(tx, storeId, other.provider, { ...defaultsOf(other.provider, c.country, other), role: 'standby' }, now())
      }
      await saveCourier(tx, storeId, c.provider, { ...defaultsOf(c.provider, c.country, c.row), role: 'pricing' }, now())
      await activity.record(tx, entry(shippingAudit.courierPricing, { type: 'courier', id: c.provider, label: c.provider }, null))
      return true as const
    })

  /**
   * "Disconnect": the next connected courier takes over pricing (SetOps), the settings kept for a reconnect. The last one
   * going switches the courier's rate off too, so checkout never offers a rate nothing can quote.
   */
  const disconnect = (provider: string) =>
    run(async (tx) => {
      const c = await courierOf(tx, provider)
      if (!c.row || c.row.role === 'off') throw new Refused('NOT_CONNECTED')
      await saveCourier(tx, storeId, c.provider, { ...defaultsOf(c.provider, c.country, c.row), role: 'off' }, now())
      await deleteCourierAccount(tx, storeId, c.provider)
      const next = c.row.role === 'pricing' ? c.rows.find((r) => r.provider !== c.provider && r.role === 'standby' && !ordersOnly(r.provider)) : undefined
      if (next) await saveCourier(tx, storeId, next.provider, { ...defaultsOf(next.provider, c.country, next), role: 'pricing' }, now())
      const last = !ordersOnly(c.provider) && !c.rows.some((r) => r.provider !== c.provider && r.role !== 'off' && !ordersOnly(r.provider))
      const switchedOff = last && (await courierRateOff(tx, storeId, now()))
      const reason = next ? `${next.provider} prices orders` : switchedOff ? 'courier rate off' : null
      await activity.record(tx, entry(shippingAudit.courierDisconnected, { type: 'courier', id: c.provider, label: c.provider }, reason))
      return next?.provider ?? null
    })

  /** "Manage": pickups, label size and tracking emails. */
  const saveOptions = (provider: string, input: { pickupMode: string; labelSize: string; trackingEmails: boolean }) =>
    run(async (tx) => {
      const c = await courierOf(tx, provider)
      if (!c.row || c.row.role === 'off') throw new Refused('NOT_CONNECTED')
      const pickupMode = input.pickupMode === 'scheduled' || input.pickupMode === 'on_request' ? input.pickupMode : null
      const labelSize = labelSizesFor(c.country).find((l) => l === input.labelSize)
      if (!pickupMode || !labelSize) throw new Refused('INVALID_INPUT')
      await saveCourier(tx, storeId, c.provider, { ...defaultsOf(c.provider, c.country, c.row), role: c.row.role, pickupMode, labelSize, trackingEmails: input.trackingEmails }, now())
      await activity.record(tx, entry(shippingAudit.courierOptions, { type: 'courier', id: c.provider, label: c.provider }, null))
      return true as const
    })

  type Outcome = 'ok' | 'rejected' | 'unavailable' | 'unserved'
  const ask = async (provider: CourierProvider, parcel: Parcel) => {
    if (!couriers?.accounts.has(accountKindOf(provider))) return { outcome: 'rejected' as Outcome, rate: null }
    try {
      if (ordersOnly(provider)) return { outcome: (await couriers.gateway.ping(provider)) as Outcome, rate: null }
      const rate = await couriers.gateway.quote(provider, parcel)
      return { outcome: (rate ? 'ok' : 'unserved') as Outcome, rate }
    } catch (error) {
      return { outcome: (error instanceof CourierRejected ? 'rejected' : 'unavailable') as Outcome, rate: null }
    }
  }

  /**
   * "Test all": each connected courier quotes a test parcel to the store's own postcode (Shipping Xpress checks its token), asked outside any transaction;
   * the answers are kept on the couriers still connected.
   */
  const test = async (): Promise<ShippingResult<{ provider: CourierProvider; result: Outcome; ms: number }[]>> => {
    let before: { country: string; postal: string; currency: string; connected: CourierRow[] }
    try {
      before = await inScope(async (tx) => {
        const store = await loadStore(tx)
        if (!store.country || !store.postal) throw new Refused('NO_ADDRESS')
        return { country: store.country, postal: store.postal, currency: store.pricing_currency, connected: (await selectCouriers(tx, storeId)).filter((r) => r.role !== 'off') }
      })
    } catch (error) {
      if (error instanceof Refused) return { ok: false, reason: error.reason }
      throw error
    }
    const parcel: Parcel = { from: { country: before.country, postal: before.postal }, to: { country: before.country, region: null, postal: before.postal }, weightGrams: testParcelGrams, value: { amount: 0n, currency: before.currency } }
    // At once: each courier is independent, so a slow one adds its own wait and no other's.
    const results = await Promise.all(
      before.connected.map(async (row) => {
        const started = Date.now()
        const { outcome } = await ask(row.provider, parcel)
        return { provider: row.provider, result: outcome, ms: Date.now() - started }
      }),
    )
    return run(async (tx) => {
      const still = (await selectCouriers(tx, storeId)).filter((r) => r.role !== 'off').map((r) => r.provider)
      for (const r of results) if (still.includes(r.provider)) await recordCourierTest(tx, storeId, r.provider, r.result, now())
      await activity.record(tx, entry(shippingAudit.couriersTested, { type: 'store', id: storeId, label: 'Delivery partners' }, results.map((r) => `${r.provider} ${r.result}`).join(', ') || null))
      return results
    })
  }

  /**
   * Own delivery for a pinned address (DELIVERY §2, decided on #841): while the plan has it and a rider is active, the
   * nearest delivering warehouse holding the cart, its fee in the cart's currency; null for today's options.
   */
  const ownDeliveryFor = async (request: QuoteRequest, currency: string): Promise<{ warehouseId: string; amount: Money } | null> => {
    const { latitude, longitude } = request.shipTo
    if (typeof latitude !== 'number' || typeof longitude !== 'number' || !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return null
    const ready = await withSystemScope(sql, async (tx) => (await selectStoreEntitlement(tx, storeId, 'own_delivery', now())).enabled === true && (await selectOwnDeliveryParts(tx, storeId)).riders > 0)
    if (!ready) return null
    return inScope(async (tx) => {
      const found = await selectDeliveringWarehouse(tx, { latitude, longitude }, request.lines.map((l) => ({ versionId: l.versionId.toLowerCase(), quantity: l.quantity })))
      if (!found) return null
      const rates = new Map([...(await selectRates(tx, [...new Set([currency, found.fee_currency])])).values()].map((r) => [r.currency, r.per_euro]))
      const amount = moneyIn({ amount: BigInt(found.fee_amount), currency: found.fee_currency }, currency, rates)
      return amount ? { warehouseId: found.warehouse_id, amount } : null
    })
  }

  /**
   * What delivery costs this cart going to this address, in the cart's currency. One parcel from the store's address
   * (decided on #305): couriers are asked outside any transaction, so a slow one never holds a connection.
   */
  const quote = async (request: QuoteRequest): Promise<ShippingResult<DeliveryQuote>> => (await inScope((tx) => quoteIn(tx, request)))()

  /** The quote's reads on the caller's transaction (#1590); its answer, given the goods' value then, is asked after it. */
  const quoteIn = async (tx: ScopedSql, request: QuoteRequest): Promise<(subtotal?: Money) => Promise<ShippingResult<DeliveryQuote>>> => {
    const country = request.shipTo.country.trim().toUpperCase()
    const currency = request.subtotal.currency
    const distinct = new Set(request.lines.map((l) => l.versionId.toLowerCase())).size === request.lines.length
    const valid =
      isCountry(country) && isCurrency(currency) && request.subtotal.amount >= 0n && request.lines.length > 0 && request.lines.length <= maxLines && distinct &&
      request.lines.every((l) => isUuid(l.versionId) && Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= 10_000) &&
      (request.marketId === null || isUuid(request.marketId)) && (request.shipTo.postal?.length ?? 0) <= 20 && (request.shipTo.region?.length ?? 0) <= 100
    if (!valid) return () => Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
    const postal = request.shipTo.postal ? normalisePostal(country, request.shipTo.postal) : null
    const [store, versions, market, rows] = await Promise.all([
      selectQuoteSettings(tx, storeId),
      selectParcelVersions(tx, storeId, request.lines.map((l) => l.versionId.toLowerCase())),
      request.marketId ? selectMarketDelivery(tx, storeId, request.marketId.toLowerCase()) : null,
      selectQuoteCouriers(tx, storeId),
    ])
    const [listed, rated] = await Promise.all([
      store?.shipping?.area_mode === 'list' && postal !== null && country === store.country ? postalCodeListed(tx, postal) : false,
      selectRates(tx, [...new Set([currency, store?.shipping?.currency ?? currency, 'INR', 'USD'])]),
    ])
    const rates = new Map([...rated.values()].map((r) => [r.currency, r.per_euro]))
    return (subtotal = request.subtotal) =>
      subtotal.currency !== currency || subtotal.amount < 0n
        ? Promise.resolve({ ok: false, reason: 'INVALID_INPUT' })
        : answerQuote({ ...request, subtotal }, country, currency, postal, { store, versions, market, listed, rates, rows })
  }

  const answerQuote = async (
    request: QuoteRequest,
    country: string,
    currency: string,
    postal: string | null,
    loaded: {
      store: Awaited<ReturnType<typeof selectQuoteSettings>>
      versions: Awaited<ReturnType<typeof selectParcelVersions>>
      market: Awaited<ReturnType<typeof selectMarketDelivery>> | null
      listed: boolean
      rates: Map<string, string>
      rows: Awaited<ReturnType<typeof selectQuoteCouriers>>
    },
  ): Promise<ShippingResult<DeliveryQuote>> => {
    const settings = loaded.store?.shipping
    if (!loaded.store || (request.marketId !== null && !loaded.market)) return { ok: false, reason: 'NOT_FOUND' }
    if (loaded.versions.length !== request.lines.length) return { ok: false, reason: 'NOT_FOUND' }
    // Never saved: nothing to offer yet, which checkout tells the shopper.
    if (!settings?.saved_at) return { ok: true, value: { currency, deliverable: false, flatRate: false, options: [] } }
    const deliverable = settings.area_mode === 'everywhere' || loaded.listed
    const weightGrams = request.lines.reduce((sum, l) => sum + (loaded.versions.find((v) => v.id === l.versionId.toLowerCase())?.weight_grams ?? defaultWeightGrams) * l.quantity, 0)
    const delivering = deliverable && settings.own_delivery_enabled ? await ownDeliveryFor(request, currency) : null
    let courier: Parameters<typeof deliveryOptions>[0]['courier'] = null
    if (!delivering && deliverable && settings.courier_enabled && loaded.store.country && loaded.store.postal && postal) {
      const parcel: Parcel = { from: { country: loaded.store.country, postal: loaded.store.postal }, to: { country, region: request.shipTo.region?.trim() || null, postal }, weightGrams, value: request.subtotal }
      const order = [...loaded.rows.filter((r) => r.role === 'pricing'), ...loaded.rows.filter((r) => r.role === 'standby' && !ordersOnly(r.provider))]
      // Asked at once and taken in the fallback order, so a courier that times out never delays the next one's rate.
      const answers = await Promise.all(order.map((row) => ask(row.provider, parcel)))
      for (const [i, row] of order.entries()) {
        const rate = answers[i]?.rate ?? null
        const amount = rate ? moneyIn(rate.amount, currency, loaded.rates) : null
        if (rate && amount) {
          courier = { provider: row.provider, amount, service: rate.service, minDays: rate.minDays, maxDays: rate.maxDays }
          break
        }
      }
    }
    const own = (amount: string | null) => (amount === null ? null : moneyIn({ amount: BigInt(amount), currency: settings.currency }, currency, loaded.rates))
    const marketFlat = loaded.market?.delivery_amount != null && loaded.market.currency === currency ? { amount: BigInt(loaded.market.delivery_amount), currency } : null
    const options = deliveryOptions({
      currency,
      settings: { courierEnabled: settings.courier_enabled, flatEnabled: settings.flat_enabled, pickupEnabled: settings.pickup_enabled, pickupHours: settings.pickup_hours, freeMode: settings.free_mode },
      deliverable,
      courier,
      flat: marketFlat ?? own(settings.flat_amount),
      threshold: own(settings.free_threshold_amount),
      subtotal: request.subtotal,
      own: delivering,
    })
    return { ok: true, value: { currency, deliverable, flatRate: settings.flat_enabled, options } }
  }

  return { settings, save, replaceArea, connect, usePricing, disconnect, saveOptions, test, quote, quoteIn }
}
