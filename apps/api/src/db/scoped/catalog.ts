import type postgres from 'postgres'
import { defaultLowStock } from './inventory'
import { pgArray, uniqueViolation, type ScopedSql } from './index'

// The catalogue's core (DATA-MODEL §7.3, migration 0041): every read and write runs in the caller's
// scope, so a supplier reaches its own products only and RLS is the backstop of every query here.

/** Where the shop shows a product's options (#1827; CATALOG-DESIGN §6 U). */
export type CustomiseDisplay = 'modal' | 'product_page' | 'hidden'

export type ProductFilter = 'all' | 'visible' | 'hidden' | 'pending' | 'sent_back' | 'missing_info' | 'low_stock' | 'with_questions'

export interface ProductListRow {
  id: string
  name: string
  slug: string
  visibility: 'visible' | 'hidden'
  approval_status: 'approved' | 'pending' | 'sent_back' | null
  product_type: string
  seller_id: string | null
  seller_name: string | null
  seller_status: string | null
  versions: number
  /** Its questions (#1368), counted in this statement so a store without any runs no other query. */
  question_count: number
  /** Minor units in the store's pricing currency, as text: the client reads bigint as a string. */
  min_amount: string | null
  max_amount: string | null
  visible_versions: number
  /** The main photo's file, or null. */
  photo_asset_id: string | null
  /** On hand across the caller's locations. */
  stock: number
  /** Low stock by the store's own rule, each location's threshold (the Low stock chip's, lowStock below). */
  low_stock: boolean
  created_at: Date
  updated_at: Date
  /** The list's sort value as the database computed it, for a cursor (selectProducts). */
  sort_key?: string
}

// A physical product with a tracked version, counted somewhere the caller reads, that can sell at most its
// threshold (CatList "Low stock", DATA-MODEL §7.4). Null tracking and threshold take the store's defaults,
// tracked and 5, until Settings stores them (§7.2 track_stock_default, low_stock_threshold_default).
export const lowStock = (tx: ScopedSql, product: string) => tx`(${tx(product)}.product_type = 'physical' and exists (
  select 1 from product_version v
  cross join lateral (
    select count(*) as counted, coalesce(sum(l.on_hand - l.reserved), 0) as available, min(l.low_stock_threshold) as threshold
    from stock_level l join warehouse w on w.id = l.warehouse_id and w.deleted_at is null where l.version_id = v.id
  ) s
  where v.product_id = ${tx(product)}.id and v.deleted_at is null and v.track_stock is not false
    and s.counted > 0 and s.available <= coalesce(s.threshold, ${defaultLowStock})
))`

const filterOf = (tx: ScopedSql, filter: ProductFilter) => {
  switch (filter) {
    case 'visible':
      return tx`p.visibility = 'visible'`
    case 'hidden':
      return tx`p.visibility = 'hidden'`
    case 'pending':
      return tx`p.approval_status = 'pending'`
    case 'sent_back':
      return tx`p.approval_status = 'sent_back'`
    // No photo or no description: what a shopper can't judge the product by (CatList "Missing info").
    case 'missing_info':
      return tx`(p.description = '' or not exists (select 1 from product_photo ph where ph.product_id = p.id))`
    case 'low_stock':
      return lowStock(tx, 'p')
    // Copy questions' product search (CATALOG U12): only products that ask some.
    case 'with_questions':
      return tx`exists (select 1 from product_question q where q.product_id = p.id)`
    case 'all':
      return tx`true`
  }
}

export interface ProductQuery {
  filter: ProductFilter
  /** Words to find in a name or description, or null. */
  search: string | null
  /** The merchant's supplier filter: a seller id, `own` for the store's own products, or null for all. */
  seller: string | null
  currency: string | null
  /** Fact 19's "Not translated into German": a language the product has no name in yet, or null. */
  untranslatedIn?: string | null
}

/** CatList's sorts; the two by time page by the row's time, the rest by their own value (core/cursor's value cursors). */
export type ProductSort = 'created' | 'updated' | 'name' | 'price_low' | 'price_high' | 'stock'

/** A page of a sorted list: the row's sort value (as text) and id to go after or before. */
export interface SortWindow {
  limit: number
  after: { value: string; id: string } | null
  before: { value: string; id: string } | null
}

// Each sort's key from the product's own columns, or from one aggregate for price and stock, so a page
// sorts and limits before the list's other per-row subqueries run (selectProducts).
const minPrice = (tx: ScopedSql, currency: string | null) =>
  tx`(select min(vp.amount) from version_price vp join product_version v on v.id = vp.version_id where v.product_id = p.id and v.deleted_at is null and vp.currency = ${currency})`
const stockOf = (tx: ScopedSql, product: string) =>
  tx`(select coalesce(sum(l.on_hand), 0)::int from stock_level l join product_version v on v.id = l.version_id join warehouse w on w.id = l.warehouse_id and w.deleted_at is null where v.product_id = ${tx(product)}.id and v.deleted_at is null)`

const maxBigint = 9223372036854775807n
const maxInt = 2147483647n

const sortOf: Record<ProductSort, { key: (tx: ScopedSql, currency: string | null) => postgres.PendingQuery<postgres.Row[]>; type: string; descending: boolean; fits: (value: string) => boolean }> = {
  created: { key: (tx) => tx`p.created_at`, type: 'timestamptz', descending: true, fits: () => true },
  updated: { key: (tx) => tx`p.updated_at`, type: 'timestamptz', descending: true, fits: () => true },
  // A name's value is any text a product name can be: no NUL, which Postgres text can't hold, and no longer than a name.
  name: { key: (tx) => tx`lower(p.name)`, type: 'text', descending: false, fits: (v) => v.length <= 255 && !v.includes('\u0000') },
  // Unpriced products come last either way.
  price_low: { key: (tx, currency) => tx`coalesce(${minPrice(tx, currency)}, ${String(maxBigint)}::bigint)`, type: 'bigint', descending: false, fits: (v) => integerWithin(v, -1n, maxBigint) },
  price_high: { key: (tx, currency) => tx`coalesce(${minPrice(tx, currency)}, -1::bigint)`, type: 'bigint', descending: true, fits: (v) => integerWithin(v, -1n, maxBigint) },
  stock: { key: (tx) => stockOf(tx, 'p'), type: 'int', descending: false, fits: (v) => integerWithin(v, -maxInt - 1n, maxInt) },
}

