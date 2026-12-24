import { demoServed } from './demoStores'
import type { ScopedSql } from './index'

// Which store a storefront request is for (ARCHITECTURE §2; ACCESS §3): its host or its public store key, read in system
// scope before any tenant exists, as the portal's host is (storeCaller.ts).

export interface StorefrontRow {
  store_id: string
  partner_id: string
  status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'closed'
  catalog_version: string
  main_language: string
  country: string | null
  pricing_currency: string | null
  languages: string[]
  currencies: string[]
  markets: { id: string; currency: string; language: string | null; path_prefix: string | null }[]
  /** Settings › Catalogue's section switches the store has set (catalogListing.ts has the defaults). */
  features: Record<string, boolean>
  /** Reached on its preview host, `{slug}-preview.<SHOP_DOMAIN>`: checkout there is in each provider's test mode (storefront PREVIEW.md §5). */
  preview: boolean
  /** Closed by its Owner with paid time left: it sells until the period ends (SAAS §4.2). */
  selling_out: boolean
}

const storefrontColumns = (tx: ScopedSql) => tx`
  s.id as store_id, s.partner_id, s.status,
  (s.status = 'cancelled' and exists (select 1 from store_subscription x where x.store_id = s.id and x.cancel_at > now())) as selling_out,
  -- A store converting prices shows a new rate's prices: the rate's date moves its version too, as it has no store to touch.
  f.catalog_version::text || case when exists (select 1 from store_currency c where c.store_id = s.id and c.mode = 'convert' and c.status = 'active')
    then '.' || coalesce((select max(r.published_on)::text from exchange_rate r), '') else '' end as catalog_version, s.main_language, s.country, s.pricing_currency::text as pricing_currency,
  -- One paused by a smaller plan is not offered, so a shopper asking for it, or in a market selling it, gets the main one (SAAS §6.2).
  coalesce((select json_agg(l.language order by l.position, l.language) from store_language l where l.store_id = s.id and l.status = 'active' and l.paused_by is null), '[]'::json) as languages,
  coalesce((select json_agg(c.currency order by c.position, c.currency) from store_currency c where c.store_id = s.id and c.status = 'active' and c.paused_by is null), '[]'::json) as currencies,
  coalesce((select json_agg(json_build_object('id', m.id, 'currency', m.currency, 'language', m.language, 'path_prefix', m.path_prefix)) from market m
    where m.store_id = s.id and m.deleted_at is null and m.status = 'active'), '[]'::json) as markets,
  coalesce((select json_object_agg(sf.key, sf.enabled) from store_feature sf where sf.store_id = s.id), '{}'::json) as features
`

/** `{slug}` of `{slug}.<shopDomain>`, one label deep; a `-preview` name is the preview host's, `demo` the demos' and a `-dev`
 *  name dev's (#2139), never a live one. */
export const liveSlugOf = (host: string, shopDomain: string | null): string | null => {
  const label = hostLabelUnder(host, shopDomain)
  return label !== null && label !== demoLabel && !label.endsWith('-preview') && !label.endsWith('-dev') ? label : null
}
/** `demo.<shopDomain>`: every template's demo, the template named by the visitor's choice (storefront PREVIEW.md §9). */
export const demoLabel = 'demo'
export const isDemoHost = (host: string, shopDomain: string | null): boolean => hostLabelUnder(host, shopDomain) === demoLabel
/** `{slug}` of `{slug}-preview.<shopDomain>`. */
export const previewSlugOf = (host: string, shopDomain: string | null): string | null => {
  const label = hostLabelUnder(host, shopDomain)
  return label !== null && label.endsWith('-preview') && label.length > '-preview'.length ? label.slice(0, -'-preview'.length) : null
}
const hostLabelUnder = (host: string, shopDomain: string | null): string | null => {
  if (!shopDomain) return null
  const name = host.toLowerCase()
  const suffix = `.${shopDomain.toLowerCase()}`
  if (!name.endsWith(suffix)) return null
  const label = name.slice(0, -suffix.length)
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label) ? label : null
}
/** The condition on `store s` that its storefront answers on `host`; shared with the edge Worker's lookup (storefrontEdge.ts),
 *  which also finds a domain the plan paused, to redirect it (SAAS §8). */
export const storefrontHostMatch = (tx: ScopedSql, host: string, shopDomain: string | null, planPaused = false) => {
  const name = host.toLowerCase()
  const slug = liveSlugOf(name, shopDomain)
  return tx`(
      ${slug === null ? tx`false` : tx`lower(s.slug) = ${slug} and s.status <> 'closed' and exists (select 1 from partner p where p.id = s.partner_id and p.state <> 'closed')`}
    ) or exists (
      select 1 from custom_domain c join partner p on p.id = s.partner_id
      where c.store_id = s.id and lower(c.host) = ${name} and c.status in ('live', 'expiring') and p.state <> 'closed' ${planPaused ? tx`` : tx`and c.paused_by is null`}
    )`
}
/** The address a store's others redirect to (SAAS §8): its own domain once made primary and live, else its free address. */
export const primaryHostOf = (tx: ScopedSql, shopDomain: string | null) => tx`coalesce(
  (select lower(c.host) from custom_domain c where c.store_id = s.id and c.is_primary and c.status in ('live', 'expiring') and c.paused_by is null order by c.created_at, c.id limit 1),
  ${shopDomain === null ? tx`null` : tx`lower(s.slug) || ${`.${shopDomain.toLowerCase()}`}`}
)`
/** A store's own storefront host: `{slug}.<SHOP_DOMAIN>`, or its live custom domain. */
export const selectStorefrontByHost = async (tx: ScopedSql, host: string, shopDomain: string | null): Promise<StorefrontRow | null> => {
  const rows = await tx<StorefrontRow[]>`
    select ${storefrontColumns(tx)}, false as preview
    from store s join storefront f on f.store_id = s.id
    where ${storefrontHostMatch(tx, host, shopDomain)}
    limit 2
  `
  // Two stores claiming one host is a data fault: neither is served.
  return rows.length === 1 ? (rows[0] ?? null) : null
}
export const selectStorefrontByKey = async (tx: ScopedSql, key: string): Promise<StorefrontRow | null> =>
  (
    await tx<StorefrontRow[]>`
      select ${storefrontColumns(tx)}, false as preview from store s join storefront f on f.store_id = s.id join partner p on p.id = s.partner_id
      where f.public_store_key = ${key} and p.state <> 'closed'
    `
  )[0] ?? null

/** A preview host's store, by the slug its hostname carries (storefront PREVIEW.md §2 step 5, §6); a closed store or partner has none. */
export const selectStorefrontByPreviewSlug = async (tx: ScopedSql, slug: string): Promise<StorefrontRow | null> =>
  (
    await tx<StorefrontRow[]>`
      select ${storefrontColumns(tx)}, true as preview from store s join storefront f on f.store_id = s.id join partner p on p.id = s.partner_id
      where lower(s.slug) = ${slug} and s.status <> 'closed' and p.state <> 'closed'
    `
  )[0] ?? null

/** An offered template's demo store, on the demo host only (PREVIEW.md §9): never a store that isn't a demo. */
export const selectStorefrontByDemoTemplate = async (tx: ScopedSql, template: string): Promise<StorefrontRow | null> =>
  (
    await tx<StorefrontRow[]>`
      select ${storefrontColumns(tx)}, true as preview
      from storefront_template t join store s on s.id = t.demo_store_id join storefront f on f.store_id = s.id
      where t.key = ${template} and ${demoServed(tx)}
    `
  )[0] ?? null
