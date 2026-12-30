import { GraphQLError } from 'graphql'
import type { Money } from '#core/money'
import type { Page } from '#core/paging'
import type { ProductRequest, ShopChoice, ShopExtraPrice, ShopFacetRow, ShopKindView, ShopProductExtrasRow, ShopProductPage, ShopProductView, ShopQuestion, ShopSort, ShopVersionView } from '#engine/modules/storefront/index'
import { selectReturnPolicy, type ReturnPolicy as StoreReturnPolicy } from '#db/scoped/agentSettings'
import { withSystemScope } from '#db/scoped/index'
import { shopOf, type ShopContext } from './access'
import type { ShopBuilder } from './builder'
import { assetUrl, catalogOf, imageOf, plannedCatalogOf } from './catalog'

// Products, a product page and search (FIRST-RELEASE §19 Shop API): prices, stock and badges are the engine's; a storefront
// shows them and asserts none (PLATFORM-PROMPT §5.5).

type StoryPhoto = { assetId: string | null; alt: string | null }
type StoryItem = { title: string | null; text: string | null; photo: StoryPhoto | null }
type StoryModule = Record<string, unknown> & { id: string; kind: string }
type Block = ShopProductExtrasRow['blocks'][number]
type ModuleSource = { module: StoryModule; page: ShopProductPage }

const sorts: Record<string, ShopSort> = { NEWEST: 'newest', PRICE_LOW: 'price_low', PRICE_HIGH: 'price_high', NAME: 'name', COLLECTION: 'collection', BEST_SELLING: 'best_selling' }
const field = (m: StoryModule, key: string): unknown => (key in m ? m[key] : null)

const refused = (reason: string) => {
  const words: Record<string, string> = { INVALID_CURSOR: 'That page cursor isn’t valid.', INVALID_INPUT: 'Something here isn’t valid.' }
  return new GraphQLError(words[reason] ?? 'Something here isn’t valid.', { extensions: { code: reason } })
}

