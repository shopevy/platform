import { cancelOrderDelivery, createOwnDelivery } from '#engine/modules/ownDelivery/index'
import type postgres from 'postgres'
import { z } from 'zod'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import type { SecretBox } from '#auth/secretBox'
import { isUuid } from '#core/ids'
import { logEvent } from '#core/log'
import type { Money } from '#core/money'
import { pageOf, pageWindow, type Page, type PageRequest } from '#core/paging'
import { isCardProvider, PaymentNeedsPhone, PaymentRefused, PaymentUnavailable, type AppPayment, type CardProvider, type OAuthConnect, type PaymentGateways, type PaymentMode, type PaymentStart } from '#core/payments'
import type { FastrrApi } from '#core/fastrr'
import type { TenantContext } from '#core/tenancy'
import { serialise, withScope, withSystemScope, type ScopedSql } from '#db/scoped/index'
import {
  insertPayment,
  lockCart,
  cancelOrder,
  lockPlacedOrder,
  releaseStock,
  orderIsTest,
  recordPaid,
  reserveLine,
  selectCatalogVersion,
  selectCustomerOrders,
  selectPayable,
  selectShopOrder,
  type OrderSource,
  type ShopOrderSummaryRow,
  selectSnapshotVersions,
  takeOrderNumber,
  writeSnapshot,
  type PaymentAccountRow,
  type SnapshotLine,
  type SnapshotVersionRow,
} from '#db/scoped/orders'
import { queueOrderUpdate } from '#db/scoped/orderUpdates'
import { queueStoreEvent } from '#db/scoped/storeEvents'
import { recoverCarts } from '#engine/modules/cartReminders/index'
import { claimCode, claimUse, insertUsage, selectShopperUses } from '#db/scoped/promotions'
import { failPendingPayments, selectGatewayAccount, selectLatestPayment } from '#db/scoped/payments'
import { createCartService, type CartDeps, type CartView, type CheckoutProblem } from '#engine/modules/cart/index'
import { ensureGuestCustomer } from '#engine/modules/customers/index'
import { deliverOrder } from '#engine/modules/deliveries/index'
import { snapshotLinesOf } from './snapshot'
import { anythingShipped, defaultWarehousesOf, insertReturn, lockLinesToRefund, lockOrderToRefund, returnReasons, selectReturnWindowStart, type LineToRefundRow } from '#db/scoped/refunds'
import { selectReturnPolicy } from '#db/scoped/agentSettings'
import { lockUsableGiftCard, redeemGiftCard, setCartGiftCard } from '#db/scoped/giftCards'
import type { StripeTaxDeps } from '#engine/modules/tax/index'
import { closeLatestAttempt, settleOrder, type SettleDeps } from './payments'
import { cardPaymentMs, isManual, kindOf, openAccount, paymentProviders, providersFor, providersIn, transferDaysMs, type PaymentKind, type PaymentProvider } from './providers'

// Placing an order and paying for it (SAPI 10; PLATFORM-PROMPT §5.4 Payments). The cart is priced as its shopper, then the
// snapshot, number, held stock and payment are written in system scope, as nothing a shopper writes may be a price or state.

export { applyOutcome, closeLatestAttempt, handleMerchantStripeEvent, paymentAudit, releaseUnpaidOrders, settleFromWebhook, settleOrder, settlePayment, type KeyedWebhookOutcome, type MerchantEventOutcome, type SettleDeps, type Settled } from './payments'
export { cardPaymentMs, isManual, isPaymentProvider, openAccount, paymentProviders, providersFor, transferDaysMs, type PaymentProvider } from './providers'
export { snapshotLinesOf } from './snapshot'
export { createPaymentSetup, finishConnectMs, paymentSetupAudit, type ConnectInput, type PaymentSetupDeps, type PaymentSetupView } from './setup'
export type { OrderSource, ShopOrderRow, ShopOrderSummaryRow } from '#db/scoped/orders'

/** What the Worker wires in for payments: the card adapters, Connect Stripe, and Stripe Tax in each mode (null where unset). */
export interface PaymentWiring {
  gateways: PaymentGateways
  stripeConnect: OAuthConnect | null
  stripeTax: (mode: PaymentMode) => StripeTaxDeps['calculate'] | null
  /** A store's own webhook address for a provider account on the hooks host. */
  webhookUrl: (provider: string, accountId: string) => string
  /** Shiprocket Checkout's calls (THIRD-PARTY-ACCESS §3.1), and the store's address for its order webhook. */
  fastrr?: { api: FastrrApi; webhookUrl: (storeId: string) => string } | null
}

/** Placing an order a gift card pays for in full (Shop API `placeOrder(provider: "gift_card")`). */
export const giftCardMethod = 'gift_card'
const giftCardOption = { provider: giftCardMethod, kind: 'other', instructions: null } as const

/** The most orders one page of the shopper's order history holds (ui/store/FIRST-RELEASE, Shop API). */
export const maxOrderHistoryPage = 50

export const checkoutAudit = { placed: 'order.placed', retried: 'order.payment_retried', markedPaid: 'order.marked_paid', cancelled: 'order.cancelled' } as const

export const returnRequestedAudit = 'order.return_requested'

