import { graphql, type GraphQLSchema } from 'graphql'
import type postgres from 'postgres'
import { PDFDocument } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handleInvoice } from '#apis/shop/invoices'
import { shopSchema, type ShopContext } from '#apis/shop/schema'
import type { StoreContext } from '#apis/store/access'
import { storeSchema } from '#apis/store/schema'
import { resolveShopper } from '#auth/shopCaller'
import { linkSigner } from '#auth/signedLink'
import { resolveStoreStanding, storeHeader, supplierHeader } from '#auth/storeCaller'
import { createUserSession, storeCookieName } from '#auth/storeSession'
import { storeActivityFor } from '#auth/storeSupport'
import { withSystemScope } from '#db/scoped/index'
import { selectInvoiceSource } from '#db/scoped/invoices'
import { buildInvoice, invoiceWords } from '#engine/modules/invoices/index'
import { orderUpdateKind, queueOrderUpdate } from '#db/scoped/orderUpdates'
import type { OutgoingEmail, SesApi } from '#integrations/ses/index'
import { emailDeliverer } from '#jobs/queues/deliverers/email'
import { orderNotifyDeliverer } from '#jobs/queues/deliverers/orderNotify'
import { defaultRelayOptions, relayDue } from '#jobs/queues/outbox-relay'
import { activityLog } from '#saas/activity/index'
import { createTestDatabase, type TestDatabase } from './support/database'
import { seedTenants, type Tenants } from './support/fixtures'

// The shopper's GST/VAT invoice (migration 0440; DATA-MODEL §7.6 order_document): a business's GSTIN at checkout, the
// invoice issued once when the order is confirmed in the store's own series, its link on the order and in the email.

let db: TestDatabase
let t: Tenants
let store = ''
// Another store of the same partner, for what one store's shoppers and links may never reach of another's.
let otherStore = ''
const otherHost = 'surat.shop.example'
let kurta = ''
const host = 'jaipur.shop.example'
const facts = { requestId: 'r', ip: '203.0.113.4', userAgent: null }
const files = new Map<string, Uint8Array>()
const r2 = {
  put: async (key: string, bytes: Uint8Array) => void files.set(key, bytes),
  get: async (key: string) => {
    const bytes = files.get(key)
    return bytes ? { body: new Blob([new Uint8Array(bytes)]).stream() } : null
  },
}
let signer: Awaited<ReturnType<typeof linkSigner>>
const sent: OutgoingEmail[] = []
const ses: SesApi = { send: async (email) => (sent.push(email), { messageId: `m-${sent.length}` }) }

const contextFor = async (cart: string | null, on = host): Promise<ShopContext> => {
  const found = await resolveShopper(db.sql, new Request(`https://${on}/shop-api`, { headers: cart ? { 'x-shop-cart': cart } : {} }), on, { domain: 'shop.example', suffix: '' })
  if (found.kind !== 'found') throw new Error('no store')
  return { sql: db.sql, shopper: found.shopper, origin: `https://${on}`, activity: activityLog, facts, couriers: null, allowNewCart: async () => true, allowDownload: async () => true, downloadLinks: signer, now: () => new Date() }
}
const shop = async (source: string, cart: string | null = null) => {
  const result = await graphql({ schema: shopSchema as GraphQLSchema, source, contextValue: await contextFor(cart) })
  return { data: result.data as Record<string, unknown> | null | undefined, code: result.errors?.[0]?.extensions['code'] as string | undefined }
}

const relay = async () => {
  const deliverers = {
    [orderUpdateKind]: orderNotifyDeliverer(db.sql, undefined, r2),
    email: emailDeliverer(db.sql, ses, { hosts: { adminHost: 'admin.test', platformHost: 'platform.test', shopDomain: { domain: 'shop.example', suffix: '' }, downloadLinks: signer, invoiceLinks: signer }, senderDomain: 'mail.test', suppressionKey: btoa('k'.repeat(32)) }),
  }
  for (let i = 0; i < 2; i++) await relayDue(db.sql, deliverers, { ...defaultRelayOptions, baseDelayMs: 0 })
}

