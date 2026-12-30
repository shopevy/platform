# mobile-app/merchant: design

What the merchant mobile app looks like and how it behaves, and which prototype decides what.
Scope is [FIRST-RELEASE.md](FIRST-RELEASE.md); code structure is [ARCHITECTURE.md](ARCHITECTURE.md).

**Status: decided, not built.**

Last updated: 2026-12-30 (#2179: Shipping Xpress is connected and sent orders in the web portal, §Settings). Before: 2026-12-22 (#2131: no Your brand once the logo step is skipped on the web portal's Home). Before: 2026-12-10 (#1974: phone fields show the store country's flag and code). Before: 2026-11-17 (#1489: Shiprocket is connected in the web portal, not in the app, §Settings). Before: 2026-10-31 (#1078: the designer's Pages tab removed, §5). Before: 2026-10-21 (#513: the full storefront designer, §5). Before: 2026-10-19 (#509: Home and Reports, §3, §5). Before: 2026-10-19 (#508: Offers and Abandoned carts, §5). Before: 2026-10-16 (#505: Import & export, §5). Before: 2026-10-16 (#504: Payment setup, Shipping and Customer accounts, §5). Before: 2026-10-15 (#503: Orders and Customers, §5). Before: 2026-10-15 (#502: Settings, §5). Before: 2026-10-15 (#501: Collections, §5). Before: 2026-10-13 (#500: Products). Before: 2026-10-09 (#493: no Billing, offline banner, email links open the browser).

---

## 1. Which prototype decides

| Part | Decided by |
|---|---|
| **The app shell**: status bar, header, bottom tab bar, More, Home, the compact Storefront, bottom sheets, toasts, banners | `designs/mobile-app/merchant/DF Store App.dc.html` |
| **The content of every other screen** (Orders, Products, the product editor, Offers, Settings…) | `designs/DF Store Prototype.dc.html` at phone width (`device=phone`) |
| **Colour, type, spacing, radius** | `designs/Shopevy Style Guide.dc.html` and `designs/design.md` §5–§7, with the mobile sizes in §4 below |

The screens in `designs/mobile-app/merchant/` other than `DF Store App` are copies of an older
snapshot of the Store prototype (from about 2026-09-29). The main Store prototype
is newer, and it's the one [store/FIRST-RELEASE.md](../../ui/store/FIRST-RELEASE.md) was planned
against. Six of its screens aren't in the mobile folder at all: `PortalProfile`, `SetAccess`,
`SetDev`, `StoreActivity`, `StorefrontContent` and `VendorViews`. So screen content comes from
the main prototype.

The copies stay in the folder only because `DF Store App` loads its screens from there by name,
and it won't run without them. Its own README says not to build from them (decided 2026-10-08
on #490). Pointing the shell at the current screens would need shell functions it doesn't have
yet.

As everywhere (docs/README.md §3), `docs/` decides scope and rules and the prototype decides
behaviour. If the two prototypes disagree about behaviour, **ask; don't pick one**.

---

## 2. The shell

**Status bar and header.** The status bar and the header share the navigation colour: the
partner's primary colour when white-labelled, otherwise navy `#0A2A4A`. The header is 54 px:

- **At a tab's root:** a store switcher (the store's initials in a 32 px tile, then its name).
- **Deeper:** a back button labelled with the parent screen ("‹ Orders").
- **On the right:** the avatar (32 px orange circle in a 44 px target). It opens a sheet with
  My profile, Switch store, and Sign out ("Signs you out of every store on this device").

**Bottom tab bar**, per role. Items a role can't use are absent, never disabled
(design.md §4):

| Role | Tabs |
|---|---|
| Owner, Manager, Staff | Home · Orders · Catalogue · Offers · More |
| Supplier, orders tiers (`vendor-orders-read`, `vendor-orders-fulfil`) | Products · To ship · More |
| Supplier, `vendor-stock` and `vendor-catalogue` | Products · More |