export const registerProducts = ({ builder, pageInfo, image, money: MoneyType }: ShopBuilder) => {
  const Photo = builder.objectRef<{ assetId: string; alt: string | null; versionId: string | null; versionIds: string[] }>('ShopPhoto').implement({
    fields: (t) => ({
      image: t.field({ type: image, resolve: (p, _, ctx) => ({ id: p.assetId, url: assetUrl(ctx, p.assetId) }) }),
      alt: t.exposeString('alt', { nullable: true }),
      versionId: t.exposeID('versionId', { nullable: true }),
      versionIds: t.idList({ resolve: (p) => p.versionIds }),
    }),
  })
  const Badge = builder.objectRef<{ label: string; tone: string }>('ShopBadge').implement({ fields: (t) => ({ label: t.exposeString('label'), tone: t.exposeString('tone') }) })
  const Choice = builder.objectRef<ShopVersionView['choices'][number]>('ShopVersionChoice').implement({ fields: (t) => ({ optionId: t.exposeID('optionId'), valueId: t.exposeID('valueId') }) })
  const Version = builder.objectRef<ShopVersionView>('ShopVersion').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      name: t.exposeString('name', { nullable: true }),
      sku: t.exposeString('sku', { nullable: true }),
      // EAN, UPC or ISBN, check digit verified when the merchant saved it.
      gtin: t.exposeString('gtin', { nullable: true }),
      choices: t.field({ type: [Choice], resolve: (v) => v.choices }),
      // Null: not for sale in this currency yet (CATALOG O2).
      price: t.field({ type: MoneyType, nullable: true, resolve: (v) => v.price }),
      compareAt: t.field({ type: MoneyType, nullable: true, resolve: (v) => v.compareAt }),
      // What's left; null when the store doesn't count it. Checked again at payment (SAPI 10).
      available: t.exposeInt('available', { nullable: true }),
      inStock: t.exposeBoolean('inStock'),
      weightGrams: t.exposeInt('weightGrams', { nullable: true }),
    }),
  })
  const Summary = builder.objectRef<ShopProductView>('ShopProductSummary').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      name: t.exposeString('name'),
      slug: t.exposeString('slug'),
      productType: t.exposeString('productType'),
      price: t.field({ type: MoneyType, nullable: true, resolve: (p) => p.price }),
      compareAt: t.field({ type: MoneyType, nullable: true, resolve: (p) => p.compareAt }),
      maxPrice: t.field({ type: MoneyType, nullable: true, resolve: (p) => p.maxPrice }),
      inStock: t.exposeBoolean('inStock'),
      photo: t.field({ type: Photo, nullable: true, resolve: (p) => p.photos.find((ph) => ph.versionId === null) ?? p.photos[0] ?? null }),
      badges: t.field({ type: [Badge], resolve: (p) => p.badges }),
    }),
  })
  const FacetValue = builder.objectRef<ShopFacetRow['values'][number]>('ShopFacetValue').implement({
    fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name'), count: t.exposeInt('count') }),
  })
  const Facet = builder.objectRef<ShopFacetRow>('ShopFacet').implement({
    fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name'), values: t.field({ type: [FacetValue], resolve: (f) => f.values }) }),
  })
  const PriceBounds = builder.objectRef<{ min: Money; max: Money }>('ShopPriceBounds').implement({
    fields: (t) => ({ min: t.field({ type: MoneyType, resolve: (b) => b.min }), max: t.field({ type: MoneyType, resolve: (b) => b.max }) }),
  })
  const ProductPage = builder.objectRef<Page<ShopProductView> & { request: ProductRequest }>('ShopProductPage').implement({
    fields: (t) => ({
      nodes: t.field({ type: [Summary], resolve: (p) => p.nodes }),
      pageInfo: t.field({ type: pageInfo, resolve: (p) => p.pageInfo }),
      // Counted before the filter choices narrow the list, so every value can be chosen (CATALOG H).
      facets: t.field({ type: [Facet], resolve: (p, _, ctx) => catalogOf(ctx).facets(p.request) }),
      // Like the facets, before the filter choices and the price range; null when nothing listed has a price here.
      priceBounds: t.field({ type: PriceBounds, nullable: true, resolve: (p, _, ctx) => catalogOf(ctx).priceBounds(p.request) }),
    }),
  })
  const OptionValue = builder.objectRef<{ id: string; name: string }>('ShopOptionValue').implement({ fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name') }) })
  const Option = builder.objectRef<ShopProductExtrasRow['options'][number]>('ShopOption').implement({
    fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name'), values: t.field({ type: [OptionValue], resolve: (o) => o.values }) }),
  })
  const Spec = builder.objectRef<ShopProductExtrasRow['specs'][number]>('ShopSpec').implement({
    fields: (t) => ({ name: t.exposeString('name'), value: t.exposeString('value'), versionId: t.exposeID('version_id', { nullable: true }) }),
  })
  const Faq = builder.objectRef<ShopProductExtrasRow['faqs'][number]>('ShopFaq').implement({ fields: (t) => ({ question: t.exposeString('question'), answer: t.exposeString('answer') }) })
  const Compliance = builder.objectRef<ShopProductExtrasRow['compliance'][number]>('ShopCompliance').implement({
    fields: (t) => ({ region: t.exposeString('region'), field: t.exposeString('field'), value: t.exposeString('value') }),
  })
  const FilterTag = builder.objectRef<ShopProductExtrasRow['filters'][number]>('ShopFilterTag').implement({ fields: (t) => ({ filter: t.exposeString('filter'), value: t.exposeString('value') }) })
  const Video = builder.objectRef<{ asset_id: string | null; url: string | null }>('ShopVideo').implement({
    fields: (t) => ({ file: t.field({ type: image, nullable: true, resolve: (v, _, ctx) => imageOf(ctx, v.asset_id) }), url: t.exposeString('url', { nullable: true }) }),
  })
  const Flags = builder.objectRef<{ age_restricted: boolean; hazardous: boolean }>('ShopFlags').implement({
    fields: (t) => ({ ageRestricted: t.exposeBoolean('age_restricted'), hazardous: t.exposeBoolean('hazardous') }),
  })
  type Chart = NonNullable<ShopProductExtrasRow['size_chart']>
  const ChartRow = builder.objectRef<Chart['rows'][number]>('ShopSizeChartRow').implement({ fields: (t) => ({ size: t.exposeString('size'), values: t.exposeStringList('values') }) })
  const ChartNote = builder.objectRef<Chart['how_to_measure'][number]>('ShopSizeChartNote').implement({ fields: (t) => ({ measurement: t.exposeString('measurement'), text: t.exposeString('text') }) })
  const SizeChart = builder.objectRef<Chart>('ShopSizeChart').implement({
    fields: (t) => ({
      name: t.exposeString('name'),
      unit: t.exposeString('unit'),
      systems: t.exposeStringList('systems'),
      measurements: t.exposeStringList('measurements'),
      rows: t.field({ type: [ChartRow], resolve: (c) => c.rows }),
      howToMeasure: t.field({ type: [ChartNote], resolve: (c) => c.how_to_measure }),
      fitNotes: t.exposeString('fit_notes', { nullable: true }),
      modelInfo: t.exposeString('model_info', { nullable: true }),
    }),
  })
  const StoryPhotoType = builder.objectRef<StoryPhoto>('ShopStoryPhoto').implement({
    fields: (t) => ({ image: t.field({ type: image, nullable: true, resolve: (p, _, ctx) => imageOf(ctx, p.assetId) }), alt: t.exposeString('alt', { nullable: true }) }),
  })
  const StoryItemType = builder.objectRef<StoryItem>('ShopStoryItem').implement({
    fields: (t) => ({ title: t.exposeString('title', { nullable: true }), text: t.exposeString('text', { nullable: true }), photo: t.field({ type: StoryPhotoType, nullable: true, resolve: (i) => i.photo }) }),
  })
  const BlockType = builder.objectRef<Block>('ShopStoryBlock').implement({
    fields: (t) => ({
      title: t.string({ resolve: (b) => b.content.title }),
      body: t.string({ resolve: (b) => b.content.body }),
      photo: t.field({ type: StoryPhotoType, nullable: true, resolve: (b) => b.content.photo }),
    }),
  })
  // One shape for every kind, as the Store API's: a field the kind doesn't have is null (CatAPlus).
  const ModuleType = builder.objectRef<ModuleSource>('ShopStoryModule').implement({
    fields: (t) => ({
      id: t.string({ resolve: (s) => s.module.id }),
      kind: t.string({ resolve: (s) => s.module.kind }),
      title: t.string({ nullable: true, resolve: (s) => field(s.module, 'title') as string | null }),
      body: t.string({ nullable: true, resolve: (s) => field(s.module, 'body') as string | null }),
      side: t.string({ nullable: true, resolve: (s) => field(s.module, 'side') as string | null }),
      photo: t.field({ type: StoryPhotoType, nullable: true, resolve: (s) => field(s.module, 'photo') as StoryPhoto | null }),
      items: t.field({ type: [StoryItemType], nullable: true, resolve: (s) => field(s.module, 'items') as StoryItem[] | null }),
      photos: t.field({ type: [StoryPhotoType], nullable: true, resolve: (s) => field(s.module, 'photos') as StoryPhoto[] | null }),
      // A compared product shoppers can't see, or this market doesn't sell, is left out; all loaded with the page.
      products: t.field({
        type: [Summary],
        nullable: true,
        resolve: (s) => {
          const ids = field(s.module, 'productIds') as string[] | null
          return ids ? ids.slice(0, 5).flatMap((id) => s.page.compared.get(id) ?? []) : null
        },
      }),
      block: t.field({ type: BlockType, nullable: true, resolve: (s) => s.page.extras.blocks.find((b) => b.id === field(s.module, 'blockId')) ?? null }),
      video: t.field({ type: Video, nullable: true, resolve: (s) => { const v = field(s.module, 'video') as { assetId: string | null; url: string | null } | null; return v ? { asset_id: v.assetId, url: v.url } : null } }),
    }),
  })
  // A download's link rule, a service's details, a gift card's expiry (CATALOG T14): what the product page says of each.
  const DownloadKind = builder.objectRef<NonNullable<ShopKindView['download']>>('ShopDownloadDetails').implement({
    fields: (t) => ({ limit: t.exposeInt('limit'), days: t.exposeInt('days') }),
  })
  const ServiceKind = builder.objectRef<NonNullable<ShopKindView['service']>>('ShopServiceDetails').implement({
    fields: (t) => ({ duration: t.exposeString('duration', { nullable: true }), location: t.exposeString('location', { nullable: true }) }),
  })
  const GiftCardKind = builder.objectRef<NonNullable<ShopKindView['giftCard']>>('ShopGiftCardDetails').implement({
    // Null: cards never expire.
    fields: (t) => ({ expiryMonths: t.exposeInt('expiryMonths', { nullable: true }) }),
  })
  const money = (ctx: ShopContext, amount: bigint | null) => (amount === null ? null : { amount, currency: shopOf(ctx).shopper.currency })
  const VersionAmount = builder.objectRef<{ versionId: string; amount: bigint | null }>('ShopExtraVersionAmount').implement({
    fields: (t) => ({ versionId: t.exposeID('versionId'), amount: t.field({ type: MoneyType, nullable: true, resolve: (v, _, ctx) => money(ctx, v.amount) }) }),
  })
  const ExtraPrice = builder.objectRef<ShopExtraPrice>('ShopExtraPrice').implement({
    fields: (t) => ({
      // FIXED, PERCENT or PER_CHARACTER; ITEM (each one bought) or LINE (once for the line).
      mode: t.string({ resolve: (p) => p.mode.toUpperCase() }),
      per: t.string({ resolve: (p) => p.per.toUpperCase() }),
      percentBps: t.exposeInt('bps', { nullable: true }),
      // In the cart's currency and market; null where it isn't sold in it (the choice shows as not available).
      amount: t.field({ type: MoneyType, nullable: true, resolve: (p, _, ctx) => money(ctx, p.amount) }),
      versionAmounts: t.field({ type: [VersionAmount], resolve: (p) => [...p.byVersion].map(([versionId, amount]) => ({ versionId, amount })) }),
    }),
  })
  const QuestionChoice = builder.objectRef<ShopChoice>('ShopQuestionChoice').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      label: t.exposeString('label'),
      photo: t.field({ type: image, nullable: true, resolve: (c, _, ctx) => imageOf(ctx, c.photoAssetId) }),
      available: t.exposeBoolean('available'),
      maxQuantity: t.exposeInt('maxQuantity'),
      price: t.field({ type: ExtraPrice, nullable: true, resolve: (c) => c.price }),
    }),
  })
  const QuestionCondition = builder.objectRef<{ questionId: string; choiceId: string }>('ShopQuestionCondition').implement({
    fields: (t) => ({ questionId: t.exposeID('questionId'), choiceId: t.exposeID('choiceId') }),
  })
  const Question = builder.objectRef<ShopQuestion & { all: readonly ShopQuestion[] }>('ShopQuestion').implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      // CHOICE, TEXT or UPLOAD (CATALOG fact 50).
      kind: t.string({ resolve: (q) => q.kind.toUpperCase() }),
      label: t.exposeString('label'),
      help: t.exposeString('help', { nullable: true }),
      required: t.exposeBoolean('required'),
      minPicks: t.exposeInt('minPicks', { nullable: true }),
      maxPicks: t.exposeInt('maxPicks', { nullable: true }),
      freePicks: t.exposeInt('freePicks', { nullable: true }),
      maxLength: t.exposeInt('maxLength', { nullable: true }),
      multiline: t.exposeBoolean('multiline', { nullable: true }),
      example: t.exposeString('example', { nullable: true }),
      accept: t.string({ nullable: true, resolve: (q) => q.accept?.toUpperCase() ?? null }),
      maxFiles: t.exposeInt('maxFiles', { nullable: true }),
      price: t.field({ type: ExtraPrice, nullable: true, resolve: (q) => q.price }),
      shownIf: t.field({
        type: QuestionCondition,
        nullable: true,
        resolve: (q) => {
          const on = q.shownIfChoiceId ? q.all.find((x) => x.choices.some((c) => c.id === q.shownIfChoiceId)) : undefined
          return on && q.shownIfChoiceId ? { questionId: on.id, choiceId: q.shownIfChoiceId } : null
        },
      }),
      // Null: every version.
      versionIds: t.idList({ nullable: true, resolve: (q) => (q.versionIds.length > 0 ? [...q.versionIds] : null) }),
      choices: t.field({ type: [QuestionChoice], resolve: (q) => q.choices }),
    }),
  })

  const ReturnPolicy = builder.objectRef<StoreReturnPolicy>('ShopReturnPolicy').implement({
    fields: (t) => ({
      accepted: t.exposeBoolean('accepted', { nullable: true }),
      // Days from delivery; null for no stated limit.
      windowDays: t.exposeInt('windowDays', { nullable: true }),
      // customer or store
      shippingPaidBy: t.exposeString('shippingPaidBy', { nullable: true }),
      // original_payment, store_credit or exchange
      refundMethod: t.exposeString('refundMethod', { nullable: true }),
    }),
  })
  // Read once a request: every product in it shares the store's.
  const policies = new WeakMap<ShopContext, Promise<StoreReturnPolicy | null>>()
  const returnPolicyOf = (ctx: ShopContext) => {
    const known = policies.get(ctx)
    if (known) return known
    const { sql, shopper } = shopOf(ctx)
    const read = withSystemScope(sql, (tx) => selectReturnPolicy(tx, shopper.context.storeId))
    policies.set(ctx, read)
    return read
  }
  const Product = builder.objectRef<ShopProductPage>('ShopProduct').implement({
    fields: (t) => ({
      id: t.string({ resolve: (p) => p.product.id }),
      // What the shopper answers before buying (#1368); empty for a product that asks nothing, which adds as before.
      questions: t.field({ type: [Question], resolve: (p) => p.questions.map((q) => ({ ...q, all: p.questions })) }),
      // MODAL or PRODUCT_PAGE: where the shop asks them (#1827); a product whose options the shop doesn't show has none.
      customiseDisplay: t.string({ resolve: (p) => p.customiseDisplay.toUpperCase() }),
      name: t.string({ resolve: (p) => p.product.name }),
      slug: t.string({ resolve: (p) => p.product.slug }),
      description: t.string({ resolve: (p) => p.product.description }),
      productType: t.string({ resolve: (p) => p.product.productType }),
      download: t.field({ type: DownloadKind, nullable: true, resolve: (p) => p.product.kind?.download ?? null }),
      service: t.field({ type: ServiceKind, nullable: true, resolve: (p) => p.product.kind?.service ?? null }),
      giftCard: t.field({ type: GiftCardKind, nullable: true, resolve: (p) => p.product.kind?.giftCard ?? null }),
      seoTitle: t.string({ nullable: true, resolve: (p) => p.product.seoTitle }),
      seoDescription: t.string({ nullable: true, resolve: (p) => p.product.seoDescription }),
      price: t.field({ type: MoneyType, nullable: true, resolve: (p) => p.product.price }),
      compareAt: t.field({ type: MoneyType, nullable: true, resolve: (p) => p.product.compareAt }),
      maxPrice: t.field({ type: MoneyType, nullable: true, resolve: (p) => p.product.maxPrice }),
      inStock: t.boolean({ resolve: (p) => p.product.inStock }),
      // Whether the shopper's market sells it now: allowed there and priced in the cart's currency, as the cart decides it.
      soldHere: t.boolean({ resolve: (p) => p.soldHere }),
      photos: t.field({ type: [Photo], resolve: (p) => p.product.photos }),
      badges: t.field({ type: [Badge], resolve: (p) => p.product.badges }),
      options: t.field({ type: [Option], resolve: (p) => p.extras.options }),
      versions: t.field({ type: [Version], resolve: (p) => p.product.versions }),
      specs: t.field({ type: [Spec], resolve: (p) => p.extras.specs }),
      highlights: t.stringList({ resolve: (p) => p.extras.highlights }),
      faqs: t.field({ type: [Faq], resolve: (p) => p.extras.faqs }),
      related: t.field({ type: [Summary], resolve: (p) => p.related }),
      video: t.field({ type: Video, nullable: true, resolve: (p) => p.extras.video }),
      flags: t.field({ type: Flags, nullable: true, resolve: (p) => p.extras.flags }),
      compliance: t.field({ type: [Compliance], resolve: (p) => p.extras.compliance }),
      filters: t.field({ type: [FilterTag], resolve: (p) => p.extras.filters }),
      sizeChart: t.field({ type: SizeChart, nullable: true, resolve: (p) => p.extras.size_chart }),
      warranty: t.string({ nullable: true, resolve: (p) => p.product.warranty }),
      returns: t.string({ nullable: true, resolve: (p) => p.product.returns }),
      brand: t.string({ nullable: true, resolve: (p) => p.product.brand }),
      // The store's return policy as data (docs/api/AGENTS.md §5); null where the merchant hasn't stated one.
      returnPolicy: t.field({ type: ReturnPolicy, nullable: true, resolve: (_, __, ctx) => returnPolicyOf(ctx) }),
      updatedAt: t.string({ resolve: (p) => p.product.updatedAt.toISOString() }),
      storyTemplate: t.string({ nullable: true, resolve: (p) => p.extras.story?.template ?? null }),
      story: t.field({ type: [ModuleType], resolve: (p) => ((p.extras.story?.modules ?? []) as StoryModule[]).map((module) => ({ module, page: p })) }),
    }),
  })
  const SortType = builder.enumType('ShopProductSort', { values: Object.keys(sorts) })

  const access = { api: 'shop', scope: 'shop', permission: null } as const
  const listed = async (ctx: ShopContext, request: ProductRequest) => {
    const page = await (await plannedCatalogOf(ctx)).products(request)
    if (!page.ok) throw refused(page.reason)
    return { ...page.value, request }
  }

  builder.queryFields((t) => ({
    // The store's return policy as data (docs/api/AGENTS.md §5); null where the merchant hasn't stated one.
    returnPolicy: t.field({ type: ReturnPolicy, nullable: true, extensions: { access }, resolve: (_, __, ctx) => returnPolicyOf(ctx) }),
    products: t.field({
      type: ProductPage,
      args: { first: t.arg.int(), after: t.arg.string(), before: t.arg.string(), collection: t.arg.string(), filters: t.arg.idList(), search: t.arg.string(), sort: t.arg({ type: SortType }), minPrice: t.arg.string(), maxPrice: t.arg.string(), inStock: t.arg.boolean() },
      extensions: { access },
      resolve: (_, args, ctx) =>
        listed(ctx, { first: args.first, after: args.after, before: args.before, collection: args.collection, filters: args.filters?.map(String), search: args.search, sort: args.sort ? sorts[args.sort] : null, minPrice: args.minPrice, maxPrice: args.maxPrice, inStock: args.inStock }),
    }),
    // The storefront's search box: products matching the words, in the shopper's language or the main one.
    search: t.field({
      type: ProductPage,
      args: { query: t.arg.string({ required: true }), first: t.arg.int(), after: t.arg.string(), before: t.arg.string() },
      extensions: { access },
      resolve: (_, args, ctx) => {
        // A blank search is no search: never the whole catalogue as its result.
        if (args.query.trim() === '') throw refused('INVALID_INPUT')
        return listed(ctx, { first: args.first, after: args.after, before: args.before, search: args.query })
      },
    }),
    // By its web address, or by the id an agent kept (docs/api/AGENTS.md §3); exactly one of the two.
    product: t.field({
      type: Product,
      nullable: true,
      args: { slug: t.arg.string(), id: t.arg.id() },
      extensions: { access },
      resolve: async (_, args, ctx) => {
        if ((args.slug == null) === (args.id == null)) throw refused('INVALID_INPUT')
        return (await plannedCatalogOf(ctx)).product(args.slug ?? { id: String(args.id) })
      },
    }),
  }))

  return { Summary }
}
