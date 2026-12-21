// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Provided, shopAnswering } from '../../test/shop'
import { formatMoney } from '../pricing/money'
import { rememberListing } from './origin'
import { useProduct } from './product'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
beforeEach(() => history.replaceState(null, '', '/'))

const usd = (amount: number) => ({ amount: String(amount), currency: 'USD' })
const tee = {
  id: 'p1',
  name: 'Organic Cotton Tee',
  slug: 'organic-cotton-tee',
  description: 'Soft, heavyweight organic cotton.',
  highlights: ['Pre-washed'],
  inStock: true,
  price: usd(2800),
  compareAt: usd(3400),
  maxPrice: usd(3200),
  badges: [{ label: 'Bestseller', tone: null }, { label: '', tone: null }],
  photos: [
    { alt: 'Front', versionId: null, image: { url: 'https://shop.example/shop-api/assets/a' } },
    { alt: 'Sage', versionId: 'v-sage-m', image: { url: 'https://shop.example/shop-api/assets/b' } },
    { alt: 'No address', versionId: null, image: null },
  ],
  video: null,
  options: [
    { id: 'colour', name: 'Colour', values: [{ id: 'sand', name: 'Sand' }, { id: 'sage', name: 'Sage' }] },
    { id: 'size', name: 'Size', values: [{ id: 's', name: 'S' }, { id: 'm', name: 'M' }] },
  ],
  versions: [
    { id: 'v-sand-s', name: null, choices: [{ optionId: 'colour', valueId: 'sand' }, { optionId: 'size', valueId: 's' }], price: usd(2800), compareAt: usd(3400), inStock: true, available: 4 },
    { id: 'v-sand-m', name: null, choices: [{ optionId: 'colour', valueId: 'sand' }, { optionId: 'size', valueId: 'm' }], price: usd(2800), compareAt: null, inStock: false, available: 0 },
    { id: 'v-sage-m', name: null, choices: [{ optionId: 'colour', valueId: 'sage' }, { optionId: 'size', valueId: 'm' }], price: usd(3200), compareAt: null, inStock: true, available: null },
  ],
  specs: [],
  faqs: [],
  compliance: [
    { region: 'ALL', field: 'origin', value: 'India' },
    { region: 'US', field: 'origin', value: 'Made in India' },
    { region: 'US', field: 'fibre', value: '100% cotton' },
    { region: 'IN', field: 'care', value: 'Hand wash' },
    { region: 'ALL', field: 'importer', value: 'Juniper Ltd' },
  ],
  returns: null,
  warranty: null,
  seoTitle: null,
  seoDescription: 'A tee for every day.',
  related: [],
}
const answer = (product: unknown) => ({ data: { product, store: { marketId: 'm-us', markets: [{ id: 'm-us', countries: ['US'] }, { id: 'm-in', countries: ['IN'] }] } } })

const Page = () => {
  const p = useProduct()
  return (
    <div>
      <h1>{p.product?.name ?? p.status}</h1>
      <p data-testid="price">
        {p.from ? 'From ' : ''}
        {p.price ? formatMoney(p.price, 'en-US') : ''} {p.compareAt ? formatMoney(p.compareAt, 'en-US') : ''}
      </p>
      <p data-testid="listing">{p.listing ? `${p.listing.name ?? 'All'}>${p.listing.href}` : 'none'}</p>
      <p data-testid="max">{p.maxPrice ? formatMoney(p.maxPrice, 'en-US') : 'none'}</p>
      <p data-testid="stock">{p.stock ? `${p.stock.inStock}:${p.stock.available}` : ''}</p>
      <p data-testid="sold-here">{String(p.soldHere)}</p>
      <p data-testid="missing">{p.missing.map((m) => m.name).join()}</p>
      <p data-testid="photos">{p.photos.map((ph) => `${ph.alt}${ph.main ? '*' : ''}`).join()}</p>
      <p data-testid="legal">{p.product?.legal.map((l) => `${l.title}=${l.body}`).join('|')}</p>
      <p data-testid="badges">{p.product?.badges.map((b) => b.label).join()}</p>
      <p data-testid="description">{String(p.product?.description)}</p>
      <p data-testid="chart">{p.product?.sizeChart ? JSON.stringify(p.product.sizeChart) : 'none'}</p>
      {p.options.map((o) =>
        o.values.map((v) => (
          <button key={v.id} type="button" onClick={() => p.choose(o.id, v.id)} data-state={`${v.selected ? 'on' : 'off'}-${v.available ? 'ok' : 'gone'}`}>
            {v.name}
          </button>
        )),
      )}
    </div>
  )
}

const state = (name: string) => screen.getByText(name).getAttribute('data-state')