export type CheckoutRefusal = 'INVALID_INPUT' | 'NOT_SHIPPED' | 'RETURNS_CLOSED' | 'OFFER_CHANGED' | 'NOT_READY' | 'METHOD_UNAVAILABLE' | 'PHONE_REQUIRED' | 'PAYMENT_UNAVAILABLE' | 'ALREADY_PLACED' | 'ALREADY_PAID' | 'PAYMENT_MISMATCH' | 'PAYMENT_PENDING' | 'MODE_MISMATCH' | 'CART_CHANGED' | 'READ_ONLY' | 'OUT_OF_STOCK' | 'NOT_FOUND' | 'NOT_PENDING' | 'AGE_CONFIRMATION_REQUIRED'
export type CheckoutResult<T> = { ok: true; value: T } | { ok: false; reason: CheckoutRefusal; problems?: CheckoutProblem[] }

class Refused extends Error {
  constructor(
    readonly reason: CheckoutRefusal,
    readonly problems?: CheckoutProblem[],
  ) {
    super(reason)
  }
}

// A custom scheme only: a web or script scheme here would send a shopper's PayPal approval somewhere that isn't an app.
const unsafeSchemes = new Set(['http', 'https', 'javascript', 'data', 'file', 'ftp', 'blob', 'about', 'vbscript', 'ws', 'wss', 'mailto', 'tel', 'sms', 'intent'])

/** What the shop app sends to pay with a provider's native sheet (mobile-app/shop/ARCHITECTURE §4). */
export const appPaymentInput = z.strictObject({
  scheme: z.string().regex(/^[a-z][a-z0-9+.-]{2,31}$/).refine((s) => !unsafeSchemes.has(s)),
  stripeApiVersion: z.string().regex(/^\d{4}-\d{2}-\d{2}(\.[a-z_]+)?$/).nullish(),
})
export type AppPaymentInput = z.infer<typeof appPaymentInput>

export interface PaymentOption {
  provider: PaymentProvider
  kind: PaymentKind
  /** What the shopper needs to pay: a transfer's bank details. */
  instructions: string | null
  /** Test on a preview storefront, live otherwise. */
  mode: PaymentMode
  /** What the provider's own field or button starts with: a publishable key or client id. */
  publicKey: string | null
}

export interface PlacedOrder {
  orderId: string
  number: string
  total: Money
  provider: PaymentProvider | typeof giftCardMethod
  instructions: string | null
  /** A card provider's payment, for the storefront to take; null for the ways paid later. */
  payment: PaymentStart | null
  /** When an unpaid order is let go: a card's after a day, a transfer's after 3 days; null when nothing is due now. */
  payBy: Date | null
}

export interface CheckoutDeps extends Omit<CartDeps, 'allowNewCart'> {
  /** The store's country, for which providers may take payment there. */
  country: string | null
  mode: PaymentMode
  gateways: PaymentGateways
  /** Opens the store's pasted keys for a call (THIRD-PARTY-ACCESS §3.1); null where the credential key isn't set. */
  secrets: SecretBox | null
  /** The storefront page a provider that takes the shopper away sends them back to. */
  returnUrl: (orderId: string) => string
  /** What a payment link's page calls the purchase: the store's name. */
  paymentTitle: string
  /** The catalogue's version when the request came in, before the cart is priced: what placing compares with. */
  catalogVersion: string | null
}

/** How an order is placed: by the storefront, or for an agent with a link the customer pays on (docs/api/AGENTS.md §4). */
export interface PlaceOptions {
  link?: boolean
  source?: OrderSource
  /** The agent's label (Claude, ChatGPT, Gemini, other, or its OAuth client's name) when `source` is `agent`. */
  agent?: string | null
}

/** The store's live payment accounts, and the countries of the shopper's market (null when the store has none). */
interface Payable {
  accounts: readonly PaymentAccountRow[]
  marketCountries: readonly string[] | null
}

// In the region's own order, as Payment setup lists them.
const rank = (country: string | null, provider: string) => providersFor(country).findIndex((p) => p === provider)

/** The ways to pay at checkout: a card provider with this mode's keys, else its test keys (PREVIEW §5 step 6), in the keys' mode. */
const optionsOf = ({ accounts, marketCountries }: Payable, country: string | null, mode: PaymentMode, gateways: PaymentGateways): PaymentOption[] => {
  const seen = new Set<string>()
  const allowed = providersIn(country, marketCountries)
  return [...accounts]
    .sort((a, b) => rank(country, a.provider) - rank(country, b.provider) || Number(b.mode === mode) - Number(a.mode === mode))
    .flatMap((a) => {
      const provider = paymentProviders.find((p) => p === a.provider)
      if (!provider || seen.has(provider) || !allowed.includes(provider)) return []
      const keysMode = isCardProvider(provider) && provider !== 'stripe' ? a.mode : mode
      const liveKeysOnPreview = keysMode === 'live' && mode === 'test'
      if (isCardProvider(provider) && (liveKeysOnPreview || !gateways[provider]?.available(keysMode))) return []
      seen.add(provider)
      return [{ provider, kind: kindOf(provider), instructions: provider === 'bank_transfer' ? a.bank_details : null, mode: keysMode, publicKey: isCardProvider(provider) ? a.public_key : null }]
    })
}

/** A courier's own service name; flat delivery and collection have none, as the storefront words them (no literal text here). */
const shippingLabel = (cart: CartView): string | null => {
  const chosen = cart.shippingOptions.find((o) => o.id === cart.shippingOption)
  return chosen?.id === 'courier' && chosen.service ? chosen.service : null
}

