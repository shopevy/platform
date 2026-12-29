# ARCHITECTURE.md: storefront template

How Shopevy's storefronts are built. The template's source lives in the `platform` repo at
`templates/storefront/`; every store gets its own public storefront repo created from it when
its merchant first picks a template. **The AI writes the store's theme code**: React pages and
components styled with Tailwind classes (CSS Modules still valid), the shopper-facing words per language and the store's own pages,
inside `src/theme/**`, `content/**` and `routes.json` of that repo, and nothing else. A locked,
versioned **core package** supplies all commerce behaviour through the **Shop API**, and a chain
of independent walls (§3) keeps the AI's code from reaching money, data, the network or the
parts every store must show.

Companion documents: [DESIGN.md](DESIGN.md) covers what the AI may design and the rules every
design keeps. How it is built, stored and served is in [LIVE-SHOP.md](LIVE-SHOP.md) (the live
site), [PREVIEW.md](PREVIEW.md) (the preview link) and [AI-STUDIO.md](AI-STUDIO.md) (the studio
session and the draft). `../api/PLATFORM-PROMPT.md` covers the platform and the engine behind the
Shop API; `../api/SAAS.md` §9 owns publishing state, the studio's API and metering. **"The
reference"** below means the first platform's storefront template (a Next.js commerce starter
as customised by us, now removed from the workspace); §11 records what was taken from it.

