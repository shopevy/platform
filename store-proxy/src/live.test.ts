import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Deps } from './deps'
import { EdgeAnswerInvalid, parseLiveHost, type LiveHost } from './edge'
import { route } from './index'
import { lookupSeconds } from './live'
import { depsWith, fakeApi, fakeCache, fakeEdge, fakeSites, type Clock, type FakeApi, type FakeEdge } from './testSupport'

// Card #317: a storefront host's live site (storefront LIVE-SHOP.md §5).

const storeA = '00000000-0000-4000-8000-00000000000a'
const storeB = '00000000-0000-4000-8000-00000000000b'
const partner = '00000000-0000-4000-8000-0000000000aa'
const build1 = '00000000-0000-4000-8000-000000000001'
const build2 = '00000000-0000-4000-8000-000000000002'
const buildB = '00000000-0000-4000-8000-0000000000b1'
const hostA = 'a.shops.acme.example'
const hostB = 'www.b-shop.example'
const folder = (store: string, build: string) => `stores/${store}/builds/${build}/`
const store = (storeId: string, buildId: string | null, state: 'open' | 'suspended' | 'offline' = 'open', name = 'Shop', primaryHost: string | null = null, temporary = false, marketPrefixes: string[] = [], countryMarkets: Record<string, string> | null = {}): LiveHost => ({ kind: 'store', storeId, partnerId: partner, buildId, state, name, language: 'en', indexNowKey: storeId.replace(/-/g, ''), primaryHost, temporary, marketPrefixes, countryMarkets })

const objects = {
  [`${folder(storeA, build1)}index.html`]: { body: 'A one', contentType: 'text/html', cacheControl: 'no-cache', csp: "script-src 'sha256-x'" },
  [`${folder(storeA, build2)}index.html`]: { body: 'A two', contentType: 'text/html' },
  [`${folder(storeA, build1)}about/index.html`]: { body: 'A about', contentType: 'text/html' },
  [`${folder(storeA, build1)}feed.json`]: { body: '{}', contentType: 'application/json' },
  [`${folder(storeA, build1)}_edge.json`]: {
    body: JSON.stringify({ redirects: [{ from: '/products/old', to: '/products/new/' }, { from: '/away', to: '/\\evil.example' }, { from: '/away2', to: '//evil.example' }, { from: '/away3', to: '/%5Cevil.example' }, { from: '/away4', to: '/products/new/?ref=old' }], fallbacks: [{ prefix: '/products/', page: '/products/_/index.html' }], notFound: '/404.html' }),
  },
  [`${folder(storeA, build1)}products/_/index.html`]: { body: 'A product fallback', contentType: 'text/html' },
  [`${folder(storeA, build1)}404.html`]: { body: 'A not found', contentType: 'text/html' },
  [`${folder(storeB, buildB)}index.html`]: { body: 'B home', contentType: 'text/html' },
  [`${folder(storeB, buildB)}secret.html`]: { body: 'B only', contentType: 'text/html' },
}

let clock: Clock
let edge: FakeEdge
let api: FakeApi
let cache: ReturnType<typeof fakeCache>
let sites: ReturnType<typeof fakeSites>
let deps: Deps
let settle: () => Promise<void>
const env = { API: { fetch: async () => new Response('api') } as unknown as Fetcher, OWN_ZONE: 'shopevy.com', PAGES_HOST: 'store.pages.dev', SHOP_DOMAIN: 'my-store.one' }

beforeEach(async () => {
  vi.unstubAllGlobals()
  clock = { at: 1_000_000 }
  edge = fakeEdge()
  api = fakeApi()
  edge.hosts.set(hostA, store(storeA, build1))
  edge.hosts.set(hostB, store(storeB, buildB))
  cache = fakeCache(clock)
  sites = fakeSites(objects)
  ;({ deps, settle } = await depsWith({ edge, api, sites: sites.sites, cache: cache.cache, clock }))
})

