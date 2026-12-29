import { GraphQLError } from 'graphql'
import { agentLabelOf } from '#core/agents'
import { logEvent } from '#core/log'
import type { Page } from '#core/paging'
import type { PaymentStart } from '#core/payments'
import { appPaymentInput, checkoutAudit, createCheckout, returnRequestedAudit, type AppPaymentInput, type CheckoutDeps, type CheckoutResult, type PaymentOption, type PlacedOrder, type ShopOrderRow, type ShopOrderSummaryRow } from '#engine/modules/checkout/index'
import { downloadUrl } from '#engine/modules/deliveries/index'
import { invoiceLinkSeconds, invoiceUrl } from '#engine/modules/invoices/index'
import { paymentModeOf, shopOf, stripeTaxOf, type ShopContext } from './access'
import type { ShopBuilder } from './builder'
import type { registerCart } from './cart'
import { registerDelivery, trackingOf } from './delivery'

// Paying for a cart (FIRST-RELEASE §19 Shop API `paymentOptions`, `checkout`, `order`): the ways the store takes payment,
// placing the order with one, and the shopper's own order afterwards.

const words: Record<string, string> = {
  NOT_READY: 'There’s something to finish before you pay.',
  METHOD_UNAVAILABLE: 'This shop doesn’t take that payment.',
  ALREADY_PLACED: 'This order has already been placed.',
  OUT_OF_STOCK: 'Something in your cart has just sold out. Check your cart and try again.',
  NOT_FOUND: 'Your cart has expired. Add something to start again.',
  PAYMENT_UNAVAILABLE: 'We couldn’t reach the payment provider. Try again in a minute.',
  ALREADY_PAID: 'This order is already paid.',
  PAYMENT_PENDING: 'Your earlier payment is still going through. Check back in a few minutes.',
  MODE_MISMATCH: 'This order is paid for on the shop it was placed on.',
  PAYMENT_MISMATCH: 'The shop needs to check this payment before you pay again. Contact the shop.',
  NOT_PENDING: 'This order isn’t waiting for a card payment.',
  PHONE_REQUIRED: 'Add your mobile number to pay this way.',
  CART_CHANGED: 'Your cart changed while you were paying. Check it and pay again.',
  OFFER_CHANGED: 'An offer in your cart has just ended or been used up. Check your cart and pay again.',
  SIGNED_OUT: 'Sign in first.',
  AGE_CONFIRMATION_REQUIRED: 'Please confirm you’re 18 or over before you order.',
  INVALID_APP_PAYMENT: 'That app payment request isn’t valid.',
  INVALID_CURSOR: 'That page cursor isn’t valid.',
  AGENTS_OFF: 'This shop doesn’t take orders from AI agents. Open the shop’s own website to buy.',
  INVALID_INPUT: 'Check the items, how many of each, the reason and the note, then ask again.',
  NOT_SHIPPED: 'Only items that have been sent can be returned.',
  RETURNS_CLOSED: 'This order can no longer be returned. Contact the shop.',
}

/** One technical log line for a refused checkout call: the operation and its reason, with the request and the store, and nothing of the cart, the amount or the shopper (LOGGING §9). A payment provider's failure reaches here as its refusal's code. */
const logRefusal = (ctx: ShopContext, operation: string, code: string): void =>
  logEvent({ event: 'checkout_refused', api: 'shop', requestId: ctx.facts.requestId, storeId: ctx.shopper?.context.storeId ?? null, code: `${operation}:${code}` })

const answered = <T>(ctx: ShopContext, operation: string, result: CheckoutResult<T>): T => {
  if (result.ok) return result.value
  logRefusal(ctx, operation, result.reason)
  throw new GraphQLError(words[result.reason] ?? words['NOT_READY'] ?? '', { extensions: { code: result.reason, ...(result.problems ? { problems: result.problems } : {}) } })
}