const integerWithin = (value: string, low: bigint, high: bigint): boolean => /^-?\d{1,19}$/.test(value) && BigInt(value) >= low && BigInt(value) <= high

/** Whether a cursor's value is one this sort's key can hold, before it reaches a cast. */
export const sortValueFits = (sort: ProductSort, value: string): boolean => sortOf[sort].fits(value)

/** A row's sort value as text, for its cursor: the database's own for name, price and stock, so `lower()` and the cursor never differ. */
export const sortValueOf = (row: ProductListRow, sort: ProductSort): string =>
  sort === 'created' ? row.created_at.toISOString() : sort === 'updated' ? row.updated_at.toISOString() : (row.sort_key ?? '')

export const selectProducts = (tx: ScopedSql, storeId: string, query: ProductQuery, window: SortWindow, sort: ProductSort = 'created'): Promise<ProductListRow[]> => {
  const order = sortOf[sort]
  const backwards = window.before !== null && window.after === null
  // Rows further along the sort than the cursor's: below it when the sort descends, above it when it ascends.
  const beyond = (key: { value: string; id: string }, forward: boolean) =>
    order.descending === forward
      ? tx`(sort_value, id) < (${key.value}::${tx.unsafe(order.type)}, ${key.id}::uuid)`
      : tx`(sort_value, id) > (${key.value}::${tx.unsafe(order.type)}, ${key.id}::uuid)`
  const direction = order.descending !== backwards ? tx`desc` : tx`asc`
  return tx<ProductListRow[]>`
    with matching as (
      select p.id, ${order.key(tx, query.currency)} as sort_value
      from product p
      where p.store_id = ${storeId} and p.deleted_at is null and not p.is_sample
        and ${filterOf(tx, query.filter)}
        and ${query.seller === 'own' ? tx`p.seller_id is null` : query.seller ? tx`p.seller_id = ${query.seller}::uuid` : tx`true`}
        and ${query.untranslatedIn ? tx`not exists (select 1 from translation t where t.store_id = p.store_id and t.entity = 'product' and t.entity_id = p.id::text and t.field = 'name' and t.language = ${query.untranslatedIn})` : tx`true`}
        and ${query.search ? tx`(p.search @@ plainto_tsquery('simple', ${query.search}) or p.name ilike ${`%${query.search.replaceAll(/[\\%_]/g, (c) => `\\${c}`)}%`})` : tx`true`}
    ), page as (
      select * from matching
      where ${window.after ? beyond(window.after, true) : tx`true`}
        and ${window.before ? beyond(window.before, false) : tx`true`}
      order by sort_value ${direction}, id ${direction}
      limit ${window.limit + 1}
    )
    select p.id, p.name, p.slug, p.visibility, p.approval_status, p.product_type, p.seller_id, s.name as seller_name, s.status as seller_status,
      p.created_at, p.updated_at, page.sort_value::text as sort_key,
      (select count(*)::int from product_version v where v.product_id = p.id and v.deleted_at is null) as versions,
      (select count(*)::int from product_question q where q.product_id = p.id) as question_count,
      (select count(*)::int from product_version v where v.product_id = p.id and v.deleted_at is null and v.visibility = 'visible') as visible_versions,
      (select min(vp.amount)::text from version_price vp join product_version v on v.id = vp.version_id
         where v.product_id = p.id and v.deleted_at is null and vp.currency = ${query.currency}) as min_amount,
      (select max(vp.amount)::text from version_price vp join product_version v on v.id = vp.version_id
         where v.product_id = p.id and v.deleted_at is null and vp.currency = ${query.currency}) as max_amount,
      (select ph.asset_id from product_photo ph where ph.product_id = p.id order by ph.position limit 1) as photo_asset_id,
      ${stockOf(tx, 'p')} as stock,
      ${lowStock(tx, 'p')} as low_stock
    from page
    join product p on p.id = page.id
    left join seller s on s.id = p.seller_id
    order by page.sort_value ${direction}, page.id ${direction}
  `
}

export interface ProductCounts {
  all: number
  visible: number
  hidden: number
  pending: number
  sentBack: number
  missingInfo: number
  lowStock: number
  /** The summary line's: products a supplier owns, and physical ones with nothing on hand (as the list's stock). */
  fromSuppliers: number
  outOfStock: number
  /** Every version of these products, one at least for each (a product's export has a row for each), and the hidden products' own. */
  versions: number
  hiddenVersions: number
}

