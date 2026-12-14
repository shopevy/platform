// Shiprocket Checkout (fastrr) on the store's own account (THIRD-PARTY-ACCESS §3.1): the contract its adapter keeps.
// Amounts cross this boundary as minor units; the adapter converts to and from the rupees Fastrr speaks.

export interface FastrrAccount {
  apiKey: string
  secretKey: string
}

export interface FastrrCartItem {
  variantId: string
  quantity: number
  unitAmount: bigint
  name: string
  imageUrl: string | null
}

export interface FastrrCart {
  items: readonly FastrrCartItem[]
  /** Our offers' discount on the lines, sent as one fixed amount (Fastrr's own coupons then don't apply). */
  discount: { label: string; amount: bigint } | null
  /** Our cart's id, which Fastrr hands back on its order. */
  cartId: string
  /** Set when the shop app opens it (mobile-app/shop/ARCHITECTURE §4). */
  mobileApp: boolean
  /** Where Fastrr sends the shopper once they've paid. */
  redirectUrl: string
}

export interface FastrrStarted {
  token: string
  fastrrOrderId: string
}

export interface FastrrAddress {
  name: string
  line1: string
  line2: string | null
  city: string
  region: string | null
  postalCode: string | null
  country: string
  phone: string | null
}

export type FastrrOrderStatus = 'SUCCESS' | 'FAILED' | 'OTHER'

/** Fastrr's order as its signed API answers it, never as a webhook claims it. */
export interface FastrrOrder {
  fastrrOrderId: string
  status: FastrrOrderStatus
  paymentType: 'cod' | 'prepaid'
  items: readonly { variantId: string; quantity: number }[]
  subtotal: bigint
  shipping: bigint
  codCharges: bigint
  /** What Fastrr took off on its side: its prepaid discount and its own coupons. */
  fastrrDiscount: bigint
  total: bigint
  couponCodes: readonly string[]
  shippingPlan: string | null
  email: string | null
  phone: string | null
  shippingAddress: FastrrAddress | null
  billingAddress: FastrrAddress | null
  /** The gateway's own transaction id, for a prepaid order. */
  transactionId: string | null
}

export interface FastrrApi {
  /** Tries the keys once before they are saved; throws PaymentRefused for keys Fastrr refuses. */
  verify: (account: FastrrAccount) => Promise<void>
  start: (account: FastrrAccount, cart: FastrrCart) => Promise<FastrrStarted>
  order: (account: FastrrAccount, fastrrOrderId: string) => Promise<FastrrOrder>
}

/** Fastrr's own order ids: Mongo ids in its answers so far, kept loose enough for another shape. */
export const isFastrrOrderId = (id: string): boolean => /^[A-Za-z0-9_-]{6,64}$/.test(id)

/** Fastrr's script and styles: the storefront and the shop app load them to open the overlay. Fastrr has no test mode. */
export const fastrrAssets = { script: 'https://checkout-ui.shiprocket.com/assets/js/channels/shopify.js', styles: 'https://checkout-ui.shiprocket.com/assets/styles/shopify.css' }
