import { minorOf, moneyText } from '@dripfunnel/shared/format'
import { messages } from '../../messages'
import { blankCustomise, customiseDraftOf, customiseInputOf, questionProblems, type CustomiseDraft } from './productQuestions'
import type { EditorProduct, ProductInput } from '../../api/productEditor'
import type { StockLevel } from '../../api/stock'
import { blankDetails, type KindDetails } from './kindDetails'

// A product as a form edits it, shared by the editor (CatEditor) and the list's quick edit: text as typed, so a
// half-typed price is kept until it is saved, and the versions as combinations of the choices. The API checks it all.

export const productKinds = ['physical', 'digital', 'service', 'gift_card'] as const
export type ProductKind = (typeof productKinds)[number]

export const maxOptions = 3
export const maxVersions = 100
/** The listing's limits, the API's (catalog/listing.ts and its related-products rule). */
export const maxSpecs = 50
export const maxHighlights = 5
export const maxFaqs = 20
export const maxRelated = 4

export interface DraftOption {
  id: string | null
  name: string
  values: { id: string | null; name: string }[]
}

export interface DraftVersion {
  id: string | null
  /** One value name per option, in the options' order; none for a product without choices. */
  choices: string[]
  price: string
  compareAt: string
  cost: string
  /** A cost kept in another currency, sent back as it came unless a cost is typed (#389). */
  otherCost: { amount: string; currency: string } | null
  sku: string
  /** CatEditor has no field for it: sent back as it came, so a save keeps a barcode set by import or the mobile app. */
  barcode: string | null
  visible: boolean
  /** "We don't make this": left out of the save, and back with "Add back" (CatEditor). */
  removed: boolean
  /** Prices in other currencies, kept as they were: Markets converts them, unless typed below (#296). */
  otherPrices: { currency: string; amount: string; compareAtAmount: string | null }[]
  /** A price typed per product in each currency the store prices by hand (Settings › Markets, mode manual). */
  manualPrices: Record<string, string>
  weightGrams: number | null
  lengthMm: number | null
  widthMm: number | null
  heightMm: number | null
  hsCode: string | null
  taxClassId: string | null
  /** One of the product's photos this version shows, or null for the main photo (#1460). */
  photoAssetId: string | null
  trackStock: boolean | null
  continueSelling: boolean | null
}

export interface DraftPhoto {
  assetId: string
  url: string
  alt: string
}

/** The product's one video: an upload (its asset) or a link to a video host; a link is shown and removed here, never typed (#1401). */
export interface DraftVideo {
  assetId: string | null
  url: string
  uploaded: boolean
}

export interface Draft {
  name: string
  description: string
  kind: ProductKind
  visible: boolean
  slug: string
  seoTitle: string
  seoDescription: string
  brand: string
  options: DraftOption[]
  versions: DraftVersion[]
  photos: DraftPhoto[]
  video: DraftVideo | null
  /** The product had one when it loaded: removing it is sent as null, and a product that never had one writes nothing about it. */
  hadVideo: boolean
  /**
   * Shipping, as the prototype edits it once for the product: weight and box in the store's units, and the customs
   * code. Shown when every version agrees; a field changed here goes to every version, an untouched one keeps theirs.
   */
  units: Units
  weight: string
  box: string
  hsCode: string
  shippingChanged: { weight: boolean; box: boolean; hsCode: boolean }
  taxClassId: string | null
  /** Stock as typed, by version (versionKey) and then location id; saved with setStock after the product. */
  stock: Record<string, Record<string, string>>
  /** More options' switches for every version; null while the versions differ and nobody has chosen. */
  trackStock: boolean | null
  continueSelling: boolean | null
  listing: DraftListing
  /** The filter values the product is filed under; a version's own are kept as they came. */
  filterValueIds: string[]
  versionFilterValues: { valueId: string; versionChoices: string[] }[]
  sizeChartId: string | null
  /** The hand-picked collections it is in (the merchant side's), saved after the product. */
  collectionIds: string[]
  /** A download's, service's or gift card's own card, saved after the product (`saveProductKind`). */
  details: KindDetails
  /** Customisation (CATALOG §6 U; #1827, #1903): the questions shoppers answer, the note, and where the shop shows them. */
  customise: CustomiseDraft
  /** Whether it had any questions when loaded, so removing every question still saves; none ever writes nothing (U1). */
  hadQuestions: boolean
}

