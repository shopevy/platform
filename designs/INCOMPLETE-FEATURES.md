# DF Store: incomplete features

This lists what the DF Store prototype starts but doesn't finish:

- actions that only show a toast,
- promises the UI makes with nothing behind them,
- flows that stop partway,
- things that contradict each other.

Features with no design at all are in [MISSING-FEATURES.md](MISSING-FEATURES.md).

Last updated: 2026-12-18 (#1949: PortalBilling's add and change card are built). Before: 2026-12-07 (partner sign-up and Go live are not in the DF Platform prototype, §6). Before: 2026-12-03 (#1880: the DF Platform prototype draws Plans as one list, §6). Before: 2026-11-16 (#1507: the portal builds the WhatsApp and SMS code states, PortalAuth, PortalProfile). Before: 2026-11-16 (PortalAuth: sign-up's number step and codes by WhatsApp first). Before: 2026-11-12 (#1404: Change mobile number is built, the prototype only toasts). Before: 2026-11-09 (#1367: a supplier sees its own lines' answers, the vendors note). Before: 2026-11-02 (#1008: 2-factor optional for everyone, Owners included, Sign-in). Before: 2026-11-01 (#1147, §1 #14: a country code beside every mobile number). Before: 2026-11-01 (#1117: per-version compare price and cost). Before: 2026-10-05. ~~Struck-through~~ items are now designed in the prototype. Line numbers refer to the files in this folder. "Toast only"
means the button shows a message and nothing else happens.

Everything in the prototype is dummy data. This list covers **design** gaps, meaning things
a developer can't build from the prototype without making a decision first. It doesn't list
the missing backend.

---

## 1. Cross-cutting

| # | Issue | Evidence |
|---|---|---|
| 1 | ~~**Upgrade prompt names the wrong plan.** `app.upgrade(f)` drops the plan key. Any caller that passes a text label falls through to "Partner · Talk to us". This affects Reports, Remove "Powered by", more products, 25 photos, A+, more size charts and Catalogue settings.~~ | `DF Store Prototype.dc.html:610`; PortalReports:61, PortalStorefront:133, CatEditor:524/814/833, CatSizeCharts:101, CatSettings:87/123 |
| 2 | ~~**Plan names mixed up in the copy.** The internal key `starter` is shown as "Growth", and `growth` as "Growth Pro". Offers and Carts gate at Growth Pro but say "Growth". "Growth allows 5,000 / 25" should say Growth Pro. "Own domain is on Starter" should say Growth. Billing says "Enterprise", but that plan is called Partner.~~ | Offers:199, CatEditor:524/752, CatImport:169, CatSizeCharts:101, SetStore:90, PortalBilling:64/92, shell:588 |
| 3 | ~~**Trial length differs across screens:** 10 days (Pricing), 14 days (sign-up), about 15 days (CatSettings "until 12 Oct").~~ | PortalAuth:73/107, CatSettings:118 |
| 4 | ~~**Shopevy prices always in ₹**, even for the US and DE stores.~~ | shell:506, PortalBilling:59 |
| 5 | ~~**No dark mode** in the Store. Platform and Admin have it. The Store hard-codes hex colours.~~ | design.md §13 |
| 6 | **Loading, error, not-found and denied states are generic**, in the shell only. No screen has its own error state. The offline state is honoured only in CatEditor, OfferEditor, Offers, Carts and CatImport. | shell Scenario control |
| 7 | ~~**Read-only (past due) isn't enforced everywhere.** Import still adds products. A+ still publishes. Catalogue settings still save.~~ | CatImport:142, CatAPlus, CatSettings |
| 8 | **No Store activity log**, only per-object histories. | — |
| 9 | ~~**Pricing page disagrees with the app.** It lists "Discount codes" and "Abandoned-cart emails" as *Planned*, but both are fully designed. It says the Growth Pro card includes suppliers (they are Business only). The FAQ puts AI on the wrong plan. There are no rows for the Offers limits the app enforces.~~ | `DF Store Pricing.dc.html:100/120/124/138/141` |
| 10 | ~~**Pricing's "Sign in" and "Start free" links** point at `DF Catalogue Prototype.dc.html`, which doesn't exist.~~ | Pricing:26; design.md §13 |
| 11 | ~~**Links that go nowhere.** "Edit branding" (white-label banner) and the `brand`, `plans` and `partner` routes land on the "isn't part of the Catalogue prototype" placeholder.~~ | shell:148/391/560 |
| 12 | ~~**Four unmounted files.** Decide whether to keep or delete `PortalBrand`, `PortalPartner`, `PortalPayouts` and `PortalPlans`.~~ Deleted on #183: the shell links to the Platform prototype for brand, plans and partner. | design.md §1 |
| 13 | ~~**Open decisions still unresolved:** what a supplier may see of a customer, who owns refunds across suppliers, whether editing an approved product sends it back for approval, what happens to a removed supplier's products, and whether 2FA applies to Owners only or to everyone.~~ | uploads/DESIGN-BRIEF.md §4 |
| 14 | **Mobile number fields are one box** (PortalAuth, PortalProfile, SetRiders, SetStore, customers, brand; the DF Storefront prototype's Contact and sign-in too). The built portal and storefront show a country code dropdown, starting in the store's country, beside the number (decided 2026-11-01); the prototypes still need it drawn. | PortalProfile:21; DF Storefront Prototype:578, 686 |
| 15 | **Account › Your details › Change mobile number only toasts** ("We'll text a code to the new number (prototype)"). The built storefront shows **Add** or **Change**, then a number field with a country code, then a 6-digit code field with "Save number" and "Use another number" (decided 2026-11-10 on #1404). The email's and password's Change buttons are still toasts. | DF Storefront Prototype:748 |

---

## 2. By screen

### Sign-in and sign-up (PortalAuth)
- ~~"Use a backup code instead" and "Contact support" are toast only (:115).~~
- ~~There is no screen to set up or turn off two-step sign-in, and only SMS codes are supported.~~
- Sign-up never asks for country, currency or language. That is left to a card on Home.
- Sign-up step 4 always asks for a number and says "We text you a code". The docs ask for the number only while the partner's WhatsApp is on and send every portal code by WhatsApp first, "Send by SMS instead" after 20
  seconds (ACCESS §4, decided 2026-11-16). The docs win. **The portal builds these states and the prototypes don't draw
  them** (#1507, no prototype by decision): sign-up numbered as three steps with WhatsApp off, the store step then
  "Create my store"; one code panel on su4, the sign-in code (`tfa`) and the enrol view, and PortalProfile's phone set-up:
  "We sent a code to WhatsApp on •••• 1234", a 20-second countdown, then "Send again on WhatsApp" and, while SMS is on,
  "Send by SMS instead", then "Sent by SMS to •••• 1234"; PortalProfile's Two-step sign-in offers only the authenticator
  app with both channels off and says a phone method's codes are paused.
- ~~An invitation always assigns the Staff role, whatever the inviter chose.~~
- ~~The "Privacy" and "Help" footer items aren't links.~~

### Home (PortalHome)
- ~~The "Choose how you ship" and "Make your storefront yours" checklist items are hard-coded to not done, so they never tick (:137–138).~~
- "Average order · last 7 days" is calculated over all orders (:110).
- "Returning customers" is calculated wrongly (order count minus unique emails).
- "Restock" and "Fix" open Products without applying the matching filter.

### Orders and Customers (PortalOrders)
- ~~Print packing slip, Print invoice and Export are toast only (:191, :228).~~
- ~~The restock tick box on a refund doesn't change stock.~~
- ~~The courier booking and label promise ("Filled in when the courier books it") has nothing behind it. When the tracking number is left empty, a random one is made up.~~
- ~~Clicking a customer on an order opens Customers without selecting that customer (:215).~~
- ~~Customers is a read-only list built from orders:~~
  - ~~no create, edit, groups, tags or notes;~~
  - ~~no export;~~
  - ~~no consent information.~~
- The order's Payment totals draw "Includes {tax}" as its own row above Total (:356). The built portal puts inclusive tax beside the label instead, "Total (Inclusive of ₹26.14 tax)", and keeps a "Tax" row above Total only where tax is added (#1412). The prototype is not redrawn.
- ~~**Returns and cancellations across suppliers:** the brief leaves these undesigned on purpose. They still need a decision.~~

### Offers and Offer editor
- "See orders with this offer" opens the unfiltered Orders list. Orders has no filter by
  offer (Offers:311).
- ~~Export uses, Download codes, Download QR and bulk Export are toast only (Offers:313).~~
- ~~The customer groups used by offers (VIP, Wholesale) are seed data. No screen manages them, although OfferEditor:160 says "Add people to groups on the Customers screen".~~
- ~~"Specific customers" offers the 5 seed names, with no customer search.~~
- The rule "percentages only in multi-currency stores" is switched off in the code
  (`const dis = false`, OfferEditor:429), but the spec note describes it.
- ~~The schedule uses "store time zone from Settings › Store info" (:301). **That field doesn't exist.**~~
- US tax in the test cart and receipt is hard-coded to Ohio 7.25% (`offers-lib.js:148`,
  OfferEditor:538).
- ~~On an edit conflict, "Load their version" is toast only (:543).~~
- An offline draft is saved but never reloaded.
- A plan without Offer results shows a locked "Results are on Growth Pro" panel on the offer page (Offers:121, `resLocked`). The built portal leaves the Results section out, for everyone (OFFERS-DESIGN U4, #1861). The prototype is not redrawn.
- In the storefront cart mock, "Apply" and "Checkout" are static text.

### Abandoned carts (Carts)
- ~~"View order" opens the Orders list rather than that order (:339).~~
- ~~"View customer" doesn't select the shopper (:440).~~
- ~~"Send me a test" and Export are toast only (:465).~~
- Bulk send never includes a discount code, although a single send can.

### Reports (PortalReports)
- ~~Custom reports is toast only: "builder opens (demo)" (:62).~~
- ~~Every export is toast only.~~
- There is no traffic or conversion data ("Visitor sources need analytics — not shown", :57).
- ~~The locked view has upgrade bug #1.~~

### Products (CatList)
- The supplier filter options are hard-coded (Northwind, Sanganer).
- The "Not in French" chip is hard-coded to French.
- Quick-edit stock only writes to the default warehouse.
- ~~The checklist items "Choose how you ship" and "Set up your store details" are toast only (:335/338).~~
- ~~Supplier bulk Export is toast only (:310).~~
- ~~Export has no plan gate, but Pricing puts Export on Growth Pro.~~
- There is no bulk selection on phone.

### Product editor (CatEditor)
- ~~**Stock history:** stock changes ask for a reason, "Shown in the stock history" (:819). No stock history exists anywhere.~~
- ~~**Reserved stock:** "2 reserved for orders" is fixed text (:154).~~
- **Stock across warehouses:** only two hard-coded locations, and only for products without
  variants. Variants have a single stock number.
- ~~**Per-market fixed price:** SetMarkets says to set it on each product (:95). The editor has no such field.~~
- **"More options … where it ships"** (:697): there is no such control.
- ~~**Product types:**~~
  - ~~Services are toast only, "not in the first release" (:732).~~
  - ~~Digital downloads have no file upload.~~
  Drawn on #286: download (a file or a licence-key pool), service (duration and location, no booking) and gift card (amounts, expiry, cards issued) in `CatEditor`.
- **Translation:** only into French, even when Settings adds another language.
- **Barcode:** the import template has a barcode column, the editor has none.
- **Per-version values:** a version has no weight of its own. ~~Compare price and cost~~: built
  in the portal on #1117 (each version's "More" and "Set values for all…"), not drawn here.
- **AI and lookup helpers are placeholders:**
  - "Write it for me" returns canned text.
  - "Suggest a translation" uses a small word list.
  - HS/HSN "Find" is a regex guess.
- ~~**Edit conflict:** "Review her changes" is toast only (:520).~~
- **Photo upload** is simulated.

### A+ content (CatAPlus)
- The module limit is hard-coded (`trial ? 10 : 7`, :76) instead of coming from the plan.
- There is no image upload or crop, although the panel promises a crop tool (:53).
- Feature items, gallery, box and video contents can't be edited.
- The comparison chart uses fixed rival products (:94).
- ~~"Save draft" saves nothing (:124).~~
- The "shared" Brand story block has no sharing logic.
- ~~There are no role or read-only checks.~~

### Collections, Filters and Menus (CatCollections, CatSizeCharts)
- Price-range rules "aren't possible yet" (:79).
- Filters can't be deleted, only their values.
- Collections have no image, no SEO fields and no product sort order. (The image is built without a drawing: docs/ui/store/FIRST-RELEASE.md §12.)
- Menus:
  - one main menu only;
  - items can only be collections;
  - two levels at most.
- Size charts: "+ Other size systems" makes up the numbers.
- ~~The size-chart limit copy names the wrong plan.~~

### Import and export (CatImport)
- ~~**Leaving the page stops the import.** The screen says "You can leave this page" (:77), but `componentWillUnmount` stops the run (:101).~~
- The file picker is a demo with canned rows.
- ~~Template, error-file and export downloads are toast only (:159).~~
- ~~The warehouse choice lists only the two hard-coded locations.~~
- ~~There is no read-only check and no plan gate on export.~~
- There is no column-mapping step, no image ZIP and no customer or order import.
- The prototype draws "Bring products from Shopify" with **Connect Shopify** only. Decided 2026-11-02 on #1178: the option reads **Import from Shopify** with two tabs, Connect Shopify and **Import CSV from Shopify** (a required Products CSV, an optional Inventory CSV, and on confirm a warehouse per Shopify location). Connect Shopify is switched off until #1162 works. The docs win (CATALOG-DESIGN K1, K12); the prototype is not changed.

### Storefront (PortalStorefront)
- ~~The AI can edit **only the hero section** (headline, subheading, button, colours).~~ Redrawn 2026-10-08 so every part of the page can change. The drawing still models changes as site JSON (`storefront-lib.js`); what is built is Plan A, where the AI writes theme code (storefront ARCHITECTURE §1).
- ~~"Go back to this" (revert) doesn't really restore that version (:131).~~
- ~~"View live site" is toast only (:133).~~
- ~~There is no page, header or footer editing.~~ Redrawn 2026-10-08.
- Decided 2026-10-08 on #470 and not drawn yet (FIRST-RELEASE §14 gives the wording):
  - the **"Your brand"** step before the gallery, and Site settings › **Brand**;
  - the **Journal** tab (the new file has only Design and Site settings; `StorefrontContent` holds its drawing; the **Pages** tab was removed on #1078);
  - the catalogue **Publish now** bar on the Design tab;
  - ~~**Open preview ↗** in the studio's top bar.~~ Drawn on #487, with **End all preview links** in its menu.
- Decided 2026-10-08 on #470 ("Plan A": the AI writes theme code), drawn on #487 (FIRST-RELEASE §14; each under `?state=`, design.md §2):
  - ~~images and a website address in the chat, and **Edit text** in every language;~~
  - ~~the page picker listing every page of the store, the AI's own pages included (the drawing has Home, Product, Cart, About, Contact);~~ Pages the drawing has no site JSON for show a plain page in the template's look.
  - ~~the sandbox's states: "Opening your studio…", "You're next — about N seconds", "Finishing your previous change…", "Checking your change…";~~ and the session ended state with **Reopen**.
  - ~~the publish gate: "Checking your site…", a refused publish with **Publish everything before this change**, a publish rolled back after going live;~~
  - ~~**End all preview links**, its confirmation and "Preview links ended".~~
  - the drawing still renders site JSON (`storefront-lib.js`); that is how it draws, not what is built.
- The queue, "Finishing your previous change…", a refused publish and a rollback are reached only through `?state=`; nothing in the drawing makes them happen.
- Decided 2026-11-01, not drawn: Your brand and Site settings › Brand no longer ask for primary and secondary colours
  (the look is changed in the studio), and the Journal tab is called **Blog** (FIRST-RELEASE §14).
- "View live site" is still toast only.

### Settings
- **Tab host (PortalSettings):**
  - ~~CatSettings still has its own unused tab bar showing the placeholder text (CatSettings:95).~~
  - There are no tabs for notifications, checkout, policies, domains, API or time zone.
- **Store info (SetStore):**
  - ~~Logo "Replace" is toast only (:99).~~
  - ~~Connecting your own domain shows a CNAME and then a toast. There is no verify → certificate → live status. The brief says this is a multi-day asynchronous flow.~~
  - ~~There are no time zone, unit or order-number fields.~~
- **People and Suppliers (SetTeam):**
  - ~~Resend invite is toast only (:64).~~
  - ~~There is an unused `invite` function with an empty handler (:50).~~
  - ~~A supplier invite asks for the company and access level but **never for the first user's email**, although the brief says it creates the supplier and their first user.~~
  - ~~Supplier users can't be managed one by one.~~
- **Payments, Shipping and Warehouse (SetOps):**
  - ~~The courier "Manage" button (pickups, labels, tracking) is toast only (:70).~~
  - ~~"Test all" is toast only.~~
  - ~~Uploading a postcode list makes up "1,240 codes" (:72).~~
  - ~~"Save invoice settings" doesn't save (:95).~~
  - ~~Pickup promises "address and hours show at checkout" (:61), but there is no hours field.~~
  - ~~Warehouses can't be edited, renamed or deleted.~~
- **Catalogue (CatSettings):**
  - ~~Badges can be switched on, but nowhere defines or assigns them.~~
  - ~~There are no read-only checks.~~
- **Markets (SetMarkets):**
  - ~~"Its own domain (Business)" has no domain field (:41).~~
  - ~~The duties toggle has no settings behind it.~~ Both apps hide it until checkout charges duties (docs/ui/store/FIRST-RELEASE.md §15).
  - ~~The country list is hard-coded to 13 countries.~~

### Billing and plan changes (PortalBilling, PortalKeep)
- ~~Invoice PDF, export and "Change card" are toast only.~~
- ~~The card form asks for a raw card number in a plain text field (:101). It needs a hosted payment field so the card number never touches Shopevy.~~
- ~~"Download my data first" also starts closing the store (:102).~~
- ~~There is no billing address or GST/VAT number for Shopevy's invoice. It exists only in the unmounted PortalPayouts.~~
- ~~A plan change shows no proration.~~
- ~~PortalKeep asks the merchant to keep one courier, but never applies that choice. Only payment gateways get switched off (:66).~~
- **Razorpay plan billing (#1744):** the "Approve your renewal" banner (`approveDue`) is not built; Razorpay renews the subscription itself. ~~"Change card or UPI" / "Add card or UPI AutoPay" (`canAddCard`)~~: built on #1949 as **Update card** and **Add card** (the card's words), Add only in the trial, in Razorpay's own form rather than the prototype's inline fields (SAAS §7.4).
- ~~**Stripe plan billing (#1943):** changing the card of a running subscription on the partner's Stripe isn't built.~~ Built on #1949: Update card is Stripe Checkout in setup mode (SAAS §7.5).

### Shell
- ~~"My profile" is toast only (shell:635). There is no screen for name, email, password or two-step sign-in.~~
- ~~"Ask Farhan for access" and "Send request" (upgrade request from a Manager) are toast only.~~
- ~~"View on your store" after saving a product is toast only.~~

---

## 3. Suggested fixes, quickest first

All five were done on 2026-10-02 — see §4.

1. Fix the upgrade-prompt key (#1), plan names (#2), trial length (#3), currency (#4) and
   Pricing links (#10). These are copy and one-line fixes.
2. Make the two promises the UI makes but doesn't keep:
   - import keeps running after you leave the page,
   - revert really restores the chosen version.
3. Design the pieces other screens already point to:
   - store time zone,
   - customer groups,
   - stock history,
   - the per-market price field,
   - the market domain field,
   - badges,
   - My profile.
4. Design the custom-domain status flow and the supplier first-user invite.
5. Decide the five open questions in #13, then design returns and refunds across suppliers.

---

## 4. Designed on 2026-10-02

Decisions taken (#13): suppliers see nothing of the customer (since #1367, but their own lines' answers to a product's questions, ACCESS §7.1) — the store delivers, suppliers send items to the store's default warehouse · each supplier refunds its own items; the store can override (amount comes off the supplier's next payout) · editing an approved product sends it back only for price, title or photo changes · 2FA was required for Owners, optional for everyone else (reversed 2026-10-29, #1008: optional for everyone, Owners included) · a removed supplier's products are hidden, still marked as theirs (Products has no draft status). Trial is 10 days. Shopevy's own prices show in the store's currency.

Now designed in the Store prototype:
- **Cross-cutting:** upgrade prompt keeps the plan key and guesses from the label otherwise; plan names corrected everywhere (Growth / Growth Pro / Partner); 10-day trial; prices in USD / EUR / INR; Pricing links, rows and FAQ fixed, plus a currency picker; read-only enforced in Import, A+ and Catalogue settings; Store dark mode (Dark mode toggle in the controls, or My profile › Appearance).
- **New screen:** My profile (`PortalProfile`) — details, password, two-step sign-in set-up with authenticator app or SMS, backup codes, appearance, signed-in devices.
- **Shell:** real CSV downloads, printable documents (invoice, packing slip, label), storefront preview (“View on your store”, “View live site”), background import job with a banner, team requests that land on the owner's Home.
- **Promises kept:** import keeps running after you leave; Storefront “Go back to this” restores that version's hero.
- **Pointed-to pieces:** store time zone, units and order numbers (Store info); customer groups, tags, notes, consent, add/edit, export (Customers); stock history and real reserved stock (Product editor); fixed price per market (Business); market domain and duties settings; badges defined in Settings › Catalogue and picked per product.
- **Flows:** custom-domain status (record → check → certificate → live, with failure); supplier invite asks for the first user's email; per-person supplier logins; courier Manage, Test all, postcode upload, pickup hours, warehouse edit/delete, invoice settings save.
- **Orders:** returns (start → received → refund), refunds per supplier with override and real restock, booked labels instead of made-up tracking, customer link opens that customer.
- **Other toast-only actions replaced:** sign-in backup code and support, invite role, offer uses/codes/QR downloads, “Load their version”, edit-conflict review, cart test send / export / order and customer links, Reports exports and a custom report builder, billing card in a hosted field, billing details on Shopevy invoices, invoice PDF and export, proration, “Download my data first”, Choose-what-to-keep applies the courier.

Still open: everything in §2 not listed above (e.g. menus beyond one level, A+ module editing and image crop, per-version prices, translation beyond French, traffic data). ~~Services, digital file upload, activity log~~: drawn on #286 (`CatEditor`, `StoreActivity`).

## 5. Loose ends fixed on 2026-10-04 (#183)

- **Sign-in:** the second-factor step follows the profile. It is skipped when 2FA is off. **The prototype still holds an Owner without it at the `enrol` view and words My profile as "required for owners"; since 2026-10-29 (#1008) 2-factor is optional for everyone, Owners included, off by default, so a new Owner goes straight into the store and My profile has a Turn off button for every role. The docs win; the prototype is not changed.** Passwords need at least 10 characters everywhere, as ACCESS.md §4 says.
- **Removed supplier:** "hidden", never "drafts"; each of their products says "From {supplier}, removed" in Products.
- **Billing:** seed invoices carry a plan label and a numeric amount, so PDF and Export all work. The proration date, a pending downgrade and the store-closing date all come from the billing period. "Download my data first" adds `store-export-customers.csv`.
- **Wording:** the custom report builder picks rows and columns. A domain is usually checked within an hour and can take up to 48 hours. The store's own domain is on Growth and a market's own domain is on Business. The Partner contact no longer offers an API.
- **Stock reasons:** one list, used by the adjust modal, the seed and restocks from returns: Received new stock, Returned by a shopper, Damaged or lost, Counted again, and Order {number}.
- **Returns:** "Cancel return" while a return is on its way back.
- **Demo:** a supplier sign-in that moves the plan to Business says so. Unused `domainState` and `stockIn` are gone.

## 6. DF Platform prototype

- **Plans (#1880):** the prototype draws every plan in one table. The console shows them in tabs,
  Live · Draft · Retired, opening on Live (docs/ui/platform/FIRST-RELEASE.md §7.1). The docs win; the prototype is not changed.
- **Partner sign-up and Go live (2026-12-07):** the prototype has no sign-up screen and still ends
  the checklist in "Submit for approval" with an Awaiting approval page. The console builds
  sign-up from the sign-in card (`/sign-up`) and the checklist's last step as **Go live**
  (docs/ui/platform/FIRST-RELEASE.md §3, §4; SAAS.md §3.2). The docs win; the prototype is not changed.
