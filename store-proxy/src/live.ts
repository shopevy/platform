import type { Deps } from './deps'
import { remember } from './deps'
import { parseLiveHost, parseRedirects, type LiveHost, type Redirects } from './edge'
import { fileHeaders, relativeKey } from './files'
import { page } from './pages'

// A storefront host (storefront LIVE-SHOP.md §5): the store only from the hostname, its live build's files from the edge
// cache or R2, `/shop-api/*` to the API. HTML passes through untouched, with the headers the build recorded.

/** LIVE-SHOP §5 step 1: a switch reaches every data centre within this. */
export const lookupSeconds = 60
const immutable = 'public, max-age=31536000, immutable'

// Must match apps/api/src/saas/storefronts/edge.ts, which the purge names.
export const lookupTags = (host: string, found: LiveHost): string[] =>
  found.kind === 'store' ? [`df-store-${found.storeId}`, `df-host-${host}`, `df-partner-${found.partnerId}`] : [`df-host-${host}`]

/** Cached per data centre for at most a minute, never in KV; a miss asks the API (LIVE-SHOP §5 step 1). */
export const lookupHost = async (host: string, deps: Deps): Promise<LiveHost> => {
  const key = `https://${host}/__df/lookup`
  const hit = await deps.cache.match(key)
  if (hit) return parseLiveHost(await hit.json())
  const found = parseLiveHost(await deps.edge.liveHost(host))
  remember(deps, key, new Response(JSON.stringify(found), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${lookupSeconds}`, 'cache-tag': lookupTags(host, found).join(',') } }))
  return found
}

type Store = Extract<LiveHost, { kind: 'store' }>

const folderOf = (store: Store & { buildId: string }) => `stores/${store.storeId}/builds/${store.buildId}/`

/**
 * One object of the live build, through the cache. The cache key holds the host, the store, the build and the path, so
 * no store's cached file answers for another's, and a switch simply stops matching the old build's entries.
 */
const buildObject = async (host: string, store: Store & { buildId: string }, rel: string, deps: Deps): Promise<Response | null> => {
  const key = `https://${host}/__df/sites/${store.storeId}/${store.buildId}/${rel}`
  const hit = await deps.cache.match(key)
  if (hit) return restoreSent(hit)
  const object = await deps.sites.get(`${folderOf(store)}${rel}`)
  if (!object) return null
  const headers = fileHeaders(object)
  // The post-deploy checks wait until the edge serves the build they check (LIVE-SHOP §4 step 10).
  headers.set('x-df-build', store.buildId)
  const sent = new Response(object.body, { headers })
  // A build folder never changes, so the stored copy lives long; the build's own cache rules go to the browser.
  const stored = new Headers(headers)
  stored.set('x-df-cache-control', headers.get('cache-control') ?? '')
  stored.set('cache-control', immutable)
  remember(deps, key, new Response(sent.clone().body, { headers: stored }))
  return sent
}

const restoreSent = (hit: Response): Response => {
  const headers = new Headers(hit.headers)
  const original = headers.get('x-df-cache-control')
  headers.delete('x-df-cache-control')
  if (original) headers.set('cache-control', original)
  else headers.delete('cache-control')
  return new Response(hit.body, { status: hit.status, headers })
}

interface EdgeRules {
  redirects: { from: string; to: string }[]
  fallbacks: { prefix: string; page: string }[]
  notFound: string | null
}

// A path on the store's own host, plain names only: `//host` or `/\host` would send shoppers elsewhere (LIVE-SHOP §9).
const isPath = (value: unknown): value is string => typeof value === 'string' && value.startsWith('/') && value.length <= 2048 && relativeKey(value) !== null

/** The build's `_edge.json` (LIVE-SHOP §5 steps 5–6): the 301s it recorded, client-rendered fallbacks and its 404 page. */
const edgeRules = async (host: string, store: Store & { buildId: string }, deps: Deps): Promise<EdgeRules> => {
  const none: EdgeRules = { redirects: [], fallbacks: [], notFound: null }
  const file = await buildObject(host, store, '_edge.json', deps)
  if (!file) return none
  let raw: unknown
  try {
    raw = await file.json()
  } catch {
    return none
  }
  const v = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]).map((e) => (typeof e === 'object' && e !== null ? (e as Record<string, unknown>) : {})) : [])
  return {
    redirects: list(v['redirects']).flatMap((r) => (isPath(r['from']) && isPath(r['to']) ? [{ from: r['from'], to: r['to'] }] : [])),
    fallbacks: list(v['fallbacks']).flatMap((f) => (isPath(f['prefix']) && isPath(f['page']) ? [{ prefix: f['prefix'], page: f['page'] }] : [])),
    notFound: isPath(v['notFound']) ? v['notFound'] : null,
  }
}

