import { mkdir, readFile, rm } from 'node:fs/promises'
import { createRequire, isBuiltin } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ComponentType } from 'react'
import { build, type Plugin } from 'esbuild'
import type { AnsweredPage, RecordedAnswer, ShopStoreSettings, ThemeRoute } from '@shopevy/storefront-core'
import { readThemeStyling, themeStylesheet } from '@shopevy/storefront-core/guard'
import { bundledModules, mediaUrlPlugin, oldModuleNames, readContent, routesSchema, runtimeModules, stylesheetModule, stylesheetPlugin } from '../gate/bundle'
import { imageMapSource, readImages, themeImagePlugin } from '../gate/media'

// The static build's renderer (storefront ARCHITECTURE §4.2 "Live"): the theme's pages bundled for Node with the same
// core and libraries the client bundle loads, then rendered to HTML once per page from the frozen snapshot.

/** `answers`: the snapshot's catalogue (version 2), or null for one without it, which renders each page once as before. */
export type PageValue = { store: ShopStoreSettings; poweredBy: string | null; photoBase?: string | null; path: string; answers: readonly RecordedAnswer[] | null }

export interface ServerTheme {
  page: (route: ThemeRoute | null, custom: string | null) => ComponentType | undefined
  render: (page: ComponentType, value: PageValue) => Promise<AnsweredPage>
}

const ownPackages = fileURLToPath(new URL('.', import.meta.url))
const entryName = 'df:server-entry'

// Bare imports resolve only to what a theme may import, from the image's own packages, never from the store's repo.
const resolveOwn = (): Plugin => ({
  name: 'df-server',
  setup(b) {
    const fromHere = createRequire(join(ownPackages, 'render.js'))
    b.onResolve({ filter: /^df:server-entry$/ }, () => ({ path: entryName, namespace: 'df' }))
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      const allowed = args.namespace === 'df' || Object.hasOwn(runtimeModules, args.path) || bundledModules.has(args.path) || !args.importer.includes('/src/theme/')
      if (!allowed) return { errors: [{ text: `${args.path} isn't a module a theme may import.` }] }
      if (isBuiltin(args.path)) return { path: args.path, external: true }
      // A package's own dependency resolves from that package (pnpm keeps motion's framer-motion beside it); a theme's never.
      const from = args.importer.includes('/node_modules/') ? createRequire(args.importer) : fromHere
      try {
        return { path: from.resolve(oldModuleNames[args.path] ?? args.path) }
      } catch {
        return { errors: [{ text: `${args.path} can't be found in the build image.` }] }
      }
    })
  },
})

const entrySource = (routesJson: string, content: unknown, media: string): string => {
  const routes = routesSchema.parse(JSON.parse(routesJson))
  const pages = [...new Set([...Object.values(routes.routes), ...Object.values(routes.custom ?? {})])]
  const ref = (page: string) => `p${pages.indexOf(page)}`
  return [
    // The client bundle's CSS, in the same place, so both builds give each CSS Module class the same minified name.
    `import '${stylesheetModule}'`,
    `import { renderToString } from 'react-dom/server'`,
    `import { jsx } from 'react/jsx-runtime'`,
    `import { answeredRender, createI18n, createShopClient, PrefilledProvider, StorefrontProvider, ThemeMediaProvider } from '@shopevy/storefront-core'`,
    ...pages.map((page) => `import { ${page.split('/').at(-1) ?? page} as ${ref(page)} } from './src/theme/pages/${page}.tsx'`),
    `const routes = { ${Object.entries(routes.routes).map(([route, page]) => `${JSON.stringify(route)}: ${ref(page)}`).join(', ')} }`,
    `const custom = { ${Object.entries(routes.custom ?? {}).map(([path, page]) => `${JSON.stringify(path)}: ${ref(page)}`).join(', ')} }`,
    `const content = ${JSON.stringify(content)}`,
    `const media = ${media}`,
    `export const page = (route, path) => (path ? custom[path] : routes[route])`,
    // The same provider value the page's script hydrates with (runtime/boot.tsx); no request is made while rendering.
    `const tree = (Page, { store, poweredBy, photoBase, path }, client, prefilled) => jsx(StorefrontProvider, { value: { client, store, locale: store.language, t: createI18n(store.language, content).t, mode: 'live', poweredBy, photoBase }, address: path, children: jsx(ThemeMediaProvider, { media, children: prefilled ? jsx(PrefilledProvider, { value: prefilled, children: jsx(Page, {}) }) : jsx(Page, {}) }) })`,
    // A catalogue snapshot's page is rendered from its recorded answers (core's answeredRender); one without, once.
    `export const render = async (Page, value) => value.answers ? answeredRender(value.answers, (client, prefilled) => renderToString(tree(Page, value, client, prefilled))) : { html: renderToString(tree(Page, value, createShopClient({}), null)), answers: {}, unexpected: [] }`,
  ].join('\n')
}

/** Bundles the checked-out theme at `repo` for Node into `work`, and loads it; `imageBase` as the client bundle has it. */
export const serverTheme = async (repo: string, work: string, imageBase: string): Promise<ServerTheme> => {
  await rm(work, { recursive: true, force: true })
  await mkdir(work, { recursive: true })
  const images = await readImages(repo)
  const source = entrySource(await readFile(join(repo, 'routes.json'), 'utf8'), await readContent(repo), imageMapSource(images, imageBase))
  const stylesheet = await themeStylesheet(readThemeStyling(repo))
  if (!stylesheet.ok) throw new Error("The theme's classes break the theme rules.")
  const outfile = join(work, 'server.cjs')
  await build({
    absWorkingDir: repo,
    stdin: { contents: `export * from '${entryName}'`, resolveDir: repo, loader: 'js' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    jsx: 'automatic',
    // Minified as the client bundle is, so CSS Modules get the same class names in the HTML and the stylesheet.
    minify: true,
    outfile,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
    plugins: [
      themeImagePlugin(() => images),
      mediaUrlPlugin(),
      stylesheetPlugin(() => stylesheet.css),
      resolveOwn(),
      { name: 'df-server-entry', setup: (b) => void b.onLoad({ filter: /.*/, namespace: 'df' }, () => ({ contents: source, loader: 'js', resolveDir: repo })) },
    ],
  })
  // A studio slot builds here again for every change: drop the last build from Node's module cache so this one loads.
  const load = createRequire(import.meta.url)
  Reflect.deleteProperty(load.cache, load.resolve(outfile))
  return load(outfile) as ServerTheme
}