/** The list's chips, from their own query and in the caller's scope, so a supplier counts only its own (ACCESS §7.1). */
export const countProducts = async (tx: ScopedSql, storeId: string): Promise<ProductCounts> =>
  (
    await tx<ProductCounts[]>`
      select count(*)::int as "all",
        count(*) filter (where visibility = 'visible')::int as visible,
        count(*) filter (where visibility = 'hidden')::int as hidden,
        count(*) filter (where approval_status = 'pending')::int as pending,
        count(*) filter (where approval_status = 'sent_back')::int as "sentBack",
        count(*) filter (where description = '' or not exists (select 1 from product_photo ph where ph.product_id = product.id))::int as "missingInfo",
        count(*) filter (where ${lowStock(tx, 'product')})::int as "lowStock",
        count(*) filter (where seller_id is not null)::int as "fromSuppliers",
        count(*) filter (where product_type = 'physical' and ${stockOf(tx, 'product')} <= 0)::int as "outOfStock",
        coalesce(sum(greatest(1, versions.n)), 0)::int as versions,
        coalesce(sum(greatest(1, versions.n)) filter (where visibility = 'hidden'), 0)::int as "hiddenVersions"
      from product
      left join lateral (select count(*) as n from product_version v where v.product_id = product.id and v.deleted_at is null) versions on true
      where store_id = ${storeId} and deleted_at is null and not is_sample
    `
  )[0] ?? { all: 0, visible: 0, hidden: 0, pending: 0, sentBack: 0, missingInfo: 0, lowStock: 0, fromSuppliers: 0, outOfStock: 0, versions: 0, hiddenVersions: 0 }

export interface OptionRow {
  id: string
  name: string
  position: number
  values: { id: string; name: string; position: number }[]
}

export interface PriceRow {
  currency: string
  amount: string
  compare_at_amount: string | null
}

export interface VersionRow {
  id: string
  sku: string | null
  barcode: string | null
  name: string | null
  visibility: 'visible' | 'hidden'
  hs_code: string | null
  tax_class_id: string | null
  /** One of the product's photos (migration 0397); null shows the main photo. */
  photo_asset_id: string | null
  customs_description: string | null
  weight_grams: number | null
  length_mm: number | null
  width_mm: number | null
  height_mm: number | null
  cost_amount: string | null
  cost_currency: string | null
  track_stock: boolean | null
  continue_selling: boolean | null
  position: number
  /** Option id → value id. */
  choices: Record<string, string>
  prices: PriceRow[]
}

export interface ProductRow {
  id: string
  /** Whether it asks questions (#1368), so Duplicate reads them only then. */
  has_questions: boolean
  store_id: string
  seller_id: string | null
  seller_name: string | null
  seller_status: string | null
  name: string
  slug: string
  description: string
  product_type: 'physical' | 'digital' | 'service' | 'gift_card'
  category: string | null
  visibility: 'visible' | 'hidden'
  approval_status: 'approved' | 'pending' | 'sent_back' | null
  /** 'plan' when the plan paused it (CATALOG fact 32). */
  hidden_by: string | null
  sent_back_reason: string | null
  warranty_text: string | null
  brand: string | null
  returns_text: string | null
  seo_title: string | null
  seo_description: string | null
  revision: number
  created_at: Date
  updated_at: Date
  options: OptionRow[]
  versions: VersionRow[]
  photos: PhotoRow[]
  video: { asset_id: string | null; url: string | null } | null
  filter_values: { value_id: string; version_id: string | null }[]
  specs: { name: string; value: string; version_id: string | null; filter_value_id: string | null }[]
  highlights: string[]
  faqs: { question: string; answer: string }[]
  related: string[]
  /** The same related products by name, in the caller's scope, for the editor's chips. */
  related_names: { id: string; name: string }[]
  badge_ids: string[]
  flags: { ageRestricted: boolean; hazardous: boolean }
  compliance: { region: string; field: string; value: string }[]
  market_rule: { mode: 'only' | 'except'; countries: string[] } | null
  size_chart_id: string | null
  customise_display: CustomiseDisplay
}

export interface PhotoRow {
  id: string
  asset_id: string
  version_id: string | null
  alt: string | null
  width: number | null
  height: number | null
}