const appPaymentOf = (ctx: ShopContext, operation: string, input: { scheme: string; stripeApiVersion?: string | null | undefined } | null | undefined): AppPaymentInput | undefined => {
  if (!input) return undefined
  const parsed = appPaymentInput.safeParse(input)
  if (!parsed.success) {
    logRefusal(ctx, operation, 'INVALID_APP_PAYMENT')
    throw new GraphQLError(words['INVALID_APP_PAYMENT'] ?? '', { extensions: { code: 'INVALID_APP_PAYMENT' } })
  }
  return parsed.data
}

/** What checking out needs from this request: Fastrr (./fastrr.ts) starts from the same. */
export const checkoutDepsOf = async (ctx: ShopContext): Promise<CheckoutDeps> => {
  const { sql, shopper } = shopOf(ctx)
  const couriers = ctx.couriers ? await ctx.couriers.forStore(shopper.context.storeId) : null
  return {
    sql,
    context: shopper.context,
    language: shopper.language,
    currency: shopper.currency,
    marketId: shopper.marketId,
    features: shopper.features,
    couriers,
    stripeTax: stripeTaxOf(ctx),
    activity: ctx.activity,
    facts: ctx.facts,
    now: ctx.now,
    country: shopper.country,
    mode: paymentModeOf(shopper),
    gateways: ctx.payments?.gateways ?? {},
    secrets: ctx.secrets ?? null,
    // Cashfree and PhonePe send the shopper back to the storefront's order page, which asks confirmPayment (#313).
    returnUrl: (orderId) => `${ctx.origin}/order/${orderId}/`,
    paymentTitle: shopper.storeName ?? new URL(ctx.origin).hostname,
    // `storefront.catalog_version` alone: a converting store's also ends in its exchange rates' date.
    catalogVersion: shopper.catalogVersion.split('.')[0] ?? null,
  }
}

const checkoutOf = async (ctx: ShopContext) => createCheckout(await checkoutDepsOf(ctx))