const get = async (href: string, init: RequestInit = {}) => {
  const response = await route(new Request(href, init), env, deps)
  await settle()
  return response
}
const text = async (href: string) => (await get(href)).text()

describe('the live site', () => {
  it('serves the live build’s file from R2 with the build’s headers, then from the cache', async () => {
    const first = await get(`https://${hostA}/`)
    expect(first.status).toBe(200)
    expect(await first.text()).toBe('A one')
    expect(first.headers.get('content-security-policy')).toBe("script-src 'sha256-x'")
    expect(first.headers.get('cache-control')).toBe('no-cache')
    const asked = sites.asked.length
    const second = await get(`https://${hostA}/`)
    expect(await second.text()).toBe('A one')
    expect(second.headers.get('cache-control')).toBe('no-cache')
    expect([first.headers.get('x-df-build'), second.headers.get('x-df-build')]).toEqual([build1, build1])
    expect(sites.asked.length).toBe(asked)
    expect(await text(`https://${hostA}/about/`)).toBe('A about')
    expect(await text(`https://${hostA}/about`)).toBe('A about')
    // Any answer on a store's host is marked as the edge's, a 404 or a 301 too, so the checks can tell it from a proxy's.
    expect((await get(`https://${hostA}/nowhere/`)).headers.get('x-df-build')).toBe(build1)
    expect((await get(`https://${hostA}/products/old`)).headers.get('x-df-build')).toBe(build1)
  })

  it('caches the lookup for at most a minute, under the store’s, host’s and partner’s tags, and asks the API on a miss', async () => {
    await get(`https://${hostA}/`)
    await get(`https://${hostA}/about/`)
    expect(edge.calls.filter((c) => c === `liveHost ${hostA}`)).toHaveLength(1)
    clock.at += lookupSeconds * 1000 + 1
    await get(`https://${hostA}/`)
    expect(edge.calls.filter((c) => c === `liveHost ${hostA}`)).toHaveLength(2)
  })

  it('switches atomically: within the minute the old build, after it (or a purge) the new one, never a mix', async () => {
    expect(await text(`https://${hostA}/`)).toBe('A one')
    edge.hosts.set(hostA, store(storeA, build2))
    expect(await text(`https://${hostA}/`)).toBe('A one')
    clock.at += lookupSeconds * 1000 + 1
    expect(await text(`https://${hostA}/`)).toBe('A two')
    // Go back is the same pointer move, with no build: the purge shows it at once where it reaches.
    edge.hosts.set(hostA, store(storeA, build1))
    cache.purgeTag(`df-store-${storeA}`)
    expect(await text(`https://${hostA}/`)).toBe('A one')
  })

  it('never serves one store’s files on another’s host, and no path names another folder', async () => {
    expect(await text(`https://${hostB}/`)).toBe('B home')
    expect(await text(`https://${hostA}/`)).toBe('A one')
    expect((await get(`https://${hostA}/secret.html`)).status).toBe(404)
    for (const path of ['/..%2f..%2f' + storeB + '%2fbuilds%2f' + buildB + '%2fsecret.html', '/%2e%2e/%2e%2e/secret.html', '/a%5c..%5csecret.html', '/a%00.html']) expect((await get(`https://${hostA}${path}`)).status, path).toBe(404)
    expect(sites.asked.filter((k) => k.includes(storeB) && !k.startsWith(folder(storeB, buildB)))).toEqual([])
    expect(sites.asked.filter((k) => k.startsWith(`stores/${storeB}`) && !k.startsWith(folder(storeB, buildB)))).toEqual([])
    expect(cache.keys().filter((k) => k.startsWith(`https://${hostA}/`)).every((k) => !k.includes(storeB))).toBe(true)
  })

  it('serves a suspended store the degraded page, an offline one nothing, and a store not yet published nothing', async () => {
    edge.hosts.set('s.shops.acme.example', store(storeA, build1, 'suspended', '<Bad & Co>'))
    const degraded = await get('https://s.shops.acme.example/')
    expect(degraded.status).toBe(503)
    const html = await degraded.text()
    expect(html).toContain('&#60;Bad &#38; Co&#62;')
    expect(html).toContain('contact the shop')
    expect(html).not.toMatch(/dripfunnel/i)
    edge.hosts.set('o.shops.acme.example', store(storeA, build1, 'offline'))
    expect((await get('https://o.shops.acme.example/')).status).toBe(404)
    edge.hosts.set('n.shops.acme.example', store(storeA, null))
    expect((await get('https://n.shops.acme.example/')).status).toBe(404)
  })

  it('answers a removed or unknown product address with the build’s redirect, its fallback page or its 404', async () => {
    const moved = await get(`https://${hostA}/products/old`)
    expect([moved.status, moved.headers.get('location')]).toEqual([301, '/products/new/'])
    for (const away of ['/away', '/away2', '/away3', '/away4']) expect((await get(`https://${hostA}${away}`)).status, away).toBe(404)
    const fallback = await get(`https://${hostA}/products/brand-new/`)
    expect([fallback.status, await fallback.text()]).toEqual([200, 'A product fallback'])
    const missing = await get(`https://${hostA}/nowhere/`)
    expect([missing.status, await missing.text()]).toEqual([404, 'A not found'])
    expect((await get(`https://${hostB}/nowhere/`)).status).toBe(404)
  })

  it('serves the build under each saved market path, keeping the path on a redirect, and stops within the minute once removed (#1953)', async () => {
    edge.hosts.set(hostA, store(storeA, build1, 'open', 'Shop', null, false, ['uk', 'eu']))
    for (const path of ['/uk/', '/uk', '/eu/', '/uk/?q=1']) expect(await text(`https://${hostA}${path}`), path).toBe('A one')
    expect(await text(`https://${hostA}/uk/about/`)).toBe('A about')
    expect(await text(`https://${hostA}/eu/products/brand-new/`)).toBe('A product fallback')
    const moved = await get(`https://${hostA}/uk/products/old`)
    expect([moved.status, moved.headers.get('location')]).toEqual([301, '/uk/products/new/'])
    expect((await get(`https://${hostA}/uk/nowhere/`)).status).toBe(404)
    // Not a market's path: page not found, as before; nor is a market's path on another store's host.
    for (const path of ['/us/', '/ukx/', '/uk-/about/']) expect((await get(`https://${hostA}${path}`)).status, path).toBe(404)
    expect((await get(`https://${hostB}/uk/`)).status).toBe(404)
    edge.hosts.set(hostA, store(storeA, build1))
    expect(await text(`https://${hostA}/uk/`)).toBe('A one')
    clock.at += lookupSeconds * 1000 + 1
    expect((await get(`https://${hostA}/uk/`)).status).toBe(404)
    expect(await text(`https://${hostA}/about/`)).toBe('A about')
  })

  describe('the main address, by the shopper’s country (#2024)', () => {
    const visit = async (href: string, { country, cookie, agent = 'Mozilla/5.0', method = 'GET' }: { country?: string; cookie?: string; agent?: string; method?: string } = {}) => {
      const request = new Request(href, { method, headers: { 'user-agent': agent, ...(cookie === undefined ? {} : { cookie }) } })
      if (country !== undefined) Object.defineProperty(request, 'cf', { value: { country } })
      const response = await route(request, env, deps)
      await settle()
      return [response.status, response.headers.get('location')]
    }
    const home = `https://${hostA}/`
    const stays = [200, null]
    beforeEach(() => edge.hosts.set(hostA, store(storeA, build1, 'open', 'Shop', null, false, ['eu', 'uk'], { GB: 'uk', DE: 'eu' })))

    it('opens the market the country is in, keeping the query, in an answer no cache keeps', async () => {
      expect(await visit(home, { country: 'GB' })).toEqual([302, '/uk/'])
      expect(await visit(`${home}?utm_source=ad&gclid=1`, { country: 'DE' })).toEqual([302, '/eu/?utm_source=ad&gclid=1'])
      expect(await visit(home, { country: 'GB', method: 'HEAD' })).toEqual([302, '/uk/'])
      const request = new Request(home)
      Object.defineProperty(request, 'cf', { value: { country: 'GB' } })
      expect((await route(request, env, deps)).headers.get('cache-control')).toBe('private, no-store')
      // The redirect is never what the next shopper gets.
      expect(await visit(home, { country: 'IN' })).toEqual(stays)
    })

    it('stays for a country in no market with a path, and for an unknown one', async () => {
      for (const country of ['IN', 'T1', 'XX', '', 'constructor', undefined]) expect(await visit(home, country === undefined ? {} : { country }), country).toEqual(stays)
    })

    it('opens the market picked before over the country, and stays once the primary one was picked', async () => {
      expect(await visit(home, { country: 'GB', cookie: 'a=1; df-market=/eu/; b=2' })).toEqual([302, '/eu/'])
      expect(await visit(home, { country: 'IN', cookie: 'df-market=/uk/' })).toEqual([302, '/uk/'])
      expect(await visit(home, { country: 'GB', cookie: 'df-market=/' })).toEqual(stays)
    })

    it('goes by the country when the picked market is gone or the cookie is nonsense, never off the host', async () => {
      for (const value of ['/us/', '//evil.example/', '/uk/../x/', '/\\evil.example/', 'uk', '']) {
        expect(await visit(home, { country: 'GB', cookie: `df-market=${value}` }), value).toEqual([302, '/uk/'])
        expect(await visit(home, { country: 'IN', cookie: `df-market=${value}` }), value).toEqual(stays)
      }
      expect(await visit(home, { country: 'IN', cookie: 'xdf-market=/uk/' })).toEqual(stays)
    })

    it('leaves every other page as it is', async () => {
      expect(await visit(`https://${hostA}/about/`, { country: 'GB' })).toEqual(stays)
      expect(await visit(`https://${hostA}/uk/`, { country: 'DE', cookie: 'df-market=/eu/' })).toEqual(stays)
    })

    it('leaves crawlers, link previews and the check after a publish on the main address', async () => {
      for (const agent of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; bingbot/2.0)', 'facebookexternalhit/1.1', 'Shopevy-PostDeployCheck/1']) expect(await visit(home, { country: 'GB', agent }), agent).toEqual(stays)
    })

    it('stays, whatever was picked before, on a store whose live build has no market dropdown', async () => {
      edge.hosts.set(hostA, store(storeA, build1, 'open', 'Shop', null, false, ['uk'], null))
      expect(await visit(home, { country: 'GB' })).toEqual(stays)
      expect(await visit(home, { country: 'IN', cookie: 'df-market=/uk/' })).toEqual(stays)
    })

    it('opens no market on another store’s host, nor with a lookup that names no countries', async () => {
      expect(await visit(`https://${hostB}/`, { country: 'GB', cookie: 'df-market=/uk/' })).toEqual(stays)
      edge.hosts.set(hostA, { ...store(storeA, build1, 'open', 'Shop', null, false, ['uk']), countryMarkets: undefined } as unknown as LiveHost)
      expect(await visit(home, { country: 'GB' })).toEqual(stays)
    })
  })

  it('answers a renamed product’s old address with the store’s recorded 301, from its list cached like the lookup', async () => {
    edge.renamed.set(storeA, [
      { from: '/en-in/products/old-mug', to: '/en-in/products/blue-mug', everyLanguage: false },
      { from: '/about', to: '/elsewhere', everyLanguage: false },
      { from: '/our-story', to: '/about-us', everyLanguage: true },
    ])
    const moved = await get(`https://${hostA}/en-in/products/old-mug`)
    expect([moved.status, moved.headers.get('location')]).toEqual([301, '/en-in/products/blue-mug'])
    expect((await get(`https://${hostA}/en-in/products/old-mug/`)).headers.get('location')).toBe('/en-in/products/blue-mug')
    // One recorded for every language answers under each language's prefix too, keeping it.
    expect((await get(`https://${hostA}/hi-in/our-story`)).headers.get('location')).toBe('/hi-in/about-us')
    // Unknown addresses of any shape are answered from the same cached list: distinct paths never reach the API or the database.
    for (let n = 0; n < 20; n++) await get(`https://${hostA}/${n % 2 ? 'products/unknown' : 'x'}-${n}`)
    expect(edge.calls.filter((c) => c.startsWith('redirects '))).toEqual([`redirects ${storeA}`])
    // Store B's host asks only for store B's list, which recorded nothing there.
    expect((await get(`https://${hostB}/en-in/products/old-mug`)).status).toBe(404)
    expect(edge.calls.filter((c) => c.startsWith('redirects '))).toEqual([`redirects ${storeA}`, `redirects ${storeB}`])
    // A file of the live build always wins.
    expect(await text(`https://${hostA}/about`)).toBe('A about')
  })

  it('serves the store’s own IndexNow key at its key file, and no other store’s', async () => {
    const key = storeA.replace(/-/g, '')
    const file = await get(`https://${hostA}/${key}.txt`)
    expect([file.status, await file.text()]).toEqual([200, key])
    expect((await get(`https://${hostB}/${key}.txt`)).status).toBe(404)
  })

  it('refuses a recorded redirect that would leave the store’s host, caching nothing', async () => {
    edge.renamed.set(storeA, [{ from: '/en-in/products/x', to: '//evil.example/', everyLanguage: false }])
    expect((await get(`https://${hostA}/en-in/products/x`)).status).toBe(503)
    expect(cache.keys().filter((k) => k.includes('/__df/redirects/'))).toEqual([])
  })

  it('sends /shop-api/* and /delivery-api/* to the API’s default fetch, keeping the caller’s host, and never through the unplaced StorefrontEdge (#1292)', async () => {
    await get(`https://${hostA}/shop-api/graphql`, { method: 'POST', body: '{}' })
    await get(`https://${hostA}/delivery-api/`, { method: 'POST', body: '{}' })
    expect(api.forwarded.map((r) => r.url)).toEqual([`https://${hostA}/shop-api/graphql`, `https://${hostA}/delivery-api/`])
    expect(edge.forwarded).toEqual([])
  })

  it('sends the store’s agent surface to the API: its MCP server, OAuth, UCP profile and feeds, and nothing next to them', async () => {
    for (const path of ['/mcp', '/mcp/account', '/oauth/token', '/oauth/revoke', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/ucp', '/feeds/google.xml']) {
      await get(`https://${hostA}${path}`, { method: 'POST', body: '{}' })
    }
    expect(api.forwarded.map((r) => new URL(r.url).pathname)).toEqual(['/mcp', '/mcp/account', '/oauth/token', '/oauth/revoke', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/ucp', '/feeds/google.xml'])
    await get(`https://${hostA}/mcpx`)
    // A store's own page under the same name stays the store's.
    await get(`https://${hostA}/feeds/`)
    await get(`https://${hostA}/feeds/news`)
    await get(`https://${hostA}/.well-known/security.txt`)
    expect(api.forwarded).toHaveLength(8)
  })

  it('sends the delivery app download to the API, and nothing else under /app', async () => {
    await get(`https://${hostA}/app/delivery.apk`)
    await get(`https://${hostA}/app/other.apk`)
    expect(api.forwarded.map((r) => r.url)).toEqual([`https://${hostA}/app/delivery.apk`])
    expect(edge.forwarded).toEqual([])
  })

  it('keeps a portal host’s routing when no store holds the host', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (r: Request) => (seen.push(r.url), new Response('pages')))
    expect(await (await route(new Request('https://portal.partner.example/api/'), env, deps)).text()).toBe('api')
    await route(new Request('https://portal.partner.example/dashboard'), env, deps)
    expect(seen).toEqual(['https://store.pages.dev/dashboard'])
  })

  it('answers 503 and caches nothing when the API can’t be asked', async () => {
    edge.liveHost = async () => {
      throw new Error('down')
    }
    expect((await get(`https://${hostA}/`)).status).toBe(503)
    expect(cache.keys()).toEqual([])
  })

  it('refuses writes to the built files', async () => {
    expect((await get(`https://${hostA}/`, { method: 'POST' })).status).toBe(405)
  })
  it('redirects every other address of the store to its primary one, keeping the path and query, but never /shop-api or /delivery-api (#471, #839)', async () => {
    const own = 'www.a-shop.example'
    edge.hosts.set(hostA, store(storeA, build1, 'open', 'Shop', own))
    edge.hosts.set(own, store(storeA, build1, 'open', 'Shop', own))
    const moved = await get(`https://${hostA}/about/?ref=ad`)
    expect([moved.status, moved.headers.get('location'), moved.headers.get('x-df-build')]).toEqual([301, `https://${own}/about/?ref=ad`, build1])
    expect(await text(`https://${own}/about/`)).toBe('A about')
    await get(`https://${hostA}/shop-api/graphql`, { method: 'POST', body: '{}' })
    await get(`https://${hostA}/delivery-api/`, { method: 'POST', body: '{}' })
    expect(api.forwarded.map((r) => r.url)).toEqual([`https://${hostA}/shop-api/graphql`, `https://${hostA}/delivery-api/`])
  })

  it('redirects a domain the plan paused to the primary address for now only, with a 302 (#1843)', async () => {
    const paused = 'www.a-shop.example'
    edge.hosts.set(paused, store(storeA, build1, 'open', 'Shop', hostA, true))
    const moved = await get(`https://${paused}/about/?ref=ad`)
    expect([moved.status, moved.headers.get('location')]).toEqual([302, `https://${hostA}/about/?ref=ad`])
  })

  it('takes a lookup with no primary address as no redirect, and refuses one that isn’t a plain host', () => {
    const answer = { kind: 'store', storeId: storeA, partnerId: partner, buildId: null, state: 'open', name: 'A', language: 'en', indexNowKey: 'a'.repeat(32) }
    expect(parseLiveHost(answer)).toMatchObject({ primaryHost: null, temporary: false })
    expect(parseLiveHost({ ...answer, temporary: true })).toMatchObject({ temporary: true })
    expect(() => parseLiveHost({ ...answer, temporary: 'yes' })).toThrow(EdgeAnswerInvalid)
    expect(parseLiveHost({ ...answer, primaryHost: 'www.a-shop.example' })).toMatchObject({ primaryHost: 'www.a-shop.example' })
    for (const bad of ['evil.example/x', 'evil.example@x', 'EVIL.example', '', 7]) expect(() => parseLiveHost({ ...answer, primaryHost: bad })).toThrow(EdgeAnswerInvalid)
  })

  it('takes a lookup with no market paths as none, and refuses one that isn’t a plain path name', () => {
    const answer = { kind: 'store', storeId: storeA, partnerId: partner, buildId: null, state: 'open', name: 'A', language: 'en', indexNowKey: 'a'.repeat(32) }
    expect(parseLiveHost(answer)).toMatchObject({ marketPrefixes: [] })
    expect(parseLiveHost({ ...answer, marketPrefixes: ['uk', 'eu-west'] })).toMatchObject({ marketPrefixes: ['uk', 'eu-west'] })
    for (const bad of [['UK'], ['u/k'], ['..'], [''], 'uk', [7]]) expect(() => parseLiveHost({ ...answer, marketPrefixes: bad })).toThrow(EdgeAnswerInvalid)
    expect(parseLiveHost(answer)).toMatchObject({ countryMarkets: null })
    expect(parseLiveHost({ ...answer, countryMarkets: null })).toMatchObject({ countryMarkets: null })
    for (const bad of [{ gb: 'uk' }, { GB: '//x' }, { GB: 7 }, ['uk'], 'GB']) expect(() => parseLiveHost({ ...answer, countryMarkets: bad })).toThrow(EdgeAnswerInvalid)
  })
})