/** The listing's sections as the editor edits them (CATALOG S1–S9); a version's own specs are kept as they came. */
export interface DraftListing {
  specs: { name: string; value: string; filterValueId: string | null }[]
  versionSpecs: { name: string; value: string; filterValueId: string | null; versionChoices: string[] }[]
  highlights: string[]
  faqs: { question: string; answer: string }[]
  relatedIds: string[]
  /** Their names, from the listing and from the search that picked them. */
  relatedNames: Record<string, string>
  badgeIds: string[]
  /** The details any country asks for, kept for every region (ALL) so they meet each market's need. */
  legal: Record<LegalField, string>
  otherCompliance: { region: string; field: string; value: string }[]
  ageRestricted: boolean
  hazardous: boolean
}

export const legalFields = ['fibre', 'origin', 'care'] as const
export type LegalField = (typeof legalFields)[number]

const blankListing = (): DraftListing => ({ specs: [], versionSpecs: [], highlights: [], faqs: [], relatedIds: [], relatedNames: {}, badgeIds: [], legal: { fibre: '', origin: '', care: '' }, otherCompliance: [], ageRestricted: false, hazardous: false })

const keyOf = (choices: readonly string[]) => choices.map((c) => c.toLowerCase()).join('\u0000')

/** A version's key in `stock`: its choices, whatever their case, so it holds across "Update versions". */
export const versionKey = keyOf

const blankVersion = (choices: string[], from?: DraftVersion): DraftVersion => ({
  id: null,
  choices,
  price: from?.price ?? '',
  compareAt: from?.compareAt ?? '',
  cost: from?.cost ?? '',
  otherCost: from?.otherCost ?? null,
  sku: '',
  barcode: null,
  visible: true,
  removed: false,
  otherPrices: [],
  manualPrices: Object.fromEntries(Object.keys(from?.manualPrices ?? {}).map((c) => [c, from?.manualPrices[c] ?? ''])),
  weightGrams: from?.weightGrams ?? null,
  lengthMm: from?.lengthMm ?? null,
  widthMm: from?.widthMm ?? null,
  heightMm: from?.heightMm ?? null,
  hsCode: from?.hsCode ?? null,
  taxClassId: from?.taxClassId ?? null,
  photoAssetId: null,
  trackStock: from?.trackStock ?? null,
  continueSelling: from?.continueSelling ?? null,
})

export type Units = 'metric' | 'imperial'

const unchanged = { weight: false, box: false, hsCode: false }

export const blankDraft = (units: Units = 'metric'): Draft => ({
  name: '',
  description: '',
  kind: 'physical',
  visible: true,
  slug: '',
  seoTitle: '',
  seoDescription: '',
  brand: '',
  options: [],
  versions: [blankVersion([])],
  photos: [],
  units,
  weight: '',
  box: '',
  hsCode: '',
  shippingChanged: unchanged,
  taxClassId: null,
  stock: {},
  trackStock: true,
  continueSelling: false,
  listing: blankListing(),
  filterValueIds: [],
  versionFilterValues: [],
  sizeChartId: null,
  collectionIds: [],
  details: blankDetails(),
  customise: blankCustomise(),
  hadQuestions: false,
  video: null,
  hadVideo: false,
})

const isKind = (value: string): value is ProductKind => (productKinds as readonly string[]).includes(value)

const gramsPer: Record<Units, number> = { metric: 1000, imperial: 453.59237 }
const mmPer: Record<Units, number> = { metric: 10, imperial: 25.4 }

// Pounds take 2 so that every weight typed comes back the same from whole grams (#1992).
const weightPlaces: Record<Units, number> = { metric: 3, imperial: 2 }

// A decimal typed with a point or a comma, whatever the shopper's locale writes; any number of places when none is given.
const decimal = (text: string, places?: number): number | null => {
  const t = text.trim().replace(',', '.')
  return new RegExp(`^\\d{1,4}(\\.\\d{1,${places ?? ''}})?$`).test(t) ? Number(t) : null
}

/** Grams from the weight as typed: kilograms, or pounds for an imperial store; nothing for an empty field. */
export const gramsOf = (text: string, units: Units = 'metric'): number | null | 'invalid' | 'decimals' => {
  if (text.trim() === '') return null
  const n = decimal(text, weightPlaces[units])
  if (n !== null) return Math.round(n * gramsPer[units])
  return units === 'imperial' && decimal(text) !== null ? 'decimals' : 'invalid'
}