/** One product with its options, values, live versions and prices, or null when the caller's scope has none. */
export const selectProduct = async (tx: ScopedSql, storeId: string, productId: string): Promise<ProductRow | null> => {
  const [row] = await tx<ProductRow[]>`
    select p.id, exists (select 1 from product_question q where q.product_id = p.id) as has_questions,
      p.store_id, p.seller_id, s.name as seller_name, s.status as seller_status, p.name, p.slug, p.description,
      p.product_type, p.category, p.visibility, p.approval_status, p.hidden_by, p.sent_back_reason, p.warranty_text, p.returns_text, p.brand,
      p.seo_title, p.seo_description, p.revision, p.created_at, p.updated_at,
      coalesce((
        select json_agg(json_build_object('id', o.id, 'name', o.name, 'position', o.position, 'values', coalesce((
          select json_agg(json_build_object('id', ov.id, 'name', ov.name, 'position', ov.position) order by ov.position)
          from product_option_value ov where ov.option_id = o.id), '[]'::json)) order by o.position)
        from product_option o where o.product_id = p.id), '[]'::json) as options,
      coalesce((
        select json_agg(json_build_object(
          'id', v.id, 'sku', v.sku, 'barcode', v.barcode, 'name', v.name, 'visibility', v.visibility, 'hs_code', v.hs_code, 'tax_class_id', v.tax_class_id, 'photo_asset_id', v.photo_asset_id,
          'customs_description', v.customs_description, 'weight_grams', v.weight_grams, 'length_mm', v.length_mm,
          'width_mm', v.width_mm, 'height_mm', v.height_mm, 'cost_amount', v.cost_amount::text, 'cost_currency', v.cost_currency,
          'track_stock', v.track_stock, 'continue_selling', v.continue_selling, 'position', v.position,
          'choices', coalesce((select json_object_agg(vo.option_id, vo.value_id) from product_version_option_value vo where vo.version_id = v.id), '{}'::json),
          'prices', coalesce((select json_agg(json_build_object('currency', vp.currency, 'amount', vp.amount::text, 'compare_at_amount', vp.compare_at_amount::text) order by vp.currency)
            from version_price vp where vp.version_id = v.id), '[]'::json)
        ) order by v.position)
        from product_version v where v.product_id = p.id and v.deleted_at is null), '[]'::json) as versions,
      coalesce((
        select json_agg(json_build_object('id', ph.id, 'asset_id', ph.asset_id, 'version_id', ph.version_id, 'alt', ph.alt, 'width', a.width, 'height', a.height) order by ph.position)
        from product_photo ph join asset a on a.id = ph.asset_id where ph.product_id = p.id), '[]'::json) as photos,
      (select json_build_object('asset_id', pv.asset_id, 'url', pv.url) from product_video pv where pv.product_id = p.id) as video,
      coalesce((select json_agg(json_build_object('value_id', pfv.filter_value_id, 'version_id', pfv.version_id)) from product_filter_value pfv where pfv.product_id = p.id), '[]'::json) as filter_values,
      coalesce((select json_agg(json_build_object('name', x.name, 'value', x.value, 'version_id', x.version_id, 'filter_value_id', x.filter_value_id) order by x.position) from product_spec x where x.product_id = p.id), '[]'::json) as specs,
      coalesce((select json_agg(x.text order by x.position) from product_highlight x where x.product_id = p.id), '[]'::json) as highlights,
      coalesce((select json_agg(json_build_object('question', x.question, 'answer', x.answer) order by x.position) from product_faq x where x.product_id = p.id), '[]'::json) as faqs,
      -- A trashed product drops out, so a copy or a re-save never names one the trigger refuses.
      coalesce((select json_agg(x.related_product_id order by x.position) from product_related x join product rp on rp.id = x.related_product_id and rp.deleted_at is null where x.product_id = p.id), '[]'::json) as related,
      coalesce((select json_agg(json_build_object('id', rp.id, 'name', rp.name) order by x.position) from product_related x join product rp on rp.id = x.related_product_id and rp.deleted_at is null where x.product_id = p.id), '[]'::json) as related_names,
      coalesce((select json_agg(x.badge_id) from product_badge x where x.product_id = p.id), '[]'::json) as badge_ids,
      coalesce((select json_build_object('ageRestricted', x.age_restricted, 'hazardous', x.hazardous) from product_flag x where x.product_id = p.id), json_build_object('ageRestricted', false, 'hazardous', false)) as flags,
      coalesce((select json_agg(json_build_object('region', x.region, 'field', x.field, 'value', x.value) order by x.region, x.field) from product_compliance x where x.product_id = p.id), '[]'::json) as compliance,
      (select json_build_object('mode', x.mode, 'countries', x.countries) from product_market_rule x where x.product_id = p.id) as market_rule,
      p.size_chart_id, p.customise_display
    from product p
    left join seller s on s.id = p.seller_id
    where p.id = ${productId} and p.store_id = ${storeId} and p.deleted_at is null
  `
  return row ?? null
}

/** One catalogue write that changes the product count at a time per store, so the plan's limit holds when it commits. */
export const lockCatalogue = async (tx: ScopedSql, storeId: string): Promise<void> => {
  await tx`select pg_advisory_xact_lock(hashtext(${`catalogue:${storeId}`}))`
}

/** The whole store's products against the plan, whoever asks (migration 0041 `store_product_count`). */
export const countStoreProducts = async (tx: ScopedSql): Promise<number> => (await tx<{ n: number }[]>`select store_product_count() as n`)[0]?.n ?? 0

/** The acting store's pricing currency, which a supplier prices in too but can't read the store row for (migration 0041). */
export const selectPricingCurrency = async (tx: ScopedSql): Promise<string | null> => (await tx<{ c: string | null }[]>`select store_pricing_currency() as c`)[0]?.c ?? null

/** Metric or imperial, for the weight and box a product is typed in (0056). */
export const selectUnitSystem = async (tx: ScopedSql): Promise<'metric' | 'imperial'> => ((await tx<{ u: string | null }[]>`select store_unit_system() as u`)[0]?.u === 'imperial' ? 'imperial' : 'metric')

export interface ProductFields {
  name: string
  slug: string
  description: string
  productType: string
  category: string | null
  visibility: 'visible' | 'hidden'
  warrantyText: string | null
  returnsText: string | null
  seoTitle: string | null
  seoDescription: string | null
  /** Undefined keeps the stored brand. */
  brand?: string | null | undefined
}

// A web address unique in the store, suffixed on a clash (CATALOG fact 15); in a savepoint so the transaction lives.
const withFreeSlug = async <T>(tx: ScopedSql, base: string, write: (slug: string, sp: ScopedSql) => Promise<T>): Promise<{ value: T; slug: string }> => {
  for (let n = 1; n <= 50; n += 1) {
    const slug = n === 1 ? base : `${base.slice(0, 116)}-${n}`
    try {
      const value = (await tx.savepoint((sp) => write(slug, sp))) as T
      return { value, slug }
    } catch (error) {
      if (!uniqueViolation(error, 'product_slug_key')) throw error
    }
  }
  throw new Error('catalogue: no free web address after 50 tries')
}

export const insertProduct = async (tx: ScopedSql, row: { storeId: string; sellerId: string | null; createdBy: string | null; fields: ProductFields }): Promise<{ id: string; slug: string }> => {
  const f = row.fields
  const { value, slug } = await withFreeSlug(tx, f.slug, async (slug, sp) => {
    const [made] = await sp<{ id: string }[]>`
      insert into product (store_id, seller_id, name, slug, description, product_type, category, visibility, warranty_text, returns_text, seo_title, seo_description, brand, created_by)
      values (${row.storeId}, ${row.sellerId}, ${f.name}, ${slug}, ${f.description}, ${f.productType}, ${f.category}, ${f.visibility}, ${f.warrantyText}, ${f.returnsText}, ${f.seoTitle}, ${f.seoDescription}, ${f.brand ?? null}, ${row.createdBy})
      returning id
    `
    if (!made) throw new Error('catalogue: product insert returned nothing')
    return made.id
  })
  return { id: value, slug }
}