/** A guest's cart of one kurta, to Jaipur, ready to place. */
const readyCart = async (business?: { name: string; taxId: string }) => {
  const added = await shop(`mutation { addToCart(versionId: "${kurta}", quantity: 1) { cartToken } }`)
  const token = (added.data?.['addToCart'] as { cartToken: string }).cartToken
  await shop('mutation { setCartContact(email: "asha@example.com") { cart { id } } }', token)
  await shop('mutation { setShippingAddress(address: { name: "Asha Rao", line1: "12 MI Road", city: "Jaipur", region: "Rajasthan", postalCode: "302001", country: "IN", phone: "+919800000000" }) { cart { id } } }', token)
  await shop('mutation { setShippingOption(option: "flat") { cart { id } } }', token)
  if (business) await shop(`mutation { setCartBusiness(name: "${business.name}", taxId: "${business.taxId}") { cart { id } } }`, token)
  return token
}
const place = async (token: string) => {
  const checkedOut = await shop('mutation { checkout { problems } }', token)
  const placed = await shop('mutation { placeOrder(provider: "cod") { orderId number } }', token)
  const p = placed.data?.['placeOrder'] as { orderId: string; number: string } | null
  if (!p) throw new Error(`placeOrder refused: ${placed.code ?? ''} ${JSON.stringify(checkedOut)}`)
  return p
}
const invoiceOf = async (orderId: string, token: string | null) =>
  ((await shop(`{ order(id: "${orderId}") { invoice { number url } } }`, token)).data?.['order'] as { invoice: { number: string; url: string } | null } | null)?.invoice

