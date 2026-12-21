import { insertAsset } from './catalog'
import type { CartAddress } from './cart'
import type { ScopedSql } from './index'
import type { StoreAddress } from './storeInfo'

// The shopper's GST/VAT invoice (migration 0440; DATA-MODEL §7.6 order_document, invoice_series): what it prints, its
// number in the store's series, and the issued file. Issued and served in system scope; a shopper and the merchant side read only its number.

export interface InvoiceSourceRow {
  order_id: string
  store_id: string
  partner_id: string
  state: string
  test: boolean
  number: string
  placed_at: Date
  currency: string
  locale: string
  time_zone: string
  tax_inclusive: boolean
  subtotal_amount: string
  discount_amount: string
  shipping_amount: string
  tax_amount: string
  total_amount: string
  payment_method: string | null
  /** The order's last captured payment (#1951): which provider, when, and the provider's id; null before any. */
  paid_provider: string | null
  paid_at: Date | null
  transaction_id: string | null
  email: string | null
  shipping_address: CartAddress | null
  billing_address: CartAddress | null
  buyer_business_name: string | null
  buyer_tax_id: string | null
  store_name: string
  store_country: string | null
  store_address: Partial<StoreAddress>
  store_email: string | null
  legal_name: string
  store_tax_id: string | null
  tax_per_line: boolean
  footer: string
  lines: { name: string; version_name: string | null; sku: string | null; hs_code: string | null; quantity: number; unit_amount: string; discount_amount: string; tax_rate_bps: number | null; tax_amount: string; line_total_amount: string }[]
  discounts: { label: string | null; amount: string }[]
  shipping_label: string | null
  /** The shop's own colour (Storefront › Brand), else its partner's; null for neither. */
  brand_colour: string | null
  /** The shop's logo file, as Storefront › Brand or Store info set it. */
  logo: { r2_key: string; mime: string } | null
}

export const selectInvoiceSource = async (tx: ScopedSql, orderId: string): Promise<InvoiceSourceRow | null> =>
  (
    await tx<InvoiceSourceRow[]>`
      select o.id as order_id, o.store_id, s.partner_id, o.state, exists (select 1 from payment p where p.order_id = o.id and p.mode = 'test') as test,
        o.number, o.placed_at, o.currency, s.main_language as locale, s.time_zone, o.tax_inclusive,
        o.subtotal_amount::text as subtotal_amount, o.discount_amount::text as discount_amount, o.shipping_amount::text as shipping_amount,
        o.tax_amount::text as tax_amount, o.total_amount::text as total_amount, o.payment_method, paid.provider as paid_provider, paid.captured_at as paid_at, paid.provider_payment_id as transaction_id, o.email, o.shipping_address, o.billing_address,
        o.buyer_business_name, o.buyer_tax_id,
        s.name as store_name, s.country as store_country, s.address as store_address, s.contact_email as store_email,
        coalesce(i.legal_name, '') as legal_name, coalesce(i.tax_per_line, true) as tax_per_line, coalesce(i.footer, '') as footer,
        (select r.number from tax_registration r where r.store_id = s.id and r.country = s.country order by r.updated_at desc, r.created_at desc, r.id limit 1) as store_tax_id,
        coalesce((select json_agg(json_build_object('name', l.name, 'version_name', l.version_name, 'sku', l.sku, 'hs_code', l.hs_code, 'quantity', l.quantity,
          'unit_amount', l.unit_amount::text, 'discount_amount', l.discount_amount::text, 'tax_rate_bps', l.tax_rate_bps, 'tax_amount', l.tax_amount::text,
          'line_total_amount', l.line_total_amount::text) order by l.position) from order_line l where l.order_id = o.id), '[]'::json) as lines,
        coalesce((select json_agg(json_build_object('label', a.label, 'amount', a.amount::text) order by a.label, a.id) from order_adjustment a where a.order_id = o.id and a.kind = 'discount'), '[]'::json) as discounts,
        o.shipping_method_label as shipping_label, coalesce(b.primary_colour, p.primary_color) as brand_colour,
        (select json_build_object('r2_key', a.r2_key, 'mime', a.mime) from asset a where a.id = coalesce(b.logo_asset_id, s.logo_asset_id) and a.store_id = s.id) as logo
      from "order" o join store s on s.id = o.store_id join partner p on p.id = s.partner_id
        left join invoice_settings i on i.store_id = s.id left join storefront_brand b on b.store_id = s.id
        left join lateral (select m.provider, m.captured_at, m.provider_payment_id from payment m
          where m.order_id = o.id and m.state = 'captured' order by m.captured_at desc nulls last, m.id limit 1) paid on true
      where o.id = ${orderId} and o.state <> 'cart'
    `
  )[0] ?? null