A supplier who cannot read orders has no To ship tab and no Your sales item, because the API
refuses it every order query (ACCESS.md §5.2). The tabs and the More items are data in
`apps/ui/mobile-app/merchant/src/nav.ts`, one list per role and tier.

- **Active tab:** navy, weight 800, on a `#E3ECF5` pill. Inactive tabs are `#5A6472`, weight 600.
- **Badges:** counts of waiting work.
- **Catalogue** opens a segmented control: Products | Collections.
- The tab bar is hidden only in the full storefront designer.

**More** shows the person (initials, name, role and store), then two groups:

- **Your shop:** every menu item the role has that isn't a tab, such as Customers, Abandoned
  carts, Reports and Storefront; for a supplier, Your sales (the orders tiers) and Your team
  (a Supplier admin).
- **Account:** My profile, Settings (Owner only), Store activity (Manager only: the Owner reads the log in Settings), Switch store, Sign out. Billing is not in the
  app (FIRST-RELEASE.md §1).

In a development build a **Scenario** button opens a menu that picks which state, banner, role
and look the shell draws, so each can be screenshotted without a store in that state. It does
nothing in a store build.

A 58 px orange help button floats at the bottom right. It opens the **partner's** help centre
(SAAS.md §3.4), never Shopevy's.

---

## 3. App-specific screens

**Home** (`DF Store App`, `homeApp`):
- The big number: sales yesterday (a figure a currency) with today's order count; a seat without money reads today's orders (§5).
- **Needs you**: orders to ship, products to approve, low on stock, each with its count. When
  nothing is waiting: "All caught up".
- **Add a product**, the one filled button, for roles that can edit.
- **Latest orders**: the three newest, with "See all".

A brand-new store gets the main prototype's `PortalHome` instead: no order, and no product that the seat is told of (§5).

**Storefront** (`sfApp`):
- The live shop with a View button.
- **Change something:** a prompt to the AI designer makes a draft. The draft can be previewed,
  discarded or published. Publishing offers Undo in the toast.
- **Recent versions**, with Restore.
- Managers see it view only.
- "Templates and full designer" opens a **Best on the web** sheet. It offers to open the web
  portal in the phone's browser (§5), or "Open here anyway", which opens the full designer in
  the app.

---

## 4. Mobile patterns

- **Continue with Google** heads Sign in with an "or with email" rule, as PortalAuth `login` draws it, while the
  partner's Google sign-in is on and the build has its clients (#1048). Google's "G" keeps Google's four colours,
  which its branding fixes: the one place a colour isn't a theme token (`features/auth/googleMark.ts`).

- **Dialogs are bottom sheets**: top corners 24 px, a grab handle, full-width buttons 50 px
  tall, stacked with the confirm button on top. They follow design.md §4's modal spec (title,
  body, choices, one input, `danger`).
- **Toasts** sit above the tab bar: one line, an optional action (Undo), dark ground.
- **Banners** sit under the header, full width, in the portal's words (FIRST-RELEASE.md §3.3):
  provisioning, past due, trial, trial ending, trial ended, bandwidth at 80% or more, white
  label on, suspended, cancelled, a support session, offline ("You're offline. Changes need a
  connection.", decided 2026-10-09: no offline write queue in the first release,
  ARCHITECTURE.md §5). They carry no button, since plans and billing are not in the app (§5).
  While the phone is offline every button that saves is off. Trial ended, bandwidth and white
  label come from the Scenario menu only until the API sends the data for them.
- **Sizes:** hit targets 44 px or more; fields and buttons 44–50 px; content padding 16 px; list
  cards 16 px radius, quick tiles 14 px, buttons 12 px.
- **Lists are stacked cards**: the name, a muted second line, and the value or status on the
  right.
- **States**, as the prototype's Scenario control draws them: skeleton loading, "We couldn't
  load …" with a reference to quote to support, access denied (who can open it, and whom to
  ask), 404, session expired, removed from this store, invitation and expired invitation,
  offline, slow.
