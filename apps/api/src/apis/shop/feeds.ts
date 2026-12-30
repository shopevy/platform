import { toMajor, type Money } from '#core/money'
import type { ReturnPolicy } from '#db/scoped/agentSettings'
import type { ShopProductView } from '#engine/modules/storefront/index'
import { shopOf, type ShopContext } from './access'
import { assetUrl, plannedCatalogOf } from './catalog'

// A store's product feeds (docs/api/AGENTS.md §8): Google Merchant Center's RSS and a JSON feed with the fields OpenAI's
// product feed takes, one item per version, from the Shop API's own catalogue. Built when asked, kept per catalogue version.

export const feedPaths = { google: '/feeds/google.xml', json: '/feeds/products.json' } as const
export const isFeedPath = (pathname: string) => pathname === feedPaths.google || pathname === feedPaths.json

/** As many products as a live build records (apps/api/src/apis/shop/record.ts): a feed holds no more, and names its next page when there are more. */
export const maxFeedProducts = 1000

export interface FeedCache {
  match: (key: Request) => Promise<Response | undefined>
  put: (key: Request, response: Response) => Promise<void>
}

interface FeedItem {
  id: string
  groupId: string
  title: string
  description: string
  link: string
  image: string | null
  price: Money
  salePrice: Money | null
  inStock: boolean
  brand: string | null
  gtin: string | null
  sku: string | null
}

const plain = (html: string, max: number) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] ?? c)
const amount = (m: Money) => `${toMajor(m)} ${m.currency}`

const itemsOf = (ctx: ShopContext, product: ShopProductView): FeedItem[] =>
  product.versions.flatMap((v) => {
    if (!v.price) return []
    // A compare-at price above today's is the regular price, today's the sale (Google's price and sale_price).
    const onSale = v.compareAt !== null && v.compareAt.amount > v.price.amount
    const photo = product.photos.find((p) => p.versionIds.includes(v.id)) ?? product.photos[0]
    const single = product.versions.length === 1
    return [{
      id: v.id,
      groupId: product.id,
      title: (single || !v.name ? product.name : `${product.name} - ${v.name}`).slice(0, 150),
      description: plain(product.description, 5000),
      link: single ? `${ctx.origin}/products/${product.slug}/` : `${ctx.origin}/products/${product.slug}/${v.id}/`,
      image: photo ? assetUrl(ctx, photo.assetId) : null,
      price: onSale && v.compareAt ? v.compareAt : v.price,
      salePrice: onSale ? v.price : null,
      inStock: v.inStock,
      brand: product.brand,
      gtin: v.gtin,
      sku: v.sku,
    }]
  })

const googleFeed = (store: string, origin: string, items: FeedItem[], next: string | null) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>',
    `<title>${xml(store)}</title><link>${xml(origin)}/</link><description>${xml(store)}</description>${next ? `<atom:link rel="next" href="${xml(next)}"/>` : ''}`,
    ...items.map((i) =>
      [
        '<item>',
        `<g:id>${i.id}</g:id><g:item_group_id>${i.groupId}</g:item_group_id><title>${xml(i.title)}</title><description>${xml(i.description)}</description>`,
        `<link>${xml(i.link)}</link>`,
        i.image ? `<g:image_link>${xml(i.image)}</g:image_link>` : '',
        `<g:price>${amount(i.price)}</g:price>`,
        i.salePrice ? `<g:sale_price>${amount(i.salePrice)}</g:sale_price>` : '',
        `<g:availability>${i.inStock ? 'in_stock' : 'out_of_stock'}</g:availability><g:condition>new</g:condition>`,
        i.brand ? `<g:brand>${xml(i.brand)}</g:brand>` : '',
        i.gtin ? `<g:gtin>${i.gtin}</g:gtin>` : '',
        i.sku ? `<g:mpn>${xml(i.sku)}</g:mpn>` : '',
        // No brand with neither GTIN nor MPN: Google is told there's no identifier rather than shown a made-up one.
        !i.gtin && !(i.brand && i.sku) ? '<g:identifier_exists>no</g:identifier_exists>' : '',
        '</item>',
      ].join(''),
    ),
    '</channel></rss>',
    '',
  ].join('\n')