/** Serialises two issues of one order until the transaction ends; the unique index on order_document refuses a second anyway. */
export const lockInvoiceIssue = async (tx: ScopedSql, orderId: string): Promise<void> => {
  await tx`select pg_advisory_xact_lock(hashtext(${`invoice:${orderId}`}))`
}

/** The order's invoice as its caller's scope lets it read (the merchant side only: an invoice has no seller, migration 0130's policy). */
export const selectOrderInvoice = async (tx: ScopedSql, storeId: string, orderId: string): Promise<{ number: string; issued_at: Date } | null> =>
  (await tx<{ number: string; issued_at: Date }[]>`select number, issued_at from order_document where order_id = ${orderId} and store_id = ${storeId} and kind = 'invoice'`)[0] ?? null

export const selectInvoiceOf = async (tx: ScopedSql, orderId: string): Promise<{ id: string; number: string; issued_at: Date } | null> =>
  (await tx<{ id: string; number: string; issued_at: Date }[]>`select id, number, issued_at from order_document where order_id = ${orderId} and kind = 'invoice'`)[0] ?? null

/** The next number in the store's series for a period; the row's lock keeps two issues from sharing one. */
export const nextInvoiceNumber = async (tx: ScopedSql, storeId: string, period: string): Promise<number> => {
  const [row] = await tx<{ last_number: number }[]>`
    insert into invoice_series (store_id, period, last_number) values (${storeId}, ${period}, 1)
    on conflict (store_id, period) do update set last_number = invoice_series.last_number + 1
    returning last_number
  `
  if (!row) throw new Error('invoice_series: upsert returned no row')
  return row.last_number
}

export const insertInvoice = async (tx: ScopedSql, i: { storeId: string; orderId: string; number: string; key: string; bytes: number; checksum: string; issuedAt: Date }): Promise<string> => {
  const assetId = await insertAsset(tx, { storeId: i.storeId, sellerId: null, key: i.key, kind: 'document', mime: 'application/pdf', bytes: i.bytes, width: null, height: null, checksum: i.checksum, createdBy: null, name: `invoice-${i.number}.pdf` })
  const [made] = await tx<{ id: string }[]>`
    insert into order_document (order_id, store_id, seller_id, kind, number, asset_id, issued_at)
    values (${i.orderId}, ${i.storeId}, null, 'invoice', ${i.number}, ${assetId}, ${i.issuedAt})
    returning id
  `
  if (!made) throw new Error('order_document: insert returned no row')
  return made.id
}

/** The order's invoice file in the store, for a signed link (system scope). */
export const selectInvoiceFile = async (tx: ScopedSql, storeId: string, orderId: string): Promise<{ number: string; r2_key: string; bytes: number } | null> =>
  (
    await tx<{ number: string; r2_key: string; bytes: number }[]>`
      select d.number, a.r2_key, a.bytes from order_document d join asset a on a.id = d.asset_id
      where d.order_id = ${orderId} and d.store_id = ${storeId} and d.kind = 'invoice'
    `
  )[0] ?? null
