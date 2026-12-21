import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { base64, jpeg, png, webp } from '../../../test/images'
import { validateTheme, type GuardContext, type ThemeFile } from '../index'
import { applyCodemods } from './apply'
import { notesBetween } from './notes'

// #1883: every version live stores run, upgraded through every codemod, still passes the validator. A release card keeps
// this list current and adds fixtures with scripts/release/upgrade-fixture.mjs (docs/code/ARCHITECTURE.md §5 "Releases").
const liveVersions = ['0.2.0', '0.13.0', '0.14.0', '2.0.0', '3.0.0', '3.3.0', '3.4.0', '3.5.0', '4.0.0', '4.1.0', '4.1.1']

vi.setConfig({ testTimeout: 120_000 })

const fixtures = fileURLToPath(new URL('../fixtures/upgrade-from/', import.meta.url))
const current = z.object({ version: z.string() }).parse(JSON.parse(readFileSync(fileURLToPath(new URL('../../../package.json', import.meta.url)), 'utf8'))).version

const fixtureSchema = z.strictObject({
  version: z.string(),
  themes: z.record(z.string(), z.strictObject({ files: z.record(z.string(), z.string()), media: z.array(z.string()) })),
})
const readFixture = (version: string) => fixtureSchema.parse(JSON.parse(brotliDecompressSync(readFileSync(`${fixtures}${version}.json.br`)).toString('utf8')))

// The validator reads an image's type and size only (media.ts), so each listed image is the smallest of its type.
const image = (path: string): ThemeFile => ({ path, content: base64(path.endsWith('.png') ? png() : /\.jpe?g$/.test(path) ? jpeg() : webp()), encoding: 'base64' })

const context: GuardContext = {
  locales: ['en'],
  usedPaths: [],
  mediaIds: [],
  brand: { name: 'Northstar Linen', tagline: 'Linen clothes, made slowly', email: 'hello@northstar.example', phone: '+91 98450 22113', address: ['12 Residency Road', 'Bengaluru'], socialLinks: [] },
}

describe('the starting themes of every version live stores run, upgraded to the current core', () => {
  it('has a fixture for each listed version, and none for a version off the list', () => {
    expect(readdirSync(fixtures).sort()).toEqual(liveVersions.map((v) => `${v}.json.br`).sort())
  })

  const cases = liveVersions.flatMap((version) => {
    const { themes } = readFixture(version)
    return Object.entries(themes).map(([theme, { files, media }]) => ({ version, theme, files, media }))
  })
  it.each(cases)('$theme from $version passes the validator', async ({ version, files, media }) => {
    const upgraded = applyCodemods(new Map(Object.entries(files)), notesBetween(version, current).flatMap((n) => n.codemods))
    const theme: ThemeFile[] = [...[...upgraded].map(([path, content]) => ({ path, content })), ...media.map(image)]
    const result = await validateTheme(theme, context)
    expect(result.problems.map((p) => `${p.file ?? ''}:${p.line ?? ''} ${p.rule} ${p.message}`)).toEqual([])
  })
})

describe('an order view of every live version, upgraded to 4.0.0, offers the invoice once and still passes the validator', () => {
  const orderView = 'src/theme/components/interactive/OrderView.tsx'
  const cases = liveVersions.flatMap((version) =>
    Object.entries(readFixture(version).themes)
      .filter(([, { files }]) => orderView in files)
      .map(([theme, { files, media }]) => ({ version, theme, files, media })),
  )

  it.each(cases)('$theme from $version', async ({ version, files, media }) => {
    const codemods = notesBetween(version, current).flatMap((n) => n.codemods)
    const once = applyCodemods(new Map(Object.entries(files)), codemods)
    expect((once.get(orderView) ?? '').split('{order.invoice ? (')).toHaveLength(2)
    expect((once.get('content/en/shop.json') ?? '').split('"invoice": "')).toHaveLength(2)
    // Only 4.0.0's are run twice: a store already on 3.x is upgraded through them alone.
    expect(applyCodemods(once, notesBetween('3.5.0', '4.0.0').flatMap((n) => n.codemods))).toEqual(once)
    const result = await validateTheme([...[...once].map(([path, content]) => ({ path, content })), ...media.map(image)], context)
    expect(result.problems.map((p) => `${p.file ?? ''}:${p.line ?? ''} ${p.rule} ${p.message}`)).toEqual([])
  })
})

