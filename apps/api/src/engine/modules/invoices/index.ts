import { type ShopDomain } from '#core/shopHosts'
import type postgres from 'postgres'
import type { LinkSigner } from '#auth/signedLink'
import { isUuid } from '#core/ids'
import type { TenantContext } from '#core/tenancy'
import { selectShopHost } from '#db/scoped/cartReminders'
import { withScope, withSystemScope } from '#db/scoped/index'
import { insertInvoice, lockInvoiceIssue, nextInvoiceNumber, selectInvoiceFile, selectInvoiceOf, selectInvoiceSource, selectOrderInvoice } from '#db/scoped/invoices'
import type { AssetStore } from '#engine/modules/catalog/index'
import { checksumOf } from '#engine/modules/orders/index'
import { buildInvoice, invoiceNumberOf, invoicePeriod } from './model'
import { renderInvoicePdf } from './pdf'
import { invoiceWords } from './words'

// The shopper's GST/VAT invoice (DATA-MODEL §7.6 order_document): issued once, when the order is confirmed, numbered in
// the store's series for its financial year and kept as a PDF that never changes; read through a signed, expiring link.

export { buildInvoice, invoiceNumberOf, invoicePeriod } from './model'
export { renderInvoicePdf, type InvoiceLogo } from './pdf'
export { invoiceWords } from './words'

export interface IssueDeps {
  sql: postgres.Sql
  files: AssetStore
  now: () => Date
}

/** Issues the order's invoice unless it has one; nothing for a test, cancelled or unknown order. */
export const issueInvoice = async ({ sql, files, now }: IssueDeps, orderId: string, storeId: string): Promise<'issued' | 'exists' | 'skipped'> =>
  withSystemScope(sql, async (tx) => {
    const order = await selectInvoiceSource(tx, orderId)
    // The job's own store too: a row queued for one store never issues another's.
    if (!order || order.store_id !== storeId || order.test || order.state === 'cancelled') return 'skipped'
    await lockInvoiceIssue(tx, orderId)
    if (await selectInvoiceOf(tx, orderId)) return 'exists'
    const issuedAt = now()
    const period = invoicePeriod(issuedAt, order.time_zone, order.store_country)
    const number = invoiceNumberOf(period, await nextInvoiceNumber(tx, order.store_id, period))
    const logoFile = order.logo ? await files.get(order.logo.r2_key) : null
    const logo = order.logo && logoFile ? { bytes: new Uint8Array(await new Response(logoFile.body).arrayBuffer()), mime: order.logo.mime } : null
    const bytes = await renderInvoicePdf(buildInvoice(order, { number, issuedAt }, invoiceWords.en), logo)
    const key = `stores/${order.store_id}/assets/${crypto.randomUUID()}.pdf`
    await insertInvoice(tx, { storeId: order.store_id, orderId, number, key, bytes: bytes.byteLength, checksum: await checksumOf(bytes), issuedAt })
    // Last, so a failed write rolls the number and the row back with it (as a booked label does, orders/fulfilment.ts).
    await files.put(key, bytes, { httpMetadata: { contentType: 'application/pdf' } })
    return 'issued'
  })

/** Where an invoice is fetched from (apis/shop/invoices.ts): the order, until when, and the signature over both. */
export const invoicePath = '/shop-api/invoices'

/** How long a link works: an hour from the order page, thirty days from the confirmation email. */
export const invoiceLinkSeconds = { page: 60 * 60, email: 30 * 24 * 60 * 60 } as const

const invoiceMessage = (storeId: string, orderId: string, expires: number) => `invoice:${storeId}:${orderId}:${expires}`

export const invoiceUrl = async (signer: LinkSigner, host: string, storeId: string, orderId: string, expiresAt: Date): Promise<string> => {
  const expires = Math.floor(expiresAt.getTime() / 1000)
  return `https://${host}${invoicePath}/${orderId}.${expires}.${await signer.sign(invoiceMessage(storeId, orderId, expires))}`
}

/** The order a link names, when it is this store's and hasn't expired; null for anything else. */
export const invoiceOrderOf = async (signer: LinkSigner, storeId: string, token: string, now: Date): Promise<string | null> => {
  const [orderId, expires, signature, ...rest] = token.split('.')
  if (!orderId || !expires || !signature || rest.length > 0 || !isUuid(orderId) || !/^\d{1,12}$/.test(expires)) return null
  if (Number(expires) * 1000 < now.getTime()) return null
  return (await signer.verify(invoiceMessage(storeId, orderId.toLowerCase(), Number(expires)), signature)) ? orderId.toLowerCase() : null
}

export interface OrderInvoice {
  number: string
  issuedAt: Date
  url: string
}

/** The portal's order page (#1951): the same file the shopper opens, on the shop's host; null to a supplier or for none. */
export const readOrderInvoice = async (deps: { sql: postgres.Sql; signer: LinkSigner; shopDomain: ShopDomain | null; now: () => Date }, context: TenantContext, orderId: string): Promise<OrderInvoice | null> => {
  if (context.sellerScope.kind === 'seller' || !isUuid(orderId)) return null
  const invoice = await withScope(deps.sql, context, (tx) => selectOrderInvoice(tx, context.storeId, orderId))
  if (!invoice) return null
  const host = await withSystemScope(deps.sql, (tx) => selectShopHost(tx, context.storeId, deps.shopDomain))
  if (!host) return null
  const expires = new Date(deps.now().getTime() + invoiceLinkSeconds.page * 1000)
  return { number: invoice.number, issuedAt: invoice.issued_at, url: await invoiceUrl(deps.signer, host, context.storeId, orderId.toLowerCase(), expires) }
}

export const openInvoice = async (deps: { sql: postgres.Sql; storeId: string; signer: LinkSigner; files: { get: (key: string) => Promise<{ body: ReadableStream } | null> }; now: () => Date }, token: string): Promise<{ body: ReadableStream; bytes: number; filename: string } | null> => {
  const orderId = await invoiceOrderOf(deps.signer, deps.storeId, token, deps.now())
  if (!orderId) return null
  const row = await withSystemScope(deps.sql, (tx) => selectInvoiceFile(tx, deps.storeId, orderId))
  const object = row ? await deps.files.get(row.r2_key) : null
  if (!row || !object) return null
  return { body: object.body, bytes: row.bytes, filename: `invoice-${row.number.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf` }
}
