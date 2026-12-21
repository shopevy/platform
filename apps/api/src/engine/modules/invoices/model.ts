import { toMajor } from '#core/money'
import type { CartAddress } from '#db/scoped/cart'
import type { InvoiceSourceRow } from '#db/scoped/invoices'
import { isManual } from '#engine/modules/checkout/index'
import { taxComponents, type TaxComponent } from '#engine/modules/tax/index'
import type { InvoiceWords } from './words'

// An issued invoice as the PDF lays it out (GST rule 46's particulars; DATA-MODEL §7.6 order_document): every figure
// from the order's snapshot, the tax split by where it was sent, formatted in the store's language and currency.

export interface InvoiceLine {
  description: string
  detail: string | null
  hsCode: string
  quantity: string
  unit: string
  taxable: string
  rate: string
  tax: string
  total: string
}

export interface InvoiceModel {
  title: string
  number: string
  /** The shop's name and colour (a #rrggbb), for the header band, the table and the total. */
  brand: { name: string; colour: string }
  /** Each tax by name and rate (CGST, SGST, IGST or GST/VAT), with its amount. */
  taxes: { label: string; value: string }[]
  words: Pick<InvoiceWords, 'subtitle' | 'taxBreakdown' | 'signatory' | 'forStore' | 'thanks' | 'page'>
  headings: { soldBy: string; billTo: string; shipTo: string }
  headers: InvoiceWords['columns']
  facts: { label: string; value: string }[]
  seller: string[]
  buyer: string[]
  shipTo: string[]
  lines: InvoiceLine[]
  /** Invoice settings' "Show tax on each line" (SetOps): off, the lines carry no rate and tax columns. */
  taxPerLine: boolean
  totals: { label: string; value: string; strong?: boolean }[]
  notes: string[]
}

/** The store's financial year on a day, in its own time zone: April to March in India, the calendar year elsewhere. */
export const invoicePeriod = (at: Date, timeZone: string, country: string | null): string => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: 'numeric' }).formatToParts(at)
  const year = Number(parts.find((p) => p.type === 'year')?.value)
  const month = Number(parts.find((p) => p.type === 'month')?.value)
  if (country !== 'IN') return String(year)
  const start = month >= 4 ? year : year - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

export const invoiceNumberOf = (period: string, sequence: number): string => `${period}/${String(sequence).padStart(4, '0')}`

const addressLines = (a: CartAddress | null): string[] =>
  a ? [a.name, a.line1, a.line2, [a.city, a.region, a.postalCode].filter(Boolean).join(', '), a.country, a.phone].filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []

