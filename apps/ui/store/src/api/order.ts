import { z } from 'zod'
import { actingHeaders } from '../acting'
import { query } from './client'
import { moneySchema } from './orders'

// An order and what its page does to it (FIRST-RELEASE §6, PortalOrders detail; apps/api/schema/store.graphql,
// src/apis/store/orders.ts, payments.ts). A supplier reads only its own part, with no money, payment or contact.

// A customised line's answers as placed (#1368; DATA-MODEL §7.6): text reads `•••••` and files have no link for support.
const answerSchema = z.object({
  question: z.string(),
  kind: z.enum(['CHOICE', 'TEXT', 'UPLOAD']),
  text: z.string().nullable(),
  per: z.string().nullable(),
  amount: moneySchema,
  choices: z.array(z.object({ label: z.string(), quantity: z.number().int(), free: z.number().int() })),
  files: z.array(z.object({ id: z.string(), mime: z.string(), bytes: z.number().int(), url: z.string().nullable() })),
})
export type OrderLineAnswer = z.infer<typeof answerSchema>

const lineSchema = z.object({
  id: z.string(),
  productId: z.string(),
  name: z.string(),
  versionName: z.string().nullable(),
  sku: z.string().nullable(),
  quantity: z.number().int(),
  unitPrice: moneySchema,
  amount: moneySchema,
  total: moneySchema.nullable(),
  fulfilledQuantity: z.number().int(),
  returnedQuantity: z.number().int(),
  refundedQuantity: z.number().int(),
  sentToStoreQuantity: z.number().int(),
  answers: z.array(answerSchema).nullable(),
})
export type OrderLine = z.infer<typeof lineSchema>

const partSchema = z.object({
  id: z.string(),
  supplierId: z.string().nullable(),
  supplierName: z.string().nullable(),
  // store, to-store (the supplier hands its lines to the store) or to-shopper.
  shippingMode: z.string(),
  state: z.string(),
  lines: z.array(lineSchema),
})
export type OrderPart = z.infer<typeof partSchema>

const quantitiesSchema = z.array(z.object({ lineId: z.string(), quantity: z.number().int() }))

const shipmentSchema = z.object({
  id: z.string(),
  // manual, pickup, or sent_to_store (a supplier's hand-off to the store).
  kind: z.string(),
  supplierId: z.string().nullable(),
  warehouseName: z.string(),
  // The provider a booked one went through, whatever carrier `courierName` ends up naming.
  courier: z.string().nullable(),
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  shippedAt: z.string(),
  // A label booked here (kind booked): its file, and the pickup asked of its courier.
  labelDocumentId: z.string().nullable(),
  pickupRequestedAt: z.string().nullable(),
  pickupDate: z.string().nullable(),
  lines: quantitiesSchema,
})
export type OrderShipment = z.infer<typeof shipmentSchema>

const returnSchema = z.object({
  id: z.string(),
  number: z.string(),
  // requested (on its way back), received, refunded or cancelled.
  state: z.string(),
  reason: z.string(),
  startedAt: z.string(),
  lines: quantitiesSchema,
})
export type OrderReturn = z.infer<typeof returnSchema>

const refundSchema = z.object({
  id: z.string(),
  supplierId: z.string().nullable(),
  returnId: z.string().nullable(),
  amount: moneySchema,
  lines: z.array(z.object({ lineId: z.string(), quantity: z.number().int() })),
})
export type OrderRefund = z.infer<typeof refundSchema>

const eventSchema = z.object({ id: z.string(), action: z.string(), at: z.string(), actorKind: z.string(), actorName: z.string().nullable(), note: z.string().nullable() })
export type OrderEvent = z.infer<typeof eventSchema>

const addressSchema = z.object({ name: z.string(), line1: z.string(), line2: z.string().nullable(), city: z.string(), region: z.string().nullable(), postalCode: z.string().nullable(), country: z.string(), phone: z.string().nullable() })
export type OrderAddress = z.infer<typeof addressSchema>

export const deliveryStates = ['packing', 'searching', 'unassigned', 'assigned', 'picked_up', 'delivered', 'failed', 'cancelled'] as const

