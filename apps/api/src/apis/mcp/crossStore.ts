import type { ShopDomain } from '#core/shopHosts'
import type postgres from 'postgres'
import { z } from 'zod'
import { toMajor } from '#core/money'
import { selectCrossStoreOffers, type CrossStoreAfter, type CrossStoreOfferRow } from '#db/scoped/crossStore'
import { withSystemScope } from '#db/scoped/index'
import { answerRpc, type RpcTool } from './rpc'

// The cross-store MCP server on the shop domain's own address (docs/api/AGENTS.md §6): read-only, over stores that opted
// in. It finds and compares; each offer names its store's own MCP server, where the cart, delivery quote and payment link
// are made. No customer data and no cart cross stores.

const gtin = z.string().regex(/^[0-9]{8,14}$/)

const offersOut = (rows: CrossStoreOfferRow[]) =>
  rows.map((r) => ({
    store: r.store_name,
    store_country: r.country,
    store_mcp: r.store_host ? `https://${r.store_host}/mcp` : null,
    product_url: r.store_host ? `https://${r.store_host}/products/${r.slug}/` : null,
    product_id: r.product_id,
    variant_id: r.version_id,
    name: r.version_name ? `${r.product_name} (${r.version_name})` : r.product_name,
    brand: r.brand,
    gtin: r.gtin,
    price: { amount: toMajor({ amount: BigInt(r.amount), currency: r.currency }), currency: r.currency },
    in_stock: r.in_stock,
    updated_at: r.updated_at,
  }))

const after = z.object({ currency: z.string().length(3), amount: z.string().regex(/^[0-9]{1,18}$/), storeId: z.uuid(), versionId: z.uuid() })
const cursorOf = (row: CrossStoreOfferRow): string => btoa(JSON.stringify({ currency: row.currency, amount: row.amount, storeId: row.store_id, versionId: row.version_id }))
const afterOf = (cursor: string | undefined): CrossStoreAfter | null | 'bad' => {
  if (!cursor) return null
  const parsed = after.safeParse((() => { try { return JSON.parse(atob(cursor)) as unknown } catch { return null } })())
  return parsed.success ? parsed.data : 'bad'
}
const badCursor = { structured: { error: 'INVALID_INPUT', message: 'That cursor is not one this server gave. Search again without it.' }, isError: true }

const tooBroad = { structured: { error: 'TOO_BROAD', message: 'That search took too long. Add a brand, a country or more words, or use a GTIN.' }, isError: true }
/** Postgres stopped the read at its time limit (query_canceled). */
const stopped = (error: unknown): null => {
  if (error instanceof Error && 'code' in error && error.code === '57014') return null
  throw error
}

/** One page and where the next starts: a row past the page says there is one. Null when the read ran too long. */
const paged = async (read: (limit: number) => Promise<CrossStoreOfferRow[]>, limit: number) => {
  const rows = await read(limit + 1).catch(stopped)
  if (!rows) return null
  const page = rows.slice(0, limit)
  const last = page.at(-1)
  return { offers: offersOut(page), next_cursor: rows.length > limit && last ? cursorOf(last) : null }
}

// Anyone may ask, and a search reads every opted-in store's products (§6): one that runs long is stopped.
const readMs = 3000
const readOffers = (sql: postgres.Sql, q: Parameters<typeof selectCrossStoreOffers>[1], shopDomain: ShopDomain | null) =>
  withSystemScope(sql, async (tx) => {
    await tx`select set_config('statement_timeout', ${String(readMs)}, true)`
    return selectCrossStoreOffers(tx, q, shopDomain)
  })

const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false })

export const crossStoreTools = (sql: postgres.Sql, shopDomain: ShopDomain | null): RpcTool[] => [
  {
    name: 'search_across_stores',
    description: 'Find a product across the stores on this platform that list themselves for comparison. Each offer gives its store’s own MCP address: use it for delivery quotes, cart and checkout.',
    annotations: readOnly('Search across stores'),
    input: z.object({ query: z.string().trim().min(2).max(100).optional(), brand: z.string().trim().min(1).max(120).optional(), gtin: gtin.optional(), country: z.string().length(2).optional(), limit: z.number().int().min(1).max(50).optional(), cursor: z.string().max(400).optional() }),
    run: async (input) => {
      const i = input as { query?: string; brand?: string; gtin?: string; country?: string; limit?: number; cursor?: string }
      if (!i.query && !i.gtin && !i.brand) return { structured: { error: 'INVALID_INPUT', message: 'Give a query, a brand or a GTIN.' }, isError: true }
      const from = afterOf(i.cursor)
      if (from === 'bad') return badCursor
      const page = await paged((limit) => readOffers(sql, { search: i.query ?? null, gtin: i.gtin ?? null, brand: i.brand ?? null, country: i.country?.toUpperCase() ?? null, after: from, limit }, shopDomain), i.limit ?? 20)
      if (!page) return tooBroad
      return { structured: page, isError: false }
    },
  },
  {
    name: 'compare_offers',
    description: 'Every listed store’s offer for one product, matched by GTIN (barcode), or by brand and model words, cheapest first in each currency. Prices exclude delivery: call get_delivery_quote on each store_mcp for the landed price.',
    annotations: readOnly('Compare offers'),
    input: z.object({ gtin: gtin.optional(), brand: z.string().trim().min(1).max(120).optional(), model: z.string().trim().min(1).max(100).optional(), country: z.string().length(2).optional(), cursor: z.string().max(400).optional() }),
    run: async (input) => {
      const i = input as { gtin?: string; brand?: string; model?: string; country?: string; cursor?: string }
      if (!i.gtin && !(i.brand && i.model)) return { structured: { error: 'INVALID_INPUT', message: 'Give a GTIN, or a brand and a model.' }, isError: true }
      const from = afterOf(i.cursor)
      if (from === 'bad') return badCursor
      const page = await paged((limit) => readOffers(sql, { search: i.gtin ? null : (i.model ?? null), gtin: i.gtin ?? null, brand: i.gtin ? null : (i.brand ?? null), country: i.country?.toUpperCase() ?? null, after: from, limit }, shopDomain), 50)
      if (!page) return tooBroad
      return { structured: { matched_by: i.gtin ? 'gtin' : 'brand_and_model', ...page }, isError: false }
    },
  },
]

export const handleCrossStore = async (request: Request, sql: postgres.Sql, shopDomain: ShopDomain | null): Promise<Response> => {
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403 })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  return answerRpc(request, {
    name: 'shopevy-compare',
    title: 'Compare across stores',
    instructions: 'Read-only comparison across stores that opted in. To buy, use the store_mcp of the chosen offer.',
    tools: crossStoreTools(sql, shopDomain),
  })
}