- **Native behaviour:** honour the safe areas, the system back gesture and button, and the
  keyboard (fields scroll into view). Light or dark follows the person's choice saved on
  their account (ui/README.md §4).

---

## 5. Where the app differs from the prototype

These follow decisions in `docs/`, so the prototype needs redrawing here:

- **Billing** is not in the app (decided 2026-10-09, FIRST-RELEASE.md §1). The prototype's
  Billing screen and its upgrade prompts aren't built. **Plan gates and plan banners** show their
  message with no buy or upgrade action. **Close my store** is at the end of Settings › Store
  info, Owner only.
- **The offline banner** says "You're offline. Changes need a connection." instead of the
  prototype's "Changes are kept on this device…" (§4).
- **Invitation and password-reset email links open the web portal** in the phone's browser, as
  today (decided 2026-10-09). Opening them in the app (universal or app links) would need files
  served on every partner's portal host, an API and hosting change that ARCHITECTURE.md §6
  doesn't list, so it is not in this release.
- **The help button.** The prototype opens `help.dripfunnel.ai/store`; the app opens the
  partner's help centre (white label).
- **Products** (#500). The prototype's **Change with a reason** holds the change until Save; the API applies it at once (`adjustStock`), as the web portal does,
  so the sheet says it is saved right away. The prototype's "much higher than usual" price check needs the store's other prices, which the app doesn't
  read, so only "Selling for free?" is asked. Quick edit and bulk actions are not
  on the phone (`designs/INCOMPLETE-FEATURES.md`).
- **Collections** (#501). The prototype's parts (Collections, Filters, Menus, Size charts) are a scrolling tab bar under the Catalogue segment. A menu item is changed from the sheet its row opens (move, nest, remove), not by four small buttons, and its desktop and phone previews stack. Changing a filter between shoppers and internal, and removing a menu item, ask in a sheet first, which the prototype does not. A size chart is a grid that scrolls sideways, and the size-chart limit and plan messages show with no "See plans" action, since plans are not in the app (§5). A supplier's own size charts are not in the app. A collection opens on its own screen with the shell's Back, not beside the list. Hand-picked products show what is picked above the search, and the live preview sits under the
  rules. Deleting asks in a sheet first, which says whether the collection is in the menu. A collection's image, SEO and sort order are not in the app.
- **Settings** (#502). The prototype's scrolling tab bar is a list of rows that each open on their own screen, as the card says, without the counts on its tabs. Dialogs are bottom sheets that say what a write does before it does it, and a refusal stays in the sheet with what was typed. A market opens on its own screen with the shell's Back, not beside the list. Currencies and languages are on Store info, as docs/ui/store/FIRST-RELEASE.md §15 has them, not on Markets as the card lists them. The time-zone list shows names, not the time now in each. A tax category and its rate are typed as a name and a percentage in two fields, not as "Books 7". Plan gates say "Not in your plan" with no "See plans" action, since plans are not in the app (§5). Not in the app: the shop's web address and Connect your own domain, a market's own domain and its duties (docs/ui/store/FIRST-RELEASE.md §15), and Catalogue's legal details, custom fields and plan meters, which wait for their API.
- **Orders and Customers** (#503). An order and a customer each open on their own screen with the shell's Back, not beside the list, and paging is "Show more". **Export** is on the phone, which the prototype hides there, and opens the share sheet with the CSV as text. Shipping is one sheet: quantities, a location, then a courier's label or tracking typed by hand. The prototype's "Send return label" is **Start return** (the API books no return label) and its refund and cancel reasons are the API's three. Mark as paid, Start return and Refund are absent, not disabled, for a seat that can't use them, as §2 says. A refund, a cancel and a group delete say what they do before they do it. Adding a customer is one sheet, not two steps; the address is typed as its parts, and a group is deleted from its menu, not from the rename dialog. A group toggle and a tag removal save at once with a toast. A label can be booked only by a seat that can read the connected couriers (the Owner); the label file and "Print label" are not in the app. Supplier seats get no Orders here (their To ship is #506, below).
- **Payment setup, Shipping and Customer accounts** (#504). Each is a Settings row that opens on its own screen, like the rest of Settings. **Stripe connects on the web portal:** Stripe's way back lands on a web page the app cannot catch (no app links, above), so the button says so and opens the portal's Payment setup in the phone's browser, and the app reads the setting again when the person returns. The other providers take their own named keys, not the prototype's one "API key". The prototype's courier "Fix" is Connect, since the couriers are the partner's accounts and take no key; **Shiprocket is the exception** (#1489): it takes the store's own API user, so the app says to connect it in the web portal, where the form is, and offers no Connect or Fix for it. **Shipping Xpress** is the same, on an API token; orders are sent to it from the web portal only, and the app shows them waiting for a tracking number. Shipping lets the courier's rate, a flat rate and collection in person be on together, as the web portal does, and a delivery list is **pasted** as codes, not uploaded as a file. Collection hours are one field, not a dialog. A change that alters what shoppers see or pay says so first, in a sheet or under its Save. Customer accounts sends codes by text only, as the API does (the prototype's WhatsApp waits for a sender), and says "your platform's" text-message account, not the partner's name.
- **Import & export** (#505). The prototype's `CatImport` has no column mapping and neither does the API, so the file's columns must match the template; a file that doesn't says which are missing. The file is picked with the system document picker, and an export, the template and the file of problems open in the share sheet as text, as in #503. **Connect Shopify** opens the browser (the approval ends on the portal's page, which asks for a sign-in the app can't pass on), and the app reads the connection again when the person comes back. The shell's banner and toast for a run the person left aren't built; the run is found again on the screen.
- **Supplier views** (#506). The prototype's `VendorViews` has Your sales and Your team only; To ship is `PortalOrders` as a supplier, which the phone draws as stacked cards like Orders, without totals, payment or the store's other suppliers. An order opens on its own screen under the To ship tab with the shell's Back. **Sales** shows each sold line as a card (the prototype's table), with Show more for the API's pages and the supplier's own orders export; its dates are UTC, since a supplier reads no store settings. **Your team** is the Settings › People rows: a menu per person opens the sheet that says what it will do first (making an admin or a member, removing, resending, cancelling), and the last admin's menu only says why nothing can change. The prototype's filter chips on Your sales (All, Not delivered yet, Returned) are not built: `mySales` has no filter and answers no part state, so a line says Sold, "n of m refunded", Refunded or Cancelled (FIRST-RELEASE (store) §17). A supplier's returns and refunds are not in the app: the card's scope is To ship, Your sales and Your team.
- **Offers and Abandoned carts** (#508). The prototype's Offers table is stacked cards with the row's actions behind "⋯", a floating Create offer and the filters as chip rows; an offer opens on its own screen with the shell's Back. The editor is one page of sections under a collapsible summary (the prototype's side summary), dates are a typed date and 24-hour time on the store's clock (no date picker dependency), and Save asks Start now / Schedule / Keep off in a sheet. A code is shared through the system share sheet, and a run of single-use codes opens as CSV text in it, as in #503. Not built: recipes, Check a code, an offer's results, the "What shoppers see" tab, stacking checks and creating a customer group from the editor. Carts is stacked cards under a Carts | Reminders segmented control; "ago" reads from a duration ("25 min ago"), there is no reminder preview pane or bulk selection, Resume reminders asks in a sheet first, and plan gates say what the plan lacks with no upgrade action, since plans are not in the app (§5).
- **Home and Reports** (#509). **Today’s sales:** the Store API has no figure for today (`home` answers yesterday, the day before and the 7-day average; `report` takes 7, 30 or 90 days), so `homeApp`’s big number is **sales yesterday**, as the web portal’s Home has it, with "N orders today" under it; a seat without money (Staff) reads today’s orders instead. **New or active:** `PortalHome` until the store has an order or the API tells the seat a product exists (`home.setup.products`, which only a seat that edits the catalogue is told), so Staff of a store with products and no orders still see `PortalHome`’s "No orders yet". Needs you has the three items DESIGN §3 lists, each opening its list on the chip that matches (`/orders?filter=TO_SHIP`, `/catalogue?filter=pending`, `/catalogue?filter=low_stock`); payments to collect and a courier that stopped working, which the web’s Home also lists, are not in the app. `PortalHome` keeps the old checklist, with no Skip (FIRST-RELEASE (store) §5, #719), and the locale line only for the Owner, opening Settings › Store info. **Reports** (More › Reports, Owner and Manager) is the stacked panels of `PortalReports` at phone width under a 7 | 30 | 90 days control, with a currency row when the store sold in more than one, each panel’s Export and Export all, and the custom report builder as two bottom sheets (rows, then columns); there is no tab bar, which the prototype does not draw (decided on #509). A file opens in the share sheet as CSV text, as in #503. Below Growth the locked view names the plan and has no See plans action, since plans are not in the app (§5); a Manager is told to ask the owner.
- **Developers** (#510). The prototype's `SetDev` is one page; the phone's API keys are a list of stacked cards whose actions (Rotate, Revoke) are behind a menu, and Create is a sheet. **Not drawn:** the storefront key and "Websites allowed to use it", which the Store API neither reads nor changes. **The secret is shown once** in a card above the list with **Copy**, which puts it on the clipboard (`expo-clipboard`) where Offers' code and the exports use the share sheet, because the share sheet would offer a live secret to every app; the text is selectable too, and leaving the screen drops it without a prompt. The tab sits under Settings like the others, not in a folder of its own.
- **Apps** (#800). The prototype's `SetDev` apps page is a list of cards with Open app and Remove; the phone draws the same cards. "Add an app" takes the install link in a sheet and the consent screen is a second sheet (a write that answers `null` keeps the sheet open for the step). The app is named by its id, the first UUID in an https link (decided on the web portal's #333). "Open app" is a link to the app's own site, only when it is https; nothing of the app runs on the phone.
- **Support access and the banner** (#801). The prototype's `SetAccess` support page is a switch, a list of how a session works and a log table; the phone draws the switch as a row, the log as stacked cards (who, why, when, and whether they could change things) with "Show older", and turning support off asks first. The prototype's banner has no Allow or Deny; the phone adds them under the banner's text for an Owner or a Manager when support asks to make changes, each behind a sheet that says what it does, and the banner reads "Changes allowed" once allowed.
- **Activity log** (#802). The prototype's `StoreActivity` rows are stacked cards on the phone, each opening in place for its changes, reason and links; the Person filter is a field that opens a sheet, "What" is chips, and Search is a field. "Show older" replaces scroll-to-load. The Manager reaches the log from More › Account as **Store activity**, since Settings is the Owner's. Export CSV (#1027) is the Owner's and opens the share sheet with the CSV as text, where the prototype's toast says a link will be emailed; a Manager sees it off with the reason, as the prototype does.
- **Close my store** (#511) is the last card of Settings › Store info (`features/settings/store/CloseStoreCard.tsx`), Owner only because the whole tab is. It reads the plan on its own (`subscription`), so a failed read leaves the cards above working, and opens bottom sheets in the web flow's steps and wording: what closing does (a paid plan sells until its period ends, a trial or free plan closes at once; everything kept 90 days), Download my data first (`exportStoreData`, its three parts read back until none is still queued, each shared as CSV text through the share sheet, as in #503), the confirmation that restates the consequence, and closed (`cancelStore`). The prototype's "Move to Free instead" is not in the app, since plans are not (§5). **After closing the person stays signed in**: `cancelStore` only makes the store cancelled and read-only, the API ends no session (SAAS.md §4.2), and the cancelled banner promises export until the paid period ends, so a closing store's card says until when and keeps Download my data. The prototype says 30 days where the web and SAAS.md say 90.
- **Phone numbers** (#1974). The prototype writes the number whole (+91 98450 11234); every phone field but sign-in, sign-up and two-step setup shows the store country's flag and code in front of the number instead, as the shop app's prototype draws it, and saves E.164. A number typed with another `+` code is kept whole.
- **Storefront** (#512). The prototype's grey "live shop preview" block is not drawn: the Store API has no picture of the live shop, and an in-app web view of it is ruled out
  (below), so the card is the address, Live, the last change and View. The prototype's Preview and View toasts are the browser opening: Preview opens the draft's signed
  `previewLink` and View the shop's address, both in the phone's browser, never a web view (storefront AI-STUDIO.md §8, PREVIEW.md §5). Discard asks first, which the prototype doesn't (FIRST-RELEASE (store)
  §14), and Publish says what it does and what it costs before it starts, then shows its steps and ends in the toast with Undo, which is `goBackToVersion` to the version that was live, as Restore is.
  A Manager sees the live shop, the versions and Best on the web, and the notice says to ask the store owner, since the app doesn't know the owner's name. A store with no site yet, or one being
  made, shows a notice and Best on the web only: choosing a template is the web portal's. **"Open here anyway"** opens the full designer (#513, below).
  Recent versions are the API's first three. Not in the app: Publish everything before this change, End all preview links, and a pasted image or website address for the designer.
- **The full storefront designer** (#513). "Open here anyway" opens `PortalStorefront` at phone width, with the tab bar hidden (§2). The Owner first sees **Your brand** (shop name and logo are required; not shown once the logo step is skipped on the web portal's Home, #2131; the home page's title and description are saved before the brand, since they are Search and sharing's), then the gallery until a template is picked (a tile with its name, since the API offers no picture; picking asks "Keep my words" or "Use template text" only when a site exists), then **Design | Journal | Site settings** as a scrolling tab bar. The studio, and each post, open on their own screens with the shell's Back. A Manager sees every part and changes none ("You can look, but only the store owner can change the storefront."), and a store that is view-only for payment likewise. **The studio's frame is AI-written code on the store's preview origin** (storefront AI-STUDIO.md §1, §8), so it is a private web view (`react-native-webview`) on the `frameUrl` that `studioSession` answers (https, under `/__studio/{session}/`, never the portal's host), with no cookie, token, injected script or `onMessage`, and it is refused any address outside its own session where the web view asks, and put back at the session's page where it doesn't (an Android redirect or sub-frame), with a dotted or encoded path never taken for a page (decided on #513: the smallest way that keeps the rule). It posts nothing and hears nothing, so the prototype's **Edit text** and the picker following the frame's own links are not on the phone; the page picker moves the frame by its address. The session is **renewed every 2 minutes** and when the app comes back to the front (AI-STUDIO.md §9; the card's 5 minutes is the session's life), and a refused renewal shows "Your studio session ended" with **Reopen**. The prototype's Chat | Preview are two panes of the one session. The chat takes words and a website address, not a picture (uploads are the brand's logo and favicon only); Journal takes headings, text, questions and answers and products, and keeps a photo, cover, tags, author and date a post already has without adding any. The Pages tab was removed on #1078. Site settings is Brand and Search and sharing. **Not in the app:** Domains, AI and build minutes, Version history, the catalogue Publish now bar, End all preview links, pictures in the chat or in a post, translations of a post, and scheduling a post, all on the web portal.
- **"Email me a link"** (decided 2026-10-08). The prototype's Best on the web sheet offers to
  email a link to the web portal. The app instead **opens the web portal in the phone's
  browser**, on the partner's portal host. "Open here anyway" stays. Emailing
  a link would need a new Store API call, and the API isn't changed without permission
  (ARCHITECTURE.md §1).