/** The product's own fields, only at the revision the editor read (CATALOG E4); false when it was stale or isn't here. */
export const updateProduct = async (tx: ScopedSql, row: { storeId: string; id: string; revision: number; fields: ProductFields; visibilityChange: boolean }, now: Date): Promise<{ slug: string } | null> => {
  const f = row.fields
  try {
    const { value, slug } = await withFreeSlug(tx, f.slug, async (slug, sp) => {
      const done = await sp`
        update product set name = ${f.name}, slug = ${slug}, description = ${f.description}, product_type = ${f.productType}, category = ${f.category},
          ${row.visibilityChange ? sp`visibility = ${f.visibility}, ${shownFromSupplierHide(sp, f.visibility)},` : sp``}
          warranty_text = ${f.warrantyText}, returns_text = ${f.returnsText}, seo_title = ${f.seoTitle}, seo_description = ${f.seoDescription},
          ${f.brand === undefined ? sp`` : sp`brand = ${f.brand},`}
          updated_at = ${now}, revision = revision + 1
        where id = ${row.id} and store_id = ${row.storeId} and revision = ${row.revision} and deleted_at is null
      `
      return done.count
    })
    return value === 1 ? { slug } : null
  } catch (error) {
    if (uniqueViolation(error, 'product_slug_key')) return null
    throw error
  }
}

/** Shown by the merchant, a product a supplier's suspension or removal hid is no longer that hide's to undo (ACCESS §7.5). */
const shownFromSupplierHide = (tx: ScopedSql, visibility: string) =>
  visibility === 'visible'
    ? tx`hidden_by = case when hidden_by in ('seller_suspended', 'seller_removed') then null else hidden_by end, status_before_hide = case when hidden_by in ('seller_suspended', 'seller_removed') then null else status_before_hide end`
    : tx`hidden_by = hidden_by`

/** Paused by the plan, or waiting for the merchant's review: only the upgrade or the approval shows it. */
export const heldBack = (tx: ScopedSql) => tx`(hidden_by is not distinct from 'plan' or coalesce(approval_status in ('pending', 'sent_back'), false))`

export const setProductsVisibility = (tx: ScopedSql, storeId: string, ids: readonly string[], visibility: 'visible' | 'hidden', now: Date): Promise<{ id: string; name: string }[]> =>
  tx<{ id: string; name: string }[]>`
    update product set visibility = ${visibility}, updated_at = ${now}, revision = revision + 1,
      ${shownFromSupplierHide(tx, visibility)}
    where store_id = ${storeId} and id = any(${pgArray(ids)}::uuid[]) and deleted_at is null and visibility <> ${visibility}
      and (${visibility} = 'hidden' or not ${heldBack(tx)})
    returning id, name
  `

/** CatList's bulk "Change tax category": every live version of each product takes the class (null is the store's default). */
export const setProductsTaxClass = (tx: ScopedSql, storeId: string, ids: readonly string[], taxClassId: string | null, now: Date): Promise<{ id: string; name: string }[]> =>
  tx<{ id: string; name: string }[]>`
    with changed as (
      update product_version v set tax_class_id = ${taxClassId}::uuid, updated_at = ${now}
      where v.store_id = ${storeId} and v.product_id = any(${pgArray(ids)}::uuid[]) and v.deleted_at is null
        and exists (select 1 from product p where p.id = v.product_id and p.deleted_at is null)
      returning v.product_id
    )
    select distinct p.id, p.name from product p join changed c on c.product_id = p.id
  `

/** Soft delete (§7.1): the products and their versions go, orders keep their lines; the web addresses free up. */
export const softDeleteProducts = async (tx: ScopedSql, storeId: string, ids: readonly string[], now: Date): Promise<{ id: string; name: string }[]> => {
  const gone = await tx<{ id: string; name: string }[]>`
    update product set deleted_at = ${now}, updated_at = ${now}, revision = revision + 1
    where store_id = ${storeId} and id = any(${pgArray(ids)}::uuid[]) and deleted_at is null
    returning id, name
  `
  if (gone.length > 0) {
    await tx`update product_version set deleted_at = ${now}, updated_at = ${now} where store_id = ${storeId} and product_id = any(${pgArray(gone.map((g) => g.id))}::uuid[]) and deleted_at is null`
    // Their translated web addresses free up with them (DATA-MODEL §7.3).
    await tx`delete from translation where store_id = ${storeId} and entity = 'product' and field = 'slug' and entity_id = any(${pgArray(gone.map((g) => g.id))}::text[])`
  }
  return gone
}

// Every child write below is one statement for all its rows (AGENTS.md "no N+1"): the rows go as one
// JSON parameter, read with json_to_recordset, and new rows carry ids made by the caller.
// The client's own jsonb parameter: a string cast to ::json would arrive encoded twice.
const rowsOf = (tx: ScopedSql, rows: readonly object[]) => tx.json(rows as unknown as postgres.JSONValue)

export interface OptionWrite {
  id: string
  name: string
  position: number
}

export const insertOptions = async (tx: ScopedSql, storeId: string, productId: string, rows: readonly OptionWrite[]): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    insert into product_option (id, product_id, store_id, name, position)
    select x.id, ${productId}, ${storeId}, x.name, x.position from jsonb_to_recordset(${rowsOf(tx, rows)}) as x(id uuid, name text, position int)
  `
}

export const updateOptions = async (tx: ScopedSql, rows: readonly OptionWrite[]): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    update product_option o set name = x.name, position = x.position
    from jsonb_to_recordset(${rowsOf(tx, rows)}) as x(id uuid, name text, position int) where o.id = x.id
  `
}