/** "25 × 20 × 3" in centimetres, or inches for an imperial store, to millimetres each side. */
export const boxOf = (text: string, units: Units = 'metric'): [number, number, number] | null | 'invalid' => {
  if (text.trim() === '') return null
  const sides = text.trim().split(/\s*[x×*]\s*/i).map((side) => decimal(side, 1))
  if (sides.length !== 3 || sides.some((n) => n === null)) return 'invalid'
  const [l = 0, w = 0, h = 0] = sides.map((n) => Math.round((n ?? 0) * mmPer[units]))
  return [l, w, h]
}

const trimmed = (n: number, places: number) => String(Number(n.toFixed(places)))

export const weightText = (grams: number | null, units: Units): string => (grams === null ? '' : trimmed(grams / gramsPer[units], weightPlaces[units]))

const boxText = (v: { lengthMm: number | null; widthMm: number | null; heightMm: number | null } | undefined, units: Units) =>
  v && v.lengthMm !== null && v.widthMm !== null && v.heightMm !== null ? [v.lengthMm, v.widthMm, v.heightMm].map((mm) => trimmed(mm / mmPer[units], 1)).join(' × ') : ''

/** The one value every version shares, or null when they differ. */
const shared = <T,>(values: readonly T[]): T | null => (values.length > 0 && values.every((v) => JSON.stringify(v) === JSON.stringify(values[0])) ? (values[0] ?? null) : null)

const textOf = (amount: string | null | undefined, currency: string) => (amount ? moneyText({ amount: Number(amount), currency }) : '')

export const draftOf = (product: EditorProduct, currency: string, { units = 'metric', levels = new Map(), manualCurrencies = [] }: { units?: Units; levels?: ReadonlyMap<string, readonly StockLevel[]>; manualCurrencies?: readonly string[] } = {}): Draft => {
  const versions = product.versions.map((v): DraftVersion => {
    const own = v.prices.find((p) => p.currency === currency)
    return {
      id: v.id,
      choices: v.choices,
      price: textOf(own?.amount, currency),
      compareAt: textOf(own?.compareAtAmount, currency),
      cost: v.cost && v.cost.currency === currency ? textOf(v.cost.amount, currency) : '',
      otherCost: v.cost && v.cost.currency !== currency ? v.cost : null,
      sku: v.sku ?? '',
      barcode: v.barcode,
      visible: v.visible,
      removed: false,
      otherPrices: v.prices.filter((p) => p.currency !== currency),
      manualPrices: Object.fromEntries(manualCurrencies.map((c) => [c, textOf(v.prices.find((p) => p.currency === c)?.amount, c)])),
      weightGrams: v.weightGrams,
      lengthMm: v.lengthMm,
      widthMm: v.widthMm,
      heightMm: v.heightMm,
      hsCode: v.hsCode,
      taxClassId: v.taxClassId,
      photoAssetId: v.photoAssetId,
      trackStock: v.trackStock,
      continueSelling: v.continueSelling,
    }
  })
  const weights = shared(product.versions.map((v) => v.weightGrams))
  const boxes = shared(product.versions.map((v) => ({ lengthMm: v.lengthMm, widthMm: v.widthMm, heightMm: v.heightMm })))
  const codes = shared(product.versions.map((v) => v.hsCode))
  return {
    name: product.name,
    description: product.description,
    kind: isKind(product.productType) ? product.productType : 'physical',
    visible: product.visible,
    slug: product.slug,
    seoTitle: product.seoTitle ?? '',
    seoDescription: product.seoDescription ?? '',
    brand: product.brand ?? '',
    options: product.options.map((o) => ({ id: o.id, name: o.name, values: o.values.map((v) => ({ id: v.id, name: v.name })) })),
    versions: versions.length > 0 ? versions : [blankVersion([])],
    photos: product.photos.map((p) => ({ assetId: p.assetId, url: p.url, alt: p.alt ?? '' })),
    units,
    weight: weightText(weights, units),
    box: boxes ? boxText(boxes, units) : '',
    hsCode: codes ?? '',
    shippingChanged: unchanged,
    taxClassId: product.versions[0]?.taxClassId ?? null,
    stock: Object.fromEntries(product.versions.map((v) => [keyOf(v.choices), Object.fromEntries((levels.get(v.id) ?? []).map((l) => [l.warehouseId, String(l.onHand)]))])),
    trackStock: shared(product.versions.map((v) => v.trackStock !== false)),
    continueSelling: shared(product.versions.map((v) => v.continueSelling === true)),
    listing: listingOf(product),
    filterValueIds: product.filterValues.filter((f) => f.versionId === null).map((f) => f.valueId),
    versionFilterValues: product.filterValues.flatMap((f) => (f.versionId === null ? [] : [{ valueId: f.valueId, versionChoices: choicesOf(product, f.versionId) }])),
    sizeChartId: product.sizeChartId,
    collectionIds: [],
    details: blankDetails(),
    customise: customiseDraftOf(product.questions, product.customiseDisplay, currency, (id) => {
      const v = product.versions.find((x) => x.id === id)
      return v ? keyOf(v.choices) : null
    }, messages.editor.questions.note),
    hadQuestions: product.questions.length > 0,
    video: product.video?.url ? { assetId: product.video.uploaded ? (product.video.assetId ?? null) : null, url: product.video.url, uploaded: product.video.uploaded === true } : null,
    hadVideo: Boolean(product.video?.url),
  }
}

