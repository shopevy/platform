import { z } from 'zod'
import { returnReasons } from '#engine/modules/orders/index'
import { fromMajor, minorDigits, toMajor, toMinorString, type Money as Amount } from '#core/money'

// The store's MCP tools (docs/api/AGENTS.md §3, §4): each runs Shop API operations as the caller would, so prices, stock,
// offers, tax, payment and isolation are the engine's own; nothing here prices or writes on its own.

/** Runs one Shop API operation for this call: the cart token, when given, names the guest's cart as X-Shop-Cart does. */
export type ShopCall = (source: string, variables: Record<string, unknown>, cartToken?: string | null) => Promise<{ data: Record<string, unknown> | null; error: { code: string; message: string } | null }>

export interface ToolAnnotations {
  title: string
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}

export interface ToolResult {
  /** The compact answer, as JSON for the model. */
  structured: Record<string, unknown>
  isError: boolean
}

export interface Tool {
  name: string
  description: string
  annotations: ToolAnnotations
  input: z.ZodObject
  /** Only on the signed-in endpoint, `/mcp/account` (§3): the customer's own data. */
  account?: true
  run: (input: Record<string, unknown>, call: ShopCall, by: { agent: string; currency: string }) => Promise<ToolResult>
}

type Money = { amount: string; currency: string } | null | undefined
const majorAmount = z.string().regex(/^(0|[1-9][0-9]{0,12})(\.[0-9]{1,4})?$/)
const money = (m: Money) => (m?.amount != null && m.currency ? { amount: toMajor({ amount: BigInt(m.amount), currency: m.currency }), currency: m.currency } : null)
const ok = (structured: Record<string, unknown>): ToolResult => ({ structured, isError: false })
/** An error the agent can act on: what happened, and what to do next (§4). */
const refused = (code: string, message: string, next: string): ToolResult => ({ structured: { error: code, message, next }, isError: true })
const text = (html: string | null | undefined, max: number) => (html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

const nextFor: Record<string, string> = {
  STORE_UNAVAILABLE: 'This shop is closed right now; try another shop.',
  RATE_LIMITED: 'Wait a minute, then try again.',
  NOT_READY: 'Call update_cart with what the cart still needs (contact, shipping_address with a phone, shipping_option), then try again.',
  OUT_OF_STOCK: 'Call get_cart, lower the quantity or remove the sold-out item, then try again.',
  CART_CHANGED: 'Prices or the cart changed. Call get_cart, show the customer the new total, then try again.',
  METHOD_UNAVAILABLE: 'Call get_store_policies for the payment methods this shop takes.',
  AGE_CONFIRMATION_REQUIRED: 'Something in the cart is for adults only, and only the customer can confirm their age. Send them to the shop’s website to buy it, or take it out of the cart.',
  AGENTS_OFF: 'This shop does not take orders from AI agents. Send the customer to the shop’s website.',
  NOT_FOUND: 'Check the id. A guest order needs the cart_token it was placed with.',
  INVALID_INPUT: 'Check the arguments against the tool’s schema.',
  NO_CART: 'Call create_cart first and keep the cart_token it returns.',
  QUERY_TOO_LARGE: 'Ask for fewer items at once.',
}
const failed = (error: { code: string; message: string }) => refused(error.code, error.message, nextFor[error.code] ?? 'Try again, or send the customer to the shop’s website.')

const summaryFields = 'id name slug inStock price { amount currency } compareAt { amount currency } maxPrice { amount currency }'
const productFields = `id name slug brand description productType inStock soldHere updatedAt returns warranty price { amount currency } compareAt { amount currency }
  options { id name values { id name } } versions { id name sku gtin inStock available price { amount currency } compareAt { amount currency } choices { optionId valueId } }
  specs { name value } returnPolicy { accepted windowDays shippingPaidBy refundMethod }`
const cartFields = `id currency readyToPay checkoutStep problems email phone shippingOption needsShipping
  lines { id versionId productName versionName quantity available problem unitPrice { amount currency } lineTotal { amount currency } }
  codes { code state } subtotal { amount currency } discount { amount currency } shipping { amount currency } tax { amount { amount currency } pricesIncludeTax } total { amount currency }
  shippingOptions { id amount { amount currency } minDays maxDays } shippingAddress { name line1 city region postalCode country }`

type Version = { id: string; name: string | null; sku: string | null; gtin: string | null; inStock: boolean; available: number | null; price: Money; compareAt: Money; choices: { optionId: string; valueId: string }[] }
type Product = { id: string; name: string; slug: string; brand: string | null; description: string; productType: string; inStock: boolean; soldHere: boolean; updatedAt: string; returns: string | null; warranty: string | null; price: Money; compareAt: Money; options: { id: string; name: string; values: { id: string; name: string }[] }[]; versions: Version[]; specs: { name: string; value: string }[]; returnPolicy: unknown }

const productOut = (p: Product) => {
  const valueName = new Map(p.options.flatMap((o) => o.values.map((v) => [v.id, { option: o.name, value: v.name }] as const)))
  return {
    product_id: p.id,
    name: p.name,
    brand: p.brand,
    url_path: `/products/${p.slug}/`,
    description: text(p.description, 600),
    in_stock: p.inStock,
    sold_to_this_market: p.soldHere,
    price: money(p.price),
    compare_at: money(p.compareAt),
    variants: p.versions.map((v) => ({
      variant_id: v.id,
      attributes: Object.fromEntries(v.choices.flatMap((c) => {
        const named = valueName.get(c.valueId)
        return named ? [[named.option, named.value]] : []
      })),
      sku: v.sku,
      gtin: v.gtin,
      price: money(v.price),
      compare_at: money(v.compareAt),
      in_stock: v.inStock,
      available: v.available,
    })),
    specs: p.specs.slice(0, 20),
    returns: text(p.returns, 300) || null,
    warranty: text(p.warranty, 300) || null,
    return_policy: p.returnPolicy,
    updated_at: p.updatedAt,
  }
}

type Cart = { id: string; currency: string; readyToPay: boolean; checkoutStep: string | null; problems: string[]; email: string | null; phone: string | null; shippingOption: string | null; needsShipping: boolean; lines: { id: string; versionId: string; productName: string; versionName: string | null; quantity: number; available: number | null; problem: string | null; unitPrice: Money; lineTotal: Money }[]; codes: { code: string; state: string }[]; subtotal: Money; discount: Money; shipping: Money; tax: { amount: Money; pricesIncludeTax: boolean } | null; total: Money; shippingOptions: { id: string; amount: Money; minDays: number | null; maxDays: number | null }[]; shippingAddress: unknown }

const cartOut = (c: Cart, cartToken: string) => ({
  cart_token: cartToken,
  ready_to_pay: c.readyToPay,
  still_needed: c.problems,
  lines: c.lines.map((l) => ({ line_id: l.id, variant_id: l.versionId, name: l.versionName ? `${l.productName} (${l.versionName})` : l.productName, quantity: l.quantity, unit_price: money(l.unitPrice), line_total: money(l.lineTotal), problem: l.problem })),
  codes: c.codes,
  subtotal: money(c.subtotal),
  discount: money(c.discount),
  shipping: money(c.shipping),
  tax: c.tax ? { amount: money(c.tax.amount), included_in_prices: c.tax.pricesIncludeTax } : null,
  total: money(c.total),
  contact: { email: c.email, phone: c.phone },
  shipping_address: c.shippingAddress,
  shipping_option: c.shippingOption,
  shipping_options: c.shippingOptions.map((o) => ({ id: o.id, price: money(o.amount), min_days: o.minDays, max_days: o.maxDays })),
})

const readOnly = (title: string): ToolAnnotations => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false })
const writes = (title: string, destructive = false): ToolAnnotations => ({ title, readOnlyHint: false, destructiveHint: destructive, idempotentHint: false, openWorldHint: false })