describe('useProduct', () => {
  it('shows the product the address names, priced "from" until every option is chosen', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    const asked = shopAnswering(() => answer(tee))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(asked[0]?.variables).toEqual({ slug: 'organic-cotton-tee' })
    expect(screen.getByTestId('price').textContent).toBe('From $28.00 $34.00')
    expect(screen.getByTestId('missing').textContent).toBe('Colour,Size')
    expect(screen.getByTestId('photos').textContent).toBe('Front*,Sage')
    expect(screen.getByTestId('badges').textContent).toBe('Bestseller')
    // The head follows in an effect, which a loaded runner can run after the name shows.
    await waitFor(() => expect(document.title).toBe('Organic Cotton Tee'))
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('A tee for every day.')
  })

  it('gives the highest price until a version is chosen, and none when the prices are equal or in two currencies (#1330)', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    shopAnswering(() => answer(tee))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(screen.getByTestId('max').textContent).toBe('$32.00')
    act(() => screen.getByText('Sage').click())
    act(() => screen.getByText('M').click())
    expect(screen.getByTestId('price').textContent).toBe('$32.00 ')
    expect(screen.getByTestId('max').textContent).toBe('none')
    cleanup()
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    for (const maxPrice of [usd(2800), { amount: '3200', currency: 'EUR' }, null]) {
      shopAnswering(() => answer({ ...tee, maxPrice }))
      render(<Provided><Page /></Provided>)
      await screen.findByText('Organic Cotton Tee')
      expect(screen.getByTestId('max').textContent).toBe('none')
      expect(screen.getByTestId('price').textContent).toBe('$28.00 $34.00')
      cleanup()
    }
  })

  it('reads the size chart the Shop API returns, and has none for a product without one or with an empty one (#1326)', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    const chart = { name: 'Tops & shirts', unit: 'cm', measurements: ['Chest', 'Length'], rows: [{ size: 'S', values: ['86', '68'] }, { size: 'M', values: ['91', '70'] }, { size: '', values: ['1', '1'] }] }
    const asked = shopAnswering(() => answer({ ...tee, sizeChart: chart }))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(asked[0]?.query).toContain('sizeChart { name unit measurements rows { size values } }')
    expect(JSON.parse(screen.getByTestId('chart').textContent ?? '')).toEqual({ name: 'Tops & shirts', unit: 'cm', measurements: ['Chest', 'Length'], rows: [{ size: 'S', values: ['86', '68'] }, { size: 'M', values: ['91', '70'] }] })
    cleanup()
    for (const sizeChart of [null, { ...chart, rows: [] }, { ...chart, measurements: [] }]) {
      shopAnswering(() => answer({ ...tee, sizeChart }))
      render(<Provided><Page /></Provided>)
      await screen.findByText('Organic Cotton Tee')
      expect(screen.getByTestId('chart').textContent).toBe('none')
      cleanup()
    }
  })

  it.each(['<p></p>', '<p><br></p>', '  ', '<script>x()</script>'])('treats the description %j as none, so no empty section and no empty description in the head (#1216)', async (blank) => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    shopAnswering(() => answer({ ...tee, description: blank, seoDescription: null }))
    render(<Provided mode="live"><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(screen.getByTestId('description').textContent).toBe('null')
    await waitFor(() => expect(document.title).toBe('Organic Cotton Tee'))
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content') ?? '').toBe('')
  })

  it('keeps a partial choice in the page and gives a complete one its version address', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    shopAnswering(() => answer(tee))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    act(() => screen.getByText('Sand').click())
    expect(location.pathname).toBe('/products/organic-cotton-tee/')
    expect(screen.getByTestId('missing').textContent).toBe('Size')
    // M in sand is sold out; the sage M is still there.
    expect([state('S'), state('M'), state('Sage')]).toEqual(['off-ok', 'off-gone', 'off-ok'])
    act(() => screen.getByText('M').click())
    expect(location.pathname).toBe('/products/organic-cotton-tee/v-sand-m/')
    expect(screen.getByTestId('stock').textContent).toBe('false:0')
    act(() => screen.getByText('Sage').click())
    expect(location.pathname).toBe('/products/organic-cotton-tee/v-sage-m/')
    expect(screen.getByTestId('price').textContent).toBe('$32.00 ')
    expect(screen.getByTestId('photos').textContent).toBe('Sage*,Front')
  })

  it('says a product the market does not sell can’t be bought, and draws its options as before (#1990)', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    const asked = shopAnswering(() => answer({ ...tee, soldHere: false }))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(asked[0]?.query).toContain('soldHere')
    expect(screen.getByTestId('sold-here').textContent).toBe('false')
    expect(screen.getByTestId('stock').textContent).toBe('false:null')
    expect(screen.getByTestId('price').textContent).toBe('From $28.00 $34.00')
    act(() => screen.getByText('Sand').click())
    act(() => screen.getByText('S').click())
    expect(screen.getByTestId('stock').textContent).toBe('false:4')
    expect([state('Sand'), state('S')]).toEqual(['on-ok', 'on-ok'])
  })

  it('says a version with no price here can’t be bought, and still sells one that has a price (#2048)', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    const versions = tee.versions.map((v) => (v.id === 'v-sand-s' ? { ...v, price: null, compareAt: null } : v))
    shopAnswering(() => answer({ ...tee, soldHere: true, versions }))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(screen.getByTestId('sold-here').textContent).toBe('true')
    act(() => screen.getByText('Sand').click())
    act(() => screen.getByText('S').click())
    expect(screen.getByTestId('sold-here').textContent).toBe('false')
    expect(screen.getByTestId('stock').textContent).toBe('false:4')
    expect(screen.getByTestId('price').textContent?.trim()).toBe('')
    act(() => screen.getByText('M').click())
    act(() => screen.getByText('Sage').click())
    expect(screen.getByTestId('sold-here').textContent).toBe('true')
    expect(screen.getByTestId('stock').textContent).toBe('true:null')
  })

  it.each([true, undefined])('sells it as before when soldHere is %s: an answer recorded before #1990 has none', async (soldHere) => {
    history.replaceState(null, '', '/products/organic-cotton-tee/v-sand-s/')
    shopAnswering(() => answer({ ...tee, soldHere }))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(screen.getByTestId('sold-here').textContent).toBe('true')
    expect(screen.getByTestId('stock').textContent).toBe('true:4')
  })

  it('opens a version address with that version chosen, and keeps the canonical on the product', async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/v-sand-s/')
    shopAnswering(() => answer(tee))
    render(<Provided mode="live"><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect([state('Sand'), state('S')]).toEqual(['on-ok', 'on-ok'])
    expect(screen.getByTestId('stock').textContent).toBe('true:4')
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${location.origin}/products/organic-cotton-tee/`)
  })

  it('puts a photo several versions share first for each of them: on its address and as the colour changes (#1820)', async () => {
    const both = (colour: string) => ['s', 'm'].map((size) => `v-${colour}-${size}`)
    const shared = {
      ...tee,
      photos: [
        { alt: 'Sand', versionId: null, versionIds: both('sand'), image: { url: 'https://shop.example/shop-api/assets/sand' } },
        { alt: 'Sage', versionId: null, versionIds: both('sage'), image: { url: 'https://shop.example/shop-api/assets/sage' } },
      ],
      versions: ['sand', 'sage'].flatMap((colour) =>
        ['s', 'm'].map((size) => ({ id: `v-${colour}-${size}`, name: null, choices: [{ optionId: 'colour', valueId: colour }, { optionId: 'size', valueId: size }], price: usd(colour === 'sage' ? 3200 : 2800), compareAt: null, inStock: true, available: null })),
      ),
    }
    history.replaceState(null, '', '/products/organic-cotton-tee/v-sage-s/')
    shopAnswering(() => answer(shared))
    render(<Provided mode="live"><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(screen.getByTestId('photos').textContent).toBe('Sage*,Sand')
    expect([state('Sage'), state('S')]).toEqual(['on-ok', 'on-ok'])
    expect(screen.getByTestId('price').textContent).toBe('$32.00 ')
    act(() => screen.getByText('M').click())
    expect(screen.getByTestId('photos').textContent).toBe('Sage*,Sand')
    act(() => screen.getByText('Sand').click())
    expect(location.pathname).toBe('/products/organic-cotton-tee/v-sand-m/')
    expect(screen.getByTestId('photos').textContent).toBe('Sand*,Sage')
  })

  it("gives the legal details of the shopper's market, over the ones for everywhere", async () => {
    history.replaceState(null, '', '/products/organic-cotton-tee/')
    shopAnswering(() => answer(tee))
    render(<Provided><Page /></Provided>)
    await screen.findByText('Organic Cotton Tee')
    expect(screen.getByTestId('legal').textContent).toBe('Country of origin=Made in India|Fibre content=100% cotton|Product information=Juniper Ltd')
  })

  it('knows the listing the shopper came from: a collection, All products, and none from search or a direct visit (#1764)', async () => {
    const navigation = vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'navigate' } as PerformanceNavigationTiming])
    const referrer = vi.spyOn(document, 'referrer', 'get')
    const open = async (from: string) => {
      history.replaceState(null, '', '/products/organic-cotton-tee/')
      referrer.mockReturnValue(from)
      shopAnswering(() => answer(tee))
      render(<Provided><Page /></Provided>)
      await screen.findByText('Organic Cotton Tee')
      const shown = screen.getByTestId('listing').textContent
      cleanup()
      return shown
    }
    rememberListing({ href: '/collections/swaddles/', name: 'Swaddles' })
    expect(await open(`${location.origin}/collections/swaddles/`)).toBe('Swaddles>/collections/swaddles/')
    rememberListing({ href: '/collections/all/', name: null })
    expect(await open(`${location.origin}/collections/all/`)).toBe('All>/collections/all/')
    expect(await open(`${location.origin}/search/?q=tee`)).toBe('none')
    expect(await open('')).toBe('none')
    navigation.mockRestore()
    referrer.mockRestore()
    sessionStorage.clear()
  })

  it('names a product the store has not got as missing, and an outage as an error with its code', async () => {
    history.replaceState(null, '', '/products/gone/')
    shopAnswering(() => answer(null))
    render(<Provided><Page /></Provided>)
    await screen.findByText('missing')
    cleanup()
    shopAnswering(() => ({ errors: [{ message: 'Down', extensions: { code: 'UNAVAILABLE' } }] }))
    render(<Provided><Page /></Provided>)
    await screen.findByText('error')
  })
})
