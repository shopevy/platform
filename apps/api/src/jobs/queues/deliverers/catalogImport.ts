import type postgres from 'postgres'
import { z } from 'zod'
import type { SecretBox } from '#auth/secretBox'
import type { AssetStore, ShopConnect } from '#engine/modules/catalog/index'
import {
  attachImportPhoto,
  attachSampleCollectionPhoto,
  catalogJobPayload,
  checkImport,
  createAssetService,
  createCatalogService,
  createTranslationService,
  failCatalogImport,
  fetchShopPage,
  importPhotoPayload,
  jobContextOf,
  runImportChunk,
  sampleCollectionPhotoPayload,
  skipImportPhoto,
  type CatalogJobPayload,
  type ImportJobDeps,
  type PhotoFetch,
} from '#engine/modules/catalog/index'
import type { DnsLookup } from '#integrations/dns/doh'
import { shopAssetPath } from '#apis/shop/catalog'
import { fetchLocal, localLink } from '#integrations/http/localFetch'
import { fetchPublic } from '#integrations/http/publicFetch'
import { withScope } from '#db/scoped/index'
import { insertOutboxMany } from '#db/scoped/outbox'
import { selectSamplePhotoKey } from '#db/scoped/storeCategories'
import { activityLog } from '#saas/activity/index'
import { allowanceFor, photosPerProductFor } from '#saas/entitlements/index'
import { queueSideEffect } from '#saas/outbox/index'
import { defaultRelayOptions, type Deliverer, type Effect } from '../outbox-relay'

// `import.catalog` and `import.photos` (CATALOG K; FIRST-RELEASE §13): a catalogue import's check, its run a chunk at
// a time, and its photos one at a time, each in the importer's own scope and within its delivery's limit (api/README.md §5).

/** Longer than the relay's 10 s: queue consumers run away from the database's region (#1300, #1301). */
const chunkTimeoutMs = 60_000
/** A chunk stops taking products this long before its limit, leaving room to save its progress. */
const chunkBudgetMs = chunkTimeoutMs - 15_000
const maxPhotoBytes = 20 * 1024 * 1024

// A fetch names the page it reads (null for the first), so delivering it twice adds that page once.
const jobPayload = catalogJobPayload.extend({ phase: z.enum(['fetch', 'check', 'run']), after: z.string().max(2000).nullable().optional(), expect: z.enum(['csv', 'shopify']).optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional() }).strict()
const photoPayload = catalogJobPayload.extend(importPhotoPayload.shape).strict()
const collectionPhotoPayload = catalogJobPayload.extend(sampleCollectionPhotoPayload.shape).strict()

/** The run's catalogue, translations and outbox, in the importer's own scope. */
export const catalogImportDeps = (sql: postgres.Sql, p: CatalogJobPayload, effect: Pick<Effect, 'id'>, now: () => Date): ImportJobDeps => {
  const context = jobContextOf(p)
  // Read once for the delivery: its chunk's products are all held to the plan as it was when the chunk began.
  let allowance: Promise<number> | undefined
  let photoAllowance: Promise<number> | undefined
  const actor = { id: p.caller.kind === 'support' ? p.caller.partnerUserId : p.caller.userId, partnerId: p.partnerId }
  const facts = { requestId: effect.id, ip: null, userAgent: null }
  const catalog = createCatalogService({
    sql,
    context,
    actor,
    activity: activityLog,
    facts,
    now,
    productAllowance: () => (allowance ??= allowanceFor(sql, context, 'products', now())),
    photoAllowance: () => (photoAllowance ??= photosPerProductFor(sql, context, now())),
    // The run asks once at the end of each chunk (runImportChunk), not once a product.
    recompute: async () => {},
  })
  const translations = createTranslationService({ sql, context, actor, activity: activityLog, facts, now })
  return {
    sql,
    context,
    actor,
    activity: activityLog,
    facts,
    now,
    catalog,
    saveTranslationIn: translations.saveProductTranslationIn,
    queue: (tx, kind, key, payload) => queueSideEffect(tx, { kind, idempotencyKey: key, payload, partnerId: p.partnerId, storeId: p.storeId }),
    queueMany: (tx, kind, effects) => insertOutboxMany(tx, effects.map((e) => ({ kind, idempotencyKey: e.key, payload: e.payload, partnerId: p.partnerId, storeId: p.storeId }))),
    photoAllowance: () => (photoAllowance ??= photosPerProductFor(sql, context, now())),
  }
}

const failingLast = async (sql: postgres.Sql, p: CatalogJobPayload, effect: Effect, now: () => Date, work: () => Promise<void>) => {
  try {
    await work()
  } catch (error) {
    if (effect.attempt >= defaultRelayOptions.maxAttempts) await failCatalogImport({ sql, context: jobContextOf(p), now }, p.jobId)
    throw error
  }
}

