# Agentic commerce readiness audit

**Date:** 2026-12-28.

**Scope:** a read-only audit of the working tree on `HEAD`. It answers whether AI agents (Claude, ChatGPT, Gemini, browser agents) can search, compare, build a cart and prepare checkout on every merchant store, while the customer approves the payment.

**Method:**

- Every DONE and PARTIAL item was traced through the code: schema or migration, then the scoped query, then the engine, then the Shop API field or the storefront render.
- The evidence for every DONE item was re-opened before this report was written.
- Paths are relative to the repo root, and line numbers are from this tree.

**What was run:** nothing.

- No tests, gates or dev server were run. The team's standing preference is that the gates run in CI, not locally.
- Every finding is verified **by reading only**.
- No migration ran, no database was touched and no payment API was called.

**Coverage terms.** In this report a "store" means a store that has a published storefront. A store whose merchant has not yet picked a template has no storefront and no Shop API host to browse (docs/api/SAAS.md §5 steps 4–8). Every item below inherits that limit.

---

## 1. Summary

| Status | Count |
|---|---|
| DONE | 17 |
| PARTIAL | 17 |
| MISSING | 20 |
| UNCLEAR | 1 |
| **Total** | **55** |

**Can an agent go from search to a payment link on any merchant store today? No.**

**What already works.** A capable HTTP agent could, today, use a store's public GraphQL Shop API (`/shop-api` on its host) to:

1. search the catalogue;
2. build a guest cart with the `X-Shop-Cart` token;
3. set an address and a delivery option;
4. apply a code;
5. call `placeOrder`.

The server re-prices everything, and the cart's database role cannot write prices or payment state. A browser agent could also walk the storefront itself: it has no CAPTCHA, no blocking popups, labelled forms, and an axe check on every publish.

**Biggest blockers:**

1. **No agent-facing surface.** There is no MCP server, no OAuth authorization server, no `/.well-known/*`, no UCP or ACP, and no product feed (D1–D8, E1–E3, A11).
2. **No hosted payment link.**
   - `placeOrder` returns client-SDK data: a Stripe `clientSecret`, a Razorpay order id or a Cashfree session id.
   - Only PhonePe returns a redirect URL that an agent could hand to a customer (B7, D8).
   - `placeOrder` also creates the order, so this is "place, then pay", not "a quote with a link".
3. **No payment provider outside India and the US.** `providersFor` returns nothing for any other store country, the UAE included (C7). Those stores can never reach payment.
4. **No merchant control or attribution.**
   - There is no setting to turn agent access on or off (H5).
   - Orders have no source or channel column (H4).
   - The activity log has no agent actor (H3).
   - Rate limits are per IP only, so shared agent egress IPs will hit the 20-per-minute new-cart limit (H2).
5. **Product data gaps.**
   - There is no brand field.
   - GTIN is never exposed to shoppers.
   - **The web product editor erases GTINs on every save** (A2, security problem 1).
   - Return policy is free text only (A7).
   - There is no stand-alone delivery quote without a cart (B4).

**Security:** no cross-tenant access path and no trust in client-sent prices were found. Problems that do need fixing are listed in §6. The two to fix first:

- card orders are not holding stock at placement (oversell);
- Fastrr orders are placed at Fastrr's total even when it differs from Shopevy's price.

---

## 2. Architecture summary

**Stack.** One pnpm and turbo monorepo:

- **API:** one Cloudflare **Worker** in `apps/api`, TypeScript with GraphQL Yoga and Pothos, serving the Store, Platform, Admin, Shop and Delivery APIs, webhooks, Queues, Workflows and Cron.
- **Database:** Postgres on PlanetScale through Hyperdrive, with row-level security forced on tenant tables.
- **Files:** R2.
- **SPAs:** three static SPAs on Cloudflare Pages: `apps/ui/store` (merchants), `apps/ui/platform` (partners) and `apps/ui/admin` (staff).
- **Mobile apps:** three Expo apps (merchant, shop, delivery).
- **Storefronts:**
  - Each store has a public GitHub repo created from `templates/storefront` (Next.js static export) on the published `@shopevy/storefront-core`.
  - Each repo is built inside the `apps/sandbox` image, and the built files are uploaded to R2.
  - The edge Worker `store-proxy/` serves those files.
- **Self-hosting:** supported. The licence is MIT, and the README says "run it on your own Cloudflare account".

**How a request reaches a merchant:**

1. `store-proxy` sits on `*/*` for Cloudflare-for-SaaS hosts and on `*.<SHOP_DOMAIN>/*`.
   - It serves a store's built files from R2.
   - It forwards only `/shop-api`, `/delivery-api` and `/app/delivery.apk` to the API Worker (`store-proxy/src/live.ts:139`, `:145`).
   - It returns 405 to non-GET requests on anything else (`live.ts:157`).
2. The API router decides by hostname and path (`apps/api/src/router.ts:22-50`). A `/shop-api` path on a host outside Shopevy's zone is the **edge** entry and goes to the Shop API (`router.ts:37`).
3. `handleShop` (`apps/api/src/index.ts:932-961`) calls `resolveShopper` (`apps/api/src/auth/shopCaller.ts:86-110`). Lookup is by **hostname**:
   - the store's free address `{slug}.<SHOP_DOMAIN>`, or a live, unpaused `custom_domain` (`apps/api/src/db/scoped/shopCaller.ts:63-88`);
   - or by a public key `x-shop-key: pk_…`, which names a store and grants nothing.
4. If both a host and a key are given and they disagree, the request is refused with `WRONG_STORE_KEY` (`shopCaller.ts:100`).
5. The store id comes only from that lookup and is never read from client input (`apps/api/src/core/tenancy.ts:24-25`).
6. Queries then run as the `app_shop` role with `app.store_id` set, under row-level security.

**Merchant portal** requests resolve by the partner's portal host instead (`router.ts:33`, `:47`). Merchant API keys reach `/api/v1` on the portal host, which offers AI chat only.

---

## 3. Full checklist

