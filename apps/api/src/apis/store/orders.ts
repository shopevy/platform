import { orderDeliveryType } from './dispatch'
import { GraphQLError } from 'graphql'
import type { CartAddress } from '#db/scoped/cart'
import { pageOf } from '#core/paging'
import {
  createFulfilmentService,
  createOrdersService,
  cancelReasons,
  createOrderExportService,
  createRefundService,
  fulfilmentAudit,
  orderFilters,
  orderExportAudit,
  ordersAudit,
  refundAudit,
  refundReasons,
  returnReasons,
  type LedgerRow,
  type OrderDetail,
  type OrderExportDto,
  type OrderDetailRow,
  type OrderHistoryRow,
  type OrderLineRow,
  type OrderListRow,
  type OrderPartRow,
  type SaleRow,
  type FulfilmentRefusal,
  type FulfilmentResult,
  type FulfilmentRow,
  type OrdersRefusal,
  type OrdersResult,
  type RefundRefusal,
  type RefundResult,
  type RefundRow,
  type ReturnRow,
} from '#engine/modules/orders/index'
import { storeRoleHas } from '#auth/storePermissions'
import { catalogExportKind } from '#engine/modules/catalog/index'
import { readOrderInvoice, type OrderInvoice } from '#engine/modules/invoices/index'
import { queueSideEffect } from '#saas/outbox/index'
import { forbidden } from '../graphql/scope'
import { actingCaller, tenantCaller, type StoreContext } from './access'
import { isSupportCaller, shopperDetail } from './shopperDetails'
import { shopperUploadUrl } from './shopperUploads'
import { shopperFiles } from '#engine/modules/cart/index'
import { moneyType, pageInfoType, type StoreBuilder } from './builder'
import { storePage } from './refusals'

// Orders (FIRST-RELEASE §6, §19; PortalOrders): the merchant side reads every order; a supplier its own part, with no
// order total and the shopper only as its part's stored shipping mode allows (ACCESS §7.3).

const words: Record<OrdersRefusal, string> = {
  INVALID_INPUT: 'Something here isn’t valid.',
  NOT_FOUND: 'That order isn’t here.',
  READ_ONLY: 'A read-only support session can’t change this store.',
}

const shipWords: Record<FulfilmentRefusal, string> = {
  INVALID_INPUT: 'Something here isn’t valid.',
  NOT_FOUND: 'That isn’t here.',
  NOT_SHIPPABLE: 'This order can’t ship: it’s cancelled, a test, or still waiting for its card payment.',
  NOT_YOURS: 'Some of these items or that location aren’t yours to ship from.',
  TOO_MANY: 'That’s more than is left to ship.',
  NOT_ENOUGH_STOCK: 'That location hasn’t that many. Change the stock or pick another location.',
  NO_STORE_LOCATION: 'The store has no location to send these to yet.',
  NOT_HANDED_OVER: 'A supplier hasn’t handed all its items to the store yet.',
  READ_ONLY: 'A read-only support session can’t change this store.',
  NOT_CONNECTED: 'This courier isn’t connected for the store. Connect it in Settings › Shipping, or enter tracking by hand.',
  OWN_LABELS: 'The store has you buy your own labels. Ship these and enter the tracking by hand.',
  ONE_PART: 'A label is one parcel: book the items each of you packs separately.',
  NO_ADDRESS: 'The label needs the full address of that location and of the shopper.',
  UNSERVED: 'The courier won’t take this parcel. Check your location’s address (a house or building number on its first line), the shopper’s number and address, or ship it by hand.',
  COURIER_REJECTED: 'The courier refused your platform’s account. Ask your platform’s support to check it. Nothing was booked.',
  COURIER_UNAVAILABLE: 'The courier didn’t answer. Nothing was booked; try again.',
  NOT_BOOKED: 'Only a label booked here can have a pickup asked for.',
  PICKUP_ASKED: 'A pickup is already asked for this parcel.',
  COD_SPLIT: 'The courier collects cash on delivery once: book every item still to ship in one parcel, or enter tracking by hand.',
}

const shipped = <T>(result: FulfilmentResult<T>): T => {
  if (result.ok) return result.value
  throw new GraphQLError(shipWords[result.reason], { extensions: { code: result.reason } })
}

const refundWords: Record<RefundRefusal, string> = {
  INVALID_INPUT: 'Something here isn’t valid.',
  NOT_FOUND: 'That isn’t here.',
  NOT_YOURS: 'A supplier refunds its own items. To refund them yourself, override.',
  TOO_MANY: 'That’s more than can go back.',
  NOT_PAID: 'Nothing has been paid on this order to give back.',
  NOT_RECEIVED: 'Mark the return as received first.',
  NOT_REQUESTED: 'This return isn’t on its way back any more.',
  NO_LOCATION: 'There’s no location for these to come back to yet.',
  PROVIDER_UNAVAILABLE: 'The payment provider didn’t answer. Nothing was refunded; try again.',
  PROVIDER_REFUSED: 'The payment provider refused the refund. Nothing was refunded.',
  NOT_CANCELLABLE: 'Only an order nothing has been sent from can be cancelled. Start a return instead.',
  PAYMENT_PENDING: 'The shopper’s card payment is still going through. Try again in a few minutes.',
  READ_ONLY: 'A read-only support session can’t change this store.',
}

