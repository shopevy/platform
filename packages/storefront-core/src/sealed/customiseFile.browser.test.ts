import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { launchChrome, serve, type Site } from '../../test/browser'

vi.setConfig({ testTimeout: 30_000, hookTimeout: 120_000 })

// The customise window's uploaded-photo tiles, one with a long file name and one with a short one (#2100).
// `name` is where the text paints: its own extent unless the name clips it.
const tile = (name: string) =>
  `<li part="file"><svg part="file-icon" width="28" height="28"></svg><span part="file-name">${name}</span><button type="button" part="remove">✕</button></li>`

const page = `<!doctype html><html><head><style>body{margin:0;font:16px sans-serif}</style></head><body>
<script type="module">
import { defineSealed, rootOf, sealedRoot } from '/core/sealed/element'
import { customiseCss } from '/core/sealed/customiseStyles'
defineSealed()
const host = document.createElement('df-sealed')
host.dataset.dfSealed = 'customise'
document.body.append(host)
sealedRoot(host, 'customise', customiseCss).innerHTML = '<ul part="files">${tile('qa_k15_test_photo_with_a_long_name.webp')}${tile('me.jpg')}</ul>'
const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right } }
const [long, short] = [...rootOf(host).querySelectorAll('[part=file]')].map((li) => {
  const name = li.querySelector('[part=file-name]')
  const text = document.createRange()
  text.selectNodeContents(name)
  const style = getComputedStyle(name)
  return { tile: box(li), name: box(style.overflowX === 'visible' ? text : name), cut: name.scrollWidth > name.clientWidth, ellipsis: style.textOverflow }
})
window.results = { long, short }
</script></body></html>`

type Box = { left: number; right: number }
type Tile = { tile: Box; name: Box; cut: boolean; ellipsis: string }

let browser: Browser
let site: Site
let tab: Page

beforeAll(async () => {
  browser = await launchChrome()
  site = await serve((path) => (path === '/' ? { body: page } : undefined))
  tab = await browser.newPage({ viewport: { width: 375, height: 800 } })
  await tab.goto(site.origin)
  await tab.waitForFunction(() => 'results' in window)
})

afterAll(async () => {
  await browser.close()
  await site.close()
})

const results = () => tab.evaluate(() => (window as unknown as { results: { long: Tile; short: Tile } }).results)

describe('an uploaded photo’s file name in the customise window', () => {
  it('stays inside its tile and ends in "…" when it is too long', async () => {
    const { long } = await results()
    expect(long.name.left).toBeGreaterThanOrEqual(long.tile.left)
    expect(long.name.right).toBeLessThanOrEqual(long.tile.right)
    expect(long.cut).toBe(true)
    expect(long.ellipsis).toBe('ellipsis')
  })

  it('shows a short name whole', async () => {
    const { short } = await results()
    expect(short.cut).toBe(false)
  })
})
