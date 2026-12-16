import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyCodemods, coreUpgradeNotes, notesBetween, validateTheme } from '@shopevy/storefront-core/guard'
import { themeDir } from './test/themeDir'

// #1598: the 2.0.0 codemods turn each starting theme as it was before its loading skeletons into the one the template ships now.
const walk = (dir: string, rel = ''): string[] =>
  readdirSync(join(dir, rel)).flatMap((name) => {
    const path = rel ? `${rel}/${name}` : name
    return statSync(join(dir, path)).isDirectory() ? walk(dir, path) : [path]
  })
const codemods = notesBetween('1.0.0', '2.0.0', coreUpgradeNotes).flatMap((n) => n.codemods)
const laterCodemods = notesBetween('2.0.0', '3.0.0', coreUpgradeNotes).flatMap((n) => n.codemods)
const signInSkeleton = notesBetween('4.2.0', '4.3.0', coreUpgradeNotes).flatMap((n) => n.codemods)

/** The theme with `list` undone, last first. */
const undoing = (list: typeof codemods, theme: ReadonlyMap<string, string>) => {
  const files = new Map(theme)
  for (const c of [...list].reverse()) {
    if (c.kind !== 'replace') continue
    const globs = c.paths.map((g) => new RegExp(`^${g.replace(/\./g, '\\.').replace(/\*/g, '[^/]*')}$`))
    for (const [path, text] of files) {
      if (globs.some((g) => g.test(path)) && text.includes(c.replace)) files.set(path, text.replace(c.replace, c.find))
    }
  }
  return files
}
// #1698's cart offers came with no codemod, so stores made before it never get them.
const withoutCartOffers = (text: string) => text.replace(/^ *\{offers\.status === 'loading'[\s\S]*?\) : null\}\n(?= *<CodeField)/m, '')

// The themes as 2.0.0 left them: what a later release added (#1570, #1698, #2028) is undone first.
const shipped = (theme: string) =>
  undoing(
    [...laterCodemods, ...signInSkeleton],
    new Map(
      [...walk(themeDir(theme), 'src/theme'), ...walk(themeDir(theme), 'content')]
        .filter((path) => /\.(tsx|css|json)$/.test(path))
        .map((path) => [path, withoutCartOffers(readFileSync(themeDir(theme, path), 'utf8').replace(/\r\n/g, '\n'))] as const),
    ),
  )

/** The theme with every codemod undone, last first: what a store made before the skeletons holds. */
const undone = (theme: ReadonlyMap<string, string>) => undoing(codemods, theme)

describe.each(['baseline', 'beauty', 'classic', 'electronics', 'fashion', 'grocery', 'home', 'jewelry'])('the loading skeletons for a %s store made before core 2.0.0', (key) => {
  const now = shipped(key)
  const before = undone(now)

  it('has the skeletons taken out of the fixture, so the test means something', () => {
    for (const text of before.values()) expect(text).not.toMatch(/skeleton(Text|Short|Title|Photo|Cover|Dot|Button)|srOnly|shimmer/)
  })

  it('brings the shipped theme back exactly, and a second run changes nothing', () => {
    const once = applyCodemods(before, codemods)
    expect(once).toEqual(now)
    expect(applyCodemods(once, codemods)).toEqual(once)
  })
})

// #1890: a store that changed its last `@theme` token still gets the shimmer its new classes use.
describe.each(['baseline', 'beauty', 'electronics', 'fashion', 'grocery', 'home', 'jewelry'])('a %s store made before core 2.0.0 with its theme.css changed', (key) => {
  const css = 'src/theme/styles/theme.css'
  const before = undone(shipped(key))
  before.set(css, (before.get(css) ?? '').replace(/(\n {2}--[\w-]+: )[^;\n]+;\n\}\n/, '$1#ebe0c9;\n}\n'))
  const once = applyCodemods(before, codemods)

  it('has the last token changed, so the exact codemod misses', () => {
    expect(before.get(css)).toContain(': #ebe0c9;\n}\n')
  })

  it('adds the shimmer token and keyframes once, and a second run changes nothing', () => {
    const text = once.get(css) ?? ''
    expect(text.match(/--animate-shimmer:/g)).toHaveLength(1)
    expect(text.match(/@keyframes shimmer/g)).toHaveLength(1)
    expect(applyCodemods(once, codemods)).toEqual(once)
  })

  it('passes the validator once upgraded through 3.0.0 too', async () => {
    const upgraded = applyCodemods(once, laterCodemods)
    const files: { path: string; content: string; encoding?: 'base64' }[] = [...upgraded].map(([path, content]) => ({ path, content }))
    for (const path of walk(themeDir(key), '').filter((p) => !upgraded.has(p) && p !== 'template.json')) {
      const media = path.startsWith('src/theme/media/')
      files.push(media ? { path, content: readFileSync(themeDir(key, path), 'base64'), encoding: 'base64' } : { path, content: readFileSync(themeDir(key, path), 'utf8') })
    }
    const brand = { name: 'Northstar Linen', tagline: 'Linen clothes, made slowly', email: 'hello@northstar.example', phone: '+91 98450 22113', address: ['12 Residency Road', 'Bengaluru'], socialLinks: [] }
    expect((await validateTheme(files, { locales: ['en'], usedPaths: [], mediaIds: [], brand })).problems).toEqual([])
  }, 60_000)
})

// Market's cart, collection and product pages ship Classic's markup, so an existing Market store gets those skeletons too.
describe('a Market store upgraded to core 2.0.0', () => {
  const before = shipped('market')
  const after = applyCodemods(before, codemods)
  const changed = [...after.keys()].filter((path) => after.get(path) !== before.get(path))

  it('changes only the pages and styles that ship Classic markup', () => {
    expect(changed.sort()).toEqual(['src/theme/components/ProductCard.tsx', 'src/theme/components/interactive/CartView.tsx', 'src/theme/pages/CollectionPage.tsx', 'src/theme/pages/ProductPage.tsx', 'src/theme/styles/product.module.css', 'src/theme/styles/shop.module.css'])
  })

  it('styles every class the rewritten pages use from its CSS Modules', () => {
    for (const path of changed.filter((p) => p.endsWith('.tsx'))) {
      const code = after.get(path) ?? ''
      for (const [, name, module] of code.matchAll(/^import (\w+) from '[./]*\/?styles\/(\w+)\.module\.css'$/gm)) {
        const css = after.get(`src/theme/styles/${module}.module.css`) ?? ''
        for (const [, cls] of code.replace(/^import .*$/gm, '').matchAll(new RegExp(`(?<![\\w.'])${name}\\.(\\w+)`, 'g'))) expect(css, `${path}: ${name}.${cls}`).toMatch(new RegExp(`\\.${cls}\\b`))
      }
    }
  })

  it('passes the validator', async () => {
    const files = [...after].map(([path, content]) => ({ path, content }))
    const all = walk(themeDir('market'), '').filter((p) => !after.has(p) && p !== 'template.json' && !p.startsWith('src/theme/media/'))
    for (const path of all) files.push({ path, content: readFileSync(themeDir('market', path), 'utf8') })
    const brand = { name: 'Northstar Linen', tagline: 'Linen clothes, made slowly', email: 'hello@northstar.example', phone: '+91 98450 22113', address: ['12 Residency Road', 'Bengaluru'], socialLinks: [] }
    expect((await validateTheme(files, { locales: ['en'], usedPaths: [], mediaIds: [], brand })).problems).toEqual([])
  })
})
