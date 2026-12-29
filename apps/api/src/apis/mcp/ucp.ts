import { z } from 'zod'
import type { Shopper } from '#auth/shopCaller'
import { agentProviders, type ShopCall, type Tool, type ToolResult } from './tools'

// The Universal Commerce Protocol on a store (docs/api/AGENTS.md §9; ucp.dev, version 2026-08-25): its business profile
// at /.well-known/ucp, and the checkout capability's MCP binding at /ucp/mcp. A UCP checkout is a guest cart: its id is the
// cart token. Payment is never completed here: complete_checkout places the order and answers `requires_escalation` with
// the provider's page as `continue_url`, where the buyer pays.

export const ucpVersion = '2026-08-25'
const spec = (path: string) => `https://ucp.dev/${ucpVersion}/${path}`

export const ucpProfile = (origin: string, shopper: Shopper) =>
  new Response(
    JSON.stringify({
      ucp: {
        version: ucpVersion,
        services: {
          'dev.ucp.shopping': [{ version: ucpVersion, spec: 'https://ucp.dev/specification/overview', transport: 'mcp', endpoint: `${origin}/ucp/mcp`, schema: spec('services/shopping/mcp.openrpc.json') }],
        },
        capabilities: {
          'dev.ucp.shopping.checkout': [{ version: ucpVersion, spec: 'https://ucp.dev/specification/shopping/checkout/', schema: spec('schemas/shopping/checkout.json') }],
          'dev.ucp.shopping.fulfillment': [{ version: ucpVersion, spec: 'https://ucp.dev/specification/shopping/fulfillment/', schema: spec('schemas/shopping/fulfillment.json'), extends: 'dev.ucp.shopping.checkout' }],
          'dev.ucp.shopping.discount': [{ version: ucpVersion, spec: 'https://ucp.dev/specification/shopping/discount/', schema: spec('schemas/shopping/discount.json'), extends: 'dev.ucp.shopping.checkout' }],
        },
        // The buyer pays on the store's own provider page (continue_url); no instrument is handed to an agent.
        payment_handlers: {},
      },
      // The store's own MCP tools, which UCP does not describe.
      'dev.shopevy.store': { name: shopper.storeName, mcp: `${origin}/mcp`, currency: shopper.currency },
    }),
    { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } },
  )

type Money = { amount: string; currency: string } | null
type Cart = {
  currency: string
  readyToPay: boolean
  problems: string[]
  email: string | null
  phone: string | null
  lines: { id: string; versionId: string; productName: string; versionName: string | null; quantity: number; unitPrice: Money; lineTotal: Money; problem: string | null }[]
  codes: { code: string; state: string }[]
  subtotal: Money
  discount: Money
  shipping: Money
  tax: { amount: Money } | null
  total: Money
  shippingOption: string | null
  shippingOptions: { id: string; amount: Money; minDays: number | null; maxDays: number | null }[]
}
const cartFields = `currency readyToPay problems email phone lines { id versionId productName versionName quantity problem unitPrice { amount currency } lineTotal { amount currency } }
  codes { code state } subtotal { amount currency } discount { amount currency } shipping { amount currency } tax { amount { amount currency } } total { amount currency }
  shippingOption shippingOptions { id amount { amount currency } minDays maxDays }`

// UCP takes minor units as JSON integers. Exact: no amount passes `maxAmount`, 10^15, and a double holds integers to 2^53.
const minor = (m: Money) => (m?.amount ? Number(m.amount) : 0)

/** The cart as a UCP checkout: amounts in minor units, totals by type, what is still missing as messages. */
const checkoutOf = (id: string, c: Cart, extra: Record<string, unknown> = {}) => ({
  ucp: { version: ucpVersion, capabilities: { 'dev.ucp.shopping.checkout': [{ version: ucpVersion }] } },
  id,
  status: c.readyToPay ? 'ready_for_complete' : 'incomplete',
  currency: c.currency,
  buyer: { email: c.email, phone_number: c.phone },
  line_items: c.lines.map((l) => ({
    id: l.id,
    item: { id: l.versionId, title: l.versionName ? `${l.productName} (${l.versionName})` : l.productName, price: minor(l.unitPrice) },
    quantity: l.quantity,
    totals: [{ type: 'subtotal', amount: minor(l.lineTotal) }],
  })),
  totals: [
    { type: 'subtotal', amount: minor(c.subtotal) },
    { type: 'discount', amount: minor(c.discount) },
    { type: 'fulfillment', amount: minor(c.shipping) },
    { type: 'tax', amount: minor(c.tax?.amount ?? null) },
    { type: 'total', amount: minor(c.total) },
  ],
  fulfillment: { selected: c.shippingOption, options: c.shippingOptions.map((o) => ({ id: o.id, amount: minor(o.amount), min_days: o.minDays, max_days: o.maxDays })) },
  discounts: { codes: c.codes.map((x) => x.code), applied: c.codes.filter((x) => x.state === 'APPLIED').map((x) => x.code) },
  messages: c.problems.map((p) => ({ type: 'error', code: p.toLowerCase(), severity: 'recoverable' })),
  links: [],
  ...extra,
})

