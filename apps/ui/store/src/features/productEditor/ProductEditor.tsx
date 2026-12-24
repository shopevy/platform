import { isApiError } from '@dripfunnel/shared/graphql'
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, Toast, useScreenState, type ConfirmDialogProps } from '@dripfunnel/shared/ui'
import '@dripfunnel/shared/ui/list.css'
import '@dripfunnel/shared/ui/states.css'
import { getRouteApi, Link, useBlocker, useNavigate, useParams, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { loadApprovalRequired, loadFacets, loadPricing, loadStoreCurrencies, loadProduct, loadProductBasics, loadProductCollections, loadSizeCharts, loadTaxSetup, saveProduct, setProductCollections, uploadPhoto, type EditorProduct, type ProductBasics, type TaxSetup } from '../../api/productEditor'
import { deleteProducts, loadHandPicked } from '../../api/products'
import { addLicenceKeys, loadProductKind, maxKeyLength, maxKeysPerSave, saveProductKind, type ProductKindView } from '../../api/productKinds'
import { adjustReasons, adjustStock, loadProductStock, loadStockHistory, loadWarehouses, setStock, type StockLevel, type Warehouse } from '../../api/stock'
import { harnessEnabled } from '../../harness'
import { fill, formatCount, messages, plural } from '../../messages'
import { copyProduct } from '../common/copyProduct'
import { takeFlash } from '../offers/flash'
import { editorAccessOf } from '../common/access'
import { ChoicesCard, type Ask } from './ChoicesCard'
import { QuestionsSection } from './QuestionsSection'
import { amountsOf, blankDraft, draftOf, inputOf, isDirty, problemsOf, stockChangesOf, versionKey, withAmounts, type Draft, type DraftProblem, type ListingSection, type ProductKind, type Units } from '../common/productDraft'
import { detailsOf, kindChanged, kindInputOf, kindProblemsOf, keysOf, type KindDetails, type KindProblem } from '../common/kindDetails'
import { amountLabel, DownloadCard, GiftCardCard, ServiceCard } from './KindCards'
import { GiftCardsIssued } from './GiftCardsIssued'
import { type VersionPhotoUpload } from './VersionPhotoDialog'
import { BasicsCard, KindCard, maxPhotos, PhotosCard, photosFullText, photosTaken, PriceCard, type PendingPhoto } from './EditorCards'
import { uploadCheckedVideo } from '../common/videoUpload'
import { EditorSections, SidePanel } from './EditorSections'
import { CollectionsPart, ListingSections, type EditorExtras as Extras, type UnavailableChoice } from './ListingSections'
import { signed, StockCard, type StockHistoryView } from './StockCard'
import { LanguageTabs, languageTabId } from '../common/LanguageTabs'
import { todoCount, TranslationView } from './TranslationView'
import { MarketPrices, PricesAbroad } from './PricesAbroad'
import { editorSample, editorStates } from './editorStates'
import { trackActivated } from '../../tracking/tracking'
import './editor.css'

const words = messages.editor
const shellRoute = getRouteApi('/_app')

type Loaded = { product: EditorProduct | null; videoOn: boolean; photoLimit: number; currency: string; units: Units; tax: TaxSetup | null; approvalRequired: boolean; warehouses: Warehouse[]; levels: Map<string, StockLevel[]>; extras: Extras; kindView: ProductKindView | null }


const sectionKeys: readonly ListingSection[] = ['specs', 'highlights', 'faqs', 'related', 'badges', 'sizeCharts']

const aplusOf = (basics: ProductBasics): 'on' | null => {
  const f = basics.features.find((x) => x.key === 'aplus')
  return f?.enabled && f.inPlan !== false ? 'on' : null
}

/** Product video is offered once the plan has it and Settings › Catalogue has it switched on (CATALOG F9). */
const videoOf = (basics: ProductBasics): boolean => {
  const f = basics.features.find((x) => x.key === 'video')
  return Boolean(f?.enabled) && f?.inPlan !== false
}

const loadExtras = async (basics: ProductBasics, merchant: boolean, productId: string | null): Promise<Extras> => {
  const on = new Set(basics.features.filter((f) => f.enabled && f.inPlan !== false).map((f) => f.key))
  const shown = new Set<ListingSection>([...sectionKeys.filter((k) => on.has(k)), 'filters', 'legal'])
  // A section whose choices fail to load says so and offers none; the rest of the editor still works.
  const unavailable = new Set<UnavailableChoice>()
  const orNone = <T,>(load: Promise<T[]>, key: UnavailableChoice) => load.catch(() => (unavailable.add(key), [] as T[]))
  const [facets, sizeCharts, handPicked, memberships, currencies, pricing] = await Promise.all([
    orNone(loadFacets(), 'facets'),
    shown.has('sizeCharts') ? orNone(loadSizeCharts(), 'sizeCharts') : Promise.resolve([]),
    merchant ? orNone(loadHandPicked(), 'collections') : Promise.resolve([]),
    merchant && productId ? orNone(loadProductCollections(productId), 'collections') : Promise.resolve([]),
    merchant ? orNone(loadStoreCurrencies(), 'prices') : Promise.resolve([]),
    merchant && productId ? orNone(loadPricing(productId), 'prices') : Promise.resolve([]),
  ])
  return {
    languages: { main: basics.mainLanguage, others: basics.translationLanguages },
    currencies,
    converted: new Map(pricing.map((p) => [p.versionId, p.prices])),
    choices: { shown, facets, sizeCharts, collections: merchant ? { handPicked, automatic: memberships.filter((m) => m.kind !== 'manual') } : null, aplus: aplusOf(basics), unavailable },
    badges: merchant && shown.has('badges') ? basics.badges : null,
    memberships,
  }
}
type View = { kind: 'loading' } | { kind: 'error' } | { kind: 'notFound' } | ({ kind: 'ready' } & Loaded)

const problemWords = (units: Units, kind: ProductKind): Record<DraftProblem | KindProblem, string> => ({
  name: words.name.missing,
  price: kind === 'gift_card' ? words.kinds.giftCard.missing : words.price.missing,
  compare: words.price.compareLow,
  cost: words.refused.INVALID_PRICE,
  options: words.refused.OPTION_VALUES_REQUIRED,
  versions: words.refused.VERSION_CHOICES,
  tooMany: words.refused.TOO_MANY_VERSIONS,
  weight: fill(words.sections.weightInvalid, { example: words.sections.units[units].weightPlaceholder }),
  box: fill(words.sections.boxInvalid, { example: words.sections.units[units].boxPlaceholder }),
  hsCode: words.sections.hsCodeInvalid,
  stock: words.stock.invalid,
  manual: words.refused.INVALID_PRICE,
  questions: words.refused.INVALID_QUESTION,
  file: words.kinds.download.missing,
  keys: fill(words.kinds.download.keysInvalid, { max: formatCount(maxKeysPerSave), length: formatCount(maxKeyLength) }),
})

const closedHistory: StockHistoryView = { open: false, rows: null, more: false, failed: false }

// A new product's counts and collections that didn't save ride the navigation to its own page, which loads it fresh, to be saved
// again there; history state belongs to that one navigation, so they never reach another store, seat or session.
declare module '@tanstack/react-router' {
  interface HistoryState {
    unsavedCounts?: Record<string, Record<string, string>> | undefined
    unsavedCollections?: string[] | undefined
    /** A new download's, service's or gift card's details that didn't save; never its licence keys. */
    unsavedDetails?: Omit<KindDetails, 'keys'> | undefined
  }
}

const refusalOf = (error: unknown, supplier = false): string => {
  if (!isApiError(error)) return words.refused.other
  // A plan refusal names what the plan lacks: only `products` is the product limit.
  if (error.code === 'PLAN_LIMIT') {
    const key = error.details['key']
    const limit = error.details['limit']
    if (key === 'photos_per_product' && typeof limit === 'number') return photosFullText(limit, supplier)
    const section = typeof key === 'string' ? (words.notInPlan as Record<string, string | undefined>)[key] : undefined
    if (section) return section
  }
  const known = (words.refused as Record<string, string>)[error.code]
  return known ?? words.refused.other
}

const namedFields: Record<string, DraftProblem | undefined> = { hsCode: 'hsCode', weight: 'weight', box: 'box' }

/** The field an INVALID_INPUT refusal names, when the editor has a message for it. */
const refusedFieldOf = (error: unknown): DraftProblem | null => {
  if (!isApiError(error, 'INVALID_INPUT')) return null
  const field = error.details['field']
  return (typeof field === 'string' && namedFields[field]) || null
}

const kindRefusalOf = (error: unknown): string => {
  const known: Record<string, string | undefined> = words.kinds.refused
  return (isApiError(error) && known[error.code]) || words.kinds.refused.other
}

/** The product editor (CatEditor, FIRST-RELEASE §11); `new` opens an empty one. ?state= per editorStates.ts. */
export const ProductEditor = () => {
  const shell = shellRoute.useLoaderData()
  const { productId = 'new' } = useParams({ strict: false })
  const navigate = useNavigate()
  const isNew = productId === 'new'
  const forced = useScreenState(editorStates, harnessEnabled)
  const sample = useMemo(() => editorSample(forced), [forced])
  const seat = sample ? sample.seat : shell.acting
  const access = editorAccessOf(seat, sample ? sample.readOnly : (shell.state?.readOnly ?? false), isNew)
  const supplierName = seat.seller && 'name' in (seat.seller as object) ? (seat.seller as { name: string }).name : null

  const [view, setView] = useState<View>({ kind: 'loading' })
  const [draft, setDraft] = useState<Draft>(blankDraft)
  const [saved, setSaved] = useState<Draft>(blankDraft)
  const [showProblems, setShowProblems] = useState(false)
  // A field the server refused stays marked until the draft changes.
  const [refused, setRefused] = useState<{ draft: Draft; problems: DraftProblem[] } | null>(null)
  const page = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)
  const [problemTick, setProblemTick] = useState(0)
  const [failure, setFailure] = useState<{ text: string; stale: boolean } | null>(null)
  const [pending, setPending] = useState<PendingPhoto[]>([])
  const [ask, setAsk] = useState<Parameters<Ask>[0] | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [history, setHistory] = useState<StockHistoryView>(closedHistory)
  const [language, setLanguage] = useState<string | null>(null)
  const panelId = useId()
  const [todo, setTodo] = useState<Record<string, number>>({})
  const [translationDirty, setTranslationDirty] = useState(false)
  const countRows = useCallback((rows: Parameters<typeof todoCount>[0]) => {
    if (language) setTodo((t) => ({ ...t, [language]: todoCount(rows) }))
  }, [language])
  const files = useRef(new Map<string, File>())
  // The id of the video now being checked or uploaded: a product holds one, so a second waits for the first (#1401).
  const videoBusy = useRef<string | null>(null)
  const leaving = useRef(false)
  const carriedCounts = useRouterState({ select: (state) => state.location.state.unsavedCounts })
  const carriedCollections = useRouterState({ select: (state) => state.location.state.unsavedCollections })
  const carriedDetails = useRouterState({ select: (state) => state.location.state.unsavedDetails })
  const carriedRef = useRef({ counts: carriedCounts, collections: carriedCollections, details: carriedDetails })
  carriedRef.current = { counts: carriedCounts, collections: carriedCollections, details: carriedDetails }

  const show = useCallback((loaded: Loaded) => {
    const made = loaded.product ? draftOf(loaded.product, loaded.currency, { units: loaded.units, levels: loaded.levels, manualCurrencies: loaded.extras.currencies.filter((c) => c.mode === 'manual').map((c) => c.code) }) : blankDraft(loaded.units)
    const next = { ...made, collectionIds: loaded.extras.memberships.filter((m) => m.kind === 'manual').map((m) => m.id), details: detailsOf(loaded.kindView) }
    const { counts, collections, details } = loaded.product ? carriedRef.current : { counts: undefined, collections: undefined, details: undefined }
    if ((counts || collections || details) && loaded.product) {
      // Applied once: a reload of this page shows what is stored, not picks already typed back in.
      void navigate({ to: '/products/$productId', params: { productId: loaded.product.id }, replace: true, state: (prev) => ({ ...prev, unsavedCounts: undefined, unsavedCollections: undefined, unsavedDetails: undefined }) })
    }
    setDraft({ ...next, stock: { ...next.stock, ...counts }, collectionIds: collections ?? next.collectionIds, details: details ? { ...details, keys: '' } : next.details })
    setSaved(next)
    setFailure(counts ? { text: words.stock.newFailed, stale: false } : collections ? { text: words.saveCollectionsFailed, stale: false } : details ? { text: words.kinds.newFailed, stale: false } : null)
    setHistory(closedHistory)
    setView({ kind: 'ready', ...loaded })
  }, [navigate])

  const load = useCallback(() => {
    if (forced === 'loading') return setView({ kind: 'loading' })
    if (forced === 'error') return setView({ kind: 'error' })
    if (sample) return sample.product === null && forced === 'notFound' ? setView({ kind: 'notFound' }) : show({ product: sample.product, videoOn: false, photoLimit: maxPhotos, currency: sample.currency, units: 'metric', tax: sample.tax, approvalRequired: sample.approvalRequired, warehouses: sample.warehouses, levels: sample.product ? sample.levels : new Map(), extras: sample.extras, kindView: sample.kind })
    const supplierSide = shell.acting.seller !== null
    void Promise.all([
      isNew ? Promise.resolve(null) : loadProduct(productId),
      loadProductBasics(),
      supplierSide ? Promise.resolve(null) : loadTaxSetup().catch(() => null),
      supplierSide ? loadApprovalRequired().catch(() => true) : Promise.resolve(false),
      loadWarehouses(),
      isNew ? Promise.resolve(new Map<string, StockLevel[]>()) : loadProductStock(productId),
    ]).then(
      async ([product, basics, tax, approvalRequired, warehouses, levels]) => {
        if (!isNew && !product) return setView({ kind: 'notFound' })
        const pricing = product?.pricingCurrency ?? basics.pricingCurrency
        if (!pricing) return setView({ kind: 'error' })
        // A kind's own details, the merchant's only (ACCESS §7.1): the form never offers stored ones as blank.
        const kind = product && !supplierSide && product.productType !== 'physical' ? await loadProductKind(product.id).catch(() => undefined) : null
        if (kind === undefined) return setView({ kind: 'error' })
        show({ product, videoOn: videoOf(basics), photoLimit: basics.photosPerProduct, currency: pricing, units: basics.unitSystem, tax, approvalRequired, warehouses, levels, extras: await loadExtras(basics, !supplierSide, isNew ? null : productId), kindView: kind })
      },
      () => setView({ kind: 'error' }),
    )
  }, [forced, sample, show, shell.acting.seller, isNew, productId])

  useEffect(load, [load])

  // A copy opens in this same page, so the busy mark and the copy's message are picked up when the id changes.
  useEffect(() => {
    setCopying(false)
    const message = takeFlash()
    if (message) setToast(message)
  }, [productId])

  const scrollToInvalid = () => page.current?.querySelector('[aria-invalid="true"]')?.scrollIntoView({ block: 'center' })
  useEffect(() => {
    if (refused) scrollToInvalid()
  }, [refused])
  useEffect(() => {
    if (problemTick > 0) scrollToInvalid()
  }, [problemTick])

  const dirty = view.kind === 'ready' && isDirty(draft, saved)
  const unsaved = dirty || translationDirty
  useBlocker({ shouldBlockFn: () => unsaved && !leaving.current && !window.confirm(words.leave), enableBeforeUnload: () => unsaved })

  const update = useCallback((change: (d: Draft) => Draft) => {
    setDraft(change)
    setFailure(null)
  }, [])

  if (view.kind === 'loading') return <LoadingState label={words.loading} />
  if (view.kind === 'error') return <ErrorState title={words.error.title} body={words.error.body} retry={{ label: words.error.retry, onRetry: load }} />
  if (view.kind === 'notFound')
    return (
      <EmptyState
        title={words.notFound.title}
        body={words.notFound.body}
        action={
          <Link className="df-button" to="/products">
            {words.notFound.back}
          </Link>
        }
      />
    )

  const { product, currency, tax } = view
  const disabled = !access.canEdit || saving
  const problems = problemsOf(draft, currency)
  const kindProblems = access.storeFields ? kindProblemsOf(draft.kind, draft.details) : []
  const shownProblems = [...(showProblems ? problems : []), ...(refused?.draft === draft ? refused.problems : [])]
  const made = draft.options.length > 0 && draft.versions.some((v) => v.choices.length === draft.options.length)
  const status = isNew ? 'new' : product?.approval === 'pending' ? 'pending' : product?.approval === 'sent_back' ? 'sent_back' : draft.visible ? 'visible' : 'hidden'
  const waitsForApproval = access.side === 'supplier' && (access.proposes || view.approvalRequired)
  const saveLabel = saving ? words.saving : !access.canEdit ? words.stock.saveStock : waitsForApproval ? words.submit : isNew ? words.saveNew : words.save
  const physical = draft.kind === 'physical'
  const tabbed = !isNew && product !== null && Boolean(view.extras.languages.main) && view.extras.languages.others.length > 0
  const home = view.warehouses.find((w) => w.isDefault) ?? view.warehouses[0] ?? null

  const upload = (id: string, file: File) => {
    setPending((list) => list.map((p) => (p.id === id ? { ...p, state: 'uploading', message: null } : p)))
    void uploadPhoto(file).then((result) => {
      if (!result.ok) return setPending((list) => list.map((p) => (p.id === id ? { ...p, state: 'failed', message: words.photos.refused[result.code] } : p)))
      files.current.delete(id)
      setPending((list) => list.filter((p) => p.id !== id))
      update((d) => ({ ...d, photos: [...d.photos, { assetId: result.assetId, url: `/api/assets/${result.assetId}`, alt: '' }] }))
    })
  }
  const sendVideo = async (id: string, file: File) => {
    const fail = (message: string) => {
      if (videoBusy.current === id) videoBusy.current = null
      setPending((list) => list.map((p) => (p.id === id ? { ...p, state: 'failed', message } : p)))
    }
    setPending((list) => list.map((p) => (p.id === id ? { ...p, state: 'uploading', message: null } : p)))
    if (draft.video?.uploaded || (videoBusy.current !== null && videoBusy.current !== id)) return fail(words.photos.videoSecond)
    videoBusy.current = id
    const result = await uploadCheckedVideo(file)
    if (!result.ok) return fail(result.message)
    videoBusy.current = null
    files.current.delete(id)
    setPending((list) => list.filter((p) => p.id !== id))
    update((d) => ({ ...d, video: { assetId: result.assetId, url: `/api/assets/${result.assetId}`, uploaded: true } }))
  }
  const addVideo = (file: File) => {
    const id = crypto.randomUUID()
    files.current.set(id, file)
    setPending((list) => [...list, { id, name: file.name, state: 'uploading', message: null, kind: 'video' }])
    void sendVideo(id, file)
  }
  const retry = (id: string) => {
    const file = files.current.get(id)
    if (!file) return
    if (pending.find((p) => p.id === id)?.kind === 'video') void sendVideo(id, file)
    else if (photosTaken(draft.photos.length, pending) >= view.photoLimit) setToast(photosFullText(view.photoLimit, access.side === 'supplier'))
    else upload(id, file)
  }
  const dismiss = (id: string) => {
    if (videoBusy.current === id) videoBusy.current = null
    files.current.delete(id)
    setPending((list) => list.filter((p) => p.id !== id))
  }
  const addFiles = (chosen: File[]) => {
    const added = chosen.map((file) => ({ id: crypto.randomUUID(), file }))
    for (const a of added) files.current.set(a.id, a.file)
    setPending((list) => [...list, ...added.map((a) => ({ id: a.id, name: a.file.name, state: 'uploading' as const, message: null }))])
    for (const a of added) upload(a.id, a.file)
  }
  /** "Upload new photo" in a version's window: added to Photos like any upload, then picked there. */
  const uploadForVersion: VersionPhotoUpload = async (file) => {
    if (photosTaken(draft.photos.length, pending) >= view.photoLimit) return { ok: false, message: photosFullText(view.photoLimit, access.side === 'supplier') }
    const result = await uploadPhoto(file)
    if (!result.ok) return { ok: false, message: words.photos.refused[result.code] }
    update((d) => ({ ...d, photos: [...d.photos, { assetId: result.assetId, url: `/api/assets/${result.assetId}`, alt: '' }] }))
    return { ok: true, assetId: result.assetId }
  }

  const idsOf = (p: EditorProduct | null) => new Map((p?.versions ?? []).map((v) => [versionKey(v.choices), v.id]))
  const { warehouses, levels } = view

  /** Typed quantities after the product, once every version has its id; then what is stored, read back. */
  const saveStock = async (stored: EditorProduct, before: Draft) => {
    if (stored.productType !== 'physical') return new Map<string, StockLevel[]>()
    const ids = idsOf(stored)
    await setStock(stockChangesOf(draft, before, (key) => ids.get(key)))
    return loadProductStock(stored.id)
  }

  /** The kind's own card after the product, at the revision its save answered, then any keys typed: what is stored after each, and why one failed. */
  const saveKind = async (id: string, revision: number): Promise<{ stored: ProductKindView | null; failure: string | null }> => {
    let stored: ProductKindView | null = null
    try {
      const input = kindInputOf(draft.kind, draft.details)
      if (input && (isNew || kindChanged(draft.kind, draft.details, saved.kind, saved.details))) stored = await saveProductKind(id, revision, input)
      const keys = keysOf(draft.details.keys)
      if (draft.kind === 'digital' && draft.details.download.mode === 'keys' && keys.length > 0) stored = await addLicenceKeys(id, keys)
      return { stored, failure: null }
    } catch (error) {
      return { stored, failure: kindRefusalOf(error) }
    }
  }

  const save = async () => {
    // Stock only (a Stock-only supplier's product it can't otherwise edit): only the counts need to be right.
    const blocking = access.canEdit ? [...problems, ...kindProblems] : problems.filter((p) => p === 'stock')
    if (blocking.length > 0) {
      setShowProblems(true)
      setToast(fill(plural(words.fixBeforeSaving, blocking.length), { count: String(blocking.length) }))
      setProblemTick((n) => n + 1)
      return
    }
    // A photo still on its way isn't in the product yet; saving now would leave it out.
    if (pending.some((p) => p.state === 'uploading')) {
      setToast(words.photos.waitUpload)
      return
    }
    setSaving(true)
    setFailure(null)
    let stored: EditorProduct | null = product
    let kindView = view.kindView
    let kindFailure: string | null = null
    const collectionsChanged = access.storeFields && !view.extras.choices.unavailable.has('collections') && [...draft.collectionIds].sort().join() !== [...saved.collectionIds].sort().join()
    /** The hand-picked collections after the product, by its own call; answers the listing's choices with them. */
    const saveCollections = async (id: string): Promise<Extras> => {
      if (!collectionsChanged) return view.extras
      const memberships = await setProductCollections(id, draft.collectionIds)
      const collections = view.extras.choices.collections
      return { ...view.extras, memberships, choices: { ...view.extras.choices, collections: collections && { ...collections, automatic: memberships.filter((m) => m.kind !== 'manual') } } }
    }
    if (access.canEdit) {
      let done: Awaited<ReturnType<typeof saveProduct>>
      try {
        done = await saveProduct(isNew ? null : (product?.id ?? null), isNew ? null : (product?.revision ?? null), inputOf(draft, currency, access.side, view.extras.choices.shown, access.canShowHide), access.proposes)
      } catch (error) {
        const field = refusedFieldOf(error)
        if (field) setRefused({ draft, problems: [field] })
        setFailure({ text: field ? problemWords(draft.units, draft.kind)[field] : refusalOf(error, access.side === 'supplier'), stale: isApiError(error, 'STALE_REVISION') })
        setSaving(false)
        return
      }
      if (isNew) trackActivated(shell.me.id)
      // Saved. From here nothing may offer to save it again as new: the form is the product at its new revision,
      // its counts still to save.
      setShowProblems(false)
      setToast(done.approval === 'pending' && access.side === 'supplier' ? words.submitted : isNew ? fill(words.savedNew, { name: draft.name.trim() }) : words.saved)
      const kindSave = access.storeFields && draft.kind !== 'physical' ? await saveKind(done.id, done.revision) : { stored: null, failure: null }
      const answered = kindSave.stored
      kindFailure = kindSave.failure
      kindView = draft.kind === 'physical' ? null : (answered ?? kindView)
      const revision = answered?.revision ?? done.revision
      // A failed card leaves its last stored answer as saved, so only what didn't go stays unsaved.
      setSaved((before) => ({ ...draft, stock: before.stock, collectionIds: before.collectionIds, details: !kindFailure ? draft.details : answered ? detailsOf(answered) : before.details }))
      if (product) setView((v) => (v.kind === 'ready' && v.product ? { ...v, product: { ...v.product, revision } } : v))
      // Read back what was stored: new versions' ids for the counts, the readiness the save changed.
      stored = await loadProduct(done.id).catch(() => null)
      if (isNew) {
        // The new product's own page loads it fresh; its first counts go first, by the ids just read.
        const counted = draft.kind === 'physical' && Object.values(draft.stock).some((byPlace) => Object.values(byPlace).some((t) => t.trim() !== ''))
        const unsavedCounts = counted ? await (stored ? saveStock(stored, saved) : Promise.reject(new Error('not read back'))).then(() => undefined, () => draft.stock) : undefined
        const unsavedCollections = await saveCollections(done.id).then(() => undefined, () => draft.collectionIds)
        const { download, service, giftCard } = draft.details
        const unsavedDetails = kindFailure ? { download, service, giftCard } : undefined
        leaving.current = true
        void navigate({ to: '/products/$productId', params: { productId: done.id }, replace: true, state: (prev) => ({ ...prev, unsavedCounts, unsavedCollections, unsavedDetails }) }).finally(() => (leaving.current = false))
        setSaving(false)
        return
      }
    } else setShowProblems(false)
    if (!stored) {
      setSaving(false)
      return
    }
    const kept = draft
    let extras = view.extras
    let collectionsFailed = false
    try {
      extras = await saveCollections(stored.id)
    } catch {
      collectionsFailed = true
    }
    try {
      show({ product: stored, videoOn: view.videoOn, photoLimit: view.photoLimit, currency, units: draft.units, tax, approvalRequired: view.approvalRequired, warehouses, levels: await saveStock(stored, saved), extras, kindView })
      if (!access.canEdit) setToast(words.saved)
    } catch (error) {
      // The product is saved; its counts are still typed on the page, to save again.
      show({ product: stored, videoOn: view.videoOn, photoLimit: view.photoLimit, currency, units: draft.units, tax, approvalRequired: view.approvalRequired, warehouses, levels, extras, kindView })
      setDraft((d) => ({ ...d, stock: kept.stock }))
      setFailure({ text: isApiError(error) && error.code !== 'NOT_CONNECTED' ? refusalOf(error) : words.stock.failed, stale: false })
    }
    if (collectionsFailed) {
      setDraft((d) => ({ ...d, collectionIds: kept.collectionIds }))
      setFailure({ text: words.saveCollectionsFailed, stale: false })
    }
    if (kindFailure) {
      // The product is saved; what the shopper gets is still typed on the page, to save again.
      setDraft((d) => ({ ...d, details: kept.details }))
      setFailure({ text: kindFailure, stale: false })
    }
    setSaving(false)
  }

  const names = new Map((product?.versions ?? []).map((v) => [v.id, v.choices.join(' / ')]))
  // Only amounts already saved can be issued: each is a version with its id.
  const issueAmounts = (product?.versions ?? []).flatMap((v) => {
    const price = v.prices.find((p) => p.currency === currency)
    return price ? [{ versionId: v.id, label: amountLabel(Number(price.amount), currency) }] : []
  })
  const pickKind = (kind: ProductKind) => {
    if (kind === draft.kind) return
    // A gift card's amounts are its versions (CATALOG T14): its prices become its amounts, its other choices go.
    update((d) => (kind === 'gift_card' ? withAmounts({ ...d, kind, options: [] }, amountsOf(d, currency), currency, words.kinds.giftCard.option, (a) => amountLabel(a, currency)) : { ...d, kind }))
    if (draft.kind === 'physical') setToast(words.kind.gone)
  }
  const listingProps = { draft, update, disabled, choices: view.extras.choices, productId: product?.id ?? null, readiness: isNew ? undefined : (product?.readiness ?? null) }

  const toggleHistory = () => {
    if (!product) return
    if (history.open) return setHistory((h) => ({ ...h, open: false }))
    setHistory((h) => ({ ...h, open: true, failed: false }))
    if (history.rows === null)
      void loadStockHistory(product.id).then(
        ({ rows, more }) => setHistory((h) => ({ ...h, rows, more })),
        () => setHistory((h) => ({ ...h, failed: true })),
      )
  }

  /** "Change with a reason" (G4): its own write, applied and logged at once, then read back into the form. */
  const adjust = (versionId: string, places: readonly Warehouse[]) => {
    const home = places.find((w) => w.isDefault) ?? places[0]
    if (!product || !home) return
    const reasonChoice = { key: 'reason', label: words.stock.adjustReason, options: adjustReasons.map((r) => ({ value: r, label: words.stock.reasons[r] })), initial: 'received', error: () => null }
    const whereChoice = { key: 'where', label: words.stock.adjustWhere, options: places.map((w) => ({ value: w.id, label: w.name })), initial: home.id, error: () => null }
    setAsk({
      title: words.stock.adjustTitle,
      target: names.get(versionId) || draft.name,
      consequence: words.stock.adjustBody,
      confirmLabel: words.apply,
      choices: places.length > 1 ? [reasonChoice, whereChoice] : [reasonChoice],
      input: { label: words.stock.adjustCount, type: 'text', initial: '', placeholder: words.stock.adjustPlaceholder, error: (value) => (/^[+\-−]?\d{1,6}$/.test(value.trim()) && Number(value.trim().replace('−', '-')) !== 0 ? null : words.stock.adjustCountError) },
      onConfirm: (_, value, picks) => {
        const delta = Number((value ?? '').trim().replace('−', '-'))
        const reason = adjustReasons.find((r) => r === picks['reason']) ?? 'counted'
        const where = picks['where'] ?? home.id
        void adjustStock(versionId, where, delta, reason)
          .then(async () => {
            const fresh = await loadProductStock(product.id)
            const key = versionKey(product.versions.find((v) => v.id === versionId)?.choices ?? [])
            // Only the location it changed: a count typed elsewhere and not yet saved stays as typed.
            const counts = Object.fromEntries((fresh.get(versionId) ?? []).filter((l) => l.warehouseId === where).map((l) => [l.warehouseId, String(l.onHand)]))
            // The count is stored now: the form and its baseline both take it, so it isn't an unsaved change.
            setDraft((d) => ({ ...d, stock: { ...d.stock, [key]: { ...d.stock[key], ...counts } } }))
            setSaved((d) => ({ ...d, stock: { ...d.stock, [key]: { ...d.stock[key], ...counts } } }))
            setView((v) => (v.kind === 'ready' ? { ...v, levels: fresh } : v))
            setHistory((h) => ({ ...h, rows: null }))
            if (history.open) void loadStockHistory(product.id).then(({ rows, more }) => setHistory((h) => ({ ...h, rows, more })), () => setHistory((h) => ({ ...h, failed: true })))
            setToast(fill(words.stock.adjusted, { delta: signed(delta), reason: words.stock.reasons[reason] }))
          })
          .catch((error: unknown) => setToast(refusalOf(error)))
      },
    })
  }

  // The copy is made from what is saved, so unsaved changes are asked about first; once confirmed, opening the copy is not asked again.
  const copy = () => {
    if (!product || copying) return
    setCopying(true)
    void copyProduct(product.id).then((made) => {
      if (!made.ok) {
        setToast(made.message)
        return setCopying(false)
      }
      leaving.current = true
      void navigate({ to: '/products/$productId', params: { productId: made.id } }).finally(() => (leaving.current = false))
    })
  }

  const duplicate = () =>
    product &&
    (unsaved
      ? setAsk({ title: fill(words.duplicateTitle, { name: product.name }), target: product.name, consequence: words.duplicateUnsaved, confirmLabel: words.duplicateConfirm, onConfirm: copy })
      : copy())

  const remove = () =>
    product &&
    setAsk({
      title: fill(words.deleteTitle, { name: product.name }),
      target: product.name,
      consequence: words.deleteBody,
      confirmLabel: words.deleteConfirm,
      danger: true,
      onConfirm: () =>
        void deleteProducts([product.id]).then(
          () => {
            leaving.current = true
            void navigate({ to: '/products' })
          },
          (error: unknown) => setToast(refusalOf(error)),
        ),
    })

  const banners: { tone: 'info' | 'warn'; title: string; body: string; action?: { label: string; run: () => void } }[] = []
  if (failure?.stale) banners.push({ tone: 'warn', title: words.banner.stale, body: words.banner.staleBody, action: { label: words.banner.reload, run: load } })
  const allProblems = [...problems, ...kindProblems]
  if (showProblems && allProblems.length > 1) banners.push({ tone: 'warn', title: fill(plural(words.banner.fix, allProblems.length), { count: String(allProblems.length) }), body: allProblems.map((p) => problemWords(draft.units, draft.kind)[p]).join(' · ') })
  if (access.readOnlyStore) banners.push({ tone: 'warn', title: words.banner.readOnly, body: words.banner.readOnlyBody })
  if (access.side === 'supplier' && product?.approval === 'sent_back' && product.sentBackReason) banners.push({ tone: 'warn', title: words.banner.sentBack, body: fill(words.banner.sentBackBody, { reason: product.sentBackReason }) })
  if (access.side === 'merchant' && product?.supplier) banners.push({ tone: 'info', title: fill(words.banner.theirs, { supplier: product.supplier.name }), body: words.banner.theirsBody })
  if (access.side === 'supplier' && !isNew && access.canEdit) banners.push({ tone: 'info', title: words.banner.ownerToo, body: view.approvalRequired ? words.banner.ownerTooApproval : words.banner.ownerTooLive })
  if (access.side === 'supplier' && access.proposes && !isNew) banners.push({ tone: 'info', title: words.banner.stockOnly, body: words.banner.stockOnlyBody })
  if (access.viewOnly && access.side === 'merchant') banners.push({ tone: 'info', title: words.banner.viewOnly, body: words.banner.viewOnlyBody })

  return (
    <div className="df-editor" ref={page}>
      <div className="df-editor-top">
        <Link className="df-editor-back" to="/products">
          {supplierName ? words.backSupplier : words.back}
        </Link>
        <h1 className="df-editor-title">{draft.name.trim() || (isNew ? words.newProduct : words.untitled)}</h1>
        <span className={`df-editor-status df-editor-status--${status}`}>{words.status[status]}</span>
        <span className="df-editor-top-gap" />
        {!isNew && access.canEdit && (
          <button type="button" className="df-button" disabled={saving || copying} onClick={duplicate}>
            {messages.products.duplicate}
          </button>
        )}
        {!isNew && access.storeFields && (
          <button type="button" className="df-button df-editor-delete" disabled={saving} onClick={remove}>
            {words.delete}
          </button>
        )}
      </div>

      {banners.map((b) => (
        <div key={b.title} className={`df-editor-banner df-editor-banner--${b.tone}`} role={b.tone === 'warn' ? 'alert' : undefined}>
          <span>
            <strong>{b.title}</strong> {b.body}
          </span>
          {b.action && (
            <button type="button" className="df-button" onClick={b.action.run}>
              {b.action.label}
            </button>
          )}
        </div>
      ))}

      {tabbed && (
        <LanguageTabs
          main={view.extras.languages.main ?? ''}
          others={view.extras.languages.others}
          selected={language}
          todo={todo}
          locked={translationDirty}
          panelId={panelId}
          onSelect={(code) => {
            setLanguage(code)
            setTranslationDirty(false)
          }}
        />
      )}

      <div className="df-editor-layout">
        <div className="df-editor-main" {...(tabbed ? { id: panelId, role: 'tabpanel', 'aria-labelledby': languageTabId(panelId, language) } : {})}>
          {language && product && view.extras.languages.main ? (
            <TranslationView productId={product.id} language={language} mainLanguage={view.extras.languages.main} supplier={access.side === 'supplier'} disabled={!access.canEdit} onSaved={setToast} onRows={countRows} onDirty={setTranslationDirty} />
          ) : (
            <>
          <KindCard draft={draft} disabled={disabled} supplier={access.side === 'supplier'} locked={access.side !== 'supplier' && product?.productType === 'physical'} onPick={pickKind} />
          {draft.kind === 'digital' && <DownloadCard draft={draft} update={update} disabled={disabled} problems={showProblems ? kindProblems : []} pool={product?.productType === 'digital' && view.kindView?.download?.mode === 'keys' ? { left: view.kindView.download.keysLeft, sold: view.kindView.download.keysSold } : null} />}
          {draft.kind === 'service' && <ServiceCard draft={draft} update={update} disabled={disabled} />}
          {draft.kind === 'gift_card' && (
            <GiftCardCard draft={draft} update={update} disabled={disabled} currency={currency} problems={shownProblems} shortestMonths={view.kindView?.giftCard?.shortestMonths ?? null} ask={setAsk} onToast={setToast}>
              {product?.productType === 'gift_card' && access.side === 'merchant' && (
                <GiftCardsIssued productId={product.id} productName={product.name} amounts={issueAmounts} canIssue={access.storeFields} onToast={setToast} preset={sample?.cards ?? null} />
              )}
              {product?.productType !== 'gift_card' && access.storeFields && <p className="df-editor-hint">{words.kinds.giftCard.issueAfterSave}</p>}
            </GiftCardCard>
          )}
          <PhotosCard draft={draft} update={update} disabled={disabled} pending={pending} onFiles={addFiles} videoOn={view.videoOn} onVideo={addVideo} onRetry={retry} onDismiss={dismiss} ask={setAsk} room={{ limit: view.photoLimit, supplier: access.side === 'supplier', canUpgrade: seat.permissions.includes('billing') }} />
          <BasicsCard draft={draft} update={update} disabled={disabled} problems={shownProblems} />
          {!made && draft.kind !== 'gift_card' && (
                <PriceCard draft={draft} update={update} disabled={disabled} currency={currency} problems={shownProblems} inclusive={tax ? tax.pricesIncludeTax : null} >
                  <PricesAbroad draft={draft} update={update} disabled={disabled} currencies={view.extras.currencies} converted={view.extras.converted.get(product?.versions[0]?.id ?? '') ?? []} problems={shownProblems} failed={view.extras.choices.unavailable.has('prices')} />
                  {product && access.storeFields && <MarketPrices productId={product.id} />}
                </PriceCard>
              )}
          {physical && !made && <StockCard draft={draft} update={update} canStock={access.canStock && !saving} warehouses={view.warehouses} levels={product ? (view.levels.get(product.versions[0]?.id ?? '') ?? []) : []} versionId={product?.versions[0]?.id ?? null} problems={shownProblems} history={history} onHistory={toggleHistory} onAdjust={adjust} names={names} />}
          {draft.kind !== 'gift_card' && <ChoicesCard draft={draft} update={update} disabled={disabled} currency={currency} problems={shownProblems} ask={setAsk} onToast={setToast} photos={{ upload: uploadForVersion }} manual={view.extras.currencies.filter((c) => c.mode === 'manual').map((c) => c.code)} stock={physical ? { warehouse: home, canStock: access.canStock && !saving, levels: view.levels, history, onHistory: toggleHistory, names } : null} />}
          <QuestionsSection
            draft={draft}
            update={update}
            disabled={disabled}
            currency={currency}
            manual={view.extras.currencies.filter((c) => c.mode === 'manual').map((c) => c.code)}
            versions={draft.versions.filter((v) => v.choices.length > 0).map((v) => ({ key: versionKey(v.choices), label: v.choices.join(' / ') }))}
            copy={product && !isNew ? { productId: product.id, revision: product.revision, dirty, onCopied: load } : null}
          />
          <EditorSections
            draft={draft}
            update={update}
            disabled={disabled}
            problems={shownProblems}
            taxClasses={access.side === 'merchant' && tax ? tax.classes : null}
            storeFields={access.storeFields}
            isLive={!isNew && saved.visible && saved.slug !== draft.slug}
            afterShipping={<CollectionsPart {...listingProps} />}
            afterTax={<ListingSections {...listingProps} />}
          />
            </>
          )}
        </div>
        <SidePanel draft={draft} update={update} storeFields={access.storeFields} canShowHide={access.canShowHide} canShow={product?.approval !== 'pending' && !(access.side === 'supplier' && product?.approval === 'sent_back')} readiness={isNew ? undefined : (product?.readiness ?? null)} currency={currency} inclusive={tax ? tax.pricesIncludeTax : null} approvalNote={access.side === 'supplier' && isNew && waitsForApproval} badges={view.extras.badges} />
      </div>

      {(access.canEdit || access.canStock) && (dirty || failure) && (
        <div className={failure ? 'df-editor-bar df-editor-bar--failed' : 'df-editor-bar'} role="region" aria-label={failure ? words.bar.failed : words.bar.unsaved}>
          <span>{failure ? failure.text : words.bar.unsaved}</span>
          <button type="button" className="df-button" disabled={saving} onClick={() => { setDraft(saved); setFailure(null); setShowProblems(false) }}>
            {words.bar.discard}
          </button>
          <button type="button" className="df-button df-button--primary" disabled={saving} onClick={() => void save()}>
            {saving && <span className="df-editor-spinner" aria-hidden="true" />}
            {saveLabel}
          </button>
        </div>
      )}

      {ask && <ConfirmDialog key={`${ask.title}|${ask.target}`} {...(ask as Omit<ConfirmDialogProps, 'open' | 'onCancel' | 'cancelLabel'>)} open cancelLabel={words.cancel} onCancel={() => setAsk(null)} onConfirm={(...args) => { setAsk(null); ask.onConfirm(...args) }} />}
      <span className="df-visually-hidden" role="status">{saving ? words.saving : ''}</span>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  )
}
