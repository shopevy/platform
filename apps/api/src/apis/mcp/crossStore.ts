import type postgres from 'postgres'
import { z } from 'zod'
import { toMajor } from '#core/money'
import { selectCrossStoreOffers, type CrossStoreOfferRow } from '#db/scoped/crossStore'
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

const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false })

export const crossStoreTools = (sql: postgres.Sql, shopDomain: string | null): RpcTool[] => [
  {
    name: 'search_across_stores',
    description: 'Find a product across the stores on this platform that list themselves for comparison. Each offer gives its store’s own MCP address: use it for delivery quotes, cart and checkout.',
    annotations: readOnly('Search across stores'),
    input: z.object({ query: z.string().min(2).max(100).optional(), brand: z.string().max(120).optional(), gtin: gtin.optional(), country: z.string().length(2).optional(), limit: z.number().int().min(1).max(50).optional() }),
    run: async (input) => {
      const i = input as { query?: string; brand?: string; gtin?: string; country?: string; limit?: number }
      if (!i.query && !i.gtin && !i.brand) return { structured: { error: 'INVALID_INPUT', message: 'Give a query, a brand or a GTIN.' }, isError: true }
      const rows = await withSystemScope(sql, (tx) => selectCrossStoreOffers(tx, { search: i.query?.trim() ?? null, gtin: i.gtin ?? null, brand: i.brand ?? null, country: i.country?.toUpperCase() ?? null, limit: i.limit ?? 20 }, shopDomain))
      return { structured: { offers: offersOut(rows) }, isError: false }
    },
  },
  {
    name: 'compare_offers',
    description: 'Every listed store’s offer for one product, matched by GTIN (barcode), or by brand and model words, cheapest first in each currency. Prices exclude delivery: call get_delivery_quote on each store_mcp for the landed price.',
    annotations: readOnly('Compare offers'),
    input: z.object({ gtin: gtin.optional(), brand: z.string().max(120).optional(), model: z.string().max(100).optional(), country: z.string().length(2).optional() }),
    run: async (input) => {
      const i = input as { gtin?: string; brand?: string; model?: string; country?: string }
      if (!i.gtin && !(i.brand && i.model)) return { structured: { error: 'INVALID_INPUT', message: 'Give a GTIN, or a brand and a model.' }, isError: true }
      const rows = await withSystemScope(sql, (tx) => selectCrossStoreOffers(tx, { search: i.gtin ? null : (i.model ?? null), gtin: i.gtin ?? null, brand: i.gtin ? null : (i.brand ?? null), country: i.country?.toUpperCase() ?? null, limit: 50 }, shopDomain))
      return { structured: { matched_by: i.gtin ? 'gtin' : 'brand_and_model', offers: offersOut(rows) }, isError: false }
    },
  },
]

export const handleCrossStore = async (request: Request, sql: postgres.Sql, shopDomain: string | null): Promise<Response> => {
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
