import type postgres from 'postgres'
import type { ActivityEntry, ActivityLog, RequestFacts } from '#auth/activity'
import type { TenantContext } from '#core/tenancy'
import {
  countProducts,
  countStoreProducts,
  deleteOptions,
  fileRefused,
  deleteOptionValues,
  insertOptions,
  insertOptionValues,
  insertProduct,
  insertVersions,
  lockCatalogue,
  nameClash,
  selectPricingCurrency,
  selectProduct,
  selectProducts,
  setProductPhotos,
  setVersionPhotos,
  setProductsTaxClass,
  setProductsVisibility,
  setProductVideo,
  setVersionChoices,
  setVersionPrices,
  skuTaken,
  softDeleteProducts,
  softDeleteVersions,
  updateOptions,
  updateOptionValues,
  updateProduct,
  updateVersions,
  type CustomiseDisplay,
  type OptionWrite,
  type ProductFields,
  type ProductQuery,
  type ProductSort,
  type SortWindow,
  type ProductRow,
  type ValueWrite,
  type VersionFields,
} from '#db/scoped/catalog'
import { approvalRequired, submitForApproval } from '#db/scoped/approval'
import { queueStoreEvent } from '#db/scoped/storeEvents'
import { classesOfStore } from '#db/scoped/tax'
import { listingRefused, setProductListing, setProductSizeChart } from '#db/scoped/catalogListing'
import { knownFacetValues, setProductFilterValues } from '#db/scoped/catalogStructure'
import { withScope, type ScopedSql } from '#db/scoped/index'
import { manualCurrencies, questionRefused, selectProductQuestions, setCustomiseDisplay, setProductQuestions, storeHasQuestions, touchProduct, type QuestionRow } from '#db/scoped/questions'
import { approvalAudit } from './approval'
import { cleanListing, ListingInvalid, type CleanListing } from './listing'
import { cleanQuestions, copiedQuestions, extrasPriceChanged, foreignIds, questionWrites, type CleanQuestion, type QuestionRefusal } from './questions'
import { cleanProduct, invalidVersionField, reviewedChanges, supplierSlug, textLimits, type CatalogRefusal, type CleanProduct, type CleanVersion, type ProductInput, type VersionField } from './rules'
import { isUuid } from '#core/ids'

export { maxOptions, maxPhotos, maxVersions, refusedCategories, slugFrom, textLimits, type ProductInput } from './rules'
export { maxChoices, maxQuestions, type QuestionInput, type QuestionRefusal } from './questions'
export { assetsAudit, copyRepoImage, createAssetService, type AssetStore, type UploadResult } from './assets'
export { createKindService, downloadDays, downloadLimits, kindsAudit, maxKeysPerSave, shortestGiftCardMonths, type KindInput, type KindRefusal, type KindResult, type ProductKindView } from './kinds'
export { maxCollectionProducts } from '#db/scoped/catalogStructure'
export { maxSizeCharts } from '#db/scoped/catalogListing'
export { createSettingsService, settingsAudit, type SettingsRefusal, type SettingsResult } from './settings'
export { collectionsRecomputeKind, createStructureService, structureAudit, type StructureRefusal, type StructureResult } from './structure'
export { createTranslationService, translationAudit, type ProductTranslationInput, type SharedNameRow, type TextPatch, type TranslationResult, type TranslationRow } from './translations'
export { approvalAudit, createApprovalService, maxSendBackReason, type ApprovalResult } from './approval'
export {
  buildCatalogExport,
  catalogExportAudit,
  catalogExportFilter,
  catalogExportKind,
  catalogExportLifetimeMs,
  createCatalogExportService,
  exportDtoOf,
  type CatalogExportDto,
  type CatalogExportService,
  type PhotoUrl,
} from './exports'
export { catalogJobPayload, jobContextOf, jobPayloadOf, type CatalogJobPayload } from './jobScope'
export {
  createShopifyService,
  fetchShopPage,
  maxPicked,
  ShopUnauthorized,
  ShopUnavailable,
  shopifyAudit,
  type ShopConnect,
  type ShopFetchDeps,
  type ShopGateway,
  type ShopifyConnectionDto,
  type ShopifyRefusal,
  type ShopifyService,
} from './shopify'
export type { ShopProduct } from './shopifyFile'
export {
  attachImportPhoto,
  attachSampleCollectionPhoto,
  catalogImportAudit,
  catalogImportKind,
  catalogImportLifetimeMs,
  checkImport,
  createCatalogImportService,
  failCatalogImport,
  problemWords,
  importPhotoPayload,
  importPhotosKind,
  runImportChunk,
  sampleCollectionPhotoKind,
  sampleCollectionPhotoPayload,
  skipImportPhoto,
  type CatalogImportDto,
  type CatalogImportRefusal,
  type CatalogImportService,
  type LocationWarehouse,
  type ImportJobDeps,
  type PhotoFetch,
} from './imports'
export { importLimits, isShopifyFile, planImport, type ImportPlan, type ImportProblem, type PlanRefusal } from './importFile'
export { createStoryService, storyAudit, type Story, type StoryRefusal, type StoryResult } from './story'
export { maxModules, storyKinds, type StoryModule, type StoryGap } from './storyRules'
export type { ProductCounts, ProductFilter, ProductListRow, ProductRow, ProductSort, SortWindow } from '#db/scoped/catalog'
export { sortValueFits, sortValueOf } from '#db/scoped/catalog'