const choicesOf = (product: EditorProduct, versionId: string) => product.versions.find((v) => v.id === versionId)?.choices ?? []

const listingOf = (product: EditorProduct): DraftListing => {
  const l = product.listing
  const legal = { ...blankListing().legal }
  for (const c of l.compliance) if (c.region === 'ALL' && (legalFields as readonly string[]).includes(c.field)) legal[c.field as LegalField] = c.value
  return {
    specs: l.specs.filter((sp) => sp.versionId === null).map((sp) => ({ name: sp.name, value: sp.value, filterValueId: sp.filterValueId })),
    versionSpecs: l.specs.flatMap((sp) => (sp.versionId === null ? [] : [{ name: sp.name, value: sp.value, filterValueId: sp.filterValueId, versionChoices: choicesOf(product, sp.versionId) }])),
    highlights: l.highlights,
    faqs: l.faqs,
    relatedIds: l.relatedIds,
    relatedNames: Object.fromEntries(l.related.map((r) => [r.id, r.name])),
    badgeIds: l.badgeIds,
    legal,
    otherCompliance: l.compliance.filter((c) => !(c.region === 'ALL' && (legalFields as readonly string[]).includes(c.field))),
    ageRestricted: l.ageRestricted === true,
    hazardous: l.hazardous === true,
  }
}

/** Whole units, 0 to a million, as typed; empty is "not counted here". */
export const quantityOf = (text: string): number | null | 'invalid' => {
  const trimmed = text.trim()
  if (trimmed === '') return null
  return /^\d{1,7}$/.test(trimmed) && Number(trimmed) <= 1_000_000 ? Number(trimmed) : 'invalid'
}

/** The typed quantities that changed since the last save, for versions that now have an id. */
export const stockChangesOf = (draft: Draft, saved: Draft, idOf: (key: string) => string | undefined): { versionId: string; warehouseId: string; quantity: number }[] =>
  draft.versions
    .filter((v) => !v.removed)
    .flatMap((v) => {
      const key = keyOf(v.choices)
      const versionId = idOf(key)
      if (!versionId) return []
      return Object.entries(draft.stock[key] ?? {}).flatMap(([warehouseId, text]) => {
        const quantity = quantityOf(text)
        return typeof quantity === 'number' && text !== saved.stock[key]?.[warehouseId] ? [{ versionId, warehouseId, quantity }] : []
      })
    })

/** Every combination of the options' values, in their order: what "Create versions" makes. */
export const combinationsOf = (options: readonly DraftOption[]): string[][] =>
  options.reduce<string[][]>((acc, option) => acc.flatMap((combo) => option.values.map((v) => [...combo, v.name])), [[]])

/** The versions the options now make: kept where they match, new ones priced like the first, the rest dropped. */
export const syncVersions = (draft: Draft): DraftVersion[] => {
  if (draft.options.length === 0) return [draft.versions.find((v) => v.choices.length === 0) ?? { ...blankVersion([], draft.versions[0]), id: draft.versions[0]?.id ?? null, barcode: draft.versions[0]?.barcode ?? null }]
  const existing = new Map(draft.versions.map((v) => [keyOf(v.choices), v]))
  const template = draft.versions.find((v) => !v.removed)
  return combinationsOf(draft.options).map((choices) => {
    const kept = existing.get(keyOf(choices))
    return kept ? { ...kept, choices } : blankVersion(choices, template)
  })
}