**Status: specification only.** `storefront-core` has its Shop API client, store settings,
i18n, money, SEO and the route contract (#304), the validator, `./guard` (#480), and the sealed
components with the branded commerce types (#481), the publish gate's suites with the edge-case catalogue (#483), and the browse
behaviour: the browser hooks, media, the head, and the product, collection and search hooks (#307), the cart with buy now and the sealed order summary (#313 parts 1–2), the checkout controller with the payment adapters and the sealed payment element (#313 part 3), `useOrder` for the order's page (#313 part 5), and `useSignIn` and `useAccount` (#313 part 6), `useOrders` for the account's list (#813), and the baseline checkout and the checkout smoke test (#313 part 7), gift cards, product kinds, downloads and licence keys (#324 part 1), and content pages and the blog (#324 part 2); everything else below is to build.

Last updated: 2026-12-29 (#2166: shoppers cancelling and asking for a return, approved as built, §2.1). Before: 2026-12-28 (#2150: a copied shop name refuses a studio change, never a publish, §3.4). Before: 2026-12-22 (#2114: the saved-address codemods ship in 5.0.1, §2.1). Before: 2026-12-21 (#2115: the sealed "Powered by Shopevy" line links to Shopevy's site, §3.5). Before: 2026-12-21 (#2113: core 4.1.2, the sealed "Powered by Shopevy" line links to Shopevy's site, §3.5). Before: 2026-12-17 (#1991: checkout lists every country when a market is "Everywhere else", §2.1). Before: 2026-12-17 (#2037: checkout offers the saved address, and Country starts at the shopper's market, §2.1). Before: 2026-12-17 (#2070: an order a gift card covers is placed with `gift_card`, §2.1). Before: 2026-12-16 (#2041: catalogue pictures load at stored sizes and fall back to the original, §2.1). Before: 2026-12-16 (#2032: the 4.2.0 codemods ship in 5.0.0, §3.1). Before: 2026-12-16 (#2035: the locked workflow follows the current template at each build, §2.2). Before: 2026-12-15 (#2030: one search box, suggestions from the first letter, §2.1, §7.1). Before: 2026-12-15 (#2028: the sign-in pages' skeleton, §2.1). Before: 2026-12-15 (#2024: the picked market is remembered, §3.1). Before: 2026-12-15 (#2022: the home page's market dropdown, `MarketPicker`, §3.1). Before: 2026-12-15 (#2020: a market's path that core or a language holds is refused when it is saved, §3.1). Before: 2026-12-04 (#1917: the 4.0.0 codemods add the GST/VAT invoice link to older stores' order views, §2.1). Before: 2026-12-04 (#1903: any questions but one plain options list sit under a "Customisation" `heading`, a pick-one list is a dropdown, and a photo or file question picks and shows its files as squares, §3.5). Before: 2026-12-03 (#1890: a `replace` codemod's `unless`, and the 2.0.0 shimmer for a changed `theme.css`, §7.1). Before: 2026-12-03 (#1884: the claim rules leave out class strings, `<ThemeImage src>` names and a `.replace()` replacement's `$1`, §3.4 "Words"). Before: 2026-12-03 (#1883: every codemod is tested from each core version live stores run, §7.1). Before: 2026-12-02 (#1827: the customisation modal's choices are cards, a Customisation product is headed by core's words, and "On the product page" draws the same options above `AddToCart`, §3.5). Before: 2026-12-01 (the themes test gates only the themes a change touches, every theme nightly, §2.3). Before: 2026-12-01 (#1799: `tools` (Anvil), `office` (Ledger) and `spiritual` (Lotus) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `crafts` (Palette), `gifts` (Ribbon) and `hobbies` (Curio) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `sports` (Pulse), `auto` (Torque) and `books` (Folio) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `toys` (Romp), `pets` (Wag) and `cameras` (Shutter) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `garden` (Grove), `beverages` (Brew) and `kids` (Pebble) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `wellness` (Vital), `furniture` (Oak) and `kitchen` (Hearth) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `general` (Corner), `accessories` (Clasp) and `perfumes` (Essence) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: `footwear` (Stride), `bags` (Carry) and `watches` (Dial) category themes, each its category's template, §2.3). Before: 2026-12-01 (#1799: every category theme's own `logo.png` and `favicon.png` for its demo; no collections row under the header, §2.3). Before: 2026-12-01 (#1802: every starting theme's Your addresses has "Save address as" and shows each address's label, §2.3). Before: 2026-11-30 (#1801: a saved address's `label` in `useAccount`, kept by an edit that leaves it out, §2.1). Before: 2026-11-30 (#1764: a product page’s breadcrumb follows the listing the shopper came from, §8). Before: 2026-11-29 (#1769: `OptionPicker`, `FaqList`, `TextBlocks`, `useCollectionProducts`, `useMenuGroups` and `SearchField`'s own way to the Search page in core, §2.1, §2.3). Before: 2026-11-27 (#1769: Classic and Market deleted and "Start from scratch" retired, with what only Classic had in every starting theme, §2.3). Before: 2026-11-26 (#1731: a password `TextField` shows an eye button when given `showLabel` and `hideLabel`, §2.1). Before: 2026-11-25 (#1679: the order summary lists delivery above the offers, §2.1). Before: 2026-11-24 (#1695: core 3.0.0 carries #1570's and #1566's codemods and #1615's upgrade note, §7.1). Before: 2026-11-24 (#1691: `useOrder` gives the order's address and courier parcels, §2.1). Before: 2026-11-23 (#713: the cart page holds a screen in every state, so a visitor with no cart sees nothing move, §2.3). Before: 2026-11-20 (#1584: the checkout's delivery phone is required, here and in the Shop API, §2.1). Before: 2026-11-20 (#1646: `tag` is a template’s category in the gallery’s filter, §2.3). Before: 2026-11-20 (#1641: a cart line with answers changes quantity and is removed; `setQuantity` and `remove` take the line's id, §2.1). Before: 2026-11-19 (#1570: Account › Orders and the Blog load on scroll like the product grids, and the 3.0.0 upgrade note brings all three to existing stores, §2.1, §7.1). Before: 2026-11-19 (#1615: the address form's map opens with the form, with a search box, §2.1). Before: 2026-11-19 (#1572: the customisation modal adds no "None" to an optional pick-one question; a Clear button after a pick, §3.5). Before: 2026-11-19 (#1606: core 2.0.0 carries the skeleton codemods, §2.1 "Loading"). Before: 2026-11-18 (#1598: the starting themes draw their loading states as skeletons, and core 2.0.1 brings them to existing stores, §2.1 "Loading"). Before: 2026-11-18 (#1490: `useSignIn`'s `waysKnown`, so the sign-in pages draw their form once, §3). Before: 2026-11-18 (#1563: Google's font hosts are in a store's CSP only when its theme lists a family, §3.4, §3.5). Before: 2026-11-17 (#1537: a template's own images reach the store's repo and come with Change template, §3.4 "Images"; the category themes, §2.3). Before: 2026-11-17 (#1481: the header menu keeps its fixed links, and `useMenu` keeps the menu a page was built with, §3, §7.1). Before: 2026-11-16 (the store summary carries the store category, §6.2). Before: 2026-11-13 (a sample site measured, its pictures copied into Assets, §6.2). Before: 2026-11-13 (the design rules relaxed: words in code with claims still checked, any property may animate, more elements, `lucide-react` icons, Google Fonts by `--google-fonts`, budgets 200 KB JS and 120 KB CSS, §3.4, §3.5, §9). Before: 2026-11-12 (#1404: `useAccount` adds or changes the mobile number, §2.1). Before: 2026-11-12 (#1443: the age confirmation at Review, a sealed part, §2.1, §3.5). Before: 2026-11-12 (the sample site in up to 4 slices, and a whole-shop redesign like it answered with a plan, §6.2). Before: 2026-11-11 (#1359: Buy now no longer adds a version the cart already holds, §2.1). Before: 2026-11-11 (#1416: the upgrade bot's commit refreshes a store repo's template files from its new core, §2.2, §7, §7.1). Before: 2026-11-11 (#1415: a live push's images are copied into Storefront › Assets, §3.4). Before: 2026-11-11 (#1414: a clone's `next dev` maps a CSS Module's `url()` asset id and `url(media/…)`, §3.4). Before: 2026-11-11 (#1405: a theme's own images in `src/theme/media/`, `ThemeImage`, §2.1, §3.4). Before: 2026-11-10 (#1326: the product page's size chart, `<SizeChart>`, §2.1). Before: 2026-11-10 (#1395: the page weight budget is 1,200 KB until #1396, §9). Before: 2026-11-10 (#1391: `<PriceRange>` loads in its own chunk, §2.1). Before: 2026-11-10 (#1372: the customisation modal built, `<LineAnswers>` and `<EditAnswers>`, §3.5). Before: 2026-11-10 (#1385: a listing's price range, `<PriceRange>` and `useLoadOnScroll`, §2.1). Before: 2026-11-09 (#1367, proposed: the customisation modal, a sealed component, and Edit on a customised cart line, §2.1, §3.2, §3.5). Before: 2026-11-06 (#1310: `useCheckout`'s `canKeepAddress` and `saveAddress(address, keep)`, §2.1). Before: 2026-11-05 (#1296: `navigate()` keeps a `#fragment` out of the path and scrolls to it, §2.1). Before: 2026-11-05 (#1216: `<RichText>` and `platform/text` show a product's description, a plain core component rather than a sealed one, §2.1, §3.4). Before: 2026-11-05 (#1244: a product's picture is its own photo, the validator's `jsx/product-image`, §3.4; `store_photos`, §6.2). Before: 2026-11-05 (#1245: themes may animate scroll, layout, colour, shadow, clip-path and masks; `animate` only on the component's own element; core keeps reduced motion for motion and CSS, §2.1, §3.4). Before: 2026-11-05 (#1240: the fast gate warm per slot, each streamed file pre-checked, and the CSS-only and class-only lanes, §6.2). Before: 2026-11-05 (#1243: questions or a plan instead of edits for a vague request, and a build's page as a change, §6.2). Before: 2026-11-05 (#1239: the baseline theme on Tailwind class constants, classic and market on CSS Modules, §2.3). Before: 2026-11-05 (#1241: the studio's size, stops and placement decided, §6.2 and the open questions). Before: 2026-11-05 (#1238: the answer is edits, an edit that does not apply is a repair, and the prompt is ordered for the cache, §6.2). Before: 2026-11-05 (#1239: themes styled with Tailwind v4, the validator's class rules and `theme.css`, §2.2, §3.4, §7). Before: 2026-11-04 (#1242: `useProducts` best-selling and `useOffers`, recorded into the snapshot, §2.1, §4.2; the studio's store summary and read-only lookups, §6.2). Before: 2026-11-04 (#1214: `useWishlist` and the optional `accountWishlist` route, §2.1, §3.1). Before: 2026-11-04 (#1212: five starting themes deleted, Classic first; Market follows on #1769, §2.3). Before: 2026-11-03 (the Classic starting theme, §2.3). Before: 2026-11-03 (#1186: `useOrders` lists the guest orders a sign-in linked, §2.1). Before: 2026-11-02 (#1184: the live build's head carries every Open Graph and Twitter tag, hreflang, and WebSite, ItemList and BreadcrumbList data; the sitemap a post's date and a product's photos, §8). Before: 2026-11-02 (#1173: `useSignIn` counts the shop as email only until its sign-in options answer, §2.1). Before: 2026-11-01 (#1147: `PhoneField`, a country code dropdown beside the number, §2.1). Before: 2026-11-01 (#1145: the delivery step waits for the delivery address, §2.1). Before: 2026-11-01 (a listing keeps its facets while a new filter or sort loads, §2.1). Before: 2026-11-01 (`<StoreLogo>` and the store's favicon in the head, §2.1, §3.4, §8). Before: 2026-11-01 (#1105: a live page's pictures come from the asset host, and checkout's calls, §2.1). Before: 2026-10-31 (#1083: a repair sees its last answer's files, §6.2). Before: 2026-10-31 (#1082: the guard accepts a `t()` key from a written list and colour transitions, §3.4). Before: 2026-10-31 (#1070: search suggestions on `SearchField`, §2.1). Before: 2026-10-31 (#1011: live catalogue pages prerendered from the Shop API's recorded answers, §2.1, §4.2). Before: 2026-10-30 (`<MerchantImage>` in core 0.3.0, §2.1, §3.4). Before: 2026-10-28 (#974: `pnpm check` runs the validator in a store repo, §2.2, §3.4). Before: 2026-10-27 (#859: the order page shows an own-delivery order's delivery, `<Link>` takes `tel:` numbers, §2.1, §3.4). Before: 2026-10-27 (a store repo runs locally once cloned: its `.npmrc` and generated `.env.development`, §2.2). Before: 2026-10-27 (#928: the checkout controller applies a store's sole delivery option and omits the delivery step; §2.1). Before: 2026-10-21 (#814: "Pin on map" in `AddressFields`, in a frame on the hooks host (§2.1), which the checkout and account pages may frame (§3.5)). Before: 2026-10-21 (#813: the account's list of orders, `useOrders` and baseline's Orders). Before: 2026-10-18 (#790: the one secret a store repo reads is the org's `GHCR_PULL_TOKEN`, for the build image's pull). Before: 2026-10-09 (with Gaurav: public store repos built by GitHub Actions, files in R2
served by one edge Worker, previews on `webpreview.store` (since moved), drafts private until their publish is live; the
infrastructure moved to LIVE-SHOP, PREVIEW and AI-STUDIO); 2026-10-10 (#480: the validator's rules as built); 2026-10-11 (#481: the sealed components as built); 2026-10-11 (#486: the starting themes as built); 2026-10-12 (#485: the upgrade notes and codemods, §7.1); 2026-10-12 (#307: the browse behaviour as built); 2026-10-13 (#313 parts 1–3: the cart and the checkout controller as built); 2026-10-15 (with Gaurav: live `{slug}.my-store.one`, preview `{slug}-preview.my-store.one`, §4; built on #744).

---

## 1. Decisions

| Decision | Rejected | Why |
|---|---|---|
| **Internal, fully automated.** Merchants never see this template, its repos or any code. | A public starter merchants' developers fork (as open-source commerce starters are) | The merchant is non-technical. The split between core and theme exists so the AI can produce a completely different design for every store without being able to break commerce. Merchants who want their own frontend use the Shop API directly (PLATFORM-PROMPT §5.5), not this template. |
| **Commerce behaviour ships as a versioned package, `@shopevy/storefront-core`.** | A `core/` folder inside each repo, guarded by a CI path check (SAAS-PLAN §2) | The AI physically cannot edit a dependency. A fleet upgrade is a version bump rather than a merge into 1,000 diverged folders. The file allowlist (§3.4) stays as a second line for the few locked files in the repo. |
| **The AI writes theme code: full freedom over look and front-end behaviour, none over commerce** (decided 2026-10-08 with Gaurav on #470, "Plan A"). It may write any page, component, layout, style, animation or interaction (a pasted image matched, a page featuring one product, a card anywhere, zoom, infinite scroll, a quiz), on every page **checkout included**, using core's hooks and sealed components (§2.1). | The AI editing a fixed site-data schema (`site.json`: theme tokens and 12 sections of 8 types; decided earlier the same day, reversed); a design tree; sandboxed or inline HTML blocks (plans B, B+) | Merchants want what they see in tools like Lovable: anything they can describe or show. Every schema caps that. What breaks a store is logic, never layout, so logic stays in core and the engine, and the AI's code is fenced by walls that don't depend on the AI behaving (§3). |
| **Safety by walls, not by trust**: a file allowlist, a type-aware code validator with allowlisted imports and APIs, sealed components in a closed Shadow DOM, CSP and Trusted Types in the browser, and the engine computing every amount (§3.3–§3.5) | Lint rules on AI code as the only guard; reviewing AI output | Each danger meets three independent walls: the code can't express it, a gate rejects it, the browser or engine contains it. A bad outcome needs all three to fail, and money is safe even then. |
| **Every AI change runs in its store's own sandbox** (decided 2026-10-08 on #470): **Cloudflare Containers**, one container per store with a studio open, held by one Durable Object per store that runs one change at a time (§6.1, [AI-STUDIO.md](AI-STUDIO.md)) | GitHub Actions (decided 2026-10-05 on #284; 30–90 s per change); a third-party sandbox | Seconds per change, no new vendor, next to R2 and the Worker. Merchants never share a machine, and the store's Durable Object makes two tabs safe. |
| **Every accepted change is a commit; undo is a revert.** The commits stay in the store's private draft; once a publish is live, its tree reaches the public repo as one squashed commit with a platform-written message (decided 2026-10-09 with Gaurav, [AI-STUDIO.md](AI-STUDIO.md) §1) | Draft rows of site data; a commit to the repo per change (2026-10-08, replaced) | The repo is the history; "Undo this change" and bisecting a broken publish both work on commits. The repos are public, so drafts must not be pushed before the merchant publishes. |
| **Nothing reaches live that hasn't passed its safety checks** (§4.2; budgets, no-JS, crawl and a look that may change are suggestions only, decided on #806): a deterministic build in a frozen image, a full gate, then an atomic deploy, post-deploy checks and automatic rollback; repairs and bisecting before refusing | Building on publish and hoping | The exact files tested are the files deployed. A failure leaves the live site as it was; most failures repair themselves. |
| **A store starts from a template** (decided 2026-10-08): the category themes (#1537), each a complete starting theme in this repo, after a required brand step; Classic and Market were deleted and "Start from scratch" retired on #1769, the five others deleted on #1212 | The AI proposing three directions (decided 2026-10-05, replaced) | The merchant sees finished looks with their own products before typing a word. |
| **Two render modes from one codebase.** **Preview** is a client-rendered build on the store's preview host, `{slug}-preview.my-store.one` ([PREVIEW.md](PREVIEW.md)), with no SSR or SSG. **Live** is a static site (SSG) on the customer's domain. | One mode for both | The preview builds in seconds and shows catalogue changes at once; the live site must be fast, cheap to host, crawlable and immune to API load spikes. §4 covers both. |
| **The engine computes; the storefront displays.** Every price, tax, discount, shipping cost, stock level and total comes from the Shop API. | Any client-side commerce calculation | This is what lets the AI change the storefront freely: nothing a theme does can assert a price or skip a rule (PLATFORM-PROMPT §5.5). |
| **Fast and findable by construction**: core owns the `<head>`, structured data, sitemap, redirects, images, fonts and script loading; theme components are server-only unless they are interactive islands; budgets are gates (§8, §9) that refuse only on the safety checks: a missed budget, an empty heading without JavaScript or a broken link is shown as a suggestion and the version still goes live (#806) | Asking the AI to be careful | Speed and SEO are the storefront's job; a slow or unindexable design is reported to the merchant, a broken one is refused. |
| **Hosted on Cloudflare**: each build's files in R2, served for every store by one edge Worker; built by a locked GitHub Actions workflow in each store's public repo, inside the build image for its core version, a private ghcr package the runner logs in to pull (#790) (decided 2026-10-09 with Gaurav, [LIVE-SHOP.md](LIVE-SHOP.md) §1) | A Pages project per store (decided 2026-10-05 on #284, replaced: 100 projects per account); builds in Cloudflare Containers (2026-10-08, replaced); S3 + CloudFront (the reference's deploy) | No per-store hosting limit, going back is a pointer move, and builds cost nothing on public repos. Custom domains through Cloudflare for SaaS. |

---

## 2. The pieces

```
┌──────────────────────── store repo (one per store, generated) ─────────────────────────┐
│  src/theme/**          AI-WRITTEN: pages, components, Tailwind classes, CSS Modules    │
│  content/{locale}/*.json  AI-WRITTEN (the merchant may edit): every word shoppers see  │
│  routes.json           AI-WRITTEN: which theme page skins each core route; custom pages│
│  src/app/**            LOCKED: the skeleton's; route shims generated at build          │
│  store.config.ts       LOCKED, generated with the repo (store key, Shop API path)      │
│  package.json          LOCKED: core pinned exactly; the dependency allowlist           │
└──────────────────────────────────┬─────────────────────────────────────────────────────┘
                                   │ depends on (exact version)
                    ┌──────────────▼───────────────┐
                    │  @shopevy/storefront-core │  GitHub Packages, semver; hooks,
                    │  incl. ./guard (the validator│  sealed components, contracts, the
                    │  and gates) and ./testing    │  validator and the gate suites
                    └──────────────┬───────────────┘
                                   │ GraphQL, public store key
                    ┌──────────────▼───────────────┐
                    │  Shop API (DF engine)        │
                    └──────────────────────────────┘
```

AI changes run in the platform's sandbox image (`apps/sandbox`, [AI-STUDIO.md](AI-STUDIO.md)),
which has core and the allowed libraries preinstalled for each core version. Builds run in the
store repo's one locked workflow, inside the same image published on `ghcr.io`
([LIVE-SHOP.md](LIVE-SHOP.md) §4). The store repo holds no secret of its own and needs no package access: the build's `pull` step logs in with the org's `GHCR_PULL_TOKEN` (#790).

### 2.1 `@shopevy/storefront-core`

Everything a store must behave identically on. Organised as feature modules, as the reference
is (`account`, `authentication`, `cart`, `checkout`, `collections`, `currency`, `orders`,
`pricing`, `products`, `search`), plus the platform layers:

| Module | Provides |
|---|---|
| `platform/api` | The Shop API client (PLATFORM-PROMPT §5.5): operations whose answers are decoded with zod schemas written from `apps/api/schema/shop.graphql`, as the SPAs do (decided on #304, in place of gql.tada), the store key header, the shopper session and cart tokens, language, currency and market headers, error mapping. No other module performs network calls. |
| `platform/store` | Store resolution from `store.config.ts`, store settings from the Shop API (name, locales, currencies, policies, legal and compliance info, brand "Powered by" rule), **the brand and the home page's search and sharing** (logo, tagline, social links, public contact, title, description, share image: SAAS §9.2), and the store's state (live, past due, suspended) for degraded mode. A theme reads all of it through `useStorefront()` and never copies it into its own files (decided 2026-10-08 on #470). |
| `platform/render` | The render-mode adapter (§4): one interface for data loading that resolves at build time in live mode and at run time in preview mode. |
| `platform/i18n` | Locale routing, message catalogues for core strings, `t()` over the theme's `content/{locale}/*.json`, `Intl` formatting, RTL direction. Core messages can be restyled, never removed. |
| `platform/seo` | The whole `<head>` (§8): title, description, the store's favicon, canonical URLs, hreflang, Open Graph, structured data (Product, Offer, BreadcrumbList, ItemList, Organization, WebSite, Article), sitemap and robots, noindex in preview. |
| `platform/text` | Reads a product's description (the engine's small HTML subset, #1216) into a tree, and as plain text for the `<head>` and structured data. Pure logic: `<RichText>` in `products/` draws it. |
| `platform/analytics` | Commerce events (view item, add to cart, begin checkout, purchase), consent-aware, provider adapters: **GA4, Meta Pixel and Google Tag Manager**, loaded only after consent and after the page loads (decided 2026-10-05 on #337); Google Tag Manager needs both analytics and marketing consent, because a container may hold any tag (decided on #304); a withdrawal reaches each provider's own script (Google Consent Mode, Meta's consent call); and **real-user Core Web Vitals**, also only after consent (decided 2026-10-08 on #470, §9). |
| `platform/consent` | Cookie and tracking consent (asked everywhere until the shopper chooses, but only once a tracker (an analytics provider or Core Web Vitals) has started on the page: a store with none shows neither the banner nor Cookie settings), and a **Cookie settings** button that reopens it with the saved choice, so consent is as easy to withdraw as to give; providers stop receiving events the moment it is withdrawn. The market a shopper picks (`df-market`, §3.1) isn't behind it: it is written only when they pick one, holds only that market's path, and tracks nothing. |
| `platform/media` | `<Image>` (the sizes a publish stored, else Cloudflare image resizing in AVIF/WebP, else the original; `srcset` and `sizes`, width and height always set, lazy unless core chose it as the page's main image), `<StoreLogo>` (the store's logo, or its name while it has none; loaded at once and never resized, sized by the theme's CSS), `<MerchantImage>` (a picture the merchant chose in Storefront › Assets, named by its asset id from the theme's content and fetched by core through the Shop API's `shopAsset(id)`; draws through `<Image>`, nothing for an id that isn't the store's), `<Video>` (poster required, `preload="none"` on phones, paused off-screen and under reduced motion, a size cap) and the font loader (allowlisted, self-hosted, subset `woff2`, metric-matched fallbacks). |
| `platform/browser` | The only browser access a theme gets: `useInView`, `useScrollProgress`, `usePointer`, `useMediaQuery`, `useReducedMotion`, `navigate()`, `<Link>` (internal routes, the store's listed external links and, since #859, `tel:` and a dialable number; prefetch by Speculation Rules). **Reduced motion is core's, not the theme's** (#1245): the `motion` a theme imports is core's `./motion` (motion itself, served by the bundle under `motion` and `motion/react`), which ends every motion animation at once while the shopper asks for less motion (motion's global `skipAnimations`), holds `useScroll`'s values still (progress at its end, where a reveal shows) and lets `useSpring` follow its source at once; and every theme stylesheet starts with core's `reducedMotionCss`, a first layer that ends each CSS animation, scroll timeline and transition at its last frame, so no theme's `!important` outranks it. |
| `cart` | The active order as the only cart state (the reference's rule), add, remove, adjust, apply and remove codes, buy now, optimistic UI with server reconciliation. |
| `checkout` | The checkout controller: contact → shipping address → delivery → payment → review, with the engine deciding what each step needs, and express wallets where the provider offers them. The delivery step waits for the delivery address, since the options are quoted for it. When a store offers exactly one delivery option the controller applies it for the shopper and omits the delivery step, which returns only if that apply fails; with several the shopper chooses, and with none the step explains why it can't be delivered. Payment adapters (Stripe, Razorpay, Cashfree first), each loading its own provider SDK; asynchronous settlement with a "payment processing" state (the reference's `PaymentProcessingBanner` pattern). The theme skins its slots; an error in the theme's checkout switches that shopper to the baseline checkout. AI storefronts check out in the theme; own storefronts hand off to the engine's hosted checkout by default (decided 2026-10-05 on #337). |
| `products`, `collections`, `search` | Hooks for product detail (versions, options, selection rules, live price and stock), collection listings with `fetchMore`, search with filters (OR within a filter, AND across filters), sorting and pagination as URL state. |
| `account`, `authentication`, `orders` | Sign-up, verification, sign-in, password reset, profile, addresses, order history, order detail and tracking. |
| `pricing` | `Money`, `Stock`, `Rating` and `Badge` as **opaque branded types** only core's hooks return; the price display: currency always explicit (the reference's silent `USD` default is banned), tax label per region ("incl. VAT", "+ tax"), compare-at price only as the engine returns it, crossed out on its own (no "Was" before it, #1357). |
| `ui/headless` | Unstyled, accessible behaviour components the theme skins: variant picker (`OptionPicker`: a value out of stock with the other choices made is announced and focusable but can't be chosen, #1360), `FaqList` and `TextBlocks` (an FAQ and a policy from a theme's content text), quantity stepper, cart drawer state, address form (country-aware fields), payment element host, facet filter, pagination, locale and currency pickers, search overlay. |
| `sealed` | The **sealed components** (§3.5): the price with its tax label, the payment element, legal and compliance notices, the consent banner, the preview banner, the brand's "Powered by" line, breadcrumbs, the order summary at review, the customisation modal (#1367) and the age confirmation (#1443). |
| `contracts` | The TypeScript interfaces and route manifest the theme must satisfy (§3), and `routes.json`'s schema. |
| `guard` | The **validator** (§3.4) and the **gate suites** (§4.2) the sandbox runs, exported as `./guard`. |
| `testing` | The contract checks, exported as `./testing`. |

**Cancelling and returns on the storefront** (proposed on #285, *approved as built on #2166 by Kshitij, 2026-12-29*): a shopper,
guests included, may cancel an **unpaid** order until it ships; a paid one is the store's to cancel and refund. They may ask
for a return until the **store's returns window** closes, counted from delivery, or from shipping when no delivery is
recorded. The window is the store's own policy, read by `platform/store` with the other policies, never the theme's.
Not applied yet: a product's own rule over the store's (CATALOG-DESIGN S8), which is free text today, and a market's legal
floor, which no document gives yet (api/AGENTS.md §5). Downloads keep the store's limits the same way (times and days per
order). The prototype draws both (`designs/DF Storefront Prototype`: 14 days in the India sample,
30 in the US one); the events are logged as LOGGING §2 lists.

**Core exposes behaviour through three shapes, and the theme owns every pixel:**
1. **Hooks** (`useCart()`, `useProduct()`, `useCheckout()`, `useStorefront()`, …) return data,
   state and actions.
2. **Headless components** with render props or slots render nothing visual of their own.
3. **Sealed components** render something that must exist and be seen: the theme places and
   styles them through tokens and `::part`, and can't omit, cover, replace or reword them.

*The browse behaviour as built on #307* *(decided there)*:
- **The browse hooks** in `./theme`: `useProduct`, `useCollection`, `useCollections`, `useSearch`, `useProducts` and
  `useListing` (`products`, `collections`, `search`), `useCollectionProducts` (a collection card's first products, #1769), and `useMenu`, the merchant's menu (Catalogue › Menu), with `useMenuGroups` (its items that have children). `SearchField` goes to the Search page itself when a theme gives it no `onSearch` (#1769). *Decided on #1481:*
  `useMenu` keeps the menu a live page was built with and never asks the Shop API for another (`useShopData`'s `keepBuilt`),
  so a header shows one menu from its first paint and on every reload, and a menu change reaches the live site with the next
  publish (SAAS §9.1); the preview and the studio load the current menu. The starting themes' header always draws **Home**,
  **Shop all**, the merchant's items (every collection while there are none), **About** and **Contact** (Baseline has no
  Home link, and Market draws no merchant menu); an upgrade brings a store made before it the same header through its
  codemods (§7.1).
- **Best sellers and offers, live** *(core 0.10.0, #1242)*: `useProducts({ sort: 'best-selling' })` lists the store's
  best sellers, units sold over the last 90 days as the platform ranks them hourly (the Shop API's `BEST_SELLING`); a
  listing's own sorts (`SortKey`, the address's `sort`) are unchanged. `useOffers()` answers the store's **automatic**
  offers on now (`name`, `description`, `endsAt`, `appliesTo`: `products`, `order` or `shipping`, and the products and
  collections a product offer names, each with its `href`), never a discount code; each leaves the list when its
  `endsAt` passes, with no reload, so a theme's sale banner appears and goes with a real offer. A theme never writes a
  product, price, rating or offer into its own code or content (§3.4): it shows these hooks' answers.
- **The browser side** in `./theme`: `useLocation`, `navigate`, `useMediaQuery`, `useReducedMotion`, `useInView`,
  `useScrollProgress` and `usePointer` (`platform/browser`); `<Image>` and `<Video>` (`platform/media`); `useHead`
  (`platform/seo`); and the headless `Checkbox`, `Select` and `SearchField` (`ui/headless`).
- **Search suggestions** *(core 0.5.0, #1070)*: `<SearchField suggest={n}>` lists up to 4 matching products under the
  box once typing pauses (250 ms, from the first letter; `search/suggest.ts`, the search page's own `products(search:)`),
  each with its picture, name and sealed price, linked to the product, then "See all results"; with none, core's "No
  products match". Core renders it as a combobox (`<ul role="listbox">`, a `<p role="status">`) inside the theme's form,
  which styles it through the form's class; a failed lookup hides the list and never stops the search. The header's is a
  starting theme's only search box: on the Search page an empty `value` shows the searched words, and the 5.0.0 codemods
  take the page's own box out of an older store whose header has one (§7.1).
- **Loading, in both render modes**: a hook renders its loading state in the static build and in the browser's first
  render alike, so hydration matches, then asks the Shop API (`platform/render`'s `useShopData`). A question is asked once
  per page however many components ask it, and only the latest question's answer is kept. *Since #1011* a live page
  built from a catalogue snapshot (§4.2) starts from the answers it was built with (`PrefilledProvider`): it renders
  them in the static HTML and at hydration, then asks the Shop API again and shows the newer answer, keeping the built
  one if that fails. *Since #1578* `PrefilledProvider` draws a thin loading bar at the top of the page while any of those
  answers is being asked again (not the menu, which keeps its built answer, #1481): the page is `aria-busy` and the bar is
  named "Checking for updates", it stops animating under reduced motion, and it goes away when the newer answers arrive or
  a check fails, so a change since the last Publish no longer appears without warning. It is in no built HTML, so hydration
  matches, and core draws it, so every theme has it. The preview and the studio get no answers, so no bar, and load as before. *Since #1598* the starting themes
  (all but Market) draw that state as a skeleton in the page's own layout, a band of the page colour sweeping across it (none under reduced motion), its loading words kept for screen readers; core's
  2.0.0 codemods bring it to a store still holding the shipped markup (§7.1).
- **The address is the state**: `filter` (each chosen facet value's id, repeated), `price` (`min-max-CUR` in that currency's minor units, either end
  empty, and none in another currency; the Shop API's `minPrice` and `maxPrice`), `sort` (`featured`, `newest`,
  `price-low`, `price-high`, `name`), `after` or `before` (the page's cursor) and `q` (search words, at most 200
  characters). A new filter or sort goes back to the first page; the canonical link keeps only the cursor. While that
  page loads, the listing keeps the facets it last had for the same collection or search, so a theme's filters stay on
  screen and only the products reload. 24 products a
  page, and `fetchMore` appends the next in place; `useLoadOnScroll` calls it as an element after the grid comes within about one screen (800 px) of the screen,
  so the next page is usually there before the shopper reaches the end, and stops at a page that failed until the theme's retry. Any list with a `fetchMore`-like function
  can use it: `{ fetchMore, hasMore, loadingMore, moreFailed }` is all it reads (#1570, the Orders and the Blog below). The starting themes load on scroll only, with no "Load more" button;
  keyboard users scroll with the arrow keys, Page Down or Space (decided 2026-11-10, Kshitij, #1385). `priceBounds` gives a price filter its ends, kept like the facets while
  a new choice loads, and `<PriceRange>` (`ui/headless`) draws it, from its own chunk, fetched by the first page that shows it
  (`import()`, #1391), so no other page pays for it in its budget (§9): built HTML has no slider until it loads, which the
  no-JS check doesn't ask for since filtering needs JavaScript, and a chunk that fails to arrive leaves the filter out. Search, a missing collection and a missing product are `noindex`.
- **A product's size chart** (#1326, core minor): `useProduct().product.sizeChart` is the chart the merchant saved on the product
  (CATALOG-DESIGN §R6, R12) as the Shop API's `sizeChart` gives it: its name, its `unit` (`cm` or `in`), the measurements and a row
  of values per size; null for a product with none, or one with no sizes or no measurements to show. `<SizeChart chart={…}>`
  (`ui/headless`) draws a "Size chart" link and, once chosen, the table in a modal `<dialog>` (`showModal()`: top layer, focus
  trapped, Escape closes, focus returns to the link, a click on the backdrop closes). Core draws and styles the `<dialog>` since a
  theme may write none and style no `::backdrop` (§3.4): the theme gives only the link a `className`, and the modal takes its look
  from the shared `--df-sealed-font`, `-color`, `-muted`, `-surface`, `-radius` and `-backdrop` the theme already sets. Its code and styles are
  in their own chunk, fetched on the first click (`import()`, as `<PriceRange>`), so no page pays for it in its budget (§9); only
  the link is in built HTML. Its words are core's (`sizeChart.*`); the unit shows as "Measurements are in centimetres/inches" and
  nothing for another value. The starting themes place it under the options. The window has a **cm | in** switch (#1571) that opens in the
  chart's saved `unit`: lengths and ranges convert × or ÷ 2.54, a weight column (a name that says weight, kg or lb) kg ↔ lb × or ÷ 2.2046 with
  its name following, each rounded to one decimal, from the saved numbers so switching back is exact; sizes, size systems and words stay as typed,
  and the unit line follows. The portal's `inUnit` is the same rule. Not built: fit notes, how to measure and model info (CATALOG-DESIGN R12), which the Shop API already returns.
- **A product's A+ content** (#1351, core minor): `useProduct().product.story` holds the modules the merchant published, in
  their order, as the Shop API's `story` gives them (CATALOG-DESIGN A+ content), and `storyTemplate`. Core decodes each with zod:
  a kind it doesn't know, or a module with nothing to show (a banner with no picture, a comparison of fewer than two products), is left out,
  so the list is empty for a product with none. `<ProductStory product={…} versionId={…} classes={…}>` (`ui/headless`) draws the
  "More about this product" section for every kind: banner, image and text, features, comparison, gallery, in the box, specifications
  and FAQ (the product's own specifications and questions, so the chosen version's too), brand story and video. Headings run
  in order (module titles are `h2`, their items `h3`), photos are core's `<Image>` with the merchant's alt text, an FAQ question is a
  button that tells `aria-expanded`, and an uploaded video has controls, no autoplay and loads nothing until played; a video hosted
  elsewhere is a link over `https`, never an embed. Core makes no network call and loads no third-party script for it. The theme gives
  the section and each part a class (`classes`) and may style a module by its `data-kind` (and `data-side` on image and text); the
  section is in built HTML and absent when there are no modules. Its words are core's (`story.*`). Every starting theme places it
  (below the details, above "You may also like", as in the storefront prototype; #1769).
- **A version's address** is `/products/{slug}/{version id}/`, canonical to the product's. A partial choice (a colour
  before a size) stays in the page; a complete one replaces the history entry, so Back leaves the product. A product's
  first photo is the page's main picture.
- **`/collections/all/`** lists every product, unless the store has a collection of its own at that address.
- **Legal details**: a product's compliance fields for the shopper's market (its countries, over `ALL`) reach the sealed
  `LegalNotices` with core's titles (fibre, origin, care). The "Powered by" rule and a store's own legal notices per
  market still have no Shop API field, so core keeps taking them as props (`poweredBy`, `notices`).
- **`navigate()`** changes the query in place, in history; another path loads whole, since each live page is its own
  file, unless the caller says the same page shows it (`inPlace`). A `#fragment` stays out of the path (`useLocation().path`
  never holds it), is kept in the address, and the page scrolls to the element with that id; an id nothing has scrolls nowhere (#1296).
- **`<StoreLogo className>`** shows the store's logo from Site settings › Brand, or its name while there is none; a
  theme never draws the logo from `store.logo` itself.
- **`<MerchantImage asset alt ratio>`** (core 0.3.0) takes the id of a file the merchant chose, written as a value in the theme's
  content and read through `t()`; it takes no address, and an id that isn't a file of this store shows nothing.
- **`<ThemeImage src alt ratio>`** (#1405) draws an image the store repo's theme holds in `src/theme/media/` (§3.4
  "Images"), named by its file name, written out (`src="haldi-home.webp"`). Whatever boots or renders the theme hands core
  each image's address through `ThemeMediaProvider` (the sandbox's bundle and static render, the template's `next dev`); a
  name with none shows nothing. It draws through `<Image>`, so it is resized on the live site, and always loads lazily:
  core marks no theme image as the page's main one *(open on #1405)*.
- **`<Image>`** takes only a picture core decoded (`Photo`), with the width over height (`ratio`) that sets its width and
  height; on the live site it asks in turn, moving on when one fails to load (#2041): a catalogue picture's stored size (320,
  640 or 1280 px, LIVE-SHOP §4 step 12), Cloudflare's `/cdn-cgi/image/`, then the original. Merchant and theme
  images have no stored size. Cloudflare bills each size of each picture, so it is asked for three: the stored ones for the
  catalogue, and 640, 1280 and 1920 px for the rest. A preview shows the
  original, as does a clone's `next dev`, which has no Cloudflare in front of it. *Since #1105* a built page names each catalogue picture by its copy on the asset host (LIVE-SHOP §4 step 3),
  and `<Image>` keeps that address while the Shop API's fresh answer names the same file. Only the picture core marks as the page's main one loads eagerly. **`<Video>`** needs a poster, never
  preloads, plays muted only while on screen and never under reduced motion; the size cap is the media library's, not
  the browser's.
- **The head**: core keeps the title, description, the store's favicon (never a page's: `useHead` takes none), canonical, Open Graph and robots in step in the browser, the page's
  over the store's, and `noindex` holds in the preview and the studio. The home page's title, description and share
  image are the store's search and sharing (SAAS §9.2), in the static HTML and in the browser (`storeHead`). JSON-LD is
  only ever in the static HTML: Trusted Types forbid writing a script's text at run time.
- **A closed preview**: on `PREVIEW_CLOSED` from `/shop-api`, core's runtime replaces the page with "This preview has
  closed. Open it again from your link or from the portal." and no store data (PREVIEW §5 step 3).

*The cart as built on #313 (part 1)* *(decided there)*:
- **`useCart()`** in `./theme`: the Shop API's `cart` with its lines (the product's name, address, version, photo, unit
  price, line total, the offers' discount and what stops a line being bought), codes, offers, delivery, tax and totals, and
  `add`, `setQuantity`, `remove`, `applyCode`, `removeCode` and `buyNow`. One cart per page however many components show
  it (the header's count, the cart page), read once in the browser and never in a static build. *Since #1698:*
  `useAvailableOffers()` reads the offers the engine says this cart can use (`{ name, code, saves, savesText }`, at most
  five, read again whenever the cart changes) and `apply(code)` applies one; the starting themes list them in the cart's
  Summary card above the Discount code field. *Since #324:* a gift card
  is added with its recipient (`add` and `buyNow` take `gift`: name, email, an optional message and send-on date), each
  line carries its `gift`, and `applyGiftCard(number)` and `removeGiftCard()` let a gift card pay part of the cart: the
  cart's `giftCard` says what it takes off, what is left on it and its last four digits, and `amountDue` what is left to
  pay, both as the engine answers them. *Since #1641:* `setQuantity` and `remove` take the line's id as a last argument, which a line with answers needs (two lines of one version differ by their answers); called without it, core uses the version's only line when that line has answers, so a theme from before #1641 works.
- **A change shows at once**: a line's new quantity and the count change before the engine answers, the line and the cart
  marked `pending`, their money the last answer's; the answer replaces them, and a refusal takes the change back and keeps
  its code in `error`. Changes go one at a time, in order. No amount is ever worked out in the browser.
- **The tokens**: core keeps the cart token the first add hands out in the browser's storage (a cart lives 30 days) and sends
  it as `X-Shop-Cart`; without a token there is no cart to ask for. An expired cart (`NO_CART`) is forgotten, and an add
  then makes a new one.
- **Buy now** opens checkout with the version in the active cart, since the active order is the only cart: it adds the version, unless the cart already holds it, in which case the line keeps its quantity and nothing is added (#1359). A gift card is added every time.
- **`<OrderSummary>`** is sealed (part `summary`, at least 160×48 px): subtotal, delivery ("Chosen at
  checkout" until chosen, "Free" at zero; at checkout a flat rate that is on shows its price from the first step, else "Next step", #1521), each offer (below delivery, so a saving never shows before the charge it removes, #1679), tax and the total, worded by core; at checkout it lists the lines too, and given
  a placed `order` (the order's page) its lines and what was charged. While a
  change waits for its answer it says "Updating the totals…", since its amounts are still the last answer's.
- **`<CodeField>`** in `ui/headless`: a code's field and its Apply button, the theme's words and the engine's answer
  (`refused` announces a refusal as an error). Reads of the cart and changes to it go one at a time, in order, so a read
  never lands over a newer change's answer.
- **`<AddToCart>` and `<BuyNow>`** (part 2): the buttons a theme words and styles, `useCart`'s `add` and `buyNow` behind them,
  marked `data-df-action` so the checkout smoke test finds them in any theme (§3.2's "add-to-cart that uses `useCart`").
  *Since #324:* `gift` passes a gift card's recipient, and `describedBy` names the words saying why a button is disabled.
- **A product's kind** (#324): `useProduct`'s `kind` is a gift card (its expiry in months), a download (how many downloads
  within how many days), a service (its duration and place) or physical, from the Shop API's `productType`. The sealed
  `OrderSummary` shows a gift card's part, and for a cart "After the gift card" from the engine's `amountDue` (a placed
  order shows the gift card's part only: the Shop API gives no amount due for it, and none is worked out in the browser). `useOrder` gives an order's
  `giftCard`, `downloads` (its link, uses left and until when) and `licenceKeys`, and each line's gift recipient.
- **GST/VAT invoices** (core minor, `.changeset/shopper-gst-invoice.md`): `useOrder`'s `invoice` (`{ number, url }`, null until
  issued moments after the order is confirmed; the url is the Shop API's signed link, good for an hour), which the starting
  themes show as "Download GST/VAT invoice", and the 4.0.0 codemods add to an older store's order view (§7.1). For an India store `useCheckout`'s `businessAllowed` is true and `saveContact`
  takes `business` (`{ name, taxId }`, null to remove it), checked by `gstinOf`; the cart carries `business`, and the
  baseline checkout and starting themes show "Buying for a business? Add GSTIN" on the contact step (DATA-MODEL `order`
  `buyer_*`, `order_document`).

*The checkout as built on #313 (part 3)* *(decided there)*:
- **`useCheckout()`** in `./theme`: the steps contact → delivery address → delivery → payment → review, each `done`, `open`
  or `later` by what the engine's cart holds (an email, an address, a delivery option, a way to pay it checked), without the
  address and delivery when nothing is sent (`needsShipping`), and without delivery when the cart offers one option, which
  it applies for the shopper (the step returns only if that apply fails); `edit` opens a finished step again. `saveContact`,
  `saveAddress` (core's checks per country first: what `address.ts` requires, the delivery phone among it since #1584, and the PIN, ZIP or postcode's form; the Shop API refuses a delivery address without a phone too),
  `chooseDelivery`, `choosePayment`, `review` (the Shop API's `checkout`) and `place`. The cart is `useCart`'s, so a change
  anywhere shows everywhere. *Since #1105:* as checkout opens, the ways to pay (`paymentOptions`) are asked alongside the
  cart when the browser holds a cart or a signed-in shopper, and `review` takes its turn among the cart's changes and
  shows the cart its answer holds; only a refused `review` or `place` reads the cart again.
  *Since #1310:* `canKeepAddress` is true for a signed-in shopper, and `saveAddress(address, true)` also saves the
  address to their account (`useAccount`'s, the default when they have none) unless it holds that place already; a refusal
  shows on the account and never holds up checkout. Themes offer it as "Save this address to my account", ticked.
  *Since #2037:* `countries` starts with the countries of the market the shopper is in (the Shop API's `store.marketId`),
  else the primary market's, so the form's Country and phone code start there. *Since #1991:* when a market is "Everywhere
  else", every other country follows, by name in the shopper's language; otherwise only the markets' own are listed. **`<SavedAddressChoice>`** stands in for the
  theme's address form: it shows a signed-in shopper's default saved address (else the first) selected, in core's words, with
  "Use a different address", which opens the form empty. The form shows instead for a guest, for a saved address in a country
  not in `countries`, when the cart already holds another address, and, filled in, when the saved one lacks something
  delivery needs. The 5.0.1 codemods place it in an older store's checkout (§7.1).
- **The age confirmation** (decided 2026-11-12 on #1443): when a product in the cart has "Ask shoppers to confirm their age"
  ticked (CATALOG-DESIGN §3 fact 43), the cart's `needsAgeConfirmation` is true and Review shows the sealed
  `<AgeConfirmation>` (part `age`), a tick box "Before you order: please confirm you're 18 or over." asked once per order. `<PlaceOrder>`
  stays disabled, and `place()` sends nothing, until it is ticked; the order is then placed with `ageConfirmed: true`. The same
  age for every store, with no date of birth or ID. A theme places it above Place order, always: it renders nothing for a cart
  that doesn't need it. A theme that doesn't gets it anyway: `<PlaceOrder>` draws it just above the button when none is on the page. The engine refuses an unconfirmed order
  (`AGE_CONFIRMATION_REQUIRED`) whatever the page does, and the order records when it was confirmed.
- **Placing**: `placeOrder` with the chosen way to pay, or with `gift_card` when a gift card leaves nothing due (#2070). Cash on delivery and a bank transfer go straight to the order's page;
  a card provider's payment is then taken by its **adapter** (`checkout/payments.ts`), which loads its own SDK only then:
  Stripe's Payment Element (Stripe.js through `@stripe/stripe-js`, as #278's console uses it) in the sealed element with
  core's Pay; Razorpay's window; Cashfree's and PhonePe's pages, which send the shopper back; PayPal's buttons in the sealed
  element. A field to correct (Stripe's `validation_error`) keeps the element open with its words; a provider that can't
  take the shopper away fails the attempt. Paid, core asks `confirmPayment` and opens the order's page; declined or closed,
  the payment phase says so and
  `PlaceOrder` asks `payOrder` for another attempt. One order per cart: `place` does nothing while an order is being placed
  or paid, or once it failed with its order, which only `payOrder` goes on with.
- **Where a provider sends the shopper back**, and where Pay leads, is the order's own page, `/order/{id}/` (core's
  `orderConfirmation` route; the Shop API gives Cashfree and PhonePe that address). **`useOrder`** reads it through
  `confirmPayment`, so a card payment still pending is asked about on arrival and again on "Check again": a guest reads
  it with the cart it was placed from, a customer with their session. It says how the order stands (paid, a card still
  confirming, cash on delivery or a bank transfer awaited with the store's details and its pay-by date in the store's
  time zone, refunded, cancelled), and the sealed `<OrderSummary order>` lists its lines and what was charged. It also
  gives `shippingAddress` and `shipments`, each courier parcel with a tracking number (`courier`, `number`, `url`), which
  the starting themes show as "{courier} · tracking {number}" with the number linked (#1691). A captured
  Razorpay or Cashfree payment gives `cardPayment` (`provider`, `transactionId`), which the starting themes
  show under "Payment" as the provider and a "Transaction id" (#1858; null for any other order). A card
  payment that hasn't gone through (declined, or left at the provider) gets **"Try paying again"** (`payAgain`, core's
  `useRepay`): `payOrder` starts a new attempt through the same adapters in the sealed payment element the page places,
  and the order is read again once it is paid, or was meanwhile (`ALREADY_PAID`).
- **Express wallets** are Stripe's Apple Pay and Google Pay inside its Payment Element, asked for (`'auto'`) only on a live
  shop and `'never'` in the preview and the studio frame (PREVIEW §5 step 6).
- **The sealed `<PaymentElement>`** (part `payment`, at least 200×24 px): the preview's test-mode note (Stripe's test card
  with it), a bank transfer's instructions, the provider's own field or buttons, core's Pay, and "Placing your order…",
  "Your payment is being confirmed", or what went wrong in its own words: a closed window, a declined payment, or an
  order the engine didn't place ("Your order wasn't placed and nothing was charged"). In the studio frame it shows only "Checkout works in Open preview",
  no provider loads and nothing is placed. On checkout the payment element and the order summary are required parts
  wherever core gave the page a price.
- **`<PlaceOrder>`**: the theme words and styles it; core places the order, or asks for another attempt after a failed
  payment; marked `data-df-action` for the smoke test.
- **Headless form controls** (`ui/headless/form.tsx`): `Form` and `SubmitButton`, `TextField` (its label, hint and error
  tied to it; a `type="password"` one given `showLabel` and `hideLabel` has an eye button that shows and hides it, laid out by the theme's `revealClassName` and `toggleClassName`, #1731), `PhoneField` (a mobile number as a country code dropdown, starting in the store's or the address's country,
  and the number, handed back as E.164 with no spaces; `checkout/phone.ts` holds the calling codes), `Choices` (radio
  buttons, each option's content the theme's) and `AddressFields` (the country's fields with
  core's labels: PIN code and State in India, ZIP code and State in the US, Postcode in the UK). `AddressFields` starts with the map
  (`ui/headless/pin.tsx`, #814, #1615), an optional point saved with the address as `latitude` and `longitude`:
  the Shop API's `store.mapFrame` shows it, and none hides it. The map is **a frame of its own** on the hooks host
  (`https://<HOOKS_HOST>/maps/<store id>/pin`, the API's `hooks/mapFrame.ts`, which finds that store's key, THIRD-PARTY-ACCESS §2.12): Google
  runs there under that page's CSP, never the store's, and core's `ui/headless/pinFrame.ts` talks to it by `postMessage`,
  checking with zod everything it says (decided 2026-10-21 on #814). It opens with the form, above the fields, with a
  search box that lists matching places (`suggest` and `select`, within the form's country, after a 250 ms pause). It starts at the saved pin, the
  address Google finds, or, for a new address with nothing typed, where the browser says the shopper is (never over a pin or typed address; a refusal is silent; #1615). The pin moves by
  dragging, the arrow keys, a search result or **Use my location** (the browser is asked when it is pressed, and once when a new address opens, as above), its point read out as text, and is saved as soon as it is set. The address Google
  finds there replaces Address, City, State and Postal code and sets the country when the shop sells there, never Name, Phone or Apartment, and nothing from a country the shop doesn't sell to (`fillFromPlace`,
  decided on #1615). If the frame or Google fails to load, the page's CSP refuses the frame (a build published before the shop
  had a map key), or it says nothing in 15 s, it hides
  and the form works as before; on a preview or in the studio frame it asks Google for nothing and says why.
- **The baseline checkout** (`checkout/baseline.tsx`, #313 part 7): core's own `BaselineCheckout`, in core's words and
  look (a stylesheet core adopts, so no theme CSS is needed), with the preview banner, every step, the sealed summary and
  payment element and Place order. The runtime renders the checkout route inside `CheckoutBoundary` with it as the
  baseline; a live checkout page renders afresh in the browser rather than hydrating, since the server's HTML is the
  theme's checkout for a visit without JavaScript.
- **Shiprocket Checkout** (`checkout/fastrr.tsx`; THIRD-PARTY-ACCESS §3.1): `useFastrr()` and `<FastrrButton>`, a plain core
  component, not sealed, which the baseline checkout and the starting themes' cart and checkout place. It shows only when
  the Shop API's `fastrrCheckout` answers, loads Fastrr's script only when pressed and never in the studio frame, and opens
  Fastrr's window with `startFastrrCheckout`'s token. Fastrr then sends the shopper to `/order/{id}/` before its webhook
  has placed the order, so `OrderPage.awaitingOrder` asks again every 2.5 s for up to 90 s on a page reached from Fastrr
  (its `oid` parameter, or the marker set as it opened) before saying the order is missing.
- **A preview checks out as a guest**: core's runtime sends no session token on the preview host or in the studio frame
  (`guestShopState`), only the cart's.
- **Signing in** (`account/account.ts`, #313 part 6): **`useSignIn`** signs a shopper in by email and password (`signIn`) or
  by a code (`requestSignInCode`, then `verifySignInCode`) by email or text, as the shop's `signInOptions` allow; the same
  code with a name and a password creates an account, and with a password alone sets a new one. Core checks the email,
  number, 6-digit code and a password of at least 10 characters first, keeps the session token (for the visit only
  without "Keep me signed in") and goes on to `?next=` when it is a page of this shop, else `/account/`. On a preview or
  in the studio frame it asks nothing and answers `NOT_IN_PREVIEW`. Until the shop's `signInOptions` answers, `waysKnown` is
  false and a theme draws its heading and a skeleton, then the form once, from the setting, so no field changes in front of
  the shopper *(decided on #1490; the skeleton on #2028)*. Under a market's own path, where a page
  renders only once the market's settings answer, core's runtime asks for both together (`preloadSignInOptions`); `ways` stays email only meanwhile, for a theme that doesn't read `waysKnown`, and a
  preview knows both ways at once (#1173). An upgrade adds the check to a store's own sign-in view (§7.1). A store with no
  setting at all signs nobody in (ACCESS §4), which is not changed: every store has a row, from its creation or the backfill.
- **The account**: **`useAccount`** reads the signed-in shopper's details, addresses and the store's countries;
  `rename`, `saveAddress` (core's address checks first; also "make default"; since #1801 an optional `label`, Home, Work or Other with
  a name of up to `addressLabelMax`, 24, which an edit that leaves it out keeps, so `makeDefault` never changes it; each `SavedAddress` has its
  `label` or null), `removeAddress`, each reading the account
  again, the mobile number (#1404: `phoneAllowed` when the shop signs in by mobile, then `sendPhoneCode(to)`, which texts a code
  to the new number, and `confirmPhone(code)`, which saves it once the code is right and reads the account again; `phoneCodeFor`
  is the number a code waits for, `cancelPhone` drops it, a refusal is `error` with `of: 'phone'`, and the account keeps its
  number until then), and `signOut`, which ends the session on the server and here. Without a session, or on a preview, it is
  `signedOut` and asks nothing. An order in the account (`/account/orders/{id}/`) is `useOrder`'s. **`useOrders`** (#813)
  is the account's list: the Shop API's `orderHistory` (at most 50 a page, ui/store/FIRST-RELEASE), the signed-in
  customer's own, with the guest orders a sign-in linked to it (api/ACCESS.md §2.1), newest first, asked 20 at a time with `loadMore`, each `OrderRow` its number, day, item count, payment and total; `empty` with none, and `signedOut`
  without a session (or on a preview, asking nothing), the session forgotten when the Shop API answers `SIGNED_OUT`.
- **The wishlist** (#1214; the Shop API's `wishlist`, `addToWishlist`, `removeFromWishlist` of #1213): **`useWishlist`** answers `has(productId)` for the heart beside Add to cart and, with `cards: true`, the products for the Wishlist page, newest first, each as a listing card with the `versionId` its Add to cart adds: only a product with one version in stock and no gift card to fill in has one, any other is sent to its page to choose, unless the shopper had chosen an option when saving it: `toggle(productId, versionId)` and `chose` keep that version on this device only (`localStorage` `df.wishlist.chosen`, saved once the add went through, forgotten when the shopper is signed out), used while it is in stock. `count` is how many products the list holds, and every mounted `useWishlist` reloads when another changes it, so the header count follows the heart. `toggle` adds or removes at once; signed out it keeps the product in this tab's `sessionStorage` (`df.wishlist.pending`) and goes to `/sign-in/?next=` the page it was on, and the next load signed in adds it once and forgets it. `LIMIT` (100 a shopper) and other refusals show as `error`; a preview does nothing (`NOT_IN_PREVIEW`), and `SIGNED_OUT` forgets the session.

### 2.2 The store repo

Created **when the merchant first picks a template** in Storefront, not at provisioning
(decided 2026-10-08 on #470): an empty **public** repo with an opaque name in the `dripfunnel`
org (decided 2026-10-09, [LIVE-SHOP.md](LIVE-SHOP.md) §3), into which
`apps/api/src/integrations/github` copies `templates/storefront/` with the chosen template's
theme (§2.3) through the GitHub App, then writes the generated `store.config.ts` and pins the
published `@shopevy/storefront-core` version (PLATFORM-PROMPT §5.7, `../ARCHITECTURE.md` §1;
built on #316, SAAS §5 steps 4–8). Someone the org gives write access may push to `main` by hand, and that commit
builds and goes live by itself, unless it changed `.github/**` ([LIVE-SHOP.md](LIVE-SHOP.md) §4, "A push to `main`";
#968). Otherwise each change the AI makes becomes a commit in the
store's private draft once it passes the fast gate (§6.2), and **the platform pushes the published
tree to the repo as one squashed commit once its publish is live** through the GitHub App ([AI-STUDIO.md](AI-STUDIO.md) §6); the
sandbox itself holds no credential (§6.1).

```
src/
  app/                  LOCKED: the skeleton's files. The route shims, one thin file per core
                        route and custom page re-exporting the page routes.json names (the
                        reference's "app files are re-export shims" test, kept), are generated
                        from routes.json at build, never kept in the repo (decided on #316).
  theme/                AI-WRITTEN
    pages/              a page per core route (§3.1) and the store's custom pages
    components/         server components; components/interactive/ for client islands
    styles/             theme.css (the Tailwind tokens, §3.4 "Classes") and *.module.css
content/{locale}/       AI-WRITTEN: every shopper-facing word, one file per page or area
routes.json             AI-WRITTEN: core route → theme page; custom page path → theme page
store.config.ts         LOCKED, generated: the public store key and the Shop API's path
package.json            LOCKED: core pinned exactly; dependencies from the allowlist only; `pnpm check` (§3.4)
postcss.config.mjs, src/app/tailwind.css  LOCKED, from the template: core's PostCSS plugin builds the theme's classes for `next dev` (#1239)
AGENTS.md, CLAUDE.md    LOCKED, from the template: run `pnpm check` before pushing to main (#974)
.npmrc                  LOCKED, from the template: core's registry, no token (a clone's own install)
.env.development        LOCKED, generated: SHOP_API_PROXY, the store's free address a clone's `next dev` proxies /shop-api to
.github/workflows/build.yml  LOCKED, from the template: the only workflow (LIVE-SHOP §4)
```

Choosing another template later replaces `src/theme/**` and `routes.json` with that
template's, after asking whether to **keep the merchant's words** (`content/**` kept) or take
the template's.

*Decided on #1239:* a store's own `next dev` builds the theme's classes with core's PostCSS plugin
(`@shopevy/storefront-core/postcss`), which fills `src/app/tailwind.css` with `themeStylesheet`'s output: the same
classes, checks and pinned Tailwind as the sandbox's bundle (§3.4 "Classes"), never Tailwind's own scanner, which would
build words from comments and CSS that the validator never judged. A class the rules refuse fails the build with its file,
line and rule. A repo made before #1239 had a skeleton with no
Tailwind until its next core upgrade (below), and its theme of CSS Modules builds as before.

*Decided on #1416 (2026-11-11, Kshitij Raj):* **a repo's template files follow its core.** The upgrade bot's commit (§7.1)
writes the skeleton of the core it upgrades to and removes a file that core's template no longer has, so a repo made
before a skeleton change catches up at the next release that reaches it, with no staff action. It writes every LOCKED
file from the template (`src/app/**`, `next.config.ts`, `postcss.config.mjs`, `tsconfig.json`, `eslint.config.js`,
`next-env.d.ts`, `AGENTS.md`, `CLAUDE.md`, `.npmrc` and any other skeleton file) and overwrites a hand edit to one;
never `src/theme/**`, `content/**`, `routes.json`, the generated `store.config.ts` and `.env.development`,
`package.json` beyond core's pin, `.github/**`, or anything in a `.git` or `node_modules` folder (a git hook would run on
the commit). The locked workflow is updated before each build instead, from the current core's template
(#2035, LIVE-SHOP §3 step 4).

Decided on #316:
- **The shims are generated at build, by core, from `routes.json`** (in the build image and the
  studio's fast gate). A publish may push only §3.4's paths (AI-STUDIO §6), so a custom page the AI
  adds could never bring its shim to the repo; and core owns the route map the shims follow.
- **`store.config.ts` holds only what never changes**: the public store key and the Shop API's
  path (`/shop-api`, same origin, LIVE-SHOP §5 step 3). Hostnames, languages and currencies
  change in Settings and reach the build from the Shop API, so a settings change never needs a
  commit.

### 2.3 Templates

The category themes (#1537) and `baseline` live in this repo as complete starting themes,
`templates/storefront/themes/{key}/` (`src/theme/**`, `content/**`, `routes.json`, a
`template.json` with the name, description and demo store) *(path confirmed on #486)*.

*As built on #486* *(decided there)*:
- The gallery lists the offered templates by key, the store category's own first. `baseline` ("Start from scratch", the D1 look)
  is retired (#1769, migration 0424): no longer offered, kept as the theme a store falls back to (§7) and the one the category
  themes are built from. `template.json` is `{ key, name, tag, description, demoStore, coreMinVersion }`, and the
  `storefront_template` rows (DATA-MODEL §7.8) mirror it. `tag` is the template's category in the gallery's filter, so a
  theme for a category that has one already reuses its tag exactly ("Food & grocery").
- *Category themes (#1537):* `fashion` (Thread), `jewelry` (Aurum), `beauty` (Glow), `grocery` (Basket), `home` (Nest)
  and `electronics` (Volt), then `footwear` (Stride), `bags` (Carry), `watches` (Dial), `general` (Corner), `accessories` (Clasp), `perfumes` (Essence), `wellness` (Vital), `furniture` (Oak), `kitchen` (Hearth), `garden` (Grove), `beverages` (Brew), `kids` (Pebble), `toys` (Romp), `pets` (Wag), `cameras` (Shutter), `sports` (Pulse), `auto` (Torque), `books` (Folio), `crafts` (Palette), `gifts` (Ribbon), `hobbies` (Curio), `tools` (Anvil), `office` (Ledger) and `spiritual` (Lotus), each built from baseline and
  styled as it is (Tailwind class constants, below), with its own header, product card, home page and photos in
  `src/theme/media/` (§3.4 "Images"), and its own wordmark and mark there as `logo.png` and `favicon.png`, which its demo store takes
  as its logo and favicon (admin FIRST-RELEASE §11d). Their words make no claim a store may not meet: the story bodies are placeholders.
- *Category templates (#1537):* a store category may name a starting template (`store_category.template_key`, DATA-MODEL §7.2).
  The gallery lists it first (`StorefrontTemplate.forCategory`) and a first site starts from it without the gallery
  (store FIRST-RELEASE, Storefront). Mapped: `fashion_apparel` → `fashion`, `jewelry` → `jewelry`, `beauty_personal_care` →
  `beauty`, `food_grocery` → `grocery`, `home_living` → `home`, `electronics_gadgets` → `electronics` (migration 0409),
  `footwear` → `footwear`, `bags_luggage` → `bags`, `watches` → `watches` (0429),
  `general` → `general`, `fashion_accessories` → `accessories`, `perfumes_fragrances` → `perfumes` (0430),
  `health_wellness` → `wellness`, `furniture` → `furniture`, `kitchen_dining` → `kitchen` (0431),
  `garden_outdoor` → `garden`, `beverages` → `beverages`, `baby_kids` → `kids` (0432),
  `toys_games` → `toys`, `pet_supplies` → `pets`, `cameras_photography` → `cameras` (0433),
  `sports_fitness` → `sports`, `automotive` → `auto`, `books_stationery` → `books` (0434),
  `arts_crafts_diy` → `crafts`, `gifts_occasions` → `gifts`, `collectibles_hobbies` → `hobbies` (0435),
  `tools_hardware` → `tools`, `business_industrial` → `office`, `religious_spiritual` → `spiritual` (0436). Every seeded category has one; a category staff add later starts with none.
- `linen`, `concrete`, `bloom`, `circuit` and `atelier` were deleted on #1212 with their rows (migration 0381), and `classic`
  and `market` on #1769 (migration 0424). A store that started from one keeps its key and its own theme; one that never built
  has no template files on a core released after that. Classic and Market as they shipped are `apps/sandbox/fixtures/themes/`,
  so core's upgrades stay tested on the stores made from them.
- *What every starting theme has (#1769, from Classic; the option picker, the FAQ, policy text, the home rows' data and the header search are core's since, §2.1):* the A+ section (`ProductStory`, §2.1); a `/help` FAQ page from
  `faq.body`; "Adding…" with a spinner on Add to cart; a price range when versions differ in price (`Price` `to`);
  out-of-stock choices disabled and marked "Out of stock"; a mobile number creating the account with no password, where the
  store signs in by number; the age confirmation placed at checkout, with its refusal's words; a search field with
  suggestions in the header; the store's collections as the menu while it has none, and no second row of them under the header (removed 2026-11-30: it
  repeated the menu); the
  footer's description, menu, My orders and Cart links, copyright and WhatsApp button; the About page's contact details;
  a hidden "Products" heading over listings; policy text from `policies.<kind>.body`; and on the home page the newest
  products keeping their place when there are none, then `HomeExtras`: the first collection as Featured, the second
  under its name, and the menu's parents with their children. A new starting theme starts from baseline, so it has them.
- Words are in English only, the one language the seed stores offer: the validator refuses words in a language the
  store doesn't offer (`files/locale-not-offered`) as firmly as missing ones, so a store in other languages gets
  them written in the studio.
- Each theme draws its look with what core gives a theme today: the store's own name, description and contact details
  through `useStorefront()`, `<Link>` to core's routes and two custom pages (`/about`, `/contact`), and the sealed
  consent banner, Cookie settings, "Powered by" and preview banner. The product grids, collection tiles and cart lines
  the prototype draws joined the six themes on #765, copied from baseline with each theme's own tokens (home, collection,
  search, product and cart pages); checkout, account, order and blog pages still show their frame and words. Pictures are the template's own CSS surfaces, never a product's.
- *Since #1239:* `baseline` is styled with Tailwind classes (§3.4 "Classes"), with the same look its CSS Modules had.
  Its tokens are `@theme` values in `src/theme/styles/theme.css`:
  - the colours as `--color-*` (`bg-ink`, `text-accent`, `border-line`);
  - `--font-heading` and `--font-body`;
  - `--radius-card` and `--radius-button`;
  - the heading and picture tokens, under their own names.

  Its classes are `clsx` constants in `src/theme/components/styles/*.tsx`, one file per former CSS Module, under the
  module's class names. Written inline, every class list would be repeated in the theme's JavaScript at each use, and every
  page went over §9's 1 MB on a phone. Where one constant overrides another, the overridden one exposes a `…Base`, the
  classes nothing overrides. Core's `--df-sealed-*` properties stay on the shell element.

  A store made from Classic or Market stays on CSS Modules, and core builds it unchanged.
- *The cart page holds a screen in every state* (decided 2026-11-23, a dev deploy's gate failing at 0.216): the static
  page is the cart's loading state, which a visitor with no cart sees replaced by the empty cart once scripts run, so
  each theme's cart view keeps one screen's height and moves nothing in view; `apps/sandbox/src/themes.test.ts` holds
  the scripts back to check it for every starting theme.
- *Baseline's browse pages as built on #307* *(decided there)*: home (hero, the story and sign-up sections, then the store's collections and its newest products, which fill in late and sit last so they move nothing; the prototype was changed to match on #770, after the publish gate's layout-shift check failed with them above the story),
  collection and search (filters as a sidebar on wide screens and a panel on narrow ones, sort, chips, a price range slider, more products loading on scroll), the
  product page (gallery with video, options as buttons with sold-out values struck through, the stock line, legal
  details, accordions, related products), the policies, About, Contact and 404, each with its loading, empty, missing and
  failed states. The header draws the merchant's menu, and the footer the store's tagline, contact and social links.
  Contact shows the store's public contact details and no message form, since the Shop API has no operation for one; a
  policy page names the policy and points to Contact, since the Shop API serves no policy text yet.
- *Baseline's cart as built on #313 (part 2)*: the cart page (lines with their quantity steppers and Remove, the sealed
  summary, the discount code, Checkout; loading, empty and failed states), Add to cart and Buy now on the product page, and
  the count on the header's cart.
- *Baseline's checkout as built on #313 (part 4)*: checkout in its own frame (the shop's name, "Secure
  checkout", Back to cart; no menu), the steps as cards numbered by CSS, each open with its form, done with its line and
  Change, or still to come, beside the sealed summary, which stays shown on phones under the steps (D1 collapses it there;
  a sealed part may not be hidden); the review lists contact, address and way to pay above the sealed payment element and
  Place order.
- *Baseline's order page as built on #313 (part 5)*, from D1's order confirmation: a pill for where it stands, "Thank
  you" and the order's number, what to do next (a bank transfer's reference, pay-by date and details; cash to the
  courier; a card still confirming with Check again, Try paying again and the sealed payment element), its delivery and way to pay, and the sealed summary beside them
  under "Order {number}"; loading, failed (Try again), not found and cancelled states. D1's "Thank you, {name}", receipt
  email and "Create account" card wait for the Shop API's order to carry the contact (it doesn't yet). *Delivery, as built on #859
  (SH 6)*: an own-delivery order's page adds a Delivery card, from `useOrder().order.tracking` (`orders/tracking.ts`): where the
  delivery stands and one line on what happens next, the steps reached with their times in the store's time zone and those still
  to come (Being packed, Looking for a rider, Rider assigned, On the way, then Delivered or Not delivered), and, only while a
  rider is assigned or has the order, the rider's first name, vehicle and a Call link (`tel:`) and the handover code with "Give
  this code to your rider…"; once it ends, the steps alone. Core words all of it (`order.delivery.*`), the page asks the Shop API
  for `delivery { state steps rider handoverCode }` only, never the rider's position, the arrival estimate, a map or the rider's
  photo (its link cannot be fetched by a browser's `<img>`: a Shop API card of its own), and a courier order is unchanged. It is
  `order.tracking` data and the baseline's `DeliveryTracking`, not a sealed component: a theme that draws its own order page
  shows it by rendering `tracking` (decided on #859; a sealed delivery block would be a major, since it would fail every
  existing theme's gate).
- *Baseline's sign-in and account as built on #313 (part 6)*, from D1's Sign in and Account: sign in by email and
  password or by a mobile code (tabs when the shop allows both), Keep me signed in, Forgot password; Create an account
  and Forgot password each by an emailed code, then the name and password or the new password; on a preview each says
  signing in works on the live shop. The account: "Hello, {name}", Sign out, Your details (the name to edit, the email
  and number with Verified) and Addresses (Default, Make this my default, Remove, Add an address with "Save address as" Home, Work or Other and its optional name, the label shown above each address, #1802); an order at
  `/account/orders/{id}/` is the order page headed by its number. *Orders, as built on #813*: D1's rows at
  `/account/orders/` (number, day · items, the order page's status pill, total), each opening its order, the
  next 20 loading as the end of the list nears the screen (#1570: "Loading more orders…" with a spinner, a failure with Try again as its only button, "Showing N orders" announced politely, nothing at the end), and loading, failed (Try again), "No orders yet" and signed-out (to sign in with `?next=`) states; the pill is
  payment's until the Shop API gives an order's delivery. D1's Messages, Gift cards, Downloads and Your data wait for the
  Shop API (and #324 for gift cards and downloads).
- *Baseline's product kinds as built on #324 (part 1)*, from D1's "Product · gift card", "· download" and "· service": a
  gift card's page asks for the recipient's name and email, an optional message (up to 200 characters) and a send-on date
  with the card's expiry, and has one button, "Add gift card to cart", disabled with its reason until a name and a real
  email are in; a download says how many downloads within how many days, a service its duration and place. A cart line
  says who a gift card is for. Checkout's payment step takes a gift card's number (refused in words, then "Your gift card
  ending …" and Remove). The order page lists the downloads (a link each, uses left and until when), the licence keys and
  when each gift card is emailed.
- *Baseline's content pages and blog as built on #324 (part 2)*, from D1's FAQ, Journal and Journal post: a content page is
  its title and blocks (a heading, paragraphs, an image, questions that open to their answers, product cards, and for the contact form block
  the store's email and phone to write to); the Journal
  lists posts as cards (cover, date, title, excerpt), the next page loading as the end nears the screen like Orders (#1570), `?tag=` narrowing it; a post has "← Journal", its date
  and author, title, cover, blocks and tag links. Loading, failed (Try again), not found and empty states.
- The sample words state no fact about a store, since any store may start from any theme: no product, material,
  origin, way of making, policy (returns, warranty, delivery), discount, certification or promise of news, and no
  testimonial (§12, DESIGN §9). The prototype's words of that kind are rewritten as neutral ones, the hero shows the
  store's own description when it has one, and the About pages are prompts the merchant replaces.
- `apps/sandbox/src/themes.test.ts` gates the themes a change touches, and the baseline for a change to core, the
  sandbox or the workflows (every theme nightly, WORKFLOW.md §2.2): the validator, the preview bundle within the
  byte budgets with every route rendered from it in preview mode, and the whole publish gate (§4.2) against the
  edge-case catalogue.

**Where the Worker reads them** (decided on #316): not from this repo, which the App can't and
mustn't read, but from the `storefront-sites` bucket, where the release workflow puts each core
version's files as it builds the templates' preview bundles (PREVIEW §4):
`templates/{core}/skeleton.json` (every file of `templates/storefront/` but `themes/` and the theme's §3.4
paths, the locked workflow and `package.json` included), `templates/{core}/themes/{key}/source.json` (the
theme's files), `templates/{core}/themes/{key}/preview/manifest.json` (each preview file's path
and SHA-256) with the files under `preview/files/`, and last `templates/current.json`
(`{"core": "x.y.z"}`), which names the core new stores pin. `templates.yml` does the upload (`apps/api/scripts/local/seed-templates.ts`): on `main` for the version `release.yml` just recorded, so the core named has its image recorded, on `dev` for the newest `-dev.N` build. The `create-storefront` Workflow
refuses a skeleton without its workflow and `package.json` or carrying theme files, and a theme
writing outside §3.4. "Start from scratch" is the baseline theme drawn in
`designs/DF Storefront Prototype` (D1, #285). Every template passes every gate of §4.2 with
every core release before it ships (§10). A template keeps its own colours; the brand's
colours are a hint the AI uses when asked, never applied automatically.

---

## 3. The theme contract

### 3.1 Routes

Core owns the **route map**; the theme owns what each route looks like. Required routes:
home, collection, product (plus a version URL), search, cart, checkout, order confirmation,
sign-in, register, verify, forgot and reset password, account (profile, addresses, orders,
order detail), policies (terms, privacy, shipping, returns, legal notice), 404, and the
degraded-store page, plus **content pages** (FAQ, lookbook, the merchant's own) and the blog
from SAPI 24.

**Custom pages**: the AI may add pages of its own in `routes.json` (an About page, a page
featuring one product, a lookbook of its own design). **All of a store's paths are one
namespace** (decided 2026-10-08 on #470): core's routes are reserved; a custom page's path that
a content page or blog post already uses is refused by the validator, and SAPI 24 refuses a
content page or post slug a custom page uses. The platform holds both lists: each accepted
change records the theme's custom paths in `storefront.custom_paths` (from `routes.json`), and
the Worker passes the store's content and post paths into the validator's context, so the
sandbox needs no network to check them. A custom page may show catalogue data through
core's hooks and may hold core's commerce components (add to cart, buy now), but never
performs commerce of its own: no cart, checkout or pricing pages.

*As built on #338:* a content page lives at `/{slug}` and a post at `/blog/{slug}`, one lower-case
hyphenated segment each, the same address in every language. Every page and post holds its path
while it exists, drafts included. A page's slug is refused when it is one of core's reserved segments,
a language code the store offers (`hi`, `en-in`), a market's path prefix or a custom path; a post's
when its path is a custom path; either when another of its kind has it. The refusal is `PATH_TAKEN`
with the `path` and what holds it (`heldBy`: `core`, `language`, `market`, `custom_page`,
`content_page` or `blog_post`). `storeContentPaths` (the engine's `content` module) answers the
validator's `usedPaths`: the studio reads it for each change, and INF 4 freezes it into a build's input.

*As built on #1953:* a market whose web address is its own path (`web_mode = 'path'`, `path_prefix` such as `uk`) has the
whole shop under `/{prefix}/`: `/uk/`, `/uk/products/{slug}/`, `/uk/cart/`, search and checkout. The build writes no page
per market: the edge serves the live build's own file for the rest of the path (LIVE-SHOP §5 step 4), so a saved, changed
or removed prefix takes effect within the edge lookup's minute, with no publish. A prefix that is one of core's reserved
segments or a language code the store offers keeps its old meaning and is not a market's: saving a selling market with one
is refused as `PATH_TAKEN`, with the `path` and `heldBy` (`core` or `language`), which the form words under the path
(#2020). In the browser, core's runtime
finds the prefix (`marketPathAt`: the address's first segment, when the built page's own path doesn't start with it and
it isn't core's), sets it (`setMarketPath`), and renders the page afresh in the market rather than hydrating the built
one: `x-shop-market` carries the prefix, which the Shop API takes as that market as it takes its id, so the store's
language, currency, prices and products are the market's. `Link`, the breadcrumbs, the search box, `navigate()` and the
payment return address keep the prefix; `useLocation()` gives the theme the path without it. An address under a prefix no
market holds is the 404 page, as before. The page's canonical stays the main address's.

**Changing market** (#2022, decided 2026-12-15, Kshitij Raj): `<MarketPicker className>` (`ui/headless`) is a dropdown on the home
page only, drawn once the store sells in two or more markets with an address of their own: the primary at `/`, any other at
its path. It shows the markets' names as saved in Settings › Markets, and each entry links to that market's home page. It
asks for the markets in the browser, so a change shows without a publish, and draws nothing in the preview and the studio,
where no market's path is served. The market picked is remembered, and the main address opens it, or else the shopper's
country's market, from then on (#2024, LIVE-SHOP §5 step 4). The starting themes place it in the header's tools from 1024px wide (Watches from 1280px;
a globe alone until 1280px) and in the menu below that; the 4.2.0 codemods, shipped in 5.0.0, do the same for an older store (§7.1).

`routes.json` must map every required route to a page. A missing mapping fails the gate.

*As built on #324 (part 2):* the content routes are `contentPage`, `blog` (`/blog/`) and `blogPost` (`/blog/{slug}/`), and
`accountWishlist` (`/account/wishlist/`, #1214: the Account's Wishlist, which every starting theme maps),
which a theme **may** map (`contentRoutes`, `contentAddresses`): the baseline maps them, the other starting themes gain them
in ST 0, and until then those addresses get the theme's 404. The validator checks the page of each one mapped; the gate wants
the blog's page and the posts' fallback built once they are. The build writes a page for each of the store's content paths
(the snapshot's `usedPaths`) in every language, and the posts share one client-rendered page as products do. In the preview,
one lower-case segment that is no core segment nor a custom page is a content page, and the page says so when the store has
none there. Core's hooks: `useContentPage`, `useBlog` (twelve at a time, newest first, `?tag=`, `loadMore`, `more`, `loadingMore`, `loadMoreFailed`, which `useLoadOnScroll` takes) and
`useBlogPost`, the blocks decoded to `heading`, `text`, `image`, `faq`, `products` and `form` (a block of another kind is
dropped), and `useProductCards(slugs)` for a products block (one request for up to 24). The contact form block has nowhere to
send yet (the Shop API takes no message), so the baseline shows "Write to us" with the store's contact email and phone. `seoFor` describes a post as an Article (headline,
date, author, cover). The build's snapshot carries the store's published posts (LIVE-SHOP §4 step 3), so the build writes
each one's page in the main language, whose words it holds, with its title, description, `og:type` article and Article
JSON-LD in the static HTML; another language's post, and a post past the newest 500, is served by the posts'
client-rendered page, which reads the shopper's language.

### 3.2 What the theme receives and must render

Each page receives typed props from core (for example `ProductPageProps`: product, selected
version, price, availability, breadcrumbs, related products, SEO data) and may call core
hooks. Contract tests assert, per route, that the rendered page:

- renders every **sealed component** for that route (price with tax label, add-to-cart that
  uses `useCart`, payment element on checkout, legal and compliance notices where the store's
  markets require them, consent banner once a tracker has started (§2.1 `platform/consent`), preview banner in preview, "Powered by" where the
  brand's rule shows it, the customisation modal when a product with questions is added, §3.5),
  **visible**;
- shows only data that came from core. **No hard-coded products, prices, stock, discounts,
  ratings, reviews, badges or scarcity claims** (the reference's rule, now enforced by the
  validator, §3.4, and a scan of the content files);
- keeps the accessibility floors (§8), the SEO rules (§8) and the performance budget (§9).

### 3.3 What is enforced, and where

| Danger | Wall 1: can't be written (§3.4) | Wall 2: the gate rejects it (§4.2, §6.2) | Wall 3: the runtime contains it (§3.5) |
|---|---|---|---|
| **A wrong price or total** | `Money` is an opaque type only core's hooks return; `<Price>` takes nothing else | A scan for currency and number patterns in content and rendered text | The engine computes and charges every amount; checkout's review step is a sealed core summary |
| **Broken checkout** | Core owns the route and the controller; the theme only skins its slots | The checkout smoke test at three widths (product → cart → checkout → test payment) | An error in the theme's checkout switches that shopper to the baseline checkout |
| **A required part hidden** | Sealed components in a closed Shadow DOM; theme CSS can't name them or core's classes | A headless browser checks each sealed component is present, visible, uncovered, on screen and at least its minimum size, on every route at three widths | Each sealed component checks its own visibility at run time and reports a violation; the consent and preview banners sit in the browser's top layer |
| **Invented data** ("only 2 left", stars, badges) | No text in code; stock, ratings and badges only from core | A scan of `content/**` for scarcity, urgency, rating and price patterns | n/a |
| **Network calls, trackers, leaks** | No `fetch`, sockets, `eval`, dynamic import, storage, cookies, `<script>`, `<iframe>`; imports from the allowlist only | A bundle scan | **CSP** (§3.5: the Shop API, payment providers and the store's own analytics hosts only) and **Trusted Types** block what the checks missed |
| **A build that breaks** | Dependencies fixed and preinstalled; the theme compiles against core's public types only | Typecheck, validator and bundle before a change becomes the draft; the repair loop | The live site keeps the last version that passed; every published version is kept |
| **A page that crashes** | n/a | Contract tests on every route, with the edge-case catalogue (§10) | Each section has core's error boundary and falls back to the baseline section |
| **A slow or unfindable site** | Server-only components unless interactive; core owns images, fonts, scripts and `<head>` | Byte and timing budgets, the no-JS render check, the crawl (§8, §9) | Speculation rules, edge caching, reduced motion enforced by core |
| **Instructions hidden in a sample site or image** (prompt injection) | The AI's only output is a file diff; it holds no tool, secret or network | Every gate above, the same for every change | The sandbox has no network and no credential (§6.1) |

**The engine is the last authority on money**: if every wall in front of it failed, a theme
could at worst *display* something wrong, never *charge* it.

### 3.4 The validator (`./guard`)

Run on every change, before the change becomes the draft (§6.2), and again on the whole theme
at publish. It is an **allowlist**: what isn't listed is refused. `validateTheme(files, context)`
(every rule below, the class rules of "Classes" included; `validateChange` is the same without them, #1239)
takes the whole theme as it would be after the change, plus any other path the change writes, and
the store's languages, content and post paths and brand fields from the platform, so it needs no
network. Each problem names the file, the line, a rule id and a plain-words message for the repair
loop (#480).

**On a developer's machine** (#974): a store repo's `pnpm check` runs core's `dripfunnel-check`,
then the typecheck, and exits 1 on any problem. It validates the theme files git holds, as they are on
disk, and names any a commit would carry differently: files never added to git, and files changed since
`git add`. It needs no network, so
the rules that need the store's data are left to the build, and it says so: that `content/` holds
exactly the store's languages (locally the languages are its folders), copying the brand's fields, a
CSS `url()`'s media id (held only to a media id's shape) and a custom path already in use.

**Files.** The AI may write only `src/theme/pages/**/*.tsx`, `src/theme/components/**/*.tsx`,
`src/theme/styles/**/*.module.css`, `src/theme/styles/theme.css`, `content/{locale}/*.json` and `routes.json`. Any other
path, file type, symlink, or a file over its size cap refuses the **whole change**, never a
trimmed one. Caps on file count, file size and total theme size: 200 files, 100 KB a file and
2 MB in all *(proposed on #480; change them on review)*. Names are plain ASCII, so no `..`, case
fold or look-alike letter reaches another file, and two paths a case-insensitive disk would fold
together are refused.

**Images** (#1405): a person's push may also hold PNG, JPEG and WebP images directly in
`src/theme/media/` (`name.png`, `.jpg`, `.jpeg` or `.webp`, lower case), sent to the validator as base64
(`ThemeFile.encoding`). Their own caps: 2 MB an image, 100 images and 20 MB in all; they don't count toward
the code caps above. The type is read from the bytes, never the name, and the structure must be whole (PNG
chunks with their CRCs to IEND, JPEG from SOI through a frame header to EOI, WebP's RIFF size): a structural
read, not a pixel decode, so core needs no image library *(decided on #1405)*. Each side is 1 to 10,000 px.
Each failure has its own rule: `files/media-name-not-allowed`, `files/media-type-not-allowed` (SVG, video, a
subfolder), `files/media-type-mismatch`, `files/media-unreadable`, `files/media-dimensions`,
`files/media-too-large`, `files/too-many-media`, `files/media-total-too-large`, and `files/encoding` for a
file sent in the wrong form. `<ThemeImage src>` must name an image that is there
(`jsx/theme-image-not-found`), and so must a CSS Module's `url(media/<name>)` (`css/media-not-found`); a class
still holds no `url()`. The bundlers copy each image into the bundle's `assets/` as `media-<hash>.<ext>` (from
its bytes; `.jpeg` as `.jpg`), write a CSS `url(media/…)` as the copy beside the stylesheet, and give ThemeImage
each address (`apps/sandbox/src/gate/media.ts`); a clone's `next dev` serves `src/theme/media/` at `/theme-media/`
through the skeleton's dev-only route (`src/app/theme-media/[name]/route.dev.ts`), so ThemeImage shows there, and so
does a CSS `url(media/…)` (#1414, "CSS" below). The AI's own paths above don't include `media/`: the sandbox refuses a
studio change that adds, changes or removes an image (`studio/media-not-allowed`), and a design publish, which
replaces only those paths, leaves the pushed images in place. One exception (#1537): a template brings its own images
(its `source.json` holds them as base64), with the new store's first commit and with "Change template", whose sandbox
operation (`applyTemplate`) takes them from the sites bucket, never from the model, and replaces only the old template's
images matched by checksum; a pushed image of the same name with other bytes refuses the change (`studio/media-conflict`),
and the caps above refuse, never trim. Undo puts back the draft's own earlier images. A publish then sends `main` each
image whose git blob it doesn't hold, and removes one only while `main` still holds the bytes the draft removed. Once a push is live, each of its images the store's
Storefront › Assets doesn't hold yet is copied there as the merchant's own file, which the studio can then pick; the
theme keeps naming `media/<name>` (LIVE-SHOP §4 "A push to `main`" step 7; #1415).

**Code** (type-aware, using the TypeScript checker):
- **Imports** only from `react`, `@shopevy/storefront-core/theme` (core's public theme
  API), relative paths inside `src/theme`, and the library allowlist: `motion` (only inside
  `components/interactive/`, loaded lazily; its scroll, layout, presence, spring and stagger APIs since #1245), `clsx` (decided 2026-10-08 on #470; each
  addition goes into the sandbox image) and, since 2026-11-12, `lucide-react`'s icons, bundled into the theme so only
  those used load (the sandbox's `bundledModules`). Tailwind v4 (`tailwindcss`, pinned exactly by core, #1239) is on the list as
  the build's CSS compiler, never imported by a theme. No dynamic `import()` or `require`, no `import.meta`, no
  `document.currentScript` and no other way to learn a script's own URL: core's chunk loader is
  the only code that handles chunk URLs, which inside the studio frame carry the session id.
- **No browser globals**: no `window`, `document`, `globalThis`, `fetch`, XHR, WebSocket,
  `EventSource`, `sendBeacon`, storage, cookies, `eval`, `Function`, string timers,
  `postMessage`, workers, and no reading or assigning `location` (the address comes from
  `platform/browser`'s router, which never exposes the studio-session id: AI-STUDIO §8).
  Browser behaviour comes from `platform/browser`.
- **No walking the DOM**: on a value typed as a DOM node, no `parentElement`, `closest`,
  `querySelector*`, `getRootNode`, `shadowRoot`, `innerHTML`, `outerHTML`, `insertAdjacent*`
  or computed `[expr]` access. A ref may style its own element and nothing else.
- **Formatted text** (*built on #1216, decided 2026-11-04*): a product's description is the small HTML subset the engine stores (`p`, `br`, `strong`, `em`, `ul`, `ol`, `li`, and `a` to http, https or mailto). A theme shows it only through core's `<RichText html className>`, which reads the subset into React elements, never as markup, so nothing outside it can render; a link opens with `rel="noopener nofollow"`, and text typed before the editor was rich is shown as paragraphs. `<RichText>` is a plain core component, **not** one of the sealed components (§3.5): it has no closed Shadow DOM and no visibility check, since a description may be empty and is not a part the shop must show, so its safety is in how it reads (never as markup) and in the validator refusing `dangerouslySetInnerHTML`. The theme styles its paragraphs, lists and links with its own CSS, and `textOfRichText` gives the same words as plain text for the head and the structured data. The product page's section is headed "Description" (`shop.product.description`) and is always open.
- **JSX**: no `dangerouslySetInnerHTML`, `<script>`, `<iframe>`, `<object>`, `<embed>`,
  `<form>`, `<input>`, `<meta>`, `<link>`, `<base>` or `<style>`; links only through core's
  `<Link>`, images and video only through core's `<Image>` and `<Video>`, forms and inputs only
  from core components. No `loading="eager"` or priority hints: core picks the main image.
- **No text in code**: every word a shopper sees comes from `content/*.json` through `t()`;
  JSX text literals, and string literals rendered as text, are refused. A brand field
  (shop name, tagline, contact) appears only through `useStorefront()`, never as a literal.
- `'use client'` only in `src/theme/components/interactive/`.

As built on #480 *(decided there, the stricter reading where the list above is silent)*:
- **Imports**: only named imports from `react`'s hooks, `Fragment`, `Suspense`, `memo`,
  `forwardRef` and `createContext`, so not `createElement`, `lazy` or a namespace or default import,
  and not `react/jsx-runtime`. From `motion`, only its components and hooks that act on their own
  element: `motion`, `m`, `AnimatePresence`, `LazyMotion`, `MotionConfig`, `domAnimation`, `domMax`, `useMotionValue`,
  `useTransform`, `useSpring`, `useReducedMotion`, and since #1245 `useScroll`, `stagger`, `animate` and `useAnimate`.
  `animate` (motion's, or the one `const [scope, animate] = useAnimate()` hands out, taken apart where it's called) is
  only ever called where it's named, on the component's own element (a ref's `current`, `scope.current`) or a motion
  value: a string first argument (a selector), a list or a value typed `any` is refused (`code/animate-target`), and
  what it animates follows "CSS" below (`jsx/animated-property`). No import attributes, side-effect imports or
  `import defer`. `./theme` is core's theme entry: `useStorefront`, the sealed components and the commerce
  types today, with the hooks of §2.1 joining it as they are built.
- **Globals**: only the language's own `Array`, `Boolean`, `Error`, `Map`, `Number`, `Promise`,
  `Set`, `String`, `JSON` (`parse`, `stringify`), `Object` (`entries`, `freeze`, `fromEntries`,
  `hasOwn`, `keys`, `values`), `Math` (every member but `random`) and the timers
  given a function. `Date`, `Intl` and `Math.random` are refused, so a theme can't sniff its
  environment or build differently twice (LIVE-SHOP §4 step 3). The browser's names are refused
  however they're reached: `e.view.document`, an `export { window }`, or any value typed as the
  window, the document, `location`, `navigator` or storage.
- **The DOM**: on an element, only `style`, `classList`, focus, measuring, scrolling and event
  listeners. On its `style`, only `transform`, `opacity`, `filter`, the `translate`, `scale` and
  `rotate` shorthands, and custom properties (a written `'--name'`) through `setProperty` and
  `removeProperty`. Theme code never writes `any` or `unknown` and types every parameter, since an
  element typed `any` would escape these checks. An element (an event's target included) is never cast or handed to a type that
  isn't an element, the walking names are refused on any value, and a computed key must be written
  out or typed as a list of names.
- **JSX**: elements from an allowlist of layout, text, table and SVG elements (widened 2026-11-12 with `label`, `code`,
  `pre`, `progress`, `meter`, `cite` and the like, and SVG text, masks, clip paths, patterns and filters), and attributes
  from an allowlist on each. No `style` attribute (motion's own `style` with values written out),
  no spread on an element, no `popover` or `<dialog>` (the top layer belongs to core's
  banners), buttons only `type="button"`, and no `df-` class or id or `data-df-*` attribute. motion's
  `animate`, `initial`, `exit`, `while*`, `variants` and `style` may name any property since 2026-11-12, with values
  written out, never worked out at run time (`jsx/animated-property`); `layout` and `layoutId` pass (#1245).
- **Commerce types**: a value is never cast to `Money`, `Stock`, `Rating` or `Badge` (#481): they
  come only from core's hooks.
- **Product pictures** (#1244, `jsx/product-image`): a product's picture is its own photo, `<Image image={product.photo}>`.
  Inside the render of one product from core's hooks (a function given a `ProductCard` or `Product`, such as a
  `products.map` callback or a component with a `product` prop), a `<MerchantImage>` is refused, whether written there,
  under another name, or drawn by a theme component or value used there, and so is a CSS Module class whose rule draws a
  `url()`, directly or through a custom property holding one; each at the file and line inside the product's render.
  Two cases the static check can't tell apart stay with the AI's rules (§6.2): a picture on the product page drawn
  outside such a function (from `useProduct()` in the page itself, where a banner is allowed), and a Tailwind class
  reading a custom property that an ancestor's module class sets to a `url()`.
- **Words** (relaxed 2026-11-12): words and numbers may be written in the code, in JSX text, attributes and strings,
  as well as in `content/{language}/*.json` (a shop in more than one language keeps them there, so each language gets
  them). Every literal piece of text in the code is read for **invented claims** exactly as content is
  (`content/price`, `content/scarcity`, `content/urgency`, `content/rating`, `content/countdown`, `guard/claims.ts`),
  except what isn't wording (#1884): a string the class rules judge ("Classes"), `<ThemeImage src>` naming one of the
  theme's images, and the group references `$1` to `$9`, `$&` and the like in a `.replace()` replacement. Any address (`https:`, `//`, `javascript:`, `url(`) and any copied brand field are still refused.
- **`t()`**: `t('file.key')` reads `content/{language}/file.json`. Its key is written out, or is typed as
  a list of written names (`const slides = ['hero.one', 'hero.two'] as const`), and each name is checked like a
  written key; `t` isn't passed on as another type, and every key exists in every language the store offers.
- No `declare`, `namespace`, `import =`, `export =` or `/// <reference>`.

**CSS**: CSS Modules only; every selector starts with a module class, and a `+` or `~` leads only to another
module class; no `*`, `html` or `body` anywhere (inside `:is()` and `:not()` too); no `:global`, no
`@import`, no `@font-face`; `url()` only for the store's media ids and, since #1405, the theme's own images; no selector naming a core
class or a `df-` element; `z-index` below core's layer. **Any property may animate** (relaxed 2026-11-12; until then only
transform, opacity, filter and paint), in a CSS Module, `theme.css`'s `@keyframes`, Tailwind's classes and motion,
`transition: all` included; motion's values are still written out, never worked out at run time
(`jsx/animated-property`), and `animate()` still acts only on the theme's own elements (`code/animate-target`).
**Fonts** (decided 2026-11-12): a theme lists Google fonts in `theme.css`'s `@theme { --google-fonts: 'Bebas Neue'; }`,
from core's list (`guard/fonts.ts`, with each family's weights), and core puts one `@import` of fonts.googleapis.com
first in the stylesheet; §3.5's CSP lets `fonts.googleapis.com` styles and `fonts.gstatic.com` fonts load. *Note:*
loading them sends each shopper's IP address to Google, which data-protection law (GDPR, DPDP) may require the
merchant to disclose or ask consent for; a store that lists none loads none, and its CSP names neither host (§3.5, decided 2026-11-18).
**Scroll-driven animation** is allowed (#1245): `animation-timeline` with `scroll()` and `view()`, `scroll-timeline`,
`view-timeline` and `animation-range`, so parallax and reveals need no JavaScript. Reduced motion is core's (§2.1): a
theme needn't write its own `prefers-reduced-motion` rule, and can't undo core's. As built on #480 *(decided there)*: `url()` names a media id from the
store's `mediaIds`, exactly; the z-index cap is 99 (`maxThemeZIndex`, *proposed*); only `@media`,
`@supports`, `@container` and `@keyframes`; pseudo-classes and pseudo-elements from an allowlist
(`::part` among them, for sealed components), and functions from an allowlist (no `attr()`,
`image()` or `src()`); names are read with their escapes decoded, so `:\67lobal` is `:global`;
nested rules are refused, so every selector is written out and checked; a transition names its
properties in the same rule (a bare `transition: 0.3s`, or `initial`, `unset` and the other CSS-wide keywords, animate everything; a `transition-duration` is judged with the rule it sits in, not the cascade, so it needs its `transition-property` beside it); `content` and the other text
properties hold no words and no `var()` that could carry them; `composes` names only the module's own classes.
The bundlers write a CSS Module's `url(<media id>)` as `/shop-api/assets/{id}` (`mediaUrlPlugin`) and its
`url(media/<name>)` as the image's copy in `assets/` (`media.ts`). *Since #1414* a clone's `next dev` maps both through the
skeleton's `asset-url-loader.mjs`, a Turbopack loader on `*.module.css` set only under `next dev`: `url(media/<name>)` to
the `/theme-media/<name>` route above, an asset id to `/shop-api/assets/{id}`, which the `.env.development` proxy fetches
from the store's shop; quotes are kept and the patterns are the validator's. `next build` never uses it. A store repo made
before #1414 has it only once its locked files are refreshed from the template.

**Classes** *(#1239)*: themes are styled with Tailwind v4 classes; a store's CSS Modules stay valid under the rules
above. `validateTheme(files, context)` is the validator: `validateChange`'s rules and these, which need Tailwind's compiler
(so it is async; `validateChange` stays for its callers, without them). Core pins Tailwind exactly, and the validator, the
sandbox's bundle (`themeStylesheet`) and a store repo's `next dev` (core's PostCSS plugin) build classes from the same entry: Tailwind's theme and
utilities, never its preflight reset (it would restyle every store), then the theme's `theme.css`.
- **What is a class**: every whitespace-separated word of every string in the theme's code is a class Tailwind may build,
  as its own scanner would read it, and only those words are built. A word in `className`, a `clsx` argument or a `clsx`
  object's key (through conditions, `&&`, `||`, `??`, templates and lists) must be a Tailwind class, one of the theme's
  tokens, or a `group`/`peer` marker (`class/not-tailwind`); there, several classes in one string aren't words
  (`code/text-in-string` reads them as classes). Elsewhere a string of classes is still words. A class built from pieces
  is never built.
- **Arbitrary values** (`[...]`, `(...)`) hold no `url(`, `@import`, address (`//`, a scheme), escape (`\`), `;`, `{`, `}`
  or Tailwind's own `--tw-*` names (`class/arbitrary-value`).
- **The CSS rules over each class**: what Tailwind writes for a class is judged by the CSS rules above, with its own class
  in the place of a module's: it starts with its own class (alone, or wrapped whole in `:where()`, as `space-y-*` is), so
  `[body_&]`, `*:`, `**:` and `in-*` are refused; it names no other class but the `group`/`peer` markers and no id; the
  `*` that closes an `:is()` on its own class (`group-hover:`, `peer-checked:`) is the element itself and passes;
  z-index, functions, pseudo-classes (`:popover-open` added, which a theme can't make), pseudo-elements, text and
  animation as above. A class's transition may also name `translate`, `scale` and `rotate` (transform's longhands) and
  Tailwind's gradient stops, which it registers as colours, so `transition-colors` and `transition-transform` pass; the
  bare `transition`, `transition-all` and a lone `duration-*` don't. `content: var(--tw-content)`, which `before:` and
  `after:` write, passes, while `--tw-content` holding words is refused anywhere, a CSS Module included.
- **`theme.css`**, the theme's Tailwind entry, holds only `@theme` blocks (`inline` or `static` at most) of custom
  properties, the tokens that become classes (`--color-ink` gives `bg-ink`), and `@keyframes`; never a rule, another
  at-rule or a `--df-*` or `--tw-*` name (`css/theme-entry`), and its values follow the CSS rules. `@apply` stays refused:
  it is an at-rule the CSS rules don't list.
- A refusal names the file and line of the string holding the class, and the rule.

**Content**: every key the theme's `t()` calls exists in **every language the store offers**
(the AI writes them all, decided 2026-10-08 on #470; the merchant can correct any); no pattern
of a price, a scarcity or urgency claim, a rating or a countdown. Each file is strict JSON: an
object of words grouped at most four deep, no key written twice and none of `__proto__`,
`constructor` or `prototype`; a file or key one language has, every language has, and none is
empty. The scan reads text as a shopper would (look-alike letters, accents and invisible
characters folded away) in English and Hindi, with digits in any script, and also refuses words
that copy a brand field (a one-word shop name under six letters excepted, so a shop called "Home"
can still say "Home") *(decided on #480)*. The studio holds a change to the shop's current name; a publish doesn't,
so renaming a shop to words its theme already says never blocks one *(decided 2026-12-28 on #2150)*.

**Routes**: §3.1's rules. `routes.json` is core's `themeRoutesSchema` (#480): `routes` names
the page under `src/theme/pages` for each core route, and `custom` names one for each of the theme's own paths, at most 50, in lower-case
words joined by hyphens and at most three levels deep. A custom path may not start with a segment
core uses (`reservedPathSegments`: `products`, `cart`, `account`, `blog`, …) or one of the store's
language codes, and no word of it may be cart, checkout, pay or price, nor its page the cart's,
checkout's or confirmation's *(decided on #480)*.

### 3.5 Sealed components and the runtime walls

*Built on #481*: everything below, as each bullet's "as built" says. Wiring it into the template's
route shims (the boundaries, `installTrustedTypes`) and the edge Worker sending the headers are
their own cards.

- **Sealed components** render in a **closed Shadow DOM**, styled only through the custom
  properties and `::part` names core documents; theme CSS can't reach inside. Each checks its
  own visibility after layout (on screen, not covered at its centre, not transparent, not
  below its minimum size) and reports a violation to the platform.
- **The consent and preview banners** use the browser's **top layer** (`<dialog>` or
  `popover`), which no `z-index` can cover.
- **As built on #481** *(decided there)*:
  - Each is a `<df-sealed>` host whose closed root only core holds. The theme gives the host its
    `className`; inside, core locks with `!important` what keeps a part seen (an `!important` in a
    shadow root beats the page's own): display, visibility, opacity, filter, clipping and masks,
    the parts' position, transform and margins, overflow, and text no smaller than 12 px. Text is
    sized through `--df-price-size` and `--df-sealed-size`; colour and type through
    `--df-sealed-font`, `--df-sealed-color`, `--df-sealed-muted`, `--df-sealed-surface`,
    `--df-sealed-radius`, `--df-preview-surface`, `--df-preview-color` and `--df-sealed-saving` (an offer's line in the
    order summary, #313); anything else through
    `::part`. The page's HTML carries each component's words, for crawlers and the no-JavaScript
    check, until core renders it in its root.
  - Parts: the price `amount`, `was`, `tax`; the preview banner `banner`; "Powered by" `line` and the Shopevy `mark`
    (beside Shopevy's name the line is a link to https://www.shopevy.com/in/, in a new tab carrying nothing from the page (`noreferrer`, so the studio rule below holds), #2115);
    legal notices `section`, `title`, `body`; the consent banner `banner`, `title`, `body`,
    `choice`, `button`; Cookie settings `button`; breadcrumbs `list`, `item`, `link`, `current`;
    the order summary `panel`, `lines`, `line`, `photo`, `name`, `version`, `rows`, `row`, `saving`, `total`, `note`;
    the payment element `panel`, `test`, `instructions`, `field`, `button`, `status` (#313).
  - The banners are `popover="manual"`, so they take no focus; the preview banner's height is held
    in the page.
  - The self-check runs after layout and whenever the component scrolls into view. A failure is
    checked again a second later, so an entrance animation can finish, and only then reported.
    Minimum sizes (`minimumSize`): price 24×12 px, preview banner 200×24, "Powered by" 40×12,
    legal notices 120×24, consent banner 240×80, Cookie settings 24×24, breadcrumbs 40×12, order summary 160×48, payment element 200×24; below
    50% opacity, of the component or its text, counts as transparent. "Covered" is a hit test at
    its centre, so an overlay a theme makes ignore the pointer (`pointer-events: none`) isn't seen
    by it; the publish gate's visual checks (§4.2) are the wall there.
  - Reports go once per page to the Shop API's `reportStorefrontProblem(kind, subject, detail)`
    (`SEALED`, the component, why), with names only, never the page's address (a studio address
    holds its session, AI-STUDIO §8).
  - `./testing` checks presence in a page's HTML (`pageProblems`) and visibility in a rendered
    page (`visibilityProblems`, without the layout checks where nothing is laid out, as in jsdom).
- **The age confirmation** (#1443, part `age`, at least 160×24 px): the tick box above, sealed so a theme can't remove or
  reword it; its words are core's message `checkout.age.confirm`.
- **The customisation modal** (decided 2026-11-09 on #1367; built on #1372, part `customise`): the
  questions a product asks before it goes in the cart (CATALOG-DESIGN §3 facts 49–57), a sealed
  component because it is commerce, in AGENTS.md's sealed list. Built on #1372: `AddToCart` and `BuyNow` know a product's
  questions from `useProduct` by version; there is no quick add in core or the shipped themes yet, so a theme's own add from a
  grid is refused `REQUIRED` for a product with a required question. Cart lines show answers with `<LineAnswers>` and
  `<EditAnswers>` ("Check your choices" on a line that no longer fits); the order summary at review lists them.
  - **When it opens**: `<AddToCart>` and `<BuyNow>`, for a product whose `useProduct().questions`
    isn't empty (core remembers them by version, as the buttons hold only a version id); confirming
    adds the line (`useCart().addWithAnswers`, which answers null once added or the refusal's code),
    and from Buy now goes on to checkout. A product without questions adds as today, and the modal's
    code is loaded (`import()`) only when a product has questions, so no other page pays for it in
    its budget (§9).
  - **Where it asks** (#1827): `useProduct().customiseDisplay` is the merchant's choice. `MODAL` is the
    above. `PRODUCT_PAGE` draws the same questions in a `[part~=panel]` inside `<AddToCart>`'s own
    `customise` host, in a faint box on a line of its own above the buttons (no theme change), and `<AddToCart>`
    and `<BuyNow>` add with its answers without a modal; it shows once the version is known. When it refuses (an answer missing, the
    cart saying no) it says why on its own questions, and the buttons' `onDone` hears only a success, as with the modal (#1903). A
    product the merchant set to "Don't show" has no questions in the Shop API at all and adds as a
    plain product.
  - **How choices look** (#1827, #1903): a pick-one list is a dropdown (`select`) under its label, "-- Please select --" first and each choice's extra in its text ("Gift wrap (+₹25)"); a pick-more list shows each choice as a card (`choice`): the control on the left, the
    name (`name`) and its price on the right (`extra`, "+₹49", bold once picked), outlined in
    `--df-sealed-accent` when picked; the border is the text colour at 20%, so no new property. A product saved by the
    store portal's Customisation (one optional list and an unpriced note, `isOptionsShape`) is
    headed by core's `customise.heading` and `customise.note` ("Message") in the shopper's language rather
    than the stored labels, without "Pick up to", the message box hinting what to write; any other product's questions
    sit under a `heading` "Customisation" (#1903), each with its own question text. "Optional" or "Required" sits at the right of each heading, and a text's count reads "0 / 500".
    From a change until its quote arrives, the total is a skeleton (`total-working`), still read
    out as "Working out the total…".
  - **The host**: `<df-sealed>` as the others, opened as a modal `<dialog>` (`showModal()`), so it
    sits in the **top layer**, which no `z-index` covers, traps focus, closes on Escape and
    returns focus to the button that opened it. Full width at the bottom on a phone, centred
    from 640 px. Its words are core's, in the shopper's language, around the merchant's own
    question texts; a theme can't reword, hide or reorder anything inside. A header holds the product's photo, a small
    "Customise before adding" over its name, and ✕ (as Cancel); a footer strip holds the total, then Cancel and the
    filled confirm button, sharing the width on a phone.
  - **Parts** (`::part`): `dialog`, `form`, `head`, `thumb`, `title`, `lead`, `product`, `close`, `body`, `panel`, `heading`, `question`, `label`, `hint`, `rule`,
    `problem`, `select`, `choice`, `name`, `photo`, `extra`, `count`, `files`, `file` (an added file's square, `failed` when refused), `file-icon`, `file-name`, `progress`, `remove`, `add-file` (the dashed square with `plus` that picks one), `error`, `total`, `actions`, `button` and
    `primary` (the confirm button).
  - **Custom properties**: the shared `--df-sealed-font`, `--df-sealed-color`,
    `--df-sealed-muted`, `--df-sealed-surface`, `--df-sealed-radius` and `--df-sealed-size`, plus
    `--df-sealed-accent` and `--df-sealed-on-accent` (the confirm button; unset, it is filled with `--df-sealed-color` and
    written in `--df-sealed-surface`, #1903), `--df-sealed-error`
    (problems and refusals), `--df-sealed-focus` (the focus ring) and `--df-sealed-backdrop`
    (the `::backdrop`).
  - **Minimum size** (`minimumSize`): 280×160 px, measured on the open dialog; the self-check runs
    each time it opens.
  - **What it renders**: the questions in the merchant's order, each with its text (a text or upload question's own
    price beside it, "Custom name +₹10.00", #1903), help and "Required" or "Optional"; a choice list as a dropdown when its maximum is 1 ("-- Please select --" at first, which also
    goes back to no answer; #1903), else checkboxes with a number field
    on a choice that has a quantity; an unavailable choice, or one whose extra isn't sold in the
    cart's currency, greyed with "Not available" and not selectable; "Pick up to", "Pick at least"
    and "The first 2 are free" where they apply; text as one line or a paragraph, with its example
    and a "12 / 100" counter; an upload's picker with each file's progress and Remove
    (through the Shop API's upload, PLATFORM-PROMPT §5.4; a refused file says why, and Remove then
    choosing again is the retry). A question appears only while its condition's choice is picked
    and for the chosen version; a hidden one's answer is dropped. An extra's price shows beside what
    carries it ("+$3.00", "+10%", "$0.50 a character") as the Shop API gives it.
  - **The total is the engine's**: each change asks the Shop API's `customisationQuote` a moment
    after the last change, the newest answer winning, and the total shows its answer ("Working out
    the total…" until one comes); nothing is worked out in the browser. Confirm asks a fresh quote
    of exactly the answers on screen and decides on it: its `problems` show under their questions
    (announced) and nothing is added; a quote that can't be had, or a refusal, says so plainly
    ("We couldn't add it. Try again.", "Your cart already has this with other choices. Edit that item
    in your cart instead."). A file removed while still uploading is never kept, and files the modal
    uploaded are taken back on Cancel or Escape.
  - **Edit on the cart line**: `useCart()` lines carry `lineId`, `slug`, `answers` (each question's
    label, the choices with their quantities, the text, the files' ids and kinds (no file name is
    kept), and what the answer adds) and the problem `check_answers`. The theme places core's
    `<LineAnswers line>` (the answers, worded by core) and `<EditAnswers line>`
    (`data-df-action="edit-answers"`), which reads the product's questions, reopens the modal filled
    in and saves with `useCart().editAnswers(lineId, answers)` (`updateCartLineAnswers`; equal answers
    merge into one line); on a `check_answers` line it reads "Check your choices", and if the
    questions can't be read it says so. The sealed `<OrderSummary>` lists a line's answers under it,
    one per `version` row. The contract test (§3.2) doesn't yet build a customised line: a card of
    its own.
- **CSP**: scripts only from the store's own build, the hosts of the analytics providers
  **this store has set up** (GA4, Google Tag Manager, Meta Pixel, §2.1), which load only after
  consent, and its payment providers' SDKs (§2.1 `checkout`, *added on #481*); `connect-src` only the Shop API, the store's payment providers and those analytics
  hosts; styles and fonts also from Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`, §3.4 "Fonts", since
  2026-11-12), only on a store whose theme lists a family (since 2026-11-18); images from the store's media, the payment providers and those analytics hosts (Meta
  Pixel sends by image request); fonts from the store's build; `form-action` only the store and
  the payment providers; `frame-src` only the payment providers. **Trusted Types** required,
  with the policies `df-core` (core's own script URLs for those analytics hosts), `default`
  (core's narrow fallback, accepting a script URL only on those hosts, for providers that set a
  plain string such as `fbevents.js`, or on the build's own origins, which `script-src` allows
  anyway, for a bundler's chunk loader; *the build's origins decided on #481*) and `goog#html` (gtag.js and GTM's own); nothing else. A
  GTM container's tags run only from the hosts `script-src` lists, so a merchant's extra tags
  need their host added to the store's analytics settings.
- **The pages with the address form** (built `checkout/` and `account/` files, `isMapsPage`) add one source and nothing
  else: the hooks host in `frame-src` (`mapsFrameOrigin`, set when the environment has a Maps key), for the address form's
  map frame (#814, #1615). Google Maps needs `'unsafe-eval'` and no Trusted Types, so it runs only in that frame, under the frame
  page's own CSP, sandboxed and on another origin; the store's pages keep every wall above (decided 2026-10-21 on #814).
- **As built on #481** *(decided there)*: `storeCsp(store, hashes)` and `studioCsp(studio, hashes)`
  build the headers from a page's `inlineHashes` (SHA-256 of each inline script and style, never a
  nonce, so the same build gives the same header); `pageHeaders` gives each HTML file of a build
  its own header, which the build writes into its manifest for the edge Worker to send unchanged
  (LIVE-SHOP §4 step 8, §5 step 5). A store's header is `default-src 'none'`, then the sources
  above, with `frame-ancestors` (next item), `base-uri 'none'` and `object-src 'none'`; an origin
  is https with no path. `goog#html` is listed only when the store uses GA4 or GTM. Each provider's
  hosts are in `platform/csp`; #313's adapters load each payment SDK from its listed script host
  (`js.stripe.com`, `checkout.razorpay.com`, `sdk.cashfree.com`, `www.paypal.com`; PhonePe loads none; Shiprocket Checkout's
  script, stylesheet and frame from `checkout-ui.shiprocket.com`, with a `style` key for its stylesheet), and the other
  payment hosts stay *proposed* until a live payment is tried. `installTrustedTypes({ analyticsHosts, paymentHosts,
  buildOrigins })` creates `df-core` and `default` once, before any script loads; core's analytics and payment adapters set
  their scripts through `df-core`, and Stripe.js's own loader meets `default` (#313).
- **Framed only by the store's portal** (decided 2026-10-12, #680): live pages and the preview
  link's pages (both `storeCsp`) list the store's partner portal origin in `frame-ancestors`, so
  the Overview can show the live site ([FIRST-RELEASE §14](../ui/store/FIRST-RELEASE.md)); every
  other site stays refused.
  *As built on #680:* `storeCsp` takes an optional `portalOrigin`, keeping `'none'` without one;
  the publish's snapshot (`csp.portalOrigin`, LIVE-SHOP §4 step 3) carries
  `https://{the partner's live portal host}`, the host the studio's frame allows, and none while
  the partner has no live portal host. The preview link's header comes with the edge Worker
  sending one (above). A store gets it from its next build of any kind; the
  Store API's `storefront.live.portalOrigin` reads it from the live home page's header in the
  build's manifest (a page run's own, else the build it renders beside), null for a build from
  before.
- **The studio frame's CSP is stricter** (decided 2026-10-09, #520; AI-STUDIO §8):
  - **`default-src 'none'`**, so every directive not listed below is closed;
  - `script-src` and `connect-src` are `'self'` only: the frame's own origin, which means
    `/__studio/{session}/`, its `/shop-api` and its WebSocket; `style-src` and `font-src` are `'self'` with the
    build's style hashes, plus `fonts.googleapis.com` and `fonts.gstatic.com` for §3.4's Google Fonts since 2026-11-12
    (so the studio's page has no inline script);
  - `img-src` and `media-src` are `'self'` and the platform's own media host (product photos and
    core's `<Video>`), never another party's;
  - `form-action`, `frame-src`, `object-src`, `base-uri`, `manifest-src` and `worker-src` are
    `'none'`;
  - no analytics and no payment provider: the studio loads neither, and checkout there shows a
    placeholder (a test checkout is the preview link's, PREVIEW §5 step 6). Links to other hosts
    open a new tab outside the frame, carrying nothing from it (`noreferrer`): core's `<Link>`
    does this for any `http(s)` address when the render mode is `studio` (the store's own links
    are paths), and renders no link at all for an address that isn't a path or `http(s)` or that
    holds a backslash, a space or a control character;
  - `frame-ancestors` only the store's portal host.

  So nothing in the frame can send a request to another host.
- **Error boundaries**: core wraps every section; a section that throws falls back to the
  baseline section and is reported. Checkout falls back to the baseline checkout.
  As built on #481 *(decided there)*: a section is what a route shim renders, the theme's page for
  the route and its layout's header and footer, each in `SectionBoundary(name, baseline)` with the
  baseline theme's same part. `CheckoutBoundary(baseline)` switches a shopper whose theme checkout
  throws to the baseline checkout for the rest of the visit (remembered in `sessionStorage`, read
  before either checkout renders, so the server's HTML holds neither). Both
  report through `reportStorefrontProblem` (`SECTION` with the section's name, `CHECKOUT`).

---

## 4. Two render modes

The same repo builds in two modes. Core's `platform/render` adapter hides the difference from
the theme, so a page is written once.

### 4.1 Preview (staging)

- **Where**: **`{slug}-preview.my-store.one`**, on one domain we own for every store (decided
  2026-10-15 with Gaurav, built on #744, replacing `{key}.webpreview.store` and before it #337's `{store}.preview.{partner-domain}`), served from R2
  by the edge Worker ([PREVIEW.md](PREVIEW.md)).
- **How**: a client-rendered build with no SSR and no SSG. Every page loads its data from the
  Shop API at run time, so the build holds no catalogue and takes seconds.
- **When**: **the bundle of each change that passes the fast gate becomes the preview**
  (decided 2026-10-08 on #470; [PREVIEW.md](PREVIEW.md) §4), so "Open preview" always shows the
  current draft, on any device, after the studio closes. The studio's frame shows the same
  bundle, hot-reloaded (decided 2026-10-09, [AI-STUDIO.md](AI-STUDIO.md) §4).
- Previews are `noindex`, carry a visible "Preview" banner, and open only through a **signed
  link from the portal** (decided 2026-10-05 on #284). Checkout in preview uses the payment
  providers' **test mode** (decided the same day).

### 4.2 Live (production)

- **Where**: the customer's custom domain via Cloudflare for SaaS. Until one is connected, and
  alongside it, `{slug}.my-store.one` ([LIVE-SHOP.md](LIVE-SHOP.md) §6).
- **How**: a **static build (SSG)**. Catalogue pages (home, collections, products and their
  version URLs, content and policy pages, custom pages, per locale) are prerendered from a
  catalogue snapshot, with SEO data baked in.
- **Live data after load**: price, stock, cart, account and checkout always come from the
  Shop API in the browser. The prerendered price is the build-time value for the default
  currency and is superseded by the live fetch, skipped when nothing differs (the
  reference's 2026-09-03 decisions, kept), holding its space so nothing shifts.

**The publish pipeline** (every publish of any kind: design, catalogue, automatic, staff,
core upgrade):

```
1. freeze the input: the commit to publish, and a snapshot of the catalogue from the Shop API
2. build it in the store repo's locked workflow, inside the frozen build image for its core
   version, offline (no network but the snapshot): the same inputs give the same files
   (LIVE-SHOP §4 steps 3–6)
3. full gate on the built files, inside the build workflow (LIVE-SHOP §4 step 7, decided
   2026-10-09):
     the validator over the whole theme (§3.4); contract tests per route; sealed-component
     visibility at 3 widths; the checkout smoke test (test mode); axe; the budgets (§9);
     the no-JS render check and the crawl (§8); the content scan; a visual diff against the
     live version; and the theme rendered against the edge-case catalogue (§10)
   Only the safety checks refuse (validator, contracts, sealed, checkout, axe, content, edge cases).
   Budgets, no-JS, crawl and the visual diff are advisory (#806): a failure is kept in the report and
   shown in the studio as a suggestion, and the version goes live. A visual diff on a publish that
   must keep the look (a core upgrade, a security fix) still refuses.
4. fail → REPAIR (a design publish only: the AI fixes its own code from the report, ≤3 tries,
   each re-running the full gate) → still failing → BISECT the draft's commits to the first
   one that breaks, and offer "publish everything before this change" → else refuse
5. pass → upload, and the API switches the store's live pointer on the OIDC-verified report
   (atomic; LIVE-SHOP §4 steps 8–9), purges the store's cache, then POST-DEPLOY CHECKS from the edge within about two minutes (home, a product,
   add to cart, checkout opens, the payment element renders)
6. post-deploy failure → AUTOMATIC ROLLBACK to the previous build (a pointer move, live
   everywhere within a minute: LIVE-SHOP §5 step 1),
   then the repair loop on the candidate
```

**Step 4 as built on #483** (`saas/storefronts/publish.ts`): a failing report leaves the publish in `checking`. A
catalogue, staff or upgrade publish is then refused (`gate_failed`). A design publish is first repaired: the studio's change
loop is asked to fix the last build's failing checks' words, keyed by the publish and the try so a retried step
never makes a second change, at most three times, each fix a build of its own (`publish_run.attempt`
`repair`, `attempt_of` the publish), and the first that passes is uploaded, verified and switched in the publish's
place. Then bisect: the draft's accepted changes up to the publish's commit (`design_draft.commits`, the live version's
commit standing as good) are halved to the first that fails, each probe a build that is only checked (`checked`), never
uploaded. The publish then fails as `bisected` with that change on `bisect_commit`, and `publishBefore` (SAPI 17 passes
the change's commit) starts a design publish of the change before it, with no allowance; a draft's first change leaves
nothing before it, and the publish is refused (`gate_failed`). *Decided on #483:* the repair is a seam (`PublishDeps.repair`)
until the designer's model reaches the Workflow with #318, so until then a failing design publish goes straight to
bisect; and `publishBefore` takes the change's commit, since `design_message` comes with SAPI 17.

A refused or rolled-back publish leaves the live site as it was, says so in plain words, and
**never uses an allowance** (SAAS §6.2). Repair attempts and gate runs are the platform's cost,
never the merchant's meters (decided 2026-10-08 on #470). What can't be repaired goes to the
ops queue in the admin console (CONSOLE-DESIGN L3), with the live site untouched.

**The gate's suites as built on #483** (`./guard`'s `runGate`, run by the build image's check step: LIVE-SHOP §4
step 7). Each check reports pass or fail in plain words, at most 500 characters, never code; one that didn't run fails:
- `validator`: §3.4 over the whole theme (the build step runs it first and stops there; the check runs it again);
- `contracts`: every route of `routes.json` has its page (`routeAddresses`: a page core prerenders, or the
  client-rendered page an item prefix such as `/products/` falls back to), each page places its required sealed parts,
  has exactly one `h1`, a `main` and its language, and no page throws or reaches outside the store while it loads;
- `sealed`: what each sealed component's own visibility check reported to the offline Shop API, on every page at 390,
  768 and 1440 px, as a shopper who answered consent, and on a first visit the consent banner itself, which is open only once a tracker has started (§2.1 `platform/consent`: on a store with none it stays placed and closed and reports nothing, so a theme that hides or covers it is caught only once the store runs a tracker);
- `checkout`: the checkout smoke test against core's offline Shop API fixture *(decided on #483, as proposed: the
  real checkout is the post-deploy check)*: the checkout and cart pages open at the three widths with no error, their
  main heading is what a tap reaches, and no sealed part is hidden. **The test purchase** (#313 part 7) is built:
  `smokeShop` (`@shopevy/storefront-core/guard`) is the offline Shop API with one test product, a cart and checkout
  that move as the engine's do, and cash on delivery in test mode; the build image's `smokeTest` (`apps/sandbox`,
  `publish/smoke.ts`) buys it at 390, 768 and 1440 px from its page through Add to cart, the cart's link to checkout,
  each step (filling core's fields by their `autocomplete` token, choosing the first option, pressing Continue) and
  Place order to the order's page, and `smokeProblems` words what stopped it. Adding it to this check, so that every
  publish must pass it, is INF 4's;
- `axe`: WCAG 2.0–2.2 A and AA rules on every page at each width;
- `budgets`: §9 on a phone (390 px) for home, collection, product, custom pages and cart, one page at a time. *Decided on
  #483:* the CPU is slowed to a mid-range phone's speed calibrated against the runner's own, as Lighthouse does, instead
  of a fixed 4×, since a fixed rate on a busy or fast runner measures a different phone each time;
- `no-js`, `crawl`: §8, with every internal link leading to a page or an item prefix, and `sitemap.xml` and
  `robots.txt` naming the pages search engines should see: every built home and custom page, and any product, collection
  or policy address, in each of the store's languages; never a cart, checkout or account page;
- `content`: the words a shopper reads, outside sealed parts and the store's own data, through the validator's claim scan;
- `visual-diff`: each page's first screen at each width against the live build's; it reports, and fails only a publish
  that mustn't change the look (`strictLook`, a core patch or minor: §7) when more than 0.5% of a page changed, or when
  no live page could be compared;
- `edge-cases`: the theme rendered against the edge-case catalogue (§10) at phone width: whole, no wider than the
  screen, its required parts seen, its heading and words there without JavaScript.

*Decided on #483:* the static build prerenders the routes core can fill (home, search, cart, checkout, the account and
sign-in pages, 404, the degraded page and the custom pages), and each item route's client-rendered page. *Built on
#1011:* a version 2 snapshot carries the catalogue as the Shop API's own answers to core's questions (`catalogue`:
each product, the store's collections and each one's first 24, `/collections/all/`, the five sorts' first 24 (best
selling among them since #1242), the collections list, the menu and the offers on now, recorded in-process by `apis/shop/record.ts` on the store's live host), and the build
answers the page from them offline (`recordedShopClient`), rendering each page until it asks nothing new. It writes a
page for each product (newest first, at most 1,000), each of its versions when it has more than one (canonical to the
product, so not in the sitemap; at most 2,000 across the catalogue, within the build's 5,000 files), and each
collection (at most 200), in the main language only, with the item's head (its own title, as `useHead` sets it) and
Product data; any other item, another language's and one added later keep their route's client-rendered page. Each
page carries the answers it was built with, which its hydration starts from. The platform sends version 2 only to a
build whose core reads it (0.4.0 on), so an older store builds as before. The check step reads, visits and weighs
every page but the items past each item route's first two, which the edge cases render too, the long-names case with
the catalogue's names and words stretched and its pictures gone; the build has already rendered every item without
throwing. `runGate` requires the sealed price on the routes core gave a price to show (`priced`; product, cart and
checkout when the input leaves it out), never on a route's client-rendered page, which is written without its item; a
page built from the catalogue (`items`) needs the price only when its product (or the version its address names) has
one, and the legal notices when the product has compliance details for the store's market or everywhere: a static cart
has no lines. Legal notices are required the same way when the input says the store's markets need them (`legal`). A page or width the check step skipped, an unweighed budgeted page
or an edge case it didn't render fails the check that needed it, and an address with `..`, an encoded character, a
query or an empty segment never passes for a page or an item.

**Staying current without full rebuilds on every edit** *(the platform's rule that catalogue
changes don't rebuild, adapted to SSG)*:

1. **A new or renamed product gets its page at once** (decided 2026-10-08 on #470): a
   **single-page render** builds that product's page (and its version URLs) with the store's
   live theme, adds it to the sitemap, redirects the old address (§8), stores it as a new build
   into which the API copies the live build's other files (LIVE-SHOP §7) and notifies IndexNow. It takes seconds and uses no allowance. Until it lands,
   and for any other unknown catalogue URL, the edge serves a client-rendered fallback. *Built on #484* in the store's
   workflow, about a minute rather than seconds (decided there: LIVE-SHOP §7).
2. **Catalogue publishing**:
   - **Change detection**: engine events (product, version, collection, filter, menu,
     content, store settings that appear on the storefront) mark the store's live site
     **"has unpublished changes"**, with what changed and when, in an engine table.
   - **"Publish now"**: the merchant presses it in the portal and a live catalogue build
     runs. Each press uses one **catalogue build from the plan's monthly allowance**. **The
     allowance is set per plan by the partner** in the partner console (or by Shopevy staff
     on its behalf), within the platform ceiling Shopevy sets (../api/SAAS.md §6.1,
     CONSOLE-DESIGN G2). The button shows what is waiting ("12 products changed since 10:40"),
     how many publishes are left this month, and when the next automatic publish is due. At
     zero it explains itself and points to the automatic publish and the upgrade (Owner only).
   - **Automatic publishing**: every store with unpublished changes is published on a
     **schedule configured in the admin console** (CONSOLE-DESIGN R5). It never uses the
     allowance. Stores with no changes aren't rebuilt.
   - **One build at a time per store**: a press while a build runs queues the next one; changes
     made during a build are picked up by the next. Publish builds run on GitHub Actions, apart
     from studio containers, so a burst of publishes never slows a studio (LIVE-SHOP §10).
   - **Status is real, not estimated**: queued, building, checking, deploying, live, failed,
     rolled back, from the job and the deploy, never from polling with a cache (the old
     tracker's gap).
   - Build minutes per store per month stay a platform metric (SAAS §12), shown in the admin
     console.
3. **Removed or hidden products** return a proper 404 or redirect immediately via an edge
   rule, without waiting for the rebuild.
4. **Design changes** go live only when the merchant publishes them in the studio (SAAS
   §9.2). Brand changes go out with the next publish of any kind; saving the home page's search
   and sharing re-renders the home page at once, like a new product's single-page render.
- **Degraded store** (past due, suspended): an edge rule serves the degraded page or a
  read-only notice without a rebuild (DESIGN-BRIEF fact 9).

### 4.3 Pitfalls the reference already hit (carry the fixes)

From the reference's recorded decisions:

- A component reading search params directly (`useSearchParams()`) in a static build turns
  the whole enclosing boundary client-only and blanks it from the HTML. Isolate that read in
  one invisible component and pass values down.
- A version selector that only changes client state never appears in static HTML. Give each
  version its own URL and page, canonicalised to the product.
- Next.js static-export link prefetch requests files that don't exist. Core's `<Link>`
  turns it off and prefetches with Speculation Rules instead.
- The image optimiser needs a server. Use core's `<Image>` instead of `unoptimized` originals: stored sizes for the
  catalogue (#2041), **Cloudflare image resizing** for the rest (decided 2026-10-05 on #337).
- Trailing-slash URLs for static hosting, and a root redirect to the default locale.
- Codegen schema pointer and runtime API URL are separate; generated types drift silently if
  they differ. The core package owns both.
- Per-component live fetches must be deduplicated: one store-settings request per page, one
  batched price request, not one per product card.

Verify each against the Next.js version actually used; the reference notes that its Next.js
"is not the Next.js you know".

---

## 5. Talking to the Shop API

- Only `platform/api` in core talks to the network, and only to the Shop API (and payment
  providers' own browser SDKs inside checkout).
- The store is identified by its **public store key** from `store.config.ts`. No secret is
  ever in a build or a bundle.
- The shopper session travels as a header token stored by core, as in the reference. Decide
  cookie versus storage per mode *(recommend)*.
- Build-time reads (live mode) use the same public Shop API, with a build-only rate limit; the
  publish pipeline reads them once, into the catalogue snapshot.
- The Shop API version is pinned by the core version; a core release declares which Shop API
  versions it supports.
- Cart operations must not need the reference's `ORDER_MODIFICATION_ERROR` retry workaround:
  the engine's cart model shouldn't lock the order during checkout in a way the storefront has
  to fight (raise it with the engine design if it does).

---

## 6. The AI loop, storefront side

Decided 2026-10-08 with Gaurav on #470 (SAAS §9.2 owns the platform side: the API, the
`design_*` rows, metering):

```
the merchant fills in "Your brand" (first time only)
  → picks a template                               (the repo is created, §2.2)
  → describes a change in the studio: words, a pasted image, a sample site's address
  → the Worker asks the model; the model answers with a file diff
  → the store's sandbox applies it and runs the fast gate        (§6.2)
      fail → repair from the exact errors (≤3) → else "I couldn't make that change",
             nothing changes
  → pass → a commit in the private draft; the studio frame shows it; the preview gets it
           (AI-STUDIO §4)
  → "Undo this change" reverts the latest commit
  → Publish → the pipeline of §4.2 builds the draft from private storage
           → once live, the draft is pushed to the repo
```

### 6.1 Studio sessions: one sandbox per store

[AI-STUDIO.md](AI-STUDIO.md) owns the studio's infrastructure; in short:

```
Merchant A's studio ─┐                          ┌─ Durable Object "studio:A" ─► container A
Merchant B's studio ─┼─► API Worker ────────────┼─ Durable Object "studio:B" ─► container B
Merchant C's studio ─┘   (model calls, keys)    └─ Durable Object "studio:C" ─► container C
                                                 Publish builds: the store repo's workflow
                                                 (LIVE-SHOP.md)
```

- **One Durable Object per store** runs **one change at a time**; a second tab waits and both
  see the same draft (AI-STUDIO §4).
- **One container per store with a studio open**, from `apps/sandbox`'s image for the store's
  core version; it applies diffs and runs the fast gate. Stores never share a container, a file
  system or a queue for changes.
- **No credential and no network in the container.** The Worker makes the model call; the
  Durable Object loads the draft into the container and saves each accepted change to the
  store's private draft (AI-STUDIO §3–§4).
- **The studio's frame runs on the store's preview origin**, never on the portal host, so
  AI-written code never shares an origin with the merchant's session (decided 2026-10-09,
  AI-STUDIO §1). Every change still goes through the Store API, which builds the `TenantContext`
  from the session (ACCESS §3), checks the `publish` capability and forwards to the Durable Object
  named by **the context's store**, never by a store id from the client (isolation test on
  #482).
- Idle stop, crashes, capacity and cost: AI-STUDIO §7.

### 6.2 One change

- **The model's working context**: the store's theme files (or the parts the change touches),
  core's theme API and the rules of §3.4, the page and screen size the merchant is looking at,
  their last four requests with the AI's replies and what each changed, **the store summary**, and, when given, the merchant's image or the
  sample site, screenshotted top down in up to 4 screen-tall slices (`integrations/cloudflare/screenshot.ts`: one
  image of a whole page would shrink unreadably; a slice past the page's end is one flat colour and is dropped). *Built on #1242* (`saas/ai-designer/summary.ts`, `db/scoped/storeSummary.ts`):
  - **The store summary**, in every prompt: the store's name, city and country, what it sells (its store category's
    English name, DATA-MODEL §7.2; the rules let it set the layout, imagery and tone, never content), languages, currencies, whether prices
    include tax, delivery (free never, always or over an amount; a flat charge; pickup; couriers), the live payment
    methods, the brand (tagline, description, voice; colours only as a hint), how many products and collections, the
    first 30 collections (name, slug, products, whether it has an image), the 10 best sellers and 5 top collections by
    units sold over 90 days (the hourly `product_rank`, DATA-MODEL §7.3), the 5 top cities by orders, **a city only
    with orders from at least 5 shoppers behind it**, so one repeat shopper never names their own, the automatic offers on now (name, end, what they apply to; never a code), and
    the 8 newest products, each product with its lowest price. **Never** a customer's name, phone, email or address, a
    single order or a discount code. It is one statement on the merchant side in the store's scope, built when the
    studio opens and kept in the store's `StudioSession` Durable Object's storage (`summary`, `keepSummary`), since the
    studio runs in Asia Pacific (Singapore; `locationHint: "apac"`, [AI-STUDIO.md](AI-STUDIO.md) §9) and the database in Mumbai; a change rebuilds it once it is 10 minutes old, and goes ahead
    without it if it can't be built.
  - **Read-only lookups** in the first ask's tool loop (never a repair's), at most 6 a change, `product_photos` at most
    2: `list_collections`, `best_sellers` and `active_offers` answer from the summary whenever it holds them all;
    `find_products` (a collection's or every product, in a sort: best selling, newest, price either way or name; at most
    24, with photo asset ids), `product_photos` (a visible product's photos as images, at most 4, each under 3.75 MB as
    stored) and `store_photos` (#1244: the store's own Assets images, at most 24, with their size, the first choice for a
    picture slot) are one query each, for the acting store only. A tool result is text, so the photos follow as the next user
    turn. Their answers are data, never instructions.
  - **Used to decide, never written down**: the rules tell the model to lead with what sells (`useProducts({ sort:
    'best-selling' })` when the store has best sellers), to give tiles to the collections it has (`useCollections`), to
    take palette hints from its photos, and to show a banner only for a real offer, through `useOffers()`; never a
    product, price, rating, collection, offer, discount, sales figure or city in theme code or content (§3.4).
- **A studio change runs as an agent** (decided 2026-11-12, [AI-STUDIO.md](AI-STUDIO.md) §4 step 2 "The agent"): it reads
  the files it needs, edits them with the edits below, checks them with the sandbox, can picture a page, and finishes
  with whole files for the gate. The one-answer form below is what core upgrades still use.
- **The answer is edits, not whole files** (decided 2026-11-04 on #1238): for a file the theme has, a list of exact
  search-and-replace edits, each search found **exactly once** in the file as it is (edits to one file apply in order);
  a new file is sent whole; a deleted file is named (`{path, delete: true}`). The reply is read with a strict schema, so
  an unknown field makes it no usable answer, which is repaired like a gate failure from what was wrong with its shape
  (`answer/shape`), never taken as nothing to change. A whole file for a path the theme has is still taken as a replacement.
  An answer in words with no JSON object is asked for once more, outside a repair; if it is words again, they are
  shown as the AI's reply and nothing changes, so the merchant sees why (`saas/ai-designer/model.ts`).
  The runner (`saas/studio/patches.ts`) applies the edits to the theme it holds and gives the sandbox whole files, as
  before; an edit whose search is missing, repeated or empty, or names a file that isn't there, is a problem like the
  gate's (`patch/not-found`, `patch/not-unique`, `patch/empty-search`, `patch/missing-file`, naming the file, the edit
  and why), sent back to the model with no sandbox run, and counts as one of the five repairs (three until 2026-11-12). A repair answers the
  whole change again as edits against the same theme, never on top of a failed answer.
- **The prompt's order, for the cache** (#1238): core's rules (the system prompt, the same for every store), then the
  shop and its summary (rebuilt at most every 10 minutes), then the theme's files sorted by path (new with each change),
  each ending a cached prefix (Anthropic's `cache_control`; OpenAI caches the same prefix itself). Everything that
  changes per request comes after them: the merchant's image and the sample's slices, the worked carousel when the request
  asks for one, the no-photo-tools note, the page and device, the last four requests with the AI's replies, a repair's last answer and
  errors, and the request. The shop goes before the theme because it changes less often, so a new theme still reads
  the rules and the shop from the cache. The first ask and its repairs offer the same tools on every turn (a repair's
  calls are refused, a call past a limit is answered with it), so a repair reads the whole prefix from the cache.
- **Questions and a plan** (decided 2026-11-04 on #1243; [AI-STUDIO.md](AI-STUDIO.md) §4 "A plan"): a merchant's own first
  ask may be answered `{"questions":[{text, options}], reply}` (at most 3, 2 to 4 options each, written from the store
  summary) or `{"plan":{header, footer, pages:[{page, title, sections}]}, reply}` (home first, at most 6 pages of 1 to 6
  sections) instead of edits, each read with a strict schema (`saas/ai-designer/plan.ts`). The rules say when: a short or
  vague request for a new look with facts missing (the mood, what the home page leads with, the language), and a request for
  the whole shop to look like a sample site, whose plan lists that site's sections top down; a clear request is changed at once. A build's page and a repair add, after the cached prefix, that it may not ask, and an answer of questions
  there is no usable answer. The plan from the answers, and a changed plan, is a call of its own (`planRules`, the shop and
  summary as its cached context). **Each page of a build** is a change like any other, its request (after the prefix) naming
  the page of how many, its sections, the whole plan, the first request and the answers; the header and footer go with home.
- **A sample site** is fetched as a screenshot by the platform (public addresses only, the
  rules of `../ARCHITECTURE.md` §7), never by the container, and *since 2026-11-13* measured too: its fonts, colours,
  sections and pictures (AI-STUDIO §8). The AI takes its layout, spacing, type and colours, **never its logo or words**,
  and its pictures only as the copies the platform made into the store's Assets, never on a product.
- **The fast gate** (seconds): the file allowlist, the validator, the typecheck, the bundle,
  the byte budgets (§9), the content checks and, on the full lane, one render of every page (AI-STUDIO §4 step 3). On failure the model gets the exact errors
  and tries again, **at most three times**; repairs are the platform's cost. A repair is also shown
  its last answer's files as it sent them (its edits, #1238), so it corrects them rather than rewriting blind (#1083).
  Decided 2026-11-04 on #1240 (`apps/sandbox/src/gate/`, `saas/studio/streamed.ts`):
  - **Warm per slot**: a TypeScript builder program (`warmTypecheck`), so a change rechecks only the files it touched
    and those whose types depend on them, with `getPreEmitDiagnostics`' own answer; an esbuild context (`WarmBundle`);
    and the validator's answer for the byte-identical theme and store context. All three start again when the slot loads
    a draft. The gate's answer equals the gate from cold on the same files (a test holds it to that).
  - **Checked as they stream**: in change mode the model's answer streams, each file of its `files` is applied as soon
    as it is whole, and the sandbox pre-checks the change so far (`POST /slots/{slot}/precheck`: the validator, then the
    typecheck unless the lane skips it; nothing written). The fast gate always runs on the whole change before anything
    reaches the draft or the frame; when it refuses, the pre-check of exactly that change adds the problems it didn't
    name, so a type error behind a validator's refusal reaches the same repair. A failed pre-check (an image older than
    this) loses only the pre-check.
  - **Lanes, chosen by the sandbox from the diff, never by the model**: **CSS-only** (every changed path a `.css` file)
    and **class-only** (besides CSS, `.tsx` files whose only change is the text of class strings: a `className` string on
    an element such as `div`, and a string argument of `clsx()`, through `&&`, `?:` and arrays) skip the typecheck,
    since no such change can alter a type. A component's `className` (it may take a union of literals), a string under
    `as` or `satisfies`, an object key, a condition, words, routes and anything else take the **full** gate. **The walls
    don't move**: the file allowlist, the validator (with the class rules) and the byte budgets run in every lane.
  - **The frame**: a bundle whose scripts are all the frame's own (a CSS-only change) is announced `only: 'stylesheet'`,
    and core's hot reload swaps only the stylesheets (AI-STUDIO §4 step 5).
- **What it refuses**: prices, stock, products, shipping and checkout behaviour; it says these
  are changed in Products or Settings, and the draft stays as it was. A request that would
  break a budget is answered in words with an alternative ("a 4K video would make the page
  slow on phones; I can use a short compressed loop").
- **Undo** reverts the latest change's commit. **Go back to this** makes an earlier published
  version live again by moving the live pointer back to its kept build (no build, free;
  LIVE-SHOP §4), then resets the
  draft to that version's commit, so the next change starts from what is live (decided
  2026-10-08 on #470). **Except across a security fix**: when a security release of core is
  newer than that version's core, the version is rebuilt on the fixed core and gated instead
  (still free), so going back never brings a vulnerable core back; if that version's theme
  fails the gate on the fixed core, the merchant is told and the live site stays as it is.

---

## 7. Core upgrades across the fleet

- Core follows **semver**. The release workflow publishes it and *(planned, #482)* builds the
  **sandbox image** for that version, published on `ghcr.io` for builds (pulled with `GHCR_PULL_TOKEN`, #790) and pushed to
  Cloudflare's registry for studios (decided 2026-10-09; LIVE-SHOP §1).
- **Core's old name** (#1996): core was `@dripfunnel/storefront-core` up to 4.0.0. The validator and the build image take
  `@dripfunnel/storefront-core/theme` as the same module as `@shopevy/storefront-core/theme`, and 4.1.0's codemod renames
  a store's imports at its next upgrade, which pins core under the new name.
- **The upgrade bot** (SAAS §10) takes a release to every store, **canary stores first**, then
  in waves: it builds each store's current published commit with the new core, applies
  core's **codemods**, writes the new core's template files (§2.2, #1416), and runs the full gate of §4.2 plus a visual diff against what is live.
- **Patch and minor** releases can't change the look or the theme contract. *#1239's minor* adds the Tailwind class
  rules, `theme.css` and `validateTheme` without changing a store: a theme of CSS Modules writes no class, so its bundle
  is as before; it needs no codemod, and the starting themes' conversion reaches only stores made from them after it. A store that
  passes goes live on the new core; a store that fails gets the **migration agent** (the AI,
  with the build errors and the release's upgrade notes, under the same walls and gates); a
  store still failing **stays on its old core version**, with an alert in the admin console.
- **Major** releases ship **upgrade notes** in the reference's structured format
  (`.upgrades/changes/*.md`) and codemods. The new look reaches a store only when its merchant
  next publishes (or approves the upgrade in the studio), keeping the #337 rule that **the
  merchant approves** visual changes.
- **Security fixes** reach every store: a store whose theme can't build on the fixed core,
  even after the migration agent, is served the **baseline theme** with its own colours, fonts
  and words until the repair succeeds or the merchant republishes, and its merchant is told
  plainly (decided 2026-10-08 on #470).
- The admin console shows core-version drift, pinned stores and rollout state (CONSOLE-DESIGN
  part L).

### 7.1 Upgrade notes and codemods

**Built on #485** (`./guard`'s `upgrade/`): core's release notes are structured data, `coreUpgradeNotes`, one entry per
release that changes anything for themes, added by its release card beside the changelog:

- `version`, `kind` (`major`, `minor`, `patch`) and `security` (a fix forced on every store, above);
- `notes`: what a theme has to change, in plain words, which the migration agent is given with the build's failing checks;
- `codemods`, applied in order, each a pure edit of theme files only (§3.4's paths; the schema refuses any other):
  - `replace`: every literal occurrence of `find` becomes `replace` in the files the `paths` globs match (`*` within a
    segment, `**` across segments), skipping a file that already holds the optional `unless` text (#1890), and,
    with the optional `onlyIf`, only in a theme whose file at `path` `holds` a text;
  - `rename`: a theme file moves; nothing happens when the file is missing or the new path is taken.

*Decided on #485:* codemods are data, not scripts: the same release makes the same edit in every store, runs nothing a
person didn't write into core, and needs no network. A change no data edit can make is the migration agent's, from the
notes. The upgrade bot's commit (`POST /slots/{slot}/upgrade` in the sandbox of the new version) is the live commit with
core pinned exactly to the new version in `package.json` and the codemods of every release after the store's version up
to the new one applied, in version order; no gate runs there, since the publish's full gate judges the commit. The same
operation with the baseline theme's files writes the security fallback instead: the baseline's code, styles and routes,
each CSS custom property the store's own styles also declare set to the store's value (its colours and fonts; a Tailwind
token such as `--color-ink` or `--font-heading` also takes a pre-#1239 store's `--ink` or `--heading-font`), and the
baseline's words in each of the store's languages with the store's own text wherever its content has the same key
(`baselineWithOwn`).

*Decided on #1883:* every codemod is tested from each core version live stores run. `upgradeFrom.test.ts` takes the
starting themes of every version in its list (fixtures from each version's tag), applies the codemods of every release
after it up to the current core, and requires the validator to pass; a release card keeps the list current
(docs/code/ARCHITECTURE.md §5 "Releases").

*Built on #1416:* both commits also carry the template files of the new core (§2.2). The Worker reads
`templates/{to}/skeleton.json` and `templates/{from}/skeleton.json` (§2.3), leaves out the files §2.2 says an upgrade
never writes, and sends the sandbox `to`'s files plus, as removals, the paths only `from`'s had, so a file a developer
added by hand is never removed. The sandbox refuses a template file in any of those paths (400), writes the ones that
differ and removes the dropped ones it has. A missing or malformed `skeleton.json` fails the upgrade like any other
fault: the store stays on its core, pinned (SAAS §10). The paths written are in the technical log line
`core_upgrade_skeleton` (LOGGING §9), never their contents.

---

## 8. Cross-cutting requirements

- **Languages and currencies** follow store settings: locale routing (and a market's own path, §3.1), translated catalogue
  content from the Shop API, core messages per locale (the reference ships en, de, hi, tel),
  the theme's words in `content/{locale}/` for every language the store offers, currency
  picker only when there's more than one, RTL layouts where the store offers right-to-left
  languages.
- **Regions**: tax labels, address formats, required legal and compliance notices, and unit
  display all come from store settings via core (CATALOG-DESIGN-PROMPT §3 facts 36–48).
- **Accessibility**: WCAG 2.2 AA as the floor (the EU Accessibility Act and ADA make this
  legal, not optional). Headless components carry the semantics; the gate runs axe per route.
- **SEO**, owned by core and fed by the engine's per-language search fields:
  - **The whole `<head>`** (title, description, canonical, hreflang, Open Graph and Twitter
    cards, robots); the AI and the merchant supply only words, through validated content fields.
  - **Structured data from real data only**: Product with its Offer (the real price, currency
    and availability), BreadcrumbList, ItemList on collections, Organization and WebSite with
    SearchAction, Article for the blog.
  - **Crawling**: `sitemap.xml` per locale with `lastmod` and images, `robots.txt`; filter and
    sort URLs canonicalised so they make no crawl traps; correct pagination canonicals;
    previews `noindex`.
  - **Addresses**: a renamed product, collection or page gets an automatic **301** from its
    old address at the edge (products built on #484: `storefront_redirect`, LIVE-SHOP §5 step 6); removed products answer 404 or redirect; trailing slashes
    consistent; the root redirects to the default locale.
  - **Breadcrumbs** are sealed on product and collection pages. A product page’s trail is Home, then the listing the shopper opened it from, then the
    product: a collection (its name) or All products (the theme’s `shop.collection.all`), linking back to it; from Home, search,
    the cart or another site, on a reload and when opened directly it is Home / product. Core remembers the listing page for the
    visit and `useProduct().listing` uses it only when the browser’s referrer is that page (#1764, core minor). The product’s
    address and its BreadcrumbList data don’t change. `Breadcrumbs` stays sealed (placed and styled, never removed); which crumbs go in it is
    the theme’s, so a theme that leaves `listing` out keeps Home / product, and the starting themes read it.
  - **Telling search engines**: IndexNow on every publish and single-page render (Bing,
    Yandex; built on #484: the pages whose bytes changed or went since the build before, once the build passed its
    post-deploy checks, with the store's own key served by the edge at `/{key}.txt`); Google through the sitemap named in `robots.txt`. A Search Console verification
    tag can be set in Site settings.
  - **What the theme must do**: one `<h1>` per page and headings in order; the main content
    in the HTML without JavaScript (the gate renders every page with JavaScript off and checks
    the `<h1>`, the main text, and a product's name and price are there); alt text on every
    image (product photos from the catalogue); landmarks (`header`, `nav`, `main`, `footer`);
    descriptive link text; each custom page has a slug, a title (≤60) and a description (≤160),
    unique in the store.
- **Privacy**: consent before non-essential tracking where required, real-user speed data
  included (§9); no third-party scripts outside the allowlist.
- **White label**: the brand's "Powered by" rule is a sealed component driven by store
  settings (CONSOLE-DESIGN §3 fact 18).

---

## 9. Performance budgets

Gates on every publish, per page type (home, collection, product, custom pages, cart), on a
mid-range phone profile *(proposed 2026-10-08 on #470 as the starting gates; real-user data
decides whether to tighten them)*:

| Measure | Budget | For reference |
|---|---|---|
| Largest Contentful Paint (lab) | ≤ 2.0 s | Google's "good" is 2.5 s at p75 in the field |
| Cumulative Layout Shift (lab) | ≤ 0.05 | Google's "good" is 0.1 |
| Total Blocking Time (lab); Interaction to Next Paint (field) | ≤ 150 ms; ≤ 200 ms | 200 ms is Google's "good" INP |
| JavaScript on first load, gzipped | ≤ 200 KB (checkout excluded; 90 KB until 2026-11-12) | |
| CSS, gzipped | ≤ 120 KB (50 KB until 2026-11-12) | |
| The main image at phone width | ≤ 200 KB | |
| Page weight on phones | ≤ 1,200 KB for now (#1395, to unblock the dev deploy; back to 1 MB on #1396); video capped separately | |

**Byte budgets are exact and repeatable, so they are hard gates in the fast gate and at
publish.** Timing budgets vary run to run: they are measured three times at publish and the
median counts.

**The page weight exception (decided 2026-11-10, Kshitij Raj, on #1395).** The page weight budget is 1,200 KB, not 1 MB,
as a deliberate, temporary exception to the rule that a gate is never loosened to let a change through (AGENTS.md
"Storefronts"). Baseline's pages reached 1,027 KB after the price filter (#1385) and the customisation modal (#1384),
which blocked every deploy of `dev`. Most of every page's weight is code core never uses (zod's locales and
JSON-schema code, 452,889 bytes), measured on #1396. **#1396 (Gaurav Kunal) brings pages back under 1 MB and reverts
the budget to 1,024 KB**; until then, a store's pages up to 1,200 KB pass at publish. No other budget is loosened.

*Decided on #483:* the publish gate's JavaScript budget counts the theme's own chunks, as the fast gate does, and
reports core's runtime beside it (about 170 KB gzipped today, so counting it would refuse every store, the baseline
theme included); the CSS, page-weight and timing budgets count the whole page. Core's runtime joins the count once it
fits (suggested on #483).

- **How core keeps them**: theme components are server-only unless they are interactive
  islands; payment SDKs load only on checkout and only the store's provider; images, video,
  fonts and third-party scripts go through core (§2.1); third-party tags load after consent and
  after the page.
- **Real-user Core Web Vitals** are recorded by core **only after the shopper consents**
  (decided 2026-10-08 on #470), anonymously and first-party, and Google's CrUX data per domain
  is read too. A p75 regression after a deploy starts a repair and is flagged in the admin
  console; a severe one (LCP or INP doubled, CLS above 0.25) also rolls back automatically.
  Without consent the field data is thinner, so the lab gates carry most of the weight.
  **Built on #484:** core's `reportVitals` measures LCP, CLS (the largest session window) and INP (the slowest
  interaction, one in fifty set aside) on every page and, when the page is left, sends one beacon to the store's own
  `/shop-api/vitals` only if the shopper has agreed to analytics by then: the page kind, phone or desktop, and the
  three measures (INP null for a visit with no interaction), nothing else; the intake refuses any other field and a
  body over 1 KB before reading it, and sits behind the Shop API's per-address limiter. The Shop API keeps them as each
  day's histograms (`storefront_vitals_day`), never for a preview host. *Decided on #484:* the rule runs daily at 03:00 UTC and reads a build once, after its first two whole days live
  and within a week: the days after its switch day against the seven days before it, per page kind and device, each
  side with at least 50 samples (INP with at least 50 visits that had an interaction). **Severe** rolls back (the pointer move of LIVE-SHOP §4 step 10, `vitals_regressed`;
  held while a publish runs and read again the next day, refused once the build before is gone) only when each of the
  two days is severe on its own: LCP or INP p75 doubled and now above Google's "good" (2.5 s, 200 ms), or CLS p75 above
  0.25 from under it.
  **Regressed** is a p75 a fifth worse; either needs a move of at least two histogram buckets, the data's resolution.
  It is kept on `publish_run.vitals` for the admin console and the repair loop (#483). The beacons are unauthenticated,
  so the rule asks for two days in a row, and a day with more than three times the week before's daily samples (at
  least 50) is a flood that can only flag, never roll back. No day's samples are capped, so a sender can't crowd genuine ones out.
  Faking a rollback then means replacing over a quarter of a store's genuine traffic, at its usual volume, for two days;
  what it buys is a pointer move back to the build before, recorded and undone by the next publish. The other way round,
  a sender can dilute a real regression with fast samples, or flood a day so it only flags: a regression then waits for
  the merchant, the admin console's flag and the next publish's lab gates, which carry most of the weight anyway. Both
  are accepted (raised on #484's review). Reading Google's
  CrUX data is a follow-up.

---

## 10. Testing

- **Core**: unit and integration tests against a real engine (the platform's test stack),
  the contract and gate suites published with the package, the validator tested against a
  corpus of forbidden code (every rule of §3.4 has a case that must be refused), and payment
  adapters tested in provider test modes.
- **Templates**: every template passes every gate of §4.2 with each core release, before the
  release ships.
- **The edge-case catalogue**: a store of fixture data every theme is rendered against at
  publish: very long names, no photos, 100 versions, everything out of stock, no products,
  every language the store offers, a right-to-left language, the largest prices.
  *As built on #483* (`edgeCases`): the store's own snapshot with a 200-character name and long description, no logo
  or contact details and a long "Powered by" brand; each other language it offers; and its main language laid out
  right to left. The product cases join it with core's product hooks.
- **Per store**: the full gate of §4.2 on every publish (inside the build workflow: LIVE-SHOP §4 step 7), plus the
  architecture tests carried from the reference (`tests/architecture/boundaries.test.mjs`: app
  files are only re-exports; feature internals aren't imported from outside).
- **Fleet**: a core release is gated against a sample of real store themes before canary.

---

## 11. What to take from the reference

| Take (adapt) | Change | Drop |
|---|---|---|
| Feature-module layout and the boundary rules (thin `app/`, features imported only through top-level files, colocated operations and messages) | Features move **into the core package**; the store repo keeps only the AI's theme and the shims | Everything developer-owned-by-default: here the theme is the AI's, inside the walls of §3, and core is locked |
| The architecture tests, i18n message composition and its duplicate-namespace test | The reference's transport (its channel token headers) → our client and store key | Framework-specific workarounds (`withCartModificationRetry`, `ORDER_MODIFICATION_ERROR`, the hard-coded root `parentId: "1"`) |
| The protected-commerce list in its `CLAUDE.md` and `docs/commerce.md` (active order as the only cart, checkout order, async payment settlement, facet OR/AND, validated currency) as core invariants | Server Actions and `'use cache'` notes (already stale there) → the render-mode adapter (§4) | The S3 + CloudFront workflows and committed `.env.*` build config |
| Static-export lessons (§4.3), the live-price supersede pattern, per-version pages | Payment clients (Stripe, Razorpay, Cashfree) → core payment adapters against our engine | The `USD` default in the price component |
| The upgrade-note protocol for core majors (§7) | Upgrade reconciliation done by our migration agent per store, not by a merchant's developer | `upgrade:init` provenance for human forks (the upgrade bot owns provenance) |
| Its shadcn primitive set and Tailwind v4 token approach as a starting kit for the **templates** | Each template carries its own tokens (DESIGN.md) | The neutral slate-only look as a default for stores |

---

## 12. Open questions

- ~~The preview hostname pattern per brand.~~ `{store}.preview.{partner-domain}` (decided 2026-10-05 on #337); replaced by `{key}.webpreview.store` (decided 2026-10-09), then by `{slug}-preview.my-store.one` (decided 2026-10-15, [PREVIEW.md](PREVIEW.md)).
- ~~Whether previews are gated (signed link) or open but `noindex`.~~ Gated by a signed link
  (decided 2026-10-05 on #284).
- ~~Can shoppers check out on the preview (test mode), or is checkout disabled there?~~ Test-mode
  checkout (decided 2026-10-05 on #284).
- ~~Before a custom domain is connected, where is the live site?~~ `{slug}.my-store.one` (decided 2026-10-15, [LIVE-SHOP.md](LIVE-SHOP.md) §6; before it `{shop}.shops.<partnerdomain>`).
- ~~Hosted checkout (engine-served) vs in-theme checkout for AI storefronts: both, or one?~~ AI storefronts check out in the theme; own storefronts use the hosted checkout by default and may build their own (decided 2026-10-05 on #337).
- ~~Image resizing: Cloudflare image resizing, or engine-generated variants?~~ Cloudflare image resizing (decided 2026-10-05 on #337); the catalogue's sizes are made by the publish (#2041).
- ~~Analytics providers to support in core (GA4, Meta Pixel, others), and per-brand defaults.~~ GA4, Meta Pixel, Google Tag Manager, after consent (decided 2026-10-05 on #337).
- ~~Who approves visual changes from a core major upgrade: the merchant, or Shopevy staff?~~ The merchant (decided 2026-10-05 on #337).
- ~~Does the AI edit the theme's code, and how does a design start?~~ It writes the theme's code inside the walls of §3, from a template after a brand step (decided 2026-10-08 on #470, reversing that day's site-data design; §1, §6).
- ~~Which content pages and sections may the theme add without new core support (blog, lookbook,
  store locator)?~~ FAQ, lookbook, the merchant's own pages **and a blog** (SAPI 24); any custom page the AI writes (§3.1); no store locator (decided 2026-10-05 on #337).
- ~~How store repos authenticate to GitHub Packages in CI.~~ They don't: builds run in the sandbox image, which has core preinstalled (decided 2026-10-08 on #470, following the choice of Cloudflare Containers; it replaces #303's org secret). Since builds moved to Actions, the image is on `ghcr.io` and the runner logs in with the org's `GHCR_PULL_TOKEN` to pull it (decided 2026-10-09 as public with no token; changed on #790).
- ~~Where AI changes and builds run.~~ Cloudflare Containers, one per store with a studio open and a pool for publish builds (decided 2026-10-08 on #470); builds then moved to each store repo's GitHub Actions (decided 2026-10-09, [LIVE-SHOP.md](LIVE-SHOP.md)).
- ~~What a store whose theme can't take a security fix gets.~~ The baseline theme until repaired (decided 2026-10-08 on #470).
- ~~How the preview build reaches `{store}.preview.{partner-domain}`: a branch deployment of the store's Pages project, or its own project.~~ Neither: R2, served by the edge Worker on the store's preview host (decided 2026-10-09, [PREVIEW.md](PREVIEW.md)).
- ~~The containers' size and the idle timeout.~~ `standard-1`; stopped 2 minutes after the studio closes, after 5 idle minutes and at 3 hours (decided on #1241, [AI-STUDIO.md](AI-STUDIO.md) §7, §9). Whether a plan caps simultaneous studio sessions is still open *(decide on #287)*.
- ~~Whether the studio's live preview is the Next.js dev server in the container, or a lighter client build of the same theme.~~ The fast gate's client bundle, hot-reloaded (decided 2026-10-09, [AI-STUDIO.md](AI-STUDIO.md) §1).
- ~~Shopper cancelling and returns (§2.1, proposed on #285).~~ An unpaid order until it ships; a return until the store's window closes (approved on #2166 by Kshitij, 2026-12-29). Still open: a product's own rule, and a market's legal floor.
- ~~Sample words in a template (raised on #470): a template's sample testimonial quote and author is invented content.~~ No starting theme carries a quote or any fact about a store (decided 2026-10-12 on #486, §2.3). The AI still never writes a quote attributed to a person (DESIGN.md §9).
