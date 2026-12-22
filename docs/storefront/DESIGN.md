# DESIGN.md: storefront template

What the AI may design in a store's storefront, how it starts, and the rules every design
keeps. Read with [ARCHITECTURE.md](ARCHITECTURE.md): that document says *how* a design reaches
shoppers (theme code written by the AI, fenced by walls, rendered with core); this one says
*what good work looks like*.

**The aim:** every store looks like itself. Two stores on Shopevy should not look like the
same theme with different colours. The AI has full freedom over the look and the front-end
behaviour; the core package and the engine guarantee the commerce.

Last updated: 2026-12-22 (#2131: Your brand isn't asked for once Home's logo step is skipped). Before: 2026-12-17 (#1990: the stock line of a product the market doesn't sell, §6). Before: 2026-11-27 (#1769: the gallery without Classic, Market and "Start from scratch"; out-of-stock choices disabled in every starting theme, §2, §6). Before: 2026-11-13 (#1278: the product page's stock line, §6). Before: 2026-11-11 (#1360: Classic disables out-of-stock choices, §6). Before: 2026-11-09 (#1367: the customisation modal among the sealed components, *proposed*). Before: 2026-11-05 (#1239: a store's tokens are Tailwind `@theme` values, §5). Before: 2026-11-04 (#1212: Classic first, five templates deleted, §2 step 2). Before: 2026-11-03 (the Classic template, §2 step 2). Before: 2026-11-01 (the brand colours are no longer asked; the look is changed in the studio). Before: 2026-10-08 (#470: the AI writes theme code behind strict walls, "Plan A").

---

## 1. Who the AI is designing for

- **The merchant** is non-technical. They describe what they want in words ("make it feel
  like a quiet Japanese stationery shop", "bigger photos, less text", "put the sale up top"),
  paste an image ("make my hero look like this"), or give a website they like; they look at
  the preview and approve. They never see code, files or this template.
- **The shopper** is on a phone most of the time, anywhere in the world, in their own
  language and currency.
- **The brand** (Shopevy or a white-label partner) may set rules every store under it
  follows, such as the "Powered by" line (CONSOLE-DESIGN §3 fact 18).

---

## 2. What the AI may change

The store's **theme**: everything in `src/theme/**`, the words in `content/{locale}/**` and
its own pages in `routes.json` (ARCHITECTURE §2.2, §3.4; decided 2026-10-08 on #470). That is:

- **Every page's look and layout**, commerce pages included: home, collection, product,
  search, cart, checkout, account, policies, 404 (§6 says where core's part begins).
- **New pages of its own**: an About page, a page featuring one product, a lookbook, a
  landing page for a sale (ARCHITECTURE §3.1).
- **Any element anywhere**: rows, cards, grids, banners, menus, footers, announcement bars.
- **Styles and motion**: colours, fonts from the allowlist, spacing, radius, shadows,
  gradients, hover and focus effects, transitions, background animation and video (through
  core's `<Video>`), within the performance budget.
- **Front-end behaviour**: carousels, image zoom, infinite scroll, tabs, accordions, filters'
  presentation, a quiz or a size finder, written as interactive islands on core's browser
  hooks (ARCHITECTURE §2.1 `platform/browser`).
- **Where core's commerce parts sit**: add to cart, buy now, express wallets, the price, the
  variant picker, anywhere a page holds them.
- **Copy**, in every language the store offers: plain, warm words; no emoji, no fake urgency.
  The merchant can correct any language's text in the studio.

**What it reads, never copies**: the shop's name, logo, tagline, social links, public contact
and the home page's search and sharing come from Site settings through core
(`useStorefront()`); a change there reaches the site at the next publish without touching the
theme.

**Matching an image or a sample site**: the AI takes layout, spacing, colour, type and mood.
It never copies another site's logo, photos or words; product names, photos and prices always
come from the catalogue.

## 3. What the AI may not change

Enforced by the walls of ARCHITECTURE §3.3–§3.5, not by this document alone:

- **Commerce behaviour**: what goes in the cart, prices, tax, discounts, shipping costs,
  stock, availability, checkout step order and validation, payment handling, order
  placement, account security.
- **Data**: nothing hard-coded. No invented products, prices, discounts, "only 2 left",
  ratings, reviews, testimonials, "bestseller" badges or countdowns unless they come from
  the Shop API. Placeholder images and copy never ship to live.
- **Sealed components** (ARCHITECTURE §3.5): the price with its tax label, the payment
  element, legal and compliance notices, the consent banner, the preview banner, the brand's
  "Powered by" line, breadcrumbs, the order summary at review and the customisation modal
  (#1367, *proposed*, opened by Add to cart on a product with questions). The AI places and styles
  them, through their class, core's `--df-*` custom properties and their `::part` names
  (ARCHITECTURE §3.5); it doesn't remove, cover or reword them.
- **SEO and accessibility plumbing**: the `<head>`, structured data, canonical and hreflang,
  the sitemap, redirects, landmarks, labels, focus handling.
- **Anything outside its files**: the route shims, configuration, dependencies, core, tests.
  A library outside the allowlist, a script, a network call or a tracker is refused.
- **The network**: themes don't fetch, embed third-party scripts or frames, or add
  dependencies.

When a merchant asks for something in this list ("show 'only 3 left' on everything",
"remove the tax line", "add a free-shipping countdown"), the AI explains in plain words why it
can't, and offers what it can (for example, showing real stock when the store tracks it).

---

## 4. How a design starts

Decided 2026-10-08 on #470, as `designs/PortalStorefront` draws it:

1. **Your brand** (first time only, required before anything else unless Home's logo step was skipped, #2131): the shop name and logo
   (required), favicon, the home page's title and description,
   a tagline and short description, social links, the public email, phone and address, and a
   tone of voice. The same fields are later in Storefront › Site settings › Brand.
2. **A template**: the store category's own first, then the other category themes, each a complete starting theme
   (ARCHITECTURE §2.3), previewed with
   the store's own products and openable as a demo. A template keeps its own colours; the
   merchant changes them by asking the AI in the studio (colours saved before 2026-11-01 stay a hint it uses when asked). Changing
   template later asks whether to keep the merchant's words or take the template's.
3. **The studio**: the merchant describes changes; each one is checked, then updates the draft
   and the preview (desktop, tablet, phone; any page of the store) and can be undone. Nothing
   reaches the live site until **Publish**, and Publish checks the whole site first
   (ARCHITECTURE §4.2).

## 5. Rules every design keeps

Design floors the gates check, whatever the look:

- **Readable and accessible**: WCAG 2.2 AA contrast for text and controls; visible focus; tap
  targets of at least 44 px; no information by colour alone; motion that respects
  reduced-motion settings (core enforces it).
- **Phone first**: every page works at 360 px wide with no horizontal scroll; the cart and
  search are always reachable.
- **Commerce clarity**: price, tax label and availability are visible near the add-to-cart
  button; the selected version is obvious; out-of-stock versions look unavailable; checkout
  shows the running total and what's left to do.
- **Honest merchandising**: badges, "sale" labels and crossed-out prices only when the Shop
  API returns them, in the form the store's region allows (CATALOG-DESIGN-PROMPT §3 fact 41).
- **Regional correctness**: dates, numbers, currencies and addresses formatted by core for the
  shopper's locale; layouts that survive long German words and right-to-left languages where
  offered.
- **Fast**: within the performance budget (ARCHITECTURE §9). Big hero videos, many web fonts
  and heavy scripts are the usual failures; the AI says so before writing a change that would
  break the budget.
- **Findable**: one `<h1>` per page, headings in order, the main content in the HTML, alt text
  on every image, descriptive links (ARCHITECTURE §8).
- **Consistent**: one set of tokens per store. The AI doesn't invent one-off colours or
  spacing on a single page. Since #1239 the tokens are Tailwind `@theme` values in the theme's
  `src/theme/styles/theme.css` (`--color-*`, `--font-*`, `--radius-*` and the theme's own), which
  become its classes (`bg-ink`, `font-heading`, `rounded-card`); a store's older CSS Modules keep
  theirs as custom properties (ARCHITECTURE §3.4 "Classes").

## 6. Commerce pages: look, not logic

| Page | The AI decides | Core decides |
|---|---|---|
| **Product** | Gallery style and zoom, layout, where options sit, how versions look (swatches, buttons, dropdowns), content order, related products' presentation, where the "More about this product" section sits (below the details, above related products) and its look, through the class names `<ProductStory>` takes | Which versions exist and are buyable, the selected version's price, stock and photo, add-to-cart and buy-now behaviour, the A+ modules shown (the merchant's published ones, in their order, none when there are none) and how each kind is built and made accessible |
| **Collection and search** | Grid density, card design, filter presentation (sidebar, drawer, chips), sort control placement, pages or infinite scroll | Which products match, filter logic (OR within a filter, AND across), sort and pagination as URL state |
| **Cart** | Drawer or page, layout, empty-cart design, upsell placement (from real related products) | Lines, quantities, totals, codes, limits |
| **Checkout** | Layout (one page or steps shown as tabs, accordion or pages), styling of forms and summary, reassurance content, where express wallets sit | Step order, required fields per country, validation, shipping options, payment element, placing the order, payment processing state, the review summary |
| **Account** | Layout and styling of every account page | Authentication, data shown, what can be changed |

**The product page's out-of-stock choices** (#1360, decided 2026-11-09; every starting theme since #1769, drawn by core's `OptionPicker`). A choice that can't be bought with the other choices made (core's `available`; a version set to keep selling when out of stock is not one) is greyed, crossed out and disabled: it stays focusable and is announced as "{value}, out of stock", but click, tap, Enter and Space do nothing, so the selected choice never moves to it. On a wide screen with a mouse, hovering or tabbing to it shows "Out of stock"; on a phone the words sit on the choice itself. With two options a choice is disabled only for the other choices already made. When every version is out of stock every choice is disabled and the page says "Sold out". This departs from `DF Storefront Prototype`, where a sold-out size can still be picked.

**The product page's stock line** (#1278, decided 2026-11-05). Under the price, the starting themes say "In stock" or "Sold out" only for a version whose stock the store tracks (core's `stock.available` is a number); a version with Track stock off has no stock line, and Add to cart and Buy now work as always. Until every option is chosen the line says "Choose a {option} to see stock", as before. A theme follows the same rule: an untracked version is always on sale, so saying "In stock" for it tells the shopper nothing the store keeps true. A product the shopper's market doesn't sell (core's `soldHere` is false, also for a chosen version with no price in the market's currency, #2048) says "Not available in your country" instead of any of these, tracked or not, with Add to cart and Buy now disabled (#1990).

**A product whose versions differ in price** (#1330, decided 2026-11-06). Product cards in every list and the product page before a version is picked show the range, lowest – highest, formatted for the store's locale, with the tax label once after it ("₹4,999.00 – ₹5,399.00 incl. tax"), as the merchant portal's "Shopper sees" does; the range has no crossed-out compare-at price. Once a version is picked the page shows that version's own price, and when every version costs the same one price shows. Core gives the highest price as `maxPrice` (null when the prices are equal) and the sealed `<Price>` draws it through `to`; `from` stays for themes that still write "From". Only Classic draws the range so far: the baseline and market designs, and stores already created, keep "From". This departs from `DF Storefront Prototype`, which shows "From {lowest}".

## 7. White label and brand rules

- Stores under a white-label brand follow that brand's rules: whether "Powered by" shows,
  and the preview domain. Brands **may not** constrain fonts, colours or layouts (decided 2026-10-05 on #337).
- The house brand (Shopevy) sets no visual constraints beyond the floors in §5.

## 8. Preview vs live

- Preview shows a clear "Preview, not your live store" banner and is never indexed.
- Preview and live render the same theme; differences come only from render mode (live data vs
  prerendered pages) and must not be visible to the merchant except in freshness.

## 9. Open questions

- ~~May a white-label brand constrain store designs (fonts, colours, layouts), or only the
  "Powered by" line?~~ Only the "Powered by" line (decided 2026-10-05 on #337).
- ~~How many design directions does the AI propose at the start, and can the merchant upload
  reference sites or screenshots?~~ Three, and the merchant may add reference screenshots (decided 2026-10-05 on #337);
  **replaced 2026-10-08 on #470** by the template gallery after the brand step (§4). Images and
  sample sites are taken in the studio at any time (§2).
- ~~Can merchants upload their own fonts, or only choose from the allowlist?~~ The allowlist only (decided 2026-10-05 on #337).
- ~~Content pages the AI may add without new core support (about, lookbook, FAQ, blog)?~~ Any
  page of its own design (§2), sharing one set of paths with SAPI 24's content pages and blog
  (decided 2026-10-08 on #470).
- ~~Is there a merchant-facing "undo to any earlier version" beyond undoing the last change?~~ Yes: any earlier published version (decided 2026-10-05 on #337).
- ~~Does the AI design with a fixed schema or with code?~~ Code, inside the walls (decided 2026-10-08 on #470, "Plan A").
- ~~**Sample words in a template** (raised on #470): should Publish be refused while a template's
  sample testimonial is unchanged, or the testimonial section start empty?~~ Neither applies: no
  starting theme carries a quote or any fact about a store (decided 2026-10-12 on #486,
  ARCHITECTURE §2.3). The AI still never writes a quote attributed to a person.
