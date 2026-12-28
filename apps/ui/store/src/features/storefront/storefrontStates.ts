import type { StorefrontBrand, StorefrontDomains, StorefrontOverview, StorefrontSeo, StorefrontTemplate } from '../../api/storefront'

// Storefront's states under ?state= (ui/README.md §6): loading, error, denied (Staff), brand (the Owner's first visit),
// gallery (then the templates), creating, list (live, own domain live, framed), oldBuild (live from a build that refuses
// frames), rolledBackLive (the last publish rolled back), draft (unpublished changes), manager and readOnly (past due)
// look only, noSite (a Manager before any publish),
// waiting and failed (an own domain on its way or refused by DNS), free (a plan without an own domain), contentEmpty (no
// posts); the studio's:
// studio (ready), opening, queued, finishing (another tab's change), ended (the session refused), working (a change's live
// steps) and chatStreaming (a chat answer as it streams); questions, plan, building and built (#1243: a vague request's
// quick questions, its plan, its build page by page, and the build's entry); a publish checking,
// refused (with a change to publish before) or rolled back.
export const studioHarnessStates = ['studio', 'opening', 'queued', 'finishing', 'ended', 'working', 'chatStreaming', 'questions', 'plan', 'building', 'built', 'pubChecking', 'pubRefused', 'rolledBack'] as const
export const storefrontStates = ['loading', 'error', 'denied', 'brand', 'gallery', 'creating', 'list', 'oldBuild', 'rolledBackLive', 'draft', 'manager', 'readOnly', 'noSite', 'waiting', 'failed', 'free', 'contentEmpty', ...studioHarnessStates] as const
export type StorefrontState = (typeof storefrontStates)[number]
export const isStudioState = (state: string | null): boolean => studioHarnessStates.some((s) => s === state)

// A build-time constant Vite folds, so a production bundle carries none of these literals.
const harness = import.meta.env.DEV || import.meta.env.VITE_STATE_HARNESS === '1'

const savedBrand: StorefrontBrand | null = harness
  ? {
      brandReady: true,
      shopName: 'Kesari Threads',
      logoAssetId: 'sample-logo',
      faviconAssetId: null,
      primaryColour: '#b8541f',
      secondaryColour: '#0a2a4a',
      tagline: 'Handloom from Jaipur',
      description: 'Block-printed clothing and homeware, made by hand in Jaipur and made to last.',
      social: { instagram: 'https://www.instagram.com/kesarithreads', facebook: null, x: null, youtube: null, tiktok: null, whatsapp: 'https://wa.me/919829012345' },
      contactEmail: 'hello@kesarithreads.in',
      contactPhone: '+91 98290 12345',
      contactAddress: { street: '14 Johari Bazaar', city: 'Jaipur', postal: '302003', region: 'Rajasthan' },
      voice: 'Warm and friendly',
    }
  : null

/** The first visit: Store info's name and contact, nothing of the brand's own yet. */
export const sampleBrand = (state: StorefrontState): StorefrontBrand | null =>
  savedBrand && state === 'brand'
    ? { ...savedBrand, brandReady: false, logoAssetId: null, primaryColour: null, secondaryColour: null, tagline: null, description: null, voice: null, social: { instagram: null, facebook: null, x: null, youtube: null, tiktok: null, whatsapp: null } }
    : savedBrand

export const sampleSeo = (state: StorefrontState): StorefrontSeo =>
  state === 'brand' || !harness
    ? { title: null, description: null, shareImageAssetId: null }
    : { title: 'Kesari Threads — Everyday clothes and homeware, made to last', description: 'Everyday clothes and homeware, made to last. Free returns within 30 days.', shareImageAssetId: 'sample-photo-1' }

const free = { id: null, host: 'kesari-threads.shops.dripfunnel.ai', kind: 'free' as const, checkedAt: null, records: [] }
const own = { id: 'sample-own', host: 'www.kesarithreads.in', kind: 'custom' as const }
const records = (found: string | null) => [
  { type: 'CNAME', name: 'www.kesarithreads.in', host: 'www', value: 'shops.edge.dripfunnel.ai', found },
  { type: 'TXT', name: '_df-verify.www.kesarithreads.in', host: '_df-verify.www', value: 'df-verify=3f9c2a71', found: null },
]