### A. Product data

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| A1 | Stable product and variant IDs | DONE | ALL | UUIDs: `apps/api/migrations/0041_catalogue.sql:17`, `:86`. Exposed: `apps/api/src/apis/shop/products.ts:39` (`ShopVersion.id`), `:227`. Versions updated in place by id: `apps/api/src/db/scoped/catalog.ts:562-567` | There is no `product(id)` lookup; products are fetched only by slug, which can be renamed (`products.ts:294`). `ShopProduct.id` is typed `String`, not `ID`. |
| A2 | SKU, GTIN/barcode, brand, merchant-editable | PARTIAL | SOME: SKU for all stores; GTIN only for stores that set it by CSV, Shopify import or the mobile app | `product_version.sku` and `barcode` (`0041_catalogue.sql:90-91`); check-digit validation at `apps/api/src/engine/modules/catalog/rules.ts:352`; Store API in `apps/api/src/apis/store/products.ts:252` and `:451` | **No brand column** anywhere. GTIN is not selected by the Shop API (`apps/api/src/db/scoped/shop.ts:416-419`). The **web editor has no barcode field and its save clears barcodes** (§6, problem 1). There is no MPN. |
| A3 | Price, compare-at, currency, tax-inclusive flag | DONE | ALL | `version_price(currency, amount bigint, compare_at_amount bigint)` (`0041_catalogue.sql:130-140`); minor units; `ShopVersion.price`/`compareAt` (`products.ts:44-45`); `store.tax_inclusive` (`0054_store_info.sql:17`, `:25`) exposed as `pricesIncludeTax` (`apps/api/src/apis/shop/catalog.ts:87`) | none |
| A4 | Live stock per variant | DONE | OPT-IN (per version, `track_stock`) | `stock_level` (`0046_inventory.sql:25-38`); `shop_stock()` (`0110_product_kinds.sql:62-86`); `ShopVersion.available`/`inStock` (`products.ts:47-48`) | A version with `track_stock` null is shown as always in stock. The merchant's low-stock filter treats null as tracked (`db/scoped/catalog.ts:42-51`), so the two disagree. |
| A5 | Structured attributes | PARTIAL | ALL | Options, up to 3 (`0041_catalogue.sql:57-80`); store-defined filters (`0043`); specs (`0044:74-88`); exposed at `products.ts:86-96`, `:249-258` | Option and spec names are free text. Nothing marks one as size, colour or material, and there is no shared vocabulary across stores. |
| A6 | Shipping rules, pincode serviceability, ETA | PARTIAL | OPT-IN (the store must save Shipping) | `store_shipping` and `delivery_postal_code` (`0063_shipping.sql:4-31`); `quote` (`apps/api/src/engine/modules/shipping/index.ts:484-527`); exposed only as `ShopCart.shippingOptions` with min and max days (`apps/api/src/apis/shop/cart.ts:152-165`, `:229`) | There is no serviceability check or estimate before a cart exists, and shipping policy is not structured data. |
| A7 | Return and refund policy as structured data | MISSING | NONE | Only free text: `product.returns_text` and `warranty_text` (`0041_catalogue.sql:33-34`) | A return window, conditions and who pays are not stored as fields. Searched: `return_window`, `return_days`, `refund_policy`, `returns_policy`, `returnable`, `policy`. |
| A8 | Server-rendered product pages | DONE | SOME: stores with 1000 products or fewer; products past the cap get a client-rendered `noindex` fallback | Static export (`templates/storefront/next.config.ts:10`); pages written from a catalogue snapshot (`apps/sandbox/src/publish/build.ts:83-88`); cap `maxRecordedProducts = 1000` (`apps/api/src/apis/shop/record.ts:13`, `:119`) | Products past 1000; pages are refreshed only on publish or the daily automatic rebuild (`apps/api/src/saas/storefronts/automatic.ts:10`). |
| A9 | Product/Offer JSON-LD matching price and stock | PARTIAL | ALL | `packages/storefront-core/src/platform/seo/seo.ts:78-92`; emitted at `apps/sandbox/src/publish/pages.ts:223` | The price is the cheapest version's, fixed at build time, and the client never updates it. There is no AggregateOffer, per-variant offer, sku, gtin, brand, `priceValidUntil`, `shippingDetails` or `hasMerchantReturnPolicy`. |
| A10 | Per-store sitemap, robots.txt, canonical | DONE | SOME: the sitemap leaves out products past 1000 | `sitemap()` and `robots()` (`apps/sandbox/src/publish/pages.ts:236-257`), written per build (`build.ts:86-87`); canonical and hreflang (`pages.ts:224-225`) | Product entries have no `<lastmod>`; products past 1000 are missing. |
| A11 | Per-store product feed | MISSING | NONE | A manual CSV export exists, in Shopify columns, expiring after 1 hour (`apps/api/src/engine/modules/catalog/exports.ts:47`); it is not a feed | Searched: `merchant center`, `product feed`, `google_product_category`, `g:gtin`, `feed.xml`, `rss`, `catalog_feed`. `designs/MISSING-FEATURES.md:176-177` lists it as missing. |

