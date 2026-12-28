import { type ShopDomain } from '#core/shopHosts'
import type { ScopedSql } from './index'
import { primaryHostOf, storefrontHostMatch } from './shopCaller'

// What the edge Worker asks about a storefront host (storefront LIVE-SHOP.md §5 step 1), read in system scope before any
// tenant exists, as the Shop API's own host lookup is (shopCaller.ts).

export interface EdgeHostRow {
  store_id: string
  partner_id: string
  name: string
  main_language: string
  status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'closed'
  selling_out: boolean
  live_build_id: string | null
  /** The storefront-core version the live build was made with. */
  live_core_version: string | null
  indexnow_key: string
  /** Every other address of the store redirects here (SAAS §8). */
  primary_host: string | null
  /** The host is the store's own domain its plan paused: the redirect is temporary, as an upgrade brings it back (#1843). */
  plan_paused: boolean
  /** The store's active markets with a path of their own (`uk`), which the edge serves the build under; top-level markets before their sub-markets. */
  market_paths: { prefix: string; countries: string[] }[]
  /** Every language the store offers, the main one included; one paused by a smaller plan isn't (SAAS §6.2). */
  languages: string[]
}

export const selectEdgeHost = async (tx: ScopedSql, host: string, shopDomain: ShopDomain | null): Promise<EdgeHostRow | null> => {
  const rows = await tx<EdgeHostRow[]>`
    select s.id as store_id, s.partner_id, s.name, s.main_language, s.status, f.live_build_id, f.indexnow_key,
      (select r.core_version from publish_run r where r.id = f.live_build_id and r.store_id = s.id) as live_core_version,
      ${primaryHostOf(tx, shopDomain)} as primary_host,
      coalesce((select json_agg(json_build_object('prefix', m.path_prefix, 'countries', m.countries) order by m.parent_id is not null, m.path_prefix) from market m
        where m.store_id = s.id and m.web_mode = 'path' and m.path_prefix is not null and m.status = 'active' and m.deleted_at is null), '[]'::json) as market_paths,
      to_json(array(select l.language from store_language l where l.store_id = s.id and l.status = 'active' and l.paused_by is null union select s.main_language)) as languages,
      (s.status = 'cancelled' and exists (select 1 from store_subscription x where x.store_id = s.id and x.cancel_at > now())) as selling_out,
      exists (select 1 from custom_domain c where c.store_id = s.id and lower(c.host) = ${host.toLowerCase()} and c.paused_by is not null) as plan_paused
    from store s join storefront f on f.store_id = s.id
    where ${storefrontHostMatch(tx, host, shopDomain, true)}
    limit 2`
  // Two stores claiming one host is a data fault: neither is served, as in the Shop API.
  return rows.length === 1 ? (rows[0] ?? null) : null
}

/** A store's renamed addresses (storefront ARCHITECTURE §8), newest first, read in system scope for the edge Worker. */
export const selectRedirects = (tx: ScopedSql, storeId: string, limit: number): Promise<{ from_path: string; to_path: string; language: string | null }[]> =>
  tx<{ from_path: string; to_path: string; language: string | null }[]>`select from_path, to_path, language from storefront_redirect where store_id = ${storeId} order by created_at desc, from_path limit ${limit}`