/** A connected import reads its shop first (`fetch`), a page a delivery, with the store's sealed token. */
export const catalogImportDeliverer = (sql: postgres.Sql, shop: ShopConnect | null, secrets: SecretBox | null, now: () => Date = () => new Date()): Deliverer => ({
  timeoutMs: chunkTimeoutMs,
  deliver: async (effect) => {
    const parsed = jobPayload.safeParse(effect.payload)
    if (!parsed.success) throw new Error('import.catalog: bad payload')
    const p = parsed.data
    const deps = catalogImportDeps(sql, p, effect, now)
    const phases = {
      fetch: () => fetchShopPage({ ...deps, shop, secrets }, p.jobId, p.after ?? null),
      check: () => checkImport(deps, p.jobId, p.expect, p.currency),
      run: () => runImportChunk(deps, p.jobId, chunkBudgetMs),
    }
    await failingLast(sql, p, effect, now, phases[p.phase])
  },
})

const readAsset = async (assets: AssetStore, key: string): Promise<{ ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; code: 'GONE' }> => {
  const object = await assets.get(key)
  return object ? { ok: true, bytes: new Uint8Array(await new Response(object.body).arrayBuffer()) } : { ok: false, code: 'GONE' }
}

const storeAsImage = async (deps: ImportJobDeps, assets: AssetStore, bytes: Uint8Array<ArrayBuffer>): ReturnType<PhotoFetch> => {
  const stored = await createAssetService({ sql: deps.sql, context: deps.context, actor: deps.actor, activity: activityLog, facts: deps.facts, store: assets }).upload(bytes)
  return stored.ok && stored.asset.kind === 'image' ? { ok: true, assetId: stored.asset.id } : { ok: false, code: 'PHOTO_REFUSED' }
}

export interface PhotoDeliveryOptions {
  now?: () => Date
  fetchImpl?: typeof fetch
  /** DNS_LOCAL: a `*.localhost` link to a public asset is read from the local Worker (localFetch.ts). */
  localPhotos?: boolean
}

/** A photo is fetched from a public address (publicFetch.ts), or a sample's copy, and stored as the importer's own file. */
export const importPhotosDeliverer = (sql: postgres.Sql, assets: AssetStore | null, lookup: DnsLookup, { now = () => new Date(), fetchImpl, localPhotos = false }: PhotoDeliveryOptions = {}): Deliverer => ({
  deliver: async (effect) => {
    const parsed = photoPayload.safeParse(effect.payload)
    if (!parsed.success) throw new Error('import.photos: bad payload')
    const p = parsed.data
    const deps = catalogImportDeps(sql, p, effect, now)
    // A sample import's photos are Shopevy's copies (DATA-MODEL §7.2): only its job sets sampleCategoryId, and only that
    // sample's own map can name an R2 key. Every other import's photo is fetched as before, with no extra query.
    const sampleCategoryId = p.sampleCategoryId
    const fetchPhoto: PhotoFetch = async (url) => {
      if (!assets) return { ok: false, code: 'PHOTO_UNAVAILABLE' }
      const key = sampleCategoryId ? await withScope(sql, deps.context, (tx) => selectSamplePhotoKey(tx, sampleCategoryId, url)) : null
      const local = localPhotos ? localLink(url, shopAssetPath) : null
      const got = key
        ? await readAsset(assets, key)
        : local
          ? await fetchLocal(local, { maxBytes: maxPhotoBytes, timeoutMs: 3_500, ...(fetchImpl ? { fetchImpl } : {}) })
          : await fetchPublic(url, { lookup, maxBytes: maxPhotoBytes, timeoutMs: 3_500, tries: 2, ...(fetchImpl ? { fetchImpl } : {}) })
      if (!got.ok) return { ok: false, code: got.code === 'TOO_LARGE' ? 'PHOTO_REFUSED' : 'PHOTO_UNAVAILABLE' }
      return storeAsImage(deps, assets, got.bytes)
    }
    // A photo is a line of the import, not its end: after the last attempt it's reported and the run goes on (K6).
    try {
      await attachImportPhoto(deps, p.jobId, p, fetchPhoto)
    } catch (error) {
      if (effect.attempt >= defaultRelayOptions.maxAttempts) return skipImportPhoto(deps, p.jobId, p)
      throw error
    }
  },
})

/** A sample collection's photo (DATA-MODEL §7.2): only that sample's own copy in R2, never an address. */
export const sampleCollectionPhotoDeliverer = (sql: postgres.Sql, assets: AssetStore | null, now: () => Date = () => new Date()): Deliverer => ({
  deliver: async (effect) => {
    const parsed = collectionPhotoPayload.safeParse(effect.payload)
    if (!parsed.success) throw new Error('import.collection_photo: bad payload')
    const p = parsed.data
    const deps = catalogImportDeps(sql, p, effect, now)
    await attachSampleCollectionPhoto(deps, p, async (ref) => {
      const key = assets ? await withScope(sql, deps.context, (tx) => selectSamplePhotoKey(tx, p.sampleCategoryId, ref)) : null
      const got = assets && key ? await readAsset(assets, key) : null
      return assets && got?.ok ? storeAsImage(deps, assets, got.bytes) : { ok: false, code: 'PHOTO_UNAVAILABLE' }
    })
  },
})
