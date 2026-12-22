import type { ComponentType } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import {
  BaselineCheckout,
  CheckoutBoundary,
  connectHotReload,
  connectStudioFrame,
  createI18n,
  createTextKeys,
  createShopClient,
  loadStore,
  marketPathAt,
  preloadSignInOptions,
  PrefilledProvider,
  previewClosedCode,
  PreviewClosed,
  setMarketPath,
  setRouterBase,
  SectionBoundary,
  ShopApiError,
  guestShopState,
  storedShopState,
  StorefrontProvider,
  ThemeMediaProvider,
  studioBasePath,
  studioPagePath,
  studioPortalOrigin,
  studioShopEndpoint,
  type Catalogue,
  type ThemeRoute,
  type ShopStoreSettings,
} from '@shopevy/storefront-core'
import { routeAt } from './routes'

/** The theme's pages as the bundle's entry exports them, from routes.json (gate/bundle.ts). */
export type ThemePages = { routes: Partial<Record<ThemeRoute, ComponentType>>; custom: Record<string, ComponentType>; content: Record<string, Record<string, string>>; media: Record<string, string> }

// In the studio frame every address carries the session (AI-STUDIO §3 step 6); core reads it from its own module's URL.
const base = studioBasePath(import.meta.url)
setRouterBase(base)
let root: Root | null = null
let store: Promise<ShopStoreSettings | null> | null = null
let closed = false
// The words the frame's current bundle shows, for Edit text (AI-STUDIO §8); a new bundle starts a new map.
let shown = createTextKeys()
// A new bundle or page remounts the studio's boundary, so a fixed page shows again.
let renders = 0

// Once a preview's session ends, every page shows core's closed screen and no store data (PREVIEW §5 step 3).
const close = () => {
  const element = document.getElementById('root')
  if (closed || !element || livePage()) return
  closed = true
  root ??= createRoot(element)
  root.render(<PreviewClosed locale={document.documentElement.lang || 'en'} />)
}
const client = createShopClient({ ...(base ? { endpoint: studioShopEndpoint(base) } : {}), state: () => (base || !livePage() ? guestShopState() : storedShopState()), onError: (e) => (e.code === previewClosedCode ? close() : undefined) })

const pageFor = (pages: ThemePages, path: string): { Page: ComponentType | undefined; route: ThemeRoute | null } => {
  const found = routeAt(path, Object.keys(pages.custom))
  return 'custom' in found ? { Page: pages.custom[found.custom], route: null } : { Page: pages.routes[found.route] ?? pages.routes.notFound, route: found.route }
}

/** The page, with the theme's checkout switched to core's baseline once it throws (ARCHITECTURE §3.3). */
const routed = (Page: ComponentType, route: ThemeRoute | null) =>
  route === 'checkout' ? (
    <CheckoutBoundary baseline={<BaselineCheckout />}>
      <Page />
    </CheckoutBoundary>
  ) : (
    <Page />
  )

const render = async (pages: ThemePages): Promise<void> => {
  const element = document.getElementById('root')
  if (!element) return
  store ??= loadStore(client)
  const settings = await store.catch((error: unknown) => {
    if (error instanceof ShopApiError && error.code === previewClosedCode) return null
    throw error
  })
  const { Page, route } = pageFor(pages, base ? studioPagePath(base, location.pathname) : location.pathname)
  if (closed || !settings || !Page) return
  root ??= createRoot(element)
  // The theme's keys are its own (`pages.home.title`), checked against content/** by the validator, not core's MessageKey.
  if (base) shown = createTextKeys()
  const { t } = createI18n(settings.language, pages.content as Record<string, Catalogue>, base ? shown : undefined)
  root.render(
    <StorefrontProvider value={{ client, store: settings, locale: settings.language, t, mode: base ? 'studio' : 'preview', poweredBy: null }}>
      <ThemeMediaProvider media={pages.media}>
        {base ? (
          <SectionBoundary key={(renders += 1)} name={route ?? 'page'} baseline={null}>
            {routed(Page, route)}
          </SectionBoundary>
        ) : (
          routed(Page, route)
        )}
      </ThemeMediaProvider>
    </StorefrontProvider>,
  )
}

/** A live page carries the store it was built with and its route (publish/pages.ts), so it hydrates the same tree. */
const livePage = (): { route: ThemeRoute | null; custom: string | null; path: string; store: ShopStoreSettings; poweredBy: string | null; photoBase?: string; answers?: Record<string, unknown> } | null => {
  const text = document.getElementById('df-page')?.textContent
  return text ? (JSON.parse(text) as ReturnType<typeof livePage>) : null
}

type LivePage = NonNullable<ReturnType<typeof livePage>>

const liveTree = (pages: ThemePages, live: LivePage, Page: ComponentType, settings: ShopStoreSettings, answers: Record<string, unknown> | undefined) => {
  const { t } = createI18n(settings.language, pages.content as Record<string, Catalogue>)
  return (
    <StorefrontProvider value={{ client, store: settings, locale: settings.language, t, mode: 'live', poweredBy: live.poweredBy, photoBase: live.photoBase ?? null }} address={live.path}>
      <ThemeMediaProvider media={pages.media}>
        {answers ? <PrefilledProvider value={{ answers: new Map(Object.entries(answers)) }}>{routed(Page, live.route)}</PrefilledProvider> : routed(Page, live.route)}
      </ThemeMediaProvider>
    </StorefrontProvider>
  )
}

const signInRoutes: readonly (ThemeRoute | null)[] = ['signIn', 'register', 'forgotPassword', 'resetPassword']

const hydrate = (pages: ThemePages, live: LivePage): void => {
  const element = document.getElementById('root')
  const Page = live.custom ? pages.custom[live.custom] : live.route ? pages.routes[live.route] : undefined
  if (!element || !Page) return
  // Under a market's own path (store-proxy serves the build there), the market's words, currency and prices replace the built page's.
  const market = live.route === 'notFound' ? null : marketPathAt(location.pathname, live.path)
  if (market) {
    setMarketPath(market)
    if (signInRoutes.includes(live.route)) preloadSignInOptions(client)
    void loadStore(client)
      .catch(() => null)
      .then((settings) => createRoot(element).render(liveTree(pages, live, Page, settings ?? live.store, undefined)))
    return
  }
  const tree = liveTree(pages, live, Page, live.store, live.answers)
  // The built checkout is the theme's for a visit without JavaScript; with it, the switch is the browser's, so it renders afresh.
  if (live.route === 'checkout') createRoot(element).render(tree)
  else hydrateRoot(element, tree)
}

let booted = false

/** Mounts the first bundle's pages; in the studio frame, later bundles arrive by the hot reload and render in place. */
export const boot = (pages: ThemePages): void => {
  if (booted) return
  booted = true
  const live = livePage()
  if (live) return hydrate(pages, live)
  void render(pages)
  if (!base) return
  connectStudioFrame({ base, portalOrigin: studioPortalOrigin(document), keyOf: (text) => shown.keyOf(text) })
  connectHotReload<ThemePages>({
    base,
    origin: location.origin,
    load: async (url) => ((await import(url)) as { theme: ThemePages }).theme,
    apply: (pages) => render(pages),
    shown: document.querySelector<HTMLScriptElement>('script[type="module"]')?.src ?? '',
    scroll: { read: () => [scrollX, scrollY], restore: (x, y) => scrollTo(x, y) },
  })
}
