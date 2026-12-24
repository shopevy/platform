import { afterEach, describe, expect, it, vi } from 'vitest'
import { configProblem, isDevHost, previewKeyOf, route } from './index'

const seen: string[] = []
const api = { fetch: async (r: Request) => (seen.push(`api ${r.url}`), new Response('api')) } as unknown as Fetcher
const env = { API: api, OWN_ZONE: 'shopevy.com', PAGES_HOST: 'store.pages.dev' }

afterEach(() => {
  seen.length = 0
  vi.unstubAllGlobals()
})

const stubFetch = () => vi.stubGlobal('fetch', async (r: Request) => (seen.push(`net ${r.url}`), new Response('net')))

describe('store proxy', () => {
  it('sends a partner host /api/* to the API through the binding', async () => {
    stubFetch()
    await route(new Request('https://portal.example.com/api/graphql'), env, null)
    expect(seen).toEqual(['api https://portal.example.com/api/graphql'])
  })

  it('sends the rest of a partner host to Pages under Pages\' own name', async () => {
    stubFetch()
    await route(new Request('https://portal.example.com/dashboard?x=1'), env, null)
    expect(seen).toEqual(['net https://store.pages.dev/dashboard?x=1'])
  })

  it('passes our own hosts through untouched', async () => {
    stubFetch()
    await route(new Request('https://admin-dev.shopevy.com/api/health'), env, null)
    await route(new Request('https://shopevy.com/'), env, null)
    expect(seen).toEqual(['net https://admin-dev.shopevy.com/api/health', 'net https://shopevy.com/'])
  })

  it('does not treat a lookalike host as ours', async () => {
    stubFetch()
    await route(new Request('https://evilshopevy.com/'), env, null)
    expect(seen).toEqual(['net https://store.pages.dev/'])
  })

  describe('production on shopevy.com (#2140)', () => {
    const devProxy = { fetch: async (r: Request) => (seen.push(`dev ${r.url}`), new Response('dev')) } as unknown as Fetcher
    const prod = { ...env, OWN_ZONE: 'shopevy.com,dripfunnel.ai', OWN_ZONE_PORTALS: 'mystore.shopevy.com', DEV_PROXY: devProxy }

    it('serves mystore.shopevy.com as a portal host, and passes every other host of its zones through', async () => {
      stubFetch()
      await route(new Request('https://mystore.shopevy.com/api/graphql'), prod, null)
      await route(new Request('https://mystore.shopevy.com/sign-in'), prod, null)
      await route(new Request('https://admin.dripfunnel.ai/partners'), prod, null)
      await route(new Request('https://store-dev.shopevy.com/'), prod, null)
      expect(seen).toEqual(['api https://mystore.shopevy.com/api/graphql', 'net https://store.pages.dev/sign-in', 'net https://admin.dripfunnel.ai/partners', 'net https://store-dev.shopevy.com/'])
    })

    it('hands a host outside its zones whose first label ends in -dev to dev’s proxy, untouched', async () => {
      stubFetch()
      await route(new Request('https://kshitijshop-dev.gauravkunal.com/api/graphql'), prod, null)
      await route(new Request('https://kshitijshop.gauravkunal.com/api/graphql'), prod, null)
      await route(new Request('https://www.shop-dev.example.com/'), prod, null)
      expect(seen).toEqual(['dev https://kshitijshop-dev.gauravkunal.com/api/graphql', 'api https://kshitijshop.gauravkunal.com/api/graphql', 'net https://store.pages.dev/'])
    })

    it('forwards nothing without DEV_PROXY, as on dev', async () => {
      stubFetch()
      await route(new Request('https://kshitijshop-dev.gauravkunal.com/api/graphql'), { ...env, OWN_ZONE_PORTALS: 'mystore.shopevy.com' }, null)
      expect(seen).toEqual(['api https://kshitijshop-dev.gauravkunal.com/api/graphql'])
      expect(isDevHost('a-dev.example.com')).toBe(true)
      expect(isDevHost('a.b-dev.example.com')).toBe(false)
    })

    it('checks its zones and portals: each a domain, each portal inside a zone and not a zone itself', () => {
      expect(configProblem(prod)).toBeNull()
      expect(configProblem({ ...prod, OWN_ZONE: 'shopevy.com,' })).toBeNull()
      expect(configProblem({ ...prod, OWN_ZONE: ',' })).toBe('OWN_ZONE')
      expect(configProblem({ ...prod, OWN_ZONE: 'shopevy.com,not a zone' })).toBe('OWN_ZONE')
      expect(configProblem({ ...prod, OWN_ZONE_PORTALS: 'portal.partner.com' })).toBe('OWN_ZONE_PORTALS')
      expect(configProblem({ ...prod, OWN_ZONE_PORTALS: 'shopevy.com' })).toBe('OWN_ZONE_PORTALS')
      expect(configProblem({ ...prod, SHOP_DOMAIN: 'shops.dripfunnel.ai' })).toBe('SHOP_DOMAIN')
    })
  })

  it('checks its configuration: a preview domain apart from our zone, a 32-byte key, and the edge with its bucket', () => {
    const fine = { ...env, SHOP_DOMAIN: 'my-store.one', PREVIEW_SESSION_KEY: `${'A'.repeat(43)}=` }
    expect(configProblem(fine)).toBeNull()
    expect(configProblem({ ...fine, SHOP_DOMAIN: 'preview.shopevy.com' })).toBe('SHOP_DOMAIN')
    expect(configProblem({ ...fine, PREVIEW_SESSION_KEY: 'short' })).toBe('PREVIEW_SESSION_KEY')
    expect(configProblem({ ...fine, SITES: {} as R2Bucket })).toBe('EDGE')
  })

  it('takes a preview key only from one label of the preview domain', () => {
    expect(previewKeyOf('acme-preview.my-store.one', 'my-store.one')).toBe('acme')
    expect(previewKeyOf('x.acme-preview.my-store.one', 'my-store.one')).toBeNull()
    expect(previewKeyOf('acme-preview.my-store.one.evil.example', 'my-store.one')).toBeNull()
    expect(previewKeyOf('acme-preview.my-store.one', undefined)).toBeNull()
    expect(previewKeyOf('acme.my-store.one', 'my-store.one')).toBeNull()
    expect(previewKeyOf('-preview.my-store.one', 'my-store.one')).toBeNull()
  })

  it('reads dev’s preview hosts, and only those, with SHOP_LABEL_SUFFIX (#2139)', () => {
    expect(previewKeyOf('acme-preview-dev.my-store.one', 'my-store.one', '-dev')).toBe('acme')
    expect(previewKeyOf('acme-preview.my-store.one', 'my-store.one', '-dev')).toBeNull()
    expect(previewKeyOf('acme-preview-dev.my-store.one', 'my-store.one')).toBeNull()
  })

  it('refuses a malformed SHOP_LABEL_SUFFIX or NOINDEX', () => {
    const fine = { ...env, SHOP_DOMAIN: 'my-store.one', SHOP_LABEL_SUFFIX: '-dev', NOINDEX: '1' }
    expect(configProblem(fine)).toBeNull()
    expect(configProblem({ ...fine, SHOP_LABEL_SUFFIX: 'dev' })).toBe('SHOP_LABEL_SUFFIX')
    expect(configProblem({ ...fine, NOINDEX: 'yes' })).toBe('NOINDEX')
  })
})