export const deleteOptions = async (tx: ScopedSql, ids: readonly string[]): Promise<void> => {
  if (ids.length > 0) await tx`delete from product_option where id = any(${pgArray(ids)}::uuid[])`
}

export interface ValueWrite {
  id: string
  optionId: string
  name: string
  position: number
}

export const insertOptionValues = async (tx: ScopedSql, storeId: string, rows: readonly ValueWrite[]): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    insert into product_option_value (id, option_id, store_id, name, position)
    select x.id, x."optionId", ${storeId}, x.name, x.position from jsonb_to_recordset(${rowsOf(tx, rows)}) as x(id uuid, "optionId" uuid, name text, position int)
  `
}

export const updateOptionValues = async (tx: ScopedSql, rows: readonly ValueWrite[]): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    update product_option_value v set name = x.name, position = x.position
    from jsonb_to_recordset(${rowsOf(tx, rows)}) as x(id uuid, name text, position int) where v.id = x.id
  `
}

export const deleteOptionValues = async (tx: ScopedSql, ids: readonly string[]): Promise<void> => {
  if (ids.length > 0) await tx`delete from product_option_value where id = any(${pgArray(ids)}::uuid[])`
}

export interface VersionFields {
  sku: string | null
  barcode: string | null
  name: string | null
  visibility: 'visible' | 'hidden'
  hsCode: string | null
  customsDescription: string | null
  weightGrams: number | null
  lengthMm: number | null
  widthMm: number | null
  heightMm: number | null
  cost: { amount: string; currency: string } | null
  trackStock: boolean | null
  continueSelling: boolean | null
  /** Undefined keeps the version's class. */
  taxClassId?: string | null | undefined
  position: number
}

const versionRows = (tx: ScopedSql, rows: readonly (VersionFields & { id: string })[]) =>
  rowsOf(tx, rows.map(({ cost, taxClassId, ...v }) => ({ ...v, costAmount: cost?.amount ?? null, costCurrency: cost?.currency ?? null, taxClassId: taxClassId ?? null, keepTaxClass: taxClassId === undefined })))

export const insertVersions = async (tx: ScopedSql, storeId: string, productId: string, rows: readonly (VersionFields & { id: string })[]): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    insert into product_version (id, product_id, store_id, sku, barcode, name, visibility, hs_code, customs_description, weight_grams, length_mm, width_mm, height_mm,
      cost_amount, cost_currency, track_stock, continue_selling, tax_class_id, position)
    select x.id, ${productId}, ${storeId}, x.sku, x.barcode, x.name, x.visibility, x."hsCode", x."customsDescription", x."weightGrams", x."lengthMm", x."widthMm", x."heightMm",
      x."costAmount", x."costCurrency", x."trackStock", x."continueSelling", x."taxClassId", x.position
    from jsonb_to_recordset(${versionRows(tx, rows)}) as x(
      id uuid, sku text, barcode text, name text, visibility text, "hsCode" text, "customsDescription" text, "weightGrams" int,
      "lengthMm" int, "widthMm" int, "heightMm" int, "costAmount" bigint, "costCurrency" text, "trackStock" boolean, "continueSelling" boolean, "taxClassId" uuid, position int
    )
  `
}

export const updateVersions = async (tx: ScopedSql, rows: readonly (VersionFields & { id: string })[], now: Date): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    update product_version v set sku = x.sku, barcode = x.barcode, name = x.name, visibility = x.visibility, hs_code = x."hsCode",
      customs_description = x."customsDescription", weight_grams = x."weightGrams", length_mm = x."lengthMm", width_mm = x."widthMm", height_mm = x."heightMm",
      cost_amount = x."costAmount", cost_currency = x."costCurrency", track_stock = x."trackStock", continue_selling = x."continueSelling",
      position = x.position, updated_at = ${now}
    from jsonb_to_recordset(${versionRows(tx, rows)}) as x(
      id uuid, sku text, barcode text, name text, visibility text, "hsCode" text, "customsDescription" text, "weightGrams" int,
      "lengthMm" int, "widthMm" int, "heightMm" int, "costAmount" bigint, "costCurrency" text, "trackStock" boolean, "continueSelling" boolean, position int
    ) where v.id = x.id
  `
  // A class is the merchant side's to set (fact 37), so only a save that names one writes the column.
  if (rows.some((r) => r.taxClassId !== undefined)) {
    await tx`
      update product_version v set tax_class_id = x."taxClassId"
      from jsonb_to_recordset(${versionRows(tx, rows)}) as x(id uuid, "taxClassId" uuid, "keepTaxClass" boolean)
      where v.id = x.id and not x."keepTaxClass"
    `
  }
}

/** A removed version's photos stay on the product as its own, and its filter tags go, so no facet or rule counts it. */
export const softDeleteVersions = async (tx: ScopedSql, ids: readonly string[], now: Date): Promise<void> => {
  if (ids.length === 0) return
  await tx`update product_version set deleted_at = ${now}, updated_at = ${now} where id = any(${pgArray(ids)}::uuid[]) and deleted_at is null`
  await tx`delete from product_filter_value where version_id = any(${pgArray(ids)}::uuid[])`
}

/** Each version's choice for every option, replacing what those versions had. */
export const setVersionChoices = async (tx: ScopedSql, storeId: string, versionIds: readonly string[], rows: readonly { versionId: string; optionId: string; valueId: string }[]): Promise<void> => {
  if (versionIds.length === 0) return
  await tx`delete from product_version_option_value where version_id = any(${pgArray(versionIds)}::uuid[])`
  if (rows.length === 0) return
  await tx`
    insert into product_version_option_value (version_id, option_id, value_id, store_id)
    select x."versionId", x."optionId", x."valueId", ${storeId} from jsonb_to_recordset(${rowsOf(tx, rows)}) as x("versionId" uuid, "optionId" uuid, "valueId" uuid)
  `
}