### B. Commerce API

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| B1 | Search with price, category, attribute, stock filters | PARTIAL | ALL | `products(search, collection, filters, minPrice, maxPrice, sort, first, after)` and `search(query)` (`apps/api/src/apis/shop/products.ts:276-293`); filter SQL (`apps/api/src/db/scoped/shop.ts:308-320`); page max 50 | There is no in-stock filter argument, and no attribute filter by name (only store-specific filter-value UUIDs). |
| B2 | Product and variant detail | DONE | ALL | `product(slug)` (`products.ts:294`); `ShopProduct` (`:225-265`); `ShopVersion` (`:37-51`) | Lookup by id (see A1). |
| B3 | Product comparison | MISSING | NONE | A merchant-curated "A+ story" comparison module exists (`products.ts:143-150`), but it is not a comparison of products the shopper or agent picks | Searched: `compareProducts`, `compare(`, `productsByIds`. |
| B4 | Delivery quote: pincode to shipping, tax, ETA | PARTIAL | ALL | Only inside a cart: `setShippingAddress` then `ShopCart.shippingOptions`, `tax`, `deliverable` (`apps/api/src/apis/shop/cart.ts:228-232`, `:362-370`) | A stateless quote that needs no cart or token. Searched: `pincode`, `serviceability`, `deliveryQuote`. |
| B5 | Guest cart create, read, update | DONE | ALL | `X-Shop-Cart` header (`apps/api/src/auth/shopCaller.ts:18`, `:102-104`); token minted on the first add (`apps/api/src/engine/modules/cart/index.ts:512-523`); RLS by token hash (`apps/api/migrations/0066_carts.sql:85-101`); mutations (`cart.ts:316-386`) | none |
| B6 | Discount code validation | DONE | ALL | `applyCode` (`cart.ts:401-410`), rate-limited; result states (`apps/api/src/engine/modules/promotions/cart.ts:11`) | none |
| B7 | Checkout: final total and hosted payment link | PARTIAL | OPT-IN (the store must connect a provider); stores in India or the US only | `placeOrder` returns `total` and `payment` (`apps/api/src/apis/shop/checkout.ts:124-135`, `:296-307`); PhonePe `redirectUrl` (`apps/api/src/integrations/payments/phonepe.ts:66-71`) | Stripe, Razorpay and Cashfree return client-SDK data, not a link. There is no quote before the order is created. Searched: `payment_links`, `checkout/sessions`, `paymentLink`. |
| B8 | Order status, cancel, return request | PARTIAL | ALL (status only) | `order(id)` and `orderHistory` (`checkout.ts:278-292`); a guest reads its order with its cart token (`0066_carts.sql:85-87`) | Shoppers cannot cancel or request a return; both exist only in the merchant Store API (`apps/api/src/apis/store/orders.ts:594`, `:632`). |
| B9 | Versioning, error format, pagination, docs | PARTIAL | ALL | Errors carry `extensions.code` throughout (`apps/api/src/apis/shop/access.ts:57`); keyset paging clamped (`apps/api/src/core/paging.ts:34-40`) | No versioning (one `/shop-api`); no public API reference (the spec is in `docs/ui/store/FIRST-RELEASE.md` §19); no depth or complexity limits. |
| B10 | Logic in reusable services | DONE | ALL | Resolvers call engine factories (`createCartService`, `createCheckout`) in `apps/api/src/engine/modules/*`; SQL lives only in `apps/api/src/db/scoped/*`, enforced by a layer lint rule and `apps/api/src/db/boundary.test.ts` | none |

### C. Checkout and payment safety

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| C1 | Server-side recalculation | DONE | ALL | `cart_line` has no price columns, and `app_shop` has no grant on money or state columns (`0066_carts.sql:36-45`, `:67-72`); `place()` re-prices and re-checks stock (`apps/api/src/engine/modules/checkout/index.ts:258-263`); settlement compares the amount and currency (`apps/api/src/engine/modules/checkout/payments.ts:99-103`); test `apps/api/tests/shop-orders.test.ts:234` | Pricing happens before the lock (§6, problem 3). |
| C2 | Guest checkout without forced login | DONE | ALL | `placeOrder` needs no session; a guest customer is created (`checkout/index.ts:342`) | Offers with a per-customer limit require sign-in, which is by design. |
| C3 | Idempotency | PARTIAL | ALL | Order id = cart id, and `lockCart` FOR UPDATE refuses a second placement with `ALREADY_PLACED` (`checkout/index.ts:287-288`); unique `(provider, provider_ref)` (`0068_orders.sql:127`); Stripe idempotency key per attempt (`apps/api/src/integrations/stripe/payments.ts:97`) | No client idempotency keys. Cart mutations are not idempotent. The provider payment is started before the lock (§6, problem 4). |
| C4 | Quote/checkout expiry and stock reservation | PARTIAL | ALL | Cart TTL 30 days (`apps/api/src/engine/modules/cart/rules.ts:14`); payment due in 24 h for cards, 3 days for transfers (`apps/api/src/engine/modules/checkout/providers.ts:41-42`); `releaseUnpaidOrders` (`checkout/payments.ts:181-231`) | **Card orders hold no stock until paid** (`checkout/index.ts:291`). There is no short quote expiry. |
| C5 | Webhook signature verification and duplicates | DONE | OPT-IN (per connected provider) | Stripe HMAC with tolerance (`apps/api/src/integrations/stripe/signature.ts:22-31`, called at `apps/api/src/hooks/stripe.ts:31`); Razorpay HMAC (`apps/api/src/integrations/payments/razorpay.ts:90-93`); webhooks only trigger a provider read-back, and `applyOutcome` locks the payment and returns `already` (`checkout/payments.ts:86-111`); test `apps/api/tests/shop-payments.test.ts:543` | Razorpay has no replay window; PhonePe uses a static header; Fastrr is unsigned (§6, problem 5). |
| C6 | Paid only after server confirmation | DONE | ALL | `markOrderPaid` only after a provider read-back with an amount match (`checkout/payments.ts:99-111`); shoppers have no grant on `payment_state` (`0066_carts.sql:67-72`); merchant mark-paid needs `orders.mark_paid` for COD or transfer only (`apps/api/src/apis/store/payments.ts:117-124`) | none |
| C7 | Providers per merchant and country (IN, US, UAE) | PARTIAL | SOME: stores whose country is IN or US | Per-store accounts (`0068_orders.sql:106`); `providersFor` (`apps/api/src/engine/modules/checkout/providers.ts:17-18`): IN gets Razorpay, Cashfree, PhonePe, COD and transfer; US gets Stripe, PayPal and transfer | **UAE and every other country get none.** Searched: `AE`, `Telr`, `Network International`, `Checkout.com`, `Tabby`. |
| C8 | Reusable mandates (UPI Reserve Pay) | MISSING | NONE | Mandates exist only for the merchant's own plan billing (`apps/api/src/integrations/payments/razorpayBilling.ts:125-143`) | Searched: `mandate`, `emandate`, `upi autopay`, `setup_future_usage`, `off_session`, `reserve pay`. |