// Own delivery (docs/api/DELIVERY.md §3, §8): the order's latest delivery as the Store API reads it, never the handover code.
const deliverySchema = z.object({
  id: z.string(),
  state: z.enum(deliveryStates),
  failedReason: z.string().nullable(),
  failedNote: z.string().nullable(),
  cashCollectedAt: z.string().nullable(),
  codeLocked: z.boolean(),
  codeUnconfirmedAt: z.string().nullable(),
  rider: z.object({ name: z.string(), phone: z.string().nullable(), vehicleType: z.string().nullable(), vehicleNumber: z.string().nullable() }).nullable(),
  steps: z.array(z.object({ deliveryId: z.string(), state: z.enum(deliveryStates), at: z.string() })),
})
export type OrderDelivery = z.infer<typeof deliverySchema>

const orderSchema = z.object({
  id: z.string(),
  number: z.string(),
  state: z.string(),
  placedAt: z.string(),
  customerName: z.string().nullable(),
  shippingAddress: addressSchema.nullable(),
  parts: z.array(partSchema),
  history: z.array(eventSchema),
  shipments: z.array(shipmentSchema),
  returns: z.array(returnSchema),
  refunds: z.array(refundSchema),
  // The rest is the merchant side's; a supplier reads null.
  paymentState: z.string().nullable(),
  fulfilmentState: z.string().nullable(),
  paymentMethod: z.string().nullable(),
  // The provider's id for each captured card payment (Razorpay, Cashfree); empty for a supplier and for older orders.
  payments: z.array(z.object({ state: z.string(), transactionId: z.string().nullable() })),
  test: z.boolean().nullable(),
  customerId: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  marketName: z.string().nullable(),
  taxInclusive: z.boolean().nullable(),
  subtotal: moneySchema.nullable(),
  discount: moneySchema.nullable(),
  shipping: moneySchema.nullable(),
  tax: moneySchema.nullable(),
  duties: moneySchema.nullable(),
  total: moneySchema.nullable(),
  refunded: moneySchema.nullable(),
  // courier, flat or pickup: a pickup is handed over, with no courier or tracking.
  shippingOption: z.string().nullable(),
  shippingMethodLabel: z.string().nullable(),
  shopperNote: z.string().nullable(),
  delivery: deliverySchema.nullable(),
  // The shopper's GST/VAT invoice, with an hour's signed link to its PDF; null for a supplier and an order without one.
  invoice: z.object({ number: z.string(), url: z.string().url() }).nullable(),
})
export type Order = z.infer<typeof orderSchema>

const quantities = '{ lineId quantity }'
const money = '{ amount currency }'
const orderFields = `id number state placedAt customerName
  shippingAddress { name line1 line2 city region postalCode country phone }
  parts { id supplierId supplierName shippingMode state lines { id productId name versionName sku quantity unitPrice ${money} amount ${money} total ${money} fulfilledQuantity returnedQuantity refundedQuantity sentToStoreQuantity
    answers { question kind text per amount ${money} choices { label quantity free } files { id mime bytes url } } } }
  history { id action at actorKind actorName note }
  shipments { id kind supplierId warehouseName courier courierName trackingNumber trackingUrl shippedAt labelDocumentId pickupRequestedAt pickupDate lines ${quantities} }
  returns { id number state reason startedAt lines ${quantities} }
  refunds { id supplierId returnId amount ${money} lines ${quantities} }
  paymentState fulfilmentState paymentMethod payments { state transactionId } test customerId email phone marketName taxInclusive
  subtotal ${money} discount ${money} shipping ${money} tax ${money} duties ${money} total ${money} refunded ${money}
  shippingOption shippingMethodLabel shopperNote invoice { number url }
  delivery { id state failedReason failedNote cashCollectedAt codeLocked codeUnconfirmedAt rider { name phone vehicleType vehicleNumber } steps { deliveryId state at } }`

/** One order, or null when it isn't there or isn't the caller's to see. */
export const loadOrder = async (id: string): Promise<Order | null> =>
  (await query(`query O($id: ID!) { order(id: $id) { ${orderFields} } }`, z.object({ order: orderSchema.nullable() }), { id })).order

