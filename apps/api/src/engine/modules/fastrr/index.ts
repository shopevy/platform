import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import type { SecretBox } from '#auth/secretBox'
import type { FastrrAccount, FastrrAddress, FastrrApi, FastrrOrder } from '#core/fastrr'
import { logEvent } from '#core/log'
import { PaymentRefused, PaymentUnavailable, type PaymentMode } from '#core/payments'
import type { TenantContext } from '#core/tenancy'
import type { CartAddress } from '#db/scoped/cart'
import { withScope, withSystemScope, type ScopedSql } from '#db/scoped/index'
import {
  deleteFastrrAccount,
  insertFastrrCheckout,
  lockFastrrCheckout,
  saveFastrrAccount,
  selectFastrrAccount,
  selectFastrrCheckout,
  selectSealedFastrrAccount,
  setFastrrContact,
  settleFastrrCheckout,
  type FastrrCheckoutRow,
} from '#db/scoped/fastrr'
import { insertPayment, lockCart, reserveLine, selectSnapshotVersions, takeOrderNumber, writeSnapshot, type SnapshotLine } from '#db/scoped/orders'
import { queueOrderUpdate } from '#db/scoped/orderUpdates'
import { markOrderPaid, markPaymentCaptured } from '#db/scoped/payments'
import { claimCode, claimUse, insertUsage } from '#db/scoped/promotions'
import { queueStoreEvent } from '#db/scoped/storeEvents'
import { createCartService } from '#engine/modules/cart/index'
import { recoverCarts } from '#engine/modules/cartReminders/index'
import { checkoutAudit, snapshotLinesOf, type CheckoutDeps } from '#engine/modules/checkout/index'
import { ensureGuestCustomer } from '#engine/modules/customers/index'
import { deliverOrder } from '#engine/modules/deliveries/index'
import { createOwnDelivery } from '#engine/modules/ownDelivery/index'

// Shiprocket Checkout (fastrr) beside the store's own checkout (THIRD-PARTY-ACCESS §3.1; PLATFORM-PROMPT §5.4): the cart
// is priced by us and frozen when the shopper opens Fastrr; Fastrr's paid order, read back over its signed API, places it.

/** The outbox kind that reads a Fastrr order back and places it (jobs/queues/deliverers/fastrrOrder.ts). */
export const fastrrOrderKind = 'fastrr.order'

export const fastrrAudit = {
  turnedOn: 'payment_method.turned_on',
  turnedOff: 'payment_method.turned_off',
  refused: 'fastrr.order_refused',
  amountMismatch: 'payment.amount_mismatch',
  oversold: 'order.oversold',
} as const

/** A cart Fastrr may take: tax already in the prices, no gift card, nothing Fastrr can't confirm. */
export type FastrrRefusal = 'NOT_CONNECTED' | 'NOT_READY' | 'METHOD_UNAVAILABLE' | 'AGE_CONFIRMATION_REQUIRED' | 'PAYMENT_UNAVAILABLE' | 'NOT_FOUND'
export type FastrrResult<T> = { ok: true; value: T } | { ok: false; reason: FastrrRefusal }

const accountOf = async (secrets: SecretBox | null, row: { credentials_sealed: string } | null): Promise<FastrrAccount | null> => {
  const opened = row && secrets ? await secrets.open(row.credentials_sealed) : null
  const keys = opened ? z.object({ apiKey: z.string(), secretKey: z.string() }).safeParse(JSON.parse(opened)) : null
  return keys?.success ? keys.data : null
}

// ---- Settings › Payment setup ----

export type FastrrSetupRefusal = 'NOT_AVAILABLE' | 'INVALID_KEYS' | 'KEYS_REFUSED' | 'PROVIDER_UNAVAILABLE' | 'SUPPORT_SESSION' | 'NOT_FOUND'

export interface FastrrSetupView {
  keyHint: string
  connectedAt: string
  /** Paste into Fastrr's webhook settings, for its order events. */
  webhookUrl: string
}