### D. MCP server

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| D1 | Remote MCP server over HTTPS | MISSING | NONE | none | Searched `mcp`, `modelcontextprotocol`, `McpServer`, `tools/list`, `jsonrpc` across `apps/api/src`, `store-proxy`, `packages` and `templates`. The only hits are dev tooling (`docs/code/GITHUB-MCP.md`). |
| D2 | Store resolution for MCP | MISSING | NONE | Host-based resolution that could be reused exists (`apps/api/src/db/scoped/shopCaller.ts:79-88`) | The `/mcp` route in `router.ts`, and forwarding in `store-proxy/src/live.ts:139`. |
| D3 | Read tools | MISSING | NONE | none | `search_products`, `get_product`, `compare_products`, `get_delivery_quote`, `get_order_status`. |
| D4 | Write tools | MISSING | NONE | none | `create_cart`, `update_cart`, `create_checkout`, `cancel_order`, `request_return`. The last two also lack an engine path (B8). |
| D5 | Read/write split with annotations | MISSING | NONE | Searched `readOnlyHint`, `destructiveHint` | All of it. |
| D6 | OAuth for customer data; anonymous search and cart | MISSING | NONE | `apps/api/src/saas/aiOAuth` is an outbound OAuth **client**, through which merchants sign in to their own AI account, not a server | Authorization-server metadata and `/authorize` and `/token` per store. Searched: `.well-known/oauth-authorization-server`, `/authorize`, `/token`. |
| D7 | Compact responses, actionable errors | MISSING | NONE | The Shop API's `extensions.code` errors could be mapped | No MCP layer exists. |
| D8 | `create_checkout` returns a link, never charges | MISSING | NONE | `placeOrder` never charges, but returns no link (B7) | A hosted payment link. |

### E. Protocols and discovery

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| E1 | `/.well-known/ucp` per store | MISSING | NONE | The only `.well-known` is an outbound GitHub JWKS fetch | Searched: `\.well-known`, `ucp`, `ai-plugin`. Note that `store-proxy` serves only R2 files and three API paths, so it needs a route. |
| E2 | UCP catalog, cart, checkout, order mapping | MISSING | NONE | none | Searched: `ucp`, `acp`, `agentic commerce`, `shared payment token`, `instant checkout`. |
| E3 | Feed for ChatGPT and Google Merchant Center | MISSING | NONE | See A11 | All of it. |
| E4 | "Connect to Claude" link in store or dashboard | MISSING | NONE | "Sign in with Claude/ChatGPT" (`apps/ui/store/src/messages/en.json:8167-8176`) does the **opposite**: the merchant lends its AI account to Shopevy's AI features | A link or button that gives shoppers or the merchant the store's MCP URL. |

### F. Browser agent access

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| F1 | Firewall, CDN, bot rules | UNCLEAR | ALL in code | Nothing in code blocks agents. The only user-agent test skips the market redirect for bots (`store-proxy/src/live.ts:175`, `:182`). Live `robots.txt` is `Allow: /` (`apps/sandbox/src/publish/pages.ts:257`). The rate limits are Worker bindings (`apps/api/wrangler.jsonc:15-27`) | Zone-level Cloudflare settings (Bot Fight Mode, "Block AI bots", managed robots.txt, WAF) are dashboard state and not in the repo; `docs/ARCHITECTURE.md:293-294` mentions WAF rules no config holds. **To confirm:** export the prod and dev zone settings for Security → Bots and WAF custom rules. |
| F2 | Labelled fields and buttons, keyboard use | DONE | ALL | Themes may not write `<form>`, `<input>` or `<dialog>` (`packages/storefront-core/src/guard/jsx.ts:139`, `:181-182`); core fields use `<label htmlFor>` (`packages/storefront-core/src/ui/headless/form.tsx:89`, `:145`, `:212`); axe runs WCAG 2.2 AA on every publish (`apps/sandbox/src/publish/check.ts:45-46`) | The guard allows `onClick` on `div` and `span` in themes; no theme uses it. |
| F3 | Blocking popups or overlays | DONE | ALL | Consent banner is `popover="manual" role="region"`, not modal (`packages/storefront-core/src/sealed/components.tsx:206`); preview banner (`:42`); age confirmation is an inline checkbox at checkout (`:95-105`) | none |

### G. Cross-store price comparison

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| G1 | Central product index | MISSING | NONE | Every catalogue row is pinned to `store_id` by RLS (`0041_catalogue.sql:319-337`; `0064_shop.sql:166`) | Searched: `global_product`, `product_index`, `cross_store`, `marketplace`, `federated`. |
| G2 | Merchant opt-in | MISSING | NONE | none | Searched: `syndicat`, `listing_consent`, `opt_in`, `discoverable`. |
| G3 | Matching by GTIN or brand+model | PARTIAL | SOME: stores that fill in barcode | `product_version.barcode` (`0041_catalogue.sql:91`) | Brand and model fields; matching logic; GTIN not exposed (A2). |
| G4 | Landed price | PARTIAL | ALL | Only through a cart: subtotal, discounts, shipping, tax and total (`apps/api/src/apis/shop/cart.ts:215-238`) | A stateless landed-price quote per product and address. |
| G5 | Last-updated timestamps and refresh | PARTIAL | ALL | `product.updated_at` (`0041_catalogue.sql:42`), `stock_level.updated_at` (`0046_inventory.sql:34`); `storefront.catalog_version` bumped by triggers (`0064_shop.sql:57-87`) | `version_price` has no `updated_at`. The Shop API exposes no `updatedAt` on products. There is no feed refresh. |

### H. Multi-tenant safety and operations

| ID | Item | Status | Merchant coverage | Evidence | What is missing |
|---|---|---|---|---|---|
| H1 | Tenant isolation on every query | DONE | ALL | Store from host only (`apps/api/src/auth/shopCaller.ts:86-110`; `apps/api/src/core/tenancy.ts:24-25`); RLS forced on order and cart (`0066_carts.sql:75-101`), catalogue (`0041_catalogue.sql:319-337`), orders and payments (`0068_orders.sql:152-186`); scoped-layer boundary (`apps/api/src/db/boundary.test.ts`) | Placement and some cart writes run as `app_system` (bypassing RLS) and rely on the server-resolved `storeId` (`checkout/index.ts:286`). That is correct today but leaves no second line of defence. |
| H2 | Rate limits per store and per client | PARTIAL | ALL | Limiters in `apps/api/wrangler.jsonc:15-27`; keys `shop:{host}:{ip}` (`apps/api/src/index.ts:943`), `cart:{storeId}:{ip}` (`apps/api/src/apis/shop/cart.ts:47`) | There is no per-store total budget and no per-client or per-agent key. Keys are by IP only, so agents behind shared egress are throttled together. |
| H3 | Audit log of agent actions | PARTIAL | ALL | Order placement is logged with actor `customer` or `anonymous` and `api: 'shop'` (`checkout/index.ts:173-188`) | There is no `agent` actor kind and no client identity. Carts and searches are not logged by design (`docs/api/LOGGING.md:49`). |
| H4 | Orders tagged with source | MISSING | NONE | none | Searched: `source`, `channel`, `utm_source`, `referrer`, `placed_via` on `"order"` (`0066`, `0068`, `0120`, `0455`). |
| H5 | Merchant switch for agent access | MISSING | NONE | Possible homes: `store_feature` (a closed key CHECK, `0044_catalogue_listing.sql:5-11`), `plan_entitlement` (`0013_plan_catalogue.sql:67-87`) | The setting, its Store API and its screen. |
| H6 | Tests for tenant isolation and checkout | DONE | ALL | `apps/api/tests/isolation.test.ts:334`, `:346`; `apps/api/tests/shop-cart.test.ts:178`, `:187`; `apps/api/tests/shop-orders.test.ts:234`; `apps/api/tests/shop-payments.test.ts`, `shop-payments-keyed.test.ts`, `shop-worker.test.ts` | The forced-RLS table list in `isolation.test.ts:346-377` leaves out `order`, `cart_line`, `order_line` and `payment`, although the migrations force them. None of these were run for this audit. |