export const registerCheckout = (shop: ShopBuilder, Address: ReturnType<typeof registerCart>['Address']) => {
  const { builder, money, pageInfo } = shop
  const { Delivery } = registerDelivery(shop)
  const Option = builder.objectRef<PaymentOption>('ShopPaymentOption').implement({
    fields: (t) => ({
      // stripe, paypal, razorpay, cashfree, phonepe, cod or bank_transfer: what placeOrder takes.
      provider: t.exposeString('provider'),
      kind: t.exposeString('kind'),
      instructions: t.exposeString('instructions', { nullable: true }),
      // The mode of the keys this method uses (storefront PREVIEW.md §5 step 6).
      mode: t.exposeString('mode'),
      // The provider's publishable key or client id, where its own button or field needs one.
      publicKey: t.exposeString('publicKey', { nullable: true }),
    }),
  })
  // Only what the storefront needs to take this payment: a client secret is the PaymentIntent's own, never a key.
  const Start = builder.objectRef<PaymentStart>('ShopPaymentStart').implement({
    fields: (t) => ({
      providerRef: t.exposeString('providerRef'),
      publicKey: t.exposeString('publicKey', { nullable: true }),
      accountId: t.exposeString('accountId', { nullable: true }),
      clientSecret: t.exposeString('clientSecret', { nullable: true }),
      sessionId: t.exposeString('sessionId', { nullable: true }),
      // PhonePe's page, or PayPal's approval page for the app.
      redirectUrl: t.exposeString('redirectUrl', { nullable: true }),
      // A payment link's page on the provider's own site, for the customer to pay on (placeOrder's paymentLink; docs/api/AGENTS.md §4).
      paymentUrl: t.string({ nullable: true, resolve: (p) => p.paymentUrl ?? null }),
      // For the app's Stripe sheet, a signed-in shopper's only: their Customer and the ephemeral key's secret, which lasts an hour.
      customerId: t.exposeString('customerId', { nullable: true }),
      ephemeralKeySecret: t.exposeString('ephemeralKeySecret', { nullable: true }),
      // For the app's Razorpay, Cashfree and PhonePe sheets: what is due now, the storefront's mode (the SDK's environment),
      // and for PhonePe its own order id and the order token (publicKey is then the merchant id).
      amount: t.field({ type: money, nullable: true, resolve: (p) => p.amount ?? null }),
      mode: t.string({ nullable: true, resolve: (p) => p.mode ?? null }),
      providerOrderId: t.exposeString('providerOrderId', { nullable: true }),
      token: t.exposeString('token', { nullable: true }),
      // How long the shopper has before the order is let go unpaid; Razorpay's window is opened with it (THIRD-PARTY-ACCESS §3.1).
      payWithinSeconds: t.int({ nullable: true, resolve: (p) => p.payWithinSeconds ?? null }),
    }),
  })
  // What the shop app sends to pay with a provider's own sheet; web calls leave it out and nothing changes.
  const AppPayment = builder.inputType('ShopAppPaymentInput', {
    fields: (t) => ({ scheme: t.string({ required: true }), stripeApiVersion: t.string() }),
  })
  const Placed = builder.objectRef<PlacedOrder>('ShopPlacedOrder').implement({
    fields: (t) => ({
      orderId: t.exposeID('orderId'),
      number: t.exposeString('number'),
      total: t.field({ type: money, resolve: (p) => p.total }),
      provider: t.exposeString('provider'),
      // A transfer's bank details, to show with the order number.
      instructions: t.exposeString('instructions', { nullable: true }),
      // A card provider's payment to take now; null for the ways paid later.
      payment: t.field({ type: Start, nullable: true, resolve: (p) => p.payment }),
      // When the order is let go unpaid: a day for a card, 3 days for a transfer; null when nothing is due now.
      payBy: t.string({ nullable: true, resolve: (p) => p.payBy?.toISOString() ?? null }),
    }),
  })
  const OrderGift = builder.objectRef<NonNullable<ShopOrderRow['lines'][number]['gift']>>('ShopOrderGift').implement({
    fields: (t) => ({ recipientName: t.exposeString('recipientName'), recipientEmail: t.exposeString('recipientEmail'), sendOn: t.exposeString('sendOn', { nullable: true }) }),
  })
  type Download = ShopOrderRow['downloads'][number] & { url: string | null }
  const DownloadType = builder.objectRef<Download>('ShopOrderDownload').implement({
    fields: (t) => ({
      name: t.exposeString('name'),
      // Signed for this shop; null where links can't be signed here.
      url: t.exposeString('url', { nullable: true }),
      usesLeft: t.exposeInt('uses_left'),
      expiresAt: t.string({ resolve: (d) => new Date(d.expires_at).toISOString() }),
    }),
  })
  const Key = builder.objectRef<ShopOrderRow['keys'][number]>('ShopOrderLicenceKey').implement({ fields: (t) => ({ name: t.exposeString('name'), key: t.exposeString('key') }) })
  type Answer = NonNullable<ShopOrderRow['lines'][number]['answers']>[number]
  const OrderAnswerChoice = builder.objectRef<NonNullable<Answer['choices']>[number]>('ShopOrderAnswerChoice').implement({
    fields: (t) => ({ choiceId: t.exposeID('choice'), label: t.exposeString('label'), quantity: t.exposeInt('quantity'), free: t.exposeInt('free') }),
  })
  const OrderAnswer = builder.objectRef<Answer & { currency: string }>('ShopOrderAnswer').implement({
    fields: (t) => ({
      questionId: t.exposeID('question'),
      question: t.exposeString('label'),
      kind: t.string({ resolve: (a) => a.kind.toUpperCase() }),
      choices: t.field({ type: [OrderAnswerChoice], resolve: (a) => a.choices ?? [] }),
      text: t.string({ nullable: true, resolve: (a) => a.text ?? null }),
      uploads: t.idList({ resolve: (a) => a.uploads ?? [] }),
      amount: t.field({ type: money, resolve: (a) => ({ amount: BigInt(a.amount), currency: a.currency }) }),
      per: t.string({ nullable: true, resolve: (a) => a.per?.toUpperCase() ?? null }),
    }),
  })
  const Line = builder.objectRef<ShopOrderRow['lines'][number] & { currency: string }>('ShopOrderLine').implement({
    fields: (t) => ({
      // What requestReturn names.
      id: t.exposeID('id'),
      name: t.exposeString('name'),
      gift: t.field({ type: OrderGift, nullable: true, resolve: (l) => l.gift }),
      versionName: t.exposeString('version_name', { nullable: true }),
      quantity: t.exposeInt('quantity'),
      unitPrice: t.field({ type: money, resolve: (l) => ({ amount: BigInt(l.unit_amount), currency: l.currency }) }),
      lineTotal: t.field({ type: money, resolve: (l) => ({ amount: BigInt(l.line_total_amount), currency: l.currency }) }),
      // The answers as placed (#1368): what the shopper chose and what each added; empty on most lines.
      answers: t.field({ type: [OrderAnswer], resolve: (l) => (l.answers ?? []).map((a) => ({ ...a, currency: l.currency })) }),
    }),
  })
  const Discount = builder.objectRef<ShopOrderRow['discounts'][number] & { currency: string }>('ShopOrderDiscount').implement({
    fields: (t) => ({ name: t.exposeString('label', { nullable: true }), amount: t.field({ type: money, resolve: (d) => ({ amount: BigInt(d.amount), currency: d.currency }) }) }),
  })
  const Shipment = builder.objectRef<ShopOrderRow['shipments'][number]>('ShopShipment').implement({
    fields: (t) => ({
      courierName: t.exposeString('courier_name', { nullable: true }),
      trackingNumber: t.exposeString('tracking_number', { nullable: true }),
      trackingUrl: t.exposeString('tracking_url', { nullable: true }),
      shippedAt: t.string({ resolve: (s) => new Date(s.shipped_at).toISOString() }),
    }),
  })
  const CardPayment = builder.objectRef<NonNullable<ShopOrderRow['card_payment']>>('ShopCardPayment').implement({
    fields: (t) => ({ provider: t.exposeString('provider'), transactionId: t.exposeString('transaction_id') }),
  })
  const Invoice = builder.objectRef<{ number: string; url: string }>('ShopOrderInvoice').implement({
    fields: (t) => ({
      number: t.exposeString('number'),
      // Signed for this shop and good for an hour: ask the order again for a fresh one.
      url: t.exposeString('url'),
    }),
  })
  const Order = builder.objectRef<ShopOrderRow>('ShopOrder').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      number: t.exposeString('number'),
      // placed or cancelled.
      state: t.exposeString('state'),
      paymentState: t.exposeString('payment_state'),
      paymentMethod: t.exposeString('payment_method', { nullable: true }),
      // The provider and its id for the captured card payment (Razorpay, Cashfree); null before payment and for any other.
      cardPayment: t.field({ type: CardPayment, nullable: true, resolve: (o) => o.card_payment }),
      placedAt: t.string({ resolve: (o) => new Date(o.placed_at).toISOString() }),
      paymentDueBy: t.string({ nullable: true, resolve: (o) => (o.payment_due_by ? new Date(o.payment_due_by).toISOString() : null) }),
      // courier, flat or pickup: the storefront words flat delivery and collection in the shopper's language.
      shippingOption: t.exposeString('shipping_option', { nullable: true }),
      // A courier's own service name, e.g. "Delhivery Surface"; null otherwise.
      shippingMethod: t.exposeString('shipping_method_label', { nullable: true }),
      lines: t.field({ type: [Line], resolve: (o) => o.lines.map((l) => ({ ...l, currency: o.currency })) }),
      subtotal: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.subtotal_amount), currency: o.currency }) }),
      // What the offers took off, delivery's included; `discounts` names each as the shopper saw it.
      discount: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.discount_amount), currency: o.currency }) }),
      discounts: t.field({ type: [Discount], resolve: (o) => o.discounts.map((d) => ({ ...d, currency: o.currency })) }),
      shipping: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.shipping_amount), currency: o.currency }) }),
      tax: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.tax_amount), currency: o.currency }) }),
      pricesIncludeTax: t.exposeBoolean('tax_inclusive'),
      total: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.total_amount), currency: o.currency }) }),
      // What a gift card paid of the total; the rest is the order's payment.
      giftCard: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.gift_card_amount), currency: o.currency }) }),
      // A paid order's downloads and the keys it took (CATALOG T14); none before payment.
      downloads: t.field({
        type: [DownloadType],
        resolve: async (o, _, ctx) => {
          const signer = ctx.downloadLinks ?? null
          const host = new URL(ctx.origin).host
          const storeId = ctx.shopper?.context.storeId ?? ''
          return Promise.all(o.downloads.map(async (d) => ({ ...d, url: signer ? await downloadUrl(signer, host, storeId, d.id) : null })))
        },
      }),
      licenceKeys: t.field({ type: [Key], resolve: (o) => o.keys }),
      // An own-delivery order's delivery, for its own customer or a guest with its token (DELIVERY §7); null for any other order.
      delivery: t.field({ type: Delivery, nullable: true, resolve: (o, _, ctx) => trackingOf(ctx).read(o.id) }),
      shippingAddress: t.field({ type: Address, nullable: true, resolve: (o) => o.shipping_address }),
      // A courier order's parcels on their way to the shopper (DATA-MODEL §7.6); empty for any other order.
      shipments: t.field({ type: [Shipment], resolve: (o) => o.shipments }),
      // The GST/VAT invoice, issued when the order is confirmed; null until then, or where links can't be signed here.
      invoice: t.field({
        type: Invoice,
        nullable: true,
        resolve: async (o, _, ctx) => {
          const signer = ctx.downloadLinks ?? null
          if (!o.invoice_number || !signer || !ctx.shopper) return null
          const expires = new Date(ctx.now().getTime() + invoiceLinkSeconds.page * 1000)
          return { number: o.invoice_number, url: await invoiceUrl(signer, new URL(ctx.origin).host, ctx.shopper.context.storeId, o.id, expires) }
        },
      }),
    }),
  })
  // A row of the account's order history: only what the list shows, never an order's lines, downloads or keys.
  const Summary = builder.objectRef<ShopOrderSummaryRow>('ShopOrderSummary').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      number: t.exposeString('number'),
      state: t.exposeString('state'),
      paymentState: t.exposeString('payment_state'),
      paymentMethod: t.exposeString('payment_method', { nullable: true }),
      placedAt: t.string({ resolve: (o) => new Date(o.placed_at).toISOString() }),
      pricesIncludeTax: t.exposeBoolean('tax_inclusive'),
      itemCount: t.exposeInt('item_count'),
      total: t.field({ type: money, resolve: (o) => ({ amount: BigInt(o.total_amount), currency: o.currency }) }),
    }),
  })
  const SummaryPage = builder.objectRef<Page<ShopOrderSummaryRow>>('ShopOrderSummaryPage').implement({
    fields: (t) => ({ nodes: t.field({ type: [Summary], resolve: (p) => p.nodes }), pageInfo: t.field({ type: pageInfo, resolve: (p) => p.pageInfo }) }),
  })

  const access = { api: 'shop', scope: 'shop', permission: null } as const
  const ReturnLineInput = builder.inputType('ShopReturnLineInput', { fields: (t) => ({ lineId: t.id({ required: true }), quantity: t.int({ required: true }) }) })

  builder.queryFields((t) => ({
    paymentOptions: t.field({ type: [Option], extensions: { access }, resolve: async (_, __, ctx) => (await checkoutOf(ctx)).options() }),
    // The shopper's own order: its account's, or a guest's with the cart token it was placed with.
    order: t.field({ type: Order, nullable: true, args: { id: t.arg.id({ required: true }) }, extensions: { access }, resolve: async (_, args, ctx) => (await checkoutOf(ctx)).order(String(args.id)) }),
    // The signed-in shopper's own orders, newest first, at most 50 a page; a guest order only once a sign-in has linked it (ACCESS §2.1).
    orderHistory: t.field({
      type: SummaryPage,
      args: { first: t.arg.int(), after: t.arg.string() },
      extensions: { access },
      resolve: async (_, args, ctx) => {
        const page = await (await checkoutOf(ctx)).orderHistory(args)
        if (!page.ok) {
          logRefusal(ctx, 'orderHistory', page.reason)
          throw new GraphQLError(words[page.reason] ?? '', { extensions: { code: page.reason } })
        }
        return page.value
      },
    }),
  }))
  builder.mutationFields((t) => ({
    // "Pay": a ready cart becomes an order paid this way; refused as NOT_READY with `problems` until checkout is complete.
    placeOrder: t.field({
      type: Placed,
      // paymentLink: a page on the provider's site for an agent to hand its customer; the order is an agent's (docs/api/AGENTS.md §4).
      args: { provider: t.arg.string({ required: true }), app: t.arg({ type: AppPayment }), ageConfirmed: t.arg.boolean(), paymentLink: t.arg.boolean() },
      extensions: { access: { ...access, audit: checkoutAudit.placed } },
      resolve: async (_, args, ctx) => {
        if (args.provider.length > 40) {
          logRefusal(ctx, 'placeOrder', 'METHOD_UNAVAILABLE')
          throw new GraphQLError(words['METHOD_UNAVAILABLE'] ?? '', { extensions: { code: 'METHOD_UNAVAILABLE' } })
        }
        const link = args.paymentLink === true
        if (link && !shopOf(ctx).shopper.agentAccess) {
          logRefusal(ctx, 'placeOrder', 'AGENTS_OFF')
          throw new GraphQLError(words['AGENTS_OFF'] ?? '', { extensions: { code: 'AGENTS_OFF' } })
        }
        const app = appPaymentOf(ctx, 'placeOrder', args.app)
        const options = link ? { link, source: 'agent' as const, agent: ctx.agent ?? agentLabelOf(ctx.facts.userAgent) } : { source: app ? ('app' as const) : ('storefront' as const) }
        return answered(ctx, 'placeOrder', await (await checkoutOf(ctx)).place(args.provider, app, args.ageConfirmed === true, options))
      },
    }),
    // Back from paying: the card payment read back from its provider, and the order as it is now.
    confirmPayment: t.field({
      type: Order,
      nullable: true,
      args: { orderId: t.arg.id({ required: true }) },
      extensions: { access: { ...access, unlogged: 'payment_return' } },
      resolve: async (_, args, ctx) => (await checkoutOf(ctx)).confirm(String(args.orderId)),
    }),
    // "Try again" after a declined card: a new attempt for the same order.
    payOrder: t.field({
      type: Start,
      args: { orderId: t.arg.id({ required: true }), app: t.arg({ type: AppPayment }) },
      extensions: { access: { ...access, audit: checkoutAudit.retried } },
      resolve: async (_, args, ctx) => answered(ctx, 'payOrder', await (await checkoutOf(ctx)).pay(String(args.orderId), appPaymentOf(ctx, 'payOrder', args.app))),
    }),
    // The shopper's own order, cancelled while unpaid and unshipped (storefront ARCHITECTURE §2.1); a paid one is the store's.
    cancelMyOrder: t.boolean({
      args: { orderId: t.arg.id({ required: true }) },
      extensions: { access: { ...access, audit: checkoutAudit.cancelled } },
      resolve: async (_, args, ctx) => answered(ctx, 'cancelMyOrder', await (await checkoutOf(ctx)).cancelOwn(String(args.orderId), { agent: ctx.agent ?? null })),
    }),
    // A return asked for on shipped lines within the store's window, for the store to receive and refund (docs/api/AGENTS.md §5).
    requestReturn: t.string({
      args: { orderId: t.arg.id({ required: true }), lines: t.arg({ type: [ReturnLineInput], required: true }), reason: t.arg.string({ required: true }), note: t.arg.string() },
      extensions: { access: { ...access, audit: returnRequestedAudit } },
      resolve: async (_, args, ctx) => {
        const input = { orderId: String(args.orderId), lines: args.lines.map((l) => ({ lineId: String(l.lineId), quantity: l.quantity })), reason: args.reason, note: args.note ?? null }
        return answered(ctx, 'requestReturn', await (await checkoutOf(ctx)).requestReturn(input, { agent: ctx.agent ?? null })).number
      },
    }),
  }))
}
