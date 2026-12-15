import { describe, expect, it } from 'vitest'
import { hashSource, inlineHashes, pageHeaders, storeCsp, studioCsp, type StoreCsp } from './csp'

const store: StoreCsp = { assetOrigin: 'https://assets.webpreview.store', mediaOrigins: ['https://media.dripfunnel.ai'], analytics: ['ga4', 'meta'], payments: ['stripe'] }
const none = { scripts: [], styles: [] }

const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `))

describe('storeCsp', () => {
  it('allows only the build, the store’s media and the hosts of what the store set up', () => {
    const csp = storeCsp(store, { scripts: ["'sha256-abc='"], styles: [] })
    expect(directive(csp, 'default-src')).toBe("default-src 'none'")
    expect(directive(csp, 'script-src')).toBe("script-src 'self' https://assets.webpreview.store 'sha256-abc=' https://www.googletagmanager.com https://connect.facebook.net https://js.stripe.com")
    expect(directive(csp, 'connect-src')).toContain("connect-src 'self' https://*.google-analytics.com")
    expect(directive(csp, 'img-src')).toBe("img-src 'self' https://assets.webpreview.store https://media.dripfunnel.ai https://*.google-analytics.com https://www.googletagmanager.com https://www.facebook.com")
    expect(directive(csp, 'frame-src')).toBe('frame-src https://js.stripe.com https://hooks.stripe.com')
    expect(directive(csp, 'form-action')).toBe("form-action 'self' https://hooks.stripe.com")
    expect(directive(csp, 'require-trusted-types-for')).toBe("require-trusted-types-for 'script'")
    expect(directive(csp, 'trusted-types')).toBe('trusted-types df-core default goog#html')
  })

  it('names no analytics or payment host a store hasn’t set up, and no goog#html without Google', () => {
    const csp = storeCsp({ ...store, analytics: ['meta'], payments: [] }, none)
    expect(csp).not.toContain('google')
    expect(csp).not.toContain('stripe')
    expect(directive(csp, 'frame-src')).toBe("frame-src 'none'")
    expect(directive(csp, 'trusted-types')).toBe('trusted-types df-core default')
  })

  it('lets a store with Shiprocket Checkout load its script and styles and frame its window, live and test', () => {
    const fastrr = 'https://checkout-ui.shiprocket.com'
    const csp = storeCsp({ ...store, analytics: [], payments: ['fastrr'] }, { scripts: [], styles: ["'sha256-def='"] })
    expect(directive(csp, 'script-src')).toBe(`script-src 'self' https://assets.webpreview.store ${fastrr}`)
    expect(directive(csp, 'style-src')).toBe(`style-src 'self' https://assets.webpreview.store 'sha256-def=' ${fastrr}`)
    expect(directive(csp, 'frame-src')).toBe(`frame-src ${fastrr}`)
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self'")
    expect(storeCsp(store, none)).not.toContain('shiprocket')
  })

  it('lets the checkout and account pages frame Pin on map, and changes nothing else on any page', () => {
    const hashes = { scripts: ["'sha256-abc='"], styles: ["'sha256-def='"] }
    const pinned = { ...store, mapsFrameOrigin: 'https://hooks.dripfunnel.ai' }
    const plain = storeCsp(store, hashes, 'checkout/index.html')
    expect(plain).toBe(storeCsp(store, hashes))
    expect(storeCsp(pinned, hashes, 'cart/index.html')).toBe(storeCsp(store, hashes, 'cart/index.html'))
    for (const page of ['checkout/index.html', 'account/addresses/index.html']) {
      const csp = storeCsp(pinned, hashes, page)
      expect(directive(csp, 'frame-src')).toBe('frame-src https://js.stripe.com https://hooks.stripe.com https://hooks.dripfunnel.ai')
      expect(csp.replace(' https://hooks.dripfunnel.ai', '')).toBe(plain)
      expect(csp).not.toContain('unsafe')
      expect(directive(csp, 'require-trusted-types-for')).toBe("require-trusted-types-for 'script'")
    }
    expect(() => storeCsp({ ...store, mapsFrameOrigin: 'http://hooks.dripfunnel.ai' }, hashes)).toThrow()
  })

  it('is built from hashes only: the same build gives the same header, with no nonce', () => {
    const first = storeCsp(store, { scripts: ["'sha256-abc='"], styles: ["'sha256-def='"] })
    expect(storeCsp(store, { scripts: ["'sha256-abc='"], styles: ["'sha256-def='"] })).toBe(first)
    expect(first).not.toMatch(/nonce|unsafe-inline|unsafe-eval|\*;|\s\*\s/)
  })

  it('lets only the store’s portal frame it, and no page at all without one', () => {
    expect(directive(storeCsp(store, none), 'frame-ancestors')).toBe("frame-ancestors 'none'")
    expect(directive(storeCsp({ ...store, portalOrigin: 'https://shop.partner.com' }, none), 'frame-ancestors')).toBe('frame-ancestors https://shop.partner.com')
    expect(() => storeCsp({ ...store, portalOrigin: 'https://shop.partner.com/app' }, none)).toThrow()
    expect(() => storeCsp({ ...store, portalOrigin: 'http://shop.partner.com' }, none)).toThrow()
  })

  it('refuses an origin with a path, plain http, or an unknown provider', () => {
    expect(() => storeCsp({ ...store, assetOrigin: 'https://assets.example.com/x' }, none)).toThrow()
    expect(() => storeCsp({ ...store, mediaOrigins: ['http://media.example.com'] }, none)).toThrow()
    expect(() => storeCsp({ ...store, analytics: ['hotjar' as 'ga4'] }, none)).toThrow()
  })
})

