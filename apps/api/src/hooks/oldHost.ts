import { buildsPrefix } from '#apis/builds'
import type { TechnicalEvent } from '#core/log'
import { courierHookOf } from './couriers'
import { fastrrHookOf } from './fastrr'
import { githubHookPath } from './github'
import { mapFrameScriptPath, mapFrameStoreOf } from './mapFrame'
import { paymentHookOf } from './payments'
import { razorpayBillingHookOf } from './razorpayBilling'
import { sesHookPath } from './ses'
import { shopifyCallbackPath } from './shopify'
import { stripeHookPath } from './stripe'
import { stripeConnectCallbackPath } from './stripeConnect'
import { stripePlanHookOf } from './stripePlanBilling'

/**
 * A call on OLD_HOOKS_HOST (#2140): its route kind and the store or partner its address names, never a payload (LOGGING §9),
 * so whoever still holds the old address can be told. A payment address names its payment account, which names the store.
 */
export const oldHooksHostLine = (pathname: string): TechnicalEvent => {
  const line = (code: string, ids: { storeId?: string; partnerId?: string } = {}): TechnicalEvent => ({ event: 'old_hooks_host', api: 'hooks', code, ...ids })
  const payment = paymentHookOf(pathname)
  if (payment) return line(`payments:${payment.provider}:${payment.accountId}`)
  const fastrr = fastrrHookOf(pathname)
  if (fastrr) return line('fastrr', { storeId: fastrr.storeId })
  const courier = courierHookOf(pathname)
  if (courier) return line(`couriers:${courier.account}`, { storeId: courier.storeId })
  const razorpayPlan = razorpayBillingHookOf(pathname)
  if (razorpayPlan) return line('razorpay_partner', { partnerId: razorpayPlan.partnerId })
  const stripePlan = stripePlanHookOf(pathname)
  if (stripePlan) return line('stripe_partner', { partnerId: stripePlan.partnerId })
  const mapStore = mapFrameStoreOf(pathname)
  if (mapStore) return line('maps', { storeId: mapStore })
  if (pathname === mapFrameScriptPath) return line('maps')
  if (pathname.startsWith(buildsPrefix)) return line('builds')
  const own: Record<string, string> = { [stripeHookPath]: 'stripe', [stripeConnectCallbackPath]: 'stripe_connect', [githubHookPath]: 'github', [shopifyCallbackPath]: 'shopify', [sesHookPath]: 'ses' }
  return line(own[pathname] ?? 'other')
}
