import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { catalogueSnapshotSchema } from '@shopevy/storefront-core/guard'
import { bundle, runtimeFolder } from '../gate/bundle'
import { fileFor, shopFixture } from '../publish/serve'
import { buildRuntime } from './build'

// #1953: a live page store-proxy serves under a market's own path (`/uk/`) opens in that market, its links staying under it.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

const baseline = fileURLToPath(new URL('../../../../templates/storefront/themes/baseline/', import.meta.url))
const chrome = [process.env['CHROME_PATH'], '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p): p is string => p !== undefined && existsSync(p))
if (!chrome && process.env['CI']) throw new Error('The market path test needs Chromium in CI; set CHROME_PATH.')

const origin = 'https://shop.northstar.example'
const store = { name: 'Northstar Linen', description: 'Linen clothes, made slowly.', language: 'en', mainLanguage: 'en', languages: ['en'], currency: 'INR', pricingCurrency: 'INR', currencies: [{ code: 'INR' }, { code: 'GBP' }], pricesIncludeTax: true, timeZone: 'Asia/Kolkata', contactEmail: 'hello@northstar.example', contactPhone: '+91 98450 22113', logo: null, address: { street: '12 Residency Road', city: 'Bengaluru', region: 'Karnataka', postal: '560025', country: 'IN' } }
const snapshot = catalogueSnapshotSchema.parse({
  version: 1,
  origin,
  store,
  poweredBy: null,
  guard: { locales: ['en'], usedPaths: [], mediaIds: [], brand: { name: 'Northstar Linen', tagline: 'Linen clothes', email: 'hello@northstar.example', phone: '+91 98450 22113', address: ['Bengaluru'], socialLinks: [] } },
  csp: { assetOrigin: null, mediaOrigins: [], analytics: [], payments: [] },
  posts: [],
  assetBase: null,
})

let root: string
let browser: Browser | null = null

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'market-test-'))
  await buildRuntime(join(root, 'runtime'))
  const built = await bundle(baseline, join(root, 'site'))
  if (!built.ok) throw new Error(JSON.stringify(built.problems))
  if (chrome) browser = await chromium.launch({ executablePath: chrome, headless: true })
})

afterAll(async () => {
  await browser?.close()
  rmSync(root, { recursive: true, force: true })
})

/** Opens `address`, served the built page for `path` as store-proxy would, and answers the Shop API in the market the page names. */
const open = async (b: Browser, address: string, path: string) => {
  const context = await b.newContext()
  const markets: (string | null)[] = []
  const live = JSON.stringify({ route: 'home', custom: null, path, store: snapshot.store, poweredBy: null })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort('blockedbyclient')
    if (url.pathname === '/shop-api') {
      const market = (await route.request().headerValue('x-shop-market')) ?? null
      markets.push(market)
      const body = route.request().postData() ?? ''
      const inUk = market === 'uk' && /^\s*query Store\b/.test((JSON.parse(body) as { query: string }).query)
      const answer = inUk ? { data: { store: { ...snapshot.store, currency: 'GBP', language: 'en-GB' } } } : shopFixture(snapshot, [])(body)
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
    }
    const found = url.pathname.startsWith(`/${runtimeFolder}`) ? await fileFor([join(root, 'runtime')], url.pathname.slice(runtimeFolder.length + 1)) : await fileFor([join(root, 'site')], url.pathname)
    const file = found ?? (/\.[a-z]+$/.test(url.pathname) ? null : await fileFor([join(root, 'site')], '/index.html'))
    if (!file) return route.fulfill({ status: 404 })
    if (file.rel.endsWith('.html')) return route.fulfill({ status: 200, contentType: 'text/html', body: Buffer.from(file.bytes).toString('utf8').replace(/<body[^>]*>/, (m) => `${m}<script id="df-page" type="application/json">${live}</script>`) })
    return route.fulfill({ status: 200, body: file.bytes, contentType: file.rel.endsWith('.css') ? 'text/css' : file.rel.endsWith('.js') ? 'text/javascript' : 'text/html' })
  })
  const page = await context.newPage()
  await page.goto(`${origin}${address}`)
  await page.locator('main').waitFor()
  await page.waitForLoadState('networkidle')
  const hrefs = await page.locator('a[href^="/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''))
  await context.close()
  return { markets, hrefs }
}

describe.skipIf(!chrome)('a market’s own path', () => {
  it('opens the page in that market, asking the Shop API as it, with every store link under the path', async () => {
    if (!browser) throw new Error('no browser')
    const uk = await open(browser, '/uk/', '/')
    expect(uk.markets.length).toBeGreaterThan(0)
    expect(new Set(uk.markets)).toEqual(new Set(['uk']))
    expect(uk.hrefs.length).toBeGreaterThan(0)
    expect(uk.hrefs.filter((h) => !h.startsWith('/uk/'))).toEqual([])
  })

  it('asks for the sign-in ways together with the market’s settings, once, so the form does not wait for both in turn', async () => {
    if (!browser) throw new Error('no browser')
    const context = await browser.newContext()
    const events: string[] = []
    const live = JSON.stringify({ route: 'signIn', custom: null, path: '/sign-in/', store: snapshot.store, poweredBy: null })
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort('blockedbyclient')
      if (url.pathname === '/shop-api') {
        const body = route.request().postData() ?? ''
        const name = /^\s*query (\w+)/.exec((JSON.parse(body) as { query: string }).query)?.[1] ?? ''
        events.push(name)
        if (name === 'Store') {
          await new Promise((resolve) => setTimeout(resolve, 500))
          events.push('Store answered')
        }
        const answer = name === 'SignInOptions' ? { data: { signInOptions: { email: true, phone: false } } } : shopFixture(snapshot, [])(body)
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
      }
      const found = url.pathname.startsWith(`/${runtimeFolder}`) ? await fileFor([join(root, 'runtime')], url.pathname.slice(runtimeFolder.length + 1)) : await fileFor([join(root, 'site')], url.pathname)
      const file = found ?? (/\.[a-z]+$/.test(url.pathname) ? null : await fileFor([join(root, 'site')], '/index.html'))
      if (!file) return route.fulfill({ status: 404 })
      if (file.rel.endsWith('.html')) return route.fulfill({ status: 200, contentType: 'text/html', body: Buffer.from(file.bytes).toString('utf8').replace(/<body[^>]*>/, (m) => `${m}<script id="df-page" type="application/json">${live}</script>`) })
      return route.fulfill({ status: 200, body: file.bytes, contentType: file.rel.endsWith('.css') ? 'text/css' : file.rel.endsWith('.js') ? 'text/javascript' : 'text/html' })
    })
    const page = await context.newPage()
    await page.goto(`${origin}/uk/sign-in/`)
    await page.getByLabel('Password', { exact: true }).waitFor()
    await context.close()
    expect(events.indexOf('SignInOptions')).toBeGreaterThanOrEqual(0)
    expect(events.indexOf('SignInOptions')).toBeLessThan(events.indexOf('Store answered'))
    expect(events.filter((e) => e === 'SignInOptions')).toHaveLength(1)
  })

  it('leaves the main address as it is: no market asked, no path added', async () => {
    if (!browser) throw new Error('no browser')
    const main = await open(browser, '/', '/')
    expect(main.markets.filter((m) => m !== null)).toEqual([])
    expect(main.hrefs.length).toBeGreaterThan(0)
    expect(main.hrefs.filter((h) => h.startsWith('/uk/'))).toEqual([])
  })
})