interface BegunAttempt {
  attemptId: string
  accountId: string
  started: PaymentStart
  /** Closes it at the provider when no order comes to hold it. */
  abandon: () => Promise<void>
}

/** The catalogue moved between pricing the cart and writing the order. */
class CatalogueMoved extends Error {}

/** What the shopper was asked to pay and for what: the same text twice means a catalogue change left this cart alone. */
const pricesOf = (cart: CartView): string =>
  JSON.stringify(
    [cart.lines.map((l) => [l.lineId, l.versionId, l.quantity, l.unitPrice, l.lineTotal, l.problem]), cart.discounts.map((d) => [d.offerId, d.amount]), cart.shippingOption, cart.shipping?.amount, cart.tax, cart.total, cart.amountDue, cart.problems],
    (_, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
  )

export const createCheckout = (deps: CheckoutDeps) => {
  const { sql, context, now, activity, facts, mode } = deps
  const { storeId } = context
  const customerId = context.caller.kind === 'shopper' ? context.caller.customerId : null
  const settleDeps: SettleDeps = { sql, activity, gateways: deps.gateways, secrets: deps.secrets, now }

  const payable = async (tx: ScopedSql): Promise<Payable> => {
    const row = await selectPayable(tx, storeId, deps.marketId)
    return { accounts: row.accounts, marketCountries: row.market_countries }
  }
  const options = async (): Promise<PaymentOption[]> => optionsOf(await withScope(sql, context, payable), deps.country, mode, deps.gateways)

  const placedEntry = (orderId: string, number: string, by: PlaceOptions = {}): ActivityEntry => ({
    category: 'write',
    action: checkoutAudit.placed,
    result: 'success',
    // An agent is named as the actor, its customer (if signed in) as whose order it is (LOGGING §4; docs/api/AGENTS.md §7).
    actorKind: by.source === 'agent' ? 'agent' : customerId ? 'customer' : 'anonymous',
    actorId: by.source === 'agent' ? null : customerId,
    actorLabel: by.source === 'agent' ? (by.agent ?? null) : null,
    partnerId: context.partnerId,
    storeId,
    customerId,
    target: { type: 'order', id: orderId, label: number },
    reason: mode === 'test' ? 'test' : null,
    api: by.source === 'agent' ? 'mcp' : 'shop',
    visibility: 'store',
    ...facts,
  })

  const appOf = (app: AppPaymentInput, orderId: string): AppPayment => ({
    returnUrl: `${app.scheme}://orders/${orderId}`,
    cancelUrl: `${app.scheme}://checkout`,
    shopperId: customerId,
    stripeApiVersion: app.stripeApiVersion ?? null,
  })

  /** A card payment started with the store's account in this mode; the attempt's id is the payment row's, written after. */
  const begin = async (provider: CardProvider, orderId: string, amount: Money, customer: { email: string | null; phone: string | null }, dueBy: Date, app?: AppPaymentInput, asLink = false): Promise<CheckoutResult<BegunAttempt>> => {
    const gateway = deps.gateways[provider]
    const row = await withSystemScope(sql, (tx) => selectGatewayAccount(tx, storeId, provider, mode))
    const account = row ? await openAccount(row, mode, deps.secrets) : null
    if (!row || !gateway || !account || !gateway.available(account.mode)) return { ok: false, reason: 'METHOD_UNAVAILABLE' }
    if (asLink && !gateway.link) return { ok: false, reason: 'METHOD_UNAVAILABLE' }
    const attemptId = crypto.randomUUID()
    // At least a minute, for an order past due that the next sweep lets go.
    const payWithinSeconds = Math.max(60, Math.floor((dueBy.getTime() - now().getTime()) / 1000))
    try {
      const request = { attemptId, orderId, amount, customer, returnUrl: deps.returnUrl(orderId), payWithinSeconds }
      // A link outlives the order's due time by a minute, so the sweep closes it at the provider before letting the order go.
      const linked = asLink && gateway.link ? await gateway.link(account, { ...request, title: deps.paymentTitle, expiresAt: new Date(dueBy.getTime() + 60_000) }) : null
      const started: PaymentStart = linked
        ? { providerRef: linked.providerRef, publicKey: null, accountId: null, clientSecret: null, sessionId: null, redirectUrl: null, paymentUrl: linked.url }
        : await gateway.start(account, { ...request, ...(app ? { app: appOf(app, orderId) } : {}) })
      // Not every provider can close one; a refused shopper is never handed the attempt, whoever the provider is.
      const abandon = async () => {
        try {
          await gateway.cancel?.(account, started.providerRef)
        } catch {
          // Whatever went wrong here, the shopper is told why the order was refused.
          logEvent({ event: 'payment_not_closed', api: 'shop', storeId, code: provider })
        }
      }
      return { ok: true, value: { attemptId, accountId: row.id, started: { ...started, amount, mode: account.mode, payWithinSeconds }, abandon } }
    } catch (error) {
      if (error instanceof PaymentUnavailable) return { ok: false, reason: 'PAYMENT_UNAVAILABLE' }
      if (error instanceof PaymentNeedsPhone) return { ok: false, reason: 'PHONE_REQUIRED' }
      if (!(error instanceof PaymentRefused)) throw error
      // The store's account needs fixing, which the shopper can't do: said to them as unavailable, logged for the merchant's partner.
      logEvent({ event: 'payment_refused', api: 'shop', storeId, code: provider })
      return { ok: false, reason: 'METHOD_UNAVAILABLE' }
    }
  }

  const snapshotLines = async (tx: ScopedSql, cart: CartView, reserve: boolean, deliveringAt: string | null, versions: ReadonlyMap<string, SnapshotVersionRow>): Promise<SnapshotLine[]> => {
    // By cart line: two lines of one version (different answers) are held one after the other.
    const heldAt = new Map<string, string | null>()
    // Checked again here, holding the rows, so two shoppers can't both buy the last one (PLATFORM-PROMPT §5.4); in
    // version order, so two orders holding the same versions never wait on each other.
    for (const l of reserve ? [...cart.lines].sort((a, b) => a.versionId.localeCompare(b.versionId)) : []) {
      const v = versions.get(l.versionId)
      if (!v?.track_stock) continue
      // The store's own lines of an own-delivery order are held at its warehouse, or it isn't offered (decided on #841).
      const at = v.seller_id === null ? deliveringAt : null
      const held = await reserveLine(tx, storeId, v.id, l.quantity, at === null && v.continue_selling, at)
      if (!held && at !== null) throw new Refused('NOT_READY', ['SHIPPING_UNAVAILABLE'])
      if (!held) throw new Refused('OUT_OF_STOCK')
      heldAt.set(l.lineId ?? v.id, held.warehouseId)
    }
    const lines = snapshotLinesOf(cart, versions, heldAt)
    if (!lines) throw new Refused('NOT_READY')
    return lines
  }

  /**
   * Each offer the cart was priced with takes one use, under the offer's row lock, and a single-use code its one; the
   * shopper's own uses are counted under a lock of their own (OFFERS fact 8). In offer order, so two orders never wait on each other.
   */
  const claimOffers = async (tx: ScopedSql, cart: CartView) => {
    const at = now()
    const email = cart.email?.trim().toLowerCase() || null
    for (const d of [...cart.discounts].sort((a, b) => a.offerId.localeCompare(b.offerId))) {
      if (!(await claimUse(tx, storeId, d.offerId, at))) throw new Refused('OFFER_CHANGED')
      if (d.perCustomerLimit !== null) {
        if (customerId === null) throw new Refused('OFFER_CHANGED')
        await serialise(tx, `promotion-use:${d.offerId}:${customerId}`)
        const used = (await selectShopperUses(tx, storeId, [d.offerId], customerId)).get(d.offerId) ?? 0
        if (used >= d.perCustomerLimit) throw new Refused('OFFER_CHANGED')
      }
      if (d.codeId && !(await claimCode(tx, storeId, d.codeId, at))) throw new Refused('OFFER_CHANGED')
      await insertUsage(tx, { promotionId: d.offerId, codeId: d.codeId, storeId, orderId: cart.id, customerId, email, amount: d.amount.amount, currency: cart.currency })
    }
  }

  /** "Pay" (FIRST-RELEASE §19): a card payment is started before placing, so no order exists that couldn't be paid. */
  const place = async (provider: string, app?: AppPaymentInput, ageConfirmed = false, options: PlaceOptions = {}): Promise<CheckoutResult<PlacedOrder>> => {
    let pricedAt = deps.catalogVersion
    const { cart, also: payableHere } = await createCartService({ ...deps, allowNewCart: async () => false }).cartAnd(payable)
    if (!cart) return { ok: false, reason: 'NOT_FOUND' }
    // Sold out since the shopper reached payment: said as such, however the race fell (before the lock or under it).
    if (cart.lines.some((l) => l.problem === 'short' || l.problem === 'unavailable')) return { ok: false, reason: 'OUT_OF_STOCK' }
    if (cart.problems.length > 0 || cart.checkoutStep !== 'pay') return { ok: false, reason: 'NOT_READY', problems: cart.problems }
    // Only the shopper can say their age, on the store's own page: an agent's word for it is never taken (docs/api/AGENTS.md §3).
    if (cart.needsAgeConfirmation && (!ageConfirmed || options.link || options.source === 'agent')) return { ok: false, reason: 'AGE_CONFIRMATION_REQUIRED' }
    // A gift card that covers it all is the way it is paid; one that covers part leaves the rest to pay (FIRST-RELEASE §19).
    // A preview never spends a real card (decided on #323).
    // A card spent or lapsed since the shopper saw it comes off, and the shopper sees the new amount due before paying it.
    if (cart.giftCardLapsed) {
      await withSystemScope(sql, (tx) => setCartGiftCard(tx, storeId, cart.id, null, now()))
      return { ok: false, reason: 'CART_CHANGED' }
    }
    const gift = cart.giftCard
    const covered = gift !== null && cart.amountDue.amount === 0n
    if ((gift && mode === 'test') || covered !== (provider === giftCardMethod)) return { ok: false, reason: 'METHOD_UNAVAILABLE' }
    // One read, with the cart's: the option and the account the payment names can't drift apart.
    const option = covered ? giftCardOption : optionsOf(payableHere, deps.country, mode, deps.gateways).find((o) => o.provider === provider)
    if (!option) return { ok: false, reason: 'METHOD_UNAVAILABLE' }
    let card: BegunAttempt | null = null
    if (isCardProvider(option.provider)) {
      const begun = await begin(option.provider, cart.id, cart.amountDue, { email: cart.email, phone: cart.phone }, new Date(now().getTime() + cardPaymentMs), app, options.link === true)
      if (!begun.ok) return begun
      card = begun.value
    }
    const manualAccountId = card ? null : (payableHere.accounts.find((a) => a.provider === option.provider)?.id ?? null)
    const write = (pricedAt: string | null) =>
      withSystemScope(sql, async (tx) => {
        const locked = await lockCart(tx, storeId, cart.id)
        if (!locked) throw new Refused('ALREADY_PLACED')
        // Changed in another tab since it was priced: the shopper sees the new cart before paying for it.
        if (locked.revision !== cart.revision) throw new Refused('CART_CHANGED')
        if (locked.catalog_version !== pricedAt) throw new CatalogueMoved()
        // Every live order holds its stock as placed; an unpaid card order lets it go after `cardPaymentMs` (PLATFORM-PROMPT §5.4).
        const holds = mode === 'live'
        // Under the card's lock: two orders spending one card can't both take what only one can (the race test).
        if (gift) {
          const held = await lockUsableGiftCard(tx, storeId, gift.id, now())
          if (!held || BigInt(held.balance_amount) < gift.applied.amount) throw new Refused('CART_CHANGED')
        }
        // A preview's test order takes no real use (storefront PREVIEW); a live one takes each, or the shopper sees the cart again.
        if (mode === 'live') await claimOffers(tx, cart)
        const deliveringAt = cart.shippingOption === 'own_delivery' ? (cart.shippingOptions.find((o) => o.id === 'own_delivery')?.warehouseId ?? null) : null
        const versions = new Map((await selectSnapshotVersions(tx, storeId, cart.lines.map((l) => l.versionId))).map((v) => [v.id, v]))
        const lines = await snapshotLines(tx, cart, holds, deliveringAt, versions)
        const parts = [...new Map(lines.map((l) => [l.sellerId ?? 'store', l.sellerId])).values()]
        const modes = new Map([...versions.values()].map((v) => [v.seller_id ?? 'store', v.shipping_mode]))
        const number = await takeOrderNumber(tx, storeId)
        const at = now()
        const dueIn = option.provider === 'bank_transfer' ? transferDaysMs : card ? cardPaymentMs : null
        const payBy = dueIn === null || covered ? null : new Date(at.getTime() + dueIn)
        await writeSnapshot(tx, storeId, {
          orderId: cart.id,
          number,
          ageConfirmedAt: cart.needsAgeConfirmation ? at : null,
          lines,
          parts: parts.map((sellerId) => ({ sellerId, shippingMode: sellerId ? (modes.get(sellerId) ?? 'to-store') : 'store' })),
          shipping: cart.shipping ? { amount: cart.shipping.amount, label: shippingLabel(cart) } : null,
          shippingOption: cart.shippingOption,
          deliveryWarehouseId: deliveringAt,
          tax: { amount: cart.tax?.amount.amount ?? 0n, inclusive: cart.tax?.inclusive ?? false },
          discounts: cart.discounts.map((d) => ({ promotionId: d.offerId, codeId: d.codeId, label: d.name, amount: d.amount.amount })),
          discount: cart.discount.amount,
          subtotal: cart.subtotal.amount,
          total: cart.total.amount,
          paymentMethod: option.provider,
          paymentDueBy: payBy,
          stockReserved: holds,
          source: options.source ?? null,
          agent: options.source === 'agent' ? (options.agent ?? null) : null,
          now: at,
        })
        if (gift && !(await redeemGiftCard(tx, { storeId, giftCardId: gift.id, orderId: cart.id, amount: gift.applied.amount, currency: cart.currency, at }))) throw new Refused('CART_CHANGED')
        if (!covered) {
          await insertPayment(tx, {
            ...(card ? { id: card.attemptId } : {}),
            orderId: cart.id,
            storeId,
            provider: option.provider,
            accountId: card?.accountId ?? manualAccountId,
            kind: option.kind,
            amount: cart.amountDue.amount,
            currency: cart.currency,
            mode,
            providerRef: card?.started.providerRef ?? null,
          })
        }
        // Everyone who has bought is a customer (FIRST-RELEASE §7): a guest's row is made here; a sign-in links the order (ACCESS §2.1).
        if (!customerId && mode === 'live') await ensureGuestCustomer(tx, { storeId, email: cart.email, phone: cart.phone, name: cart.shippingAddress?.name ?? null, now: at })
        // Its shopper's carts left this week are recovered by it, and their reminders stop (FIRST-RELEASE §9); a preview's test order isn't a sale.
        if (mode === 'live') await recoverCarts(tx, { storeId, orderId: cart.id, customerId, email: cart.email, now: at })
        await activity.record(tx, placedEntry(cart.id, number, options))
        if (mode === 'live') await queueStoreEvent(tx, storeId, 'order.placed', { object: 'order', id: cart.id, number }, cart.id, at)
        // Cash on delivery and a transfer go through as placed; a card's on payment (payments.ts).
        if (holds && !card) await queueOrderUpdate(tx, storeId, { event: 'confirmed', orderId: cart.id }, `confirmed:${cart.id}`)
        // Paid in full by the card: paid as placed, and delivered as any paid order is.
        if (mode === 'live' && option.provider === 'cod') await createOwnDelivery(tx, activity, storeId, cart.id, at, placedEntry(cart.id, number))
        if (covered) {
          await recordPaid(tx, storeId, cart.id, at)
          await queueStoreEvent(tx, storeId, 'order.paid', { object: 'order', id: cart.id, number }, cart.id, at)
          await deliverOrder(tx, activity, storeId, cart.id, at)
          await createOwnDelivery(tx, activity, storeId, cart.id, at, placedEntry(cart.id, number))
        }
        return { ok: true as const, value: { orderId: cart.id, number, total: cart.total, provider: option.provider, instructions: option.instructions, payment: card?.started ?? null, payBy } }
      })
    try {
      for (let moves = 0; ; moves += 1) {
        try {
          return await write(pricedAt)
        } catch (error) {
          if (!(error instanceof CatalogueMoved)) throw error
          // Never written at an old price, and never refused for an edit to something else: priced again, and only a different answer refuses.
          pricedAt = await withSystemScope(sql, (tx) => selectCatalogVersion(tx, storeId))
          const again = moves < 3 ? await createCartService({ ...deps, allowNewCart: async () => false }).cart() : null
          if (!again || pricesOf(again) !== pricesOf(cart)) throw new Refused('CART_CHANGED')
        }
      }
    } catch (error) {
      // Whatever stopped it, no order means nothing to pay, and no payment row for the sweep to find.
      await card?.abandon()
      if (!(error instanceof Refused)) throw error
      return { ok: false, reason: error.reason, ...(error.problems ? { problems: error.problems } : {}) }
    }
  }

  /** A shopper's own placed order, for the confirmation and order pages. */
  const order = (orderId: string) => (isUuid(orderId) ? withScope(sql, context, (tx) => selectShopOrder(tx, storeId, orderId.toLowerCase())) : Promise.resolve(null))

  /** The signed-in shopper's own placed orders, newest first, for the account's list. */
  const orderHistory = async (request: PageRequest): Promise<{ ok: true; value: Page<ShopOrderSummaryRow> } | { ok: false; reason: 'SIGNED_OUT' | 'INVALID_CURSOR' }> => {
    if (!customerId) return { ok: false, reason: 'SIGNED_OUT' }
    const window = pageWindow(request, maxOrderHistoryPage)
    if (!window.ok) return { ok: false, reason: window.code }
    const rows = await withScope(sql, context, (tx) => selectCustomerOrders(tx, storeId, customerId, window.window))
    return { ok: true, value: pageOf(rows, window.window, (o) => ({ occurredAt: new Date(o.placed_at), id: o.id })) }
  }

  /** Back from paying, or asked again: the order's card payment read back from its provider, and the order as it is now. */
  const confirm = async (orderId: string) => {
    const mine = await order(orderId)
    if (!mine) return null
    if (mine.state === 'placed' && mine.payment_state === 'pending' && mine.payment_method && isCardProvider(mine.payment_method)) {
      try {
        await settleOrder(settleDeps, storeId, mine.id)
      } catch (error) {
        // The provider is slow: the webhook or the next look settles it, and the shopper sees it still pending.
        if (!(error instanceof PaymentUnavailable)) throw error
      }
      return order(mine.id)
    }
    return mine
  }

  /** "Try again" after a card was declined or the shopper left: a new attempt for the same order, unless it got paid meanwhile. */
  const pay = async (orderId: string, app?: AppPaymentInput): Promise<CheckoutResult<PaymentStart>> => {
    const mine = await order(orderId)
    if (!mine || mine.state !== 'placed') return { ok: false, reason: 'NOT_FOUND' }
    if (mine.payment_state !== 'pending') return { ok: false, reason: 'ALREADY_PAID' }
    const method = mine.payment_method
    if (!method || !isCardProvider(method)) return { ok: false, reason: 'NOT_PENDING' }
    // A retry pays in the order's own mode: never a live order with test keys from the preview, nor the reverse.
    const placedIn = await withSystemScope(sql, (tx) => selectLatestPayment(tx, storeId, mine.id))
    if (placedIn && placedIn.mode !== mode) return { ok: false, reason: 'MODE_MISMATCH' }
    try {
      const settled = await settleOrder(settleDeps, storeId, mine.id)
      if (settled === 'paid' || settled === 'already') return { ok: false, reason: 'ALREADY_PAID' }
      if (settled === 'mismatch') return { ok: false, reason: 'PAYMENT_MISMATCH' }
      // The attempt this replaces is closed at the provider first, so the shopper can't pay both.
      const closed = await closeLatestAttempt(settleDeps, storeId, mine.id)
      if (closed === 'paid') return { ok: false, reason: 'ALREADY_PAID' }
      if (closed === 'open') return { ok: false, reason: 'PAYMENT_PENDING' }
    } catch (error) {
      if (error instanceof PaymentUnavailable) return { ok: false, reason: 'PAYMENT_UNAVAILABLE' }
      throw error
    }
    // What is left once the gift card has taken its part, as placement asked for it.
    const amount = { amount: BigInt(mine.total_amount) - BigInt(mine.gift_card_amount), currency: mine.currency }
    // The contact the order was placed with: Cashfree takes no payment without the number.
    const begun = await begin(method, mine.id, amount, { email: mine.email, phone: mine.phone }, mine.payment_due_by ?? new Date(now().getTime() + cardPaymentMs), app)
    if (!begun.ok) return begun
    const { attemptId, accountId, started, abandon } = begun.value
    const result = await withSystemScope(sql, async (tx): Promise<CheckoutResult<PaymentStart>> => {
      const locked = await lockPlacedOrder(tx, storeId, mine.id)
      if (!locked || locked.state !== 'placed') return { ok: false, reason: 'NOT_FOUND' }
      if (locked.payment_state !== 'pending') return { ok: false, reason: 'ALREADY_PAID' }
      await failPendingPayments(tx, storeId, mine.id, now())
      await insertPayment(tx, { id: attemptId, orderId: mine.id, storeId, provider: method, accountId, kind: 'card', amount: amount.amount, currency: amount.currency, mode, providerRef: started.providerRef })
      await activity.record(tx, { ...placedEntry(mine.id, mine.number), action: checkoutAudit.retried })
      return { ok: true, value: started }
    }).catch(async (error: unknown) => {
      await abandon()
      throw error
    })
    if (!result.ok) await abandon()
    return result
  }

  const shopperActor = (by: { agent?: string | null }) => ({ actorKind: by.agent ? ('agent' as const) : customerId ? ('customer' as const) : ('anonymous' as const), actorId: by.agent ? null : customerId, actorLabel: by.agent ?? null })

  const shopperEntry = (action: string, target: { id: string; number: string }, reason: string | null, by: { agent?: string | null }): ActivityEntry => ({
    category: 'write',
    action,
    result: 'success',
    ...shopperActor(by),
    partnerId: context.partnerId,
    storeId,
    customerId,
    target: { type: 'order', id: target.id, label: target.number },
    reason,
    api: by.agent ? 'mcp' : 'shop',
    visibility: 'store',
    ...facts,
  })

  /**
   * The shopper's own unpaid order cancelled before it ships (storefront ARCHITECTURE §2.1): stock, codes
   * and gift card back, and a card attempt closed at its provider first. A paid order is the store's to cancel and refund.
   */
  const cancelOwn = async (orderId: string, by: { agent?: string | null } = {}): Promise<CheckoutResult<true>> => {
    const mine = await order(orderId)
    if (!mine) return { ok: false, reason: 'NOT_FOUND' }
    // Asked before the payment is closed, so a refusal leaves the order payable; asked again under the lock below.
    if (mine.state !== 'placed' || mine.payment_state !== 'pending' || (await withSystemScope(sql, (tx) => anythingShipped(tx, mine.id)))) return { ok: false, reason: 'NOT_PENDING' }
    if (mine.payment_method && isCardProvider(mine.payment_method)) {
      try {
        // Read back first, as a retry does: Razorpay and PhonePe have nothing to close that would say it was paid.
        const settled = await settleOrder(settleDeps, storeId, mine.id)
        if (settled === 'paid' || settled === 'already') return { ok: false, reason: 'ALREADY_PAID' }
        if (settled === 'mismatch') return { ok: false, reason: 'PAYMENT_MISMATCH' }
        const closed = await closeLatestAttempt(settleDeps, storeId, mine.id)
        if (closed === 'paid') return { ok: false, reason: 'ALREADY_PAID' }
        if (closed === 'open') return { ok: false, reason: 'PAYMENT_PENDING' }
      } catch (error) {
        if (error instanceof PaymentUnavailable) return { ok: false, reason: 'PAYMENT_UNAVAILABLE' }
        throw error
      }
    }
    return withSystemScope(sql, async (tx): Promise<CheckoutResult<true>> => {
      const locked = await lockPlacedOrder(tx, storeId, mine.id)
      if (!locked || locked.state !== 'placed' || locked.payment_state !== 'pending' || (await anythingShipped(tx, mine.id))) return { ok: false, reason: 'NOT_PENDING' }
      const at = now()
      await releaseStock(tx, storeId, mine.id)
      // As the store's own cancel does: a rider is told, and never sent for an order that is gone (DELIVERY §3).
      await cancelOrderDelivery(tx, { storeId, partnerId: context.partnerId, activity, now: at, actor: shopperActor(by), facts, api: by.agent ? 'mcp' : 'shop' }, mine.id)
      await cancelOrder(tx, storeId, mine.id, 'shopper', at)
      await activity.record(tx, shopperEntry(checkoutAudit.cancelled, { id: mine.id, number: mine.number }, 'shopper', by))
      return { ok: true, value: true }
    })
  }

  /**
   * A return asked for on shipped lines, within the store's window (docs/api/AGENTS.md §5): recorded as
   * `requested` for the store, which receives and refunds it. `created_by` is the customer's id, or a guest's order's own.
   */
  const requestReturn = async (input: { orderId: string; lines: readonly { lineId: string; quantity: number }[]; reason: string; note: string | null }, by: { agent?: string | null } = {}): Promise<CheckoutResult<{ number: string }>> => {
    const ids = input.lines.map((l) => l.lineId.toLowerCase())
    const note = input.note?.trim() || null
    if (input.lines.length === 0 || input.lines.length > 50 || !ids.every(isUuid) || new Set(ids).size !== ids.length || input.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)
      || !(returnReasons as readonly string[]).includes(input.reason) || (note?.length ?? 0) > 1000) return { ok: false, reason: 'INVALID_INPUT' }
    const mine = await order(input.orderId)
    if (!mine) return { ok: false, reason: 'NOT_FOUND' }
    return withSystemScope(sql, async (tx): Promise<CheckoutResult<{ number: string }>> => {
      const locked = await lockOrderToRefund(tx, storeId, mine.id)
      if (!locked || locked.state !== 'placed') return { ok: false, reason: 'NOT_FOUND' }
      const policy = await selectReturnPolicy(tx, storeId)
      if (!policy?.accepted) return { ok: false, reason: 'RETURNS_CLOSED' }
      const since = await selectReturnWindowStart(tx, mine.id)
      if (!since) return { ok: false, reason: 'NOT_SHIPPED' }
      if (policy.windowDays !== null && now().getTime() - since.getTime() > policy.windowDays * 86_400_000) return { ok: false, reason: 'RETURNS_CLOSED' }
      const byId = new Map((await lockLinesToRefund(tx, mine.id)).map((l) => [l.id, l]))
      const picked: { line: LineToRefundRow; quantity: number }[] = []
      for (const [i, id] of ids.entries()) {
        const line = byId.get(id)
        const quantity = input.lines[i]?.quantity ?? 0
        if (!line) return { ok: false, reason: 'NOT_FOUND' }
        if (quantity > line.fulfilled_quantity - line.returned_quantity - line.refunded_outside) return { ok: false, reason: 'NOT_SHIPPED' }
        picked.push({ line, quantity })
      }
      const homes = await defaultWarehousesOf(tx, storeId, picked.map((p) => (p.line.shipping_mode === 'to-shopper' ? p.line.seller_id : null)))
      const lines = picked.map((p) => ({ lineId: p.line.id, sellerId: p.line.seller_id, quantity: p.quantity, destination: homes.get(p.line.shipping_mode === 'to-shopper' ? p.line.seller_id : null) ?? '' }))
      // Nowhere to send it back to is the store's to put right, so the shopper is told to contact it.
      if (lines.some((l) => l.destination === '')) return { ok: false, reason: 'RETURNS_CLOSED' }
      const made = await insertReturn(tx, { storeId, orderId: mine.id, orderNumber: mine.number, reason: input.reason, note, createdBy: customerId ?? mine.id }, lines)
      await activity.record(tx, shopperEntry(returnRequestedAudit, { id: mine.id, number: mine.number }, input.reason, by))
      return { ok: true, value: { number: made.number } }
    })
  }

  return { options, place, order, orderHistory, confirm, pay, cancelOwn, requestReturn }
}