const id = z.uuid()
const token = z.string().regex(/^[0-9a-f]{64}$/).describe('The cart_token create_cart returned; keep it for this customer.')
const items = z.array(z.object({ variant_id: id, quantity: z.number().int().min(1).max(99) })).min(1).max(20)
const address = z.object({
  name: z.string().min(1).max(100),
  line1: z.string().min(1).max(200),
  line2: z.string().max(200).optional(),
  city: z.string().min(1).max(100),
  region: z.string().max(100).optional(),
  postal_code: z.string().max(20).optional(),
  country: z.string().length(2).describe('ISO 3166-1 alpha-2, e.g. IN, US, AE'),
  phone: z.string().min(6).max(20).describe('With country code, e.g. +919800000000; couriers need it'),
})

const cartQuery = `{ cart { ${cartFields} } }`

const readCart = async (call: ShopCall, cartToken: string): Promise<ToolResult> => {
  const r = await call(cartQuery, {}, cartToken)
  if (r.error) return failed(r.error)
  const cart = r.data?.['cart'] as Cart | null
  return cart ? ok(cartOut(cart, cartToken)) : refused('NO_CART', 'No cart for this token.', nextFor['NO_CART'] ?? '')
}

export const tools: readonly Tool[] = [
  {
    name: 'search_products',
    description: 'Search this shop’s catalogue. Filter by words, category (collection slug), price range in major units, and stock. Returns compact summaries; call get_product for variants.',
    annotations: readOnly('Search products'),
    input: z.object({
      query: z.string().max(100).optional(),
      category: z.string().max(120).optional().describe('A collection slug, from get_store_policies'),
      min_price: majorAmount.optional().describe('In the shop’s currency, major units as a decimal string, e.g. "19.99"'),
      max_price: majorAmount.optional().describe('In the shop’s currency, major units as a decimal string'),
      in_stock: z.boolean().optional(),
      sort: z.enum(['NEWEST', 'PRICE_LOW', 'PRICE_HIGH', 'NAME', 'BEST_SELLING']).optional(),
      limit: z.number().int().min(1).max(20).optional(),
      cursor: z.string().max(200).optional(),
    }),
    run: async (input, call, by) => {
      const i = input as { query?: string; category?: string; min_price?: string; max_price?: string; in_stock?: boolean; sort?: string; limit?: number; cursor?: string }
      // Decimal strings to minor units without a float (AGENTS.md "Data"); too many places for the currency is a bad argument.
      const bounds = [i.min_price, i.max_price].map((v) => (v === undefined ? null : fromMajor(v, by.currency)))
      if (bounds.some((b, n) => b === null && [i.min_price, i.max_price][n] !== undefined)) return failed({ code: 'INVALID_INPUT', message: `Prices are decimals in ${by.currency} with at most ${minorDigits(by.currency)} decimal places.` })
      const minor = (b: Amount | null | undefined) => (b ? toMinorString(b) : null)
      const r = await call(
        `query S($search: String, $collection: String, $min: String, $max: String, $inStock: Boolean, $sort: ShopProductSort, $first: Int, $after: String) {
          products(search: $search, collection: $collection, minPrice: $min, maxPrice: $max, inStock: $inStock, sort: $sort, first: $first, after: $after) { nodes { ${summaryFields} } pageInfo { hasNextPage endCursor } } }`,
        { search: i.query ?? null, collection: i.category ?? null, min: minor(bounds[0]), max: minor(bounds[1]), inStock: i.in_stock ?? null, sort: i.sort ?? null, first: i.limit ?? 10, after: i.cursor ?? null },
      )
      if (r.error) return failed(r.error)
      const page = r.data?.['products'] as { nodes: { id: string; name: string; slug: string; inStock: boolean; price: Money; compareAt: Money; maxPrice: Money }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
      return ok({
        products: page.nodes.map((p) => ({ product_id: p.id, name: p.name, url_path: `/products/${p.slug}/`, in_stock: p.inStock, price_from: money(p.price), price_to: money(p.maxPrice), compare_at: money(p.compareAt) })),
        next_cursor: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null,
      })
    },
  },
  {
    name: 'get_product',
    description: 'One product with its variants (variant_id, attributes, SKU, GTIN, price, stock), specs and return policy.',
    annotations: readOnly('Get product'),
    input: z.object({ product_id: id }),
    run: async (input, call) => {
      const r = await call(`query P($id: ID!) { product(id: $id) { ${productFields} } }`, { id: (input as { product_id: string }).product_id })
      if (r.error) return failed(r.error)
      const p = r.data?.['product'] as Product | null
      return p ? ok(productOut(p)) : refused('NOT_FOUND', 'No such product here.', 'Call search_products to find it again.')
    },
  },
  {
    name: 'compare_products',
    description: 'Two to five products of this shop side by side: price, stock, brand, attributes and specs.',
    annotations: readOnly('Compare products'),
    input: z.object({ product_ids: z.array(id).min(2).max(5) }),
    run: async (input, call) => {
      const ids = (input as { product_ids: string[] }).product_ids
      const found = await Promise.all(ids.map((pid) => call(`query P($id: ID!) { product(id: $id) { ${productFields} } }`, { id: pid })))
      const error = found.find((f) => f.error)?.error
      if (error) return failed(error)
      const products = found.map((f) => f.data?.['product'] as Product | null).filter((p): p is Product => p !== null).map(productOut)
      return ok({ products: products.map((p) => ({ product_id: p.product_id, name: p.name, brand: p.brand, price: p.price, in_stock: p.in_stock, variants: p.variants.length, attributes: [...new Set(p.variants.flatMap((v) => Object.entries(v.attributes).map(([k, v2]) => `${k}: ${v2}`)))], specs: p.specs })), missing: ids.length - products.length })
    },
  },
  {
    name: 'get_delivery_quote',
    description: 'Delivery options, prices and days to a country and postal code (pincode), with today’s item prices, before any cart exists. Offers and tax are worked out in the cart.',
    annotations: readOnly('Get delivery quote'),
    input: z.object({ items, country: z.string().length(2), postal_code: z.string().max(20).optional(), region: z.string().max(100).optional() }),
    run: async (input, call) => {
      const i = input as { items: { variant_id: string; quantity: number }[]; country: string; postal_code?: string; region?: string }
      const r = await call(
        `query Q($lines: [ShopQuoteLineInput!]!, $country: String!, $postal: String, $region: String) { deliveryQuote(lines: $lines, country: $country, postalCode: $postal, region: $region) {
          subtotal { amount currency } deliverable pricesIncludeTax lines { versionId quantity unitPrice { amount currency } lineTotal { amount currency } problem } options { id amount { amount currency } minDays maxDays } } }`,
        { lines: i.items.map((x) => ({ versionId: x.variant_id, quantity: x.quantity })), country: i.country.toUpperCase(), postal: i.postal_code ?? null, region: i.region ?? null },
      )
      if (r.error) return failed(r.error)
      const q = r.data?.['deliveryQuote'] as { subtotal: Money; deliverable: boolean; pricesIncludeTax: boolean; lines: { versionId: string; quantity: number; unitPrice: Money; lineTotal: Money; problem: string | null }[]; options: { id: string; amount: Money; minDays: number | null; maxDays: number | null }[] }
      return ok({
        deliverable: q.deliverable,
        items_subtotal: money(q.subtotal),
        prices_include_tax: q.pricesIncludeTax,
        lines: q.lines.map((l) => ({ variant_id: l.versionId, quantity: l.quantity, unit_price: money(l.unitPrice), line_total: money(l.lineTotal), problem: l.problem })),
        options: q.options.map((o) => ({ id: o.id, price: money(o.amount), min_days: o.minDays, max_days: o.maxDays })),
      })
    },
  },
  {
    name: 'get_store_policies',
    description: 'The shop’s name, currency, whether prices include tax, the payment methods an agent can use, its return policy and its categories.',
    annotations: readOnly('Get store policies'),
    input: z.object({}),
    run: async (_, call) => {
      const r = await call('{ store { name currency pricesIncludeTax contactEmail } paymentOptions { provider kind } collections(first: 50) { nodes { slug name } } returnPolicy { accepted windowDays shippingPaidBy refundMethod } }', {})
      if (r.error) return failed(r.error)
      const store = r.data?.['store'] as { name: string; currency: string; pricesIncludeTax: boolean; contactEmail: string | null }
      const options = (r.data?.['paymentOptions'] as { provider: string; kind: string }[]).filter((o) => agentProviders.has(o.provider))
      return ok({
        name: store.name,
        currency: store.currency,
        prices_include_tax: store.pricesIncludeTax,
        contact_email: store.contactEmail,
        payment_methods: options.map((o) => o.provider),
        return_policy: r.data?.['returnPolicy'] ?? null,
        categories: (r.data?.['collections'] as { nodes: { slug: string; name: string }[] }).nodes,
      })
    },
  },
  {
    name: 'get_cart',
    description: 'The cart as it is now: lines, offers, delivery, tax, total and what is still needed before checkout.',
    annotations: readOnly('Get cart'),
    input: z.object({ cart_token: token }),
    run: async (input, call) => readCart(call, (input as { cart_token: string }).cart_token),
  },
  {
    name: 'create_cart',
    description: 'Start a guest cart with these variants. Returns a cart_token: keep it, every later cart, checkout and order call needs it.',
    annotations: writes('Create cart'),
    input: z.object({ items }),
    run: async (input, call) => {
      const lines = (input as { items: { variant_id: string; quantity: number }[] }).items
      const [first, ...rest] = lines
      if (!first) return refused('INVALID_INPUT', 'No items.', nextFor['INVALID_INPUT'] ?? '')
      const made = await call('mutation A($v: ID!, $q: Int!) { addToCart(versionId: $v, quantity: $q) { cartToken } }', { v: first.variant_id, q: first.quantity })
      if (made.error) return failed(made.error)
      const cartToken = (made.data?.['addToCart'] as { cartToken: string | null }).cartToken
      if (!cartToken) return refused('NO_CART', 'The cart wasn’t made.', 'Try again.')
      for (const l of rest) {
        const added = await call('mutation A($v: ID!, $q: Int!) { addToCart(versionId: $v, quantity: $q) { cartToken } }', { v: l.variant_id, q: l.quantity }, cartToken)
        if (added.error) return failed(added.error)
      }
      return readCart(call, cartToken)
    },
  },
  {
    name: 'update_cart',
    description:
      'Change the cart: set quantities (0 removes), add variants, apply a discount code, set the customer’s contact, the shipping address (with phone) and a shipping option id from shipping_options. Ask the customer before giving their details.',
    annotations: writes('Update cart'),
    input: z.object({
      cart_token: token,
      set_quantities: z.array(z.object({ variant_id: id, quantity: z.number().int().min(0).max(99) })).max(20).optional(),
      discount_code: z.string().min(1).max(40).optional(),
      contact: z.object({ email: z.email().max(254).optional(), phone: z.string().max(20).optional() }).optional(),
      shipping_address: address.optional(),
      shipping_option: z.enum(['courier', 'flat', 'pickup', 'own_delivery']).optional(),
    }),
    run: async (input, call) => {
      const i = input as { cart_token: string; set_quantities?: { variant_id: string; quantity: number }[]; discount_code?: string; contact?: { email?: string; phone?: string }; shipping_address?: z.infer<typeof address>; shipping_option?: string }
      const steps: [string, Record<string, unknown>][] = [
        ...(i.set_quantities ?? []).map((q): [string, Record<string, unknown>] => ['mutation Q($v: ID!, $q: Int!) { setCartQuantity(versionId: $v, quantity: $q) { cartToken } }', { v: q.variant_id, q: q.quantity }]),
        ...(i.contact ? [['mutation C($e: String, $p: String) { setCartContact(email: $e, phone: $p) { cartToken } }', { e: i.contact.email ?? null, p: i.contact.phone ?? null }] as [string, Record<string, unknown>]] : []),
        ...(i.shipping_address
          ? [[
              'mutation S($a: ShopAddressInput!) { setShippingAddress(address: $a) { cartToken } }',
              { a: { name: i.shipping_address.name, line1: i.shipping_address.line1, line2: i.shipping_address.line2 ?? null, city: i.shipping_address.city, region: i.shipping_address.region ?? null, postalCode: i.shipping_address.postal_code ?? null, country: i.shipping_address.country.toUpperCase(), phone: i.shipping_address.phone } },
            ] as [string, Record<string, unknown>]]
          : []),
        ...(i.shipping_option ? [['mutation O($o: String!) { setShippingOption(option: $o) { cartToken } }', { o: i.shipping_option }] as [string, Record<string, unknown>]] : []),
        ...(i.discount_code ? [['mutation D($c: String!) { applyCode(code: $c) { state } }', { c: i.discount_code }] as [string, Record<string, unknown>]] : []),
      ]
      for (const [source, variables] of steps) {
        const r = await call(source, variables, i.cart_token)
        if (r.error) return failed(r.error)
      }
      return readCart(call, i.cart_token)
    },
  },
  {
    name: 'create_checkout',
    description:
      'Place the order from a ready cart and return a payment_url on the payment provider’s own page for the customer to pay. Never charges: the customer pays there. Unpaid by pay_by, the order is cancelled. Show the customer the total first.',
    annotations: writes('Create checkout'),
    input: z.object({ cart_token: token, payment_method: z.string().max(40).optional().describe('One of get_store_policies’ payment_methods; the first is used when left out') }),
    run: async (input, call) => {
      const i = input as { cart_token: string; payment_method?: string }
      const options = ((await call('{ paymentOptions { provider } }', {})).data?.['paymentOptions'] as { provider: string }[] | null) ?? []
      const usable = options.map((o) => o.provider).filter((p) => agentProviders.has(p))
      const provider = i.payment_method ?? usable[0]
      if (!provider || !usable.includes(provider)) return refused('METHOD_UNAVAILABLE', 'This shop takes no payment an agent can hand on.', 'Send the customer to the shop’s website to pay.')
      const ready = await call('mutation { checkout { readyToPay problems } }', {}, i.cart_token)
      if (ready.error) return failed(ready.error)
      const r = await call(
        'mutation P($p: String!) { placeOrder(provider: $p, paymentLink: true) { orderId number total { amount currency } payBy payment { paymentUrl } } }',
        { p: provider },
        i.cart_token,
      )
      if (r.error) return failed(r.error)
      const placed = r.data?.['placeOrder'] as { orderId: string; number: string; total: Money; payBy: string | null; payment: { paymentUrl: string | null } | null }
      return ok({ order_id: placed.orderId, order_number: placed.number, total: money(placed.total), payment_url: placed.payment?.paymentUrl ?? null, pay_by: placed.payBy, note: 'Give the customer payment_url. The order is cancelled if unpaid by pay_by.' })
    },
  },
  {
    name: 'get_order_status',
    description: 'An order’s state, payment, shipments and delivery. A guest order needs the cart_token it was placed with.',
    annotations: readOnly('Get order status'),
    input: z.object({ order_id: id, cart_token: token.optional() }),
    run: async (input, call) => {
      const i = input as { order_id: string; cart_token?: string }
      const r = await call(
        `query O($id: ID!) { order(id: $id) { id number state paymentState paymentDueBy placedAt total { amount currency } lines { id name versionName quantity } shipments { courierName trackingNumber trackingUrl shippedAt } delivery { state etaAt } } }`,
        { id: i.order_id },
        i.cart_token ?? null,
      )
      if (r.error) return failed(r.error)
      const o = r.data?.['order'] as { id: string; number: string; state: string; paymentState: string; paymentDueBy: string | null; placedAt: string; total: Money; lines: unknown[]; shipments: unknown[]; delivery: unknown } | null
      return o ? ok({ order_id: o.id, order_number: o.number, state: o.state, payment_state: o.paymentState, pay_by: o.paymentDueBy, placed_at: o.placedAt, total: money(o.total), lines: o.lines, shipments: o.shipments, delivery: o.delivery }) : refused('NOT_FOUND', 'No such order for this caller.', nextFor['NOT_FOUND'] ?? '')
    },
  },
  {
    name: 'cancel_order',
    description: 'Cancel an order that is not yet paid or shipped; its items go back on sale. A paid order is the shop’s to cancel: tell the customer to contact it. Confirm with the customer first.',
    annotations: writes('Cancel order', true),
    input: z.object({ order_id: id, cart_token: token.optional() }),
    run: async (input, call) => {
      const i = input as { order_id: string; cart_token?: string }
      const r = await call('mutation C($id: ID!) { cancelMyOrder(orderId: $id) }', { id: i.order_id }, i.cart_token ?? null)
      return r.error ? failed(r.error) : ok({ order_id: i.order_id, cancelled: true })
    },
  },
  {
    name: 'request_return',
    description: 'Ask the shop to take back shipped items, within its return window. The shop receives and refunds them. line_id comes from get_order_status.',
    annotations: writes('Request return'),
    input: z.object({
      order_id: id,
      cart_token: token.optional(),
      lines: z.array(z.object({ line_id: id, quantity: z.number().int().min(1).max(99) })).min(1).max(20),
      reason: z.enum(returnReasons),
      note: z.string().max(1000).optional(),
    }),
    run: async (input, call) => {
      const i = input as { order_id: string; cart_token?: string; lines: { line_id: string; quantity: number }[]; reason: string; note?: string }
      const r = await call(
        'mutation R($id: ID!, $lines: [ShopReturnLineInput!]!, $reason: String!, $note: String) { requestReturn(orderId: $id, lines: $lines, reason: $reason, note: $note) }',
        { id: i.order_id, lines: i.lines.map((l) => ({ lineId: l.line_id, quantity: l.quantity })), reason: i.reason, note: i.note ?? null },
        i.cart_token ?? null,
      )
      return r.error ? failed(r.error) : ok({ order_id: i.order_id, return_number: r.data?.['requestReturn'] })
    },
  },
  {
    name: 'list_my_orders',
    description: 'The signed-in customer’s orders in this shop, newest first.',
    annotations: readOnly('List my orders'),
    account: true,
    input: z.object({ cursor: z.string().max(200).optional() }),
    run: async (input, call) => {
      const r = await call('query H($after: String) { orderHistory(first: 20, after: $after) { nodes { id number state paymentState placedAt itemCount total { amount currency } } pageInfo { hasNextPage endCursor } } }', { after: (input as { cursor?: string }).cursor ?? null })
      if (r.error) return failed(r.error)
      const page = r.data?.['orderHistory'] as { nodes: { id: string; number: string; state: string; paymentState: string; placedAt: string; itemCount: number; total: Money }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
      return ok({ orders: page.nodes.map((o) => ({ order_id: o.id, order_number: o.number, state: o.state, payment_state: o.paymentState, placed_at: o.placedAt, items: o.itemCount, total: money(o.total) })), next_cursor: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null })
    },
  },
]

/** Ways to pay an agent may hand on as a link: the customer approves on the provider's page. Never cash on delivery, a transfer or Fastrr (decided 2026-12-29). */
export const agentProviders: ReadonlySet<string> = new Set(['stripe', 'razorpay', 'cashfree', 'phonepe', 'paypal'])

/** Anonymous `/mcp` gets every tool but the account's; a bearer token's scope is `orders.read`, so `/mcp/account` gets only reads (§3). */
export const toolsFor = (signedIn: boolean) => tools.filter((t) => (signedIn ? t.annotations.readOnlyHint : !t.account))