const fail = (code: string, message: string): ToolResult => ({ structured: { messages: [{ type: 'error', code, content: message, severity: 'unrecoverable' }] }, isError: true })
const done = (structured: Record<string, unknown>): ToolResult => ({ structured, isError: false })

const read = async (call: ShopCall, id: string): Promise<ToolResult> => {
  const r = await call(`{ cart { ${cartFields} } }`, {}, id)
  if (r.error) return fail(r.error.code.toLowerCase(), r.error.message)
  const cart = r.data?.['cart'] as Cart | null
  return cart ? done(checkoutOf(id, cart)) : fail('not_found', 'No open checkout with this id.')
}

const meta = z.object({ 'ucp-agent': z.object({ profile: z.url() }).loose().optional(), 'idempotency-key': z.string().max(100).optional() }).loose()
const lineItems = z.array(z.object({ item: z.object({ id: z.uuid() }).loose(), quantity: z.number().int().min(0).max(99) }).loose()).max(20)
const checkoutInput = z
  .object({
    line_items: lineItems.optional(),
    buyer: z.object({ email: z.email().max(254).optional(), phone_number: z.string().max(20).optional() }).loose().optional(),
    fulfillment: z
      .object({
        destination: z.object({ name: z.string().min(1).max(100), street_address: z.string().min(1).max(200), address_locality: z.string().min(1).max(100), address_region: z.string().max(100).optional(), postal_code: z.string().max(20).optional(), address_country: z.string().length(2), phone_number: z.string().min(6).max(20) }).loose().optional(),
        selected: z.enum(['courier', 'flat', 'pickup', 'own_delivery']).optional(),
      })
      .loose()
      .optional(),
    discounts: z.object({ codes: z.array(z.string().min(1).max(40)).max(5) }).loose().optional(),
  })
  .loose()
type CheckoutInput = z.infer<typeof checkoutInput>
const checkoutId = z.string().regex(/^[0-9a-f]{64}$/)

/** Applies a UCP checkout's fields to the cart, in the order the cart needs them. */
const apply = async (call: ShopCall, id: string, c: CheckoutInput): Promise<ToolResult | null> => {
  const steps: [string, Record<string, unknown>][] = [
    ...(c.line_items ?? []).map((l): [string, Record<string, unknown>] => ['mutation Q($v: ID!, $q: Int!) { setCartQuantity(versionId: $v, quantity: $q) { cartToken } }', { v: l.item.id, q: l.quantity }]),
    ...(c.buyer ? [['mutation C($e: String, $p: String) { setCartContact(email: $e, phone: $p) { cartToken } }', { e: c.buyer.email ?? null, p: c.buyer.phone_number ?? null }] as [string, Record<string, unknown>]] : []),
    ...(c.fulfillment?.destination
      ? [[
          'mutation S($a: ShopAddressInput!) { setShippingAddress(address: $a) { cartToken } }',
          { a: { name: c.fulfillment.destination.name, line1: c.fulfillment.destination.street_address, city: c.fulfillment.destination.address_locality, region: c.fulfillment.destination.address_region ?? null, postalCode: c.fulfillment.destination.postal_code ?? null, country: c.fulfillment.destination.address_country.toUpperCase(), phone: c.fulfillment.destination.phone_number } },
        ] as [string, Record<string, unknown>]]
      : []),
    ...(c.fulfillment?.selected ? [['mutation O($o: String!) { setShippingOption(option: $o) { cartToken } }', { o: c.fulfillment.selected }] as [string, Record<string, unknown>]] : []),
    ...(c.discounts?.codes ?? []).map((code): [string, Record<string, unknown>] => ['mutation D($c: String!) { applyCode(code: $c) { state } }', { c: code }]),
  ]
  for (const [source, variables] of steps) {
    const r = await call(source, variables, id)
    if (r.error) return fail(r.error.code.toLowerCase(), r.error.message)
  }
  return null
}

const ucpAnnotations = (title: string, readOnly: boolean, destructive = false) => ({ title, readOnlyHint: readOnly, destructiveHint: destructive, idempotentHint: readOnly, openWorldHint: false })