const refunded = <T>(result: RefundResult<T>): T => {
  if (result.ok) return result.value
  throw new GraphQLError(refundWords[result.reason], { extensions: { code: result.reason } })
}

const answered = <T>(result: OrdersResult<T>): T => {
  if (result.ok) return result.value
  throw new GraphQLError(words[result.reason], { extensions: { code: result.reason } })
}

type Merchant = NonNullable<OrderDetailRow['merchant']>

export const registerOrders = (builder: StoreBuilder) => {
  const delivery = orderDeliveryType(builder)
  const PageInfo = pageInfoType(builder)
  const Money = moneyType(builder)
  const service = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = tenantCaller(ctx)
    return createOrdersService({ sql: ctx.sql, context: caller.context, actor: { id: caller.actor.id, partnerId: caller.actor.partnerId }, activity: ctx.activity, facts: ctx.facts, now: ctx.now })
  }
  const refunds = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    return createRefundService({ sql: ctx.sql, context: caller.context, actor: { id: caller.person.id, partnerId: caller.person.partnerId }, activity: ctx.activity, facts: ctx.facts, gateways: ctx.payments?.gateways ?? {}, secrets: ctx.secrets ?? null, now: ctx.now })
  }
  // The merchant side's `exports` (Staff included, ACCESS §5.1), a supplier's `exports.orders` (the two order tiers).
  const exportsOf = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    if (!storeRoleHas(caller.role, caller.seller ? 'exports.orders' : 'exports')) throw forbidden()
    return createOrderExportService({
      sql: ctx.sql,
      context: caller.context,
      actor: { id: caller.person.id, label: caller.person.name || caller.person.email, partnerId: caller.person.partnerId },
      activity: ctx.activity,
      facts: ctx.facts,
      now: ctx.now,
      queue: (tx, payload) => queueSideEffect(tx, { kind: catalogExportKind, idempotencyKey: payload.jobId, payload, partnerId: payload.partnerId, storeId: payload.storeId }),
    })
  }
  const shipping = (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    return createFulfilmentService({ sql: ctx.sql, context: caller.context, actor: { id: caller.person.id, partnerId: caller.person.partnerId }, activity: ctx.activity, facts: ctx.facts, now: ctx.now })
  }
  // Booking and pickups go through the store's own couriers (THIRD-PARTY-ACCESS §4).
  const labels = async (ctx: StoreContext) => {
    if (!ctx.sql) throw forbidden()
    const caller = actingCaller(ctx)
    const couriers = ctx.couriers ? await ctx.couriers.forStore(caller.context.storeId) : null
    return createFulfilmentService({ sql: ctx.sql, context: caller.context, actor: { id: caller.person.id, partnerId: caller.person.partnerId }, activity: ctx.activity, facts: ctx.facts, now: ctx.now, couriers, files: ctx.files ?? null })
  }
  const money = (amount: string | null, currency: string) => (amount === null ? null : { amount, currency })

  const Filter = builder.enumType('OrderFilter', { values: orderFilters.map((f) => f.toUpperCase()) as Uppercase<(typeof orderFilters)[number]>[] })
  const filterOf = (value: string | null | undefined) => (value ? (value.toLowerCase() as (typeof orderFilters)[number]) : 'all')

  const at = (value: Date | string | null) => (value ? new Date(value).toISOString() : null)
  const Address = builder.objectRef<CartAddress>('OrderAddress').implement({
    fields: (t) => ({
      name: t.string({ resolve: (a, _, ctx) => shopperDetail(ctx, a.name) }),
      line1: t.string({ resolve: (a, _, ctx) => shopperDetail(ctx, a.line1) }),
      line2: t.string({ nullable: true, resolve: (a, _, ctx) => shopperDetail(ctx, a.line2) }),
      city: t.string({ resolve: (a, _, ctx) => shopperDetail(ctx, a.city) }),
      region: t.exposeString('region', { nullable: true }),
      postalCode: t.string({ nullable: true, resolve: (a, _, ctx) => shopperDetail(ctx, a.postalCode) }),
      country: t.exposeString('country'),
      phone: t.string({ nullable: true, resolve: (a, _, ctx) => shopperDetail(ctx, a.phone) }),
    }),
  })

  // A row of the list: a supplier's has no total, payment or test flag, and the shopper only for a to-shopper part.
  const Summary = builder.objectRef<OrderListRow>('OrderSummary').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      number: t.exposeString('number'),
      placedAt: t.string({ resolve: (o) => o.placed_at.toISOString() }),
      state: t.exposeString('state'),
      paymentState: t.exposeString('payment_state', { nullable: true }),
      fulfilmentState: t.exposeString('fulfilment_state', { nullable: true }),
      paymentMethod: t.exposeString('payment_method', { nullable: true }),
      total: t.field({ type: Money, nullable: true, resolve: (o) => money(o.total_amount, o.currency) }),
      // Placed on a preview storefront in the payment providers' test mode: never stock, never to ship.
      test: t.exposeBoolean('test', { nullable: true }),
      customerName: t.string({ nullable: true, resolve: (o, _, ctx) => shopperDetail(ctx, o.customer_name) }),
      city: t.string({ nullable: true, resolve: (o, _, ctx) => shopperDetail(ctx, o.city) }),
      items: t.exposeInt('items'),
      partState: t.exposeString('part_state', { nullable: true }),
      shippingMode: t.exposeString('shipping_mode', { nullable: true }),
      deliveryState: t.exposeString('delivery_state', { nullable: true, description: 'The latest own delivery: its state, or code_locked / code_unconfirmed for a parcel out whose code needs the merchant. Null for a supplier.' }),
    }),
  })
  const SummaryPage = builder.objectRef<{ nodes: OrderListRow[]; pageInfo: { startCursor: string | null; endCursor: string | null; hasPreviousPage: boolean; hasNextPage: boolean } }>('OrderPage').implement({
    fields: (t) => ({ nodes: t.field({ type: [Summary], resolve: (p) => p.nodes }), pageInfo: t.field({ type: PageInfo, resolve: (p) => p.pageInfo }) }),
  })
  const Counts = builder.objectRef<Record<(typeof orderFilters)[number], number>>('OrderCounts').implement({
    fields: (t) => ({
      all: t.exposeInt('all'),
      toShip: t.exposeInt('to_ship'),
      partlyShipped: t.exposeInt('partly_shipped'),
      shipped: t.exposeInt('shipped'),
      cancelledRefunded: t.exposeInt('cancelled_refunded'),
      paymentPending: t.exposeInt('payment_pending'),
      ownDelivery: t.exposeInt('own_delivery'),
      deliveryNeedsYou: t.exposeInt('delivery_needs_you'),
    }),
  })

  type Answer = NonNullable<OrderLineRow['answers']>[number]
  const AnswerChoice = builder.objectRef<NonNullable<Answer['choices']>[number]>('OrderLineAnswerChoice').implement({
    fields: (t) => ({ label: t.exposeString('label'), quantity: t.exposeInt('quantity'), free: t.exposeInt('free') }),
  })
  const ShopperFile = builder.objectRef<{ id: string; mime: string; bytes: number; url: string | null }>('OrderLineAnswerFile').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      mime: t.exposeString('mime'),
      bytes: t.exposeInt('bytes'),
      // Signed for 10 minutes; null for a partner support session (ACCESS §8, #1340) or where links can't be signed here.
      url: t.exposeString('url', { nullable: true }),
    }),
  })
  const LineAnswer = builder.objectRef<Answer & { currency: string; files: ReadonlyMap<string, { id: string; mime: string; bytes: number }> }>('OrderLineAnswer').implement({
    fields: (t) => ({
      // In the store's main language when the shopper saw another (DATA-MODEL §7.6), so a packing slip reads in the merchant's.
      question: t.string({ resolve: (a) => a.main_label ?? a.label }),
      // CHOICE, TEXT or UPLOAD.
      kind: t.string({ resolve: (a) => a.kind.toUpperCase() }),
      choices: t.field({ type: [AnswerChoice], resolve: (a) => (a.choices ?? []).map((c) => ({ ...c, label: c.main_label ?? c.label })) }),
      // A shopper's own words: hidden from a partner support session (ACCESS §8, #1340).
      text: t.string({ nullable: true, resolve: (a, _, ctx) => (a.text === undefined || a.text === null ? null : shopperDetail(ctx, a.text)) }),
      amount: t.field({ type: Money, resolve: (a) => ({ amount: a.amount, currency: a.currency }) }),
      per: t.string({ nullable: true, resolve: (a) => a.per?.toUpperCase() ?? null }),
      // An upload question's files (#1369): the ids come from a line the caller can see, so the read is held to its store.
      files: t.field({
        type: [ShopperFile],
        resolve: async (a, _, ctx) => {
          const rows = (a.uploads ?? []).flatMap((id) => a.files.get(id) ?? [])
          if (rows.length === 0) return []
          const storeId = actingCaller(ctx).context.storeId
          const signer = isSupportCaller(ctx) ? null : (ctx.uploadLinks ?? null)
          return Promise.all(rows.map(async (f) => ({ ...f, url: signer ? await shopperUploadUrl(signer, storeId, f.id, ctx.now()) : null })))
        },
      }),
    }),
  })
  const Line = builder.objectRef<OrderLineRow & { currency: string; files?: ReadonlyMap<string, { id: string; mime: string; bytes: number }> }>('OrderLine').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      versionId: t.exposeID('version_id'),
      productId: t.exposeID('product_id'),
      name: t.exposeString('name'),
      versionName: t.exposeString('version_name', { nullable: true }),
      sku: t.exposeString('sku', { nullable: true }),
      quantity: t.exposeInt('quantity'),
      unitPrice: t.field({ type: Money, resolve: (l) => ({ amount: l.unit_amount, currency: l.currency }) }),
      // The price times the quantity: a supplier's figure, before the order's discount and tax (DATA-MODEL §7.11).
      amount: t.field({ type: Money, resolve: (l) => ({ amount: l.line_amount, currency: l.currency }) }),
      discount: t.field({ type: Money, nullable: true, resolve: (l) => money(l.discount_amount, l.currency) }),
      tax: t.field({ type: Money, nullable: true, resolve: (l) => money(l.tax_amount, l.currency) }),
      total: t.field({ type: Money, nullable: true, resolve: (l) => money(l.line_total_amount, l.currency) }),
      fulfilledQuantity: t.exposeInt('fulfilled_quantity'),
      returnedQuantity: t.exposeInt('returned_quantity'),
      refundedQuantity: t.exposeInt('refunded_quantity'),
      sentToStoreQuantity: t.exposeInt('sent_quantity'),
      // What the shopper answered before buying (#1368); empty on most lines.
      answers: t.field({ type: [LineAnswer], resolve: (l) => (l.answers ?? []).map((a) => ({ ...a, currency: l.currency, files: l.files ?? new Map() })) }),
    }),
  })
  const Shipment = builder.objectRef<FulfilmentRow>('OrderShipment').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      // booked (a label through the store's courier), manual, pickup, or sent_to_store (a supplier's hand-off to the store).
      kind: t.exposeString('kind'),
      supplierId: t.exposeID('seller_id', { nullable: true }),
      warehouseId: t.exposeID('warehouse_id'),
      warehouseName: t.exposeString('warehouse_name'),
      courierName: t.exposeString('courier_name', { nullable: true }),
      trackingNumber: t.exposeString('tracking_number', { nullable: true }),
      trackingUrl: t.exposeString('tracking_url', { nullable: true }),
      shippedAt: t.string({ resolve: (f) => new Date(f.shipped_at).toISOString() }),
      // A booked label's courier (shiprocket, shippingxpress, usps, ups or fedex) and its file, read at /api/documents/{id}.
      courier: t.exposeString('courier_provider', { nullable: true }),
      labelDocumentId: t.exposeID('label_document_id', { nullable: true }),
      pickupRequestedAt: t.string({ nullable: true, resolve: (f) => (f.pickup_requested_at ? new Date(f.pickup_requested_at).toISOString() : null) }),
      pickupDate: t.exposeString('pickup_date', { nullable: true }),
      pickupReference: t.exposeString('pickup_ref', { nullable: true }),
      // A booked parcel's latest status from its courier: in_transit, out_for_delivery, delivered, exception, returned or cancelled.
      trackingStatus: t.exposeString('tracking_status', { nullable: true }),
      deliveredAt: t.string({ nullable: true, resolve: (f) => (f.delivered_at ? new Date(f.delivered_at).toISOString() : null) }),
      lines: t.field({ type: [ShipmentLine], resolve: (f) => f.lines }),
    }),
  })
  // "You pack these" or "{Supplier} packs these": one part an owner, with the mode it was placed under.
  type OrderFile = { id: string; mime: string; bytes: number }
  const Part = builder.objectRef<OrderPartRow & { currency: string; files: ReadonlyMap<string, OrderFile> }>('OrderPart').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      supplierId: t.exposeID('seller_id', { nullable: true }),
      supplierName: t.exposeString('seller_name', { nullable: true }),
      shippingMode: t.exposeString('shipping_mode'),
      state: t.exposeString('state'),
      lines: t.field({ type: [Line], resolve: (p) => p.lines.map((l) => ({ ...l, currency: p.currency, files: p.files })) }),
    }),
  })
  const ShipmentLine = builder.objectRef<FulfilmentRow['lines'][number]>('OrderShipmentLine').implement({
    fields: (t) => ({ lineId: t.exposeID('line_id'), quantity: t.exposeInt('quantity') }),
  })
  const ReturnLine = builder.objectRef<ReturnRow['lines'][number]>('OrderReturnLine').implement({
    fields: (t) => ({ lineId: t.exposeID('line_id'), quantity: t.exposeInt('quantity'), warehouseId: t.exposeID('warehouse_id') }),
  })
  const Return = builder.objectRef<ReturnRow>('OrderReturn').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      number: t.exposeString('number'),
      // requested (on its way back), received, refunded, cancelled.
      state: t.exposeString('state'),
      reason: t.exposeString('reason'),
      // The store's own words; never a supplier's to read.
      note: t.string({ nullable: true, resolve: (r, _, ctx) => shopperDetail(ctx, r.note) }),
      receivedAt: t.string({ nullable: true, resolve: (r) => at(r.received_at) }),
      cancelledAt: t.string({ nullable: true, resolve: (r) => at(r.cancelled_at) }),
      startedAt: t.string({ resolve: (r) => new Date(r.created_at).toISOString() }),
      lines: t.field({ type: [ReturnLine], resolve: (r) => r.lines }),
    }),
  })
  const RefundLine = builder.objectRef<RefundRow['lines'][number] & { currency: string }>('OrderRefundLine').implement({
    fields: (t) => ({ lineId: t.exposeID('line_id'), quantity: t.exposeInt('quantity'), amount: t.field({ type: Money, resolve: (l) => ({ amount: l.amount, currency: l.currency }) }) }),
  })
  const Refund = builder.objectRef<RefundRow>('OrderRefund').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      // Whose lines: null the store's own; with `override`, a supplier's the store refunded itself.
      supplierId: t.exposeID('seller_id', { nullable: true }),
      override: t.exposeBoolean('override'),
      returnId: t.exposeID('return_id', { nullable: true }),
      amount: t.field({ type: Money, resolve: (r) => ({ amount: r.amount, currency: r.currency }) }),
      reason: t.exposeString('reason'),
      note: t.string({ nullable: true, resolve: (r, _, ctx) => shopperDetail(ctx, r.note) }),
      restock: t.exposeBoolean('restock'),
      // pending, done or failed at the provider; null to a supplier.
      paymentState: t.exposeString('payment_state', { nullable: true }),
      at: t.string({ resolve: (r) => new Date(r.created_at).toISOString() }),
      lines: t.field({ type: [RefundLine], resolve: (r) => r.lines.map((l) => ({ ...l, currency: r.currency })) }),
    }),
  })
  const Event = builder.objectRef<OrderHistoryRow>('OrderEvent').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      action: t.exposeString('action'),
      at: t.string({ resolve: (e) => e.occurred_at.toISOString() }),
      actorKind: t.exposeString('actor_kind'),
      actorName: t.exposeString('actor_label', { nullable: true }),
      // A team note's text, or the action's coded reason; never on a supplier's entries.
      note: t.string({ nullable: true, resolve: (e, _, ctx) => (e.action === ordersAudit.noteAdded ? shopperDetail(ctx, e.reason) : e.reason) }),
    }),
  })
  const Adjustment = builder.objectRef<Merchant['adjustments'][number] & { currency: string }>('OrderAdjustment').implement({
    fields: (t) => ({
      kind: t.exposeString('kind'),
      label: t.exposeString('label', { nullable: true }),
      amount: t.field({ type: Money, resolve: (a) => ({ amount: a.amount, currency: a.currency }) }),
    }),
  })
  const Payment = builder.objectRef<Merchant['payments'][number] & { currency: string }>('OrderPayment').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      provider: t.exposeString('provider'),
      kind: t.exposeString('kind'),
      state: t.exposeString('state'),
      mode: t.exposeString('mode'),
      amount: t.field({ type: Money, resolve: (p) => ({ amount: p.amount, currency: p.currency }) }),
      capturedAt: t.string({ nullable: true, resolve: (p) => (p.captured_at ? new Date(p.captured_at).toISOString() : null) }),
      transactionId: t.exposeString('provider_payment_id', { nullable: true }),
    }),
  })
  const Invoice = builder.objectRef<OrderInvoice>('OrderInvoice').implement({
    fields: (t) => ({
      number: t.exposeString('number'),
      issuedAt: t.string({ resolve: (i) => i.issuedAt.toISOString() }),
      // A signed link to the shop's own copy, good for an hour.
      url: t.exposeString('url'),
    }),
  })
  const Order = builder.objectRef<OrderDetail>('Order').implement({
    fields: (t) => ({
      delivery: t.field({ type: delivery.type, nullable: true, extensions: { access: { api: 'store', scope: 'store-seller', permission: 'orders.read', target: 'none', machine: true } }, resolve: (o, _, ctx) => delivery.read(ctx, o.id) }),
      id: t.exposeID('id'),
      number: t.exposeString('number'),
      state: t.exposeString('state'),
      placedAt: t.string({ resolve: (o) => o.placed_at.toISOString() }),
      customerName: t.string({ nullable: true, resolve: (o, _, ctx) => shopperDetail(ctx, o.customer_name) }),
      shippingAddress: t.field({ type: Address, nullable: true, resolve: (o) => o.shipping_address }),
      // The order's shoppers' files read once for all its answers (#1369), never one query an answer.
      parts: t.field({
        type: [Part],
        resolve: async (o, _, ctx) => {
          const ids = o.parts.flatMap((p) => p.lines.flatMap((l) => (l.answers ?? []).flatMap((a) => a.uploads ?? [])))
          // Only this order's files: an id its lines name from another order or store opens nothing (ACCESS §11.1).
          const rows = ids.length > 0 && ctx.sql ? await shopperFiles(ctx.sql, actingCaller(ctx).context.storeId, o.id, [...new Set(ids)]) : []
          const files = new Map(rows.map((f) => [f.id, { id: f.id, mime: f.mime, bytes: f.bytes }]))
          return o.parts.map((p) => ({ ...p, currency: o.currency, files }))
        },
      }),
      history: t.field({ type: [Event], resolve: (o) => o.history }),
      shipments: t.field({ type: [Shipment], resolve: (o) => o.fulfilments }),
      returns: t.field({ type: [Return], resolve: (o) => o.returns }),
      refunds: t.field({ type: [Refund], resolve: (o) => o.refunds }),
      paymentState: t.string({ nullable: true, resolve: (o) => o.merchant?.payment_state ?? null }),
      fulfilmentState: t.string({ nullable: true, resolve: (o) => o.merchant?.fulfilment_state ?? null }),
      paymentMethod: t.string({ nullable: true, resolve: (o) => o.merchant?.payment_method ?? null }),
      test: t.boolean({ nullable: true, resolve: (o) => o.merchant?.test ?? null }),
      customerId: t.id({ nullable: true, resolve: (o) => o.merchant?.customer_id ?? null }),
      email: t.string({ nullable: true, resolve: (o, _, ctx) => shopperDetail(ctx, o.merchant?.email ?? null) }),
      phone: t.string({ nullable: true, resolve: (o, _, ctx) => shopperDetail(ctx, o.merchant?.phone ?? null) }),
      billingAddress: t.field({ type: Address, nullable: true, resolve: (o) => o.merchant?.billing_address ?? null }),
      marketId: t.id({ nullable: true, resolve: (o) => o.merchant?.market_id ?? null }),
      marketName: t.string({ nullable: true, resolve: (o) => o.merchant?.market_name ?? null }),
      taxInclusive: t.boolean({ nullable: true, resolve: (o) => o.merchant?.tax_inclusive ?? null }),
      subtotal: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.subtotal_amount ?? null, o.currency) }),
      discount: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.discount_amount ?? null, o.currency) }),
      shipping: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.shipping_amount ?? null, o.currency) }),
      tax: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.tax_amount ?? null, o.currency) }),
      duties: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.duties_amount ?? null, o.currency) }),
      total: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.total_amount ?? null, o.currency) }),
      refunded: t.field({ type: Money, nullable: true, resolve: (o) => money(o.merchant?.refunded_amount ?? null, o.currency) }),
      shippingOption: t.string({ nullable: true, resolve: (o) => o.merchant?.shipping_option ?? null }),
      shippingMethodLabel: t.string({ nullable: true, resolve: (o) => o.merchant?.shipping_method_label ?? null }),
      shopperNote: t.string({ nullable: true, resolve: (o, _, ctx) => shopperDetail(ctx, o.merchant?.shopper_note ?? null) }),
      paidAt: t.string({ nullable: true, resolve: (o) => at(o.merchant?.paid_at ?? null) }),
      paymentDueBy: t.string({ nullable: true, resolve: (o) => at(o.merchant?.payment_due_by ?? null) }),
      cancelledAt: t.string({ nullable: true, resolve: (o) => at(o.merchant?.cancelled_at ?? null) }),
      cancelReason: t.string({ nullable: true, resolve: (o) => o.merchant?.cancel_reason ?? null }),
      adjustments: t.field({ type: [Adjustment], resolve: (o) => (o.merchant?.adjustments ?? []).map((a) => ({ ...a, currency: o.currency })) }),
      payments: t.field({ type: [Payment], resolve: (o) => (o.merchant?.payments ?? []).map((p) => ({ ...p, currency: o.currency })) }),
      // The shopper's GST/VAT invoice (#1951); null to a supplier, before confirmation, for a test or cancelled order.
      invoice: t.field({
        type: Invoice,
        nullable: true,
        extensions: { access: { api: 'store', scope: 'store-seller', permission: 'orders.read', target: 'none' } },
        resolve: (o, _, ctx) => {
          if (!ctx.sql || !ctx.invoiceLinks) return null
          return readOrderInvoice({ sql: ctx.sql, signer: ctx.invoiceLinks, shopDomain: ctx.domains?.shopDomain ?? null, now: ctx.now }, tenantCaller(ctx).context, o.id)
        },
      }),
    }),
  })

  const read = { api: 'store', scope: 'store-seller', permission: 'orders.read', target: 'none' } as const

  const Sale = builder.objectRef<SaleRow>('SupplierSale').implement({
    fields: (t) => ({
      lineId: t.exposeID('id'),
      orderNumber: t.exposeString('number'),
      placedAt: t.string({ resolve: (s) => s.placed_at.toISOString() }),
      orderState: t.exposeString('state'),
      name: t.exposeString('name'),
      versionName: t.exposeString('version_name', { nullable: true }),
      sku: t.exposeString('sku', { nullable: true }),
      quantity: t.exposeInt('quantity'),
      refundedQuantity: t.exposeInt('refunded_quantity'),
      // The price sold at times the quantity, before the order's discount and tax (DATA-MODEL §7.11).
      amount: t.field({ type: Money, resolve: (s) => ({ amount: s.line_amount, currency: s.currency }) }),
    }),
  })
  const SalePage = builder.objectRef<{ nodes: SaleRow[]; pageInfo: { startCursor: string | null; endCursor: string | null; hasPreviousPage: boolean; hasNextPage: boolean } }>('SupplierSalePage').implement({
    fields: (t) => ({ nodes: t.field({ type: [Sale], resolve: (p) => p.nodes }), pageInfo: t.field({ type: PageInfo, resolve: (p) => p.pageInfo }) }),
  })
  const OrderExport = builder.objectRef<OrderExportDto>('OrderExport').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      // queued, done, failed or expired
      state: t.exposeString('state'),
      rows: t.exposeInt('rows', { nullable: true }),
      truncated: t.exposeBoolean('truncated'),
      csv: t.exposeString('csv', { nullable: true }),
      requestedAt: t.string({ resolve: (e) => e.requestedAt.toISOString() }),
      expiresAt: t.string({ nullable: true, resolve: (e) => e.expiresAt?.toISOString() ?? null }),
    }),
  })

  const LedgerEntry = builder.objectRef<LedgerRow>('SupplierLedgerEntry').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      supplierId: t.exposeID('seller_id'),
      supplierName: t.exposeString('seller_name', { nullable: true }),
      // Positive: the supplier owes the store, for lines the store refunded for it (refund_override).
      amount: t.field({ type: Money, resolve: (e) => ({ amount: e.amount, currency: e.currency }) }),
      kind: t.exposeString('kind'),
      refundId: t.exposeID('refund_id', { nullable: true }),
      orderNumber: t.exposeString('order_number', { nullable: true }),
      at: t.string({ resolve: (e) => new Date(e.created_at).toISOString() }),
    }),
  })
  const Ledger = builder.objectRef<{ page: { nodes: LedgerRow[]; pageInfo: { startCursor: string | null; endCursor: string | null; hasPreviousPage: boolean; hasNextPage: boolean } }; balance: { amount: string; currency: string }[] }>('SupplierLedger').implement({
    fields: (t) => ({
      entries: t.field({ type: [LedgerEntry], resolve: (l) => l.page.nodes }),
      pageInfo: t.field({ type: PageInfo, resolve: (l) => l.page.pageInfo }),
      // Settled outside Shopevy (PLATFORM-PROMPT §5.4): one figure a currency.
      balance: t.field({ type: [Money], resolve: (l) => l.balance }),
    }),
  })

  builder.queryFields((t) => ({
    orders: t.field({
      type: SummaryPage,
      args: { filter: t.arg({ type: Filter }), search: t.arg.string(), first: t.arg.int(), after: t.arg.string(), before: t.arg.string() },
      extensions: { access: { ...read, machine: true } },
      resolve: async (_, args, ctx) => {
        const window = storePage(args)
        return pageOf(await service(ctx).list(filterOf(args.filter), args.search ?? null, window), window, (o) => ({ occurredAt: o.placed_at, id: o.id }))
      },
    }),
    // A supplier's own ledger whatever it names; the merchant side names the supplier (ACCESS §7.3).
    supplierLedger: t.field({
      type: Ledger,
      nullable: true,
      args: { supplierId: t.arg.id(), first: t.arg.int(), after: t.arg.string(), before: t.arg.string() },
      extensions: { access: { api: 'store', scope: 'store-seller', permission: 'orders.refund', target: 'none' } },
      resolve: (_, args, ctx) => refunds(ctx).ledger(args.supplierId ? String(args.supplierId).toLowerCase() : null, storePage(args)),
    }),
    mySales: t.field({
      type: SalePage,
      args: { first: t.arg.int(), after: t.arg.string(), before: t.arg.string() },
      extensions: { access: { api: 'store', scope: 'store-seller', permission: 'sales.read', target: 'none' } },
      resolve: async (_, args, ctx) => {
        const window = storePage(args)
        return pageOf(await service(ctx).sales(window), window, (s) => ({ occurredAt: s.placed_at, id: s.id }))
      },
    }),
    orderExport: t.field({ type: OrderExport, nullable: true, args: { id: t.arg.id({ required: true }) }, extensions: { access: { ...read, blockedFor: ['support'] } }, resolve: (_, { id }, ctx) => exportsOf(ctx).read(String(id)) }),
    orderExports: t.field({ type: [OrderExport], extensions: { access: { ...read, blockedFor: ['support'] } }, resolve: (_, __, ctx) => exportsOf(ctx).recent() }),
    // The chips' counts (FIRST-RELEASE §19: counts come from their own query); a supplier's are its own parts'.
    orderCounts: t.field({ type: Counts, extensions: { access: { ...read, machine: true } }, resolve: (_, __, ctx) => service(ctx).counts() }),
    order: t.field({
      type: Order,
      nullable: true,
      args: { id: t.arg.id({ required: true }) },
      extensions: { access: { ...read, machine: true } },
      resolve: (_, args, ctx) => service(ctx).detail(String(args.id).toLowerCase()),
    }),
  }))

  const ShipLine = builder.inputType('ShipLineInput', { fields: (t) => ({ lineId: t.id({ required: true }), quantity: t.int({ required: true }) }) })
  // The merchant side's `orders.write` includes fulfilment and its seats hold `orders.fulfil` with it (ACCESS §5.1); a supplier's tier
  // grants it for its own part, which a past-due store's suppliers keep doing (#337).
  const fulfil = { api: 'store', scope: 'store-seller', permission: 'orders.fulfil', target: 'none' } as const
  // Owner and Manager, and the vendor-orders-fulfil tier on its own lines (ACCESS §5.1, §5.2).
  const refundsAccess = { api: 'store', scope: 'store-seller', permission: 'orders.refund', target: 'none' } as const
  const ReturnReason = builder.enumType('ReturnReason', { values: returnReasons })
  const RefundReason = builder.enumType('RefundReason', { values: refundReasons })
  const CancelReason = builder.enumType('OrderCancelReason', { values: cancelReasons })
  const RefundLineInput = builder.inputType('RefundLineInput', {
    fields: (t) => ({ lineId: t.id({ required: true }), quantity: t.int({ required: true }), amount: t.string() }),
  })

  builder.mutationFields((t) => ({
    // Per line and quantity, from one of the caller's locations; partial is normal. Answers the shipments made, one a part.
    shipItems: t.idList({
      args: {
        orderId: t.arg.id({ required: true }),
        warehouseId: t.arg.id({ required: true }),
        lines: t.arg({ type: [ShipLine], required: true }),
        courierName: t.arg.string(),
        trackingNumber: t.arg.string(),
        trackingUrl: t.arg.string(),
      },
      extensions: { access: { ...fulfil, audit: fulfilmentAudit.shipped } },
      resolve: async (_, args, ctx) =>
        shipped(
          await shipping(ctx).ship({
            orderId: String(args.orderId).toLowerCase(),
            warehouseId: String(args.warehouseId).toLowerCase(),
            lines: args.lines.map((l) => ({ lineId: String(l.lineId), quantity: l.quantity })),
            courierName: args.courierName ?? null,
            trackingNumber: args.trackingNumber ?? null,
            trackingUrl: args.trackingUrl ?? null,
          }),
        ),
    }),
    // One part's lines in one parcel, its label bought through the store's courier, or the order sent to Shipping Xpress; answers the shipment.
    bookLabel: t.id({
      args: { orderId: t.arg.id({ required: true }), warehouseId: t.arg.id({ required: true }), lines: t.arg({ type: [ShipLine], required: true }), courier: t.arg.string({ required: true }) },
      extensions: { access: { ...fulfil, audit: fulfilmentAudit.shipped } },
      resolve: async (_, args, ctx) =>
        shipped(
          await (await labels(ctx)).bookLabel({
            orderId: String(args.orderId).toLowerCase(),
            warehouseId: String(args.warehouseId).toLowerCase(),
            lines: args.lines.map((l) => ({ lineId: String(l.lineId), quantity: l.quantity })),
            courier: args.courier,
          }),
        ),
    }),
    requestPickup: t.boolean({
      args: { shipmentId: t.arg.id({ required: true }) },
      extensions: { access: { ...fulfil, audit: fulfilmentAudit.pickupRequested } },
      resolve: async (_, args, ctx) => shipped(await (await labels(ctx)).requestPickup(String(args.shipmentId).toLowerCase())),
    }),
    addTracking: t.boolean({
      args: { shipmentId: t.arg.id({ required: true }), courierName: t.arg.string(), trackingNumber: t.arg.string({ required: true }), trackingUrl: t.arg.string() },
      extensions: { access: { ...fulfil, audit: fulfilmentAudit.trackingAdded } },
      resolve: async (_, args, ctx) =>
        shipped(await shipping(ctx).addTracking(String(args.shipmentId).toLowerCase(), { courierName: args.courierName ?? null, trackingNumber: args.trackingNumber, trackingUrl: args.trackingUrl ?? null })),
    }),
    // The store's (orders.refund): shipped lines on their way back, to each owner's location by its part's mode.
    startReturn: t.id({
      args: { orderId: t.arg.id({ required: true }), lines: t.arg({ type: [ShipLine], required: true }), reason: t.arg({ type: ReturnReason, required: true }), note: t.arg.string() },
      extensions: { access: { ...refundsAccess, scope: 'store', audit: refundAudit.returnStarted } },
      resolve: async (_, args, ctx) =>
        refunded(await refunds(ctx).startReturn({ orderId: String(args.orderId).toLowerCase(), lines: args.lines.map((l) => ({ lineId: String(l.lineId), quantity: l.quantity })), reason: args.reason, note: args.note ?? null })),
    }),
    receiveReturn: t.boolean({
      args: { returnId: t.arg.id({ required: true }) },
      extensions: { access: { ...refundsAccess, scope: 'store', audit: refundAudit.returnReceived } },
      resolve: async (_, args, ctx) => refunded(await refunds(ctx).receiveReturn(String(args.returnId).toLowerCase())),
    }),
    cancelReturn: t.boolean({
      args: { returnId: t.arg.id({ required: true }) },
      extensions: { access: { ...refundsAccess, scope: 'store', audit: refundAudit.returnCancelled } },
      resolve: async (_, args, ctx) => refunded(await refunds(ctx).cancelReturn(String(args.returnId).toLowerCase())),
    }),
    // Per line, one refund an owner; the money goes back on the payment it came in on. Answers the refunds made.
    refund: t.idList({
      args: {
        orderId: t.arg.id({ required: true }),
        returnId: t.arg.id(),
        lines: t.arg({ type: [RefundLineInput], required: true }),
        extra: t.arg.string(),
        reason: t.arg({ type: RefundReason, required: true }),
        note: t.arg.string(),
        restock: t.arg.boolean(),
        override: t.arg.boolean(),
      },
      extensions: { access: { ...refundsAccess, audit: refundAudit.issued } },
      resolve: async (_, args, ctx) =>
        refunded(
          await refunds(ctx).refund({
            orderId: String(args.orderId).toLowerCase(),
            returnId: args.returnId ? String(args.returnId).toLowerCase() : null,
            lines: args.lines.map((l) => ({ lineId: String(l.lineId), quantity: l.quantity, amount: l.amount ?? null })),
            extra: args.extra ?? null,
            reason: args.reason,
            note: args.note ?? null,
            restock: args.restock ?? false,
            override: args.override ?? false,
          }),
        ),
    }),
    // An order nothing has left from (orders.write, ACCESS §5.1): its stock released and everything paid given back.
    cancelOrder: t.boolean({
      args: { orderId: t.arg.id({ required: true }), reason: t.arg({ type: CancelReason, required: true }) },
      extensions: { access: { api: 'store', scope: 'store', permission: 'orders.write', target: 'none', audit: refundAudit.cancelled } },
      resolve: async (_, args, ctx) => refunded(await refunds(ctx).cancel(String(args.orderId).toLowerCase(), args.reason)),
    }),
    // A job: the file is read back with orderExport(id). An export is a read, so a read-only store allows it.
    exportOrders: t.id({
      args: { filter: t.arg({ type: Filter }), search: t.arg.string() },
      // A support session never takes the shoppers' details away (ACCESS §8).
      extensions: { access: { ...read, whileReadOnly: true, blockedFor: ['support'], audit: orderExportAudit } },
      resolve: async (_, args, ctx) => {
        if (actingCaller(ctx).context.caller.kind === 'support') throw forbidden()
        const result = await exportsOf(ctx).request({ filter: filterOf(args.filter), search: args.search ?? null })
        if (!result.ok) throw new GraphQLError('That filter doesn’t work.', { extensions: { code: result.reason } })
        return result.jobId
      },
    }),
    addOrderNote: t.boolean({
      args: { orderId: t.arg.id({ required: true }), note: t.arg.string({ required: true }) },
      extensions: { access: { api: 'store', scope: 'store', permission: 'orders.write', target: 'none', audit: ordersAudit.noteAdded } },
      resolve: async (_, args, ctx) => answered(await service(ctx).addNote(String(args.orderId).toLowerCase(), args.note)),
    }),
  }))
  return { Address }
}