export const buildInvoice = (o: InvoiceSourceRow, invoice: { number: string; issuedAt: Date }, w: InvoiceWords): InvoiceModel => {
  const money = (minor: bigint) => new Intl.NumberFormat(o.locale, { style: 'currency', currency: o.currency }).format(toMajor({ amount: minor, currency: o.currency }) as `${number}`)
  const date = (d: Date) => new Intl.DateTimeFormat(o.locale, { dateStyle: 'medium', timeZone: o.time_zone }).format(d)
  const rate = (bps: number | null) => (bps === null ? null : `${new Intl.NumberFormat(o.locale, { maximumFractionDigits: 2 }).format(bps / 100)}%`)
  // Paid at the time of ordering: cash on delivery and transfers are paid later, and show the method only.
  const paidOnline = o.paid_at && o.paid_provider && !isManual(o.paid_provider) ? { at: o.paid_at, id: o.transaction_id } : null
  const shipTo = o.shipping_address ?? o.billing_address
  const place = shipTo ? { country: shipTo.country, region: shipTo.region } : { country: o.store_country ?? '', region: null }
  const store = { country: o.store_country, region: o.store_address.region ?? null }

  const summary = new Map<string, TaxComponent>()
  const lines = o.lines.map((l): InvoiceLine => {
    const lineTotal = BigInt(l.line_total_amount)
    const tax = BigInt(l.tax_amount)
    const taxable = o.tax_inclusive ? lineTotal - tax : lineTotal
    for (const c of taxComponents(tax, l.tax_rate_bps ?? 0, store, place)) {
      const key = `${c.name}:${c.rateBps ?? ''}`
      const seen = summary.get(key)
      summary.set(key, { ...c, amount: (seen?.amount ?? 0n) + c.amount })
    }
    return {
      description: l.version_name ? `${l.name}, ${l.version_name}` : l.name,
      detail: l.sku ? w.sku(l.sku) : null,
      hsCode: l.hs_code ?? '',
      quantity: String(l.quantity),
      unit: money(BigInt(l.unit_amount)),
      taxable: money(taxable),
      rate: rate(l.tax_rate_bps) ?? '',
      tax: money(tax),
      total: money(taxable + tax),
    }
  })

  const seller = [o.legal_name.trim() || o.store_name, o.store_address.street, [o.store_address.city, o.store_address.region, o.store_address.postal].filter(Boolean).join(', '), o.store_country]
    .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
  if (o.store_tax_id) seller.push(w.taxId(o.store_tax_id))
  if (o.store_email) seller.push(w.email(o.store_email))
  const billing = o.billing_address ?? o.shipping_address
  const buyer = [...(o.buyer_business_name ? [o.buyer_business_name] : []), ...addressLines(billing), ...(o.buyer_tax_id ? [w.taxId(o.buyer_tax_id)] : []), ...(o.email ? [o.email] : [])]

  const totals: InvoiceModel['totals'] = [{ label: w.subtotal, value: money(BigInt(o.subtotal_amount)) }]
  for (const d of o.discounts) totals.push({ label: w.discount(d.label), value: `− ${money(BigInt(d.amount))}` })
  if (BigInt(o.shipping_amount) > 0n) totals.push({ label: w.shipping(o.shipping_label), value: money(BigInt(o.shipping_amount)) })
  const taxes = [...summary.values()].map((c) => ({ label: w.component(c.name, rate(c.rateBps)), value: money(c.amount) }))
  totals.push({ label: w.taxTotal, value: money(BigInt(o.tax_amount)) })
  totals.push({ label: w.total, value: money(BigInt(o.total_amount)), strong: true })

  const facts = [
    { label: w.invoiceNumber, value: invoice.number },
    { label: w.invoiceDate, value: date(invoice.issuedAt) },
    { label: w.orderNumber, value: o.number },
    { label: w.orderDate, value: date(o.placed_at) },
    ...(shipTo ? [{ label: w.placeOfSupply, value: [shipTo.region, shipTo.country].filter(Boolean).join(', ') }] : []),
    ...(o.payment_method ? [{ label: w.payment, value: w.methods[o.payment_method] ?? o.payment_method }] : []),
    // Tiles of their own: one tile's value is a single line (pdf.ts), too narrow for the method, date and id together.
    ...(paidOnline ? [{ label: w.paid, value: date(paidOnline.at) }] : []),
    ...(paidOnline?.id ? [{ label: w.transactionId, value: paidOnline.id }] : []),
  ]

  return {
    title: w.title,
    number: invoice.number,
    brand: { name: o.legal_name.trim() || o.store_name, colour: o.brand_colour && /^#[0-9a-fA-F]{6}$/.test(o.brand_colour) ? o.brand_colour : '#121226' },
    taxes,
    words: { subtitle: w.subtitle, taxBreakdown: w.taxBreakdown, signatory: w.signatory, forStore: w.forStore, thanks: w.thanks, page: w.page },
    headings: { soldBy: w.soldBy, billTo: w.billTo, shipTo: w.shipTo },
    headers: w.columns,
    facts,
    seller,
    buyer,
    shipTo: addressLines(o.shipping_address),
    lines,
    taxPerLine: o.tax_per_line,
    totals,
    notes: [...(o.tax_inclusive ? [w.included] : []), ...(store.country === 'IN' ? [w.reverseCharge] : []), ...(o.footer.trim() ? [o.footer.trim()] : []), w.computerMade],
  }
}
