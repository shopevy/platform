# DF Platform — design notes

How the Shopevy platform prototypes in this project are built, so a new
screen can be added without re-reading 10,000 lines of source.

Last updated: 2026-11-05 (#1272: the shop app's product description is an always-open Description, not a folding Details). Before: 2026-11-05 (#1243: a vague studio request's quick questions, its plan and the page-by-page build, `?state=questions`, `?state=plan`, `?state=building` and their forms). Before: 2026-11-05 (#1237: the studio's live step feed and streamed chat answer, `?state=working` and `?state=chat-streaming`). Before: 2026-11-01 (#1129: no brand colours, and the Journal tab reads Blog, on the web portal). Before: 2026-10-31 (#1078: Storefront's Pages tab removed). Before: 2026-10-23 (#854: the shop app's prototype). Before: 2026-10-23 (#837: the delivery app and own delivery). Earlier: 2026-10-15 (#744: the preview address in the Open preview toast).

---

## 0. What this project is

Shopevy is a white-label commerce platform with three tiers of users. Each
tier has its own clickable prototype. Everything is dummy data. Nothing talks
to a backend.

**Colours (#1993):** the prototypes aren’t recoloured yet, so every colour this file gives (§4, §5) is the prototypes’ own,
DripFunnel’s orange and navy. The product’s colours are Shopevy’s: take them from `Shopevy Style Guide.dc.html` and the `--df-*` tokens.

| Tier | Who | Prototype | Entry file |
| --- | --- | --- | --- |
| **Store** | A merchant running one shop, plus their staff and suppliers | Merchant portal | `DF Store Prototype.dc.html` |
| **Platform** | A partner reselling Shopevy under their own brand, e.g. *Northstar Shops* | Partner console | `DF Platform Prototype.dc.html` |
| **Admin** | Shopevy's own staff, running every partner and store | Admin console | `DF Admin Prototype.dc.html` |
| **Shopper** | A store's customers, on its storefront | The baseline storefront theme (`templates/storefront`) | `DF Storefront Prototype.dc.html` |
| **Shopper (app)** | The same customers, in the store's own shopping app | `apps/ui/mobile-app/shop` (not built) | `DF Shop App Prototype.dc.html` |
| **Delivery app** | A store's own riders ("delivery partners" on screen), one app per store in the store's brand | Phone app (Kesari Threads sample) | `mobile-app/delivery-partner-app/DF Delivery App Prototype.dc.html` |

Plus two supporting files:

- `Shopevy Style Guide.dc.html` — the brand specimen: colour, type, buttons, forms, cards, badges, icons. Light/dark via the `defaultTheme` prop. **It is the source of truth for tokens.**
- `DF Store Pricing.dc.html` — public pricing page for the Store product (plans, feature comparison, FAQ, month/year toggle).

The source specs are in `uploads/`: `DESIGN-BRIEF.md` (flows A–I),
`AUTH-PLAN.md` (roles, invitations, vendors), `ARCHITECTURE.md` (BFF and
tenancy), `BUILD-PROMPT.md` (hand-off to Claude Code). **The specification is
`docs/` in this repo; start at `docs/README.md`** (docs/README.md §7).

---

## 1. File map

### Store — one shell, many screens

`DF Store Prototype.dc.html` owns all state and mounts one child DC per page.
Every child receives a single `app` prop (see §3).

| Screen | File | Notes |
| --- | --- | --- |
| Sign in, sign up, invite | `PortalAuth` | Signup builds a store; views `login` / `tfa` / `enrol` (an Owner without 2FA) / `su1…` / `invite` / `inviteBad` |
| Home | `PortalHome` | Landing screen; what is waiting, then today's numbers; locale picker for new stores |
| Orders + customers | `PortalOrders` | Filters, detail, ship with courier/tracking, refund, customer email |
| Offers list | `Offers` | Live / scheduled / ended tabs, results, single-use codes |
| Offer editor | `OfferEditor` | Guided setup: type → reward → trigger → requirement → audience → schedule → stacking |
| Abandoned carts | `Carts` | Open carts, reminder sequence, cart detail |
| Reports | `PortalReports` | 30-day range; locked below Growth |
| Products | `CatList` | Search, filter, sort, bulk select, quick edit, approval review |
| Product editor | `CatEditor` | Largest screen (~890 lines); variants, markets, languages, AI copy, legal fields |
| A+ content | `CatAPlus` | Rich product modules, desktop/phone preview |
| Collections / Filters / Menus | `CatCollections` | Three tabs of one destination; mounts `CatSizeCharts` |
| Size charts | `CatSizeCharts` | Child of Collections |
| Import & export | `CatImport` | CSV, Shopify import, match rules, progress, pause |
| Storefront | `PortalStorefront` | Overview (live preview) · template gallery (6 templates + start from scratch, each with a demo) · full-screen AI studio (chat left, live preview right, undo, publish) · Site settings tab (domains + DNS, search & sharing, AI usage, version history). an **Assets** tab (grid of the store's images and videos with name, type, size and "Used on your site"; Upload from the computer, search by name, Delete only for a file nothing uses; the studio's one image button opens your assets, with "Upload from your computer" inside it; pasting an image still works), Studio's Plan A parts (#487): images (uploaded, pasted or from a web address) and a website in the chat, Edit text in every language, the page picker listing every page, "Opening your studio…" over the current preview, the queue, "Finishing your previous change…", "Checking your change…", the session ended state, the live step feed while a change runs (each step ticked as the next arrives, "Fixing a problem (1 of 3)", the AI's one-line summary; `?state=working`, #1237) and chat mode's answer streaming word by word (`?state=chat-streaming`), a vague request's plan (#1243): up to 3 quick-pick questions prefilled from the shop's own data, each with "Something else" and the whole set skippable (`?state=questions`; a shop with no products yet `questions-empty`; `questions-loading`, `questions-error`), the plan of pages and their sections with **Build it** and changes typed in the composer (`?state=plan`; skipped questions `plan-empty`; `plan-loading`, `plan-error`), and the build page by page, "Building page 2 of 4: Product" over the pages' chips and the page's own steps, Stop ending it after the current page (`?state=building`, `building-loading`), then one entry listing each page with **Undo the whole build** (`built`; a refused page `building-error`; stopped `building-stopped`), Open preview with End all preview links (its toast names no host: PREVIEW §1 says `{slug}-preview.my-store.one`), a Change / Chat switch in the composer (Chat answers a question and changes nothing), a "Find a free photo" search (Pixabay: a grid of results, the pick becomes the image chip, copied into the store's files; hidden where no key is set), a Stop button that replaces Send while a change runs (the chat says "You stopped this change — nothing on your site changed."), a failed change's "Try again" under the latest error line (resends that request), and the publish gate's "Checking your site…", refusal (with Publish everything before this change) and rollback, each under `?state=` (§2). Not drawn yet, decided 2026-10-08: a "Your brand" step before the gallery, a Journal tab (`StorefrontContent`; its Pages tab was removed on #1078) and a catalogue "Publish now" bar (FIRST-RELEASE §14). Decided 2026-11-01 on #1129, overriding the drawing: Your brand and Site settings › Brand ask for no primary or secondary colour, and the Journal tab reads **Blog** (#1079 for the merchant app and the baseline theme) |
| Templates | — (not drawn) | Your shop › Templates for the Owner and a Manager: the gallery’s cards (PortalStorefront › gallery) with the Category filter, each with **Preview ↗** to its demo or “Demo coming soon”; no current look, no “Use this template”. Decided on #1733 (2026-11-26), ui/store FIRST-RELEASE §14 |
| Pages and Journal | `StorefrontContent` | Content pages (about, FAQ, contact, lookbook) and blog posts: list, block editor, search preview, publish, schedule, delete (#286). Only Journal is built; the Pages tab was removed on #1078 |
| Settings | `PortalSettings` | Tab host → `SetStore`, `SetTeam`, `SetOps`, `CatSettings`, `SetMarkets`, `SetAccess`, `SetDev`, `SetAi`, `StoreActivity`, `SetRiders`, `SetOwnDelivery` |
| Storefront › AI | `SetAi` (the Owner-only AI tab of `PortalStorefront`) | The store's own AI account (#950), one account at a time. Nothing connected: three cards, **Sign in with Claude** and **Sign in with ChatGPT** (each says, before the button, that it uses that provider's own CLI sign-in and the provider may refuse it or restrict the account; each opens the provider in a new tab; a card then takes the pasted code or address; with sign-in switched off both read "Not available" with a *Use an API key* link that focuses the key field) and **API key** (the existing checked-then-masked form). Sign-in states: unavailable, opening ("Opening…"), the paste card ("Finish signing in with {provider}", Code or address, Finish connection, Cancel), connecting ("Connecting…"), wrong code, expired (10 minutes), declined, exchange failed (the last two with *Try again*), connected (account email or "{provider} account", Working / Needs reconnecting / Rejected, signed in, last checked, "Owned by your store", Reconnect, Test, Disconnect with its confirm), skeleton. A connected key or sign-in shows the switch "Use my own AI account when the plan's runs are used up" (off by default), plan runs used and the `/api/v1` hint. Owner only (a Manager's Storefront has no AI tab); a past-due store sees it read-only. Reach each state with the **AI account** control in the prototype bar or `?ai=none\|off\|opening\|paste\|finish\|badcode\|expiredcode\|declined\|failed\|ok\|nolabel\|expired\|rejected\|loading\|key`. Screenshots: `screenshots/store-settings-ai-*.png` (key), `screenshots/store-settings-ai-oauth-*.png` (sign-in, 1440 and 390) |
| Settings › Riders | `SetRiders` | Own riders (Owner): list with status, online now, current delivery, done; invite (name + mobile, text preview), resend, suspend, restore, remove, export, erase; refusals while carrying a parcel; APK link; empty, limit, loading, error, not switched on |
| Shipping › Own delivery, Warehouse delivery fields | `SetOwnDelivery` | `mode="shipping"`: on/off with checklist, offer when placed / when ready, alert minutes 1–30. `mode="warehouse"`: per own warehouse — map pin, delivers on/off, area km, rider km, fee, validation |
| Order › Delivery panel | `OrderDelivery` | Mounted in `PortalOrders` detail for own-delivery orders (never for suppliers): every state, rider card, last position, actions, steps. Orders list gains *Own delivery* and *Delivery needs you* chips and a delivery line per row |
| Customer accounts, Support access | `SetAccess` | `mode=customers`: email, mobile or both, what shoppers see. `mode=support`: the On/Off switch, how a session works, the support access log (#286) |
| Developers, Apps | `SetDev` | `mode=developers`: storefront key, allowed websites, API keys (scopes, supplier binding, expiry, shown once, rotate, revoke), webhooks (events, deliveries, send again, turned off after failures). `mode=apps`: private apps, install consent, open on the app's site, remove saying what stops (#286) |
| Activity log, Store activity | `StoreActivity` | Settings tab for the Owner (with export); the Manager's *Store activity* from the user menu (export disabled with the reason) (#286) |
| Your sales, Your team | `VendorViews` | Supplier screens: their own lines without totals; their team with the last-admin rule (#286) |
| Billing | `PortalBilling` | Plan, card, invoices, downgrade, cancel |
| Choose what to keep | `PortalKeep` | Trial-ended downgrade: pick which products stay live |
| My profile | `PortalProfile` | Name, email, password, two-step sign-in, backup codes, appearance (light/dark) |

Storefront helpers: `storefront-lib.js` → `window.DFSite` (templates, site JSON schema, `normalize`, `keepContent`, `changedKeys`). **Since #470's "Plan A" the AI writes theme code, not this site JSON**: the helpers stay as the prototype's way to draw templates and AI changes, and decide behaviour (what the studio shows), never the storefront's data model (storefront ARCHITECTURE §1); `SitePreview.dc.html` renders a site JSON (home, product, cart, about, contact, and any other page as a plain title, text and product grid from its `other` prop) at desktop/tablet/phone and is shared by the gallery, studio, overview and `Storefront Demo.dc.html` (standalone demo opened from a template card — new tab, or same tab with a Back link if blocked; the Store shell snapshots its state to `sessionStorage['df-store-snap']` before leaving). The studio hides the shell header and side bar via `app.setStudio(on)`; the gallery flag is `st.sfGallery`.

Helper: `offers-lib.js` → `window.DFOffers` (offer maths, per-region wording
such as *coupon* vs *voucher*, *shipping* vs *delivery*). Loaded by `Offers`
and `OfferEditor`.

### Platform — single file

`DF Platform Prototype.dc.html` (~1,200 lines) plus `partner-data.js` →
`window.PC`. Hash-routed (`#/stores`, `#/stores/:id`, `#/plans/:id`…).
Screens: Sign in / accept invitation, setup session bar, Dashboard,
Onboarding checklist, Stores, Store detail, Create store, Plans, Plan editor,
Compare plans, Plan defaults, Branding, Domains, Add domain, Reports, Billing
and payouts, Support, Activity log, Settings, Support-session tab.
Settings has five tabs: Company, Team, Payout and payment, Security and, for
Owners and Admins, **Integrations** (#275): named AI keys for Anthropic or OpenAI,
add, test, make default, remove, with the Not connected / Not tested / Key
rejected states, under `#/settings/integrations` and the *AI key rejected*
scenario. Screenshots: `screenshots/platform-settings-integrations-*.png`.
The tab is now **AI accounts**: a *Sign in with Claude* and a *Sign in with ChatGPT* card (each says it uses that provider's own CLI sign-in, then opens it in a new tab and takes the pasted code; #950), and the rows. A sign-in is a row of kind *Sign-in* (ChatGPT account, Working / Needs reconnecting / Rejected, signed in, last checked, "Owned by your partner account", Reconnect, Test, Make default, Disconnect with its confirm); a key is a row of kind *API key*. The *ChatGPT sign-in* control in the prototype bar reaches every state (available, not available, opening, paste the code, connecting, wrong code, declined, failed, connected, needs reconnecting, rejected; the prototype draws the ChatGPT card only). Screenshots: `screenshots/platform-integrations-ai-oauth-*.png`.

### Admin — single file

`DF Admin Prototype.dc.html` (~1,600 lines) plus `admin-data.js` →
`window.DFA`. Hash-routed. Screens: Dashboard, Partners (+ detail with a
**Setup** tab, approval and go-live checks; the Setup tab ends with a read-only *Integrations* block of the partner's AI key status, #275), Stores, Customers, Approvals,
Provisioning, Impersonate, Activity log, Staff (Super admin only).

**The Setup tab is prototype-only.** The admin console has none (decided on
#19, 2026-09-30): the checklist sits on the partner's Overview and the setup
session starts from the header. See §8.

### Storefront — single file

`DF Storefront Prototype.dc.html` plus `shop-data.js` → `window.SHOP` (the
Store prototype's two launch stores, Kesari Threads in India and Juniper &
Co. in the US, as a shopper sees them). It is the **baseline theme** the AI
designer starts from (storefront DESIGN §4): layout, states and wording are
decided here; colours, type and composition are the AI's to change per store.
Drawn on #285 (D1).

Pages, one per core route (storefront ARCHITECTURE §3.1): Home, Collection
(filters as a sidebar on wide screens and a drawer on narrow ones, sort,
active-filter chips, empty result), Product (gallery with video, swatches and
size buttons with sold-out versions, size chart, stock line, delivery check by
PIN or ZIP, highlights, accordions with the legal fields, A+ modules, related
products, a sticky buy bar on phones), the gift card, download and service
product pages, Search (overlay with suggestions, results, no results), Cart
(drawer and page, the automatic offer, codes, the free-delivery bar),
Checkout (contact → address → delivery → payment → review, with the summary
collapsible on phones; the delivery step is skipped and the option applied for the
shopper when a store offers only one, the "Delivery options" control), Order confirmation (paid, cash on delivery, bank
transfer with its 3-day deadline, download, gift card, service), Sign in
(email and password, or a mobile code), Register, Verify, Forgot and Reset,
Account (orders with tracking, cancel and return, details, addresses, what we
send you, gift card balance, downloads, download or delete my data), the five
Policies, About, FAQ, Contact, Lookbook, Journal and a post, 404, and the
suspended-shop page.

Controls: Store (IN/US) · Device · Theme · Site (live or preview by signed
link) · Shopper (guest or signed in) · Shopper sign-in (email, mobile or both,
ACCESS §2.1) · Card gateway (India: Razorpay or Cashfree) · Page · Scenario
(slow, won't load, offline, shop suspended, payment fails, payment slow to
confirm) · Cookie choice · "Powered by" (shown or removed by plan) · Mark
required parts. Every control also reads from the URL
(`?region=US&device=phone&page=product&arg=p1`), so a state can be linked
and captured.

**Required components** carry `data-req` and show an orange dashed outline
with **Mark required parts**: the price with its tax label, the payment
element, legal and compliance notices, the consent banner, the preview
banner, the "Powered by" line, and the checkout steps. The AI restyles them
and never removes or rewords them (storefront DESIGN §3); everything else is
the baseline the AI may change. The pages are styled with one stylesheet and
container queries on the frame, so the same markup is right in the phone frame
and at any desktop width (breakpoints 640, 760 and 1080 px).

**Returns and cancelling, as drawn**: a shopper may cancel an order until it ships (a bank
transfer not yet paid, or a paid order still being packed), and may ask for a return until the
store's returns window closes, counted from delivery. The window is the store's own returns
policy (CATALOG-DESIGN S8), never the theme's: 14 days in the India sample, 30 in the US one
(`returnDays` in `shop-data.js`; download limits likewise, `downloads`). The rules are in
storefront ARCHITECTURE §2.1, approved on #2166: only an order not yet paid can be cancelled by the shopper.

`ImpBanner.dc.html` is the one shared child: the staff-session banner that
the Platform and Store prototypes mount at the top of their frame (see §8).

### Shop app — single file

`DF Shop App Prototype.dc.html` plus `shop-data.js` is the store's own shopping app on iOS and
Android (`apps/ui/mobile-app/shop`, not built; docs/mobile-app/shop/FIRST-RELEASE.md). Drawn on
#854 (SH 1); it decides behaviour, layout and wording for SH 8–SH 14. Every screen is drawn for
the two sample stores of the Storefront prototype, and the app wears **the store's** logo
mark, colours and fonts (`BR` in the file: Kesari Threads in terracotta with Lora and Mulish,
Juniper & Co. in green with Bricolage Grotesque and DM Sans), not Shopevy's. There is no
"Powered by" line (FIRST-RELEASE §1).

Screens and their states, in the Screen and State controls (every state also opens from the URL,
`?screen=order&state=onTheWay&store=IN`):

| Screen | States drawn |
| --- | --- |
| Home | collections, products, announcement · loading · load error · offline · empty shop |
| Collection | filters open · sort open · a filter on · nothing matches · loading · error · offline |
| Search | before typing · suggestions · results · no results · loading · offline |
| Product | version chosen · nothing chosen · video · version sold out · low stock · sold out · size chart · added to cart · loading · error · offline; the description is an always-open **Description** (plain words, #1272), the other sections fold |
| Cart | lines and the automatic offer · code applied · code refused · out of stock since added · empty · loading · error · offline |
| Sign in, register, reset | email and password · wrong password · mobile number · mobile code · wrong code · register · check your email · reset (ask, sent, new password) |
| Account | signed out · signed in · details · addresses with pins · add an address with a pin · delete account (confirm, after) · loading · error |
| Checkout | 1 contact · 2 address (saved, new with a pin, pin missing) · 3 delivery (own delivery or courier by address; pickup) · 4 payment · the provider's sheet · 5 review with the order summary and legal notices · waiting for the provider · payment failed · offline |
| Order confirmation | placed, for the Payment control's method (paid, cash on delivery, bank transfer with its instructions) |
| Orders, an order | list (empty, signed out, loading, error, offline) · own delivery: being packed, looking for a rider, rider assigned, on the way (live map), delivered, not delivered · courier shipped and its tracking link · waiting for a bank transfer |
| Language and currency | choose |
| Legal pages | list · terms · privacy · returns · legal notice, in the in-app browser |
| Notifications | why we ask · the system's ask · refused (banner on the order) · lock screen |

Controls: Screen · State · Store (India: INR, cash on delivery, Razorpay, Cashfree, PhonePe,
own delivery · US: USD, Stripe, PayPal, courier) · Payment · Platform (Android or
iOS: the status bar and the system's wording). Sample values the strip prints: sign-in code
`123456`, password `wrong` fails, offer code `DIWALI15` / `WELCOME15`, handover code `2580`
(the same code as the delivery app's prototype). The tracking screen follows
api/DELIVERY.md §7: steps, the rider's name, photo, vehicle and Call, the handover code, a live
map with the rider and the address, and an arrival time. The provider sheets (Razorpay,
Stripe…) are placeholders: "Drawn by the provider". The last choices persist in
`localStorage['df-shop-proto-v1']`.

What is drawn but not in the first release is listed in MISSING-FEATURES.md §5.

### Merchant mobile app — `mobile-app/merchant/`

`mobile-app/merchant/DF Store App.dc.html` is the merchant portal as an iOS and Android app
(`apps/ui/mobile-app/merchant`, planned). It decides **only the app shell**: header, bottom
tab bar per role, More, the app's Home and Storefront, bottom sheets, toasts and banners.

The other screens in that folder are older copies of the Store screens. They are kept only so
the prototype runs, and they are **not** a source: each screen's content comes from
`DF Store Prototype.dc.html` at phone width. The rules are in
`docs/mobile-app/merchant/DESIGN.md` §1.

Own delivery (#837): More has **Riders** for the Owner, and the controls strip has the Store prototype's **Own delivery** and **Delivery** selects. `SetRiders`, `SetOwnDelivery` and `OrderDelivery` are copied here from `designs/`, because `dc-import` loads screens only from the page's own folder.

### Delivery app — `mobile-app/delivery-partner-app/`

`DF Delivery App Prototype.dc.html` is the store's app for its own delivery partners (§14). It loads `designs/support.js` and `designs/assets/` and imports no screens, so the folder holds only that file.

---

## 2. Prototype controls

Every prototype opens with the same dark strip: `#14181F` ground, a mono
orange `PROTOTYPE CONTROLS` label, and 28px selects on `#232A33` with
`#3A424E` borders. It sits outside the product frame and is not part of the
design. Add a new state as a control option before adding UI to reach it.

| Prototype | Controls |
| --- | --- |
| Store | Role · Region · Plan · Store (stocked / empty / signup) · Partner support (no session, open, asks to make changes, changes allowed) · Scenario · **Own delivery** (on / no riders / limit reached / riders loading / riders error / not switched on) · **Delivery** (the first unshipped order's delivery state; the second is "Nobody accepted") · toggles (Languages, Currencies, Approval, Offline…) · Desktop/Phone · Reset data. URL parameters `region`, `role`, `plan`, `device`, `theme`, `screen`, `settingsTab`, `editId`, `support` and `sfTab` open a state directly (#286). On `screen=storefront` (Owner, stocked store) a **Storefront** control and `state` open the studio's and the publish gate's states (#487): `opening`, `queued`, `finishing`, `checking`, `ended`, `attach`, `edit-text`, `pages`, `preview-menu`, `end-links`, `links-ended`, `pub-checking`, `pub-refused`, `pub-refused-all`, `rolled-back` |
| Delivery app | Screen (Getting in, Home, before pickup, after pickup, History, Profile, Notifications, Account blocked) · State (per screen) · Payment (cash on delivery / paid online) · Android/iOS (permission wording). Position persists in `localStorage['df-delivery-proto-v1']`. Sign-in code 123456, handover code 2580 |
| Platform | Partner (Northstar live, Kaufladen draft / set up by DF / awaiting / sent back / just approved) · Role · Theme · Screen · Signed in · Invitation · Scenario |
| Admin | Signed in as · Theme · Environment · Screen · Data · Sign-in |
| Shop app | Screen · State · Store (India / US) · Payment · Platform (Android / iOS). URL parameters `screen`, `state`, `store`, `pay` and `platform` open a state directly (#854) |

**Device frames:** desktop fills the viewport. Phone is 375–390px wide,
780–800px tall, with a 8–10px `#14181F` bezel and a 28–40px radius. Platform
and Admin also have a narrow laptop frame (1100px / 1024px).

### Scenarios every prototype covers
Loading (skeleton), load error, save error, empty, not found, offline,
session expired. Store adds slow page, removed from store, invite and
expired invite. Platform adds paused, offboarding, closed, contract warning
/ grace / lapsed, payout failed, card declined, DNS failing. Admin adds
partial/stale data and every Microsoft sign-in failure (MFA denied, device
blocked, provider down, access refused).

---

## 3. How the Store shell works

### State lives in the shell; screens receive `app`
The shell's `renderVals()` builds one `app` object and passes it as
`app="{{ app }}"` to whichever child is showing. A child reads what it needs
and calls back through it. **A child never owns shared data.**

Key members of `app`:

- **Data:** `st` (full shell state), `products` (scoped to role), `allProducts`, `orders`, `collections`, `facets`, `menu`, `sizeCharts`, `exports`, `data(key)` for settings blobs (`storeInfo`, `shipping`, `people`, `warehouses`, `suppliers`, `brand`…)
- **Region:** `R` — the region pack (below); `fmt` formats money in the region's currency and locale
- **Permission:** `caps` — role and plan flags (`isOwner`, `isVendor`, `canEdit`, `canManage`, `P` = current plan, `trial`, `suppliersOn`…); `allow(key, label)` and `within(key, n, label)` gate a feature or a limit and open the upgrade prompt if not allowed; `paused()` lists products paused by a downgrade
- **Navigation:** `go(screen, extra)`, `openProduct(id)`, `newProduct()`, `openOrder(id)`
- **Mutation:** `set(key, fn)`, `saveProduct`, `updateProducts(ids, patch)`, `deleteProducts`, `addProducts`, `setCollections`, `setFacets`, `setPlan`, `setLocale`
- **Feedback:** `toast(msg, action?, fn?)`, `modal(spec)`, `closeModal()`, `upgrade(feature, plan)`, `upgradeTo`
- **AI:** `needAI()` checks the plan's AI mode and quota before a run; `aiLeft()` returns the label
- **Auth:** `signIn(role?)`, `signOut()`, `finishSignup(info)`
- **Profile:** `me` (the signed-in role's profile: name, email, phone, `tfa` of `off` / `sms` / `app`, backup codes) and `setMe(patch)`; `theme` and `setTheme`
- **Output:** `download(name, header, rows)` writes a real CSV (the shell's `dl`); `doc(spec)` opens a printable document (invoice, packing slip, label); `preview(spec)` opens the storefront preview
- **Work:** `startJob(job)`, `job` and `clearJob()` run a background job with its banner; `request(what)` sends a team request to the owner's Home; `removeSupplier(id)`; `logStock(entry)` adds to the stock history

### Regions
`REG(key)` returns a region pack; switching region rebuilds the whole store.

| | US | DE | IN |
| --- | --- | --- | --- |
| Store | Juniper & Co. | Leinen & Licht | Kesari Threads |
| Currency · tax | USD · sales tax, **excl.** | EUR · VAT 19%, **incl.** | INR · GST 5%, **incl.** |
| Compare price | MSRP — no made-up "was" prices | Lowest 30-day price, auto, not typeable | MRP — selling price can't exceed it |
| Product code | HTS, optional | CN, optional | HSN, **required** |
| Units · sizes | lb/in · S–XL | kg/cm · 36–42 | kg/cm · S–XL |
| Payments | Stripe, PayPal | Stripe, PayPal, Klarna, bank transfer | Cashfree, PhonePe, COD, bank transfer |
| Couriers | USPS, UPS, FedEx | DHL, DPD, Hermes | Shiprocket |
| Markets | US | DE, NL, AT, FR, IT | IN, AE |

**Rule:** any label that differs by country comes from `R`, never a
literal — `R.priceLabel`, `R.taxName`, `R.postalLabel`, `R.taxIdLabel`,
`R.codeLabel`. Offer wording comes from `DFOffers`.

### Plans
Defined once in `PLANS()`. Internal keys differ from display names — use
the name.

| Key | Name | Products | Staff | Notable unlocks |
| --- | --- | --- | --- | --- |
| `free` | Starter (Free) | 10 | 0 | 1 market/currency/language; "Powered by" badge; AI on your own key |
| `starter` | Growth | 100 | 2 | Own domain, import, reports, badges |
| `growth` | Growth Pro | 5,000 | 5 | Manager role, AI included (200/mo), Shopify import, A+ (50), video, export |
| `business` | Business | ∞ | 15 | **Suppliers**, 10 markets, duties, market domains, custom fields |
| `enterprise` | Partner | ∞ | ∞ | White label, partner features |

Plan states in the control: `trial` (day 3, full Business), `trial9`
(ends tomorrow), `trialEnded` (drops to Free and pauses extra products →
`PortalKeep`), `pastdue` (read-only everywhere).

### Roles and the left menu
| Role | Menu |
| --- | --- |
| Owner | Home, Orders, Customers, Offers, Abandoned carts, Reports · *Catalogue:* Products, Collections · *Your shop:* Storefront · *Admin:* Settings, Billing |
| Manager | Same minus the Admin group; Storefront is view only |
| Staff | Home, Orders, Customers, Offers (view only), Abandoned carts (view only) · *Catalogue:* Products, Collections (view only) |
| Supplier (catalogue) | Your products, To ship, Your sales, Your team (this supplier user is a Supplier admin) |
| Supplier (stock only) | Your products (stock only) |

Supplier roles exist only on Business and above; picking one on a lower
plan falls back to Owner with a toast.

---

## 4. Shared chrome (all three prototypes)

**App header** — 56px, same ground as the side bar. Left: logo (Shopevy
inverse, or the partner's mark and name when white-labelled) and a store /
partner switcher button. Right: Help link, then avatar (30px orange circle,
`#4A1B0C` initials) with name and role. Phone gets a 40px menu button.

**Side bar** — 232–248px, `#0A2A4A` (dark mode `#050D14`, or the partner's
brand colour when white-labelled). Admin collapses to a 64px icon rail on
narrow screens; phone turns it into an overlay drawer with a scrim.

- Group headings: IBM Plex Mono 10px, 0.12em, uppercase, `#B8C7D6`.
- Rows are **full-bleed** — no radius, no inset — so the hit target is the whole strip. 18px outline icon, 1.6px stroke. Hover is 6–8% white.
- **Active row:** 10% white ground + **3px `#EC844F` left marker** + white Manrope 700. Never an orange fill — orange means action, and an active row is a location. (Platform uses a 16% orange ground with the same marker.)
- **Badges:** small orange fill with a count — the one orange fill allowed in the bar, because it is work waiting. Every badge has a spoken label (`3 need attention`).
- **Notes:** `view only`, `stock only`, `7 days left` in 11px `#B8C7D6`, right-aligned.
- Items a role cannot use are **absent, not disabled**. Items that exist but can't be opened *yet* (during provisioning) show a padlock at 60% opacity. Locked means "not yet"; absent means "not for you".

**Banners** sit under the header, full width: provisioning, trial ending,
past due, offline, partner draft / awaiting approval / sent back, the
Platform "setting up for" session bar, and the Admin environment strip
(Production in red, with a warning that changes reach real partners; Dev, Feature or Local
in grey, decided on #65).

**Toast** — bottom centre, one line, optional action. 4.2s, or 8s with an
action (for undo).

**Modal** — one generic spec object: `title`, `body`, optional `input`
(with `label`, `placeholder`, `required`, `error`), `choices`, `confirm`,
`alt` + `onAlt`, `danger`. Use it for confirmations, upgrade prompts, and
single-field asks rather than building a bespoke dialog.

**Upgrade prompt** — every plan-gated control stays visible and opens
`upgrade(feature, plan)`: what the feature is, which plan has it, and the
price. Never hide a paid feature from the Owner.

---

## 5. Tokens

The product surfaces use the style-guide palette. Store screens use literal
hex (the most common are listed); Platform and Admin define CSS variables on
their root (`[data-pc]`, `[data-adm]`) with a `[data-theme="dark"]` override.

| Role | Light | Dark | Notes |
| --- | --- | --- | --- |
| Page | `#FDFAF7` | `#0A1622` | `--paper` |
| Card | `#FFFFFF` | `#12222F` | `--card` |
| Desk (behind the frame) | `#E8E2DC` / `#F3EDE8` | — | Outside the product |
| Heading | `#0A2A4A` | `#FFFFFF` | `--head` |
| Body | `#14181F` | `#D6DEE7` | `--text` |
| Muted | `#5A6472` | `#8A9AAB` | `--muted` |
| Strong secondary | `#434A55` | — | Table text, labels |
| Hairline | `#E8E2DC` | `#1E3242` | `--border` |
| Field border | `#D7D3CD` | — | Inputs and selects |
| Hover | `#F7F2ED` | `#16293A` | `--hover` |
| Side bar | `#0A2A4A` | `#050D14` | `--side` |
| Side bar secondary | `#B8C7D6` | — | 8.4:1 on navy |
| Link | `#B8541F` → `#8F4017` | `#EC844F` → `#F09A6D` | `--link`, `--link-h` |
| Focus | `#00519F` | `#2E7BD1` | `--focus`, and inside the side bar always `#2E7BD1` |
| Action | `#EC844F`, label `#4A1B0C` | same | The primary button |

**Status sets** — each is a bg / fg / border triple:

| | Light | Dark |
| --- | --- | --- |
| ok | `#EEF7F2` / `#1D6B47` / `#CBE6D6` | `#0F2A1E` / `#7FD1A5` / `#1F4A35` |
| warn | `#FFF6E5` / `#7A4B00` / `#F2D9A6` | `#2E2208` / `#F2C36B` / `#5A4212` |
| bad | `#FDECEC` / `#A1261B` / `#F3C7C2` | `#34110F` / `#F29A90` / `#5E231E` |
| info | `#EAF1F8` / `#00325F` / `#C6D9EC` | `#132B3F` / `#9CC3EC` / … |
| neutral | `#F1EEEA` / `#4A5360` / `#E0DAD3` | … |
| peach (vendor, warning, refusal) | `#FDF0E8` / `#8F4017` or `#6B3312` / `#F0D4BF` | `#2A1810` / `#EC844F` |

Suspended uses a solid `#A1261B` pill with white text.

### The action rule
Orange `#EC844F` with the `#4A1B0C` label is the primary button in both
modes. Hover deepens to `#D96C33` on light surfaces and lifts to `#F09A6D`
on dark ones. One filled button per view; everything else is an outline or
a text link. Orange is never body text on a light surface — use `#B8541F`.
Navy is headings, focus, charts and the side bar, not actions.

---

## 6. Type

Manrope (structure), Inter (prose and UI), IBM Plex Mono (eyebrows, codes,
IDs, badges). Loaded once per prototype from Google Fonts. The Platform
prototype also loads Nunito, Source Sans, Lora and DM Sans — **only** so a
partner can preview their own brand font in Branding.

| Role | Font | Size | Weight |
| --- | --- | --- | --- |
| Page title | Manrope | 24–28 | 800, −0.02em |
| Section / card title | Manrope | 16–20 | 700 |
| Big number | Manrope | 28–44 | 800, −0.03em |
| Body / table | Inter | 14–15 | 400 |
| Label | Inter | 13 | 600 |
| Help / meta | Inter | 12–13 | 400, muted |
| Eyebrow, ID, code | IBM Plex Mono | 10–12 | 400–500, 0.1–0.12em, uppercase for eyebrows |

Base: Inter 15px / 1.5 in the Store, 14px in Platform and Admin.
`text-wrap:pretty` on body.

---

## 7. Shape and layout

- Radii: 6px small controls, **8px buttons and fields**, 12px cards, 16px dialogs and the sign-in card, pills fully round, badges 5px.
- Fields 40px tall in consoles, 44–48px on phone and in auth. Buttons match field height.
- Content padding 28px desktop, 14–16px phone.
- Lists are tables on desktop and stacked cards on phone; the first column carries the name and a muted second line.
- Detail pages: title + status pill + actions row, then tabs, then cards in a 2- or 3-column grid (`repeat(n,minmax(0,1fr))`, collapsing to one column).
- Editors (product, offer, plan): long single column of cards on the left, sticky summary or preview on the right, sticky save bar that appears only when something has changed (`orig` snapshot compared to the draft).
- Shadows only on floating things — menus, dialogs, toasts.
- `gap` for spacing between siblings, never margins.

---

## 8. Screen patterns

**Empty states** explain what the screen will hold and give one action
(*Add a product*, *Load sample products*). A brand-new store and a
brand-new partner both have a complete empty path.

**Loading** is a skeleton in `--skel` shapes that match the real layout.
Never a spinner on a whole page.

**Errors** say what failed and what to do, in the place it failed. Field
errors under the field in `bad-fg`; save errors in a bar above the save
button; load errors replace the content with a retry.

**Read-only** (past due, lapsed contract, staff "view only") keeps every
screen reachable and every value readable, disables the controls, and
says why in one banner. Never a blank page.

**Destructive actions** go through `modal` with a `danger` confirm that
names the thing (*Delete 3 products*). Anything reversible offers undo in
the toast instead.

**Guided setup** — onboarding (Platform), signup provisioning (Store),
go-live checks (Admin) use the same checklist card: step, state pill, one
action per row, and a clear "what happens next".

**Staff sessions open the real portal in the same tab.** Admin (and the
Platform's own merchant impersonation) never renders another tier's screen
itself. Starting a session writes a record to `localStorage['df-imp-bus-v1']`
(with `ret`, the URL to come back to) and navigates to the target prototype
with `?imp=<id>`. Before leaving, the prototype saves its state to
`sessionStorage` (`df-admin-snap` / `df-platform-snap`) and restores it on
return, so sessions, activity and edits survive the round trip. The token stays out of anything shown on screen: the banner
shows only the host.

| Session | Opens | Host shown | Role in the portal | Length |
| --- | --- | --- | --- | --- |
| Partner-user impersonation | `DF Platform Prototype` `#/dashboard` | platform.dripfunnel.com | The user's role (Owner, Admin, Support, Finance, Read-only) | 30 min, extend once |
| Setup session | `DF Platform Prototype` onboarding, as staff | platform.dripfunnel.com | Staff setup powers: everything the partner's Owner can do **except** its payment method, payout details and ownership (ACCESS §8.2) | 2 h, no extension |
| Merchant-user impersonation | `DF Store Prototype` | partner's store host + store code; Shopevy partner → shop.dripfunnel.com | Owner / Manager / Staff | 30 min, extend once |
| Supplier-user impersonation | `DF Store Prototype`, Business plan | same as merchant | Supplier admin → catalogue supplier, Supplier member → stock only | 30 min, extend once |

**Corrected 2026-09-30.** The prototype's fifth row, a read-only *store support session*, is
**gone**: staff have no read-only route into a store, because the prototype's own note —
"banner only; saves aren't blocked yet" — is the whole problem with one. Staff impersonate,
with full access and a full audit trail. A read-only, **consented** support session into a
store still exists, but it is a **partner** capability governed by the merchant's *Settings ›
Support access* switch (ACCESS §8), not a staff one.

- **Setup sessions** are drawn here with no reason, ticket or re-authentication step. **The
  product requires all three** (ACCESS §8.2, confirmed 2026-09-30) — the prototype is wrong on
  this and the flow needs the same two steps impersonation has. **Super admin and Partner
  manager** may start one, not Support; one is open at a time per staff member, and a second
  attempt is refused. *Open setup session* sits on the partner header (there is no Setup tab, decided on #19); *Create partner*
  opens one as step 2.
- **In the portal**, `ImpBanner` shows a yellow striped bar with who you're
  acting as, who started the session, the host, a countdown and *End
  session*, plus a *Back to …* link that returns while the session keeps
running. *End session* closes the record and goes back. When the session ends it shows a full-screen "session ended"
  card with a ✕ (and Esc) that closes it, leaving the page as it is without a session (#1757). A reused or unknown link shows "This link no longer works". The
  prototype keeps its own sample partner and store; only the banner names
  the real one.
- **In Admin**, every page shows a strip for each session you have open
  ("…is still open · host · 28 min left"), with *Return to session* and *End*.
  The Impersonate → Sessions page keeps the full list.
- **Live sync, both ways.** Ending in Admin, ending in the portal, or expiry
  marks the record closed; the other side picks it up from the `storage`
  event and a tick. Admin writes `endedBy:'admin'`; the portal writes
  `'portal'` or `'expired'`.
- **Why same tab:** new tabs from the preview were blocked and threw errors, so every
  hand-off is a same-tab navigation. **This is a limitation of the prototype preview, not a
  product decision** (2026-09-30): the console opens the target portal in a **new tab**
  (FIRST-RELEASE.md §8), so staff keep their place in Admin. The `localStorage` bus and the
  `sessionStorage` snapshots are prototype mechanics for the same reason; the product holds
  the session on the server.
- **Create partner** asks when to send the owner invitation: *now*, *when
  setup is submitted* (`inv:'queued'`, sent automatically when the partner
  is submitted for approval) or *I'll send it myself* (`inv:'held'`). The product offers
  two: *now* or *hold* (decided 2026-09-30; "when submitted" was not adopted). It is a page
  at `/partners/new`, not a dialog, and lands on the new partner's page, where *Open setup
  session* starts step 2 with its own re-authentication (#61).
- The admin console has **no Setup tab** (decided on #19, 2026-09-30): the setup checklist
  is on the partner's Overview, and the session starts from the header. Saves in a setup
  session are logged as the staff member, tagged "Setup session".

Every action in any session is written to the activity log.

**Activity log** — who, what, where, when, result (`success` / `denied` /
`failed`), filterable. Present in Platform and Admin.

---

## 9. Content voice

Plain and specific. Talk to a shopkeeper, not a developer. Say what
happens next and what it costs. Numbers instead of adjectives.

- Label things by what they do for the merchant: *To ship*, *Choose what to keep*, *Who gets reminded*.
- Explain why a control is off: *view only*, *stock only*, *On Growth the AI runs on your own OpenAI or Anthropic key. From Growth Pro it's included.*
- Use regional words from `R` / `DFOffers`.
- Dates and times say which timezone (*New York time*).

**Never:** emoji, flag emoji (use text or inline SVG), countdown or scarcity
tactics, fake "was" prices, greyed-out menu items for things a role can't
have, orange fills on navigation.

---

## 10. Accessibility

- 2px focus ring in `--focus` with offset on every interactive element; `#2E7BD1` wherever the ground is navy.
- `aria-current="page"` on the active nav row; `aria-label` on icon-only buttons; `role="alert"` on error messages; `aria-haspopup` on menus.
- Dialogs close on Escape, trap focus, and return focus to the trigger.
- Hit targets 40px minimum in consoles, 44–48px on phone.
- Text 4.5:1 minimum. Status colours are always paired with a word, never colour alone.
- Theme choice persists (`df-admin-theme` in Admin).

---

## 11. Assets

- `assets/shopevy-logo.svg` (light grounds) and `shopevy-logo-inverse.svg` (dark grounds, side bar, header); `shopevy-mark*.svg` for the prototype strip.
- `assets/favicon/` — full favicon set: `round-light/dark`, `favicon-light/dark` at 16–512px, `apple-touch-icon-180.png`, `maskable-dark-512.png`. Every prototype links the round light/dark pair by `prefers-color-scheme`.
- `assets/icon-ink-512.png` — app icon shown in the Style Guide.
- `uploads/logo-light.png`, `logo-dark.png` — partner-brand samples for Branding.

---

## 12. Adding a new screen

1. **Store:** create `Something.dc.html` with a logic class that reads `this.props.app`. Keep local UI state (`tab`, `q`, `sel`, `draft`, `orig`) in the child; write shared data back with `app.set` / `app.update*`. Add the screen key to the shell's `nav`, `crumbs` and the `<sc-if>` mount list, and a scenario/control if it needs one.
2. **Platform / Admin:** add a route key to `NAV`, a permission to `CAN` / `PAGE_PERM` if role-limited, and dummy data to `partner-data.js` / `admin-data.js`.
3. Copy an existing screen's card, table and pill markup rather than inventing new ones.
4. Cover empty, loading, error and read-only before calling it done.
5. Check it at phone width via the Screen/Device control.

---

## 13. Known gaps

- Support sessions are read-only only in wording: the Store prototype doesn't block saves yet.
- The Admin prototype's **Environment** control offers only Production and Staging. The product
  has four environments, named by hostname (Production, Dev, Feature, Local; decided on #65), and
  the console builds those; the prototype is behind it.

---

## 14. Delivery app (`mobile-app/delivery-partner-app/DF Delivery App Prototype.dc.html`)

One build per store, in the store's brand (sample: Kesari Threads, accent `#B4532A` / ink `#FFFFFF` / tint `#F6E7DD`). No Shopevy branding, no "Powered by". Screens say **delivery partner**; the merchant portal says **rider** so they aren't confused with couriers.

| Screen | States |
| --- | --- |
| Getting in | `phone`, `code` (Resend after 30 s), `codeBad` (same message for wrong code and uninvited number), `tooMany` (after 5 wrong codes, wait 10 min), `profile`, `notif`, `notifSys` |
| Home | `offline`, `locAsk`, `locAlways` (iOS always / Android foreground notice), `locRefused`, `offers`, `taken`, `empty`, `current`, `offHB`, `noSignal`, `notifRefused`, `loading`, `error` |
| Before pickup | `normal`, `prepaid`, `handBack`, `noSignal`, `cancelled` |
| After pickup | `normal`, `prepaid`, `cash`, `code`, `codeWrong`, `codeLocked`, `done`, `failed`, `returnParcel`, `offlineCode`, `saved`, `sent`, `unconfirmed`, `recalled` |
| History | `normal` (20 + Show more), `more`, `empty`, `loading`, `error` — fee the customer paid, never pay or customer details |
| Profile | `normal`, `edit`, `del`, `delRefused` |
| Notifications | `lock` — offer, assigned by store, cancelled, recalled, taken (silent), Android online notice |
| Account blocked | `suspended`, `autoBack`, `tooOld`, `featureOff` |

Defaults chosen (card #837): one delivery at a time, offers pause while carrying; going offline before pickup hands back with a confirm, after pickup isn't allowed; the store confirms a returned parcel; History lists delivered, not delivered and recalled only; vehicle number not asked for bicycle or on foot; photo optional; offer countdown = the store's alert minutes; English only.