export const sampleDomains = (state: StorefrontState): StorefrontDomains => {
  if (!harness || state === 'brand' || state === 'free') return { customDomainAllowed: state !== 'free', domains: harness ? [{ ...free, status: 'live', primary: true }] : [] }
  const checkedAt = '2026-10-12T08:40:00Z'
  if (state === 'waiting') return { customDomainAllowed: true, domains: [{ ...free, status: 'live', primary: true }, { ...own, status: 'waiting', primary: false, checkedAt, records: records(null) }] }
  if (state === 'failed') return { customDomainAllowed: true, domains: [{ ...free, status: 'live', primary: true }, { ...own, status: 'failed', primary: false, checkedAt, records: records('kesarithreads.wixdns.net') }] }
  return { customDomainAllowed: true, domains: [{ ...free, status: 'live', primary: false }, { ...own, status: 'live', primary: true, checkedAt, records: records('shops.edge.dripfunnel.ai') }] }
}

const templateRows: readonly (readonly [string, string, string, string])[] = harness
  ? [
      ['fashion', 'Thread', 'Fashion & apparel', 'Clean editorial layout with big portrait photos, a lookbook hero and new arrivals up front.'],
      ['jewelry', 'Aurum', 'Jewellery', 'Warm ivory, gold accents and elegant serif type. A still, centred hero and arched collection tiles.'],
      ['beauty', 'Glow', 'Beauty & personal care', 'Soft blush colours, rounded shapes and friendly type. A split hero, a daily routine and favourites.'],
      ['grocery', 'Basket', 'Food & grocery', 'Bright, friendly and quick to browse. Categories first, big search, compact grids and clear prices.'],
      ['home', 'Nest', 'Home & living', 'Earthy tones, generous photos and a warm serif. A full-width hero, rooms to shop and a photo collage.'],
      ['electronics', 'Volt', 'Electronics & gadgets', 'Crisp and modern on a dark stage. Square category cards, a product spotlight and clear prices.'],
      ['footwear', 'Stride', 'Footwear', 'Bold and sporty: condensed capitals, a clean white header under a find-your-pair bar, a studio shoe hero and square product shots.'],
      ['bags', 'Carry', 'Bags & luggage', 'Calm sand and deep teal with soft rounded shapes. A split travel hero, big collection cards and a trip-by-trip guide.'],
      ['watches', 'Dial', 'Watches', 'Quiet luxury: a midnight hero, ivory pages, a fine serif and champagne details, with centred collections and a craft story.'],
      ['general', 'Corner', 'General', 'Friendly everyday store: cobalt and sunshine yellow, a big search up top, departments in round tiles and quick-to-scan grids.'],
      ['accessories', 'Clasp', 'Fashion accessories', 'Editorial blush and black with an italic serif. A portrait-led hero, numbered collections and a styled-with story.'],
      ['perfumes', 'Essence', 'Perfumes & fragrances', 'Quiet apothecary style: paper tones, typewriter labels and a fine serif. A dark still-life hero, scent notes and an index of collections.'],
      ['wellness', 'Vital', 'Health & wellness', 'Calm sage and clay with soft rounded shapes. A floating pill header, a mindful hero and gentle daily-ritual cards.'],
      ['furniture', 'Oak', 'Furniture', 'Warm oak and walnut with a classic serif. A walnut utility bar, a room-sized hero, a lookbook of spaces and big product photos.'],
      ['kitchen', 'Hearth', 'Kitchen & dining', 'Warm and welcoming: tomato red, cream and a rich serif. A steaming hero, things for cooking and the table, and recipe-card tiles.'],
      ['garden', 'Grove', 'Garden & outdoor', 'Linen and forest green with a sturdy serif. A greenhouse hero, seasonal growing tips and earthy tiles for plants, pots and tools.'],
      ['beverages', 'Brew', 'Beverages', 'Espresso and crema with a bold display serif. A slanted cream label logo, a latte-art hero and a menu board of drinks.'],
      ['kids', 'Pebble', 'Baby & kids', 'Soft pastels and rounded type. Colourful pill menus, a scalloped header edge and playful cards for play, learning and little wardrobes.'],
      ['toys', 'Romp', 'Toys & games', 'Bold primary colours and chunky rounded type. A blue header with a sticker logo, toy-block buttons and play, game and build cards.'],
      ['pets', 'Wag', 'Pet supplies', 'Warm orange and navy with a friendly bold sans. A logo on a hanging pet tag, arch-framed photos and cards for cats, food and walks.'],
      ['cameras', 'Shutter', 'Cameras & photography', 'Charcoal and paper with a red record dot and monospace labels. Viewfinder-framed photos and cards for lenses, tripods and film.'],
      ['sports', 'Pulse', 'Sports & fitness', 'High-energy black and coral with italic condensed capitals. Slanted menu chips, a diagonal-cut hero and cards to train, play and move.'],
      ['auto', 'Torque', 'Automotive', 'Charcoal and racing yellow with wide black capitals. A chequered strip over the header, yellow-framed photos and cards to wash, drive and hit the road.'],
      ['books', 'Folio', 'Books & stationery', 'Cream paper, burgundy and a classic serif. A header ruled like a notebook page, a book-cover hero and cards to read, write and draw.'],
      ['crafts', 'Palette', 'Arts & crafts', 'Gallery white with paint-box colours and a display serif. A swatch-striped header, taped-up cards and photos stacked on colour swatches.'],
      ['gifts', 'Ribbon', 'Gifts & occasions', 'Festive plum, blush and gold with an elegant serif. A logo on a gold gift tag, photos tied with a gold ribbon and cards for hampers, parties and festivals.'],
      ['hobbies', 'Curio', 'Collectibles & hobbies', 'A collector’s cabinet in deep teal, parchment and brass. A name on a brass label plate, framed photos with museum labels and cards to collect, build and explore.'],
      ['tools', 'Anvil', 'Tools & hardware', 'Steel grey and safety orange with heavy capitals. A header over a hazard-stripe edge, a pegboard hero and tool-tag cards to fix, drill and measure.'],
      ['office', 'Ledger', 'Business & industrial', 'Crisp indigo and paper with a clean grotesk. Folder-tab menus, a graph-paper hero with a clipboard photo and filed cards for the desk, storage and safety.'],
      ['spiritual', 'Lotus', 'Religious & spiritual', 'Warm maroon, saffron and cream with a graceful serif. A festive zigzag edge under the header, temple-arch photos and cards for meditation, pooja and sound.'],
    ]
  : []