/** A gift card's amounts (its versions' prices, CATALOG T14), lowest first. */
export const amountsOf = (draft: Draft, currency: string): number[] =>
  [...new Set(draft.versions.filter((v) => !v.removed).map((v) => minorOf(v.price, currency)).filter((p): p is number => typeof p === 'number' && p > 0))].sort((a, b) => a - b)

/**
 * A gift card's versions made from its amounts: one kind of choice named `optionName` with a value per amount, a version
 * kept where its price matches; none at all for a single amount.
 */
export const withAmounts = (draft: Draft, amounts: readonly number[], currency: string, optionName: string, label: (amount: number) => string): Draft => {
  const sorted = [...new Set(amounts)].sort((a, b) => a - b)
  const live = draft.versions.filter((v) => !v.removed)
  const kept = (amount: number) => live.find((v) => minorOf(v.price, currency) === amount)
  if (sorted.length <= 1) {
    const amount = sorted[0]
    const from = amount === undefined ? live[0] : (kept(amount) ?? live[0])
    const price = amount === undefined ? '' : moneyText({ amount, currency })
    return { ...draft, options: [], versions: [{ ...blankVersion([], from), id: from?.id ?? null, sku: from?.sku ?? '', barcode: from?.barcode ?? null, price, compareAt: '', otherPrices: [] }] }
  }
  const option = draft.options.length === 1 ? draft.options[0] : undefined
  const values = sorted.map((amount) => ({ id: option?.values.find((v) => v.name === label(amount))?.id ?? null, name: label(amount) }))
  const versions = sorted.map((amount) => {
    const from = kept(amount)
    return { ...blankVersion([label(amount)], from), id: from?.id ?? null, sku: from?.sku ?? '', barcode: from?.barcode ?? null, price: moneyText({ amount, currency }), compareAt: '', otherPrices: [] }
  })
  return { ...draft, options: [{ id: option?.id ?? null, name: option?.name || optionName, values }], versions }
}

/** How many versions "Update versions" would add. */
export const newVersionCount = (draft: Draft): number => {
  if (draft.options.length === 0) return 0
  const existing = new Set(draft.versions.map((v) => keyOf(v.choices)))
  return combinationsOf(draft.options).filter((c) => !existing.has(keyOf(c))).length
}

export type DraftProblem = 'name' | 'price' | 'compare' | 'cost' | 'options' | 'versions' | 'tooMany' | 'weight' | 'box' | 'hsCode' | 'stock' | 'manual' | 'questions'

/** The API's rule for a classification code (catalog/rules.ts): 6 to 10 digits, or none. */
const hsCodeOk = (text: string) => text.trim() === '' || /^\d{6,10}$/.test(text.trim())

/** What stops a save, in the order the form shows it; the API checks it all again. */
export const problemsOf = (draft: Draft, currency: string): DraftProblem[] => {
  const live = draft.versions.filter((v) => !v.removed)
  const problems: DraftProblem[] = []
  if (draft.name.trim() === '') problems.push('name')
  const priced = live.map((v) => minorOf(v.price, currency))
  if (live.length === 0) problems.push('versions')
  if (priced.some((p) => p === null || p === 'invalid' || p <= 0)) problems.push('price')
  if (live.some((v, i) => { const at = minorOf(v.compareAt, currency); const p = priced[i]; return at === 'invalid' || (typeof at === 'number' && typeof p === 'number' && at <= p) })) problems.push('compare')
  if (live.some((v) => minorOf(v.cost, currency) === 'invalid')) problems.push('cost')
  if (live.some((v) => Object.entries(v.manualPrices).some(([c, t]) => { const n = minorOf(t, c); return n === 'invalid' || n === 0 }))) problems.push('manual')
  const liveKeys = draft.versions.filter((v) => !v.removed && v.choices.length > 0).map((v) => keyOf(v.choices))
  if (questionProblems(draft.customise.questions, currency, liveKeys.length > 1 ? liveKeys : null).length > 0) problems.push('questions')
  const names = draft.options.map((o) => o.name.trim().toLowerCase())
  if (draft.options.length > maxOptions || names.some((n) => n === '') || new Set(names).size !== names.length || draft.options.some((o) => o.values.length === 0)) problems.push('options')
  // Choices changed since the versions were made: "Update versions" first, as the prototype asks.
  if (live.length > 0 && (live.some((v) => v.choices.length !== draft.options.length) || newVersionCount(draft) > 0)) problems.push('versions')
  if (combinationsOf(draft.options).length > maxVersions) problems.push('tooMany')
  if (typeof gramsOf(draft.weight, draft.units) === 'string') problems.push('weight')
  if (boxOf(draft.box, draft.units) === 'invalid') problems.push('box')
  if (draft.kind === 'physical' && !hsCodeOk(draft.hsCode)) problems.push('hsCode')
  if (draft.kind === 'physical' && live.some((v) => Object.values(draft.stock[keyOf(v.choices)] ?? {}).some((t) => quantityOf(t) === 'invalid'))) problems.push('stock')
  return problems
}