beforeAll(async () => {
  db = await createTestDatabase()
  t = await seedTenants(db.sql)
  signer = await linkSigner(btoa(String.fromCharCode(...new Uint8Array(32).fill(9))), 'download-links')
  await db.sql`update partner set state = 'live' where id = ${t.partnerA}`
  const [s] = await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status, address, contact_email) values
    (${t.partnerA}, 'Jaipur Looms', 'jaipur', 'IN', 'INR', 'active', '{"street": "12 MI Road", "city": "Jaipur", "postal": "302001", "region": "Rajasthan"}', 'hello@jaipurlooms.example') returning id`
  store = s?.id ?? ''
  const [other] = await db.sql<{ id: string }[]>`insert into store (partner_id, name, code, country, pricing_currency, status) values (${t.partnerA}, 'Surat Weaves', 'surat', 'IN', 'INR', 'active') returning id`
  otherStore = other?.id ?? ''
  await db.sql`insert into tax_registration (store_id, country, kind, number) values (${store}, 'IN', 'gst', '08AAACJ1234F1Z5')`
  const [p] = await db.sql<{ id: string }[]>`insert into product (store_id, name, slug, visibility) values (${store}, 'Kurta', 'kurta', 'visible') returning id`
  const [v] = await db.sql<{ id: string }[]>`insert into product_version (store_id, product_id, sku, position, track_stock, hs_code, tax_class_id)
    values (${store}, ${p?.id ?? ''}, 'K-1', 0, false, '621142', (select id from tax_class where store_id = ${store} and name = 'Clothing')) returning id`
  kurta = v?.id ?? ''
  await db.sql`insert into version_price (version_id, store_id, currency, amount) values (${kurta}, ${store}, 'INR', 105000)`
  await db.sql`insert into store_shipping (store_id, flat_enabled, flat_amount, pickup_enabled, pickup_hours, currency, area_mode, saved_at, revision)
    values (${store}, true, 5000, false, null, 'INR', 'everywhere', now(), 1)
    on conflict (store_id) do update set flat_enabled = true, flat_amount = 5000, area_mode = 'everywhere', saved_at = now(), revision = 1`
  await db.sql`insert into payment_provider_account (store_id, provider, status) values (${store}, 'cod', 'live') on conflict do nothing`
}, 60_000)

afterAll(async () => {
  await db?.drop()
})

describe('a business buying', () => {
  it('keeps a valid GSTIN on the cart and refuses one that isn’t', async () => {
    const token = await readyCart()
    expect((await shop('mutation { setCartBusiness(name: "Asha Traders", taxId: "08ABCDE1234F") { cart { id } } }', token)).code).toBe('INVALID_INPUT')
    const ok = await shop('mutation { setCartBusiness(name: " Asha Traders ", taxId: "08abcde1234f1z5") { cart { business { name taxId } } } }', token)
    expect((ok.data?.['setCartBusiness'] as { cart: { business: unknown } }).cart.business).toEqual({ name: 'Asha Traders', taxId: '08ABCDE1234F1Z5' })
    const off = await shop('mutation { setCartBusiness(name: null, taxId: null) { cart { business { name } } } }', token)
    expect((off.data?.['setCartBusiness'] as { cart: { business: unknown } }).cart.business).toBeNull()
  })

  it('is refused a GSTIN in a store outside India, whatever the client offers', async () => {
    const token = await readyCart()
    await db.sql`update store set country = 'AE' where id = ${store}`
    try {
      expect((await shop('mutation { setCartBusiness(name: "Asha Traders", taxId: "08ABCDE1234F1Z5") { cart { id } } }', token)).code).toBe('INVALID_INPUT')
    } finally {
      await db.sql`update store set country = 'IN' where id = ${store}`
    }
  })
})

describe('the invoice', () => {
  let first = { orderId: '', number: '' }
  let token = ''

  it('is issued once when the order is confirmed, numbered in the store’s series for the year', async () => {
    token = await readyCart({ name: 'Asha Traders', taxId: '08ABCDE1234F1Z5' })
    first = await place(token)
    await withSystemScope(db.sql, (tx) => queueOrderUpdate(tx, store, { event: 'confirmed', orderId: first.orderId }, `confirmed:${first.orderId}`))
    await relay()
    const docs = await db.sql<{ number: string; kind: string; seller_id: string | null; mime: string }[]>`
      select d.number, d.kind, d.seller_id, a.mime from order_document d join asset a on a.id = d.asset_id where d.order_id = ${first.orderId}`
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({ kind: 'invoice', seller_id: null, mime: 'application/pdf' })
    expect(docs[0]?.number).toMatch(/^\d{4}-\d{2}\/0001$/)
    const second = await place(await readyCart())
    await withSystemScope(db.sql, (tx) => queueOrderUpdate(tx, store, { event: 'confirmed', orderId: second.orderId }, `confirmed:${second.orderId}`))
    await relay()
    const [next] = await db.sql<{ number: string }[]>`select number from order_document where order_id = ${second.orderId}`
    expect(next?.number).toMatch(/\/0002$/)
  })

  it('emails the shopper a GST/VAT summary and a button to download it, nothing attached', async () => {
    const [mail, ...again] = sent.filter((m) => m.subject === `Your Jaipur Looms order ${first.number}`)
    expect(again).toEqual([])
    expect(mail?.text).toContain('GST/VAT (included): ₹50.00')
    expect(mail?.text).toMatch(/Download invoice: https:\/\/jaipur\.shop\.example\/shop-api\/invoices\//)
    expect(mail?.html).toContain('Download invoice')
  })

  it('opens from the order page’s link for its own shopper only, as the PDF issued', async () => {
    const invoice = await invoiceOf(first.orderId, token)
    expect(invoice?.number).toMatch(/\/0001$/)
    expect(await invoiceOf(first.orderId, null)).toBeUndefined()
    const response = await handleInvoice(new Request(invoice?.url ?? ''), await contextFor(null), r2)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="invoice-\d{4}-\d{2}-0001\.pdf"$/)
    const pdf = await PDFDocument.load(new Uint8Array(await response.arrayBuffer()))
    expect(pdf.getTitle()).toContain('Tax invoice (GST/VAT)')
    const forged = (invoice?.url ?? '').replace(/\.[A-Za-z0-9_-]{43}$/, `.${'A'.repeat(43)}`)
    expect((await handleInvoice(new Request(forged), await contextFor(null), r2)).status).toBe(404)
  })

  it('never opens on another store’s host, even from a valid link (ACCESS §11)', async () => {
    const invoice = await invoiceOf(first.orderId, token)
    const elsewhere = (invoice?.url ?? '').replace(`https://${host}/`, `https://${otherHost}/`)
    const response = await handleInvoice(new Request(elsewhere), await contextFor(null, otherHost), r2)
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ errors: [{ extensions: { code: 'LINK_CLOSED' } }] })
  })

  it('is read by no other store’s shopper, a guest without the order, or any role but the system (isolation)', async () => {
    const as = (role: string, scope: string, storeId: string, work: (tx: postgres.TransactionSql) => Promise<unknown>) =>
      db.sql.begin(async (tx: postgres.TransactionSql) => {
        await tx.unsafe(`set local role ${role}`)
        await tx`select set_config('app.scope', ${scope}, true)`
        await tx`select set_config('app.partner_id', ${t.partnerA}, true)`
        await tx`select set_config('app.store_id', ${storeId}, true)`
        return work(tx)
      })
    const invoices = (tx: postgres.TransactionSql) => tx`select id, number from order_document where order_id = ${first.orderId}`
    expect(await as('app_shop', 'shop', otherStore, invoices)).toHaveLength(0)
    expect(await as('app_shop', 'shop', store, invoices)).toHaveLength(0)
    await expect(as('app_shop', 'shop', store, (tx) => tx`select asset_id from order_document`)).rejects.toThrow(/permission denied/)
    await expect(as('app_shop', 'shop', store, (tx) => tx`select seller_id from order_document`)).rejects.toThrow(/permission denied/)
    for (const [role, scope] of [['app_request', 'store'], ['app_shop', 'shop'], ['app_partner', 'partner'], ['app_platform', 'platform']] as const) {
      await expect(as(role, scope, store, (tx) => tx`select * from invoice_series`), role).rejects.toThrow(/permission denied/)
      await expect(as(role, scope, store, (tx) => tx`insert into invoice_series (store_id, period, last_number) values (${store}, '2099-00', 1)`), role).rejects.toThrow(/permission denied/)
    }
  })

  it('is never issued twice, nor for another store’s order confirmed under this one', async () => {
    const confirmAgain = (key: string, storeId: string) =>
      withSystemScope(db.sql, (tx) => tx`insert into outbox (id, kind, idempotency_key, payload, partner_id, store_id)
        values (${crypto.randomUUID()}, ${orderUpdateKind}, ${key}, ${JSON.stringify({ event: 'confirmed', orderId: first.orderId })}::text::jsonb, ${t.partnerA}, ${storeId})`)
    await confirmAgain('again', store)
    await confirmAgain('forged', t.storeA1)
    await relay()
    expect(await db.sql`select 1 from order_document where order_id = ${first.orderId}`).toHaveLength(1)
    expect(await db.sql`select 1 from order_document where store_id = ${t.storeA1}`).toHaveLength(0)
  })
})