/** What a duplicate's name starts with, so the copy is told from its original in lists (CATALOG-DESIGN E6). */
const copyNamePrefix = 'Copy of '

// The catalogue's writes (CATALOG-DESIGN §3; ACCESS §7): one transaction per save in the caller's scope,
// so a supplier's save reaches only its own products and a merchant's reaches the whole store.

export const catalogAudit = {
  created: 'product.created',
  updated: 'product.updated',
  duplicated: 'product.duplicated',
  deleted: 'product.deleted',
  shown: 'product.shown',
  hidden: 'product.hidden',
  taxClassChanged: 'product.tax_class_changed',
} as const

export type SaveRefusal =
  | { reason: Exclude<CatalogRefusal, 'INVALID_INPUT'> | 'NOT_FOUND' | 'CURRENCY_REQUIRED' | 'SUPPLIER_FIELD' | 'FILE_REFUSED' | 'NOT_SHOWABLE' }
  | { reason: 'INVALID_INPUT'; field?: VersionField | undefined }
  | { reason: 'STALE_REVISION'; revision: number }
  | { reason: 'PLAN_LIMIT'; wanted: number }
  | { reason: 'PHOTO_LIMIT'; limit: number }
  | QuestionRefusal

/** `approval` as the save left it; `reviewed` the fields that sent a supplier's product back for approval (ACCESS §7.2). */
export type SaveResult =
  | { ok: true; id: string; slug: string; revision: number; approval: 'approved' | 'pending' | 'sent_back' | null; reviewed: ('name' | 'price' | 'photos')[] }
  | ({ ok: false } & SaveRefusal)

export interface CatalogDeps {
  sql: postgres.Sql
  context: TenantContext
  /** The person acting, for the activity log; a supplier's seller comes from `context`. */
  actor: { id: string; partnerId: string }
  activity: ActivityLog
  facts: RequestFacts
  now: () => Date
  /** The plan's product allowance, read before the locked count (saas/entitlements `allowanceFor`). */
  productAllowance: () => Promise<number>
  /** Photos a product may have on the store's plan (saas/entitlements `photosPerProductFor`, #1961). */
  photoAllowance: () => Promise<number>
  /** Asks, in the same transaction, for the store's automatic collections to be recomputed after commit (fact 14). */
  recompute: (tx: ScopedSql) => Promise<unknown>
}

const fieldsOf = (clean: CleanProduct, visibility: 'visible' | 'hidden'): ProductFields => ({
  name: clean.name,
  slug: clean.slug,
  description: clean.description,
  productType: clean.productType,
  category: clean.category,
  visibility,
  warrantyText: clean.warrantyText,
  returnsText: clean.returnsText,
  seoTitle: clean.seoTitle,
  seoDescription: clean.seoDescription,
  brand: clean.brand,
})

const versionFieldsOf = (v: CleanVersion, position: number): VersionFields => ({
  sku: v.sku,
  barcode: v.barcode,
  name: v.name,
  visibility: v.visible ? 'visible' : 'hidden',
  hsCode: v.hsCode,
  customsDescription: v.customsDescription,
  weightGrams: v.weightGrams,
  lengthMm: v.lengthMm,
  widthMm: v.widthMm,
  heightMm: v.heightMm,
  cost: v.cost,
  trackStock: v.trackStock,
  continueSelling: v.continueSelling,
  taxClassId: v.taxClassId,
  position,
})

/** A product as the engine writes it: its own fields, then the listing sections, chart and questions it was given (null keeps them). */
type Cleaned = CleanProduct & { listing: CleanListing | null; sizeChartId: string | null | undefined; questions: CleanQuestion[] | null; customiseDisplay: CustomiseDisplay | null }

const displays: Record<string, CustomiseDisplay> = { MODAL: 'modal', PRODUCT_PAGE: 'product_page', HIDDEN: 'hidden' }