const unstarted = (state: StorefrontState) => state === 'brand' || state === 'gallery' || state === 'noSite'

export const sampleTemplates = (state: StorefrontState): StorefrontTemplate[] =>
  templateRows.map(([key, name, tag, description]) => ({ key, name, tag, description, demoUrl: `https://${key}-demo.shops.dripfunnel.ai`, current: !unstarted(state) && state !== 'creating' && key === 'fashion', forCategory: false }))

export const sampleOverview = (state: StorefrontState): StorefrontOverview => {
  if (!harness || unstarted(state)) return { status: 'not_started', template: null, live: null, draft: null, lastPublish: null, publishing: null }
  if (state === 'creating') return { status: 'creating', template: 'fashion', live: null, draft: null, lastPublish: null, publishing: null }
  const live = { number: 12, publishedAt: '2026-10-09T10:40:00Z', template: 'fashion', portalOrigin: state === 'oldBuild' ? null : window.location.origin }
  const draft = { template: 'fashion', changedAt: '2026-10-12T08:15:00Z', previewReady: true }
  const lastPublish =
    state === 'rolledBackLive' ? { state: 'rolled_back' as const, error: 'check_checkout', version: null, finishedAt: '2026-10-12T09:05:00Z' } : { state: 'live' as const, error: null, version: 12, finishedAt: live.publishedAt }
  return state === 'draft' || state === 'manager' || isStudioState(state) ? { status: 'unpublished_changes', template: 'fashion', live, draft, lastPublish, publishing: null } : { status: 'same_as_live', template: 'fashion', live, draft: null, lastPublish, publishing: null }
}