const keysInput = z.strictObject({ apiKey: z.string().trim().min(8).max(200), secretKey: z.string().trim().min(8).max(200) })

export const createFastrrSetup = (deps: {
  sql: postgres.Sql
  context: TenantContext
  actor: { id: string; partnerId: string }
  activity: ActivityLog
  facts: RequestFacts
  now: () => Date
  secrets: SecretBox | null
  api: FastrrApi | null
  webhookUrl: (storeId: string) => string
}) => {
  const { sql, context, actor, activity, facts, now } = deps
  const { storeId } = context
  const entry = (action: string, reason: string | null): ActivityEntry => ({
    category: 'write',
    action,
    result: 'success',
    actorKind: 'person',
    actorId: actor.id,
    actorLabel: null,
    partnerId: actor.partnerId,
    storeId,
    target: { type: 'payment_method', id: 'fastrr', label: 'Shiprocket Checkout' },
    reason,
    api: 'store',
    visibility: 'store',
    ...facts,
  })

  const view = async (): Promise<FastrrSetupView | null> => {
    const row = await withScope(sql, context, (tx) => selectFastrrAccount(tx, storeId))
    return row ? { keyHint: row.key_hint, connectedAt: new Date(row.connected_at).toISOString(), webhookUrl: deps.webhookUrl(storeId) } : null
  }

  /** Checked with Fastrr before anything is saved; connecting again replaces the keys. */
  const connect = async (input: { apiKey: string; secretKey: string }): Promise<{ ok: true; value: true } | { ok: false; reason: FastrrSetupRefusal }> => {
    if (context.caller.kind === 'support') return { ok: false, reason: 'SUPPORT_SESSION' }
    if (!deps.api || !deps.secrets) return { ok: false, reason: 'NOT_AVAILABLE' }
    const keys = keysInput.safeParse(input)
    if (!keys.success) return { ok: false, reason: 'INVALID_KEYS' }
    try {
      await deps.api.verify(keys.data)
    } catch (error) {
      if (error instanceof PaymentRefused) return { ok: false, reason: 'KEYS_REFUSED' }
      if (error instanceof PaymentUnavailable) return { ok: false, reason: 'PROVIDER_UNAVAILABLE' }
      throw error
    }
    const sealed = await deps.secrets.seal(JSON.stringify(keys.data))
    await withScope(sql, context, async (tx) => {
      await saveFastrrAccount(tx, { storeId, mode: 'live', keyHint: keys.data.apiKey.slice(-4), sealed, by: actor.id, at: now() })
      await activity.record(tx, entry(fastrrAudit.turnedOn, null))
    })
    return { ok: true, value: true }
  }

  /** Shoppers stop seeing it; an order opened before can't be read back after, and stays in Fastrr's dashboard. */
  const disconnect = async (): Promise<{ ok: true; value: true } | { ok: false; reason: FastrrSetupRefusal }> => {
    if (context.caller.kind === 'support') return { ok: false, reason: 'SUPPORT_SESSION' }
    const gone = await withScope(sql, context, async (tx) => {
      if (!(await deleteFastrrAccount(tx, storeId))) return false
      await activity.record(tx, entry(fastrrAudit.turnedOff, null))
      return true
    })
    return gone ? { ok: true, value: true } : { ok: false, reason: 'NOT_FOUND' }
  }

  return { view, connect, disconnect }
}

// ---- The shopper opens Fastrr ----

const money = z.string().regex(/^-?\d+$/)
const frozenSchema = z.object({
  currency: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  lines: z.array(z.object({ versionId: z.string(), quantity: z.number().int().positive() }).loose()),
  rows: z.unknown(),
  discounts: z.array(z.object({ offerId: z.string(), codeId: z.string().nullable(), name: z.string(), amount: money, perCustomerLimit: z.number().nullable() })),
  lineDiscount: money,
  subtotal: money,
  tax: z.object({ amount: money, inclusive: z.boolean() }),
  ageConfirmed: z.boolean(),
})
type Frozen = z.infer<typeof frozenSchema>