---

## 4. Already there (DONE with ALL coverage)

| ID | What works today |
|---|---|
| A1 | UUID product and variant ids, stable across edits and exposed on the Shop API |
| A3 | Price and compare-at in integer minor units with currency, plus the store's `pricesIncludeTax` |
| B2 | Product detail with versions, options, specs, stock, price, returns and warranty text |
| B5 | Guest carts by an `X-Shop-Cart` token, read and updated through the Shop API, isolated by RLS |
| B6 | Discount code validation with explicit states, rate-limited |
| B10 | Commerce logic in engine services, separate from resolvers and UI: an MCP layer can call the same services |
| C1 | Server re-prices, re-checks stock and recomputes tax and discounts at placement; shoppers cannot write prices |
| C2 | Guest checkout without sign-in |
| C6 | An order becomes paid only after a server-side provider read-back with an amount and currency match |
| F2 | Storefront forms are core-rendered, labelled and keyboard-usable, and axe checks WCAG 2.2 AA on every publish |
| F3 | No modal popups block browsing or checkout |
| H1 | Store resolved from hostname, never from input; RLS forced on tenant tables |
| H6 | Integration tests for isolation, guest carts, orders and payments (not run in this audit) |

---

## 5. To do, in build order

Sizes: **S** is up to about 2 days, **M** is up to about a week, **L** is more than a week.

| Priority | Task | Checklist IDs | Files affected | Depends on | Size | Migration needed? |
|---|---|---|---|---|---|---|
| P0 | Stop the web product editor erasing GTINs: send `barcode` on save, and add the field | A2 | `apps/ui/store/src/features/common/productDraft.ts`, `apps/ui/store/src/api/productEditor.ts`, `apps/ui/store/src/features/productEditor/*` | none | S | No |
| P0 | Hold stock for card orders at placement, released by `releaseUnpaidOrders` | C4, C1 | `apps/api/src/engine/modules/checkout/index.ts`, `apps/api/src/engine/modules/checkout/payments.ts`, `apps/api/src/db/scoped/orders.ts` | none | M | No (`stock_level.reserved` exists) |
| P0 | Price the cart under the lock, or re-check prices after `lockCart`; start the provider payment after the lock or reuse one per cart | C1, C3 | `apps/api/src/engine/modules/checkout/index.ts` | none | M | No |
| P0 | Depth, complexity and alias limits on the public Shop API | B9 | `apps/api/src/apis/graphql/server.ts` | none | S | No (may add a dependency) |
| P0 | Webhook hardening: replay window or event-id dedupe for Razorpay and PhonePe | C5 | `apps/api/src/integrations/payments/razorpay.ts`, `apps/api/src/integrations/payments/phonepe.ts`, `apps/api/src/hooks/payments.ts` | none | S | Maybe (a seen-event table) |
| P0 | Rate-limit keys that suit agents: a per-store budget plus a per-client key, so shared egress IPs are not one bucket | H2 | `apps/api/wrangler.jsonc`, `apps/api/src/index.ts`, `apps/api/src/apis/shop/cart.ts`, `apps/api/src/apis/shop/access.ts` | how agents identify themselves (§8) | M | No |
| P0 | Hosted payment link from checkout: Stripe Checkout Session, Razorpay Payment Link, Cashfree link, PhonePe redirect; with expiry and a return page | B7, D8, C4 | `apps/api/src/integrations/payments/*`, `apps/api/src/integrations/stripe/payments.ts`, `apps/api/src/engine/modules/checkout/*`, `apps/api/src/apis/shop/checkout.ts`, `packages/storefront-core` (return page) | stock hold task above | L | Likely (link URL and expiry on `payment`) |
| P0 | Payment providers for UAE and other countries, or an explicit "not available here" answer for agents | C7 | `apps/api/src/engine/modules/checkout/providers.ts`, new `apps/api/src/integrations/payments/*`, Store API and payment settings screen | provider decision (§8) | L | Likely |
| P1 | Look up a product by id, and add an in-stock filter | A1, B1 | `apps/api/src/apis/shop/products.ts`, `apps/api/src/engine/modules/storefront/index.ts`, `apps/api/src/db/scoped/shop.ts` | none | S | No |
| P1 | Stateless delivery and landed-price quote (pincode or address to options, tax, ETA) | B4, A6, G4 | `apps/api/src/engine/modules/shipping/index.ts`, `apps/api/src/engine/modules/cart/index.ts`, `apps/api/src/apis/shop/*` | none | M | No |
| P1 | Per-store agent access setting (on or off) with Store API and portal screen | H5 | new migration (`store_feature` key CHECK or a store column), `apps/api/src/db/scoped/catalogListing.ts` or `storeInfo.ts`, `apps/api/src/apis/store/*`, `apps/ui/store/src/features/settings/*` | default decision (§8) | M | **Yes** |
| P1 | Order source and channel, and an `agent` actor in the activity log | H4, H3 | new migration (`order.source`, `activity_log.actor_kind` CHECK), `apps/api/src/engine/modules/checkout/index.ts`, `apps/api/src/auth/activity.ts`, merchant order list | none | M | **Yes** |
| P1 | Shopper cancel and return request (guest by token, signed-in by session) | B8, D4 | `apps/api/src/engine/modules/orders/*`, `apps/api/src/apis/shop/checkout.ts`, `apps/api/src/db/scoped/refunds.ts` | none | M | Maybe (a return-request state) |
| P1 | Remote MCP server at `/mcp` on every store host: read tools, write tools, annotations, compact errors, payment link only | D1–D5, D7, D8, B3 | `store-proxy/src/live.ts` (forward `/mcp`), `apps/api/src/router.ts`, new `apps/api/src/apis/mcp/*` calling the engine services, `docs/api/` | payment link, agent setting, order source, id lookup, delivery quote, cancel and return | L | No |
| P1 | OAuth for shopper data (order history, addresses) through the MCP authorization flow; anonymous access for search and guest cart | D6 | new `apps/api/src/apis/mcp/oauth*`, `apps/api/src/auth/shopperAuth.ts`, `.well-known/oauth-*` on store hosts | MCP server | L | **Yes** (clients and grants) |
| P1 | Brand field and a structured return policy | A2, A7 | new migration, `apps/api/src/engine/modules/catalog/*`, Store and Shop API, `apps/ui/store` product editor and settings, `apps/ui/mobile-app/merchant` | none | M | **Yes** |
| P1 | "Connect to Claude" link: show the store's MCP URL in the merchant portal, and optionally on the storefront | E4 | `apps/ui/store/src/features/*`, `apps/ui/store/src/messages/en.json`, possibly a sealed component in `packages/storefront-core` | MCP server | S | No |
| P1 | Public Shop and MCP API reference, with a versioning and deprecation policy | B9 | `docs/api/` | MCP server | S | No |
| P1 | Tests: add order, cart_line, order_line and payment to the forced-RLS list; MCP isolation matrix (store × caller) | H6 | `apps/api/tests/isolation.test.ts`, new `apps/api/tests/mcp-*.test.ts` | MCP server | S | No |
| P2 | Per-store product feed (Google Merchant Center and OpenAI product feed formats) on R2, refreshed by queue on catalogue change | A11, E3, G5 | new `apps/api/src/saas/feeds/*`, `apps/api/src/jobs/*`, store-proxy route, settings screen | brand and GTIN fields, agent setting | L | Likely (feed state) |
| P2 | Richer JSON-LD: AggregateOffer or per-variant offers, sku, gtin, brand, shipping and return details | A9 | `packages/storefront-core/src/platform/seo/seo.ts` (changeset; reaches stores by core rollout) | brand and return policy fields | M | No |
| P2 | Sitemap `lastmod` and coverage past 1000 products | A8, A10 | `apps/sandbox/src/publish/pages.ts`, `apps/api/src/apis/shop/record.ts` | none | M | No |
| P2 | `/.well-known/ucp` profile and UCP catalog, cart, checkout and order mapping | E1, E2 | `store-proxy/src/live.ts`, new `apps/api/src/apis/ucp/*` | MCP server, payment link | L | No |
| P2 | Cross-store index with merchant opt-in, GTIN or brand+model matching, landed price and freshness | G1–G5 | new tables, jobs and API; partner consent screens | feeds, brand, landed-price quote, policy decision (§8) | L | **Yes** |
| Later | Reusable mandates (UPI Reserve Pay and similar) | C8 | `apps/api/src/integrations/payments/*` | payment link | L | Yes |