const amount = (text: string, currency: string): string | null => {
  const minor = minorOf(text, currency)
  return typeof minor === 'number' ? String(minor) : null
}

/** The listing sections a form shows, and so sends; one it leaves out stays as the product has it (S9). */
export type ListingSection = 'specs' | 'highlights' | 'faqs' | 'related' | 'badges' | 'sizeCharts' | 'filters' | 'legal'

/**
 * The save's input. A supplier never sends what's the store's to set (visibility, tax category); the price
 * in other currencies goes back as it came, since Markets sets those (#296).
 */
export const inputOf = (draft: Draft, currency: string, side: 'merchant' | 'supplier', shown: ReadonlySet<ListingSection> = new Set(), sendsVisibility = side === 'merchant'): ProductInput => {
  const live = draft.versions.filter((v) => !v.removed)
  const grams = gramsOf(draft.weight, draft.units)
  const box = boxOf(draft.box, draft.units)
  const changed = draft.shippingChanged
  const physical = draft.kind === 'physical'
  const versions = live.map((v) => {
    const price = amount(v.price, currency) ?? '0'
    const compareAt = amount(v.compareAt, currency)
    const cost = amount(v.cost, currency)
    return {
      ...(v.id ? { id: v.id } : {}),
      choices: v.choices,
      sku: v.sku.trim() || null,
      barcode: v.barcode,
      visible: v.visible,
      prices: [
        { currency, amount: price, ...(compareAt ? { compareAtAmount: compareAt } : {}) },
        // A hand-priced currency sends what is typed (none when empty: not for sale there yet); the rest as they came.
        ...v.otherPrices.filter((p) => v.manualPrices[p.currency] === undefined).map((p) => ({ currency: p.currency, amount: p.amount, ...(p.compareAtAmount ? { compareAtAmount: p.compareAtAmount } : {}) })),
        ...Object.entries(v.manualPrices).flatMap(([c, t]) => {
          const typed = amount(t, c)
          // The form edits the price only; a compare-at price stored for that currency stays.
          const compareAt = v.otherPrices.find((p) => p.currency === c)?.compareAtAmount
          return typed ? [{ currency: c, amount: typed, ...(compareAt ? { compareAtAmount: compareAt } : {}) }] : []
        }),
      ],
      ...(cost ? { cost: { currency, amount: cost } } : v.cost.trim() === '' && v.otherCost ? { cost: v.otherCost } : {}),
      // A field changed here goes to every version; an untouched one keeps each version's own.
      weightGrams: !physical ? null : changed.weight ? (typeof grams === 'number' ? grams : null) : v.weightGrams,
      lengthMm: !physical ? null : changed.box ? (Array.isArray(box) ? box[0] : null) : v.lengthMm,
      widthMm: !physical ? null : changed.box ? (Array.isArray(box) ? box[1] : null) : v.widthMm,
      heightMm: !physical ? null : changed.box ? (Array.isArray(box) ? box[2] : null) : v.heightMm,
      hsCode: !physical ? null : changed.hsCode ? draft.hsCode.trim() || null : v.hsCode,
      ...(side === 'merchant' ? { taxClassId: draft.taxClassId } : {}),
      photoAssetId: draft.photos.some((p) => p.assetId === v.photoAssetId) ? v.photoAssetId : null,
      trackStock: physical ? (draft.trackStock ?? v.trackStock) : null,
      continueSelling: physical ? (draft.continueSelling ?? v.continueSelling) : null,
    }
  })
  const indexOf = (choices: string[] | null) => (choices === null ? -1 : live.findIndex((v) => keyOf(v.choices) === keyOf(choices)))
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    productType: draft.kind,
    ...(sendsVisibility ? { visible: draft.visible } : {}),
    ...(draft.slug.trim() ? { slug: draft.slug.trim() } : {}),
    seoTitle: draft.seoTitle.trim(),
    seoDescription: draft.seoDescription.trim(),
    brand: draft.brand.trim() || null,
    options: draft.options.map((o) => ({ ...(o.id ? { id: o.id } : {}), name: o.name.trim(), values: o.values.map((v) => ({ ...(v.id ? { id: v.id } : {}), name: v.name })) })),
    versions,
    // Left out for a product that never had questions, so its save writes nothing about them (CATALOG U1).
    ...(draft.hadQuestions || draft.customise.questions.length > 0 || draft.customise.note
      ? { questions: customiseInputOf(draft.customise, currency, live.map((v) => keyOf(v.choices)), messages.editor.questions.note) }
      : {}),
    customiseDisplay: draft.customise.display,
    ...(draft.video?.uploaded && draft.video.assetId ? { video: { assetId: draft.video.assetId } } : draft.video ? { video: { url: draft.video.url } } : draft.hadVideo ? { video: null } : {}),
    photos: draft.photos.map((p) => ({ assetId: p.assetId, ...(p.alt.trim() ? { alt: p.alt.trim() } : {}) })),
    ...listingInputOf(draft, shown, side, indexOf),
  }
}

