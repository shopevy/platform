import type { ShopDomain } from '#core/shopHosts'
import type { ScopedSql } from './index'
import { primaryHostOf } from './shopCaller'

// Cross-store comparison (docs/api/AGENTS.md §6; migration 0461): the one read across stores, in system scope, of what
// their storefronts already show anyone. Only stores whose merchant opted in, whose partner allows it, that take agents
// and are open; only products and versions a shopper there can see, priced in the store's own currency.

export interface CrossStoreOfferRow {
  store_id: string
  store_name: string
  store_host: string | null
  country: string | null
  product_id: string
  product_name: string
  slug: string
  brand: string | null
  version_id: string
  version_name: string | null
  gtin: string | null
  amount: string
  currency: string
  in_stock: boolean
  updated_at: Date
}

/** Where the last page ended, in the read's own order: currency, price, store, version. */
export interface CrossStoreAfter {
  currency: string
  amount: string
  storeId: string
  versionId: string
}

export const selectCrossStoreOffers = (
  tx: ScopedSql,
  q: { search: string | null; gtin: string | null; brand: string | null; country: string | null; after: CrossStoreAfter | null; limit: number },
  shopDomain: ShopDomain | null,
): Promise<CrossStoreOfferRow[]> => tx<CrossStoreOfferRow[]>`
  select s.id as store_id, s.name as store_name, ${primaryHostOf(tx, shopDomain)} as store_host, s.country,
    p.id as product_id, p.name as product_name, p.slug, p.brand, v.id as version_id, v.name as version_name, v.barcode as gtin,
    vp.amount::text as amount, vp.currency,
    (v.continue_selling or v.track_stock is not true or coalesce((select sum(l.on_hand - l.reserved) from stock_level l join warehouse w on w.id = l.warehouse_id and w.deleted_at is null where l.version_id = v.id), 0) > 0) as in_stock,
    greatest(p.updated_at, v.updated_at) as updated_at
  from store s
  join partner pa on pa.id = s.partner_id and pa.state <> 'closed' and pa.cross_store_allowed
  join product p on p.store_id = s.id and p.deleted_at is null and p.visibility = 'visible' and p.hidden_by is null
    and coalesce(p.approval_status, 'approved') = 'approved' and (p.publish_at is null or p.publish_at <= now()) and not p.is_sample
  join product_version v on v.product_id = p.id and v.deleted_at is null and v.visibility = 'visible'
  join version_price vp on vp.version_id = v.id and vp.currency = s.pricing_currency
  where s.cross_store_listing and s.agent_access and s.status in ('trial', 'active', 'past_due')
    and ${q.country ? tx`s.country = ${q.country}` : tx`true`}
    and ${q.gtin ? tx`v.barcode = ${q.gtin}` : tx`true`}
    and ${q.brand ? tx`lower(p.brand) = lower(${q.brand})` : tx`true`}
    and ${q.after ? tx`(vp.currency, vp.amount, s.id, v.id) > (${q.after.currency}, ${q.after.amount}::bigint, ${q.after.storeId}::uuid, ${q.after.versionId}::uuid)` : tx`true`}
    and ${q.search ? tx`(p.search @@ plainto_tsquery('simple', ${q.search}) or p.name ilike ${`%${q.search.replaceAll(/[\\%_]/g, (c) => `\\${c}`)}%`})` : tx`true`}
  order by vp.currency, vp.amount, s.id, v.id
  limit ${q.limit}
`