export interface ShipInput {
  orderId: string
  warehouseId: string
  lines: { lineId: string; quantity: number }[]
  courierName: string | null
  trackingNumber: string | null
  trackingUrl: string | null
}

export const shipItems = async (input: ShipInput): Promise<void> => {
  await query(
    'mutation S($o: ID!, $w: ID!, $l: [ShipLineInput!]!, $c: String, $t: String, $u: String) { shipItems(orderId: $o, warehouseId: $w, lines: $l, courierName: $c, trackingNumber: $t, trackingUrl: $u) }',
    z.object({ shipItems: z.array(z.string()) }),
    { o: input.orderId, w: input.warehouseId, l: input.lines, c: input.courierName, t: input.trackingNumber, u: input.trackingUrl },
  )
}

/** A label bought through the store's connected courier for these lines (FIRST-RELEASE §19 `bookLabel`). */
export const bookLabel = async (input: { orderId: string; warehouseId: string; lines: { lineId: string; quantity: number }[]; courier: string }): Promise<void> => {
  await query('mutation B($o: ID!, $w: ID!, $l: [ShipLineInput!]!, $c: String!) { bookLabel(orderId: $o, warehouseId: $w, lines: $l, courier: $c) }', z.object({ bookLabel: z.string() }), {
    o: input.orderId,
    w: input.warehouseId,
    l: input.lines,
    c: input.courier,
  })
}

export const requestPickup = async (shipmentId: string): Promise<void> => {
  await query('mutation P($s: ID!) { requestPickup(shipmentId: $s) }', z.object({ requestPickup: z.boolean() }), { s: shipmentId })
}

export interface BookableCourier {
  provider: string
  pickupMode: string
}

/** The couriers the store can book a label with: connected, pricing or on standby. */
export const loadBookableCouriers = async (): Promise<BookableCourier[]> =>
  (await query('{ shippingSettings { couriers { provider status pickupMode } } }', z.object({ shippingSettings: z.object({ couriers: z.array(z.object({ provider: z.string(), status: z.string(), pickupMode: z.string() })) }) })))
    .shippingSettings.couriers.filter((c) => c.status === 'pricing' || c.status === 'standby')
    .map(({ provider, pickupMode }) => ({ provider, pickupMode }))

