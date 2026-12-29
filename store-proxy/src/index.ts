import { isDemoHost, serveDemo } from './demo'
import type { Deps } from './deps'
import type { EdgeApi } from './edge'
import { lookupHost, serveLive } from './live'
import { page } from './pages'
import { servePreview } from './preview'
import { sessionSeal, type SessionSeal } from './session'

interface Env {
  API: Fetcher
  EDGE?: EdgeApi | undefined
  SITES?: R2Bucket | undefined
  /** Our zones, comma separated: their hosts pass through, except OWN_ZONE_PORTALS (#2140). */
  OWN_ZONE: string
  /** Hosts inside OWN_ZONE served as portal hosts, comma separated: production's `mystore.shopevy.com` (#2140). */
  OWN_ZONE_PORTALS?: string | undefined
  /** Dev's store-proxy, in production only: a host outside our zones whose first label ends in `-dev` is dev's (SAAS §8, #2140). */
  DEV_PROXY?: Fetcher | undefined
  PAGES_HOST: string
  SHOP_DOMAIN?: string | undefined
  /** Ends every shop label on SHOP_DOMAIN, `-dev` on dev, so dev's shops share production's domain (#2139). */
  SHOP_LABEL_SUFFIX?: string | undefined
  /** `1`: every storefront answer asks search engines to stay away, so dev's test shops aren't listed (#2139). */
  NOINDEX?: string | undefined
  PREVIEW_SESSION_KEY?: string | undefined
}