---

## 6. Security problems found (most serious first)

No path was found that lets one store read or write another store's data. No path was found that takes a price or total from the shopper.

1. **The web product editor erases GTINs on save** (data loss).
   - `apps/ui/store` reads `barcode` (`apps/ui/store/src/api/productEditor.ts:20`, `:109`), but the save input type and the draft-to-input mapping leave it out (`productEditor.ts:173-190`, `apps/ui/store/src/features/common/productDraft.ts:440-470`).
   - On the server, `text(undefined)` returns `null` (`apps/api/src/engine/modules/catalog/rules.ts:288-290`, `:352`). It flows through `versionFieldsOf` (`apps/api/src/engine/modules/catalog/index.ts:180`) to `update product_version set … barcode = x.barcode` (`apps/api/src/db/scoped/catalog.ts:565`).
   - So every web save of a product clears the GTINs that came in through a CSV or Shopify import or the mobile app.
   - Traced by reading, not reproduced.
2. **Card orders can oversell.** Stock is held at placement only for COD, transfer and gift-card orders (`apps/api/src/engine/modules/checkout/index.ts:291`). Card orders take stock at payment with selling on, and an oversell is only logged (`apps/api/src/engine/modules/checkout/payments.ts:73-83`). Agents placing many orders in parallel make this more likely.
3. **Fastrr orders are placed at Fastrr's total, not Shopevy's.** A difference is only logged (`apps/api/src/engine/modules/fastrr/index.ts:351`, `:364`; decided on #2012). This is the one place where a total from outside the server's own pricing is accepted. Fastrr's webhook is unsigned (`apps/api/src/hooks/fastrr.ts:12-13`), but it only queues a signed read-back.
4. **Price snapshot taken before the lock.** `place()` prices at `checkout/index.ts:259` and locks at `:287`. The revision check covers cart edits only, so a merchant price change in between is not caught.
5. **Provider payment started before the lock.** A double submit creates orphan Stripe PaymentIntents or Razorpay orders (`checkout/index.ts:279-288`).
6. **Webhook replay.**
   - Razorpay's HMAC has no timestamp (`apps/api/src/integrations/payments/razorpay.ts:90-93`).
   - PhonePe compares a static hash of username and password that does not cover the body (`apps/api/src/integrations/payments/phonepe.ts:95-99`).
   - The impact is limited: handlers only trigger a read-back, rate-limited per account. But a captured request can be replayed forever.
7. **No GraphQL depth, complexity or alias limits on the public Shop API** (`apps/api/src/apis/graphql/server.ts:11`). This is a cost and abuse surface that matters more once agents call it.
8. **Rate limiting by IP only.** Large agent platforms share egress IPs, so one store's `CART` limit of 20 per minute per IP can lock out every user of that agent (`apps/api/wrangler.jsonc:15-27`, `apps/api/src/apis/shop/cart.ts:47`). This is an availability risk, and there is no per-store budget against abuse.
9. **Long-lived guest cart token.** It lasts 30 days (`apps/api/src/engine/modules/cart/rules.ts:14`), is kept after sign-in, and reads the guest's order (`0066_carts.sql:85-87`). Handing it to an agent hands over order read access.
10. **RLS bypass for placement.** Placement and several cart writes run as `app_system` with an explicit `store_id` (`checkout/index.ts:286`; `apps/api/src/engine/modules/cart/index.ts:65`, `:595`). They are correct today, but an MCP layer must never pass a store id from input into these paths.
11. **Merchant "Sign in with Claude" reuses Claude Code's public OAuth client.** The code comment says Anthropic's terms do not allow this (`apps/api/src/integrations/ai/oauth/anthropic.ts:5-7`; `designs/SetAi.dc.html`). This is a compliance and account-risk issue rather than a tenant issue, but it sits next to any "Connect to Claude" work.
12. **Test gap:** the forced-RLS check in `apps/api/tests/isolation.test.ts:346-377` does not list `order`, `cart_line`, `order_line` or `payment`.

---

## 7. Merchant rollout

**Where each kind of change takes effect:**

- **API Worker changes** (MCP, quotes, payment links) reach every store when the Worker is deployed and promoted.
- **store-proxy changes** (forwarding `/mcp` or `/.well-known/*`) need a store-proxy deploy.
- **storefront-core changes** (JSON-LD, sealed links) reach stores only through a core rollout: 5 canaries, then waves of 10, 25, 50 and 100%. Patch and minor versions go out automatically; a major waits for each merchant's next publish, and stores that fail are pinned (docs/api/SAAS.md, `apps/api/src/saas/fleet/rollout.ts`).
- **A per-store setting** needs a migration. A default in code, like `defaultFeatures` in `apps/api/src/db/scoped/catalogListing.ts:16-18`, needs no backfill.

| Case | What happens | Migration | Backfill | Redeploy | Merchant action |
|---|---|---|---|---|---|
| (a) New store | `provisionStore` creates the account, store, defaults and slug host (`apps/api/src/saas/provisioning/provisionStore.ts:27-63`), and a trigger creates the storefront row and public key (`0064_shop.sql:35-47`). An MCP endpoint on its host works once the store has a slug; there is nothing to browse until a template is picked and published. | Only for new settings or columns | No (trigger or code default) | API Worker and store-proxy, once | Pick a template and publish; connect a payment provider (B7); turn agent access on if the default is off (§8) |
| (b) Existing store | The same Worker serves it. A new setting needs a migration that covers existing rows (precedent `0064_shop.sql:48`, `0220_store_shops_hosts_backfill.sql`) or a code default. JSON-LD or sitemap changes wait for a core rollout or the next publish. | Yes, for H4, H5, A2 brand, A7 | Only if the setting is stored per row and defaults differ; also check existing GTINs (§6, problem 1) | API Worker, store-proxy; core rollout for storefront changes | Fill in GTIN, brand, stock and shipping (queries below); connect a provider if none |
| (c) Custom-domain store | `store-proxy` resolves the host through `selectEdgeHost` (`apps/api/src/db/scoped/storefrontEdge.ts:28-39`) and redirects non-primary hosts (`store-proxy/src/live.ts:162`). `/mcp` and `/.well-known/*` need forwarding in `live.ts` (today only `/shop-api` and delivery paths pass, and non-GET is 405). Custom domains depend on plan and can be paused by plan (`0452_pause_removed_features.sql`). | No | No | store-proxy and API Worker | None; the MCP URL should use the primary host. The Delivery API is free-address only, so decide the same for MCP (§8) |
| (d) White-label partner's store | Partner domains cover only the portal and email. Every store's storefront lives on `{slug}.<SHOP_DOMAIN>` or its own custom domain, so it routes like any store, checked by `partner.state <> 'closed'` (`shopCaller.ts:63-72`). A per-partner switch would be a `plan_entitlement` key (`0013_plan_catalogue.sql:67-87`). | Only if a partner-level switch is wanted | No | Same as (a) and (b) | The partner may need to consent; "Connect to Claude" text must follow the partner's look |
| (e) Self-hosted copy | MIT licence; README says to run it on your own Cloudflare account. Operators get the feature only by pulling upstream, running migrations and deploying the Worker, store-proxy and a core release. There is no push channel. | Yes, the operator runs them | Same as (b) | All of them, by the operator | Operator action, then merchant actions as in (b) |

### Read-only queries for incomplete merchant data

Row-level security is forced, so run these as the table owner (or `app_system` with `app.scope = 'system'`) on a **read replica or local copy**. Columns are from `0007_partners_stores.sql:139-140`, `0041_catalogue.sql:16-108`, `0046_inventory.sql:5-38` and `0063_shipping.sql:4-31`.

```sql
-- A2 / G3: open stores with physical versions missing a GTIN
select count(*) as stores_missing_gtin, sum(missing) as versions_missing_gtin from (
  select s.id, count(*) filter (where v.barcode is null) as missing
  from store s
  join product p on p.store_id = s.id and p.deleted_at is null and not p.is_sample and p.product_type = 'physical'
  join product_version v on v.product_id = p.id and v.deleted_at is null
  where s.status in ('trial', 'active', 'past_due')
  group by s.id
  having count(*) filter (where v.barcode is null) > 0
) x;

-- A4: stores, and their live physical products, with no stock record in any live warehouse
select count(distinct p.store_id) as stores_affected,
       count(distinct p.id) as products_no_stock_record,
       count(distinct p.id) filter (where v.track_stock) as of_which_tracked
from product p
join store s on s.id = p.store_id and s.status in ('trial', 'active', 'past_due')
join product_version v on v.product_id = p.id and v.deleted_at is null
where p.deleted_at is null and not p.is_sample and p.product_type = 'physical'
  and not exists (
    select 1 from product_version v2
    join stock_level l on l.version_id = v2.id
    join warehouse w on w.id = l.warehouse_id and w.deleted_at is null
    where v2.product_id = p.id and v2.deleted_at is null);

-- A6: open stores with no usable shipping rules
select count(*) filter (where sh.store_id is null or sh.saved_at is null) as never_saved,
       count(*) filter (where sh.store_id is not null
                          and not (sh.courier_enabled or sh.flat_enabled or sh.pickup_enabled or sh.own_delivery_enabled)) as no_method_on,
       count(*) filter (where sh.area_mode = 'list'
                          and not exists (select 1 from delivery_postal_code d where d.store_id = s.id)) as list_mode_empty
from store s
left join store_shipping sh on sh.store_id = s.id
where s.status in ('trial', 'active', 'past_due');

-- B7 / C7: open stores that cannot take payment (no live provider account, or a country with no providers)
select count(*) filter (where s.country is null or s.country not in ('IN', 'US')) as country_without_providers,
       count(*) filter (where s.country in ('IN', 'US') and not exists (
         select 1 from payment_provider_account a where a.store_id = s.id and a.status = 'live' and not a.paused_by_plan)) as no_live_provider
from store s
where s.status in ('trial', 'active', 'past_due');
```

The last query uses the same filter the Shop API offers providers by: `status = 'live'` and not paused by the plan (`0068_orders.sql:100`, `apps/api/src/db/scoped/orders.ts:251`).

---

## 8. Questions only you can answer

1. **Default for agent access.** Should it be on or off for existing stores, and for new ones? This decides whether H5 needs a backfill and whether merchants must act.
2. **Countries and providers.** Which providers should cover the UAE and other countries, or should agents get a clear "can't pay here" answer?
3. **Payment link.** Which hosted product should each provider use, and how long should a link stay valid? Should a link hold stock until it expires?
4. **MCP address.** Should it be `/mcp` on the store's own host (works for custom domains with a store-proxy change), or `{slug}.mcp.<domain>` (a new DNS zone and certificates)? Should custom domains get it too?
5. **Signed-in shoppers in phase 1.** Should phase 1 include them (OAuth, D6), or only guests (search, cart, link)?
6. **Agent identity.** How should agents identify themselves for rate limits and order tagging: an `X-Agent` or client header, OAuth client id, or Cloudflare verified-bot signals?
7. **Cross-store comparison.** Is Shopevy allowed to build a cross-merchant index? Do partners (white label) need to consent on their merchants' behalf?
8. **Fastrr.** Is placing an order at Fastrr's total (#2012) acceptable for orders an agent started?
9. **Claude sign-in.** Should the merchant "Sign in with Claude" through Claude Code's client stay, given the note that Anthropic's terms don't allow it?
10. **Cloudflare zone settings.** What are prod's Bot Fight Mode, "Block AI bots" and WAF settings? (F1 can't be confirmed from the repo.)
11. **Card-order stock.** Was holding no stock for card orders until payment a deliberate decision? If so, on which card?

