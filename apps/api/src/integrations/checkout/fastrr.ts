import { z } from 'zod'
import type { FastrrAccount, FastrrAddress, FastrrApi, FastrrOrder } from '#core/fastrr'
import { PaymentRefused, PaymentUnavailable, paymentTimeoutMs } from '#core/payments'
import { hmacBase64 } from '../payments/http'

// Shiprocket Checkout's custom-platform API (THIRD-PARTY-ACCESS §3.1): every call signed with the store's secret key as
// a base64 HMAC-SHA256 of the exact body; 511 is its answer to a wrong key or signature.

// Live only: Fastrr has no test mode.
const apiBase = 'https://checkout-api.shiprocket.com'

const envelope = <S extends z.ZodType>(result: S) => z.object({ ok: z.boolean().optional(), result }).loose()

/** Fastrr checked the key and signature but refused what was asked. */
class FastrrDeclined extends PaymentRefused {}

const call = async <S extends z.ZodType>(fetchImpl: typeof fetch, account: FastrrAccount, path: string, payload: Record<string, unknown>, schema: S): Promise<z.infer<S>> => {
  const body = JSON.stringify(payload)
  let response: Response
  try {
    response = await fetchImpl(`${apiBase}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': account.apiKey, 'x-api-hmac-sha256': await hmacBase64(account.secretKey, body) },
      body,
      signal: AbortSignal.timeout(paymentTimeoutMs),
    })
  } catch {
    throw new PaymentUnavailable('no answer')
  }
  if (response.status === 511 || response.status === 401 || response.status === 403) throw new PaymentRefused(`answered ${response.status}`)
  if (response.status >= 500 || response.status === 429) throw new PaymentUnavailable(`answered ${response.status}`)
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new FastrrDeclined(`answered ${response.status}`)
  const parsed = schema.safeParse(json)
  if (!parsed.success) throw new PaymentUnavailable('answered in a shape we do not read')
  return parsed.data
}

/** Decimal rupees to paise by their digits, never float arithmetic; a third decimal rounds half up. */
const paiseOf = (text: string): bigint => {
  const [whole = '0', fraction = ''] = text.replace(/^-/, '').split('.')
  const minor = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2)) + ((fraction[2] ?? '0') >= '5' ? 1n : 0n)
  return text.startsWith('-') ? -minor : minor
}

/** Rupees as Fastrr sends them (a number or a numeric string) to paise; an amount it leaves out is none. */
const paise = z
  .union([z.number().transform(String), z.string()])
  .pipe(z.string().regex(/^-?\d+(\.\d+)?$/))
  .nullish()
  .transform((v) => (v ? paiseOf(v) : 0n))

// Written from the bigint's digits: the number Fastrr receives is that exact decimal, with no arithmetic on it.
const rupees = (minor: bigint): number => {
  const size = minor < 0n ? -minor : minor
  return Number(`${minor < 0n ? '-' : ''}${size / 100n}.${String(size % 100n).padStart(2, '0')}`)
}

const text = z.string().trim().max(500).nullish()
const addressSchema = z
  .object({ first_name: text, last_name: text, line1: text, line2: text, landmark: text, city: text, state: text, pincode: z.union([z.string(), z.number()]).nullish(), country_code: text, email: text, phone: z.union([z.string(), z.number()]).nullish() })
  .loose()
  .nullish()

const addressOf = (a: z.infer<typeof addressSchema>): FastrrAddress | null => {
  if (!a?.line1 || !a.city) return null
  const name = [a.first_name, a.last_name].filter(Boolean).join(' ').trim()
  return {
    name: name || a.line1,
    line1: a.line1,
    line2: [a.line2, a.landmark].filter(Boolean).join(', ') || null,
    city: a.city,
    region: a.state || null,
    postalCode: a.pincode == null ? null : String(a.pincode),
    country: (a.country_code || 'IN').toUpperCase().slice(0, 2),
    phone: phoneOf(a.phone),
  }
}

/** Fastrr's numbers are India's 10 digits; ours are E.164 (#1974). */
const phoneOf = (raw: string | number | null | undefined): string | null => {
  const digits = raw == null ? '' : String(raw).replace(/\D/g, '')
  if (digits.length === 10) return `+91${digits}`
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`
  return null
}

const orderSchema = z
  .object({
    order_id: z.string(),
    status: z.string(),
    payment_type: z.string().nullish(),
    cart_data: z.object({ items: z.array(z.object({ variant_id: z.union([z.string(), z.number()]), quantity: z.number().int().positive() }).loose()) }).loose(),
    subtotal_price: paise,
    shipping_charges: paise,
    cod_charges: paise,
    prepaid_discount: paise,
    total_discount: paise,
    total_amount_payable: paise,
    coupon_codes: z.array(z.string().max(60)).nullish(),
    shipping_plan: text,
    email: text,
    phone: z.union([z.string(), z.number()]).nullish(),
    shipping_address: addressSchema,
    billing_address: addressSchema,
    payments: z.array(z.object({ pg_transaction_id: text, txn_id: text }).loose()).nullish(),
  })
  .loose()

const orderOf = (o: z.infer<typeof orderSchema>): FastrrOrder => ({
  fastrrOrderId: o.order_id,
  status: o.status === 'SUCCESS' ? 'SUCCESS' : o.status === 'FAILED' ? 'FAILED' : 'OTHER',
  paymentType: o.payment_type === 'CASH_ON_DELIVERY' ? 'cod' : 'prepaid',
  items: o.cart_data.items.map((i) => ({ variantId: String(i.variant_id), quantity: i.quantity })),
  subtotal: o.subtotal_price,
  shipping: o.shipping_charges,
  codCharges: o.cod_charges,
  fastrrDiscount: o.total_discount > 0n ? o.total_discount : o.prepaid_discount,
  total: o.total_amount_payable,
  couponCodes: o.coupon_codes ?? [],
  shippingPlan: o.shipping_plan || null,
  email: o.email || o.shipping_address?.email || null,
  phone: phoneOf(o.phone ?? o.shipping_address?.phone),
  shippingAddress: addressOf(o.shipping_address),
  billingAddress: addressOf(o.billing_address),
  transactionId: o.payments?.[0]?.pg_transaction_id || o.payments?.[0]?.txn_id || null,
})

export const fastrr = ({ fetchImpl = fetch, now = () => new Date() }: { fetchImpl?: typeof fetch; now?: () => Date } = {}): FastrrApi => ({
  // Only 511, 401 and 403 say the key or signature is wrong; any other answer means Fastrr took them.
  verify: async (account) => {
    const day = now().toISOString().slice(0, 10)
    try {
      await call(fetchImpl, account, '/api/v1/custom-platform-order/details/list', { startDate: day, endDate: day, status: 'SUCCESS', limit: 1, page: 1, timestamp: now().toISOString() }, z.unknown())
    } catch (e) {
      if (!(e instanceof FastrrDeclined)) throw e
    }
  },
  start: async (account, cart) => {
    const answer = await call(
      fetchImpl,
      account,
      '/api/v1/access-token/checkout',
      {
        cart_data: {
          items: cart.items.map((i) => ({ variant_id: i.variantId, quantity: i.quantity, catalog_data: { price: rupees(i.unitAmount), name: i.name, image_url: i.imageUrl ?? '' } })),
          custom_attributes: { df_cart_id: cart.cartId },
          mobile_app: cart.mobileApp,
          ...(cart.discount ? { cart_discount: { coupon_code: cart.discount.label, amount: rupees(cart.discount.amount) } } : {}),
        },
        redirect_url: cart.redirectUrl,
        timestamp: now().toISOString(),
      },
      envelope(z.object({ token: z.string().min(10).max(4000), data: z.object({ order_id: z.string() }).loose() }).loose()),
    )
    return { token: answer.result.token, fastrrOrderId: answer.result.data.order_id }
  },
  order: async (account, fastrrOrderId) => {
    const answer = await call(fetchImpl, account, '/api/v1/custom-platform-order/details', { order_id: fastrrOrderId, timestamp: now().toISOString() }, envelope(orderSchema))
    return orderOf(answer.result)
  },
})