const placeOf = (ids: readonly string[], id: string): number | null => {
  const at = ids.indexOf(id)
  return at === -1 ? null : at
}

class Refused extends Error {
  constructor(readonly refusal: SaveRefusal) {
    super(refusal.reason)
  }
}

export const createCatalogService = ({ sql, context, actor, activity, facts, now, productAllowance, photoAllowance, recompute }: CatalogDeps) => {
  const { storeId } = context
  const sellerId = context.sellerScope.kind === 'seller' ? context.sellerScope.sellerId : null
  const inScope = <T>(work: (tx: ScopedSql) => Promise<T>) => withScope(sql, context, work)

  const entry = (action: string, target: { id: string; label: string }): ActivityEntry => ({
    category: 'write',
    action,
    result: 'success',
    actorKind: 'person',
    actorId: actor.id,
    actorLabel: null,
    partnerId: actor.partnerId,
    storeId,
    sellerId,
    target: { type: 'product', ...target },
    reason: null,
    api: 'store',
    visibility: 'store',
    ...facts,
  })

  /** Options, values, versions, their choices and prices, matched by id to what the product has, a few statements in all. */
  const writeChildren = async (tx: ScopedSql, productId: string, clean: Cleaned, existing: ProductRow | null): Promise<{ ids: string[]; extrasChanged: boolean }> => {
    const at = now()
    const known = (ids: readonly string[], id: string | null) => {
      if (id !== null && !ids.includes(id)) throw new Refused({ reason: 'INVALID_INPUT' })
      return id
    }
    const options = clean.options.map((o, position) => {
      const before = existing?.options.find((e) => e.id === known(existing.options.map((x) => x.id), o.id)) ?? null
      const id = before?.id ?? crypto.randomUUID()
      const values = o.values.map((v, valuePosition) => {
        const kept = before ? known(before.values.map((x) => x.id), v.id) : null
        return { id: kept ?? crypto.randomUUID(), optionId: id, name: v.name, position: valuePosition, kept: kept !== null }
      })
      return { id, name: o.name, position, kept: before !== null, values }
    })
    const keptOptionIds = new Set(options.filter((o) => o.kept).map((o) => o.id))
    const keptValueIds = new Set(options.flatMap((o) => o.values.filter((v) => v.kept).map((v) => v.id)))
    const write = (o: OptionWrite) => ({ id: o.id, name: o.name, position: o.position })
    const value = (v: ValueWrite) => ({ id: v.id, optionId: v.optionId, name: v.name, position: v.position })
    const values = options.flatMap((o) => o.values)
    const before = existing?.versions.map((v) => v.id) ?? []
    const versions = clean.versions.map((v, position) => {
      const kept = known(before, v.id)
      return { id: kept ?? crypto.randomUUID(), kept: kept !== null, fields: versionFieldsOf(v, position), clean: v }
    })
    const ids = versions.map((v) => v.id)
    const choices = versions.flatMap((v) =>
      v.clean.choices.map((choice, i) => {
        const option = options[i]
        const chosen = option?.values.find((x) => x.name.toLowerCase() === choice.toLowerCase())
        return { versionId: v.id, optionId: option?.id ?? '', valueId: chosen?.id ?? '' }
      }),
    )
    const onlyCurrency = sellerId === null ? null : await selectPricingCurrency(tx)
    // One flight: the statements run in this order on the connection, and the ids are ours, so none waits on another's answer.
    // Removed options and values go first, so a name reused in the same save never meets its old row.
    await Promise.all([
      ...(existing
        ? [
            deleteOptions(tx, existing.options.filter((o) => !keptOptionIds.has(o.id)).map((o) => o.id)),
            deleteOptionValues(tx, existing.options.filter((o) => keptOptionIds.has(o.id)).flatMap((o) => o.values.filter((v) => !keptValueIds.has(v.id)).map((v) => v.id))),
          ]
        : []),
      updateOptions(tx, options.filter((o) => o.kept).map(write)),
      insertOptions(tx, storeId, productId, options.filter((o) => !o.kept).map(write)),
      updateOptionValues(tx, values.filter((v) => v.kept).map(value)),
      insertOptionValues(tx, storeId, values.filter((v) => !v.kept).map(value)),
      updateVersions(tx, versions.filter((v) => v.kept).map((v) => ({ id: v.id, ...v.fields })), at),
      insertVersions(tx, storeId, productId, versions.filter((v) => !v.kept).map((v) => ({ id: v.id, ...v.fields }))),
      setVersionChoices(tx, storeId, ids, choices),
      setVersionPrices(tx, storeId, ids, versions.flatMap((v) => v.clean.prices.map((p) => ({ versionId: v.id, ...p }))), onlyCurrency),
      softDeleteVersions(tx, before.filter((id) => !ids.includes(id)), at),
    ])
    if (clean.photos !== null) {
      await setProductPhotos(tx, storeId, productId, clean.photos)
    }
    await setVersionPhotos(tx, versions.flatMap((v) => (v.clean.photoAssetId === undefined ? [] : [{ versionId: v.id, assetId: v.clean.photoAssetId }])))
    if (clean.video !== undefined) await setProductVideo(tx, storeId, productId, clean.video)
    if (clean.filterValues !== null) {
      const known = await knownFacetValues(tx, storeId, clean.filterValues.map((f) => f.valueId))
      if (!clean.filterValues.every((f) => known.has(f.valueId))) throw new Refused({ reason: 'INVALID_FILTER' })
      await setProductFilterValues(tx, storeId, productId, clean.filterValues.map((f) => ({ valueId: f.valueId, versionId: f.version === null ? null : (ids[f.version] ?? null) })))
    }
    if (clean.listing) {
      const { specs, ...rest } = clean.listing
      // A specification mirrors a filter value of this store only, as a tag does.
      const mirrored = (specs ?? []).flatMap((spec) => (spec.filterValueId ? [spec.filterValueId] : []))
      if (mirrored.length > 0) {
        const known = await knownFacetValues(tx, storeId, mirrored)
        if (!mirrored.every((id) => known.has(id))) throw new Refused({ reason: 'INVALID_LISTING' })
      }
      await setProductListing(tx, storeId, productId, { ...rest, ...(specs ? { specs: specs.map(({ version, ...spec }) => ({ ...spec, versionId: version === null ? null : (ids[version] ?? null) })) } : {}) })
    }
    if (clean.sizeChartId !== undefined) await setProductSizeChart(tx, storeId, productId, clean.sizeChartId)
    if (clean.customiseDisplay) await setCustomiseDisplay(tx, storeId, productId, clean.customiseDisplay)
    const extrasChanged = clean.questions === null ? false : await writeQuestions(tx, productId, clean.questions, ids, existing !== null)
    await recompute(tx)
    return { ids, extrasChanged }
  }

  /** The product's questions as given, matched by id to what it has; answers whether an extra's price changed (ACCESS §7.2). */
  const writeQuestions = async (tx: ScopedSql, productId: string, questions: readonly CleanQuestion[], versionIds: readonly string[], existed: boolean): Promise<boolean> => {
    const before: QuestionRow[] = existed ? ((await selectProductQuestions(tx, [productId])).get(productId) ?? []) : []
    if (foreignIds(questions, before)) throw new Refused({ reason: 'INVALID_INPUT' })
    const writes = questionWrites(questions, versionIds, () => crypto.randomUUID())
    await setProductQuestions(tx, storeId, productId, writes)
    return extrasPriceChanged(before, writes)
  }

  const run = async (work: (tx: ScopedSql) => Promise<SaveResult>): Promise<SaveResult> => {
    try {
      return await inScope(work)
    } catch (error) {
      if (error instanceof Refused) return { ok: false, ...error.refusal }
      if (skuTaken(error)) return { ok: false, reason: 'DUPLICATE_SKU' }
      if (fileRefused(error)) return { ok: false, reason: 'FILE_REFUSED' }
      if (questionRefused(error)) return { ok: false, reason: 'INVALID_INPUT' }
      // product_related_check is the table's own check that a product never relates to itself.
      if (listingRefused(error) || (typeof error === 'object' && error !== null && 'constraint_name' in error && error.constraint_name === 'product_related_check')) return { ok: false, reason: 'LISTING_REFUSED' }
      const clash = nameClash(error)
      if (clash) return { ok: false, reason: clash }
      throw error
    }
  }

  /** More photos than the plan allows are refused, unless a product over a lowered limit isn't gaining any (#1961). */
  const checkPhotos = (product: CleanProduct, had: number, limit: number | null): void => {
    if (limit === null || product.photos === null || product.photos.length <= had) return
    if (product.photos.length > limit) throw new Refused({ reason: 'PHOTO_LIMIT', limit })
  }
  // Read before the save's transaction, as the product allowance is, and only for a save that sets photos.
  const photoLimitFor = (input: ProductInput): Promise<number | null> => (input.photos?.length ? photoAllowance() : Promise.resolve(null))

  /** `owner` is the product's, so its extras' currencies are its owner's to type whoever saves it (fact 51). */
  const clean = async (tx: ScopedSql, input: ProductInput, owner: string | null, mayShowHide = false): Promise<Cleaned> => {
    const currency = await selectPricingCurrency(tx)
    if (!currency) throw new Refused({ reason: 'CURRENCY_REQUIRED' })
    const result = cleanProduct(input, currency)
    if (result === 'INVALID_INPUT') throw new Refused({ reason: result, field: input.versions.map(invalidVersionField).find((f) => f !== null) ?? undefined })
    if (typeof result === 'string') throw new Refused({ reason: result })
    // Vendor input can't carry visibility on a new product (ACCESS §7.2), prices in the store's other currencies (CATALOG O14) or a kind
    // other than a physical item (CATALOG T14):
    // refused, not quietly dropped.
    if (sellerId !== null && ((result.visible !== null && !mayShowHide) || result.productType !== 'physical' || result.versions.some((v) => v.taxClassId !== undefined || v.prices.some((p) => p.currency !== currency)))) throw new Refused({ reason: 'SUPPLIER_FIELD' })
    // A version's tax class is one of the store's live ones (fact 37); a supplier's take the store's default.
    const classes = [...new Set(result.versions.flatMap((v) => (v.taxClassId ? [v.taxClassId] : [])))]
    if (classes.length > 0 && (await classesOfStore(tx, storeId, classes)) !== classes.length) throw new Refused({ reason: 'INVALID_INPUT' })
    const sizeChartId = input.sizeChartId === undefined ? undefined : input.sizeChartId === null ? null : input.sizeChartId.toLowerCase()
    if (sizeChartId && !isUuid(sizeChartId)) throw new Refused({ reason: 'INVALID_LISTING' })
    const questions = input.questions ? await cleanedQuestions(tx, input.questions, result.versions.length, currency, owner) : null
    const customiseDisplay = input.customiseDisplay ? (displays[input.customiseDisplay] ?? null) : null
    if (input.customiseDisplay && !customiseDisplay) throw new Refused({ reason: 'INVALID_INPUT' })
    try {
      const listing = input.listing ? cleanListing(input.listing, result.versions.length, 'marketRule' in input.listing) : null
      return { ...result, listing, sizeChartId, questions, customiseDisplay }
    } catch (error) {
      if (error instanceof ListingInvalid) throw new Refused({ reason: 'INVALID_LISTING' })
      throw error
    }
  }

  /** The currencies an amount on an owner's product may be typed in (fact 51): the pricing one; a merchant product's manual ones too. */
  const typedCurrencies = async (tx: ScopedSql, owner: string | null): Promise<Set<string>> => {
    const pricing = await selectPricingCurrency(tx)
    const manual = owner === null && sellerId === null ? await manualCurrencies(tx, storeId) : []
    return new Set([...(pricing ? [pricing] : []), ...manual])
  }

  const duplicatedQuestions = async (tx: ScopedSql, id: string, versionIds: readonly string[], owner: string | null): Promise<CleanQuestion[] | null> => {
    const rows = (await selectProductQuestions(tx, [id])).get(id) ?? []
    return rows.length === 0 ? null : copiedQuestions(rows, { versionOf: (v) => placeOf(versionIds, v), samePhotoOwner: true, currencies: await typedCurrencies(tx, owner) }).questions
  }

  /** Amounts in the pricing currency or, on a merchant product, a manual one it sells in (fact 51); a supplier's product takes the pricing one only. */
  const cleanedQuestions = async (tx: ScopedSql, input: NonNullable<ProductInput['questions']>, versionCount: number, pricingCurrency: string, owner: string | null): Promise<CleanQuestion[]> => {
    const cleaned = cleanQuestions(input, { versionCount, pricingCurrency, currencies: await typedCurrencies(tx, owner) })
    if (!Array.isArray(cleaned)) throw new Refused(cleaned)
    return cleaned
  }

  /**
   * A Stock-only supplier's proposal waits for the merchant whatever the switch says (decided on #337; 0050's guard).
   * `alongside` runs in the save's own transaction, so what it writes commits with the product or not at all (an import's progress).
   */
  const create = async (input: ProductInput, proposal = false, alongside?: (tx: ScopedSql, productId: string, versionIds: readonly string[]) => Promise<void>): Promise<SaveResult> => {
    const allowance = await productAllowance()
    const photoLimit = await photoLimitFor(input)
    return run(async (tx) => {
      const product = await clean(tx, input, sellerId)
      checkPhotos(product, 0, photoLimit)
      // Sent together, in this order: the count is read under the lock.
      const [, counted] = await Promise.all([lockCatalogue(tx, storeId), countStoreProducts(tx)])
      const wanted = counted + 1
      if (wanted > allowance) throw new Refused({ reason: 'PLAN_LIMIT', wanted })
      // A supplier's product is created visible, or hidden and pending while the store requires approval: 0050's guard decides.
      const visibility = sellerId !== null || product.visible !== false ? 'visible' : 'hidden'
      const made = await insertProduct(tx, { storeId, sellerId, createdBy: actor.id, fields: { ...fieldsOf(product, visibility), slug: sellerId !== null ? supplierSlug(product.slug) : product.slug } })
      const { ids: versionIds } = await writeChildren(tx, made.id, product, null)
      await activity.record(tx, entry(proposal ? approvalAudit.proposed : catalogAudit.created, { id: made.id, label: product.name }))
      await queueStoreEvent(tx, storeId, 'product.updated', { object: 'product', id: made.id }, crypto.randomUUID(), now())
      const pending = sellerId !== null && (proposal || (await approvalRequired(tx)))
      await alongside?.(tx, made.id, versionIds)
      return { ok: true, id: made.id, slug: made.slug, revision: 1, approval: pending ? 'pending' : null, reviewed: [] }
    })
  }

  /**
   * While approval is on, a supplier's save of an approved product whose name, a price or photo set changed, or of
   * one sent back, puts it back in the queue and off the storefront (ACCESS §7.2, CATALOG E3, L4).
   */
  const reviewAfterSave = async (tx: ScopedSql, id: string, label: string, changes: ('name' | 'price' | 'photos')[], existing: ProductRow): Promise<{ approval: ProductRow['approval_status']; reviewed: ('name' | 'price' | 'photos')[] }> => {
    if (sellerId === null || existing.approval_status === 'pending') return { approval: existing.approval_status, reviewed: [] }
    const reviewed = changes
    // A sent-back product is resubmitted whether or not approval is still on: only the merchant's review ends it.
    const resubmitting = existing.approval_status === 'sent_back'
    if (!resubmitting && (reviewed.length === 0 || !(await approvalRequired(tx)))) return { approval: existing.approval_status, reviewed: [] }
    await submitForApproval(tx, storeId, id, now())
    await activity.record(tx, { ...entry(approvalAudit.sentBackForApproval, { id, label }), reason: reviewed.length > 0 ? reviewed.join(', ') : 'resubmitted' })
    return { approval: 'pending', reviewed }
  }

  const propose = (input: ProductInput) => (sellerId === null ? Promise.reject(new Error('catalogue: only a supplier proposes')) : create(input, true))

  const update = async (id: string, revision: number, input: ProductInput, alongside?: (tx: ScopedSql, productId: string, versionIds: readonly string[]) => Promise<void>): Promise<SaveResult> => {
    const photoLimit = await photoLimitFor(input)
    return run(async (tx) => {
      const existing = await selectProduct(tx, storeId, id)
      if (!existing) throw new Refused({ reason: 'NOT_FOUND' })
      if (existing.revision !== revision) throw new Refused({ reason: 'STALE_REVISION', revision: existing.revision })
      const product = await clean(tx, input, existing.seller_id, true)
      checkPhotos(product, existing.photos.length, photoLimit)
      const visibility = product.visible === null ? existing.visibility : product.visible ? 'visible' : 'hidden'
      const held = (sellerId !== null ? existing.hidden_by !== null : existing.hidden_by === 'plan') || existing.approval_status === 'pending' || existing.approval_status === 'sent_back'
      if (visibility === 'visible' && existing.visibility !== 'visible' && held) throw new Refused({ reason: 'NOT_SHOWABLE' })
      // A live address changes only when asked for: a rename alone would break every link to it.
      const slug = !product.slugGiven || product.slug === existing.slug ? existing.slug : sellerId !== null ? supplierSlug(product.slug) : product.slug
      const done = await updateProduct(tx, { storeId, id, revision, fields: { ...fieldsOf(product, visibility), slug }, visibilityChange: visibility !== existing.visibility }, now())
      if (!done) throw new Refused({ reason: 'STALE_REVISION', revision: existing.revision })
      const { ids: versionIds, extrasChanged } = await writeChildren(tx, id, product, existing)
      await activity.record(tx, entry(catalogAudit.updated, { id, label: product.name }))
      await queueStoreEvent(tx, storeId, 'product.updated', { object: 'product', id }, crypto.randomUUID(), now())
      const changes = reviewedChanges(existing, product)
      const review = await reviewAfterSave(tx, id, product.name, extrasChanged && !changes.includes('price') ? [...changes, 'price'] : changes, existing)
      await alongside?.(tx, id, versionIds)
      return { ok: true, id, slug: done.slug, revision: revision + 1, ...review }
    })
  }

  /** A hidden copy named "Copy of …", stock not copied (decided on #337, #1446); SKUs and barcodes stay with the original, being unique. */
  const duplicate = async (id: string, options: { keepSizeChart: boolean }): Promise<SaveResult> => {
    const allowance = await productAllowance()
    return run(async (tx) => {
      const source = await selectProduct(tx, storeId, id)
      if (!source) throw new Refused({ reason: 'NOT_FOUND' })
      await lockCatalogue(tx, storeId)
      const wanted = (await countStoreProducts(tx)) + 1
      if (wanted > allowance) throw new Refused({ reason: 'PLAN_LIMIT', wanted })
      const copy: Cleaned = {
        name: `${copyNamePrefix}${source.name}`.slice(0, textLimits.name),
        description: source.description,
        slug: sellerId !== null ? supplierSlug(source.slug.replace(/-[a-z2-9]{6}$/, '')) : source.slug,
        slugGiven: true,
        productType: source.product_type,
        category: source.category,
        visible: false,
        warrantyText: source.warranty_text,
        returnsText: source.returns_text,
        seoTitle: source.seo_title,
        seoDescription: source.seo_description,
        brand: source.brand,
        options: source.options.map((o) => ({ id: null, name: o.name, values: o.values.map((v) => ({ id: null, name: v.name })) })),
        versions: source.versions.map((v) => ({
          id: null,
          choices: source.options.map((o) => o.values.find((value) => value.id === v.choices[o.id])?.name ?? ''),
          sku: null,
          barcode: null,
          name: v.name,
          visible: v.visibility === 'visible',
          prices: v.prices.map((p) => ({ currency: p.currency, amount: p.amount, compareAt: p.compare_at_amount })),
          cost: v.cost_amount !== null && v.cost_currency !== null ? { amount: v.cost_amount, currency: v.cost_currency } : null,
          weightGrams: v.weight_grams,
          lengthMm: v.length_mm,
          widthMm: v.width_mm,
          heightMm: v.height_mm,
          hsCode: v.hs_code,
          customsDescription: v.customs_description,
          trackStock: v.track_stock,
          taxClassId: v.tax_class_id,
          photoAssetId: v.photo_asset_id,
          continueSelling: v.continue_selling,
        })),
        // The same files, on the copy's own photos, which its versions show as the source's did.
        photos: source.photos.map((p) => ({ assetId: p.asset_id, alt: p.alt })),
        video: source.video ? { assetId: source.video.asset_id, url: source.video.url } : null,
        filterValues: source.filter_values.map((f) => ({ valueId: f.value_id, version: f.version_id === null ? null : source.versions.findIndex((v) => v.id === f.version_id) })).filter((f) => f.version !== -1),
        // The copy keeps the listing it was made from, and the chart, which is the same owner's.
        listing: {
          specs: source.specs.map((p) => ({ name: p.name, value: p.value, filterValueId: p.filter_value_id, version: p.version_id === null ? null : Math.max(-1, source.versions.findIndex((v) => v.id === p.version_id)) })).filter((p) => p.version !== -1),
          highlights: source.highlights,
          faqs: source.faqs,
          related: source.related,
          badgeIds: source.badge_ids,
          flags: source.flags,
          compliance: source.compliance,
          marketRule: source.market_rule,
        },
        sizeChartId: options.keepSizeChart ? source.size_chart_id : null,
        // The same questions, versions by place: the copy's are in the source's order (CATALOG E2). None: nothing written.
        questions: source.has_questions ? await duplicatedQuestions(tx, id, source.versions.map((x) => x.id), source.seller_id) : null,
        customiseDisplay: source.customise_display,
      }
      // A supplier's copy stays the supplier's and is created as its products are (ACCESS §7.2).
      const made = await insertProduct(tx, { storeId, sellerId: source.seller_id, createdBy: actor.id, fields: fieldsOf(copy, sellerId !== null ? 'visible' : 'hidden') })
      await writeChildren(tx, made.id, copy, null)
      await activity.record(tx, entry(catalogAudit.duplicated, { id: made.id, label: source.name }))
      const pending = sellerId !== null && (await approvalRequired(tx))
      return { ok: true, id: made.id, slug: made.slug, revision: 1, approval: pending ? 'pending' : null, reviewed: [] }
    })
  }

  const remove = (ids: readonly string[]) =>
    inScope(async (tx) => {
      const gone = await softDeleteProducts(tx, storeId, ids, now())
      await activity.recordAll(tx, gone.map((g) => entry(catalogAudit.deleted, { id: g.id, label: g.name })))
      if (gone.length > 0) await recompute(tx)
      return gone.length
    })

  /** The merchant side's bulk "Change tax category" (CatList; fact 37): a supplier's products take the store's default. */
  const setTaxClass = (ids: readonly string[], taxClassId: string | null) =>
    inScope(async (tx): Promise<number | 'NOT_FOUND'> => {
      if (sellerId !== null) throw new Error('catalogue: a supplier never sets a tax class')
      if (taxClassId !== null && (!isUuid(taxClassId) || (await classesOfStore(tx, storeId, [taxClassId])) !== 1)) return 'NOT_FOUND'
      const changed = await setProductsTaxClass(tx, storeId, ids, taxClassId, now())
      await activity.recordAll(tx, changed.map((c) => entry(catalogAudit.taxClassChanged, { id: c.id, label: c.name })))
      return changed.length
    })

  /** The merchant side's bulk show and hide (CatList); a supplier never reaches it. */
  const setVisibility = (ids: readonly string[], visible: boolean) =>
    inScope(async (tx) => {
      if (sellerId !== null) throw new Error('catalogue: a supplier never sets visibility')
      const changed = await setProductsVisibility(tx, storeId, ids, visible ? 'visible' : 'hidden', now())
      await activity.recordAll(tx, changed.map((c) => entry(visible ? catalogAudit.shown : catalogAudit.hidden, { id: c.id, label: c.name })))
      return changed.length
    })

  const list = (query: Omit<ProductQuery, 'currency'>, window: SortWindow, sort: ProductSort = 'created') =>
    inScope(async (tx) => {
      const currency = await selectPricingCurrency(tx)
      // A supplier's filter is its own scope; the supplier filter is the merchant's.
      return { currency, rows: await selectProducts(tx, storeId, { ...query, seller: sellerId !== null ? null : query.seller, currency }, window, sort) }
    })

  const counts = () => inScope((tx) => countProducts(tx, storeId))

  const get = (id: string) =>
    inScope(async (tx) => ({ currency: await selectPricingCurrency(tx), product: await selectProduct(tx, storeId, id) }))

  /** A product's questions in order (CATALOG facts 49–57). */
  const questions = (productId: string) => inScope(async (tx) => (await selectProductQuestions(tx, [productId])).get(productId) ?? [])

  /** Whether any undeleted product of the store asks questions (OFFERS-DESIGN §3.1). */
  const hasCustomisation = () => inScope((tx) => storeHasQuestions(tx, storeId))

  /** CATALOG U12: both products are ones the caller can see, so a supplier copies only between its own. */
  const copyQuestions = (fromId: string, toId: string, revision: number): Promise<SaveResult & { dropped?: { amounts: number; versionLimits: number; photos: number } }> => {
    let dropped = { amounts: 0, versionLimits: 0, photos: 0 }
    return run(async (tx) => {
      const [source, target] = await Promise.all([selectProduct(tx, storeId, fromId), selectProduct(tx, storeId, toId)])
      if (!source || !target || fromId === toId) throw new Refused({ reason: 'NOT_FOUND' })
      if (target.revision !== revision) throw new Refused({ reason: 'STALE_REVISION', revision: target.revision })
      const keyOf = (p: ProductRow, versionId: string) => {
        const v = p.versions.find((x) => x.id === versionId)
        return v ? p.options.map((o) => `${o.name.toLowerCase()}=${(o.values.find((value) => value.id === v.choices[o.id])?.name ?? '').toLowerCase()}`).join('|') : null
      }
      const targetKeys = target.versions.map((v) => keyOf(target, v.id))
      const copied = copiedQuestions((await selectProductQuestions(tx, [fromId])).get(fromId) ?? [], {
        versionOf: (v) => {
          const key = keyOf(source, v)
          const at = key === null ? -1 : targetKeys.indexOf(key)
          return at === -1 ? null : at
        },
        samePhotoOwner: source.seller_id === target.seller_id,
        currencies: await typedCurrencies(tx, target.seller_id),
      })
      dropped = copied.dropped
      const done = await touchProduct(tx, storeId, toId, revision, now())
      if (!done) throw new Refused({ reason: 'STALE_REVISION', revision: target.revision })
      const extrasChanged = await writeQuestions(tx, toId, copied.questions, target.versions.map((v) => v.id), true)
      await setCustomiseDisplay(tx, storeId, toId, source.customise_display)
      await recompute(tx)
      await activity.record(tx, entry(catalogAudit.updated, { id: toId, label: target.name }))
      await queueStoreEvent(tx, storeId, 'product.updated', { object: 'product', id: toId }, crypto.randomUUID(), now())
      const review = await reviewAfterSave(tx, toId, target.name, extrasChanged ? ['price'] : [], target)
      return { ok: true, id: toId, slug: done.slug, revision: revision + 1, ...review }
    }).then((result) => (result.ok ? { ...result, dropped } : result))
  }

  return { list, counts, get, create, propose, update, duplicate, remove, setVisibility, setTaxClass, questions, hasCustomisation, copyQuestions }
}
