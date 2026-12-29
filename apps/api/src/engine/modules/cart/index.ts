import type postgres from 'postgres'
import type { ActivityLog, RequestFacts } from '#auth/activity'
import { hashSessionId, newSessionId } from '#auth/session'
import type { StoreCouriers } from '#core/couriers'
import { isUuid } from '#core/ids'
import type { Money } from '#core/money'
import type { TenantContext } from '#core/tenancy'
import { addCartLine, insertCart, lockCartRow, lockShopperCart, selectCart, selectGuestCartId, setCartDeliveryWarehouse, setCartGift, setCartLineAnswers, setCartLineQuantity, updateCart, type CartAddress, type CartGift, type CartPatch, type CartRow } from '#db/scoped/cart'
import { defaultFeatures, type FeatureKey } from '#db/scoped/catalogListing'
import { setCartGiftCard } from '#db/scoped/giftCards'
import { withScope, withSystemScope, type ScopedSql } from '#db/scoped/index'
import { findGiftCard, giftCardById, type GiftCardView } from '#engine/modules/giftCards/index'
import { selectTaxSetup, type TaxSetupRow } from '#db/scoped/tax'
import { insertOutbox } from '#db/scoped/outbox'
import { selectShopUploadQuestion } from '#db/scoped/questions'
import { selectShopMarket } from '#db/scoped/shop'
import { insertShopperUpload, releaseCartUploads, selectCartUploads, selectServableUpload, selectUploadCart, selectUploadFiles, uploadKey, type UploadMime } from '#db/scoped/uploads'
import { availableOffersOf, deadCodeStates, loadCartOffers, normaliseCode, priceCartOffers, type AvailableOffer, type CartDiscount, type CartOffersInput, type CodeState } from '#engine/modules/promotions/index'
import { createShippingService, type DeliveryOption } from '#engine/modules/shipping/index'
import { taxIdOf } from '#engine/modules/storeInfo/index'
import { createStorefrontCatalog, type CartItem, type CartLineDisplay } from '#engine/modules/storefront/index'
import { computeTax, taxSettingOf, type LineTax, type StripeTaxDeps } from '#engine/modules/tax/index'
import { accepted, maxCartUploads, maxUploadBytes, sha256Hex, sniffMime, uploadsIn } from './uploads'
import { checkAnswers, inputOf, type AnswerInput, type AnswerProblem, type CheckedAnswers, type PricedAnswer, type ShopQuestion } from './answers'
import { cartLifeMs, checkoutProblems, cleanAddress, cleanContact, cleanGift, isDeliveryAddress, maxCartLines, maxQuantity, priceLine, type AddressInput, type CheckoutProblem, type GiftInput, type PricedLine } from './rules'

export type { AddressInput, CheckoutProblem, GiftInput, LineProblem } from './rules'
export type { AnswerInput, AnswerProblem, AnswerReason, PricedAnswer, ExtraChoice, ShopQuestion, StoredAnswer } from './answers'
export { snapshotOf } from './answers'
export { cleanAddress, cleanContact } from './rules'
export { maxUploadBytes } from './uploads'
export type { CartAddress, CartGift } from '#db/scoped/cart'

// A shopper's cart and checkout up to payment (SAPI 9; PLATFORM-PROMPT §5.4): the cart holds what the shopper chose, and the
// engine prices it on every read, so nothing a storefront sends is ever a price (§5.5). Payment and placement are SAPI 10's.

export type CartRefusal =
  | 'INVALID_INPUT'
  | 'UNAVAILABLE'
  | 'TOO_MANY_LINES'
  | 'NO_CART'
  | 'NOT_READY'
  | 'RATE_LIMITED'
  | 'TOO_MANY_CODES'
  | 'GIFT_CARD_INVALID'
  | 'NOT_IN_PREVIEW'
  | 'ANSWERS_INVALID'
  | UploadRefusal

/** A shopper's file refused (PLATFORM-PROMPT §5.4 "Uploads"; #1369). */
export type UploadRefusal = 'FILE_TYPE' | 'FILE_TOO_LARGE' | 'UNKNOWN_QUESTION' | 'TOO_MANY_UPLOADS' | 'UPLOAD_NOT_FOUND' | 'UPLOAD_IN_USE'

/** Where a shopper's file is put (the Worker's ASSETS bucket). */
export interface UploadStore {
  put: (key: string, body: Uint8Array, options: { httpMetadata: { contentType: string } }) => Promise<unknown>
  /** Takes back a file whose row never committed. */
  delete?: (key: string) => Promise<unknown>
}

export const uploadDeleteKind = 'upload.delete'

/**
 * An order's files by id, for a signed link: read in system scope, held to the store. The caller names only ids from a line
 * it can see (the merchant side's order, or a supplier's own line through its view, DATA-MODEL §7.11).
 */
export const shopperFiles = (sql: postgres.Sql, storeId: string, orderId: string, ids: readonly string[]) => withSystemScope(sql, (tx) => selectUploadFiles(tx, storeId, orderId, ids))

/** The one file a signed link names, while its store is still open (not suspended, cancelled or closed). */
export const servableShopperFile = (sql: postgres.Sql, storeId: string, id: string) => withSystemScope(sql, (tx) => selectServableUpload(tx, storeId, id))

/** Codes a cart holds at once (migration 0078). */
export const maxCartCodes = 5

/** Lines one delivery quote may price (docs/api/AGENTS.md §3). */
export const maxQuoteLines = 20

export interface DeliveryQuoteView {
  currency: string
  lines: { versionId: string; quantity: number; unitPrice: Money | null; lineTotal: Money | null; problem: CartLineView['problem'] }[]
  subtotal: Money
  /** False when the store doesn't deliver there: only collection in person is offered. */
  deliverable: boolean
  options: DeliveryOption[]
}
/** `answers`: why ANSWERS_INVALID, each naming the question (and choice) and a reason (PLATFORM-PROMPT §5.4). */
export type CartResult<T> = { ok: true; value: T } | { ok: false; reason: CartRefusal; problems?: CheckoutProblem[]; answers?: AnswerProblem[] }

class Refused extends Error {
  constructor(
    readonly reason: CartRefusal,
    readonly answers?: AnswerProblem[],
  ) {
    super(reason)
  }
}

/** Answers compared whatever order jsonb gave their keys back in. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x))

const refusalOf = (error: Refused): { ok: false; reason: CartRefusal; answers?: AnswerProblem[] } => (error.answers ? { ok: false, reason: error.reason, answers: error.answers } : { ok: false, reason: error.reason })

/** The modal's live total (customisationQuote): the line as it would be priced, and what the answers still lack. */
export interface CustomisationQuote {
  unitPrice: Money | null
  lineTotal: Money | null
  answers: PricedAnswer[]
  problems: AnswerProblem[]
}