---

## 9. Built on 2026-12-29 (uncommitted, not yet run)

The user picked the full plan and settled the open questions (decisions in [api/AGENTS.md](api/AGENTS.md) §1). **None of it has been run:** no gate, no test, no migration. The one command run was the GraphQL schema print (`pnpm --filter ./apps/api schema`), which builds every schema at runtime; it passed and regenerated `apps/api/schema/`.

| Item | Now | Where |
|---|---|---|
| A2 GTIN erased by the web editor | Fixed: the editor sends each version's barcode back | `apps/ui/store/src/features/common/productDraft.ts` |
| A2 brand | `product.brand`, editor field, Store and Shop API; kept when a save leaves it out | migration 0461, `engine/modules/catalog/*`, `EditorSections.tsx` |
| A1, B1 | `product(id:)`, `products(inStock:)` | `apis/shop/products.ts`, `db/scoped/shop.ts` |
| A7 | Store return policy as data, Shop API `returnPolicy` | migration 0461, Settings › AI agents |
| A9, A10 | JSON-LD brand, SKU, GTIN, AggregateOffer; sitemap `lastmod` for products | `storefront-core` (minor changeset), `apps/sandbox/src/publish/pages.ts` |
| A11, E3 | `/feeds/google.xml`, `/feeds/products.json` | `apis/shop/feeds.ts` |
| B4, G4 | `deliveryQuote` without a cart | `engine/modules/cart/index.ts` |
| B7, D8, C7 | Payment links for Stripe, Razorpay, Cashfree, PhonePe and PayPal; UAE's Stripe moved to #2165 | `integrations/*`, `engine/modules/checkout` |
| B8 | `cancelMyOrder` (unpaid only), `requestReturn` (within the window) — a proposal still awaiting approval on #285 | `engine/modules/checkout/index.ts` |
| B9 | Depth, alias and size limits on the public Shop API | `apis/graphql/limits.ts` |
| C1, C4 | Placing re-checks the catalogue version; holding stock at placement and the 30-minute card window moved to #2163 | `engine/modules/checkout/*`, PLATFORM-PROMPT §5.4 |
| C5 | Razorpay events older than 2 days ignored | `integrations/payments/razorpay.ts` |
| D1–D8 | MCP at `/mcp` and `/mcp/account`, OAuth with PKCE, annotations, actionable errors | `apis/mcp/*`, store-proxy |
| E1, E2 | `/.well-known/ucp` and `/ucp/mcp` (checkout over MCP, `requires_escalation` to pay) | `apis/mcp/ucp.ts` |
| E4, H5 | Settings › AI agents: on/off, MCP address to copy, cross-store opt-in, return policy | `apps/ui/store/src/features/settings/AgentsTab.tsx` |
| G1–G3, G5 | Cross-store MCP on `<SHOP_DOMAIN>/mcp`, opt-in, GTIN or brand+model matching, `updated_at` | `apis/mcp/crossStore.ts` |
| H2–H4 | Per-store, per-agent budget; `agent` actor and `mcp` API in the log; `order.source` and `order.agent` | migration 0461 |

**Still open:**

- Products past 1,000 still get no prerendered page, sitemap entry or feed item (A8, A10, A11).
- The payment link's return page needs the guest's cart token (api/AGENTS.md §4).
- The OAuth page is English only.
- A catalogue change between pricing and placing is priced again, and refuses only when the cart itself costs or holds something else (tested both ways).
- Two tests are missing: one for the sitemap's product `lastmod`, and one for the authorize page's full sign-in.
- Operator steps:
  - add the apex `<SHOP_DOMAIN>/mcp` route and a proxied DNS record;
  - run migrations 0461 and 0462 through the normal deploy.