describe('an order without an invoice', () => {
  const pendingEmails = (orderId: string) =>
    db.sql`select 1 from outbox where kind = 'email' and payload ->> 'orderId' = ${orderId} and delivered_at is null and failed_at is null`
  const queueConfirmation = (orderId: string) =>
    withSystemScope(db.sql, (tx) => tx`insert into outbox (id, kind, idempotency_key, payload, partner_id, store_id)
      values (${crypto.randomUUID()}, 'email', ${`legacy:${orderId}`}, ${JSON.stringify({ template: 'order-confirmed', orderId })}::text::jsonb, ${t.partnerA}, ${store})`)

  it('gets its confirmation once, without the button, when it was queued before invoices existed', async () => {
    const order = await place(await readyCart())
    // As the release before this one queued it: the email alone, with no order.notify to issue an invoice first.
    await db.sql`delete from outbox where kind = ${orderUpdateKind} and payload ->> 'orderId' = ${order.orderId}`
    await queueConfirmation(order.orderId)
    await relay()
    const mails = sent.filter((m) => m.subject === `Your Jaipur Looms order ${order.number}`)
    expect(mails).toHaveLength(1)
    expect(mails[0]?.text).not.toContain('Download invoice')
    expect(await pendingEmails(order.orderId)).toHaveLength(0)
  })

  it('is a test-mode or cancelled order: no invoice, and no email left waiting for one', async () => {
    const test = await place(await readyCart())
    await db.sql`update payment set mode = 'test' where order_id = ${test.orderId}`
    const cancelled = await place(await readyCart())
    await db.sql`update "order" set state = 'cancelled', cancelled_at = now() where id = ${cancelled.orderId}`
    for (const o of [test, cancelled]) {
      await withSystemScope(db.sql, (tx) => queueOrderUpdate(tx, store, { event: 'confirmed', orderId: o.orderId }, `confirmed:${o.orderId}`))
      await queueConfirmation(o.orderId)
    }
    await relay()
    for (const o of [test, cancelled]) {
      expect(await db.sql`select 1 from order_document where order_id = ${o.orderId}`, o.number).toHaveLength(0)
      expect(await pendingEmails(o.orderId), o.number).toHaveLength(0)
    }
  })
})