const listOf = (value: string | undefined): string[] => (value ?? '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
const isOwnHost = (host: string, zones: string) => listOf(zones).some((zone) => host === zone || host.endsWith(`.${zone}`))
/** Dev's custom hostnames end their first label in `-dev` (SAAS §8, #2140). */
export const isDevHost = (host: string): boolean => (host.split('.')[0] ?? '').endsWith('-dev')
const isApi = (pathname: string) => pathname === '/api' || pathname.startsWith('/api/')
const domainPattern = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/

/** A partner's portal host keeps its routing (SAAS §8): `/api/*` to the API's default fetch, the rest to Pages. */
const portal = (request: Request, url: URL, env: Env): Promise<Response> => {
  if (isApi(url.pathname)) return env.API.fetch(request)
  // Pages answers only the host it knows, so the request goes to its own name; the partner host is not needed there.
  url.hostname = env.PAGES_HOST
  url.port = ''
  return fetch(new Request(url, request))
}

/** `{slug}-preview{suffix}.<SHOP_DOMAIN>`, one label deep; anything else under the domain is no preview. */
export const previewKeyOf = (host: string, domain: string | undefined, suffix = ''): string | null => {
  const tail = `${suffix}.${domain ?? ''}`
  if (!domain || !host.endsWith(tail)) return null
  const label = host.slice(0, -tail.length)
  if (!label.endsWith('-preview')) return null
  const slug = label.slice(0, -'-preview'.length)
  return slugPattern.test(slug) ? slug : null
}

// LOGGING §9: a preview token or a studio session never reaches a log line, and no query string does.
export const loggedPath = (pathname: string): string => {
  if (pathname === '/__open') return '/__open?t=:token'
  if (pathname.startsWith('/__studio/')) return '/__studio/:session/…'
  return pathname
}

const serveStorefront = async (request: Request, url: URL, env: Env, deps: Deps): Promise<Response> => {
  if (isDemoHost(url.hostname, env.SHOP_DOMAIN, env.SHOP_LABEL_SUFFIX)) return serveDemo(request, url, deps)
  const key = previewKeyOf(url.hostname, env.SHOP_DOMAIN, env.SHOP_LABEL_SUFFIX)
  if (key !== null) return servePreview(request, url, key, deps)
  const found = await lookupHost(url.hostname, deps)
  // Any other name under the shop domain is no store: the closed 404, never a partner's portal.
  if (found.kind === 'none') {
    if (env.SHOP_DOMAIN && url.hostname.endsWith(`.${env.SHOP_DOMAIN}`)) return page('missing', 404, { headers: { 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' } })
    return portal(request, url, env)
  }
  return serveLive(request, url, found, deps)
}

const noIndex = (response: Response): Response => {
  const out = new Response(response.body, response)
  out.headers.set('x-robots-tag', 'noindex, nofollow')
  return out
}

export const route = async (request: Request, env: Env, deps: Deps | null): Promise<Response> => {
  const url = new URL(request.url)
  if (isOwnHost(url.hostname, env.OWN_ZONE)) return listOf(env.OWN_ZONE_PORTALS).includes(url.hostname) ? portal(request, url, env) : fetch(request)
  if (env.DEV_PROXY && isDevHost(url.hostname)) return env.DEV_PROXY.fetch(request)
  // The cross-store MCP server on the shop domain's own address (docs/api/AGENTS.md §6); nothing else answers there.
  if (env.SHOP_DOMAIN && url.hostname === env.SHOP_DOMAIN && deps) return url.pathname === '/mcp' ? deps.api.fetch(request) : page('missing', 404)
  if (!deps) return portal(request, url, env)
  try {
    const response = await serveStorefront(request, url, env, deps)
    return env.NOINDEX === '1' ? noIndex(response) : response
  } catch {
    // The API or R2 couldn't answer: nothing is cached from it, and the next request tries again.
    return new Response(null, { status: 503, headers: { 'retry-after': '5', 'cache-control': 'no-store' } })
  }
}

let sealed: { key: string; seal: Promise<SessionSeal> } | undefined
const sessionsFor = (env: Env): Promise<SessionSeal> | null => {
  const key = env.PREVIEW_SESSION_KEY
  if (!key || !env.SHOP_DOMAIN) return null
  if (sealed?.key !== key) sealed = { key, seal: sessionSeal(key) }
  return sealed.seal
}

/** Configuration checked on every request, so a bad value answers 500 rather than serving half-configured (AGENTS.md "Security"). */
export const configProblem = (env: Env): string | null => {
  const zones = listOf(env.OWN_ZONE)
  if (zones.length === 0 || !zones.every((zone) => domainPattern.test(zone))) return 'OWN_ZONE'
  if (!listOf(env.OWN_ZONE_PORTALS).every((host) => domainPattern.test(host) && isOwnHost(host, env.OWN_ZONE) && !zones.includes(host))) return 'OWN_ZONE_PORTALS'
  if (env.SHOP_DOMAIN !== undefined && (!domainPattern.test(env.SHOP_DOMAIN) || isOwnHost(env.SHOP_DOMAIN, env.OWN_ZONE))) return 'SHOP_DOMAIN'
  if (env.SHOP_LABEL_SUFFIX !== undefined && !/^-[a-z0-9]+$/.test(env.SHOP_LABEL_SUFFIX)) return 'SHOP_LABEL_SUFFIX'
  if (env.NOINDEX !== undefined && env.NOINDEX !== '1') return 'NOINDEX'
  if (env.PREVIEW_SESSION_KEY !== undefined && !/^[A-Za-z0-9+/]{43}=$/.test(env.PREVIEW_SESSION_KEY)) return 'PREVIEW_SESSION_KEY'
  if ((env.EDGE === undefined) !== (env.SITES === undefined)) return 'EDGE'
  return null
}

export default {
  async fetch(request, env, ctx) {
    const started = Date.now()
    const problem = configProblem(env)
    let response: Response
    if (problem) {
      console.error(JSON.stringify({ event: 'config_invalid', code: problem }))
      response = new Response(null, { status: 500 })
    } else {
      const deps: Deps | null =
        env.EDGE && env.SITES ? { edge: env.EDGE, api: env.API, sites: env.SITES, cache: caches.default, waitUntil: (work) => ctx.waitUntil(work), now: () => Date.now(), sessions: await (sessionsFor(env) ?? null) } : null
      response = await route(request, env, deps)
    }
    const url = new URL(request.url)
    console.log(JSON.stringify({ event: 'request', host: url.hostname, path: loggedPath(url.pathname), status: response.status, durationMs: Date.now() - started }))
    return response
  },
} satisfies ExportedHandler<Env>
