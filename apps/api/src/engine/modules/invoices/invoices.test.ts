import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { linkSigner } from '#auth/signedLink'
import type { InvoiceSourceRow } from '#db/scoped/invoices'
import { buildInvoice, invoiceNumberOf, invoiceOrderOf, invoicePeriod, invoiceUrl, invoiceWords, renderInvoicePdf } from './index'

const w = invoiceWords.en
const storeId = '11111111-1111-4111-8111-111111111111'
const orderId = '22222222-2222-4222-8222-222222222222'

const home = { name: 'Tanay Kumar', line1: '12 MG Road', line2: null, city: 'Vadodara', region: 'Gujarat', postalCode: '390001', country: 'IN', phone: '+919800000000' }

const source = (over: Partial<InvoiceSourceRow> = {}): InvoiceSourceRow => ({
  order_id: orderId,
  store_id: storeId,
  partner_id: '33333333-3333-4333-8333-333333333333',
  state: 'placed',
  test: false,
  number: '1009',
  placed_at: new Date('2026-12-01T10:00:00Z'),
  currency: 'INR',
  locale: 'en-IN',
  time_zone: 'Asia/Kolkata',
  tax_inclusive: true,
  subtotal_amount: '144000',
  discount_amount: '0',
  shipping_amount: '12200',
  tax_amount: '6857',
  total_amount: '156200',
  payment_method: 'cod',
  paid_at: null,
  transaction_id: null,
  email: 'shopper@example.com',
  shipping_address: home,
  billing_address: null,
  buyer_business_name: null,
  buyer_tax_id: null,
  store_name: 'PureRoot Natural Foods',
  store_country: 'IN',
  store_address: { street: '4 Spice Lane', city: 'Ahmedabad', postal: '380001', region: 'Gujarat' },
  store_email: 'hello@pureroot.example',
  legal_name: 'PureRoot Foods Pvt Ltd',
  store_tax_id: '24AAACP1234F1Z5',
  tax_per_line: true,
  footer: '',
  lines: [
    { name: 'Cumin Seeds (Jeera)', version_name: '1 Kg', sku: 'CUM-1', hs_code: '0909', quantity: 1, unit_amount: '39000', discount_amount: '0', tax_rate_bps: 500, tax_amount: '1857', line_total_amount: '39000' },
    { name: 'Premium Garam Masala', version_name: '1 Kg', sku: null, hs_code: '0910', quantity: 1, unit_amount: '105000', discount_amount: '0', tax_rate_bps: 500, tax_amount: '5000', line_total_amount: '105000' },
  ],
  discounts: [],
  shipping_label: null,
  brand_colour: '#0f6b4f',
  logo: null,
  ...over,
})

describe('invoice numbers', () => {
  it('runs India’s financial year from April, in the store’s own time zone', () => {
    expect(invoicePeriod(new Date('2026-12-02T00:00:00Z'), 'Asia/Kolkata', 'IN')).toBe('2026-27')
    expect(invoicePeriod(new Date('2027-03-31T18:00:00Z'), 'Asia/Kolkata', 'IN')).toBe('2026-27')
    // 31 March 18:30 UTC is already 1 April in India: the new year's series.
    expect(invoicePeriod(new Date('2027-03-31T18:30:00Z'), 'Asia/Kolkata', 'IN')).toBe('2027-28')
    expect(invoicePeriod(new Date('2027-01-15T00:00:00Z'), 'Europe/London', 'GB')).toBe('2027')
  })

  it('pads the sequence and stays within GST’s 16 characters', () => {
    expect(invoiceNumberOf('2026-27', 1)).toBe('2026-27/0001')
    expect(invoiceNumberOf('2026-27', 123456).length).toBeLessThanOrEqual(16)
  })
})