const languageSegment = /^\/([a-z]{2,3}-[a-z]{2})(\/.+)$/

/** `/hi-in/pages/old` matches a redirect recorded for every language at `/pages/old`, and keeps its prefix. */
const redirectFor = (redirects: Redirects, path: string): string | null => {
  const exact = redirects.exact.get(path)
  if (exact) return exact
  const [, language, rest] = languageSegment.exec(path) ?? []
  const shared = rest ? redirects.everyLanguage.get(rest) : undefined
  return language && shared ? `/${language}${shared}` : null
}

/**
 * A renamed address the store recorded (`storefront_redirect`, ARCHITECTURE §8). The store's whole list is cached like the
 * lookup (per data centre, at most a minute, under the store's tag), so no shopper's path is a database read.
 */
const storedRedirect = async (url: URL, store: Store, deps: Deps): Promise<string | null> => {
  // Recorded without a trailing slash, as a page answers either way.
  const path = url.pathname.replace(/(.)\/+$/, '$1')
  const key = `https://${url.hostname}/__df/redirects/${store.storeId}`
  const hit = await deps.cache.match(key)
  if (hit) return redirectFor(parseRedirects(await hit.json()), path)
  const answer: unknown = await deps.edge.redirects(store.storeId)
  const redirects = parseRedirects(answer)
  remember(deps, key, new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${lookupSeconds}`, 'cache-tag': `df-store-${store.storeId}` } }))
  return redirectFor(redirects, path)
}

/**
 * A path the build has no file for: a recorded redirect, a fallback page the browser fills in, or the build's 404.
 * `market` is the market path the page was asked under (`/uk`), which a redirect keeps.
 */
const missing = async (url: URL, store: Store & { buildId: string }, deps: Deps, market: string): Promise<Response> => {
  const rules = await edgeRules(url.hostname, store, deps)
  const redirect = rules.redirects.find((r) => r.from === url.pathname)?.to ?? (await storedRedirect(url, store, deps))
  if (redirect) return new Response(null, { status: 301, headers: { location: `${market}${redirect}` } })
  const fallback = rules.fallbacks.find((f) => url.pathname.startsWith(f.prefix))
  const fallbackKey = fallback ? relativeKey(fallback.page) : null
  if (fallbackKey) {
    const found = await buildObject(url.hostname, store, fallbackKey, deps)
    if (found) return found
  }
  const notFoundKey = rules.notFound ? relativeKey(rules.notFound) : null
  const notFound = notFoundKey ? await buildObject(url.hostname, store, notFoundKey, deps) : null
  if (notFound) return new Response(notFound.body, { status: 404, headers: notFound.headers })
  return page('missing', 404, { language: store.language })
}

// The store's agent surface, which the Worker answers (docs/api/AGENTS.md §3, §8, §9): its MCP server, OAuth, UCP profile and feeds.
const agentPaths = new Set(['/mcp', '/mcp/account', '/oauth/register', '/oauth/authorize', '/oauth/token', '/oauth/revoke', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp/account', '/.well-known/ucp', '/ucp/mcp', '/feeds/google.xml', '/feeds/products.json'])
const isApiPath = (pathname: string) =>
  pathname === '/app/delivery.apk' || agentPaths.has(pathname) || ['/shop-api', '/delivery-api'].some((p) => pathname === p || pathname.startsWith(`${p}/`))

/** Every answer on a store's host names the build it came from, or `none` (LIVE-SHOP §4 step 10): the checks know it's ours. */
export const serveLive = async (request: Request, url: URL, store: Store, deps: Deps): Promise<Response> => {
  // The Worker judges both, the Delivery API answering only on the store's free address (DELIVERY §4). They go to its default fetch, which
  // Cloudflare places next to the database, so a call's many queries stay in one region (#1292, ARCHITECTURE §6).
  if (isApiPath(url.pathname)) return deps.api.fetch(request)
  const answer = await serveStore(request, url, store, deps)
  if (answer.headers.get('x-df-build')) return answer
  const headers = new Headers(answer.headers)
  headers.set('x-df-build', store.buildId ?? 'none')
  return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers })
}

const serveStore = async (request: Request, url: URL, store: Store, deps: Deps): Promise<Response> => {
  if (store.state === 'offline') return page('missing', 404, { language: store.language })
  // SAAS §4.2: a suspended store's page tells shoppers to contact the shop, with no Shopevy route.
  if (store.state === 'suspended') return page('degraded', 503, { language: store.language, heading: store.name, headers: { 'retry-after': '3600' } })
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  // IndexNow's proof that the key is this host's (ARCHITECTURE §8); the key is public by design.
  if (url.pathname === `/${store.indexNowKey}.txt`) return new Response(store.indexNowKey, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'max-age=3600' } })
  // SAAS §8: every other address of the store redirects to its primary one, keeping the path and query; a domain the
  // plan paused, for now only (#1843).
  if (store.primaryHost !== null && url.hostname !== store.primaryHost) return new Response(null, { status: store.temporary ? 302 : 301, headers: { location: `https://${store.primaryHost}${url.pathname}${url.search}` } })
  if (store.buildId === null) return page('missing', 404, { language: store.language })
  const home = url.pathname === '/' ? marketHomeFor(request, store) : null
  // Each shopper's own answer, so no cache may keep it for another.
  if (home) return new Response(null, { status: 302, headers: { location: `${home}${url.search}`, 'cache-control': 'private, no-store' } })
  const live = { ...store, buildId: store.buildId }
  const { market, inBuild } = marketPathOf(url, store)
  const rel = relativeKey(inBuild.pathname)
  if (rel === null) return page('missing', 404, { language: store.language })
  return (await buildObject(url.hostname, live, rel, deps)) ?? missing(inBuild, live, deps, market)
}

// Crawlers and link previews keep the main address, and so does our own check after a publish (edgeProbe.ts).
const automated = /bot\b|crawl|spider|slurp|facebookexternalhit|postdeploycheck/i

/**
 * The market's home page the main address opens for this shopper (LIVE-SHOP §5 step 4), or null to stay: the market they
 * picked in core's `MarketPicker` (`df-market`, that market's home path), else the one their country is in.
 */
const marketHomeFor = (request: Request, store: Store): string | null => {
  if (store.countryMarkets === null || automated.test(request.headers.get('user-agent') ?? '')) return null
  const picked = /(?:^|;\s*)df-market=(\/[^;\s]*)/.exec(request.headers.get('cookie') ?? '')?.[1]
  if (picked === '/') return null
  const remembered = store.marketPrefixes.find((p) => picked === `/${p}/`)
  const country = request.cf && 'country' in request.cf ? String(request.cf.country) : ''
  const prefix = remembered ?? (Object.hasOwn(store.countryMarkets, country) ? store.countryMarkets[country] : undefined)
  return prefix && store.marketPrefixes.includes(prefix) ? `/${prefix}/` : null
}

/** `/uk/products/x/` on a store with a UK market at `uk` is the build's `/products/x/`; the page itself picks the market (ARCHITECTURE §3.1). */
const marketPathOf = (url: URL, store: Store): { market: string; inBuild: URL } => {
  const [, prefix, rest] = /^\/([a-z0-9][a-z0-9-]{0,19})(\/.*)?$/.exec(url.pathname) ?? []
  if (!prefix || !store.marketPrefixes.includes(prefix)) return { market: '', inBuild: url }
  const inBuild = new URL(url)
  inBuild.pathname = rest ?? '/'
  return { market: `/${prefix}`, inBuild }
}