/**
 * The versions' prices, one per currency: changed ones updated (their history closes), missing ones removed.
 * `onlyCurrency` replaces that currency's alone, so a supplier's save never touches the merchant's others (O10, O14).
 */
export const setVersionPrices = async (tx: ScopedSql, storeId: string, versionIds: readonly string[], rows: readonly { versionId: string; currency: string; amount: string; compareAt: string | null }[], onlyCurrency: string | null = null): Promise<void> => {
  if (versionIds.length === 0) return
  const json = rowsOf(tx, rows)
  await tx`
    delete from version_price vp where vp.version_id = any(${pgArray(versionIds)}::uuid[])
      and ${onlyCurrency === null ? tx`true` : tx`vp.currency = ${onlyCurrency}`}
      and not exists (select 1 from jsonb_to_recordset(${json}) as x("versionId" uuid, currency text) where x."versionId" = vp.version_id and x.currency = vp.currency)
  `
  if (rows.length === 0) return
  await tx`
    insert into version_price (version_id, store_id, currency, amount, compare_at_amount)
    select x."versionId", ${storeId}, x.currency, x.amount, x."compareAt" from jsonb_to_recordset(${json}) as x("versionId" uuid, currency text, amount bigint, "compareAt" bigint)
    on conflict (version_id, currency) do update set amount = excluded.amount, compare_at_amount = excluded.compare_at_amount, source = 'manual'
      where version_price.amount is distinct from excluded.amount or version_price.compare_at_amount is distinct from excluded.compare_at_amount
  `
}

export interface NewAsset {
  storeId: string
  sellerId: string | null
  key: string
  kind: 'image' | 'video' | 'file' | 'document'
  mime: string
  bytes: number
  width: number | null
  height: number | null
  checksum: string
  createdBy: string | null
  /** Only the system names a file as it creates it; a rider's role may not write the column. */
  name?: string
}

export const insertAsset = async (tx: ScopedSql, a: NewAsset): Promise<string> => {
  const [made] = await tx<{ id: string }[]>`
    insert into asset (store_id, seller_id, r2_key, kind, mime, bytes, width, height, checksum, created_by${a.name === undefined ? tx`` : tx`, name`})
    values (${a.storeId}, ${a.sellerId}, ${a.key}, ${a.kind}, ${a.mime}, ${a.bytes}, ${a.width}, ${a.height}, ${a.checksum}, ${a.createdBy}${a.name === undefined ? tx`` : tx`, ${a.name}`})
    returning id
  `
  if (!made) throw new Error('catalogue: asset insert returned nothing')
  return made.id
}

/** Whether Storefront › Assets already holds a file with these bytes (the library's own files, as `selectLibrary` lists them). */
export const hasLibraryChecksum = async (tx: ScopedSql, storeId: string, checksum: string): Promise<boolean> =>
  (
    await tx`select 1 from asset a where a.store_id = ${storeId} and a.seller_id is null and a.kind in ('image', 'video') and a.checksum = ${checksum}
      and not exists (select 1 from rider r where r.photo_asset_id = a.id) limit 1`
  ).length > 0

/** The library image already holding these bytes, so a copy made again reuses it (storefront AI-STUDIO §8). */
export const selectLibraryImageByChecksum = async (tx: ScopedSql, storeId: string, checksum: string): Promise<string | null> =>
  (await tx<{ id: string }[]>`select a.id from asset a where a.store_id = ${storeId} and a.seller_id is null and a.kind = 'image' and a.checksum = ${checksum} limit 1`)[0]?.id ?? null

/** A file the caller's scope can read: its R2 key and type, or null. */
export const selectAsset = async (tx: ScopedSql, storeId: string, id: string): Promise<{ r2_key: string; mime: string; bytes: number } | null> =>
  (await tx<{ r2_key: string; mime: string; bytes: number }[]>`select r2_key, mime, bytes from asset where id = ${id} and store_id = ${storeId}`)[0] ?? null

export interface LibraryAsset {
  id: string
  kind: 'image' | 'video'
  mime: string
  bytes: number
  width: number | null
  height: number | null
  name: string | null
  created_at: Date
  uses: number
}

/** Where a file is used, counted: the same references the shop policy lists (0290), plus the studio's chat and a rider's photo. */
const usesOf = (tx: ScopedSql) => tx`(
  (select count(*) from product_photo x where x.asset_id = a.id)
  + (select count(*) from product_video x where x.asset_id = a.id)
  + (select count(*) from collection x where x.image_asset_id = a.id)
  + (select count(*) from product_story x where a.id = any (x.asset_ids))
  + (select count(*) from story_block x where a.id = any (x.asset_ids))
  + (select count(*) from store x where x.logo_asset_id = a.id)
  + (select count(*) from storefront_content x where a.id = any (x.asset_ids) or x.cover_asset_id = a.id)
  + (select count(*) from storefront_content_translation x where a.id = any (x.asset_ids))
  + (select count(*) from storefront_brand x where a.id in (x.logo_asset_id, x.favicon_asset_id))
  + (select count(*) from storefront_seo x where x.share_asset_id = a.id)
)::int`