export interface CartDeps {
  sql: postgres.Sql
  /** A shopper's: its account when signed in, the cart token's hash when a guest presented one. */
  context: TenantContext
  language: string
  currency: string
  marketId: string | null
  features: Readonly<Record<FeatureKey, boolean>>
  couriers: StoreCouriers | null
  activity: ActivityLog
  facts: RequestFacts
  /** Stripe Tax on the store's connected account, for a US address (decided on #284, #337); null where none is connected. */
  stripeTax?: StripeTaxDeps | null
  /** Whether this requester may start another guest cart now (a limiter per store and IP). */
  allowNewCart: () => Promise<boolean>
  /** A preview storefront in test mode: no real gift card is spent there (decided on #323). */
  preview?: boolean
  now: () => Date
}

export interface CartLineView extends PricedLine {
  item: CartItem | null
  /** What an unbuyable line (no item) still shows: its product's name, version and photo (#1465); null when it has an item. */
  shown: CartLineDisplay | null
  /** What the offers take off this line; null when it isn't priced. */
  discount: Money | null
  /** A gift card's recipient and day; null on every other line. */
  gift: CartGift | null
}

export interface CartView {
  id: string
  currency: string
  email: string | null
  phone: string | null
  note: string | null
  /** A business buying, for its GST/VAT invoice; null for most shoppers. */
  business: { name: string; taxId: string } | null
  shippingAddress: CartAddress | null
  billingAddress: CartAddress | null
  shippingOption: CartRow['shipping_option']
  checkoutStep: CartRow['checkout_step']
  /** Moves with every change: placement refuses a cart changed after it was priced. */
  revision: number
  /** False when nothing in it is sent: checkout then asks no address or delivery (CATALOG T14). */
  needsShipping: boolean
  /** Something in it asks shoppers to confirm their age: placing the order needs the confirmation (#1443). */
  needsAgeConfirmation: boolean
  lines: CartLineView[]
  /** Before any offer. */
  subtotal: Money
  /** Each offer taken, in the order it applied, named as shoppers see it (OFFERS fact 13). */
  discounts: (Omit<CartDiscount, 'amount'> & { amount: Money })[]
  /** What the offers take off altogether, delivery's included. */
  discount: Money
  /** Each code the cart holds and what it does now (fact 6). */
  codes: { code: string; state: CodeState }[]
  /** Null until there is an address to deliver to; collection in person is offered without one. */
  deliverable: boolean | null
  shippingOptions: DeliveryOption[]
  /** The chosen delivery's price, before an offer takes anything off it. */
  shipping: Money | null
  shippingDiscount: Money | null
  /** Null until the cart knows where it goes; `inclusive` when the prices already hold it (fact 6). */
  tax: { amount: Money; inclusive: boolean; lines: LineTax[] } | null
  total: Money
  /** The gift card it holds and what it takes off the total; null when none, or the card can't be spent now. */
  giftCard: (GiftCardView & { applied: Money }) | null
  /** The cart holds a card that can't be spent now (spent, expired, disabled): placement refuses rather than charge the whole total. */
  giftCardLapsed: boolean
  /** What is left to pay once the gift card has taken its part. */
  amountDue: Money
  /** What stands between this cart and payment; empty when it can be paid (`readyToPay`). */
  problems: CheckoutProblem[]
}

export interface CartChange {
  cart: CartView
  /** A new guest cart's token, handed out once: the storefront keeps it and sends it back (X-Shop-Cart). */
  token: string | null
}

const zero = (currency: string): Money => ({ amount: 0n, currency })

export interface CartLineNow extends PricedLine {
  name: string | null
  versionName: string | null
  /** Nothing left to sell and not sold on when out, or no longer for sale at all. */
  outOfStock: boolean
}

/** A cart's lines as any shopper would buy them now, for the engine's own work on a cart (abandoned carts, #321). */
export const cartLinesNow = async (
  deps: { sql: postgres.Sql; storeId: string; partnerId: string; language: string; currency: string; marketId: string | null; features: Partial<Record<FeatureKey, boolean>>; now: () => Date },
  lines: readonly { version_id: string; quantity: number }[],
): Promise<CartLineNow[]> => {
  const context: TenantContext = { caller: { kind: 'shopper', customerId: null, orderTokenHash: null }, partnerId: deps.partnerId, storeId: deps.storeId, sellerScope: { kind: 'all' }, subscription: 'active' }
  const features = { ...defaultFeatures, ...deps.features }
  const items = await createStorefrontCatalog({ sql: deps.sql, context, language: deps.language, currency: deps.currency, marketId: deps.marketId, features, now: deps.now }).cartItems(lines.map((l) => l.version_id))
  return lines.map((l) => {
    const item = items.get(l.version_id) ?? null
    const facts = item ? { price: item.version.price, available: item.version.available, inStock: item.version.inStock, continueSelling: item.version.continueSelling, soldHere: item.soldHere } : null
    return {
      ...priceLine({ versionId: l.version_id, quantity: l.quantity, item: facts }),
      name: item?.product.name ?? null,
      versionName: item?.versionLabel ?? null,
      outOfStock: !item || !item.soldHere || (!item.version.inStock && !item.version.continueSelling),
    }
  })
}

