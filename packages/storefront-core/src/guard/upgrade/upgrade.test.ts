import { describe, expect, it } from 'vitest'
import { applyCodemods, baselineWithOwn, changesBetween, pinCore } from './apply'
import { codemodSchema, compareVersions, coreUpgradeNotes, notesBetween, upgradeNoteSchema, type Codemod, type UpgradeNote } from './notes'

const theme = new Map([
  ['src/theme/pages/HomePage.tsx', "import { Price } from '@shopevy/storefront-core/theme'\nexport const HomePage = () => <Price />\n"],
  ['src/theme/components/Card.tsx', "import { Price } from '@shopevy/storefront-core/theme'\n"],
  ['src/theme/styles/page.module.css', '.page { color: var(--ink); }\n'],
  ['content/en/pages.json', '{"home":{"title":"Hi"}}\n'],
])

const note = (version: string, extra: Partial<UpgradeNote> = {}): UpgradeNote => ({ version, kind: 'minor', security: false, notes: `Notes for ${version}`, codemods: [], ...extra })

describe('the release notes', () => {
  it('every entry core ships is in the documented shape, one per version', () => {
    for (const n of coreUpgradeNotes) expect(upgradeNoteSchema.parse(n)).toEqual(n)
    expect(new Set(coreUpgradeNotes.map((n) => n.version)).size).toBe(coreUpgradeNotes.length)
  })

  it('refuses a codemod that names a path outside the theme', () => {
    expect(codemodSchema.safeParse({ kind: 'rename', from: 'src/theme/pages/A.tsx', to: '.github/workflows/build.yml' }).success).toBe(false)
    expect(codemodSchema.safeParse({ kind: 'replace', paths: ['src/theme/**/*.tsx'], find: 'a', replace: 'b', run: 'rm' }).success).toBe(false)
  })

  it('takes the notes after the store’s version up to the target, oldest first, by semver and not by text', () => {
    const notes = [note('1.10.0'), note('1.2.0'), note('1.9.1'), note('2.0.0', { kind: 'major' })]
    expect(notesBetween('1.2.0', '1.10.0', notes).map((n) => n.version)).toEqual(['1.9.1', '1.10.0'])
    expect(notesBetween('1.10.0', '1.10.0', notes)).toEqual([])
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareVersions('0.0.0-dev.10', '0.0.0-dev.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0-dev.3')).toBeGreaterThan(0)
    expect(compareVersions('0.0.0-dev.7', '0.0.0-dev.7')).toBe(0)
  })
})