const listingInputOf = (draft: Draft, shown: ReadonlySet<ListingSection>, side: 'merchant' | 'supplier', indexOf: (choices: string[] | null) => number): Pick<ProductInput, 'listing' | 'filterValues' | 'sizeChartId'> => {
  const l = draft.listing
  const kept = <T extends { versionChoices: string[] }>(rows: readonly T[]) => rows.flatMap((r) => (indexOf(r.versionChoices) < 0 ? [] : [{ row: r, version: indexOf(r.versionChoices) }]))
  const listing: NonNullable<ProductInput['listing']> = {
    ...(shown.has('specs')
      ? {
          specs: [
            ...l.specs.filter((sp) => sp.name.trim() && sp.value.trim()).map((sp) => ({ name: sp.name.trim(), value: sp.value.trim(), ...(sp.filterValueId ? { filterValueId: sp.filterValueId } : {}) })),
            ...kept(l.versionSpecs).map(({ row, version }) => ({ name: row.name, value: row.value, version, ...(row.filterValueId ? { filterValueId: row.filterValueId } : {}) })),
          ],
        }
      : {}),
    ...(shown.has('highlights') ? { highlights: l.highlights.map((h) => h.trim()).filter(Boolean) } : {}),
    ...(shown.has('faqs') ? { faqs: l.faqs.filter((f) => f.question.trim() && f.answer.trim()).map((f) => ({ question: f.question.trim(), answer: f.answer.trim() })) } : {}),
    ...(shown.has('related') ? { relatedIds: l.relatedIds } : {}),
    // Badges are the store's to give (Settings › Catalogue).
    ...(shown.has('badges') && side === 'merchant' ? { badgeIds: l.badgeIds } : {}),
    ...(shown.has('legal')
      ? {
          compliance: [...legalFields.flatMap((field) => (l.legal[field].trim() ? [{ region: 'ALL', field, value: l.legal[field].trim() }] : [])), ...l.otherCompliance],
          ageRestricted: l.ageRestricted,
          hazardous: l.hazardous,
        }
      : {}),
  }
  return {
    ...(Object.keys(listing).length > 0 ? { listing } : {}),
    ...(shown.has('filters') ? { filterValues: [...draft.filterValueIds.map((valueId) => ({ valueId })), ...kept(draft.versionFilterValues).map(({ row, version }) => ({ valueId: row.valueId, version }))] } : {}),
    ...(shown.has('sizeCharts') ? { sizeChartId: draft.kind === 'physical' ? draft.sizeChartId : null } : {}),
  }
}

/** Unsaved when it differs from what was loaded (or from a blank form). */
export const isDirty = (draft: Draft, saved: Draft): boolean => JSON.stringify(draft) !== JSON.stringify(saved)

/** The lowest and highest price among the versions made, in minor units, for the preview. */
export const priceRange = (draft: Draft, currency: string): { low: number; high: number } | null => {
  const prices = draft.versions.filter((v) => !v.removed).map((v) => minorOf(v.price, currency)).filter((p): p is number => typeof p === 'number' && p > 0)
  return prices.length === 0 ? null : { low: Math.min(...prices), high: Math.max(...prices) }
}
