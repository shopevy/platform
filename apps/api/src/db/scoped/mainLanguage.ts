import { pgArray, type ScopedSql } from './index'

// A change of main language swaps the catalogue's texts (#2002, CATALOG N14): the new main language's translation
// becomes the main text and the old main text the old language's translation. Web addresses (slugs) stay.

type Revised = 'product' | 'collection' | 'filter'
// `revised` is the row whose revision a change bumps, found by its id in `by`.
type OwnText = { entity: string; table: string; column: string; max: number; revised: Revised; by: string }

// Each translatable column with its own limit: a translation too long for it stays a translation, unswapped.
const ownTexts: readonly OwnText[] = [
  { entity: 'product', table: 'product', column: 'name', max: 255, revised: 'product', by: 'id' },
  { entity: 'product', table: 'product', column: 'description', max: 20_000, revised: 'product', by: 'id' },
  { entity: 'version', table: 'product_version', column: 'name', max: 255, revised: 'product', by: 'product_id' },
  { entity: 'collection', table: 'collection', column: 'name', max: 120, revised: 'collection', by: 'id' },
  { entity: 'collection', table: 'collection', column: 'description', max: 5_000, revised: 'collection', by: 'id' },
  { entity: 'filter', table: 'filter', column: 'name', max: 60, revised: 'filter', by: 'id' },
  { entity: 'filter_value', table: 'filter_value', column: 'name', max: 60, revised: 'filter', by: 'filter_id' },
]

const live = (tx: ScopedSql, t: OwnText) => (t.table === 'product' || t.table === 'product_version' || t.table === 'collection' ? tx`e.deleted_at is null` : tx`true`)

/** One entity's column: the old language gets every main text, and each translation that fits takes the main text's place. */
const swapOwn = async (tx: ScopedSql, storeId: string, from: string, to: string, t: OwnText, now: Date): Promise<string[]> => {
  const table = tx(t.table)
  const column = tx(t.column)
  const fits = tx`n.store_id = ${storeId} and n.language = ${to} and n.entity = ${t.entity} and n.field = ${t.column} and n.entity_id = e.id::text and char_length(n.text) <= ${t.max}`
  // Another language translated from the old main text stays "translated" against the new one.
  await tx`
    update translation x set source_hash = md5(n.text)
    from ${table} e join translation n on ${fits}
    where e.store_id = ${storeId} and ${live(tx, t)} and x.store_id = ${storeId} and x.entity = ${t.entity} and x.entity_id = e.id::text
      and x.field = ${t.column} and x.language <> ${from} and x.language <> ${to} and x.source_hash = md5(e.${column})
  `
  await tx`
    insert into translation (store_id, entity, entity_id, field, language, text, source_hash, updated_at)
    select ${storeId}, ${t.entity}, e.id::text, ${t.column}, ${from}, e.${column}, md5(coalesce(n.text, e.${column})), ${now}
    from ${table} e left join translation n on ${fits}
    where e.store_id = ${storeId} and ${live(tx, t)} and coalesce(e.${column}, '') <> ''
    on conflict (store_id, entity, entity_id, field, language) do update set text = excluded.text, source_hash = excluded.source_hash, updated_at = excluded.updated_at
  `
  const changed = await tx<{ id: string }[]>`
    update ${table} e set ${column} = n.text from translation n
    where e.store_id = ${storeId} and ${live(tx, t)} and ${fits}
    returning e.${tx(t.by)}::text as id
  `
  await tx`
    delete from translation n using ${table} e
    where e.store_id = ${storeId} and ${live(tx, t)} and ${fits}
  `
  return changed.map((c) => c.id)
}

type SharedName = { entity: 'option_name' | 'choice_name'; table: string; group: string }

const sharedNames: readonly SharedName[] = [
  { entity: 'option_name', table: 'product_option', group: 'product_id' },
  { entity: 'choice_name', table: 'product_option_value', group: 'option_id' },
]