describe('a cart view from before core 3.0.0, upgraded, names each line by its id (#1914)', () => {
  const cartView = 'src/theme/components/interactive/CartView.tsx'
  const named = ['key={line.lineId ?? line.versionId}', 'page.setQuantity(line.versionId, line.quantity - 1, line.lineId)', 'page.setQuantity(line.versionId, line.quantity + 1, line.lineId)', 'page.remove(line.versionId, line.lineId)']
  const byVersion = ['key={line.versionId}', 'page.setQuantity(line.versionId, line.quantity - 1)', 'page.setQuantity(line.versionId, line.quantity + 1)', 'page.remove(line.versionId)']
  const cases = liveVersions
    .filter((version) => notesBetween(version, '3.0.0').some((n) => n.version === '3.0.0'))
    .flatMap((version) => Object.entries(readFixture(version).themes).map(([theme, { files }]) => ({ version, theme, files })))

  it('covers every live version before 3.0.0', () => {
    expect([...new Set(cases.map((c) => c.version))]).toEqual(['0.2.0', '0.13.0', '0.14.0', '2.0.0'])
  })

  it.each(cases)('$theme from $version', ({ version, files }) => {
    const codemods = notesBetween(version, current).flatMap((n) => n.codemods)
    const once = applyCodemods(new Map(Object.entries(files)), codemods)
    const view = once.get(cartView) ?? ''
    for (const text of named) expect(view).toContain(text)
    for (const text of byVersion) expect(view).not.toContain(text)
    // The 4.0.0 entry repeats these four, so a second run must change nothing.
    expect(applyCodemods(once, codemods.filter((c) => c.kind === 'replace' && byVersion.includes(c.find))).get(cartView)).toBe(view)
  })
})

describe('a sign-in view of every live version, upgraded to 4.3.0, draws a skeleton while its ways load', () => {
  const view = 'src/theme/components/interactive/SignInView.tsx'
  const cases = liveVersions.flatMap((version) => Object.entries(readFixture(version).themes).filter(([, { files }]) => view in files).map(([theme, { files, media }]) => ({ version, theme, files, media })))

  it.each(cases)('$theme from $version', async ({ version, files, media }) => {
    const once = applyCodemods(new Map(Object.entries(files)), notesBetween(version, '4.3.0').flatMap((n) => n.codemods))
    expect((once.get(view) ?? '').split('<span className={shop.skeletonShort} />')).toHaveLength(2)
    expect(once.get('src/theme/components/styles/shop.tsx') ?? once.get('src/theme/styles/shop.module.css')).toContain('skeletonButton')
    expect(applyCodemods(once, notesBetween('4.2.0', '4.3.0').flatMap((n) => n.codemods))).toEqual(once)
    const result = await validateTheme([...[...once].map(([path, content]) => ({ path, content })), ...media.map(image)], context)
    expect(result.problems.map((p) => `${p.file ?? ''}:${p.line ?? ''} ${p.rule} ${p.message}`)).toEqual([])
  })
})

describe('a checkout of every live version, upgraded to 6.0.0, offers the saved address once (#2037)', () => {
  const view = 'src/theme/components/interactive/CheckoutView.tsx'
  const cases = liveVersions.flatMap((version) => Object.entries(readFixture(version).themes).filter(([, { files }]) => view in files).map(([theme, { files, media }]) => ({ version, theme, files, media })))

  it.each(cases)('$theme from $version', async ({ version, files, media }) => {
    const once = applyCodemods(new Map(Object.entries(files)), notesBetween(version, '6.0.0').flatMap((n) => n.codemods))
    for (const text of ['<SavedAddressChoice ', 'SavedAddressChoice, SubmitButton', 'addressDraft(start, ']) expect((once.get(view) ?? '').split(text)).toHaveLength(2)
    expect(once.get(view)).not.toContain('addressDraft(cart.shippingAddress')
    expect(applyCodemods(once, notesBetween('5.0.0', '6.0.0').flatMap((n) => n.codemods))).toEqual(once)
    const result = await validateTheme([...[...once].map(([path, content]) => ({ path, content })), ...media.map(image)], context)
    expect(result.problems.map((p) => `${p.file ?? ''}:${p.line ?? ''} ${p.rule} ${p.message}`)).toEqual([])
  })

  it('leaves a delivery address step the store changed as it is', () => {
    const own = "import { SubmitButton, TextField, addressDraft } from '@shopevy/storefront-core/theme'\nconst draft = addressDraft(cart.shippingAddress, 'GB')\n"
    expect(applyCodemods(new Map([[view, own]]), notesBetween('5.0.0', '6.0.0').flatMap((n) => n.codemods)).get(view)).toBe(own)
  })
})