describe('the codemods', () => {
  it('replace literally in the files their globs match, in order, and rename a file', () => {
    const after = applyCodemods(theme, [
      { kind: 'replace', paths: ['src/theme/**/*.tsx'], find: '{ Price }', replace: '{ PriceTag }' },
      { kind: 'replace', paths: ['src/theme/pages/*.tsx'], find: '<Price />', replace: '<PriceTag />' },
      { kind: 'rename', from: 'src/theme/components/Card.tsx', to: 'src/theme/components/ProductCard.tsx' },
    ])
    expect(after.get('src/theme/pages/HomePage.tsx')).toContain('<PriceTag />')
    expect(after.get('src/theme/pages/HomePage.tsx')).toContain('{ PriceTag }')
    expect(after.has('src/theme/components/Card.tsx')).toBe(false)
    expect(after.get('src/theme/components/ProductCard.tsx')).toContain('{ PriceTag }')
    expect(after.get('src/theme/styles/page.module.css')).toBe(theme.get('src/theme/styles/page.module.css'))
    expect(changesBetween(theme, after).map((c) => [c.path, c.content === null])).toEqual([
      ['src/theme/components/Card.tsx', true],
      ['src/theme/components/ProductCard.tsx', false],
      ['src/theme/pages/HomePage.tsx', false],
    ])
  })

  it('leaves a theme a codemod doesn’t match, and never renames over an existing file', () => {
    const after = applyCodemods(theme, [
      { kind: 'replace', paths: ['src/theme/styles/*.css'], find: '{ Price }', replace: 'x' },
      { kind: 'rename', from: 'src/theme/pages/HomePage.tsx', to: 'src/theme/components/Card.tsx' },
      { kind: 'rename', from: 'src/theme/pages/Missing.tsx', to: 'src/theme/pages/Other.tsx' },
    ])
    expect(changesBetween(theme, after)).toEqual([])
  })

  it('skips a file that already holds a replace’s `unless` text (#1890)', () => {
    const mod: Codemod = { kind: 'replace', paths: ['src/theme/**/*.tsx'], find: '{ Price }', replace: '{ PriceTag }', unless: '<Price />' }
    expect(codemodSchema.parse(mod)).toEqual(mod)
    expect(codemodSchema.safeParse({ ...mod, unless: '' }).success).toBe(false)
    const after = applyCodemods(theme, [mod])
    expect(after.get('src/theme/pages/HomePage.tsx')).toBe(theme.get('src/theme/pages/HomePage.tsx'))
    expect(after.get('src/theme/components/Card.tsx')).toContain('{ PriceTag }')
  })

  it('edits only a theme whose `onlyIf` file holds the text', () => {
    const mod: Codemod = { kind: 'replace', paths: ['src/theme/pages/A.tsx'], find: 'old', replace: 'new', onlyIf: { path: 'src/theme/components/B.tsx', holds: '<Box ' } }
    expect(codemodSchema.parse(mod)).toEqual(mod)
    const edited = (header: string) => applyCodemods(new Map<string, string>([['src/theme/pages/A.tsx', 'old'], ['src/theme/components/B.tsx', header]]), [mod]).get('src/theme/pages/A.tsx')
    expect(edited('<Box />')).toBe('new')
    expect(edited('<Other />')).toBe('old')
    expect(applyCodemods(new Map([['src/theme/pages/A.tsx', 'old']]), [mod]).get('src/theme/pages/A.tsx')).toBe('old')
  })

  it('puts the size chart link into a Classic product page made before 0.14.0, once (#1462)', () => {
    const file = 'src/theme/pages/ProductPage.tsx'
    const page = "import { Breadcrumbs, Price, RichText, useProduct, useStorefront } from '@shopevy/storefront-core/theme'\n<Options page={page} />\n            <p className={styles.stock} role=\"status\">\n"
    const css = '.price {\n  color: var(--ink);\n}\n\n.stock {\n  margin: 0;\n  color: var(--ink-soft);\n  font-size: 14px;\n}\n'
    const old = new Map([[file, page], ['src/theme/styles/product.module.css', css]])
    const codemods = notesBetween('0.13.0', '0.14.0', coreUpgradeNotes).flatMap((n) => n.codemods)
    const once = applyCodemods(old, codemods)
    const upgraded = once.get(file) ?? ''
    expect(upgraded).toContain('RichText, SizeChart, useProduct')
    expect(upgraded).toContain('<Options page={page} />\n            <SizeChart chart={product.sizeChart} className={styles.sizeLink} />\n            <p className={styles.stock}')
    expect(once.get('src/theme/styles/product.module.css')).toMatch(/\.sizeLink \{[^}]*\}\n\n\.sizeLink:focus-visible \{[^}]*\}\n\n\.stock \{/)
    const twice = applyCodemods(once, codemods)
    expect(twice.get(file)).toBe(upgraded)
    expect(twice.get('src/theme/styles/product.module.css')).toBe(once.get('src/theme/styles/product.module.css'))
    expect(twice.get('src/theme/styles/product.module.css')?.match(/\.sizeLink \{/g)).toHaveLength(1)
  })

  it('leaves a theme whose markup or styles are not the shipped ones as it is (#1462)', () => {
    const custom = new Map([
      ['src/theme/pages/ProductPage.tsx', "import { Price } from '@shopevy/storefront-core/theme'\n<Options page={page} />\n<Stock />\n"],
      ['src/theme/styles/product.module.css', '.stock {\n  margin: 0;\n}\n'],
    ])
    const codemods = notesBetween('0.13.0', '0.14.0', coreUpgradeNotes).flatMap((n) => n.codemods)
    expect(changesBetween(custom, applyCodemods(custom, codemods))).toEqual([])
  })

  it('gives a 0.14.0 theme both "use another" words once, and leaves a theme that has them as it is (#1883)', () => {
    const codemods = notesBetween('0.14.0', '3.0.0', coreUpgradeNotes).flatMap((n) => n.codemods)
    const words = (keys: string) => new Map([['content/en/shop.json', `{\n  "account": {\n    "codeRule": "Enter the 6 digits we sent.",\n${keys}  }\n}\n`]])
    const old = words('    "another": "Use another email or number",\n    "create": "Create account"\n')
    const once = applyCodemods(old, codemods)
    expect(JSON.parse(once.get('content/en/shop.json') ?? '')).toEqual({ account: { codeRule: 'Enter the 6 digits we sent.', another: 'Use another email or number', anotherEmail: 'Use another email', anotherNumber: 'Use another number', create: 'Create account' } })
    expect(applyCodemods(once, codemods)).toEqual(once)
    const current = words('    "another": "Use another email or number",\n    "anotherEmail": "Use another email",\n    "addPhone": "Add",\n    "anotherNumber": "Use another number",\n    "create": "Create account"\n')
    expect(changesBetween(current, applyCodemods(current, codemods))).toEqual([])
  })

  it('adds the order invoice word once, and never doubles one the store has anywhere (#1917)', () => {
    const codemods = notesBetween('3.5.0', '4.0.0', coreUpgradeNotes).flatMap((n) => n.codemods)
    const words = (order: string, after = '') => new Map([['content/en/shop.json', `{\n  "order": {\n    "download": "Download {name}",\n${order}    "downloadLeft": "# left"${after}\n  }\n}\n`]])
    const once = applyCodemods(words(''), codemods)
    expect(JSON.parse(once.get('content/en/shop.json') ?? '')).toEqual({ order: { download: 'Download {name}', invoice: 'Download GST/VAT invoice {number}', downloadLeft: '# left' } })
    expect(applyCodemods(once, codemods)).toEqual(once)
    for (const own of [words('    "invoice": "Rechnung {number} herunterladen",\n'), words('', ',\n    "invoice": "Rechnung {number} herunterladen"')]) {
      expect(changesBetween(own, applyCodemods(own, codemods))).toEqual([])
    }
  })

  it('pins core exactly and keeps the rest of package.json', () => {
    const pinned = JSON.parse(pinCore('{"name":"sf-x","dependencies":{"@shopevy/storefront-core":"1.0.0","react":"19"},"private":true}', '1.1.0')) as Record<string, unknown>
    expect(pinned).toEqual({ name: 'sf-x', dependencies: { '@shopevy/storefront-core': '1.1.0', react: '19' }, private: true })
    expect(() => pinCore('[]', '1.1.0')).toThrow()
  })

  it('pins core under its new name and drops the old one (#1996)', () => {
    const pinned = JSON.parse(pinCore('{"dependencies":{"@dripfunnel/storefront-core":"4.0.0","react":"19"}}', '4.1.0')) as Record<string, unknown>
    expect(pinned).toEqual({ dependencies: { react: '19', '@shopevy/storefront-core': '4.1.0' } })
  })

  it('drops the old name from every dependency list, also when the store holds both names', () => {
    const repo = '{"dependencies":{"@dripfunnel/storefront-core":"4.0.0","@shopevy/storefront-core":"4.0.0"},"devDependencies":{"@dripfunnel/storefront-core":"4.0.0","vitest":"4"},"peerDependencies":{"@dripfunnel/storefront-core":"*"}}'
    expect(JSON.parse(pinCore(repo, '4.1.0'))).toEqual({ dependencies: { '@shopevy/storefront-core': '4.1.0' }, devDependencies: { vitest: '4' }, peerDependencies: {} })
  })

  it('renames a store’s imports of core’s old name on its way to 4.1.0, and leaves new ones alone', () => {
    const before = new Map([
      ['src/theme/pages/HomePage.tsx', "import { Price } from '@dripfunnel/storefront-core/theme'\nexport const HomePage = () => <Price />\n"],
      ['src/theme/components/Card.tsx', "import { Price } from '@shopevy/storefront-core/theme'\n"],
      ['content/en/pages.json', '{"note":"@dripfunnel/storefront-core/theme"}\n'],
    ])
    const after = applyCodemods(before, notesBetween('4.0.0', '4.1.0').flatMap((n) => n.codemods))
    expect(after.get('src/theme/pages/HomePage.tsx')).toBe("import { Price } from '@shopevy/storefront-core/theme'\nexport const HomePage = () => <Price />\n")
    expect(after.get('src/theme/components/Card.tsx')).toBe(before.get('src/theme/components/Card.tsx'))
    expect(after.get('content/en/pages.json')).toBe(before.get('content/en/pages.json'))
  })
})