const jsonFeed = (store: string, origin: string, items: FeedItem[], returns: ReturnPolicy | null, next: string | null, at: Date) =>
  JSON.stringify({
    seller: { name: store, url: `${origin}/`, mcp: `${origin}/mcp` },
    return_policy: returns ? { accepted: returns.accepted, window_days: returns.windowDays, return_shipping_paid_by: returns.shippingPaidBy, refund_method: returns.refundMethod } : null,
    generated_at: at.toISOString(),
    // Null on the last page: a consumer that stops at a page naming another knows it has part of the catalogue.
    next_page: next,
    products: items.map((i) => ({
      id: i.id,
      item_group_id: i.groupId,
      title: i.title,
      description: i.description,
      link: i.link,
      image_link: i.image,
      price: amount(i.price),
      sale_price: i.salePrice ? amount(i.salePrice) : null,
      availability: i.inStock ? 'in_stock' : 'out_of_stock',
      brand: i.brand,
      gtin: i.gtin,
      mpn: i.sku,
      condition: 'new',
      enable_search: true,
      enable_checkout: false,
    })),
  })

/** One feed page of the products a shopper here can see, and the cursor of the next; null for a cursor that isn't the catalogue's. */
const productsOf = async (ctx: ShopContext, from: string | null, most: number): Promise<{ products: ShopProductView[]; next: string | null } | null> => {
  const catalog = await plannedCatalogOf(ctx)
  const all: ShopProductView[] = []
  let after = from
  do {
    const page = await catalog.products({ first: Math.min(50, most - all.length), after })
    if (!page.ok) return null
    all.push(...page.value.nodes)
    after = page.value.pageInfo.hasNextPage ? page.value.pageInfo.endCursor : null
  } while (after && all.length < most)
  return { products: all, next: after }
}

export const handleFeed = async (request: Request, url: URL, ctx: ShopContext, deps: { cache: FeedCache | null; returnPolicy: () => Promise<ReturnPolicy | null>; keep: (work: Promise<void>) => void; maxProducts?: number }): Promise<Response> => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  const { shopper } = shopOf(ctx)
  if (!shopper.available || shopper.preview) return new Response(null, { status: 404 })
  // A catalogue change moves the version, so a feed is never served past an edit; prices converted daily move it too.
  // The JSON feed's return policy is a setting, not catalogue, so it is read first and keys the cache as well.
  const returns = url.pathname === feedPaths.google ? null : await deps.returnPolicy()
  const after = url.searchParams.get('after')
  if (after !== null && (after === '' || after.length > 300)) return new Response(null, { status: 400 })
  const key = new Request(`https://shop-feed.invalid/${[shopper.context.storeId, shopper.catalogVersion, url.hostname.toLowerCase(), shopper.currency, url.pathname, JSON.stringify(returns), after ?? ''].map(encodeURIComponent).join('/')}`)
  const kept = deps.cache ? await deps.cache.match(key) : undefined
  if (kept) return kept
  const store = shopper.storeName ?? url.hostname
  const page = await productsOf(ctx, after, deps.maxProducts ?? maxFeedProducts)
  if (!page) return new Response(null, { status: 400 })
  const items = page.products.flatMap((p) => itemsOf(ctx, p))
  const next = page.next ? `${url.origin}${url.pathname}?after=${encodeURIComponent(page.next)}` : null
  const body = url.pathname === feedPaths.google ? googleFeed(store, url.origin, items, next) : jsonFeed(store, url.origin, items, returns, next, ctx.now())
  const response = new Response(body, {
    headers: { 'content-type': url.pathname === feedPaths.google ? 'application/xml; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  })
  if (deps.cache) deps.keep(deps.cache.put(key, response.clone()))
  return response
}