describe('a product page of every live version, upgraded to 5.1.0, says when the market does not sell the product (#1990)', () => {
  const page = 'src/theme/pages/ProductPage.tsx'
  const words = 'content/en/shop.json'
  const cases = liveVersions.flatMap((version) => Object.entries(readFixture(version).themes).map(([theme, { files, media }]) => ({ version, theme, files, media })))

  it.each(cases)('$theme from $version', async ({ version, files, media }) => {
    const once = applyCodemods(new Map(Object.entries(files)), notesBetween(version, '5.1.0').flatMap((n) => n.codemods))
    expect((once.get(page) ?? '').split("{!page.soldHere ? t('shop.product.notSoldHere') : ")).toHaveLength(2)
    expect((once.get(words) ?? '').split('"notSoldHere": "Not available in your country"')).toHaveLength(2)
    expect(applyCodemods(once, notesBetween('5.0.0', '5.1.0').flatMap((n) => n.codemods))).toEqual(once)
    const result = await validateTheme([...[...once].map(([path, content]) => ({ path, content })), ...media.map(image)], context)
    expect(result.problems.map((p) => `${p.file ?? ''}:${p.line ?? ''} ${p.rule} ${p.message}`)).toEqual([])
  })
})

describe('a Search page of every live version, upgraded to 5.0.0, leaves the store one search box', () => {
  const page = 'src/theme/pages/SearchPage.tsx'
  const layout = 'src/theme/components/Layout.tsx'
  const cases = liveVersions.flatMap((version) => Object.entries(readFixture(version).themes).map(([theme, { files }]) => ({ version, theme, files })))

  it.each(cases)('$theme from $version', ({ version, files }) => {
    const once = applyCodemods(new Map(Object.entries(files)), notesBetween(version, '5.0.0').flatMap((n) => n.codemods))
    const inHeader = (once.get(layout) ?? '').includes('<SearchField')
    expect((once.get(page) ?? '').includes('SearchField')).toBe(!inHeader)
    expect(applyCodemods(once, notesBetween('4.3.0', '5.0.0').flatMap((n) => n.codemods))).toEqual(once)
  })

  it('keeps the import of a page whose own search box is written over several lines', () => {
    const own = "import { Link, SearchField, useCollections } from '@shopevy/storefront-core/theme'\n<SearchField\n  label=\"Find\"\n/>\n"
    const theme = new Map([[page, own], [layout, '<SearchField\n  value=""\n/>\n']])
    expect(applyCodemods(theme, notesBetween('4.3.0', '5.0.0').flatMap((n) => n.codemods)).get(page)).toBe(own)
  })
})

describe('a header of every live version, upgraded to 4.2.0, offers the market dropdown once', () => {
  const layout = 'src/theme/components/Layout.tsx'
  const cases = liveVersions.flatMap((version) => Object.entries(readFixture(version).themes).map(([theme, { files, media }]) => ({ version, theme, files, media })))

  it.each(cases)('$theme from $version', async ({ version, files, media }) => {
    const once = applyCodemods(new Map(Object.entries(files)), notesBetween(version, '4.2.0').flatMap((n) => n.codemods))
    for (const text of ['<MarketPicker className={styles.market} />', '<MarketPicker className={styles.marketMenu} />', 'MarketPicker, PoweredBy, PreviewBanner, ']) expect((once.get(layout) ?? '').split(text)).toHaveLength(2)
    expect(once.get('src/theme/components/styles/layout.tsx') ?? once.get('src/theme/styles/layout.module.css')).toContain('marketMenu')
    expect(applyCodemods(once, notesBetween('4.1.0', '4.2.0').flatMap((n) => n.codemods))).toEqual(once)
    const result = await validateTheme([...[...once].map(([path, content]) => ({ path, content })), ...media.map(image)], context)
    expect(result.problems.map((p) => `${p.file ?? ''}:${p.line ?? ''} ${p.rule} ${p.message}`)).toEqual([])
  })
})
