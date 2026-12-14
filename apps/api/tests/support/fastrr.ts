import type postgres from 'postgres'
import type { SecretBox } from '#auth/secretBox'
import type { FastrrAccount, FastrrApi, FastrrCart, FastrrOrder } from '#core/fastrr'
import { PaymentRefused, PaymentUnavailable } from '#core/payments'
import type { PaymentWiring } from '#engine/modules/checkout/index'

// A stand-in for Shiprocket Checkout's API (core/fastrr.ts): it records each call, refuses a secret key of `wrong-…`,
// can't be reached for one of `unreachable-…`, hands out its own order ids, and answers the order a test sets.

export const fakeFastrr = () => {
  const calls = { verify: [] as FastrrAccount[], start: [] as { account: FastrrAccount; cart: FastrrCart; fastrrOrderId: string }[], order: [] as { account: FastrrAccount; fastrrOrderId: string }[] }
  const orders = new Map<string, FastrrOrder>()
  let opened = 0
  const api: FastrrApi = {
    verify: async (account) => {
      calls.verify.push(account)
      if (account.secretKey.startsWith('wrong-')) throw new PaymentRefused('401')
      if (account.secretKey.startsWith('unreachable-')) throw new PaymentUnavailable('down')
    },
    start: async (account, cart) => {
      opened += 1
      const fastrrOrderId = `fastrr_${String(opened).padStart(4, '0')}`
      calls.start.push({ account, cart, fastrrOrderId })
      return { token: `token_${fastrrOrderId}`, fastrrOrderId }
    },
    order: async (account, fastrrOrderId) => {
      calls.order.push({ account, fastrrOrderId })
      const order = orders.get(fastrrOrderId)
      if (!order) throw new PaymentUnavailable('no such order')
      return order
    },
  }
  return { api, calls, orders }
}

export type FakeFastrr = ReturnType<typeof fakeFastrr>

export const fastrrWebhookUrl = (storeId: string) => `https://hooks.acme.example/checkout/fastrr/${storeId}`

export const fastrrWiring = (fake: FakeFastrr): PaymentWiring => ({
  gateways: {},
  stripeConnect: null,
  stripeTax: () => null,
  webhookUrl: (provider, id) => `https://hooks.acme.example/payments/${provider}/${id}`,
  fastrr: { api: fake.api, webhookUrl: fastrrWebhookUrl },
})

/** A store's Fastrr keys as Settings saves them: sealed, with the key's last four shown. */
export const connectFastrrDirectly = async (sql: postgres.Sql, secrets: SecretBox, storeId: string, apiKey = 'fastrr-api-key-1234', secretKey = 'fastrr-secret-key') => {
  const sealed = await secrets.seal(JSON.stringify({ apiKey, secretKey }))
  await sql`delete from checkout_account where store_id = ${storeId} and provider = 'fastrr'`
  await sql`insert into checkout_account (store_id, provider, mode, key_hint, credentials_sealed, connected_by) values (${storeId}, 'fastrr', 'live', ${apiKey.slice(-4)}, ${sealed}, ${storeId})`
}

/** Fastrr's answer for a checkout it was asked to open: the same items, paid, with what a test overrides. */
export const fastrrOrderFor = (started: { cart: FastrrCart; fastrrOrderId: string }, o: Partial<FastrrOrder> = {}): FastrrOrder => {
  const subtotal = started.cart.items.reduce((s, i) => s + i.unitAmount * BigInt(i.quantity), 0n)
  const shipping = o.shipping ?? 0n
  const codCharges = o.codCharges ?? 0n
  const fastrrDiscount = o.fastrrDiscount ?? 0n
  return {
    fastrrOrderId: started.fastrrOrderId,
    status: 'SUCCESS',
    paymentType: 'cod',
    items: started.cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
    subtotal,
    shipping,
    codCharges,
    fastrrDiscount,
    total: subtotal - (started.cart.discount?.amount ?? 0n) - fastrrDiscount + shipping + codCharges,
    couponCodes: [],
    shippingPlan: 'Standard',
    email: 'meera@example.com',
    phone: '+919811122233',
    shippingAddress: { name: 'Meera Rao', line1: '7 Residency Road', line2: null, city: 'Bengaluru', region: 'Karnataka', postalCode: '560025', country: 'IN', phone: '+919811122233' },
    billingAddress: null,
    transactionId: null,
    ...o,
  }
}