export const ucpTools: readonly Tool[] = [
  {
    name: 'create_checkout',
    description: 'UCP: start a checkout from line_items (item.id is a variant id from the store’s /mcp search_products), with buyer, fulfillment and discounts.',
    annotations: ucpAnnotations('Create checkout', false),
    input: z.object({ meta: meta.optional(), checkout: checkoutInput }),
    run: async (input, call) => {
      const c = (input as { checkout: CheckoutInput }).checkout
      const [first] = (c.line_items ?? []).filter((l) => l.quantity > 0)
      if (!first) return fail('invalid_line_items', 'A checkout needs at least one line item.')
      const made = await call('mutation A($v: ID!, $q: Int!) { addToCart(versionId: $v, quantity: $q) { cartToken } }', { v: first.item.id, q: first.quantity })
      if (made.error) return fail(made.error.code.toLowerCase(), made.error.message)
      const id = (made.data?.['addToCart'] as { cartToken: string | null }).cartToken
      if (!id) return fail('not_created', 'The checkout was not created.')
      return (await apply(call, id, { ...c, line_items: (c.line_items ?? []).filter((l) => l !== first) })) ?? read(call, id)
    },
  },
  {
    name: 'get_checkout',
    description: 'UCP: the checkout as it stands.',
    annotations: ucpAnnotations('Get checkout', true),
    input: z.object({ meta: meta.optional(), id: checkoutId }),
    run: async (input, call) => read(call, (input as { id: string }).id),
  },
  {
    name: 'update_checkout',
    description: 'UCP: change line items (quantity 0 removes), buyer, fulfillment destination and option, or discount codes.',
    annotations: ucpAnnotations('Update checkout', false),
    input: z.object({ meta: meta.optional(), id: checkoutId, checkout: checkoutInput }),
    run: async (input, call) => {
      const i = input as { id: string; checkout: CheckoutInput }
      return (await apply(call, i.id, i.checkout)) ?? read(call, i.id)
    },
  },
  {
    name: 'complete_checkout',
    description: 'UCP: place the order. Answers requires_escalation with continue_url, the payment provider’s page where the buyer pays; never charges. Unpaid by expires_at, the order is cancelled.',
    annotations: ucpAnnotations('Complete checkout', false),
    input: z.object({ meta, id: checkoutId, checkout: z.object({}).loose().optional() }),
    run: async (input, call) => {
      const id = (input as { id: string }).id
      const cart = (await call(`{ cart { ${cartFields} } }`, {}, id)).data?.['cart'] as Cart | null
      if (!cart) return fail('not_found', 'No open checkout with this id.')
      const provider = (((await call('{ paymentOptions { provider } }', {})).data?.['paymentOptions'] as { provider: string }[] | null) ?? []).map((o) => o.provider).find((p) => agentProviders.has(p))
      if (!provider) return fail('payment_unavailable', 'This store takes no payment a buyer can complete on a hosted page.')
      const ready = await call('mutation { checkout { readyToPay } }', {}, id)
      if (ready.error) return fail(ready.error.code.toLowerCase(), ready.error.message)
      const placed = await call('mutation P($p: String!) { placeOrder(provider: $p, paymentLink: true) { orderId number payBy payment { paymentUrl } } }', { p: provider }, id)
      if (placed.error) return fail(placed.error.code.toLowerCase(), placed.error.message)
      const order = placed.data?.['placeOrder'] as { orderId: string; number: string; payBy: string | null; payment: { paymentUrl: string | null } | null }
      if (!order.payment?.paymentUrl) return fail('payment_unavailable', 'No payment page could be made.')
      return done(checkoutOf(id, { ...cart, readyToPay: false }, { status: 'requires_escalation', continue_url: order.payment.paymentUrl, expires_at: order.payBy, messages: [{ type: 'info', code: 'buyer_payment_required', content: 'The buyer pays on continue_url.' }], links: [{ type: 'order', url: `order:${order.orderId}` }] }))
    },
  },
  {
    name: 'cancel_checkout',
    description: 'UCP: empty and abandon a checkout not yet completed.',
    annotations: ucpAnnotations('Cancel checkout', false, true),
    input: z.object({ meta, id: checkoutId }),
    run: async (input, call) => {
      const id = (input as { id: string }).id
      const cart = (await call(`{ cart { ${cartFields} } }`, {}, id)).data?.['cart'] as Cart | null
      if (!cart) return fail('not_found', 'No open checkout with this id.')
      for (const l of cart.lines) {
        const r = await call('mutation Q($v: ID!, $l: ID) { setCartQuantity(versionId: $v, lineId: $l, quantity: 0) { cartToken } }', { v: l.versionId, l: l.id }, id)
        if (r.error) return fail(r.error.code.toLowerCase(), r.error.message)
      }
      return done({ ...checkoutOf(id, { ...cart, lines: [], readyToPay: false }), status: 'canceled' })
    },
  },
]