/** The merchant's own images and videos for Storefront › Assets, newest first; never a supplier's, a rider's or a private file. */
export const selectLibrary = async (tx: ScopedSql, storeId: string, o: { limit: number; before: { at: Date; id: string } | null; kind: 'image' | 'video' | null; search: string | null }): Promise<LibraryAsset[]> =>
  tx<LibraryAsset[]>`
    select a.id, a.kind, a.mime, a.bytes, a.width, a.height, a.name, a.created_at, ${usesOf(tx)} as uses
    from asset a
    where a.store_id = ${storeId} and a.seller_id is null and a.kind in ('image', 'video')
      and not exists (select 1 from rider r where r.photo_asset_id = a.id)
      and (${o.kind}::text is null or a.kind = ${o.kind})
      and (${o.search}::text is null or a.name ilike ${o.search === null ? null : `%${o.search.replaceAll(/[\\%_]/g, (c) => `\\${c}`)}%`})
      and (${o.before?.at ?? null}::timestamptz is null or (a.created_at, a.id) < (${o.before?.at ?? null}::timestamptz, ${o.before?.id ?? null}::uuid))
    order by a.created_at desc, a.id desc
    limit ${o.limit}`

export const renameAsset = async (tx: ScopedSql, storeId: string, id: string, name: string | null): Promise<boolean> =>
  (await tx`update asset set name = ${name} where id = ${id} and store_id = ${storeId} and seller_id is null and kind in ('image', 'video') returning id`).length > 0

/** A library file's R2 key and how often it is used, the row locked for the delete that follows; null for one that isn't the merchant's library's. */
export const selectLibraryUse = async (tx: ScopedSql, storeId: string, id: string): Promise<{ r2_key: string; uses: number; storefront_visible: boolean; in_draft: boolean } | null> =>
  (
    await tx<{ r2_key: string; uses: number; storefront_visible: boolean; in_draft: boolean }[]>`
      select a.r2_key, a.storefront_visible, exists (select 1 from design_draft d where d.store_id = a.store_id) as in_draft, ${usesOf(tx)} as uses from asset a
      where a.id = ${id} and a.store_id = ${storeId} and a.seller_id is null and a.kind in ('image', 'video')
        and not exists (select 1 from rider r where r.photo_asset_id = a.id)
      for update of a`
  )[0] ?? null

/** A file a design uses is readable by shoppers (migration 0375); another store's id changes nothing. */
export const makeVisible = async (tx: ScopedSql, storeId: string, id: string): Promise<void> => {
  await tx`update asset set storefront_visible = true where id = ${id} and store_id = ${storeId} and seller_id is null and kind = 'image'
    and not exists (select 1 from rider r where r.photo_asset_id = asset.id)`
}

/** The studio's chat keeps its words and shows no picture for a file that goes. */
export const deleteAsset = async (tx: ScopedSql, storeId: string, id: string): Promise<void> => {
  await tx`update design_message set image_asset_id = null where store_id = ${storeId} and image_asset_id = ${id}`
  await tx`delete from asset where id = ${id} and store_id = ${storeId} and seller_id is null and kind in ('image', 'video') and not exists (select 1 from rider r where r.photo_asset_id = asset.id)`
}

/** The product's photos in order, replacing what it had; each names a file the caller can read (migration 0042). */
export const setProductPhotos = async (tx: ScopedSql, storeId: string, productId: string, photos: readonly { assetId: string; alt: string | null }[]): Promise<void> => {
  await tx`delete from product_photo where product_id = ${productId}`
  if (photos.length > 0) {
    await tx`
      insert into product_photo (product_id, store_id, asset_id, position, alt)
      select ${productId}, ${storeId}, x."assetId", x.position, x.alt
      from jsonb_to_recordset(${rowsOf(tx, photos.map((p, position) => ({ ...p, position })))}) as x("assetId" uuid, position int, alt text)
    `
  }
  await tx`update product_version set photo_asset_id = null where product_id = ${productId} and photo_asset_id is not null and photo_asset_id <> all(${pgArray(photos.map((p) => p.assetId))}::uuid[])`
}

/** Each version's photo, one of the product's own (migration 0397's trigger refuses any other); null shows the main photo. */
export const setVersionPhotos = async (tx: ScopedSql, rows: readonly { versionId: string; assetId: string | null }[]): Promise<void> => {
  if (rows.length === 0) return
  await tx`
    update product_version v set photo_asset_id = x."assetId"
    from jsonb_to_recordset(${rowsOf(tx, rows)}) as x("versionId" uuid, "assetId" uuid)
    where v.id = x."versionId" and v.photo_asset_id is distinct from x."assetId"
  `
}

/** One photo at its place among the product's, as an import fetches them one at a time (#301). */
export const addProductPhoto = async (tx: ScopedSql, storeId: string, productId: string, photo: { assetId: string; alt: string | null; position: number }): Promise<void> => {
  await tx`insert into product_photo (product_id, store_id, asset_id, position, alt) values (${productId}, ${storeId}, ${photo.assetId}, ${photo.position}, ${photo.alt})`
}

export const setProductVideo = async (tx: ScopedSql, storeId: string, productId: string, video: { assetId: string | null; url: string | null } | null): Promise<void> => {
  await tx`delete from product_video where product_id = ${productId}`
  if (video) await tx`insert into product_video (product_id, store_id, asset_id, url) values (${productId}, ${storeId}, ${video.assetId}, ${video.url})`
}

/** A photo or video naming a file the caller can't use (migration 0042's triggers). */
export const fileRefused = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' && /catalogue: (no such file|that file is another owner|that file is the wrong kind|that photo is not one of the product)/.test(error.message)

/** Two options or two values of one, renamed onto each other in one save (the name indexes aren't deferrable). */
export const nameClash = (error: unknown): 'DUPLICATE_OPTION' | 'DUPLICATE_VALUE' | null =>
  uniqueViolation(error, 'product_option_name_key') ? 'DUPLICATE_OPTION' : uniqueViolation(error, 'product_option_value_name_key') ? 'DUPLICATE_VALUE' : null

export const skuTaken = (error: unknown): boolean => uniqueViolation(error, 'product_version_sku_key')
