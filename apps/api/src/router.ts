import { isUnderShopDomain, shopDomainOf } from '#core/shopHosts'
import type { Config } from '#core/config'
import { deliveryApkPath } from '#apis/delivery/apk'
import { isAgentPath } from '#apis/mcp/server'
import { liveSlugOf } from '#db/scoped/shopCaller'

export type Area = 'admin' | 'platform' | 'store' | 'shop' | 'delivery' | 'hooks' | 'studio' | 'compare'

/** How the request reached the Worker: its own routes, store-proxy's portal binding, or its `StorefrontEdge` binding (SAAS.md §8). */
export type Entry = 'public' | 'portal' | 'edge'

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`)

// The zone the Worker’s own routes sit on: shopevy.com (dripfunnel.ai until #2140’s switch), or localhost locally.
const ownZoneOf = (adminHost: string) => adminHost.slice(adminHost.indexOf('.') + 1)

const storefrontPath = (pathname: string) => under(pathname, '/shop-api') || under(pathname, '/delivery-api') || pathname === deliveryApkPath || isAgentPath(pathname)

/** A partner's host on `/api` reaches the default fetch only over store-proxy's binding, since the Worker's own routes
 *  deliver only its own zone; that binding uses the default fetch so placement applies (ARCHITECTURE.md §6). The same holds
 *  for `/shop-api`, the Delivery API and its download on a store's host (#1292): store-proxy sends them here, not to
 *  `StorefrontEdge`, which Cloudflare doesn't place, and they are judged by that entry's rules. A store host is one outside our
 *  zone (a custom domain or `SHOP_DOMAIN`'s), or one under `SHOP_DOMAIN` where that sits inside our zone, as locally. */
export const entryOf = (url: URL, config: Pick<Config, 'ADMIN_HOST' | 'SHOP_DOMAIN' | 'SHOP_LABEL_SUFFIX'>, entry: Entry): Entry => {
  if (entry !== 'public') return entry
  const zone = ownZoneOf(config.ADMIN_HOST)
  const ours = url.hostname === zone || url.hostname.endsWith(`.${zone}`)
  if (under(url.pathname, '/api')) return ours ? entry : 'portal'
  return storefrontPath(url.pathname) && (!ours || isUnderShopDomain(url.hostname, shopDomainOf(config))) ? 'edge' : entry
}

/** The hooks area answers on HOOKS_HOST and on a retired OLD_HOOKS_HOST (#2140). */
export const isHooksHost = (hostname: string, config: Pick<Config, 'HOOKS_HOST' | 'OLD_HOOKS_HOST'>): boolean => hostname === config.HOOKS_HOST || (config.OLD_HOOKS_HOST !== undefined && hostname === config.OLD_HOOKS_HOST)

export const resolveArea = (url: URL, config: Pick<Config, 'ADMIN_HOST' | 'PLATFORM_HOST' | 'HOOKS_HOST' | 'OLD_HOOKS_HOST' | 'SHOP_DOMAIN' | 'SHOP_LABEL_SUFFIX'>, entry: Entry): Area | undefined => {
  const ownHost = isHooksHost(url.hostname, config) || url.hostname === config.ADMIN_HOST || url.hostname === config.PLATFORM_HOST
  if (entry === 'portal') return !ownHost && under(url.pathname, '/api') ? 'store' : undefined
  if (entry === 'edge') {
    if (ownHost) return undefined
    // The cross-store MCP server on the shop domain's own address (docs/api/AGENTS.md §6): no store answers there.
    if (config.SHOP_DOMAIN && url.hostname === config.SHOP_DOMAIN) return url.pathname === '/mcp' ? 'compare' : undefined
    // A storefront or preview host's Shop API, after the edge Worker's own checks (storefront LIVE-SHOP §5 step 3, PREVIEW §5 step 5).
    if (under(url.pathname, '/shop-api')) return 'shop'
    // The store's MCP server and its OAuth (docs/api/AGENTS.md §3), on every store host as the Shop API is.
    if (isAgentPath(url.pathname)) return 'shop'
    // The Delivery API: a store's free address only, never its preview or own domain (DELIVERY §4).
    if (under(url.pathname, '/delivery-api') || url.pathname === deliveryApkPath) return liveSlugOf(url.hostname, shopDomainOf(config)) !== null ? 'delivery' : undefined
    // The studio frame (storefront AI-STUDIO §3 step 6) exists only here: never on a portal host or the public entry.
    return under(url.pathname, '/__studio') ? 'studio' : undefined
  }
  if (isHooksHost(url.hostname, config)) return 'hooks'
  if (url.hostname === config.ADMIN_HOST) return under(url.pathname, '/api') ? 'admin' : undefined
  if (url.hostname === config.PLATFORM_HOST) return under(url.pathname, '/api') ? 'platform' : undefined
  // A partner's own portal host reaches the Store API only as a portal entry (entryOf, ARCHITECTURE.md §2).
  if (under(url.pathname, '/api')) return url.hostname.endsWith(`.${ownZoneOf(config.ADMIN_HOST)}`) ? 'store' : undefined
  if (under(url.pathname, '/shop-api')) return 'shop'
  return undefined
}