/** "Mark as paid" (Owner and Manager, `orders.mark_paid`): a cash-on-delivery or transfer order whose money has arrived. */
export const markPaid = (deps: { sql: postgres.Sql; context: TenantContext; actor: { id: string; partnerId: string }; activity: ActivityLog; facts: RequestFacts; now: () => Date }, orderId: string): Promise<CheckoutResult<true>> =>
  withSystemScope(deps.sql, async (tx): Promise<CheckoutResult<true>> => {
    // System scope passes no row policy, so read-only support is refused here (ACCESS §8).
    if (deps.context.caller.kind === 'support' && deps.context.caller.access === 'read') return { ok: false, reason: 'READ_ONLY' }
    return markPaidIn(tx, { ...deps, storeId: deps.context.storeId, actor: { ...deps.actor, kind: 'person' } }, orderId)
  })

/** Mark as paid inside the caller's system-scope transaction: a rider's Delivered for cash on delivery runs it too (DELIVERY §3). */
export const markPaidIn = async (
  tx: ScopedSql,
  deps: { storeId: string; actor: { id: string; partnerId: string; kind: 'person' | 'rider' } | { id: null; partnerId: string; kind: 'job'; label: string }; activity: ActivityLog; facts: RequestFacts; now: () => Date },
  orderId: string,
): Promise<CheckoutResult<true>> => {
  const { storeId, actor } = deps
  const order = await lockPlacedOrder(tx, storeId, orderId)
  if (!order) return { ok: false, reason: 'NOT_FOUND' }
  if (order.state !== 'placed' || order.payment_state !== 'pending' || !(order.payment_method && isManual(order.payment_method))) return { ok: false, reason: 'NOT_PENDING' }
  const api = actor.kind === 'rider' ? 'delivery' : actor.kind === 'job' ? null : 'store'
  await recordPaid(tx, storeId, orderId, deps.now())
  if (!(await orderIsTest(tx, orderId))) await queueStoreEvent(tx, storeId, 'order.paid', { object: 'order', id: orderId, number: order.number }, orderId, deps.now())
  await deliverOrder(tx, deps.activity, storeId, orderId, deps.now())
  const actorLabel = actor.kind === 'job' ? actor.label : null
  await createOwnDelivery(tx, deps.activity, storeId, orderId, deps.now(), { actorKind: actor.kind, actorId: actor.id, actorLabel, api })
  await deps.activity.record(tx, {
    category: actor.kind === 'job' ? 'system' : 'write',
    action: checkoutAudit.markedPaid,
    result: 'success',
    actorKind: actor.kind,
    actorId: actor.id,
    actorLabel,
    partnerId: actor.partnerId,
    storeId,
    target: { type: 'order', id: orderId, label: order.number },
    reason: order.payment_method,
    api,
    visibility: 'store',
    ...deps.facts,
  })
  return { ok: true, value: true }
}
