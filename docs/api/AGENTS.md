# AGENTS.md (docs/api): agentic commerce

How AI agents (Claude, ChatGPT, Gemini and browser agents) search, compare, build a cart and prepare checkout on every
store. **The customer always approves the payment on the payment provider's own page: nothing here charges anyone.**
This document is the specification. Each decision cites the audit item it closes ([../agentic-commerce-audit.md](../agentic-commerce-audit.md)).

This is not the repo-root `AGENTS.md`, which holds the rules for coding agents working on this repo.

Last updated: 2026-12-29 (#2175: an expired link counts as closed, §4). Before: 2026-12-29 (#2166: cancelling and returns approved, §5). Before: 2026-12-29 (#2157 review: `/mcp/account` read-only, OAuth limit, client cap and clean-up, checks validated in 0462, cross-store cursor, budget keyed by address). Before: 2026-12-29 (first version, decided with the user on 2026-12-29).

---

## 1. Decisions

| Decision | Why |
|---|---|
| **Every store has a remote MCP server at `/mcp` on its own host**: the free address `{slug}.<SHOP_DOMAIN>` and its live custom domain. store-proxy forwards it to the API Worker | There is no new DNS or certificate. Custom domains work, and the host lookup is the Shop API's own (ARCHITECTURE §2) |
| **Agent access is on for every store by default**, and the merchant can turn it off in Settings › AI agents | Every store is reachable on day one. Turning it off needs no migration or backfill (`store.agent_access default true`) |
| **Tools run Shop API operations**; nothing in the MCP layer prices, reserves stock or writes on its own | One engine for pricing, offers, tax, stock and isolation (B10). An agent can never get a price the storefront wouldn't give |
| **`create_checkout` places the order and returns a hosted payment link**: Stripe Checkout, Razorpay Payment Links, Cashfree Payment Links, PhonePe's page or PayPal's approval page | The customer approves on the provider's page (D8). Cash on delivery, bank transfer and Fastrr are never offered to agents, so an agent can't commit a customer to pay without the customer seeing the payment |
| **Every order holds its stock when placed; an unpaid card order is cancelled after 30 minutes**, and its payment link expires a minute later | Decided 2026-12-29, built on #2163. The link expires with the order, so nobody pays for stock already let go (§4) |
| **Agents are identified by their OAuth client's name, or else by User-Agent** (Claude, ChatGPT, Gemini, Perplexity, Other agent). The name is a label only: it never grants access | It is used for order tagging, the activity log and the per-store budget (§7). It needs no Cloudflare configuration |
| **OAuth only for the customer's own data** (`/mcp/account`). Search, guest carts, checkout links and guest orders work without sign-in on `/mcp` | Anonymous access for shopping; sign-in only where personal data is shown (D6) |
| **UAE stores take Stripe and bank transfer**; no other new country | C7, decided 2026-12-29; built on its own card, #2165 |
| **Cross-store comparison is opt-in per store** and can be blocked per partner. It is served read-only on the shop domain's own address | It doesn't list a merchant's products beside competitors' without asking (G2) |

---

## 2. Settings › AI agents (merchant portal)

Owner (`settings`) writes; the merchant side reads (`catalog.read`). Store API `agentSettings`, `saveAgentSettings`
(`apps/api/src/apis/store/agents.ts`); screen `apps/ui/store/src/features/settings/AgentsTab.tsx`. There is no prototype
screen yet (designs/MISSING-FEATURES.md §2.8).

The tab has four parts:

- **Let AI agents shop here** (`store.agent_access`, default on). When it is off:
  - every agent path answers 403, except the OAuth metadata;
  - `placeOrder(paymentLink: true)` is refused as `AGENTS_OFF`;
  - every customer's connected assistant is disconnected for good (§3, Revoking).
- **The store's MCP address**: `https://<primary host>/mcp`, with a copy button and how to add it to Claude as a custom connector.
- **Cross-store comparison** (`store.cross_store_listing`, default off). It can't be turned on while the partner's
  `partner.cross_store_allowed` is false (`CROSS_STORE_OFF`).
- **Return policy**:
  - whether returns are accepted (or not stated);
  - days from delivery;
  - who pays return shipping;
  - how refunds are given.

  Not taking returns leaves the other fields empty (migration 0461's check).

---

## 3. The store's MCP server

Streamable HTTP, stateless, JSON answers only (`apps/api/src/apis/mcp`).

- **Methods:** POST only; GET answers 405 (no SSE). `initialize`, `ping`, `tools/list` and `tools/call` are answered. A notification answers 202.
- **Protocol versions:** 2025-11-25, 2025-06-18 and 2025-03-26.
- **Origin:** a request whose `Origin` is not the host's own is refused (DNS rebinding).
- **Bad arguments:** answered as the tool's own error (`isError`), with the issues, so the model can fix them.

**Tools on `/mcp`** (`apps/api/src/apis/mcp/tools.ts`), with each tool's `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint`:

| Tool | Kind | Does |
|---|---|---|
| `search_products` | read | Words, category (collection slug), price range in major units, `in_stock`, sort, cursor |
| `get_product` | read | By `product_id`: variants with attributes, SKU, GTIN, price, stock; specs; return policy |
| `compare_products` | read | 2–5 of this store's products side by side |
| `get_delivery_quote` | read | Items, country, postal code: options, prices and days, with today's item prices; nothing written |
| `get_store_policies` | read | Name, currency, whether prices include tax, the payment methods an agent may use, return policy, categories |
| `get_cart` | read | The cart for a `cart_token` |
| `get_order_status` | read | State, payment, shipments and delivery; a guest order needs its `cart_token` |
| `create_cart` | write | A guest cart; returns `cart_token` (64 hex), which every later call needs |
| `update_cart` | write | Quantities (0 removes), discount code, contact, shipping address (phone required), shipping option |
| `create_checkout` | write | Places the order and returns `payment_url` and `pay_by`; never charges. A cart with an age-restricted product is refused (`AGE_CONFIRMATION_REQUIRED`): only the customer can confirm their age, on the store's site |
| `cancel_order` | write, destructive | Only an unpaid, unshipped order |
| `request_return` | write | Shipped lines, within the store's window (§5) |

**`/mcp/account`** offers only the read tools above plus `list_my_orders`, since a token's scope is `orders.read`: a token never cancels, returns, changes a cart or checks out. It answers 401 without a bearer token. The 401 carries
`WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp/account"` (RFC 9728).

**OAuth** (its pages and answers in `apps/api/src/apis/mcp/oauth.ts`, its rules in `apps/api/src/auth/agentAuth.ts`): OAuth 2.1 with the store's own host as both the authorization server and the resource.

- **Discovery:** `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`.
- **Registration:** `/oauth/register` (RFC 7591, public clients). Redirect URIs must be https, or loopback http.
- **Authorize:** `/oauth/authorize` is a page on the store's host.
  - The customer gives an email or mobile number and receives the storefront's own sign-in code (Shop API `requestSignInCode` and `verifySignInCode`, with their limits and log).
  - The page states what is allowed: orders read for 30 days, never paying.
  - Registration is open, so the app's name is its own claim: the page says "an app calling itself …" and shows the host its code will be sent to.
  - It returns a one-time code bound to the S256 PKCE challenge, valid for 10 minutes.
  - The page is never framed. Its form may post only to the store's host, plus, on the code step, the client's registered redirect origin, because browsers apply `form-action` to the redirect that ends the post. It is English only, with its own plain colours, until the API carries the store's messages and look: an exception to the UI rules for this one server-rendered page, approved by the user on 2026-12-29 (#2157).
- **Token:** `/oauth/token` exchanges the code once for a 30-day bearer token.
- **Storage:** codes and tokens are stored only as SHA-256 hashes (migration 0461: `agent_client`, `agent_grant`, `agent_token`, system scope only, as shopper sessions are: a token is looked up before any customer is known). Every query names the store the host resolved, so a token stands for its customer in its store only.
- **Revoking** (decided 2026-12-29, Kshitij): a token lasts 30 days unless it is ended first.
  - `/oauth/revoke` (RFC 7009) ends the token an assistant sends, as when its customer disconnects it. It answers 200 for any token, and a live one is logged as `customer.agent_disconnected`.
  - Turning agents off in Settings ends every token of the store and drops codes not yet exchanged, for good: turned on again, each customer connects again.
  - A new password ends every assistant connected to that customer with their sessions, and an account no longer active stops theirs.
  - Otherwise it relies on the assistant asking: a list of connected assistants in the shopper's own account is not built.
- **Clean-up:** the daily cron clears expired codes and tokens, and clients a day old that hold neither.

**Shop API additions** (also usable directly):

- `product(id:)` beside `product(slug:)`;
- `products(inStock:)`;
- `ShopProduct.brand`, `ShopProduct.returnPolicy`, `ShopProduct.updatedAt` and `ShopVersion.gtin`;
- `returnPolicy`;
- `deliveryQuote(lines, country, postalCode, region)`;
- `ShopOrderLine.id`;
- `placeOrder(paymentLink:)` returning `payment.paymentUrl` and `payBy`;
- `cancelMyOrder(orderId)`;
- `requestReturn(orderId, lines, reason, note)`.

The public Shop API refuses documents deeper than 12, with more than 30 aliases or more than 1,000 selections (`QUERY_TOO_LARGE`).

---

## 4. Payment links

`PaymentGateway.link` (`apps/api/src/core/payments.ts`) makes a page on the provider's site that closes at `expiresAt`.

- **Expiry:** checkout sets it one minute past the order's due time. The unpaid sweep, every 5 minutes, closes the page at the provider (`cancel`) before letting the order go, so nobody pays for one already let go. A page that has expired counts as closed, since a provider may refuse to close it. An order placed for a link is due 30 minutes after placing, as any card order is, so `pay_by` is never later than the page. Stripe takes no shorter time than 30 minutes for a Checkout Session.
- **Read-back, cancel and refund:** `outcome`, `cancel` and `refund` take the link's reference as they take a payment's.

| Provider | Link | Reference |
|---|---|---|
| Stripe | Checkout Session on the connected account (`expires_at`, `success_url` and `cancel_url` the order page) | `cs_…`; webhooks `checkout.session.*` |
| Razorpay | Payment Link (`expire_by`, no SMS or email from Razorpay) | `plink_…`; the order the link makes is read back for capture and refunds. Webhook `payment_link.*`, or the `order.paid` and `payment.captured` a store already sends us: those name Razorpay's own order, so they are matched by our reference on it (`receipt`, `notes.df_payment_id`) |
| Cashfree | Payment Link (`link_expiry_time`; needs the customer's phone) | `dl_` + the attempt id; webhook `data.link_id` |
| PhonePe | Its checkout page, closing after 20 minutes | as a storefront payment |
| PayPal | Its approval page, returning to the order page | as a storefront payment |

The return page is the storefront's order page, which needs the guest's cart token to show the order. A customer paying
on another device sees "not found" there, although the payment settles by webhook and the confirmation is sent.
A signed order link is a follow-up.

---

## 5. Product and policy data

- **Brand:** `product.brand` (migration 0461), up to 120 characters.
  - It is written by the merchant editor's Brand field and the Store API's `saveProduct(brand:)`.
  - Left out of a save, it is kept, so the mobile app and older clients never clear it. `null` clears it.
- **GTIN:** `product_version.barcode`, checked when saved. The web editor sends it back unchanged on every save; before 2026-12-29 a save cleared it.
- **Return policy:** stored on `store` (`returns_accepted`, `return_window_days`, `return_shipping_paid_by`, `refund_method`). Each product's free-text returns stays on its page.
- **Returns by the shopper:**
  - A shopper or agent may ask for a return on shipped lines until `return_window_days` after the last parcel's delivery (or shipping, when no delivery is recorded).
  - A store that takes no returns, or has not said whether it does, is refused with `RETURNS_CLOSED`. One that takes them with no number of days sets no limit, as Settings › AI agents says.
  - It is recorded as a `return` in state `requested`, for the store to receive and refund (FIRST-RELEASE SAPI 11).
  - `created_by` is the signed-in customer's id, or for a guest the order's own id.
- **Cancelling by the shopper:** a shopper may cancel only an unpaid, unshipped order. Its stock, codes and gift card go back.

Both shopper actions follow storefront ARCHITECTURE §2.1, approved as built on 2026-12-29 (Kshitij, #2166).

That approval covers four differences from what #285 first proposed:
- **Only unpaid orders** can be cancelled; the proposal says any order until it ships. A paid one is the store's to cancel, since it has to be refunded.
- **A product's own returns rule** is not applied. It is free text on the product, so nothing can compare it with a date; it needs fields of its own first.
- **A market's legal minimum** is not applied: no document or table gives one yet.
- **The window counts from shipping** when no delivery is recorded, so a parcel whose courier never reports it can still come back.

A return is only ever *asked for*: the store sees each one and decides, so a product it does not take back is refused there.

---

## 6. Cross-store comparison

`https://<SHOP_DOMAIN>/mcp` (store-proxy route `<SHOP_DOMAIN>/mcp`; its DNS record must be proxied) is a read-only MCP server (`apps/api/src/apis/mcp/crossStore.ts`).

**Tools:**

- `search_across_stores`: words, brand or GTIN.
- `compare_offers`: a GTIN, or brand and model.

Both are paged: up to 20 offers (search, `limit` up to 50) or 50 (compare) a page, cheapest first in each currency, and a `next_cursor` to pass back as `cursor` for the next page.

**Which stores are included:** only stores that opted in, whose partner allows it, that take agents and are open. Only products and versions a shopper can see there, priced in the store's own currency.

**What each offer carries:** its store's own MCP address and the product's URL, so delivery quotes, carts and payment links are made there. Landed price is item plus that store's `get_delivery_quote`. Each offer's `updated_at` is the product's or version's last change; prices and stock are read live.

**What never crosses stores:** customer data and carts.

**Cost:** a search reads the visible products of every opted-in store: row-level security keeps the text indexes from being used. It is stopped after 3 seconds, and the address's budget (§7) limits how often it runs. Before opted-in stores hold more than about 100,000 products between them, measure it on dev and give it an indexed read of its own.

---

## 7. Attribution, the activity log and limits

- **Orders:** `order.source` is `storefront`, `app` or `agent`; `order.agent` is the agent's label (migration 0461).
- **Migration:** 0461 adds the wider activity-log checks `not valid`; 0462 validates them in their own transaction, so log writes are never blocked.
- **Activity log:** an agent's placing, cancelling and return request are logged with actor kind `agent`, the label, and API `mcp` (LOGGING §4); so are its connecting to a customer's orders and disconnecting (`customer.agent_connected`, `customer.agent_disconnected`). A client registering is not: it needs no sign-in and gives access to nothing. Carts and searches are not logged, as for shoppers (LOGGING §3).
- **Limits:**
  - Each agent path is under the Shop API's per-address limit.
  - It is also under a budget per store, agent and address: `API_RATE_LIMITER`, key `mcp:{store}:{agent}:{address}`, 1,200 a minute. The address is part of it because an anonymous agent's label comes from its User-Agent, which it can vary.
  - The OAuth paths (register, authorize, token) share that budget per store and address: key `oauth:{store}:{address}`.
  - One address registers at most 30 new clients an hour at a store, and a store takes at most 1,000; past either, `/oauth/register` answers 429. The address is kept as a hash with the store (`agent_client.registered_from`), which can be guessed back, so the five-minute cron empties it once the hour has passed.
  - New carts keep `CART_RATE_LIMITER` per store and address.

---

## 8. Feeds and structured data

**Feeds:** `/feeds/google.xml` (Google Merchant Center RSS) and `/feeds/products.json` (OpenAI's product-feed fields, `enable_checkout: false`).

- One item per priced version, 1,000 products a page. When there are more, the JSON feed's `next_page` and the RSS's `atom:link rel="next"` give the next page's address (`?after=`). Google Merchant Center doesn't follow it, so a Google feed covers a store's newest 1,000 products only.
- Brand, GTIN and SKU are included as MPN. Where neither identifier exists, Google is told `identifier_exists=no`.
- A feed is built when asked and kept in the data centre's cache per catalogue version, so a catalogue change refreshes it.
- Feeds are served for every open, non-preview store, whatever its agent setting.

**Structured data:** a product's JSON-LD names its brand, and a one-version product's SKU and GTIN. Several priced versions are an AggregateOffer with their range (storefront-core minor). Sitemap entries carry the product's `updatedAt`.

---

## 9. UCP

`/.well-known/ucp` publishes the business profile (ucp.dev 2026-08-25): the `dev.ucp.shopping` service over the MCP transport at `/ucp/mcp`, and the checkout, fulfillment and discount capabilities. It has no payment handlers.

`/ucp/mcp` maps `create_checkout`, `get_checkout`, `update_checkout`, `complete_checkout` and `cancel_checkout` onto a guest cart, whose id is the cart token.

`complete_checkout` places the order and answers `requires_escalation` with `continue_url`, the provider's page where the buyer pays.

---

## 10. Rollout

**What reaches every store at once:** the Worker's and store-proxy's deploy brings the MCP server, OAuth, feeds, UCP, payment links and settings to every store, new and existing.

**What needs a migration:** migrations 0461 and 0462. The defaults need no backfill.

**Structured data:** reaches live stores with the storefront-core minor release, through the core rollout.

**Operator steps:**

- **Cross-store server:** needs the `<SHOP_DOMAIN>/mcp` route and a proxied apex DNS record.
- **Self-hosted copies:** get all of it by pulling, migrating and deploying the API, store-proxy and a core release.
