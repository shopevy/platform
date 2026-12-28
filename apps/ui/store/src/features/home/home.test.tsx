// @vitest-environment happy-dom
import { ApiError } from '@dripfunnel/shared/graphql'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreHome } from '../../api/home'
import type { Acting } from '../../api/shell'
import { fill, messages } from '../../messages'
import { numbersOf, tasksOf } from './homeView'

// Home driven per seat (FIRST-RELEASE §5): what each seat is shown is what the API answered it, every task opens its
// filtered list, and a new store sees the checklist its seat can work through.

const words = messages.home

const api = vi.hoisted(() => ({ loadHome: vi.fn(), skipBrand: vi.fn() }))
vi.mock('../../api/home', () => api)
const categories = vi.hoisted(() => ({ loadShopCategory: vi.fn(), chooseShopCategory: vi.fn(), addSampleCatalog: vi.fn() }))
vi.mock('../../api/shopCategory', () => categories)
const importsApi = vi.hoisted(() => ({ loadImport: vi.fn() }))
vi.mock('../../api/imports', async (actual) => ({ ...(await actual<typeof import('../../api/imports')>()), ...importsApi }))
const brandApi = vi.hoisted(() => ({ loadBrand: vi.fn(), saveBrand: vi.fn(), loadOverview: vi.fn(), loadTemplates: vi.fn(), chooseTemplate: vi.fn(), loadDomains: vi.fn(), previewLink: vi.fn() }))
vi.mock('../../api/storefront', async (actual) => ({ ...(await actual<typeof import('../../api/storefront')>()), ...brandApi }))
const studioApi = vi.hoisted(() => ({ publishDesign: vi.fn(), loadPublishRun: vi.fn() }))
vi.mock('../../api/studio', async (actual) => ({ ...(await actual<typeof import('../../api/studio')>()), ...studioApi }))
const editorApi = vi.hoisted(() => ({ uploadPhoto: vi.fn() }))
vi.mock('../../api/productEditor', async (actual) => ({ ...(await actual<typeof import('../../api/productEditor')>()), ...editorApi }))
const productsApi = vi.hoisted(() => ({ loadProducts: vi.fn() }))
vi.mock('../../api/products', async (actual) => ({ ...(await actual<typeof import('../../api/products')>()), ...productsApi }))
const collectionsApi = vi.hoisted(() => ({ loadCollections: vi.fn() }))
vi.mock('../../api/collections', async (actual) => ({ ...(await actual<typeof import('../../api/collections')>()), ...collectionsApi }))

const { Home } = await import('./Home')

const inr = (amount: string) => ({ amount, currency: 'INR' })

const busy: StoreHome = {
  timeZone: 'Asia/Kolkata',
  hasOrders: true,
  toShip: 3,
  partlyShipped: 1,
  oldestToShipAt: '2026-10-08T05:10:00.000Z',
  paymentsToCollect: { count: 2, firstOrderId: 'o1040' },
  awaitingApproval: 2,
  lowStock: { count: 4, names: ['Saree', 'Throw', 'Kurta'] },
  rejectedCouriers: ['Delhivery'],
  ordersToday: 4,
  ordersYesterday: 6,
  sales: [{ yesterday: inr('2184000'), dayBefore: inr('1950000'), averageWeek: inr('412500') }],
  returningCustomers: 12,
  latestOrders: [{ id: 'o1042', number: 'KT-1042', placedAt: '2026-10-10T07:30:00.000Z', state: 'placed', paymentState: 'paid', fulfilmentState: 'unfulfilled', customerName: 'Ananya Rao', items: 3, total: inr('579600'), test: false }],
  setup: null,
}

// What the API answers a Manager and Staff (§5): withheld figures are null.
const forManager: StoreHome = { ...busy, awaitingApproval: null, rejectedCouriers: null }
const forStaff: StoreHome = { ...forManager, paymentsToCollect: null, sales: null, returningCustomers: null, latestOrders: busy.latestOrders.map((o) => ({ ...o, total: null })) }
const fresh: StoreHome = {
  ...busy,
  hasOrders: false,
  toShip: 0,
  partlyShipped: 0,
  oldestToShipAt: null,
  paymentsToCollect: { count: 0, firstOrderId: null },
  awaitingApproval: 0,
  lowStock: { count: 0, names: [] },
  rejectedCouriers: [],
  ordersToday: 0,
  ordersYesterday: 0,
  sales: [],
  returningCustomers: 0,
  latestOrders: [],
  setup: { category: null, products: true, collections: false, brand: null, brandSkipped: null },
}

const ownerPermissions = ['orders.read', 'reports.read', 'settings', 'approve', 'shipping.configure', 'orders.mark_paid', 'catalog.read', 'catalog.import']
const owner: Acting = { store: { id: 's1', name: 'Kesari Threads' }, role: 'owner', tier: null, seller: null, plan: null, permissions: ownerPermissions }
const manager: Acting = { ...owner, role: 'manager', permissions: ['orders.read', 'reports.read', 'orders.mark_paid', 'catalog.read'] }
const staff: Acting = { ...owner, role: 'staff', permissions: ['orders.read', 'catalog.read'] }
const supplier: Acting = { ...owner, role: 'supplier-member', tier: 'vendor-orders-fulfil', seller: { id: 'v1', name: 'Northwind' }, permissions: ['orders.read'] }

const show = async (acting: Acting | (() => Acting), { readOnly = false, strict = false } = {}) => {
  const root = createRootRoute({ component: Outlet })
  const seat = () => (typeof acting === 'function' ? acting() : acting)
  const app = createRoute({ getParentRoute: () => root, id: '_app', loader: () => ({ me: { id: 'p1', name: 'Farhan Ali', email: 'farhan@example.in', acting: seat() }, acting: seat(), state: { readOnly } }), component: Outlet })
  const page = createRoute({ getParentRoute: () => app, path: '/home', component: Home })
  const blank = (path: string) => createRoute({ getParentRoute: () => app, path, component: () => null })
  const others = ['/orders', '/orders/$orderId', '/products', '/products/$productId', '/products/import', '/settings', '/collections', '/customers', '/reports', '/storefront'].map(blank)
  const router = createRouter({ routeTree: root.addChildren([app.addChildren([page, ...others])]), history: createMemoryHistory({ initialEntries: ['/home'] }) })
  await act(async () => {
    render(strict ? <StrictMode><RouterProvider router={router} /></StrictMode> : <RouterProvider router={router} />)
  })
  await settle()
  return router
}