describe('buildInvoice', () => {
  const issue = { number: '2026-27/0001', issuedAt: new Date('2026-12-02T05:00:00Z') }

  it('splits GST into CGST and SGST within the store’s state, and names it GST/VAT', () => {
    const m = buildInvoice(source(), issue, w)
    expect(m.title).toBe('Tax invoice (GST/VAT)')
    expect(m.seller).toContain('GST/VAT no: 24AAACP1234F1Z5')
    const labels = [...m.taxes, ...m.totals].map((t) => t.label)
    expect(m.brand).toEqual({ name: 'PureRoot Foods Pvt Ltd', colour: '#0f6b4f' })
    expect(labels).toContain('CGST @ 2.5%')
    expect(labels).toContain('SGST @ 2.5%')
    expect(labels).not.toContain('IGST @ 5%')
    expect(labels).toContain('Total GST/VAT')
    expect(m.totals.at(-1)).toMatchObject({ label: 'Total', strong: true })
    expect(m.lines[0]).toMatchObject({ hsCode: '0909', quantity: '1', rate: '5%' })
  })

  it('charges IGST across states and prints a business buyer’s GSTIN', () => {
    const m = buildInvoice(source({ shipping_address: { ...home, region: 'Karnataka' }, buyer_business_name: 'Tanay Traders', buyer_tax_id: '29ABCDE1234F1Z5' }), issue, w)
    expect(m.taxes.map((t) => t.label)).toEqual(['IGST @ 5%'])
    expect(m.buyer[0]).toBe('Tanay Traders')
    expect(m.buyer).toContain('GST/VAT no: 29ABCDE1234F1Z5')
    expect(m.facts).toContainEqual({ label: 'Place of supply', value: 'Karnataka, IN' })
  })

  it('shows when an order paid online was paid and its transaction id; cash on delivery the method only', () => {
    const paid = buildInvoice(source({ payment_method: 'razorpay', paid_at: new Date('2026-12-01T10:01:00Z'), transaction_id: 'pay_Nx8K2abcdEFGhi' }), issue, w)
    expect(paid.facts).toContainEqual({ label: 'Payment', value: 'Online (Razorpay)' })
    expect(paid.facts).toContainEqual({ label: 'Paid', value: '1 Dec 2026' })
    expect(paid.facts).toContainEqual({ label: 'Transaction ID', value: 'pay_Nx8K2abcdEFGhi' })
    const cod = buildInvoice(source(), issue, w)
    expect(cod.facts).toContainEqual({ label: 'Payment', value: 'Cash on delivery' })
    expect(cod.facts.map((f) => f.label)).not.toContain('Paid')
    expect(cod.facts.map((f) => f.label)).not.toContain('Transaction ID')
  })

  it('prints Latin digits and English dates whatever the store’s language, since the font has no other script', () => {
    const m = buildInvoice(source({ locale: 'mr', payment_method: 'razorpay', paid_at: new Date('2026-12-01T10:01:00Z'), transaction_id: 'pay_1' }), issue, w)
    expect(m.facts).toContainEqual({ label: 'Invoice date', value: '2 Dec 2026' })
    expect(m.totals.at(-1)?.value).toBe('₹1,562.00')
    expect(m.lines[0]?.rate).toBe('5%')
  })

  it('names the tax GST/VAT outside India', () => {
    const m = buildInvoice(source({ store_country: 'GB', currency: 'GBP', locale: 'en-GB', tax_inclusive: false, shipping_address: { ...home, country: 'GB', region: null } }), issue, w)
    expect(m.taxes.map((t) => t.label)).toEqual(['GST/VAT @ 5%'])
    expect(m.notes).not.toContain(w.reverseCharge)
  })
})

describe('renderInvoicePdf', () => {
  it('makes a one-page A4 PDF, with ₹ and characters the font lacks', async () => {
    const m = buildInvoice(source({ store_name: 'प्योररूट', legal_name: '' }), { number: '2026-27/0001', issuedAt: new Date('2026-12-02T05:00:00Z') }, w)
    const bytes = await renderInvoicePdf(m)
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    expect(doc.getTitle()).toBe('Tax invoice (GST/VAT) 2026-27/0001')
  })

  it('runs onto more pages for a long order', async () => {
    const lines = source().lines
    const m = buildInvoice(source({ lines: Array.from({ length: 30 }, () => lines).flat() }), { number: '2026-27/0002', issuedAt: new Date() }, w)
    expect((await PDFDocument.load(await renderInvoicePdf(m))).getPageCount()).toBeGreaterThan(1)
  })
})

describe('invoice links', () => {
  const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
  const now = new Date('2026-12-02T00:00:00Z')

  it('opens for this store and order until it expires', async () => {
    const signer = await linkSigner(key, 'download-links')
    const url = await invoiceUrl(signer, 'shop.example', storeId, orderId, new Date(now.getTime() + 3600_000))
    const token = url.slice(url.lastIndexOf('/') + 1)
    expect(await invoiceOrderOf(signer, storeId, token, now)).toBe(orderId)
    expect(await invoiceOrderOf(signer, '44444444-4444-4444-8444-444444444444', token, now)).toBeNull()
    expect(await invoiceOrderOf(signer, storeId, token, new Date(now.getTime() + 3601_000))).toBeNull()
    const [id, expires, sig] = token.split('.')
    expect(await invoiceOrderOf(signer, storeId, `${id}.${Number(expires) + 1000}.${sig}`, now)).toBeNull()
  })
})