export const createCartService = (deps: CartDeps) => {
  const { sql, language, currency, marketId, now } = deps
  const { storeId } = deps.context
  const shopper = deps.context.caller.kind === 'shopper' ? deps.context.caller : null
  const customerId = shopper?.customerId ?? null
  const catalog = (context: TenantContext) => createStorefrontCatalog({ sql, context, language, currency, marketId, features: deps.features, now })

  /**
   * Stripe Tax for a US address on a store with Stripe connected, shipping included; the store's own rates otherwise, which
   * leave shipping untaxed (decided on #309). Stripe not answering is a tax not known (TAX_UNAVAILABLE), never a guess.
   */
  const taxOf = async (setup: TaxSetupRow, taxTo: { country: string; region: string | null }, postal: string | null, priced: readonly (CartLineView & { lineTotal: Money })[], shipping: bigint | null): Promise<CartView['tax']> => {
    const stripe = taxTo.country === 'US' ? (deps.stripeTax ?? null) : null
    const accountId = stripe ? await stripe.accountId() : null
    if (!stripe || !accountId) {
      const computed = computeTax(priced.map((l) => ({ id: l.lineId ?? l.versionId, amount: l.lineTotal.amount, taxClassId: l.item?.taxClassId ?? null })), taxTo, taxSettingOf(setup))
      return { amount: { amount: computed.total, currency }, inclusive: setup.tax_inclusive, lines: computed.lines }
    }
    const codeOf = (classId: string | null) => (setup.classes.find((c) => c.id === classId) ?? setup.classes.find((c) => c.is_default))?.tax_code ?? null
    try {
      const result = await stripe.calculate({
        accountId,
        currency,
        inclusive: setup.tax_inclusive,
        shipTo: { country: taxTo.country, region: taxTo.region, postal },
        lines: priced.map((l) => ({ reference: l.lineId ?? l.versionId, amount: l.lineTotal.amount, taxCode: codeOf(l.item?.taxClassId ?? null) })),
        shipping,
      })
      const lines = priced.map((l) => ({ line: l, amount: result.lines.find((r) => r.reference === (l.lineId ?? l.versionId))?.amount }))
      if (lines.some((l) => l.amount === undefined)) return null
      return {
        amount: { amount: result.total, currency },
        inclusive: setup.tax_inclusive,
        lines: lines.map(({ line, amount = 0n }) => ({ id: line.lineId ?? line.versionId, rateBps: null, amount, components: amount === 0n ? [] : [{ name: 'Tax' as const, rateBps: null, amount }] })),
      }
    } catch {
      return null
    }
  }

  const shippingFor = (context: TenantContext) =>
    createShippingService({ sql, context, actor: { id: customerId ?? 'guest', partnerId: context.partnerId }, activity: deps.activity, facts: deps.facts, now, couriers: deps.couriers })

  const factsOf = (item: CartItem | null) =>
    item ? { price: item.version.price, available: item.version.available, inStock: item.version.inStock, continueSelling: item.version.continueSelling, soldHere: item.soldHere } : null

  /** A cart view's reads on the caller's transaction (docs/api/README.md §7, #1590); `known`: items already looked up. */
  const loadView = async (tx: ScopedSql, context: TenantContext, row: CartRow, known: ReadonlyMap<string, CartItem> | null = null, shared = false) => {
    const shop = catalog(context)
    const withFiles = row.lines.some((l) => uploadsIn(l.answers).length > 0)
    const looked = known ? Promise.resolve(known) : shop.cartItemsIn(tx, row.lines.map((l) => l.version_id))
    // The offers are read in system scope on a connection of their own, alongside this transaction rather than after it.
    const offersAt = now()
    const offerFacts = loadCartOffers(sql, { storeId, codes: row.promotion_codes, customerId: row.customer_id, now: offersAt, shared }, looked.then((found) => [...found.values()].map((i) => i.product.id)))
    offerFacts.catch(() => undefined)
    const [items, setup, uploads, market] = await Promise.all([
      looked,
      selectTaxSetup(tx, storeId),
      withFiles ? selectCartUploads(tx, row.id) : [],
      row.shipping_address ? null : selectShopMarket(tx, storeId, marketId),
    ])
    const asks = (l: CartRow['lines'][number]) => l.answers !== null || (items.get(l.version_id)?.hasQuestions ?? false)
    const customised = [...new Set(row.lines.flatMap((l) => (asks(l) ? [items.get(l.version_id)?.product.id ?? ''] : [])).filter((x) => x !== ''))]
    // What priceView sends: a physical line priceLine prices (extras never decide that); the quote is given their value later.
    const sent = row.lines.filter((l) => {
      const item = items.get(l.version_id) ?? null
      return item?.product.productType === 'physical' && priceLine({ versionId: l.version_id, quantity: l.quantity, item: factsOf(item) }).lineTotal !== null
    })
    const address = row.shipping_address
    const shipTo = address
      ? { country: address.country, region: address.region, postal: address.postalCode, latitude: address.latitude ?? null, longitude: address.longitude ?? null }
      : setup?.country ? { country: setup.country, region: null, postal: null } : null
    const lines = sent.map((l) => ({ versionId: l.version_id, quantity: l.quantity }))
    const [questions, quoted] = await Promise.all([
      customised.length > 0 ? shop.questionsIn(tx, customised) : new Map<string, ShopQuestion[]>(),
      lines.length > 0 && shipTo ? shippingFor(context).quoteIn(tx, { lines, shipTo, subtotal: { amount: 0n, currency }, marketId }) : null,
    ])
    return { items, setup, files: new Map(uploads.map((u) => [u.id, u.question_id])), questions, quoted, offerFacts, offersAt, marketCountries: market?.countries ?? [] }
  }
  type Loaded = Awaited<ReturnType<typeof loadView>>

  const view = async (context: TenantContext, row: CartRow, known: ReadonlyMap<string, CartItem> | null = null): Promise<CartView> =>
    priceView(context, row, await withScope(sql, context, (tx) => loadView(tx, context, row, known)))

  /** The cart's lines, delivery and offers priced: what priceView goes on to tax, and what availableOffers tries more codes against. */
  const priceOffersOf = async (context: TenantContext, row: CartRow, loaded: Loaded) => {
    const { items, questions, files } = loaded
    // A product without questions takes today's path; one with questions is checked even on a line with no answers (a required one added later).
    const asks = (l: CartRow['lines'][number]) => l.answers !== null || (items.get(l.version_id)?.hasQuestions ?? false)
    const ofVersion = new Map<string, number>()
    for (const l of row.lines) ofVersion.set(l.version_id, (ofVersion.get(l.version_id) ?? 0) + l.quantity)
    const unbuyable = [...new Set(row.lines.filter((l) => !items.has(l.version_id)).map((l) => l.version_id))]
    const shown = unbuyable.length > 0 ? await catalog(context).cartLineDisplays(unbuyable) : new Map<string, CartLineDisplay>()
    const lines: CartLineView[] = row.lines.map((l) => {
      const item = items.get(l.version_id) ?? null
      const facts = factsOf(item)
      const checked = asks(l) && item?.version.price ? checkAnswers(questions.get(item.product.id) ?? [], l.version_id, item.version.price.amount, inputOf(l.answers ?? []), (u, q) => files.get(u) === q) : null
      // A line with no answers keeps no extras; it only learns it no longer fits.
      const extras = checked && (l.answers !== null || checked.problems.length > 0) ? { unit: checked.unitExtras, line: checked.lineExtras, invalid: checked.problems.length > 0, answers: checked.priced } : null
      return { ...priceLine({ lineId: l.id, versionId: l.version_id, quantity: l.quantity, versionQuantity: ofVersion.get(l.version_id) ?? l.quantity, item: facts, extras }), item, shown: item ? null : (shown.get(l.version_id) ?? null), discount: null, gift: l.gift }
    })
    const subtotal = lines.reduce<Money>((sum, l) => (l.lineTotal ? { amount: sum.amount + l.lineTotal.amount, currency } : sum), zero(currency))
    const priced = lines.filter((l): l is CartLineView & { lineTotal: Money } => l.lineTotal !== null)
    // Only a physical item is sent (CATALOG T14).
    const sent = priced.filter((l) => l.item?.product.productType === 'physical')
    const needsShipping = lines.some((l) => l.item?.product.productType === 'physical')
    const address = row.shipping_address
    let shippingOptions: DeliveryOption[] = []
    let deliverable: boolean | null = null
    // Without an address the quote is against the store's own country (loadView): collection and a switched-on flat rate are offered, a store with no country nothing yet (#1521).
    if (sent.length > 0 && loaded.quoted) {
      // Free delivery's threshold and the parcel's declared value are what is sent, never a download or gift card.
      const quoted = await loaded.quoted({ amount: sent.reduce((sum, l) => sum + l.lineTotal.amount, 0n), currency })
      if (quoted.ok) {
        shippingOptions = address ? quoted.value.options : quoted.value.options.filter((o) => o.id === 'pickup' || (o.id === 'flat' && quoted.value.flatRate))
        deliverable = address ? quoted.value.deliverable : null
      }
    }
    const chosen = shippingOptions.find((o) => o.id === row.shipping_option) ?? (address ? null : (shippingOptions.find((o) => o.id === 'flat') ?? null))
    const offerInput: CartOffersInput = {
      storeId,
      cartId: row.id,
      currency,
      codes: row.promotion_codes,
      customerId: row.customer_id,
      country: address?.country ?? null,
      // Until there is an address, the shop's market (the primary one on the main address) says where it goes (#2099).
      marketCountries: loaded.marketCountries,
      lines: priced.flatMap((l) =>
        l.item
          ? [{ key: l.lineId ?? l.versionId, versionId: l.versionId, productId: l.item.product.id, quantity: l.quantity, amount: l.lineTotal.amount, extras: l.unitExtras * BigInt(l.quantity) + l.lineExtras, giftCard: l.item.product.productType === 'gift_card', onSale: l.item.version.compareAt !== null }]
          : [],
      ),
      shipping: chosen?.amount.amount ?? null,
      now: loaded.offersAt,
      language,
    }
    const facts = await loaded.offerFacts
    const offers = priceCartOffers(facts, offerInput)
    return { lines, subtotal, priced, needsShipping, address, shippingOptions, deliverable, chosen, offers, offerInput, facts }
  }

  const priceView = async (context: TenantContext, row: CartRow, loaded: Loaded): Promise<CartView> => {
    const { setup } = loaded
    const { lines, subtotal, priced, needsShipping, address, chosen, offers, shippingOptions, deliverable } = await priceOffersOf(context, row, loaded)
    // A gift card carries no tax, which is charged on what it buys (CatEditor).
    const taxable = priced.filter((l) => l.item?.product.productType !== 'gift_card')
    const pickup = needsShipping && row.shipping_option === 'pickup'
    for (const l of lines) l.discount = l.lineTotal ? { amount: offers.pricing.lineDiscounts.get(l.lineId ?? l.versionId) ?? 0n, currency } : null
    // Tax is on what each line and the delivery come to after their offers (OFFERS fact 11).
    const afterOffers = taxable.map((l) => ({ ...l, lineTotal: { amount: l.lineTotal.amount - (l.discount?.amount ?? 0n), currency } }))
    const shippingDue = chosen ? chosen.amount.amount - offers.pricing.shippingDiscount : null
    // Tax follows where the goods go: the address, or the store itself for collection (CATALOG fact 37); with nothing to
    // send, where the shopper is billed, else the store (decided on #323).
    const home = setup?.country ? { country: setup.country, region: setup.region, postalCode: null } : null
    const taxAt = needsShipping ? (pickup ? home : address) : (row.billing_address ?? address ?? home)
    const taxTo = taxAt ? { country: taxAt.country, region: taxAt.region } : null
    const tax = setup && taxTo ? await taxOf(setup, taxTo, taxAt?.postalCode ?? null, afterOffers, shippingDue) : null
    const total = subtotal.amount - offers.pricing.discount + (chosen?.amount.amount ?? 0n) + (tax && !tax.inclusive ? tax.amount.amount : 0n)
    // A card in another currency than the cart's is never spent: money is never converted silently (decided on #323).
    const card = row.gift_card_id ? await giftCardById(sql, storeId, row.gift_card_id, now()) : null
    const giftCard = card && card.balance.currency === currency ? { ...card, applied: { amount: card.balance.amount < total ? card.balance.amount : total, currency } } : null
    const problems = checkoutProblems({
      lines,
      hasContact: Boolean(row.email || row.phone),
      needsShipping,
      shippingOption: row.shipping_option,
      hasShippingAddress: isDeliveryAddress(address),
      optionOffered: chosen !== null,
      taxKnown: tax !== null,
    })
    return {
      id: row.id,
      currency,
      email: row.email,
      phone: row.phone,
      note: row.shopper_note,
      business: row.buyer_business_name && row.buyer_tax_id ? { name: row.buyer_business_name, taxId: row.buyer_tax_id } : null,
      shippingAddress: address,
      billingAddress: row.billing_address,
      shippingOption: needsShipping ? row.shipping_option : null,
      checkoutStep: row.checkout_step,
      revision: row.revision,
      needsShipping,
      needsAgeConfirmation: lines.some((l) => l.item?.ageRestricted),
      lines,
      subtotal,
      discounts: offers.discounts.map((d) => ({ ...d, amount: { amount: d.amount, currency } })),
      discount: { amount: offers.pricing.discount, currency },
      codes: offers.codes,
      deliverable,
      shippingOptions,
      shipping: chosen?.amount ?? null,
      shippingDiscount: chosen ? { amount: offers.pricing.shippingDiscount, currency } : null,
      tax,
      total: { amount: total, currency },
      giftCard,
      giftCardLapsed: row.gift_card_id !== null && giftCard === null,
      amountDue: { amount: total - (giftCard?.applied.amount ?? 0n), currency },
      problems,
    }
  }

  const expiry = () => new Date(now().getTime() + cartLifeMs)
  const write = (tx: ScopedSql, row: CartRow, patch: CartPatch) =>
    updateCart(tx, row.id, { ...patch, ...(row.checkout_step === 'pay' && !('checkoutStep' in patch) ? { checkoutStep: 'ship' as const } : {}) }, { currency, marketId, language, expiresAt: expiry(), now: now() })

  /** The shopper's cart, priced now; null when it has none. */
  const cart = async (): Promise<CartView | null> => (await cartAnd(() => Promise.resolve(null))).cart

  /** The cart, and what the caller reads with it on the same transaction (placement's payment accounts, #1590). */
  const cartAnd = async <T>(also: (tx: ScopedSql) => Promise<T>): Promise<{ cart: CartView | null; also: T }> => {
    const read = await withScope(sql, deps.context, async (tx) => {
      const [row, extra] = await Promise.all([selectCart(tx, storeId, now()), also(tx)])
      return { extra, found: row && { row, loaded: await loadView(tx, deps.context, row) } }
    })
    return { cart: read.found ? await priceView(deps.context, read.found.row, read.found.loaded) : null, also: read.extra }
  }

  /** `after`: what the changed cart's priced view decides, once the change is committed. */
  const change = async (work: (tx: ScopedSql, row: CartRow) => Promise<void>, after?: (cart: CartView) => Promise<void>): Promise<CartResult<CartChange>> => {
    try {
      const read = await withScope(sql, deps.context, async (tx) => {
        // Read under the row's lock, so a change works on what the last one left (two tabs, two codes).
        if (!(await lockShopperCart(tx, storeId, now()))) throw new Refused('NO_CART')
        const found = await selectCart(tx, storeId, now())
        if (!found) throw new Refused('NO_CART')
        await work(tx, found)
        const row = await selectCart(tx, storeId, now())
        return row && { row, loaded: await loadView(tx, deps.context, row) }
      })
      if (!read) return { ok: false, reason: 'NO_CART' }
      const changed = await priceView(deps.context, read.row, read.loaded)
      await after?.(changed)
      return { ok: true, value: { cart: changed, token: null } }
    } catch (error) {
      if (error instanceof Refused) return refusalOf(error)
      throw error
    }
  }

  /** Which of the cart's files answer which question: a file answers only the question it was uploaded for (#1369). */
  const uploadsKnown = async (tx: ScopedSql, cartId: string | null, answers: readonly AnswerInput[]) => {
    if (cartId === null || !answers.some((a) => (a.uploadIds?.length ?? 0) > 0)) return () => false
    const files = new Map((await selectCartUploads(tx, cartId)).map((u) => [u.id, u.question_id]))
    return (uploadId: string, questionId: string) => files.get(uploadId) === questionId
  }

  /**
   * The line's answers checked against its product's questions now, priced for the cart; a product without questions
   * and no answers asks nothing more (#1368). Refused as ANSWERS_INVALID with what is wrong.
   */
  const answersFor = async (tx: ScopedSql, context: TenantContext, item: CartItem, versionId: string, answers: readonly AnswerInput[] | null, cartId: string | null): Promise<CheckedAnswers | null> => {
    if (!item.hasQuestions && (answers?.length ?? 0) === 0) return null
    if ((answers?.length ?? 0) > 10) throw new Refused('INVALID_INPUT')
    const questions = (await catalog(context).questionsIn(tx, [item.product.id])).get(item.product.id) ?? []
    if (!item.version.price) throw new Refused('UNAVAILABLE')
    const known = await uploadsKnown(tx, cartId, answers ?? [])
    const checked = checkAnswers(questions, versionId, item.version.price.amount, answers ?? [], known)
    if (checked.problems.length > 0) throw new Refused('ANSWERS_INVALID', checked.problems)
    return checked
  }

  /**
   * "Add to cart": the shopper's cart, or a new one: a signed-in shopper's on its account, a guest's behind a new token
   * handed back once. Only a version shoppers can see is added.
   */
  const add = async (versionId: string, quantity: number, giftInput: GiftInput | null = null, answers: readonly AnswerInput[] | null = null): Promise<CartResult<CartChange>> => {
    const id = versionId.toLowerCase()
    if (!isUuid(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) return { ok: false, reason: 'INVALID_INPUT' }
    const gift = giftInput ? cleanGift(giftInput, now()) : null
    // A gift card is one card a line, for the recipient chosen last; nothing else takes a recipient (decided on #323).
    const accept = (item: CartItem | undefined) => {
      if (!item) throw new Refused('UNAVAILABLE')
      const isGiftCard = item.product.productType === 'gift_card'
      if (isGiftCard !== (gift !== null) || (isGiftCard && quantity !== 1)) throw new Refused('INVALID_INPUT')
    }
    // One transaction finds the cart, looks up its items and writes the line; null when a guest's token opens no cart.
    const addIn = async (context: TenantContext, token: string | null, known: ReadonlyMap<string, CartItem> | null): Promise<CartResult<CartChange> | null> => {
      const done = await withScope(sql, context, async (tx) => {
        // Read under the row's lock, as change() does, so two quick adds of one item both count.
        let found = (await lockShopperCart(tx, storeId, now())) ? await selectCart(tx, storeId, now()) : null
        if (!found) {
          if (customerId === null && token === null) return null
          const tokenHash = context.caller.kind === 'shopper' ? (context.caller.orderTokenHash ?? null) : null
          await insertCart(tx, storeId, { customerId, tokenHash: customerId === null ? tokenHash : null, currency, marketId, language, expiresAt: expiry() })
          found = await selectCart(tx, storeId, now())
          if (!found) throw new Refused('NO_CART')
        }
        const ids = [...new Set([...found.lines.map((l) => l.version_id), id])]
        const items = known && ids.every((v) => known.has(v)) ? known : await catalog(context).cartItemsIn(tx, ids)
        const item = items.get(id)
        accept(item)
        const checked = item ? await answersFor(tx, context, item, id, answers, found.id) : null
        const stored = checked && checked.stored.length > 0 ? checked.stored : null
        // Equal answers add to their line (fact 56), so only a version and answers the cart doesn't hold make a new line.
        const joins = found.lines.some((l) => l.version_id === id && (stored ? l.answers !== null && canonical(l.answers) === canonical(stored) : l.answers === null))
        if (!joins && found.lines.length >= maxCartLines) throw new Refused('TOO_MANY_LINES')
        const lineId = gift
          ? await addCartLine(tx, storeId, found.id, id, stored, 1, 1)
          : await addCartLine(tx, storeId, found.id, id, stored, quantity, maxQuantity)
        if (gift) await setCartGift(tx, found.id, lineId, gift)
        await write(tx, found, {})
        const row = await selectCart(tx, storeId, now())
        if (!row) throw new Refused('NO_CART')
        return { row, loaded: await loadView(tx, context, row, items) }
      })
      return done && { ok: true, value: { cart: await priceView(context, done.row, done.loaded), token } }
    }
    // A new guest cart, behind a new token: the item is checked before the limiter counts it.
    const startGuestCart = async (): Promise<CartResult<CartChange>> => {
      const items = await catalog(deps.context).cartItems([id])
      accept(items.get(id))
      if (!(await deps.allowNewCart())) return { ok: false, reason: 'RATE_LIMITED' }
      const token = newSessionId()
      const context: TenantContext = { ...deps.context, caller: { kind: 'shopper', customerId: null, orderTokenHash: await hashSessionId(token) } }
      return (await addIn(context, token, items)) ?? { ok: false, reason: 'NO_CART' }
    }
    try {
      // A guest that presented no token holds no cart (migration 0066's policy), so none is looked for.
      if (customerId === null && !shopper?.orderTokenHash) return await startGuestCart()
      return (await addIn(deps.context, null, null)) ?? (await startGuestCart())
    } catch (error) {
      if (error instanceof Refused) return refusalOf(error)
      throw error
    }
  }

  /** How many of a line, named by its id, or of a version's line without answers; 0 takes it out. */
  const setQuantity = (versionId: string, quantity: number, lineId: string | null = null) =>
    change(async (tx, row) => {
      const id = versionId.toLowerCase()
      const line = lineId ? row.lines.find((l) => l.id === lineId.toLowerCase() && l.version_id === id) : row.lines.find((l) => l.version_id === id && l.answers === null)
      if (!isUuid(id) || !Number.isInteger(quantity) || quantity < 0 || quantity > (line?.gift ? 1 : maxQuantity) || !line) throw new Refused('INVALID_INPUT')
      await setCartLineQuantity(tx, row.id, line.id, quantity)
      if (quantity === 0) await releaseCartUploads(tx, row.id, uploadsIn(line.answers))
      // An emptied cart starts clean: the next product never inherits its codes (OFFERS-DESIGN §3.1).
      await write(tx, row, quantity === 0 && row.lines.length === 1 ? { promotionCodes: [] } : {})
    })

  /** Edit (storefront ARCHITECTURE §3.5): the line's answers replaced, checked as on add; equal answers join their line. */
  const setLineAnswers = (lineId: string, answers: readonly AnswerInput[]) =>
    change(async (tx, row) => {
      const line = isUuid(lineId.toLowerCase()) ? row.lines.find((l) => l.id === lineId.toLowerCase()) : undefined
      if (!line) throw new Refused('INVALID_INPUT')
      const item = (await catalog(deps.context).cartItemsIn(tx, [line.version_id])).get(line.version_id)
      if (!item) throw new Refused('UNAVAILABLE')
      const checked = await answersFor(tx, deps.context, item, line.version_id, answers, row.id)
      await setCartLineAnswers(tx, row.id, line.id, checked && checked.stored.length > 0 ? checked.stored : null, line.gift ? 1 : maxQuantity)
      // A file the new answers no longer name goes, unless another line still does.
      const kept = new Set(uploadsIn(checked?.stored ?? []))
      await releaseCartUploads(tx, row.id, uploadsIn(line.answers).filter((u) => !kept.has(u)))
      await write(tx, row, {})
    })

  /** The modal's live total: priced as the cart would price the line, writing nothing, never refusing for the answers. */
  const quote = async (versionId: string, quantity: number, answers: readonly AnswerInput[]): Promise<CartResult<CustomisationQuote>> => {
    const id = versionId.toLowerCase()
    if (!isUuid(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity || answers.length > 10) return { ok: false, reason: 'INVALID_INPUT' }
    return withScope(sql, deps.context, async (tx) => {
      const item = (await catalog(deps.context).cartItemsIn(tx, [id])).get(id)
      if (!item?.version.price) return { ok: false, reason: 'UNAVAILABLE' }
      const questions = (await catalog(deps.context).questionsIn(tx, [item.product.id])).get(item.product.id) ?? []
      const cartId = answers.some((a) => (a.uploadIds?.length ?? 0) > 0) ? ((await selectCart(tx, storeId, now()))?.id ?? null) : null
      const checked = checkAnswers(questions, id, item.version.price.amount, answers, await uploadsKnown(tx, cartId, answers))
      const facts = { price: item.version.price, available: item.version.available, inStock: item.version.inStock, continueSelling: item.version.continueSelling, soldHere: item.soldHere }
      const priced = priceLine({ versionId: id, quantity, item: facts, extras: { unit: checked.unitExtras, line: checked.lineExtras, invalid: false, answers: checked.priced } })
      return { ok: true, value: { unitPrice: priced.unitPrice, lineTotal: priced.lineTotal, answers: checked.priced, problems: checked.problems } }
    })
  }

  /**
   * Items and delivery to an address with no cart written (docs/api/AGENTS.md §3): today's prices, what is left, and the
   * store's delivery options. Offers and tax are worked out in a cart, which an agent creates next.
   */
  const deliveryQuote = async (lines: readonly { versionId: string; quantity: number }[], shipTo: { country: string; region: string | null; postal: string | null }): Promise<CartResult<DeliveryQuoteView>> => {
    const ids = lines.map((l) => l.versionId.toLowerCase())
    if (lines.length === 0 || lines.length > maxQuoteLines || new Set(ids).size !== ids.length || !ids.every(isUuid) || !lines.every((l) => Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= maxQuantity)) return { ok: false, reason: 'INVALID_INPUT' }
    const items = await withScope(sql, deps.context, (tx) => catalog(deps.context).cartItemsIn(tx, ids))
    const priced = lines.map((l, i) => {
      const id = ids[i] ?? ''
      const item = items.get(id) ?? null
      const line = priceLine({ versionId: id, quantity: l.quantity, item: factsOf(item) })
      return { versionId: id, quantity: l.quantity, unitPrice: line.unitPrice, lineTotal: line.lineTotal, problem: line.problem, physical: item?.product.productType === 'physical' }
    })
    const subtotal = priced.reduce((sum, l) => sum + (l.lineTotal?.amount ?? 0n), 0n)
    const sent = priced.filter((l) => l.physical && l.lineTotal !== null).map((l) => ({ versionId: l.versionId, quantity: l.quantity }))
    const shipping = sent.length > 0 ? await shippingFor(deps.context).quote({ lines: sent, shipTo, subtotal: { amount: subtotal, currency }, marketId }) : null
    if (shipping && !shipping.ok) return { ok: false, reason: shipping.reason === 'INVALID_INPUT' ? 'INVALID_INPUT' : 'UNAVAILABLE' }
    return {
      ok: true,
      value: {
        currency,
        lines: priced.map((l) => ({ versionId: l.versionId, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal, problem: l.problem })),
        subtotal: { amount: subtotal, currency },
        deliverable: shipping ? shipping.value.deliverable : true,
        options: shipping ? shipping.value.options : [],
      },
    }
  }

  const setContact = (input: { email?: string | null | undefined; phone?: string | null | undefined; note?: string | null | undefined }) =>
    change(async (tx, row) => {
      const contact = cleanContact(input)
      const note = input.note?.trim() || null
      if (!contact || (note?.length ?? 0) > 1000) throw new Refused('INVALID_INPUT')
      await write(tx, row, { ...contact, shopperNote: note, checkoutStep: row.checkout_step === 'ship' || row.checkout_step === 'pay' ? 'ship' : 'contact' })
    })

  /** A business buying: its name and an Indian GSTIN, checked by its pattern; null takes both off. */
  const setBusiness = (input: { name: string; taxId: string } | null) =>
    change(async (tx, row) => {
      const name = input?.name.trim() ?? ''
      const taxId = input ? taxIdOf('IN', input.taxId) : null
      if (input && (name.length === 0 || name.length > 200 || taxId?.kind !== 'gst')) throw new Refused('INVALID_INPUT')
      // A GSTIN only for a store in India, as checkout offers it (useCheckout's businessAllowed).
      if (input && (await selectTaxSetup(tx, storeId))?.country !== 'IN') throw new Refused('INVALID_INPUT')
      await write(tx, row, { business: input && taxId ? { name, taxId: taxId.number } : null })
    })

  /** The own-delivery warehouse the cart is quoted now, kept by the engine (decided on #841); placement takes it afresh. */
  const keepDeliveryWarehouse = async (view: CartView): Promise<void> => {
    const warehouseId = view.shippingOption === 'own_delivery' ? (view.shippingOptions.find((o) => o.id === 'own_delivery')?.warehouseId ?? null) : null
    await withSystemScope(sql, (tx) => setCartDeliveryWarehouse(tx, storeId, view.id, warehouseId))
  }

  const setShippingAddress = async (input: AddressInput) =>
    change(async (tx, row) => {
      const address = cleanAddress(input)
      if (!address?.phone) throw new Refused('INVALID_INPUT')
      await write(tx, row, { shippingAddress: address, checkoutStep: 'ship' })
    }, keepDeliveryWarehouse)

  /** Null bills the delivery address. */
  const setBillingAddress = (input: AddressInput | null) =>
    change(async (tx, row) => {
      const address = input ? cleanAddress(input) : null
      if (input && !address) throw new Refused('INVALID_INPUT')
      await write(tx, row, { billingAddress: address })
    })

  /** One of the options the cart is offered; checkout refuses one no longer offered. */
  const setShippingOption = async (option: string) =>
    change(async (tx, row) => {
      if (option !== 'courier' && option !== 'flat' && option !== 'pickup' && option !== 'own_delivery') throw new Refused('INVALID_INPUT')
      await write(tx, row, { shippingOption: option, checkoutStep: 'ship' })
    }, keepDeliveryWarehouse)

  /**
   * "Discount code or coupon": the code goes on the cart and the cart is priced with it. One that can't work whatever is
   * added (unknown, ended, used up, already used by this shopper) comes straight back off, with its state, and so does
   * one whose conditions the cart doesn't meet yet (#1644).
   */
  const applyCode = async (raw: string): Promise<CartResult<{ state: CodeState; cart: CartView }>> => {
    const code = normaliseCode(raw)
    const current = await withScope(sql, deps.context, (tx) => selectCart(tx, storeId, now()))
    if (!current) return { ok: false, reason: 'NO_CART' }
    if (!code) return { ok: true, value: { state: 'INVALID', cart: await view(deps.context, current) } }
    const without = (codes: readonly string[]) => codes.filter((c) => c.toLowerCase() !== code.toLowerCase())
    const added = await change(async (tx, row) => {
      const held = without(row.promotion_codes)
      if (held.length >= maxCartCodes) throw new Refused('TOO_MANY_CODES')
      await write(tx, row, { promotionCodes: [...held, code] })
    })
    if (!added.ok) return added
    const state = added.value.cart.codes.find((c) => c.code === code)?.state ?? 'INVALID'
    if (!deadCodeStates.includes(state) && state !== 'NOT_ELIGIBLE') return { ok: true, value: { state, cart: added.value.cart } }
    const removed = await change(async (tx, row) => {
      await write(tx, row, { promotionCodes: without(row.promotion_codes) })
    })
    return removed.ok ? { ok: true, value: { state, cart: removed.value.cart } } : removed
  }

  const removeCode = (raw: string) =>
    change(async (tx, row) => {
      await write(tx, row, { promotionCodes: row.promotion_codes.filter((c) => c.toLowerCase() !== raw.trim().toLowerCase()) })
    })

  /** "Continue to payment": everything priced and chosen, or the reasons it isn't. */
  const checkout = async (): Promise<CartResult<CartView>> => {
    const current = await cart()
    if (!current) return { ok: false, reason: 'NO_CART' }
    if (current.problems.length > 0) return { ok: false, reason: 'NOT_READY', problems: current.problems }
    const moved = await change(async (tx, row) => {
      await write(tx, row, { checkoutStep: 'pay' })
    })
    return moved.ok ? { ok: true, value: moved.value.cart } : moved
  }

  /**
   * On sign-in, the guest cart this request holds the token of becomes the account's (its customer set to the shopper's
   * own, which the policy allows only with the token). Its token stays, so the browser's next call still finds it.
   */
  const claim = async (): Promise<boolean> => {
    if (customerId === null || !shopper?.orderTokenHash) return false
    return withScope(sql, deps.context, async (tx) => {
      const guest = await selectGuestCartId(tx, storeId)
      if (!guest) return false
      return updateCart(tx, guest, { customerId }, { currency, marketId, language, expiresAt: expiry(), now: now() })
    })
  }

  /**
   * A gift card's number at checkout (FIRST-RELEASE §19): one card a cart, put there in system scope once the code opens a
   * card of this store in the cart's currency; any other code is the one refusal. The caller rate-limits it.
   */
  const setGiftCard = async (typed: string | null): Promise<CartResult<CartChange>> => {
    if (deps.preview) return { ok: false, reason: 'NOT_IN_PREVIEW' }
    const row = await withScope(sql, deps.context, (tx) => selectCart(tx, storeId, now()))
    if (!row) return { ok: false, reason: 'NO_CART' }
    const card = typed === null ? null : await findGiftCard(sql, storeId, typed, now())
    if (typed !== null && (!card || card.balance.currency !== currency)) return { ok: false, reason: 'GIFT_CARD_INVALID' }
    // The shopper has no write on the column; its cart was found as itself above.
    if (!(await withSystemScope(sql, (tx) => setCartGiftCard(tx, storeId, row.id, card?.id ?? null, now())))) return { ok: false, reason: 'NO_CART' }
    const after = await withScope(sql, deps.context, (tx) => selectCart(tx, storeId, now()))
    return after ? { ok: true, value: { cart: await view(deps.context, after), token: null } } : { ok: false, reason: 'NO_CART' }
  }

  /**
   * A shopper's file for an upload question (PLATFORM-PROMPT §5.4 "Uploads"): checked by its content against what the
   * question takes, at most 10 MB and 50 a cart, put on R2 under the cart and recorded as the shopper. Without a cart one is
   * started, as Add to cart starts one, and its token handed back once.
   */
  const upload = async (questionId: string, body: Uint8Array<ArrayBuffer>, files: UploadStore): Promise<CartResult<{ id: string; mime: UploadMime; token: string | null }>> => {
    const qid = questionId.toLowerCase()
    if (!isUuid(qid)) return { ok: false, reason: 'UNKNOWN_QUESTION' }
    if (body.byteLength > maxUploadBytes) return { ok: false, reason: 'FILE_TOO_LARGE' }
    const mime = sniffMime(body.subarray(0, 32))
    if (!mime || body.byteLength === 0) return { ok: false, reason: 'FILE_TYPE' }
    const question = await withScope(sql, deps.context, (tx) => selectShopUploadQuestion(tx, qid))
    if (!question) return { ok: false, reason: 'UNKNOWN_QUESTION' }
    if (!accepted(question.accept, mime)) return { ok: false, reason: 'FILE_TYPE' }
    const checksum = await sha256Hex(body)
    const id = crypto.randomUUID()
    // The cart first (made if need be), the file on R2 with no transaction open, then its row under the cart's lock.
    const cartFor = (context: TenantContext, token: string | null) =>
      withScope(sql, context, async (tx) => {
        let found = await selectCart(tx, storeId, now())
        if (!found) {
          if (customerId === null && token === null) return null
          const tokenHash = context.caller.kind === 'shopper' ? (context.caller.orderTokenHash ?? null) : null
          await insertCart(tx, storeId, { customerId, tokenHash: customerId === null ? tokenHash : null, currency, marketId, language, expiresAt: expiry() })
          found = await selectCart(tx, storeId, now())
          if (!found) throw new Refused('NO_CART')
        }
        if ((await selectCartUploads(tx, found.id)).length >= maxCartUploads) throw new Refused('TOO_MANY_UPLOADS')
        return found.id
      })
    const record = (context: TenantContext, cartId: string) =>
      withScope(sql, context, async (tx) => {
        await lockCartRow(tx, storeId, cartId)
        if ((await selectCartUploads(tx, cartId)).length >= maxCartUploads) throw new Refused('TOO_MANY_UPLOADS')
        await insertShopperUpload(tx, { id, storeId, orderId: cartId, questionId: qid, mime, bytes: body.byteLength, checksum })
      })
    // A file whose row never committed: deleted now, or queued when R2 refuses; if both fail, the error names its ids (never its content).
    const unput = async (key: string) => {
      const gone = files.delete ? await files.delete(key).then(() => true, () => false) : false
      if (gone) return
      // No row was deleted, so no trigger queues it: the job is written in system scope (the shop role has no outbox grant).
      await withSystemScope(sql, (tx) => insertOutbox(tx, { kind: uploadDeleteKind, idempotencyKey: id, payload: { key }, partnerId: deps.context.partnerId, storeId })).catch((cause: unknown) => {
        throw new Error(`upload: ${key} left on R2, its delete and its job both refused`, { cause })
      })
    }
    const putIn = async (context: TenantContext, token: string | null) => {
      const cartId = await cartFor(context, token)
      if (!cartId) return null
      const key = uploadKey(storeId, cartId, id)
      await files.put(key, body, { httpMetadata: { contentType: mime } })
      try {
        await record(context, cartId)
      } catch (error) {
        await unput(key)
        throw error
      }
      return { id, mime, token }
    }
    try {
      if (customerId === null && !shopper?.orderTokenHash) {
        if (!(await deps.allowNewCart())) return { ok: false, reason: 'RATE_LIMITED' }
        const token = newSessionId()
        const context: TenantContext = { ...deps.context, caller: { kind: 'shopper', customerId: null, orderTokenHash: await hashSessionId(token) } }
        const made = await putIn(context, token)
        return made ? { ok: true, value: made } : { ok: false, reason: 'NO_CART' }
      }
      const done = await putIn(deps.context, null)
      return done ? { ok: true, value: done } : { ok: false, reason: 'NO_CART' }
    } catch (error) {
      if (error instanceof Refused) return refusalOf(error)
      throw error
    }
  }

  /** "Remove" on a file in the modal: one of the shopper's carts', even past its life, not named by a line; its object's deletion is queued. */
  const removeUpload = async (uploadId: string): Promise<CartResult<true>> => {
    const id = uploadId.toLowerCase()
    if (!isUuid(id)) return { ok: false, reason: 'UPLOAD_NOT_FOUND' }
    try {
      return await withScope(sql, deps.context, async (tx) => {
        const held = await selectUploadCart(tx, storeId, id)
        if (!held) throw new Refused('UPLOAD_NOT_FOUND')
        await lockCartRow(tx, storeId, held.order_id)
        if ((await selectUploadCart(tx, storeId, id))?.named !== false) throw new Refused('UPLOAD_IN_USE')
        await releaseCartUploads(tx, held.order_id, [id])
        return { ok: true as const, value: true as const }
      })
    } catch (error) {
      if (error instanceof Refused) return refusalOf(error)
      throw error
    }
  }

  /** The guest cart the request's token really opens (expired or not), for keying a limit on it; null for a made-up token. */
  const guestCartId = () => withScope(sql, deps.context, (tx) => selectGuestCartId(tx, storeId))

  /** The shareable codes this cart would take now, best first (#1698); none without a cart. */
  const availableOffers = async (): Promise<AvailableOffer[]> => {
    const read = await withScope(sql, deps.context, async (tx) => {
      const row = await selectCart(tx, storeId, now())
      return row && { row, loaded: await loadView(tx, deps.context, row, null, true) }
    })
    if (!read) return []
    const { offerInput, facts } = await priceOffersOf(deps.context, read.row, read.loaded)
    return availableOffersOf(facts, offerInput)
  }

  return { cart, cartAnd, availableOffers, guestCartId, add, setQuantity, setLineAnswers, quote, deliveryQuote, upload, removeUpload, setContact, setBusiness, setShippingAddress, setBillingAddress, setShippingOption, applyCode, removeCode, applyGiftCard: (code: string) => setGiftCard(code), removeGiftCard: () => setGiftCard(null), checkout, claim }
}