const shoes = { id: 'c3', key: 'footwear', name: 'Footwear', sections: ['sizeCharts', 'specs'], archived: false, hasSample: true }
const food = { id: 'c15', key: 'food_grocery', name: 'Food & Grocery', sections: ['specs'], archived: false, hasSample: false }

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const href = (name: RegExp | string) => screen.getByRole('link', { name }).getAttribute('href')

const savedBrand = { brandReady: true, shopName: 'Kesari Threads', logoAssetId: 'logo1', faviconAssetId: 'fav1', primaryColour: '#112233', secondaryColour: null, tagline: 'Hand-woven', description: null, social: { instagram: null, facebook: null, x: null, youtube: null, tiktok: null, whatsapp: null }, contactEmail: null, contactPhone: null, contactAddress: null, voice: null }

beforeEach(() => {
  productsApi.loadProducts.mockResolvedValue({ rows: [], next: null, previous: null })
  collectionsApi.loadCollections.mockResolvedValue([])
  categories.loadShopCategory.mockResolvedValue({ options: [shoes, food], current: null })
  brandApi.loadBrand.mockResolvedValue(null)
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('what Home works out', () => {
  it('lists what needs the seat in the prototype’s order, with the oldest order’s day in the store’s zone', () => {
    const tasks = tasksOf(busy)
    expect(tasks.map((t) => t.kind)).toEqual(['toShip', 'collect', 'approval', 'lowStock', 'courier'])
    expect(tasks[0]).toMatchObject({ title: 'orders to pack and ship', body: '1 partly shipped · oldest from Oct 8' })
    expect(tasks[3]?.body).toBe('Saree, Throw, Kurta…')
    expect(tasks[4]?.title).toBe('Delhivery stopped working')
    expect(tasksOf({ ...busy, toShip: 1, lowStock: { count: 2, names: ['Saree', 'Throw'] } }).find((t) => t.kind === 'lowStock')?.body).toBe('Saree, Throw')
  })

  it('leaves out what the API withheld, and never invents a change from nothing', () => {
    expect(tasksOf(forStaff).map((t) => t.kind)).toEqual(['toShip', 'lowStock'])
    expect(numbersOf(forStaff).map((n) => n.key)).toEqual(['orders'])
    expect(numbersOf(busy)[0]?.figures).toEqual([{ value: '₹21,840.00', delta: { text: '▲ 12% vs the day before', tone: 'up' } }])
    expect(numbersOf({ ...busy, sales: [{ yesterday: inr('100'), dayBefore: inr('200'), averageWeek: null }] })[0]?.figures[0]?.delta).toEqual({ text: '▼ 50% vs the day before', tone: 'down' })
    // Each currency has its own change: a rise in one never reads as true of the other.
    const usd = (amount: string) => ({ amount, currency: 'USD' })
    const two = numbersOf({ ...busy, sales: [{ yesterday: inr('10000'), dayBefore: inr('8000'), averageWeek: null }, { yesterday: usd('500'), dayBefore: usd('1000'), averageWeek: null }] })
    expect(two[0]?.figures).toEqual([
      { value: '₹100.00', delta: { text: '▲ 25% vs the day before', tone: 'up' } },
      { value: '$5.00', delta: { text: '▼ 50% vs the day before', tone: 'down' } },
    ])
    const none = numbersOf({ ...busy, sales: [{ yesterday: inr('100'), dayBefore: inr('0'), averageWeek: null }] })
    expect(none[0]?.figures[0]?.delta?.text).toBe(words.numbers.nothingBefore)
    expect(none[2]?.figures).toEqual([{ value: words.numbers.none, delta: null }])
  })
})

describe('the Home screen', () => {
  it('shows the Owner every task, linked to its filtered list, then the money and the latest orders', async () => {
    api.loadHome.mockResolvedValue(busy)
    await show(owner)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good (morning|afternoon|evening), Farhan$/)
    const tasks = within(screen.getByRole('region', { name: words.needsYou })).getAllByRole('link')
    expect(tasks.map((t) => t.getAttribute('href'))).toEqual(['/orders?filter=TO_SHIP', '/orders/o1040', '/products?filter=pending', '/products?filter=low_stock', '/settings?tab=shipping'])
    const numbers = screen.getByRole('region', { name: words.numbers.title })
    expect(within(numbers).getByRole('link', { name: /Sales yesterday/ }).getAttribute('href')).toBe('/reports')
    expect(within(numbers).getByRole('link', { name: /Returning customers/ }).getAttribute('href')).toBe('/customers')
    const latest = within(screen.getByRole('list', { name: words.latest.label })).getAllByRole('link')
    expect(latest[0]?.textContent).toContain('₹5,796.00')
    expect(latest[0]?.textContent).toContain('To ship')
    expect(href(words.latest.all)).toBe('/orders')
    expect(categories.loadShopCategory).toHaveBeenCalled()
  })

  it('shows a Manager no approval queue or couriers, as the API withholds them', async () => {
    api.loadHome.mockResolvedValue(forManager)
    await show(manager)
    const tasks = within(screen.getByRole('region', { name: words.needsYou })).getAllByRole('link')
    expect(tasks.map((t) => t.getAttribute('href'))).toEqual(['/orders?filter=TO_SHIP', '/orders/o1040', '/products?filter=low_stock'])
    expect(screen.getByRole('link', { name: /Average order/ })).toBeTruthy()
    expect(categories.loadShopCategory).not.toHaveBeenCalled()
  })

  it('shows Staff today’s counts with no money: items for each order, and no link to Reports', async () => {
    api.loadHome.mockResolvedValue(forStaff)
    await show(staff)
    const numbers = screen.getByRole('region', { name: words.numbers.titleToday })
    expect(within(numbers).getByText(words.numbers.ordersToday)).toBeTruthy()
    for (const withheld of [words.numbers.salesYesterday, words.numbers.average, words.numbers.returning]) expect(within(numbers).queryByText(withheld)).toBeNull()
    expect(screen.queryByRole('link', { name: /Reports/ })).toBeNull()
    const latest = within(screen.getByRole('list', { name: words.latest.label })).getAllByRole('link')
    expect(latest[0]?.textContent).toContain('3 items')
    expect(latest[0]?.textContent).not.toContain('₹')
  })

  const s = words.setup
  const setupRegion = () => within(screen.getByRole('region', { name: s.title }))
  const stepHeading = (label: string) => setupRegion().getByRole('heading', { name: new RegExp(label) })

  it('gives a new store’s Owner the checklist with no country, currency and language step, naming what’s next', async () => {
    api.loadHome.mockResolvedValue(fresh)
    await show(owner)
    const setup = setupRegion()
    expect(setup.getByText('1 of 2')).toBeTruthy()
    expect(setup.queryByText(/Confirm your country/)).toBeNull()
    expect(stepHeading(s.products.label).textContent).toContain(s.doneSuffix)
    expect(stepHeading(s.collections.label).textContent).not.toContain(s.doneSuffix)
    expect(setup.getByText(fill(s.nextUp, { step: s.collections.label }))).toBeTruthy()
    expect(setup.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/collections'])
    expect(setup.queryByText(s.ownerNote)).toBeNull()
    expect(screen.queryByRole('region', { name: words.numbers.title })).toBeNull()
  })

  it('lists no payments or shipping step, as new stores start with Cash on delivery and a flat rate (#1406)', async () => {
    api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, brand: false } })
    await show(owner)
    expect(setupRegion().queryByText('Choose how shoppers pay')).toBeNull()
    expect(setupRegion().queryByText('Choose how you ship')).toBeNull()
    expect(setupRegion().getByText('1 of 3')).toBeTruthy()
  })

  it('gives a Manager only the catalogue steps, saying the rest is the owner’s', async () => {
    api.loadHome.mockResolvedValue({ ...fresh, setup: { category: null, products: true, collections: false, brand: null, brandSkipped: null } })
    await show(manager)
    expect(setupRegion().getAllByRole('heading', { level: 3 })).toHaveLength(2)
    expect(setupRegion().getByText(s.ownerNote)).toBeTruthy()
  })

  it('tells Staff in a new store that the first order will show up here', async () => {
    api.loadHome.mockResolvedValue({ ...fresh, sales: null, returningCustomers: null, paymentsToCollect: null, setup: { category: null, products: null, collections: null, brand: null, brandSkipped: null } })
    await show(staff)
    expect(screen.getByRole('region', { name: words.staffWait.title })).toBeTruthy()
    expect(screen.queryByRole('region', { name: s.title })).toBeNull()
  })

  it('says nothing is waiting once every task is done', async () => {
    api.loadHome.mockResolvedValue({ ...busy, toShip: 0, paymentsToCollect: { count: 0, firstOrderId: null }, awaitingApproval: 0, lowStock: { count: 0, names: [] }, rejectedCouriers: [] })
    await show(owner)
    expect(screen.getByRole('status').textContent).toContain(words.allClear.title)
    expect(screen.queryByRole('region', { name: words.needsYou })).toBeNull()
  })

  it('shows the Owner the category dropdown straight away, then offers Change once saved', async () => {
    api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, category: false } })
    categories.chooseShopCategory.mockResolvedValue(shoes)
    await show(owner)
    const setup = setupRegion()
    expect(setup.getByText('1 of 3')).toBeTruthy()
    const pick = setup.getByRole('combobox', { name: s.category.picker })
    expect((setup.getByRole('button', { name: s.category.save }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.focus(pick)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Footwear', 'Food & Grocery'])
    fireEvent.change(pick, { target: { value: 'foot' } })
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Footwear'])
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Footwear' }))
    await act(async () => {
      fireEvent.click(setup.getByRole('button', { name: s.category.save }))
    })
    expect(categories.chooseShopCategory).toHaveBeenCalledWith('c3')
    expect(setup.getByText('2 of 3')).toBeTruthy()
    expect(setup.getByText('Footwear')).toBeTruthy()
    expect(href(s.category.change)).toBe('/settings?tab=catalogue')
  })

  it('keeps the dropdown and says so when the choice doesn’t save', async () => {
    api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, category: false } })
    categories.chooseShopCategory.mockRejectedValue(new Error('down'))
    await show(owner)
    const setup = setupRegion()
    fireEvent.focus(setup.getByRole('combobox', { name: s.category.picker }))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Food & Grocery' }))
    await act(async () => {
      fireEvent.click(setup.getByRole('button', { name: s.category.save }))
    })
    expect(setup.getByRole('alert').textContent).toBe(s.category.error)
    expect(setup.getByText('1 of 3')).toBeTruthy()
  })

  it('sends a read-only session to Settings rather than picking', async () => {
    api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, category: false } })
    await show(owner, { readOnly: true })
    expect(screen.queryByRole('combobox', { name: s.category.picker })).toBeNull()
    expect(href(s.open)).toBe('/settings?tab=catalogue')
  })

  describe('the products step once the category is chosen', () => {
    const chosen = (current: typeof shoes) => {
      api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, category: true, products: false } })
      categories.loadShopCategory.mockResolvedValue({ options: [shoes, food], current })
    }
    const p = s.products
    const sampleWords = messages.sampleCatalog
    const row = (id: string, name: string, photoUrl: string | null = null) => ({ id, name, visible: true, approval: null, productType: 'physical', supplier: null, supplierRemoved: false, versionCount: 1, minPrice: inr('129900'), maxPrice: inr('129900'), photoUrl, stock: 5, lowStock: false, readiness: [] })
    const page = (rows: unknown[]) => ({ rows, next: null, previous: null })
    const collection = (id: string, name: string, products: number) => ({ id, name, visible: true, parentId: null, inheritParent: false, imageAssetId: null, rules: [], products, computedAt: null })
    const reveal = () => act(async () => new Promise((resolve) => setTimeout(resolve, 900)))

    it('offers the sample, an import and adding by hand, the last only as a note', async () => {
      chosen(shoes)
      await show(owner)
      const setup = setupRegion()
      expect(setup.getByRole('button', { name: sampleWords.add })).toBeTruthy()
      expect(href(p.import)).toBe('/products/import')
      expect(setup.queryByText(p.manualNote)).toBeNull()
      await act(async () => {
        fireEvent.click(setup.getByRole('button', { name: p.manual }))
      })
      expect(setup.getByText(p.manualNote, { exact: false })).toBeTruthy()
      expect(setup.getByRole('link', { name: p.cta }).getAttribute('href')).toBe('/products/new')
    })

    it('leaves the sample out when the category has none', async () => {
      chosen(food)
      await show(owner)
      expect(screen.queryByRole('button', { name: sampleWords.add })).toBeNull()
      expect(href(p.import)).toBe('/products/import')
    })

    it('lists each sample product as the import adds it, then its collections, and stays on Home', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-7')
      productsApi.loadProducts.mockResolvedValueOnce(page([])).mockResolvedValue(page([row('p2', 'Canvas sneaker'), row('p1', 'Leather loafer', '/api/assets/a1')]))
      collectionsApi.loadCollections.mockResolvedValueOnce([]).mockResolvedValue([collection('k1', 'Everyday shoes', 2)])
      importsApi.loadImport.mockResolvedValue({ id: 'job-7', state: 'done', products: 2, done: 2 })
      const router = await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      await reveal()
      expect(categories.addSampleCatalog).toHaveBeenCalledTimes(1)
      expect(importsApi.loadImport).toHaveBeenCalledWith('job-7')
      const products = within(screen.getByRole('region', { name: s.sample.products }))
      // Oldest first, so each one lands under the last.
      expect(products.getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Leather loafer'), expect.stringContaining('Canvas sneaker')])
      expect(products.getAllByRole('link', { name: 'Leather loafer' })[0]?.getAttribute('href')).toBe('/products/p1')
      // A store photo needs the acting store's headers, which a bare <img> can't send (AssetImage).
      expect(document.querySelector('img[src="/api/assets/a1"]')).toBeNull()
      expect(within(screen.getByRole('region', { name: s.sample.collections })).getByText('Everyday shoes')).toBeTruthy()
      expect(router.state.location.pathname).toBe('/home')
      // Products and collections both done now.
      expect(setupRegion().getByText('3 of 3')).toBeTruthy()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: s.sample.openProducts }))
      })
      expect(router.state.location.pathname).toBe('/products')
    })

    it('lists the sample under StrictMode, which mounts Home twice in development', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-8')
      productsApi.loadProducts.mockResolvedValueOnce(page([])).mockResolvedValue(page([row('p1', 'Leather loafer')]))
      collectionsApi.loadCollections.mockResolvedValue([])
      importsApi.loadImport.mockResolvedValue({ id: 'job-8', state: 'done', products: 1, done: 1 })
      await show(owner, { strict: true })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      expect(importsApi.loadImport).toHaveBeenCalledWith('job-8')
      expect(within(screen.getByRole('region', { name: s.sample.products })).getByText('Leather loafer')).toBeTruthy()
    })

    it('fills in a photo that arrives after the product is listed, even once the import is done', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-11')
      productsApi.loadProducts.mockResolvedValueOnce(page([])).mockResolvedValueOnce(page([row('p1', 'Leather loafer')])).mockResolvedValue(page([row('p1', 'Leather loafer', '/api/assets/a1')]))
      collectionsApi.loadCollections.mockResolvedValue([])
      importsApi.loadImport.mockResolvedValueOnce({ id: 'job-11', state: 'done', products: 1, done: 1, photosPending: 1 }).mockResolvedValue({ id: 'job-11', state: 'done', products: 1, done: 1, photosPending: 0 })
      const photo = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Blob(['x'], { type: 'image/png' })))
      await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      expect(photo).not.toHaveBeenCalledWith('/api/assets/a1', expect.anything())
      await act(async () => new Promise((resolve) => setTimeout(resolve, 2500)))
      expect(importsApi.loadImport).toHaveBeenCalledTimes(2)
      expect(photo).toHaveBeenCalledWith('/api/assets/a1', expect.anything())
      photo.mockRestore()
    })

    it('leaves out the products the shop had before the sample', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-9')
      productsApi.loadProducts.mockResolvedValueOnce(page([row('old', 'My own product')])).mockResolvedValue(page([row('p1', 'Leather loafer'), row('old', 'My own product')]))
      importsApi.loadImport.mockResolvedValue({ id: 'job-9', state: 'done', products: 1, done: 1 })
      await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      const products = within(screen.getByRole('region', { name: s.sample.products }))
      expect(products.getByText('Leather loafer')).toBeTruthy()
      expect(products.queryByText('My own product')).toBeNull()
    })

    it('reads every page the shop had before, so none of it is listed as added', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-10')
      productsApi.loadProducts
        .mockResolvedValueOnce({ ...page([row('old2', 'Second page product')]), next: 'c2' })
        .mockResolvedValueOnce(page([row('old1', 'First page product')]))
        .mockResolvedValue(page([row('p1', 'Leather loafer'), row('old2', 'Second page product'), row('old1', 'First page product')]))
      importsApi.loadImport.mockResolvedValue({ id: 'job-10', state: 'done', products: 1, done: 1 })
      await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      expect(productsApi.loadProducts).toHaveBeenNthCalledWith(2, expect.anything(), { after: 'c2' })
      const products = within(screen.getByRole('region', { name: s.sample.products }))
      expect(products.getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Leather loafer')])
    })

    it('lists no names, only the import’s count, when what the shop had can’t be read', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-11')
      productsApi.loadProducts.mockRejectedValueOnce(new Error('down')).mockResolvedValue(page([row('p1', 'Leather loafer'), row('old', 'My own product')]))
      collectionsApi.loadCollections.mockRejectedValueOnce(new Error('down')).mockResolvedValue([collection('k1', 'Everyday shoes', 2)])
      importsApi.loadImport.mockResolvedValue({ id: 'job-11', state: 'done', products: 1, done: 1, created: 1 })
      await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      const products = within(screen.getByRole('region', { name: s.sample.products }))
      expect(products.queryByText('My own product')).toBeNull()
      expect(products.queryByText('Leather loafer')).toBeNull()
      expect(products.getByText(fill(s.sample.created, { count: '1' }))).toBeTruthy()
      expect(screen.queryByText('Everyday shoes')).toBeNull()
    })

    it('says so when the sample import fails, and stays on Home', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValue('job-8')
      importsApi.loadImport.mockResolvedValue({ id: 'job-8', state: 'failed', products: 0, done: 0 })
      const router = await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      expect(screen.getByRole('alert').textContent).toBe(sampleWords.refused.other)
      expect(router.state.location.pathname).toBe('/home')
    })

    it('starts clean when the Owner tries again after a failed run', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockResolvedValueOnce('job-12').mockResolvedValueOnce('job-13')
      productsApi.loadProducts.mockResolvedValueOnce(page([])).mockResolvedValueOnce(page([row('p1', 'Leather loafer')])).mockResolvedValue(page([]))
      importsApi.loadImport.mockResolvedValueOnce({ id: 'job-12', state: 'failed', products: 3, done: 1 }).mockResolvedValue({ id: 'job-13', state: 'running', products: 3, done: 0 })
      await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      expect(screen.getByRole('alert').textContent).toBe(sampleWords.refused.other)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      const products = within(screen.getByRole('region', { name: s.sample.products }))
      expect(products.queryByText('Leather loafer')).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('says why the sample can’t be added', async () => {
      chosen(shoes)
      categories.addSampleCatalog.mockRejectedValue(new ApiError('ALREADY_ADDED', 'x'))
      await show(owner)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: sampleWords.add }))
      })
      await settle()
      expect(screen.getByRole('alert').textContent).toBe(sampleWords.refused.ALREADY_ADDED)
    })

    it('gives a read-only session no sample or import', async () => {
      chosen(shoes)
      await show(owner, { readOnly: true })
      expect(screen.queryByRole('button', { name: sampleWords.add })).toBeNull()
      expect(screen.queryByRole('link', { name: p.import })).toBeNull()
      expect(screen.getByRole('button', { name: p.manual })).toBeTruthy()
    })
  })

  describe('the logo step', () => {
    const b = s.brand
    const png = new File(['x'], 'logo.png', { type: 'image/png' })

    it('uploads the logo into the storefront brand, keeping the rest, which completes the step and turns it into Change', async () => {
      api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, brand: false } })
      brandApi.loadBrand.mockResolvedValue({ ...savedBrand, logoAssetId: null })
      editorApi.uploadPhoto.mockResolvedValueOnce({ ok: true, assetId: 'logo2' })
      brandApi.saveBrand.mockResolvedValue({})
      await show(owner)
      const setup = setupRegion()
      expect(setup.queryByText(/favicon/i)).toBeNull()
      expect(setup.getByRole('button', { name: b.skip })).toBeTruthy()
      await act(async () => {
        fireEvent.change(setup.getByLabelText(b.logo), { target: { files: [png] } })
      })
      await settle()
      expect(brandApi.saveBrand).toHaveBeenLastCalledWith(expect.objectContaining({ logoAssetId: 'logo2', faviconAssetId: 'fav1', tagline: 'Hand-woven', primaryColour: '#112233' }))
      expect(setup.getByText(new RegExp(b.logoAdded))).toBeTruthy()
      expect(setup.getByLabelText(b.changeLogo)).toBeTruthy()
      expect(setup.getByText('2 of 3')).toBeTruthy()
      expect(setup.queryByRole('button', { name: b.skip })).toBeNull()
    })

    it('lets the logo be skipped, which completes the step', async () => {
      api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, brand: false } })
      brandApi.loadBrand.mockResolvedValue({ ...savedBrand, logoAssetId: null })
      api.skipBrand.mockResolvedValue(undefined)
      await show(owner)
      const setup = setupRegion()
      await act(async () => {
        fireEvent.click(setup.getByRole('button', { name: b.skip }))
      })
      await settle()
      expect(api.skipBrand).toHaveBeenCalledWith(true)
      expect(setup.getByText('2 of 3')).toBeTruthy()
      expect(setup.getByText(b.skipped)).toBeTruthy()
      expect(setup.queryByRole('button', { name: b.skip })).toBeNull()
    })

    it('says so when the skip doesn’t save', async () => {
      api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, brand: false } })
      brandApi.loadBrand.mockResolvedValue({ ...savedBrand, logoAssetId: null })
      api.skipBrand.mockRejectedValue(new Error('down'))
      await show(owner)
      await act(async () => {
        fireEvent.click(setupRegion().getByRole('button', { name: b.skip }))
      })
      await settle()
      expect(setupRegion().getByRole('alert').textContent).toBe(b.skipError)
      expect(setupRegion().getByText('1 of 3')).toBeTruthy()
    })

    it('opens Site settings for a read-only session', async () => {
      api.loadHome.mockResolvedValue({ ...fresh, setup: { ...fresh.setup, brand: false } })
      await show(owner, { readOnly: true })
      expect(setupRegion().queryByLabelText(b.logo)).toBeNull()
      expect(href(s.open)).toBe('/storefront?tab=settings')
    })
  })

  describe('the storefront steps', () => {
    const sf = s.storefront
    const lv = s.live
    const siteOwner: Acting = { ...owner, permissions: [...ownerPermissions, 'storefront.read', 'publish'] }
    const ready: StoreHome = { ...fresh, setup: { category: true, products: true, collections: false, brand: true, brandSkipped: false } }
    const fashion = { key: 'fashion', name: 'Thread', tag: 'Fashion & apparel', description: '', demoUrl: null, current: false, forCategory: true }
    const grocery = { ...fashion, key: 'grocery', name: 'Basket', tag: 'Food & grocery', forCategory: false }
    const overview = (status: string, live: unknown = null, publishing: string | null = null) => ({ status, template: null, live, draft: status === 'not_published' ? { template: 'fashion', changedAt: null, previewReady: true } : null, lastPublish: null, publishing })
    const firstLive = { number: 1, publishedAt: '2026-11-19T08:00:00.000Z', template: 'fashion', portalOrigin: null }
    const freeAddress = { customDomainAllowed: false, domains: [{ host: 'kesari.my-store.one', kind: 'free', primary: true, status: 'live' }] }
    const run = (step: string, checks: unknown[] = []) => ({ id: 'r1', step, version: step === 'live' ? 1 : null, repairAttempts: 0, checks, bisectMessageId: null })
    const liveButton = () => setupRegion().getByRole('button', { name: lv.cta })
    const previewName = `${sf.preview} ${sf.opensInNewTab}`

    it('waits for the category and the logo before it builds, and Make it live waits for the site', async () => {
      api.loadHome.mockResolvedValue({ ...ready, setup: { ...ready.setup, brand: false } })
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValue([grocery, fashion])
      await show(siteOwner)
      expect(setupRegion().getByText(sf.locked)).toBeTruthy()
      expect(setupRegion().getByText(lv.locked)).toBeTruthy()
      expect(setupRegion().queryByRole('button', { name: lv.cta })).toBeNull()
      expect(brandApi.chooseTemplate).not.toHaveBeenCalled()
      expect(setupRegion().getByText('2 of 6')).toBeTruthy()
    })

    it('builds the site on its own from the category’s template, with no Create button', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValue([grocery, fashion])
      brandApi.chooseTemplate.mockResolvedValue('creating')
      await show(siteOwner)
      await settle()
      expect(brandApi.chooseTemplate).toHaveBeenCalledTimes(1)
      expect(brandApi.chooseTemplate).toHaveBeenCalledWith('fashion', true)
      expect(setupRegion().getByText(sf.building)).toBeTruthy()
      expect(setupRegion().queryByRole('button', { name: /Create/ })).toBeNull()
    })

    it('builds from the category’s template once the Owner chooses the category on Home', async () => {
      api.loadHome.mockResolvedValue({ ...ready, setup: { ...ready.setup, category: false } })
      categories.loadShopCategory.mockResolvedValue({ options: [shoes, food], current: null })
      categories.chooseShopCategory.mockResolvedValue(shoes)
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      // No category yet, so no template is the category's; once it's chosen, the API names one.
      brandApi.loadTemplates.mockResolvedValueOnce([grocery, { ...fashion, forCategory: false }]).mockResolvedValue([grocery, fashion])
      brandApi.chooseTemplate.mockResolvedValue('creating')
      await show(siteOwner)
      const setup = setupRegion()
      fireEvent.focus(setup.getByRole('combobox', { name: s.category.picker }))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Footwear' }))
      await act(async () => {
        fireEvent.click(setup.getByRole('button', { name: s.category.save }))
      })
      await settle()
      expect(brandApi.chooseTemplate).toHaveBeenCalledWith('fashion', true)
      expect(setupRegion().queryByRole('link', { name: sf.pickLook })).toBeNull()
    })

    it('says the site can’t be read, with Try again, when the read after choosing the category fails', async () => {
      api.loadHome.mockResolvedValue({ ...ready, setup: { ...ready.setup, category: false } })
      categories.loadShopCategory.mockResolvedValue({ options: [shoes, food], current: null })
      categories.chooseShopCategory.mockResolvedValue(shoes)
      brandApi.loadOverview.mockResolvedValueOnce(overview('not_started')).mockRejectedValueOnce(new Error('down')).mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValueOnce([grocery, { ...fashion, forCategory: false }]).mockResolvedValue([grocery, fashion])
      brandApi.chooseTemplate.mockResolvedValue('creating')
      await show(siteOwner)
      const setup = setupRegion()
      fireEvent.focus(setup.getByRole('combobox', { name: s.category.picker }))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Footwear' }))
      await act(async () => {
        fireEvent.click(setup.getByRole('button', { name: s.category.save }))
      })
      await settle()
      expect(setupRegion().getByText(sf.unavailable)).toBeTruthy()
      expect(setupRegion().queryByRole('link', { name: sf.pickLook })).toBeNull()
      expect(brandApi.chooseTemplate).not.toHaveBeenCalled()
      await act(async () => {
        fireEvent.click(setupRegion().getByRole('button', { name: sf.retry }))
      })
      await settle()
      expect(brandApi.chooseTemplate).toHaveBeenCalledWith('fashion', true)
    })

    it('builds without a logo once the logo step was skipped (#2131)', async () => {
      api.loadHome.mockResolvedValue({ ...ready, setup: { ...ready.setup, brand: false, brandSkipped: true } })
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.chooseTemplate.mockResolvedValue('creating')
      await show(siteOwner)
      await settle()
      expect(brandApi.chooseTemplate).toHaveBeenCalledWith('fashion', true)
      expect(setupRegion().getByText(sf.building)).toBeTruthy()
      expect(setupRegion().queryByRole('alert')).toBeNull()
    })

    it('never builds for a read-only session', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValue([fashion])
      await show(siteOwner, { readOnly: true })
      await settle()
      expect(brandApi.chooseTemplate).not.toHaveBeenCalled()
    })

    it('says the site is being built while it is', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('creating'))
      brandApi.loadTemplates.mockResolvedValue([grocery, fashion])
      await show(siteOwner)
      expect(setupRegion().getByText(sf.building)).toBeTruthy()
      expect(brandApi.chooseTemplate).not.toHaveBeenCalled()
    })

    describe('while the site is being built', () => {
      // Only the 5 s interval is faked, so the screen's own promises and settle() still run.
      beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }))
      afterEach(() => void vi.useRealTimers())
      const tick = () => act(async () => void vi.advanceTimersByTime(5_000))

      it('reads the site again every 5 s and shows the preview once it is made', async () => {
        api.loadHome.mockResolvedValue(ready)
        brandApi.loadTemplates.mockResolvedValue([fashion])
        brandApi.loadOverview.mockResolvedValueOnce(overview('creating')).mockResolvedValueOnce(overview('creating')).mockResolvedValue(overview('not_published'))
        await show(siteOwner)
        expect(setupRegion().getByText(sf.building)).toBeTruthy()
        await tick()
        await settle()
        expect(brandApi.loadOverview).toHaveBeenCalledTimes(3)
        expect(setupRegion().getByText(sf.readyTitle)).toBeTruthy()
        expect(setupRegion().getByRole('button', { name: previewName })).toBeTruthy()
        expect(liveButton()).toBeTruthy()
        expect(setupRegion().getByText('4 of 6')).toBeTruthy()
      })

      it('never lets an older answer replace a newer one', async () => {
        api.loadHome.mockResolvedValue(ready)
        brandApi.loadTemplates.mockResolvedValue([fashion])
        let answerFirst: (o: ReturnType<typeof overview>) => void = () => undefined
        brandApi.loadOverview
          .mockResolvedValueOnce(overview('creating'))
          .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
          .mockResolvedValue(overview('not_published'))
        await show(siteOwner)
        await tick()
        await settle()
        expect(liveButton()).toBeTruthy()
        await act(async () => answerFirst(overview('creating')))
        await settle()
        // The stale "creating" is dropped: the step stays made and no new round of reads starts.
        expect(liveButton()).toBeTruthy()
        expect(brandApi.loadOverview).toHaveBeenCalledTimes(3)
      })

      it('keeps waiting quietly when a read fails, and moves on with the next', async () => {
        api.loadHome.mockResolvedValue(ready)
        brandApi.loadTemplates.mockResolvedValue([fashion])
        brandApi.loadOverview.mockResolvedValueOnce(overview('creating')).mockRejectedValueOnce(new Error('down')).mockResolvedValue(overview('not_published'))
        await show(siteOwner)
        expect(setupRegion().queryByRole('alert')).toBeNull()
        await tick()
        await settle()
        expect(liveButton()).toBeTruthy()
      })
    })

    it('keeps the steps when the site can’t be read, and Try again reads it and builds', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.loadOverview.mockRejectedValueOnce(new Error('down')).mockResolvedValue(overview('not_started'))
      brandApi.chooseTemplate.mockResolvedValue('creating')
      await show(siteOwner)
      expect(setupRegion().getByText(sf.unavailable)).toBeTruthy()
      expect(setupRegion().getByText('3 of 6')).toBeTruthy()
      await act(async () => {
        fireEvent.click(setupRegion().getByRole('button', { name: sf.retry }))
      })
      await settle()
      expect(setupRegion().queryByText(sf.unavailable)).toBeNull()
      expect(brandApi.chooseTemplate).toHaveBeenCalledWith('fashion', true)
    })

    it('says so again when Try again fails too', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.loadOverview.mockRejectedValue(new Error('down'))
      await show(siteOwner)
      await act(async () => {
        fireEvent.click(setupRegion().getByRole('button', { name: sf.retry }))
      })
      await settle()
      expect(setupRegion().getByRole('alert').textContent).toBe(sf.unavailable)
      expect(setupRegion().getByRole('button', { name: sf.retry })).toBeTruthy()
    })

    it('never reads the site once the store has an order, as the checklist is gone', async () => {
      api.loadHome.mockResolvedValue(busy)
      await show(siteOwner)
      expect(screen.queryByText(sf.label)).toBeNull()
      expect(brandApi.loadOverview).not.toHaveBeenCalled()
      expect(brandApi.loadTemplates).not.toHaveBeenCalled()
    })

    it('offers the template gallery when the category has no template of its own', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValue([grocery, { ...fashion, forCategory: false }])
      await show(siteOwner)
      await settle()
      expect(brandApi.chooseTemplate).not.toHaveBeenCalled()
      expect(setupRegion().getByText(sf.noTemplate)).toBeTruthy()
      expect(href(sf.pickLook)).toBe('/storefront?tab=design')
    })

    it('says why the automatic build didn’t start, with Try again', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('not_started'))
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.chooseTemplate.mockRejectedValueOnce(new ApiError('STUDIO_UNAVAILABLE', 'x')).mockResolvedValue('creating')
      await show(siteOwner)
      await settle()
      expect(setupRegion().getByRole('alert').textContent).toBe(messages.storefront.gallery.refused.STUDIO_UNAVAILABLE)
      await act(async () => {
        fireEvent.click(setupRegion().getByRole('button', { name: sf.tryAgain }))
      })
      await settle()
      expect(brandApi.chooseTemplate).toHaveBeenCalledTimes(2)
      expect(setupRegion().getByText(sf.building)).toBeTruthy()
    })

    it('says why the site can’t be made after a failure, and Try again says the API’s reason', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('create_failed'))
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.chooseTemplate.mockRejectedValue(new ApiError('BRAND_NOT_READY', 'x'))
      await show(siteOwner)
      expect(setupRegion().getByRole('alert').textContent).toBe(sf.failed)
      await act(async () => {
        fireEvent.click(setupRegion().getByRole('button', { name: sf.tryAgain }))
      })
      await settle()
      expect(setupRegion().getByRole('alert').textContent).toBe(messages.storefront.gallery.refused.BRAND_NOT_READY)
    })

    it('is done once the site is published, celebrating with a link to the live site', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('same_as_live', firstLive))
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.loadDomains.mockResolvedValue(freeAddress)
      await show(siteOwner)
      expect(setupRegion().getByText('5 of 6')).toBeTruthy()
      expect(setupRegion().getByText(lv.liveTitle)).toBeTruthy()
      expect(setupRegion().getByText(fill(lv.liveAt, { host: 'kesari.my-store.one' }))).toBeTruthy()
      const live = setupRegion().getByRole('link', { name: `${lv.viewLive} ${lv.opensInNewTab}` })
      expect(live.getAttribute('href')).toBe('https://kesari.my-store.one')
      expect(live.getAttribute('target')).toBe('_blank')
    })

    it('is done, opening Storefront, when the live address can’t be read', async () => {
      api.loadHome.mockResolvedValue(ready)
      brandApi.loadOverview.mockResolvedValue(overview('same_as_live', firstLive))
      brandApi.loadTemplates.mockResolvedValue([fashion])
      brandApi.loadDomains.mockRejectedValue(new Error('down'))
      await show(siteOwner)
      expect(setupRegion().getByText('5 of 6')).toBeTruthy()
      expect(href(sf.design)).toBe('/storefront')
    })

    describe('preview and Make it live on Home', () => {
      const made = async () => {
        api.loadHome.mockResolvedValue(ready)
        brandApi.loadTemplates.mockResolvedValue([fashion])
        brandApi.loadOverview.mockResolvedValue(overview('not_published'))
        await show(siteOwner)
      }
      const tab = () => ({ opener: {} as unknown, location: { href: '' }, close: vi.fn() })

      it('opens the signed preview link in a new tab that carries nothing back', async () => {
        const opened = tab()
        const open = vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window)
        brandApi.previewLink.mockResolvedValue('https://kesari-preview.my-store.one/__open?t=signed')
        await made()
        await act(async () => {
          fireEvent.click(setupRegion().getByRole('button', { name: previewName }))
        })
        expect(open).toHaveBeenCalledWith('', '_blank')
        expect(opened.opener).toBeNull()
        expect(opened.location.href).toBe('https://kesari-preview.my-store.one/__open?t=signed')
        expect(href(sf.design)).toBe('/storefront?tab=design')
        open.mockRestore()
      })

      it('closes the tab and says why when the preview can’t open', async () => {
        const opened = tab()
        const open = vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window)
        brandApi.previewLink.mockRejectedValue(new ApiError('NOT_CONNECTED', 'x'))
        await made()
        await act(async () => {
          fireEvent.click(setupRegion().getByRole('button', { name: previewName }))
        })
        expect(opened.close).toHaveBeenCalled()
        expect(setupRegion().getByRole('alert').textContent).toBe(messages.storefront.studio.preview.refused.NOT_CONNECTED)
        open.mockRestore()
      })

      it('says the preview is getting ready until the draft has one', async () => {
        api.loadHome.mockResolvedValue(ready)
        brandApi.loadTemplates.mockResolvedValue([fashion])
        brandApi.loadOverview.mockResolvedValue({ ...overview('not_published'), draft: { template: 'fashion', changedAt: null, previewReady: false } })
        await show(siteOwner)
        expect(setupRegion().queryByRole('button', { name: previewName })).toBeNull()
        expect(setupRegion().getByText(sf.previewGetting)).toBeTruthy()
        expect(liveButton()).toBeTruthy()
      })

      it('makes it live from Home, follows the publish, then is done with the live site', async () => {
        await made()
        studioApi.publishDesign.mockResolvedValue('r1')
        studioApi.loadPublishRun.mockResolvedValue(run('live'))
        brandApi.loadOverview.mockResolvedValue(overview('same_as_live', firstLive))
        brandApi.loadDomains.mockResolvedValue(freeAddress)
        await act(async () => {
          fireEvent.click(liveButton())
        })
        await settle()
        expect(studioApi.publishDesign).toHaveBeenCalledTimes(1)
        expect(studioApi.loadPublishRun).toHaveBeenCalledWith('r1')
        expect(setupRegion().getByText('5 of 6')).toBeTruthy()
        expect(setupRegion().getByRole('link', { name: `${lv.viewLive} ${lv.opensInNewTab}` }).getAttribute('href')).toBe('https://kesari.my-store.one')
      })

      it('says what failed when the publish isn’t taken live, and offers Make it live again', async () => {
        await made()
        studioApi.publishDesign.mockResolvedValue('r1')
        studioApi.loadPublishRun.mockResolvedValue(run('failed', [{ name: 'links', passed: false, words: 'A link on your home page is broken.' }]))
        await act(async () => {
          fireEvent.click(liveButton())
        })
        await settle()
        expect(setupRegion().getByRole('alert').textContent).toContain('A link on your home page is broken.')
        expect((liveButton() as HTMLButtonElement).disabled).toBe(false)
      })

      it('stops and blames us, not the site, when the build ended without a verdict', async () => {
        await made()
        studioApi.publishDesign.mockResolvedValue('r1')
        studioApi.loadPublishRun.mockResolvedValue({ ...run('failed'), error: 'build_stopped' })
        await act(async () => {
          fireEvent.click(liveButton())
        })
        await settle()
        const { stopped, unchanged } = messages.storefront.studio.publish
        expect(setupRegion().getByRole('alert').textContent).toContain(`${stopped} ${unchanged}`)
        expect((liveButton() as HTMLButtonElement).disabled).toBe(false)
      })

      it('says why a publish can’t start', async () => {
        await made()
        studioApi.publishDesign.mockRejectedValue(new ApiError('STUDIO_QUEUED', 'x'))
        await act(async () => {
          fireEvent.click(liveButton())
        })
        expect(setupRegion().getByRole('alert').textContent).toBe(messages.storefront.studio.publish.refused.STUDIO_QUEUED)
        expect(studioApi.loadPublishRun).not.toHaveBeenCalled()
      })

      it('follows a publish already under way when Home opens', async () => {
        api.loadHome.mockResolvedValue(ready)
        brandApi.loadTemplates.mockResolvedValue([fashion])
        brandApi.loadOverview.mockResolvedValue(overview('not_published', null, 'r9'))
        studioApi.loadPublishRun.mockReturnValue(new Promise(() => undefined))
        await show(siteOwner)
        expect(setupRegion().getByText(lv.going)).toBeTruthy()
        expect(setupRegion().queryByRole('button', { name: lv.cta })).toBeNull()
        expect(studioApi.loadPublishRun).toHaveBeenCalledWith('r9')
      })

      it('says when the publish can’t be read, and Check again reads it and follows it to done', async () => {
        await made()
        studioApi.publishDesign.mockResolvedValue('r1')
        studioApi.loadPublishRun.mockRejectedValue(new ApiError('FORBIDDEN', 'x'))
        await act(async () => {
          fireEvent.click(liveButton())
        })
        await settle()
        expect(setupRegion().getByText(lv.lost)).toBeTruthy()
        expect(setupRegion().queryByText(lv.going)).toBeNull()
        expect(setupRegion().queryByRole('button', { name: lv.cta })).toBeNull()

        studioApi.loadPublishRun.mockResolvedValue(run('live'))
        brandApi.loadOverview.mockResolvedValue(overview('same_as_live', firstLive))
        brandApi.loadDomains.mockResolvedValue(freeAddress)
        await act(async () => {
          fireEvent.click(setupRegion().getByRole('button', { name: lv.checkAgain }))
        })
        await settle()
        expect(studioApi.loadPublishRun).toHaveBeenCalledTimes(2)
        expect(setupRegion().getByRole('link', { name: `${lv.viewLive} ${lv.opensInNewTab}` }).getAttribute('href')).toBe('https://kesari.my-store.one')
      })
    })

    it('is not on a seat that can’t publish, which never reads the site', async () => {
      api.loadHome.mockResolvedValue(ready)
      await show(owner)
      expect(screen.queryByText(sf.label)).toBeNull()
      expect(screen.queryByText(lv.label)).toBeNull()
      expect(brandApi.loadOverview).not.toHaveBeenCalled()
    })
  })

  it('sends a supplier to its products without asking for Home', async () => {
    await show(supplier)
    expect(screen.getByRole('heading', { name: words.denied.title })).toBeTruthy()
    expect(href(words.denied.action)).toBe('/products')
    expect(api.loadHome).not.toHaveBeenCalled()
  })

  it('says a read-only store is view-only', async () => {
    api.loadHome.mockResolvedValue(busy)
    await show(owner, { readOnly: true })
    expect(screen.getByText(words.readOnly)).toBeTruthy()
  })

  it('shows the error with a retry that loads again', async () => {
    api.loadHome.mockRejectedValueOnce(new Error('down'))
    await show(owner)
    expect(screen.getByRole('heading', { name: words.error.title })).toBeTruthy()
    api.loadHome.mockResolvedValueOnce(busy)
    fireEvent.click(screen.getByRole('button', { name: words.error.retry }))
    await settle()
    expect(screen.getByText('Delhivery stopped working')).toBeTruthy()
  })

  it('loads the new store’s Home when the switcher opens another store on Home', async () => {
    api.loadHome.mockResolvedValueOnce(busy).mockResolvedValueOnce({ ...fresh, setup: { ...fresh.setup, category: false } })
    let acting = owner
    const router = await show(() => acting)
    expect(screen.getByText('Delhivery stopped working')).toBeTruthy()
    acting = { ...owner, store: { id: 's2', name: 'Aurelia Home' } }
    await act(async () => router.invalidate())
    await settle()
    expect(api.loadHome).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Delhivery stopped working')).toBeNull()
    expect(screen.getByRole('region', { name: words.setup.title })).toBeTruthy()
  })

  it('never lets a slow answer for the seat before replace the latest one', async () => {
    let answerFirst: (home: StoreHome) => void = () => undefined
    api.loadHome.mockReturnValueOnce(new Promise<StoreHome>((resolve) => (answerFirst = resolve))).mockResolvedValueOnce(forManager)
    let acting = owner
    const router = await show(() => acting)
    expect(screen.getByText(words.loading)).toBeTruthy()
    acting = manager
    await act(async () => router.invalidate())
    await settle()
    expect(screen.getByRole('link', { name: /orders to pack and ship/ })).toBeTruthy()
    await act(async () => answerFirst(busy))
    expect(screen.queryByText('Delhivery stopped working')).toBeNull()
  })
})