describe('studioCsp', () => {
  it('is its own origin, the platform’s media and nothing else, framed only by the portal', () => {
    expect(studioCsp({ mediaOrigin: 'https://media.dripfunnel.ai', portalOrigin: 'https://shop.partner.com' }, { styles: ["'sha256-s='"] })).toBe(
      [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self' 'sha256-s=' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "connect-src 'self'",
        "img-src 'self' https://media.dripfunnel.ai",
        "media-src 'self' https://media.dripfunnel.ai",
        "form-action 'none'",
        "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "manifest-src 'none'",
        "worker-src 'none'",
        'frame-ancestors https://shop.partner.com',
        "require-trusted-types-for 'script'",
        'trusted-types df-core default',
      ].join('; '),
    )
  })
})

describe('inlineHashes and pageHeaders', () => {
  it('hash each inline script and style exactly, and leave out scripts with a src', async () => {
    const html = '<style>p{color:red}</style><script>self.a=1</script><script src="/x.js"></script><script data-src="y">self.b=2</script><script type="application/json">{}</script>'
    expect(await inlineHashes(html)).toEqual({ scripts: [await hashSource('self.a=1'), await hashSource('self.b=2'), await hashSource('{}')], styles: [await hashSource('p{color:red}')] })
    expect(await hashSource('abc')).toBe("'sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0='")
  })

  it('give each page of a build its own header, for the edge Worker to send unchanged', async () => {
    const headers = await pageHeaders([{ path: 'index.html', html: '<script>self.a=1</script>' }, { path: 'cart/index.html', html: '' }], (h) => storeCsp(store, h))
    expect(Object.keys(headers)).toEqual(['index.html', 'cart/index.html'])
    expect(headers['index.html']?.['content-security-policy']).toContain(await hashSource('self.a=1'))
    expect(headers['cart/index.html']?.['content-security-policy']).not.toContain('sha256')
  })
})

describe('Google Fonts in the CSP (ARCHITECTURE §3.5, decided 2026-11-12)', () => {
  it('names no Google host for a store whose theme lists no font', () => {
    const csp = storeCsp({ ...store, analytics: [], payments: [] }, none)
    expect(csp).not.toContain('fonts.googleapis.com')
    expect(csp).not.toContain('fonts.gstatic.com')
  })

  it('lets the fonts’ stylesheet and files load on a live page whose theme lists one, and nothing else of Google', () => {
    const csp = storeCsp({ ...store, analytics: [], payments: [] }, none, '', true)
    expect(directive(csp, 'style-src')).toContain('https://fonts.googleapis.com')
    expect(directive(csp, 'font-src')).toContain('https://fonts.gstatic.com')
    expect(directive(csp, 'script-src')).not.toContain('google')
    expect(directive(csp, 'connect-src')).not.toContain('google')
  })
})