/** A booked label's file, read with the acting store's headers (`GET /api/documents/{id}`). */
export const fetchLabel = async (documentId: string): Promise<Blob> => {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}`, { credentials: 'same-origin', headers: actingHeaders(), signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`label ${response.status}`)
  return response.blob()
}

export const addTracking = async (shipmentId: string, courierName: string | null, trackingNumber: string, trackingUrl: string | null): Promise<void> => {
  await query('mutation T($s: ID!, $c: String, $t: String!, $u: String) { addTracking(shipmentId: $s, courierName: $c, trackingNumber: $t, trackingUrl: $u) }', z.object({ addTracking: z.boolean() }), {
    s: shipmentId,
    c: courierName,
    t: trackingNumber,
    u: trackingUrl,
  })
}

/** Offers an own-delivery order to riders now, for a store that dispatches when ready (DELIVERY §3). */
export const markReadyForPickup = async (orderId: string): Promise<void> => {
  await query('mutation R($o: ID!) { markReadyForPickup(orderId: $o) }', z.object({ markReadyForPickup: z.boolean() }), { o: orderId })
}

export const assignDelivery = async (deliveryId: string, riderId: string): Promise<void> => {
  await query('mutation A($d: ID!, $r: ID!) { assignDelivery(deliveryId: $d, riderId: $r) }', z.object({ assignDelivery: z.boolean() }), { d: deliveryId, r: riderId })
}

export const offerDeliveryAgain = async (deliveryId: string): Promise<void> => {
  await query('mutation O($d: ID!) { offerDeliveryAgain(deliveryId: $d) }', z.object({ offerDeliveryAgain: z.boolean() }), { d: deliveryId })
}

/** Before pickup it cancels the delivery; after, it recalls it and the rider brings the parcel back. */
export const cancelDelivery = async (deliveryId: string): Promise<void> => {
  await query('mutation C($d: ID!) { cancelDelivery(deliveryId: $d) }', z.object({ cancelDelivery: z.boolean() }), { d: deliveryId })
}

/** Only for a locked or unconfirmed code; `cashReceived` only means something for cash on delivery. */
export const markDeliveryDelivered = async (deliveryId: string, reason: string, cashReceived: boolean | null): Promise<void> => {
  await query('mutation D($d: ID!, $r: String!, $c: Boolean) { markDeliveryDelivered(deliveryId: $d, reason: $r, cashReceived: $c) }', z.object({ markDeliveryDelivered: z.boolean() }), { d: deliveryId, r: reason, c: cashReceived })
}

export const markOrderPaid = async (orderId: string): Promise<void> => {
  await query('mutation P($o: ID!) { markOrderPaid(orderId: $o) }', z.object({ markOrderPaid: z.boolean() }), { o: orderId })
}

export const cancelReasons = ['out_of_stock', 'shopper', 'store'] as const
export type CancelReason = (typeof cancelReasons)[number]

export const cancelOrder = async (orderId: string, reason: CancelReason): Promise<void> => {
  await query('mutation C($o: ID!, $r: OrderCancelReason!) { cancelOrder(orderId: $o, reason: $r) }', z.object({ cancelOrder: z.boolean() }), { o: orderId, r: reason })
}

export const addOrderNote = async (orderId: string, note: string): Promise<void> => {
  await query('mutation N($o: ID!, $n: String!) { addOrderNote(orderId: $o, note: $n) }', z.object({ addOrderNote: z.boolean() }), { o: orderId, n: note })
}

export const returnReasons = ['doesnt_fit', 'changed_mind', 'damaged', 'wrong_item', 'not_as_described'] as const
export type ReturnReason = (typeof returnReasons)[number]

/** Shipped units on their way back, each to its owner's location by its part's mode; answers the return's id. */
export const startReturn = async (orderId: string, lines: { lineId: string; quantity: number }[], reason: ReturnReason): Promise<string> =>
  (await query('mutation R($o: ID!, $l: [ShipLineInput!]!, $r: ReturnReason!) { startReturn(orderId: $o, lines: $l, reason: $r) }', z.object({ startReturn: z.string() }), { o: orderId, l: lines, r: reason })).startReturn

export const receiveReturn = async (returnId: string): Promise<void> => {
  await query('mutation R($r: ID!) { receiveReturn(returnId: $r) }', z.object({ receiveReturn: z.boolean() }), { r: returnId })
}

export const cancelReturn = async (returnId: string): Promise<void> => {
  await query('mutation C($r: ID!) { cancelReturn(returnId: $r) }', z.object({ cancelReturn: z.boolean() }), { r: returnId })
}

export const refundReasons = ['returned', 'goodwill', 'other'] as const
export type RefundReason = (typeof refundReasons)[number]

export interface RefundInput {
  orderId: string
  returnId: string | null
  /** Picked units, each at the share the shopper paid for it, which the API works out. */
  lines: { lineId: string; quantity: number }[]
  /** Money with no units: the store's own goodwill, in minor units. */
  extra: string | null
  reason: RefundReason
  restock: boolean
  /** The store refunding a supplier's lines itself, recorded on that supplier's ledger. */
  override: boolean
}

/** One refund an owner, on the payment the money came in on; answers the refunds made. */
export const refund = async (input: RefundInput): Promise<string[]> =>
  (
    await query(
      'mutation F($o: ID!, $ret: ID, $l: [RefundLineInput!]!, $x: String, $r: RefundReason!, $s: Boolean, $v: Boolean) { refund(orderId: $o, returnId: $ret, lines: $l, extra: $x, reason: $r, restock: $s, override: $v) }',
      z.object({ refund: z.array(z.string()) }),
      { o: input.orderId, ret: input.returnId, l: input.lines, x: input.extra, r: input.reason, s: input.restock, v: input.override },
    )
  ).refund