describe('the invoice on the portal’s order page (#1951)', () => {
  const seats = { owner: '', supplier: '', otherOwner: '' }
  let seller = ''
  let paid = { orderId: '', number: '' }
  const confirm = async (orderId: string) => {
    await withSystemScope(db.sql, (tx) => queueOrderUpdate(tx, store, { event: 'confirmed', orderId }, `confirmed:${orderId}`))
    await relay()
  }
  const orderAs = async (orderId: string, who: keyof typeof seats) => {
    const facts = { requestId: 'r', ip: null, userAgent: null }
    const headers = { cookie: `${storeCookieName}=${seats[who]}`, [storeHeader]: who === 'otherOwner' ? otherStore : store, ...(who === 'supplier' ? { [supplierHeader]: seller } : {}) }
    const standing = await resolveStoreStanding(db.sql, new Request('https://portal.example/api/', { headers }), t.partnerA, new Date(), activityLog, facts)
    const contextValue: StoreContext = { standing, partnerId: t.partnerA, sql: db.sql, activity: storeActivityFor(standing, activityLog), facts, invoiceLinks: signer, domains: { edgeZone: 'edge.example', localHosts: false, shopDomain: { domain: 'shop.example', suffix: '' } }, now: () => new Date() }
    const result = await graphql({ schema: storeSchema as GraphQLSchema, source: `{ order(id: "${orderId}") { number invoice { number issuedAt url } } }`, contextValue })
    expect(result.errors).toBeUndefined()
    return result.data?.['order'] as { invoice: { number: string; issuedAt: string; url: string } | null } | null
  }
  const portal = async (orderId: string, who: keyof typeof seats) => (await orderAs(orderId, who))?.invoice ?? null

  beforeAll(async () => {
    const user = async (email: string) => (await db.sql<{ id: string }[]>`insert into "user" (partner_id, email, name, status) values (${t.partnerA}, ${email}, ${email}, 'active') returning id`)[0]?.id ?? ''
    const owner = await user('owner@jaipurlooms.example')
    const supplier = await user('anand@weaves.example')
    const otherOwner = await user('owner@suratweaves.example')
    seller = (await db.sql<{ id: string }[]>`insert into seller (store_id, name, access_level, status, shipping_mode) values (${store}, 'Anand Weaves', 'vendor-orders-fulfil', 'active', 'to-shopper') returning id`)[0]?.id ?? ''
    await db.sql`insert into membership (user_id, store_id, seller_id, role_key, status) values (${owner}, ${store}, null, 'owner', 'active'), (${supplier}, ${store}, ${seller}, 'supplier-admin', 'active'), (${otherOwner}, ${otherStore}, null, 'owner', 'active')`
    seats.owner = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: owner, partnerId: t.partnerA }, new Date()))
    seats.supplier = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: supplier, partnerId: t.partnerA }, new Date()))
    seats.otherOwner = await withSystemScope(db.sql, (tx) => createUserSession(tx, { id: otherOwner, partnerId: t.partnerA }, new Date()))
  })

  it('gives the merchant side the invoice’s number and a link to the same PDF the shopper gets', async () => {
    const order = await place(await readyCart())
    await confirm(order.orderId)
    const invoice = await portal(order.orderId, 'owner')
    const [issued] = await db.sql<{ number: string; r2_key: string }[]>`select d.number, a.r2_key from order_document d join asset a on a.id = d.asset_id where d.order_id = ${order.orderId}`
    expect(invoice?.number).toBe(issued?.number)
    expect(invoice?.url).toMatch(new RegExp(`^https://${host.replaceAll('.', '\\.')}/shop-api/invoices/${order.orderId}\\.`))
    const response = await handleInvoice(new Request(invoice?.url ?? ''), await contextFor(null), r2)
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(files.get(issued?.r2_key ?? ''))
  })

  it('gives a supplier no invoice, even on an order it has a part of', async () => {
    const order = await place(await readyCart())
    await db.sql`insert into order_line (order_id, store_id, seller_id, version_id, product_id, name, quantity, unit_amount, discount_amount, tax_amount, line_total_amount, position)
      select ${order.orderId}, ${store}, ${seller}, version_id, product_id, name, 1, unit_amount, 0, tax_amount, line_total_amount, 9 from order_line where order_id = ${order.orderId} limit 1`
    await db.sql`insert into order_part (order_id, store_id, seller_id, shipping_mode) values (${order.orderId}, ${store}, ${seller}, 'to-shopper')`
    await confirm(order.orderId)
    expect(await portal(order.orderId, 'owner')).not.toBeNull()
    expect(await portal(order.orderId, 'supplier')).toBeNull()
  })

  it('gives another store’s owner nothing, the same answer as for an order that doesn’t exist (isolation)', async () => {
    const order = await place(await readyCart())
    await confirm(order.orderId)
    expect(await portal(order.orderId, 'owner')).not.toBeNull()
    const elsewhere = await orderAs(order.orderId, 'otherOwner')
    expect(elsewhere).toBeNull()
    expect(elsewhere).toEqual(await orderAs(crypto.randomUUID(), 'otherOwner'))
  })

  it('shows none for a test or a cancelled order', async () => {
    const test = await place(await readyCart())
    await db.sql`update payment set mode = 'test' where order_id = ${test.orderId}`
    const cancelled = await place(await readyCart())
    await db.sql`update "order" set state = 'cancelled', cancelled_at = now() where id = ${cancelled.orderId}`
    for (const o of [test, cancelled]) {
      await confirm(o.orderId)
      expect(await portal(o.orderId, 'owner'), o.number).toBeNull()
    }
  })

  it('prints when an order paid online was paid and its transaction id, and never changes once issued', async () => {
    paid = await place(await readyCart())
    await db.sql`update "order" set payment_method = 'razorpay' where id = ${paid.orderId}`
    await db.sql`update payment set provider = 'razorpay', kind = 'upi', state = 'captured', captured_at = '2026-12-01T10:01:00Z', provider_payment_id = 'pay_Nx8K2abcdEFGhi' where order_id = ${paid.orderId}`
    const source = await withSystemScope(db.sql, (tx) => selectInvoiceSource(tx, paid.orderId))
    if (!source) throw new Error('no source')
    const facts = buildInvoice(source, { number: '2026-27/0099', issuedAt: new Date() }, invoiceWords.en).facts
    expect(facts).toContainEqual({ label: 'Payment', value: 'Online (Razorpay)' })
    expect(facts.map((f) => f.label)).toEqual(expect.arrayContaining(['Paid', 'Transaction ID']))
    expect(facts).toContainEqual({ label: 'Transaction ID', value: 'pay_Nx8K2abcdEFGhi' })
    await confirm(paid.orderId)
    const before = await db.sql<{ checksum: string; r2_key: string }[]>`select a.checksum, a.r2_key from order_document d join asset a on a.id = d.asset_id where d.order_id = ${paid.orderId}`
    const bytes = files.get(before[0]?.r2_key ?? '')
    await db.sql`update payment set provider_payment_id = 'pay_Changed0000000' where order_id = ${paid.orderId}`
    await withSystemScope(db.sql, (tx) => queueOrderUpdate(tx, store, { event: 'confirmed', orderId: paid.orderId }, `again:${paid.orderId}`))
    await relay()
    expect(await db.sql`select a.checksum, a.r2_key from order_document d join asset a on a.id = d.asset_id where d.order_id = ${paid.orderId}`).toEqual(before)
    expect(files.get(before[0]?.r2_key ?? '')).toBe(bytes)
  })
})