/** Option and choice names are keyed by their main text, lowercased (0053), so a swap moves every language's key too. */
const swapShared = async (tx: ScopedSql, storeId: string, from: string, to: string, s: SharedName, now: Date): Promise<string[]> => {
  const table = tx(s.table)
  const group = tx(s.group)
  const fits = tx`n.store_id = ${storeId} and n.language = ${to} and n.entity = ${s.entity} and char_length(n.text) <= 60`
  const names =
    s.entity === 'option_name'
      ? tx`select lower(e.name) as key, min(e.name) as main from product_option e join product p on p.id = e.product_id and p.deleted_at is null where e.store_id = ${storeId} group by lower(e.name)`
      : tx`select lower(e.name) as key, min(e.name) as main from product_option_value e join product_option o on o.id = e.option_id join product p on p.id = o.product_id and p.deleted_at is null where e.store_id = ${storeId} group by lower(e.name)`
  await tx`
    insert into translation (store_id, entity, entity_id, field, language, text, source_hash, updated_at)
    select ${storeId}, x.entity, lower(n.text), 'name', x.language, x.text, case when x.source_hash = md5(x.entity_id) then md5(lower(n.text)) else x.source_hash end, ${now}
    from translation x join translation n on ${fits} and n.entity_id = x.entity_id
    where x.store_id = ${storeId} and x.entity = ${s.entity} and x.language <> ${from} and x.language <> ${to} and lower(n.text) <> x.entity_id
    on conflict do nothing
  `
  await tx`
    delete from translation x using translation n
    where ${fits} and x.store_id = ${storeId} and x.entity = ${s.entity} and x.entity_id = n.entity_id and x.language <> ${from} and x.language <> ${to} and lower(n.text) <> x.entity_id
  `
  await tx`
    insert into translation (store_id, entity, entity_id, field, language, text, source_hash, updated_at)
    select distinct on (coalesce(lower(n.text), m.key)) ${storeId}::uuid, ${s.entity}::text, coalesce(lower(n.text), m.key), 'name'::text, ${from}::text, m.main, md5(coalesce(lower(n.text), m.key)), ${now}::timestamptz
    from (${names}) m left join translation n on ${fits} and n.entity_id = m.key
    order by coalesce(lower(n.text), m.key), m.key
    on conflict (store_id, entity, entity_id, field, language) do update set text = excluded.text, source_hash = excluded.source_hash, updated_at = excluded.updated_at
  `
  // Two names that become one within an option or product would break its unique name, so both keep theirs.
  const changed = await tx<{ id: string }[]>`
    with planned as (
      select e.id, e.${group} as owner, n.text as name from ${table} e join translation n on ${fits} and n.entity_id = lower(e.name)
      where e.store_id = ${storeId} and n.text <> e.name
    ), after as (
      select e.${group} as owner, lower(coalesce(p.name, e.name)) as name from ${table} e left join planned p on p.id = e.id where e.store_id = ${storeId}
    ), clash as (select owner, name from after group by owner, name having count(*) > 1)
    update ${table} e set name = p.name from planned p
    where e.id = p.id and not exists (select 1 from clash c where c.owner = p.owner and c.name = lower(p.name))
    returning ${s.entity === 'option_name' ? tx`e.product_id` : tx`(select o.product_id from product_option o where o.id = e.option_id)`}::text as id
  `
  await tx`delete from translation n where ${fits}`
  return changed.map((c) => c.id)
}

/** Swaps every text between the old and the new main language, in the caller's transaction. */
export const swapMainTexts = async (tx: ScopedSql, storeId: string, from: string, to: string, now: Date): Promise<void> => {
  const changed: Record<Revised, Set<string>> = { product: new Set(), collection: new Set(), filter: new Set() }
  for (const t of ownTexts) for (const id of await swapOwn(tx, storeId, from, to, t, now)) changed[t.revised].add(id)
  for (const s of sharedNames) for (const id of await swapShared(tx, storeId, from, to, s, now)) changed.product.add(id)
  // An editor open on one of these sees it changed (STALE_REVISION) rather than saving the old main text back.
  for (const table of ['product', 'collection', 'filter'] as const) {
    const ids = [...changed[table]]
    if (ids.length > 0) await tx`update ${tx(table)} set revision = revision + 1${table === 'product' ? tx`, updated_at = ${now}` : tx``} where store_id = ${storeId} and id = any(${pgArray(ids)}::uuid[])`
  }
}