describe('the baseline theme with the store’s own words and tokens', () => {
  const baseline = new Map([
    ['src/theme/pages/HomePage.tsx', 'export const HomePage = () => null\n'],
    ['src/theme/styles/layout.module.css', '.shell { --brand: #111111; --font: serif; --space: 8px; color: var(--brand); }\n'],
    ['content/en/home.json', '{"hero":{"title":"Welcome","lead":"Shop the range"},"cta":"Browse"}\n'],
    ['routes.json', '{}\n'],
  ])
  const own = new Map([
    ['src/theme/pages/HomePage.tsx', 'export const HomePage = () => <Broken />\n'],
    ['src/theme/pages/LookbookPage.tsx', 'export const LookbookPage = () => null\n'],
    ['src/theme/styles/tokens.module.css', '.root { --brand: #e11d48; --font: "Inter", sans-serif; }\n'],
    ['content/en/home.json', '{"hero":{"title":"Linen for slow days"},"cta":{"nested":"x"},"extra":"kept out"}\n'],
    ['content/hi/home.json', '{"hero":{"lead":"हाथ से बना"}}\n'],
    ['routes.json', '{"custom":{"/lookbook":"LookbookPage"}}\n'],
  ])

  it('keeps the baseline’s code and routes, and the store’s colours and fonts', () => {
    const files = baselineWithOwn(baseline, own)
    expect(files.get('src/theme/pages/HomePage.tsx')).toBe(baseline.get('src/theme/pages/HomePage.tsx'))
    expect(files.has('src/theme/pages/LookbookPage.tsx')).toBe(false)
    expect(files.get('routes.json')).toBe('{}\n')
    expect(files.get('src/theme/styles/layout.module.css')).toBe('.shell { --brand: #e11d48; --font: "Inter", sans-serif; --space: 8px; color: var(--brand); }\n')
  })

  it('carries a store’s colours and fonts into a Tailwind baseline’s theme.css, from its own tokens or the names before #1239', () => {
    const tailwind = new Map([...baseline, ['src/theme/styles/theme.css', '@theme {\n  --color-brand: #111111;\n  --font-heading: serif;\n  --color-line: #e6dfd6;\n}\n']])
    const before = new Map([['src/theme/styles/layout.module.css', '.shell { --brand: #e11d48; --heading-font: "Lora", serif; }\n']])
    expect(baselineWithOwn(tailwind, before).get('src/theme/styles/theme.css')).toBe('@theme {\n  --color-brand: #e11d48;\n  --font-heading: "Lora", serif;\n  --color-line: #e6dfd6;\n}\n')
    const after = new Map([['src/theme/styles/theme.css', '@theme {\n  --color-line: #000;\n}\n']])
    expect(baselineWithOwn(tailwind, after).get('src/theme/styles/theme.css')).toBe('@theme {\n  --color-brand: #111111;\n  --font-heading: serif;\n  --color-line: #000;\n}\n')
  })

  it('writes the baseline’s keys in each of the store’s languages, with the store’s words where it has the same key', () => {
    const files = baselineWithOwn(baseline, own)
    expect(JSON.parse(files.get('content/en/home.json') ?? '')).toEqual({ hero: { title: 'Linen for slow days', lead: 'Shop the range' }, cta: 'Browse' })
    expect(JSON.parse(files.get('content/hi/home.json') ?? '')).toEqual({ hero: { title: 'Welcome', lead: 'हाथ से बना' }, cta: 'Browse' })
  })

  it('falls back to the baseline’s own languages for a store with no words', () => {
    const files = baselineWithOwn(baseline, new Map([['src/theme/pages/HomePage.tsx', 'x']]))
    expect([...files.keys()].filter((p) => p.startsWith('content/'))).toEqual(['content/en/home.json'])
  })
})