const toJson = (lines: SnapshotLine[]): postgres.JSONValue => JSON.parse(JSON.stringify(lines, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as postgres.JSONValue

const fromJson = (rows: unknown): SnapshotLine[] => {
  const amounts = ['unitAmount', 'discountAmount', 'taxAmount', 'lineTotalAmount', 'unitExtrasAmount', 'lineExtrasAmount'] as const
  const list = z.array(z.record(z.string(), z.unknown())).parse(rows)
  return list.map((r) => {
    const line = { ...r } as Record<string, unknown>
    for (const k of amounts) line[k] = BigInt(z.string().parse(r[k]))
    return line as unknown as SnapshotLine
  })
}

export interface FastrrStart {
  token: string
}

export const startFastrr = async (
  deps: CheckoutDeps & { api: FastrrApi | null; redirectUrl: (orderId: string) => string },
  input: { ageConfirmed: boolean; mobileApp: boolean },
): Promise<FastrrResult<FastrrStart>> => {
  const { sql, context, now } = deps
  const { storeId } = context
  const sealed = await withSystemScope(sql, (tx) => selectSealedFastrrAccount(tx, storeId))
  const account = deps.api ? await accountOf(deps.secrets, sealed) : null
  if (!deps.api || !account) return { ok: false, reason: 'NOT_CONNECTED' }
  // Fastrr has only live keys, which never take a preview's test order (storefront PREVIEW §5 step 6).
  if (deps.mode === 'test') return { ok: false, reason: 'NOT_CONNECTED' }
  const cart = await createCartService({ ...deps, allowNewCart: async () => false }).cart()
  if (!cart || cart.lines.length === 0) return { ok: false, reason: 'NOT_FOUND' }
  // Fastrr takes rupees only: a cart in another market's currency uses the store's own checkout.
  if (cart.currency !== 'INR') return { ok: false, reason: 'METHOD_UNAVAILABLE' }
  if (cart.lines.some((l) => l.problem !== null && l.problem !== undefined)) return { ok: false, reason: 'NOT_READY' }
  if (cart.needsAgeConfirmation && !input.ageConfirmed) return { ok: false, reason: 'AGE_CONFIRMATION_REQUIRED' }
  const lineDiscount = cart.lines.reduce((s, l) => s + (l.discount?.amount ?? 0n), 0n)
  // Fastrr prices what it's sent and adds only its own delivery: a tax added on top, a gift card, or an offer on delivery
  // can't be carried, so those carts use the store's own checkout.
  const taxAdded = cart.tax !== null && !cart.tax.inclusive && cart.tax.amount.amount > 0n
  if (taxAdded || cart.giftCard !== null || cart.discount.amount !== lineDiscount) return { ok: false, reason: 'METHOD_UNAVAILABLE' }
  const versions = new Map((await withSystemScope(sql, (tx) => selectSnapshotVersions(tx, storeId, cart.lines.map((l) => l.versionId)))).map((v) => [v.id, v]))
  const rows = snapshotLinesOf(cart, versions, new Map())
  if (!rows) return { ok: false, reason: 'NOT_READY' }
  // Fastrr takes a price per unit: a customisation's once-per-line extra has nowhere to go.
  if (rows.some((r) => r.lineExtrasAmount > 0n)) return { ok: false, reason: 'METHOD_UNAVAILABLE' }
  let started
  try {
    started = await deps.api.start(account, {
      items: rows.map((r) => ({ variantId: r.versionId, quantity: r.quantity, unitAmount: r.unitAmount + r.unitExtrasAmount, name: r.versionName ? `${r.name} · ${r.versionName}` : r.name, imageUrl: null })),
      discount: lineDiscount > 0n ? { label: cart.discounts.map((d) => d.code ?? d.name).join(', ').slice(0, 60), amount: lineDiscount } : null,
      cartId: cart.id,
      mobileApp: input.mobileApp,
      redirectUrl: deps.redirectUrl(cart.id),
    })
  } catch (error) {
    if (error instanceof PaymentUnavailable) return { ok: false, reason: 'PAYMENT_UNAVAILABLE' }
    if (!(error instanceof PaymentRefused)) throw error
    logEvent({ event: 'payment_refused', api: 'shop', storeId, code: 'fastrr' })
    return { ok: false, reason: 'NOT_CONNECTED' }
  }
  const frozen: Frozen = {
    currency: cart.currency,
    email: cart.email,
    phone: cart.phone,
    lines: rows.map((r) => ({ versionId: r.versionId, quantity: r.quantity })),
    rows: toJson(rows),
    discounts: cart.discounts.map((d) => ({ offerId: d.offerId, codeId: d.codeId, name: d.name, amount: d.amount.amount.toString(), perCustomerLimit: d.perCustomerLimit })),
    lineDiscount: lineDiscount.toString(),
    subtotal: cart.subtotal.amount.toString(),
    tax: { amount: (cart.tax?.amount.amount ?? 0n).toString(), inclusive: cart.tax?.inclusive ?? true },
    ageConfirmed: input.ageConfirmed,
  }
  const customerId = context.caller.kind === 'shopper' ? context.caller.customerId : null
  await withSystemScope(sql, (tx) =>
    insertFastrrCheckout(tx, { storeId, fastrrOrderId: started.fastrrOrderId, orderId: cart.id, mode: deps.mode, customerId, snapshot: frozen as unknown as postgres.JSONValue, at: now() }),
  )
  return { ok: true, value: { token: started.token } }
}

// ---- Fastrr's order places ours ----

export interface FastrrPlaceDeps {
  sql: postgres.Sql
  activity: ActivityLog
  secrets: SecretBox | null
  api: FastrrApi
  now: () => Date
}

/** placed now; already settled; Fastrr's order isn't paid or final yet; or refused and logged for the merchant. */
export type FastrrPlaced = 'placed' | 'already' | 'waiting' | 'refused' | 'unknown'

const addressOf = (a: FastrrAddress | null): CartAddress | null => (a ? { ...a } : null)

const sameItems = (frozen: Frozen, order: FastrrOrder): boolean => {
  const count = (items: readonly { id: string; quantity: number }[]) => {
    const m = new Map<string, number>()
    for (const i of items) m.set(i.id, (m.get(i.id) ?? 0) + i.quantity)
    return m
  }
  const ours = count(frozen.lines.map((l) => ({ id: l.versionId, quantity: l.quantity })))
  const theirs = count(order.items.map((i) => ({ id: i.variantId, quantity: i.quantity })))
  return ours.size === theirs.size && [...ours].every(([id, q]) => theirs.get(id) === q)
}

const providerEntry = (c: FastrrCheckoutRow, action: string, target: { type: string; id: string; label: string }, reason: string | null, result: 'success' | 'failed' = 'success'): ActivityEntry => ({
  category: 'system',
  action,
  result,
  actorKind: 'provider',
  actorId: 'fastrr',
  actorLabel: 'Shiprocket Checkout',
  partnerId: c.partner_id,
  storeId: c.store_id,
  target,
  reason,
  api: 'system',
  visibility: 'store',
  requestId: null,
  ip: null,
  userAgent: null,
})

/** Reads Fastrr's order back and, once it is paid or cash on delivery, places the cart it was opened for, once. */
export const placeFromFastrr = async (deps: FastrrPlaceDeps, storeId: string, fastrrOrderId: string): Promise<FastrrPlaced> => {
  const { sql, activity, now } = deps
  const [checkout, sealed] = await withSystemScope(sql, async (tx) => [await selectFastrrCheckout(tx, storeId, fastrrOrderId), await selectSealedFastrrAccount(tx, storeId)] as const)
  if (!checkout) return 'unknown'
  if (checkout.state !== 'open') return 'already'
  const account = await accountOf(deps.secrets, sealed)
  // Disconnected since it was opened: nothing can read the order, which the merchant finds in Fastrr's own dashboard.
  if (!account) return 'unknown'
  const order = await deps.api.order(account, fastrrOrderId)
  if (order.status !== 'SUCCESS') return 'waiting'
  const frozen = frozenSchema.parse(checkout.snapshot)
  const live = checkout.mode === 'live'
  const orderTarget = (label: string) => ({ type: 'order', id: checkout.order_id, label })

  return withSystemScope(sql, async (tx): Promise<FastrrPlaced> => {
    const held = await lockFastrrCheckout(tx, storeId, fastrrOrderId)
    if (held?.state !== 'open') return 'already'
    const at = now()
    const refuse = async (refusal: 'items_changed' | 'cart_gone') => {
      await settleFastrrCheckout(tx, storeId, fastrrOrderId, { state: 'refused', refusal }, at)
      await activity.record(tx, providerEntry(checkout, fastrrAudit.refused, { type: 'fastrr_order', id: fastrrOrderId, label: fastrrOrderId }, refusal, 'failed'))
      return 'refused' as const
    }
    if (!sameItems(frozen, order)) return refuse('items_changed')
    // Placed through the store's own checkout or let go since: Fastrr's order stays in Fastrr for the merchant.
    if (!(await lockCart(tx, storeId, checkout.order_id))) return refuse('cart_gone')

    const cod = order.paymentType === 'cod'
    const shippingAddress = addressOf(order.shippingAddress)
    await setFastrrContact(tx, storeId, checkout.order_id, { email: order.email ?? frozen.email, phone: order.phone ?? frozen.phone, shippingAddress, billingAddress: addressOf(order.billingAddress) })

    const rows = fromJson(frozen.rows)
    // Held as placed: Fastrr has already taken the money or the shopper's promise to pay, so a line short is logged, not refused.
    let short = false
    const versions = new Map((await selectSnapshotVersions(tx, storeId, rows.map((r) => r.versionId))).map((v) => [v.id, v]))
    if (live) {
      for (const r of [...rows].sort((a, b) => a.versionId.localeCompare(b.versionId))) {
        if (!versions.get(r.versionId)?.track_stock) continue
        const got = await reserveLine(tx, storeId, r.versionId, r.quantity, true)
        r.reservedWarehouseId = got?.warehouseId ?? null
        short ||= got?.short ?? true
      }
      for (const d of [...frozen.discounts].sort((a, b) => a.offerId.localeCompare(b.offerId))) {
        await claimUse(tx, storeId, d.offerId, at)
        if (d.codeId) await claimCode(tx, storeId, d.codeId, at)
        await insertUsage(tx, { promotionId: d.offerId, codeId: d.codeId, storeId, orderId: checkout.order_id, customerId: checkout.customer_id, email: order.email ?? frozen.email, amount: BigInt(d.amount), currency: frozen.currency })
      }
    }

    const subtotal = BigInt(frozen.subtotal)
    const lineDiscount = BigInt(frozen.lineDiscount)
    const shipping = order.shipping + order.codCharges
    const expected = subtotal - lineDiscount - order.fastrrDiscount + shipping
    const number = await takeOrderNumber(tx, storeId)
    const fastrrLabel = order.couponCodes.join(', ').slice(0, 120) || 'Shiprocket Checkout'
    await writeSnapshot(tx, storeId, {
      orderId: checkout.order_id,
      number,
      ageConfirmedAt: frozen.ageConfirmed ? at : null,
      lines: rows,
      parts: [...new Map(rows.map((l) => [l.sellerId ?? 'store', l])).values()].map((l) => ({ sellerId: l.sellerId, shippingMode: l.sellerId ? (versions.get(l.versionId)?.shipping_mode ?? 'to-store') : 'store' })),
      shipping: shipping > 0n ? { amount: shipping, label: order.shippingPlan } : null,
      shippingOption: 'courier',
      deliveryWarehouseId: null,
      tax: { amount: BigInt(frozen.tax.amount), inclusive: frozen.tax.inclusive },
      discounts: [
        ...frozen.discounts.map((d) => ({ promotionId: d.offerId, codeId: d.codeId, label: d.name, amount: BigInt(d.amount) })),
        ...(order.fastrrDiscount > 0n ? [{ promotionId: null, codeId: null, label: fastrrLabel, amount: order.fastrrDiscount }] : []),
      ],
      discount: lineDiscount + order.fastrrDiscount,
      subtotal,
      total: order.total,
      paymentMethod: cod ? 'cod' : 'fastrr',
      paymentDueBy: null,
      stockReserved: live,
      now: at,
    })
    const paymentId = await insertPayment(tx, { orderId: checkout.order_id, storeId, provider: cod ? 'cod' : 'fastrr', accountId: null, kind: cod ? 'cod' : 'card', amount: order.total, currency: frozen.currency, mode: checkout.mode, providerRef: fastrrOrderId })
    await settleFastrrCheckout(tx, storeId, fastrrOrderId, { state: 'placed' }, at)

    const target = orderTarget(number)
    const customerId = checkout.customer_id
    await activity.record(tx, { ...providerEntry(checkout, checkoutAudit.placed, target, live ? 'fastrr' : 'test'), category: 'write', actorKind: customerId ? 'customer' : 'anonymous', actorId: customerId, actorLabel: null, customerId })
    // Placed as Fastrr charged it (#2012 Decided), and any difference from our price, by a paisa or more, is logged.
    if (expected !== order.total) await activity.record(tx, providerEntry(checkout, fastrrAudit.amountMismatch, target, `${frozen.currency} ${order.total}`, 'failed'))
    if (short) await activity.record(tx, providerEntry(checkout, fastrrAudit.oversold, target, null))
    if (live && !customerId) await ensureGuestCustomer(tx, { storeId, email: order.email ?? frozen.email, phone: order.phone ?? frozen.phone, name: shippingAddress?.name ?? null, now: at })
    if (live) await recoverCarts(tx, { storeId, orderId: checkout.order_id, customerId, email: order.email ?? frozen.email, now: at })
    if (live) await queueStoreEvent(tx, storeId, 'order.placed', { object: 'order', id: checkout.order_id, number }, checkout.order_id, at)
    if (live) await queueOrderUpdate(tx, storeId, { event: 'confirmed', orderId: checkout.order_id }, `confirmed:${checkout.order_id}`)
    if (!cod) {
      await markPaymentCaptured(tx, paymentId, at, order.transactionId)
      await markOrderPaid(tx, storeId, checkout.order_id, at)
      await activity.record(tx, providerEntry(checkout, 'order.paid', target, live ? null : 'test'))
      if (live) await queueStoreEvent(tx, storeId, 'order.paid', { object: 'order', id: checkout.order_id, number }, checkout.order_id, at)
      await deliverOrder(tx, activity, storeId, checkout.order_id, at)
    }
    if (live) await createOwnDelivery(tx, activity, storeId, checkout.order_id, at, { actorKind: 'provider', actorId: null, actorLabel: 'fastrr', api: 'system' })
    return 'placed'
  })
}

/** Whether the store takes Shiprocket Checkout here: connected, and never on a preview (live keys only). */
export const fastrrOffered = async (sql: postgres.Sql, storeId: string, mode: PaymentMode): Promise<boolean> => {
  if (mode === 'test') return false
  const row = await withSystemScope(sql, (tx: ScopedSql) => selectSealedFastrrAccount(tx, storeId))
  return row !== null
}
