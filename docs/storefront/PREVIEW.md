# PREVIEW.md: the store's preview link

How a store's draft design is put on a link the merchant can open on any device: where its
files come from, where they are kept, how the link is served and protected. Each step says why it
works that way.

[ARCHITECTURE.md](ARCHITECTURE.md) §4.1 says what the preview is: a client-rendered SPA of the
draft theme, with live catalogue data, `noindex`, a signed link and test-mode checkout. It never gets the live
build's recorded catalogue answers (#1011): every page loads its data from the Shop API, so a catalogue change shows at once. This
document owns how it is hosted. [AI-STUDIO.md](AI-STUDIO.md) produces the files, and
[LIVE-SHOP.md](LIVE-SHOP.md) runs the same edge Worker for live sites.

**Status:** the preview address by slug (§2 step 5, #744; the old preview key built on #518 is dropped by #746) and the Shop API's side of §5 step 5 and §6 are built on #518; §5 steps 1–5 and
§6's checks on #317 ("Open preview", the edge Worker's preview path, the access re-check). The studio frame's door
(`/__studio/`) is #482's.

Last updated: 2026-12-23 (#2139: dev's previews on `{slug}-preview-dev.my-store.one`, §2, §8). Before: 2026-12-21 (#2107: one Cloudflare account, "Shopevy", for production, dev and feature environments). Before: 2026-11-26 (#1732: the templates' demos on one open host, `demo.my-store.one/?theme=<key>`, §1, §5 step 1, §6, §9; the signed demo link of 2026-11-24 replaced). Before: 2026-11-24 (the Admin API signs a template demo store's link, issued to its Owner, §5 step 1). Before: 2026-11-23 (#1681: test keys also take payments on the live storefront until live keys are added; live keys never serve a preview, §5). Before: 2026-11-17 (#1292: the preview's `/shop-api/*` goes to the API's default fetch, §5). Before: 2026-11-05 (#1241: the preview is written in the background after the frame's swap, §4). Before: 2026-10-31 (#1011: the preview stays client-rendered while the live site prerenders its catalogue). Before: 2026-10-15 (#744/#745 built; with Gaurav: previews move to `{slug}-preview.my-store.one`, the store's slug
replacing the preview key, §1, §2, §8; built on #744, store-proxy and dev included). Before: 2026-10-13 (#716: store-proxy forwards every `/__studio/` request, any method, before its GET/HEAD check; locally it runs behind Caddy, setup/local.md §6.3). Before: 2026-10-11 (#317: the preview path built, the link's lifetime and folder retention decided; before it #518: `storefront.preview_key` and the Shop
API on preview hosts built).
Before: 2026-10-09 (decided with Gaurav: previews on `{key}.webpreview.store`, built by the
studio's fast gate, served from R2 by the edge Worker).

---

## 1. Decisions

Decided 2026-10-09 with Gaurav unless the row says otherwise.

| Decision | Rejected | Why |
|---|---|---|
| **Every preview is on one generic domain we own, the live shops' own: `{slug}-preview.my-store.one`** (decided 2026-10-15, [../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md) §2) | `{key}.webpreview.store` (decided 2026-10-09, replaced); `{shop}.preview.<partnerdomain>` (decided 2026-10-05 on #337, replaced); `{shop}.preview.dripfunnel.ai`; a direct R2 link | On our own zone, one wildcard DNS record and Cloudflare's free certificate cover every store, so nothing is set up or paid per store. A partner-domain preview is one more Cloudflare for SaaS hostname per store ($0.10 a month), and wildcard custom hostnames need Enterprise. A separate domain, not a subdomain of `dripfunnel.ai`, means the AI's code can never set cookies where the consoles live. Previews and live shops share the domain, so the Public Suffix List entry and `__Host-` cookies (§2 step 4) keep a draft from setting a cookie a live shop reads. The price: preview links show our generic domain, not the partner's. |
| **No direct R2 link** | The bucket's `r2.dev` address; signed R2 URLs | A direct link would put every store on one origin, 404 on any deep link (a SPA needs `index.html` for every path), check no access, and have no `/shop-api` for the cart and checkout. Cloudflare also rate-limits `r2.dev` and says it isn't for production. A signed R2 URL covers one file, so the SPA's own scripts couldn't load. |
| **The studio's fast gate builds the preview; there is no separate preview build** | A preview build per change in a build pool or Actions | The bundle the fast gate already produced is the preview ([AI-STUDIO.md](AI-STUDIO.md) §4), so a preview costs nothing extra and is ready in seconds. What the studio shows is exactly what the link shows. |
| **Served from R2 by the same edge Worker as live sites** | A branch deployment of the store's Pages project (open question in ARCHITECTURE §12, now closed) | Pages per store is gone ([LIVE-SHOP.md](LIVE-SHOP.md) §1), and one serving path for preview and live is less to build and run. |
| **Each store's preview is its own origin**, named by the store's slug | One host with a path per store | The browser keeps origins apart, so one store's AI-written code can't read another store's preview storage or cookies. This is the run-time wall behind the validator's ban (ARCHITECTURE §3.3). |
| **A signed link, `noindex` and test-mode checkout** (decided 2026-10-05 on #284) | An open preview | Unchanged: a draft is private and must never be indexed or take real money. |
| **The templates' demos are the one exception: open, on one shared host, `demo.my-store.one/?theme=<key>`** (decided 2026-11-26 with Kshitij, #1732, §9) | A signed link to each demo store's `{slug}-preview.` host (2026-11-24); `{key}-demo.my-store.one`; `{key}.demo.my-store.one` | A demo is a template written in this repo by people, never AI code, on public sample data: nothing in it is private, so it needs no link and one origin for every theme reads nothing another theme could hide. `demo` is one label deep, so the wildcard and its free certificate cover it (a second level needs a paid certificate). |

---

## 2. The domain (set up once)

The domain is the live shops' too ([LIVE-SHOP.md](LIVE-SHOP.md) §6): these steps set it up for both.

1. **Register `my-store.one`** (bought by Gaurav, 2026-10-15)
   and add it to Cloudflare as **its own zone**, apart from `dripfunnel.ai` (#287).
   *Why:* a separate registrable domain keeps preview cookies and scripts away from the
   consoles.
2. **Add one proxied wildcard DNS record**, `*.my-store.one` (by hand; dev's shops share it, every label ending in `-dev`, #2139). Cloudflare's free Universal SSL
   certificate covers `*.my-store.one`, one label deep, which is why a preview is
   `{slug}-preview.` and not `{slug}.preview.`.
   *Why:* a new store's preview works the moment it exists, with no DNS or certificate step.
3. **Add one Worker route**, `*.my-store.one/*` → the edge Worker (prod's store-proxy, #428's; dev's narrower `*-dev.my-store.one/*` → dev's store-proxy, so a dev preview is `{slug}-preview-dev.my-store.one`, #2139). Leave the request path and query out of each zone's Logpush (LOGGING §9).
4. **Submit `my-store.one` to the Public Suffix List** *(proposed)*, as `github.io`,
   `pages.dev` and `r2.dev` are.
   *Why:* browsers then treat each `{slug}.my-store.one` and `{slug}-preview.my-store.one` as a
   separate site, so one store's preview can't even set a cookie for another store or a live shop. Acceptance takes weeks and then ships with
   browser updates; until then the `__Host-` cookie (§5) and the validator's cookie ban
   (ARCHITECTURE §3.4) cover the gap.
5. **The label is the store's slug with `-preview` added**: `store.slug`, unique across the
   platform and never changed (decided 2026-10-15, [../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md) §2).
   It replaces the opaque `storefront.preview_key` (decided 2026-10-09, built on #518); the column is read still and #746 drops it. A slug ending `-preview` is reserved, so no live address can collide with a preview.
   *Why:* the live shop at `{slug}.my-store.one` already shows that the store exists, so an opaque
   key hides nothing, and the signed link (§5), not the name, is what opens a preview.

---

## 3. What is kept in R2

| Path | Holds | Why |
|---|---|---|
| `storefront-sites`: `stores/{id}/preview/{change id}/` | One folder per accepted change: `index.html`, the theme's own chunks and core's runtime under `assets/core/` (React, core and the allowed libraries, about 1.1 MB) | A folder per change makes undo and "back to the previous draft" a pointer move. The runtime is copied into each folder (decided 2026-11-13): the edge Worker serves a preview from its folder alone, and nothing hosted a shared copy, so previews were blank. |
| `design_draft.preview_deploy_ref` (Postgres, DATA-MODEL §7) | Which change folder the preview link shows | The pointer is state the studio shows, kept beside the draft it belongs to. |

- Preview folders are deleted once a publish has made the draft live, except the current one.
  *Decided on #317:* nothing older is kept: undo and discard make new changes (§4), so an old folder is never shown again.
  The daily clean-up deletes every folder but `design_draft.preview_deploy_ref` whose files were written before the store's
  latest live publish, once per publish and the longest-waiting store first (`storefront.previews_tidied_at`, LIVE-SHOP §4
  step 11).
- The theme's chunks stay behind the edge Worker, never on the public asset host.
  *Why:* a draft's code and words are private until published.

---

## 4. Making a preview

**After each accepted studio change** ([AI-STUDIO.md](AI-STUDIO.md) §4):

1. The change passes the fast gate in the store's container, and the gate's bundle is the
   preview.
2. The store's `StudioSession` Durable Object reads the bundle's files out of the container and, after the frame
   has swapped and in the background (AI-STUDIO §4 steps 5–7, #1241), writes them to
   `stores/{id}/preview/{change id}/`, in parallel, once the draft bundle is written.
   *Why:* the container has no credential and no network (ARCHITECTURE §6.1); the Durable Object
   makes every outside call.
3. The Durable Object moves `design_draft.preview_deploy_ref` to the new folder.
4. The next request to the preview link gets the new version, within 10 seconds of the frame (decided on #1241; a
   save that fails is tried again after 0.5, 2 and 8 seconds). **The preview's lookup is never cached** (§5 step 4).
   *Why:* the Cache API is per data centre, so a cached pointer could show an old draft for a
   while elsewhere. Preview traffic is only the merchant's team, so asking the API every time
   costs nothing that matters.

**For a brand-new store:** each template's preview bundle is built once per core version, when
the template ships with a core release (ARCHITECTURE §2.3). Creating the store's repo copies that
bundle into the store's first preview folder, a server-side R2 copy (SAAS §5 step 7).
*Why:* the preview opens seconds after the merchant picks a template, without starting a
container.
*As built on #486:* the bundle is the fast gate's bundle step over `templates/storefront/themes/{key}/`. Since the
preview host answers every page address with the same `index.html` (§5 step 4), the runtime picks the page from the
address: a core route's page, then the longest item prefix (`/products/…`), then the theme's own paths, else the 404
page (`apps/sandbox/src/runtime/routes.ts`).

**Other moments:**
- **Undo** is a new change (a revert), so it gets a new preview by the same steps.
- **Publish** leaves the preview as it is: the draft and the live site are now the same.
- **A core upgrade** reaches the preview the next time the studio opens, because the container
  starts from the new version's image.

---

## 5. Opening a preview

1. **The merchant presses "Open preview"** in the portal. The Store API checks the session and
   the store (ACCESS §3) and signs a link: `https://{slug}-preview.my-store.one/__open?t=<token>`.
   The token names the store and the user, is signed with a Worker secret, and expires
   after **7 days** (decided on #317, as proposed).
   **Built on #317:** the Store API's `openStorefrontPreview`, renamed `previewLink` on #318 (the `publish` capability; refused to a staff setup session, which has no store user;
   staff impersonating and an elevated support session issue it as the user they act as, ACCESS §8, §8.1, #1344) answers the link and records `storefront.preview_opened`. The token is sealed with
   AES-GCM under `PREVIEW_LINK_KEY`, so its holder can't read who issued it, and carries the store, the user,
   `storefront.preview_epoch` and the expiry.
   ~~*2026-11-24:* the Admin API's `templatePreviewLink` signs the same link for a category template's demo store.~~
   Replaced on #1732: a template's demo opens on the open demo host with no link (§9).
   *Why:* only the portal can hand out a preview, and every link runs out.
2. **The edge Worker checks the token**: its signature, its expiry, and that **the token's store
   is the store the hostname's slug resolves to**. Any mismatch gets the same "This
   preview link has expired" page as an expired link. On a match, and after the same access re-check as step 4, it
   sets a `__Host-df_preview` cookie (HttpOnly, Secure, SameSite=Lax, signed, naming the store and
   the user) and redirects to `/` without the token.
   **Built on #317:** the edge Worker passes `__open` to the API's `StorefrontEdge.openPreview`, which opens the token and
   runs step 4's re-check against the host's store; the cookie is sealed by the edge Worker with its own `PREVIEW_SESSION_KEY`
   and also names the store's host label and the change folder its chunks come from (step 4).
   **Lifetimes:**
   - the **cookie is a 15-minute sliding session** (decided on #317, as proposed), renewed by every HTML or
     `/shop-api` request that passes the re-check (step 4);
   - the **link is only the way in**: valid for its own lifetime (7 days), and opening it again starts a new session as long as its issuer still has
     access and the store hasn't ended its links.
   The `__open` response, like every response on a preview host, carries
   `Referrer-Policy: no-referrer`, and the token is never logged: the edge Worker writes
   `/__open?t=:token`, and the zone's request logs leave out the query (LOGGING §9).
   *Why:* the slug is not secret (it is in every shared link and the live address), so a valid
   link for store A must never open store B's draft. The link is a bearer credential for its
   lifetime (§8), so it must not land in a log or a Referer. The token doesn't stay in
   browser history or leak in a Referer, and the `__Host-` prefix ties the cookie to this one
   subdomain.
3. **Every later request needs the cookie, naming this host's store** (except the studio frame's
   requests under `/__studio/{session}/`, which present the studio-session id instead: §6). Without it, or once the
   session has run out (a tab left idle for over 15 minutes), the Worker answers with a plain
   page that shows no store data: "This preview has closed. Open it again from your link or from
   the portal." `/shop-api` answers the SPA with an error that makes it show the same screen.
   **Built on #307:** that error is `PREVIEW_CLOSED`; core's runtime then replaces the page, on its first request or any
   later one, with core's own closed screen and no store data.
4. **Which check runs on which request:**
   - **HTML and `/shop-api/*` requests get the full re-check.** The Worker asks the API for the
     store's current preview folder (no cached lookup, unlike live sites: LIVE-SHOP §5 step 1),
     and the same call re-checks access:
     - the user the cookie names must still have an active membership of the store with the right
       to see its storefront (ACCESS §5);
     - the cookie's revocation number must equal the store's current one
       (`storefront.preview_epoch`, built on #317, which "End all preview links" or a team
       member's removal moves on).

     On a pass, the Worker **renews the 15-minute session cookie**. Otherwise it serves the page
     of step 3.
   - **Chunks need a valid cookie only** (signature, expiry, this host's store), with no API call.
     The Worker **checks the cookie first and only then** looks in its cache, under the store,
     the change folder and the path. The copy it stores carries `Cache-Control: max-age=31536000,
     immutable`, which the Cache API keeps. The response it sends carries `Cache-Control: private,
     max-age=31536000, immutable`, so no shared cache serves it to a request without the cookie.
     Whether the Cache API keeps responses marked `private`: *checked 2026-10-11 on #317*, Cloudflare's Cache API page
     doesn't say (it refuses `Set-Cookie`, and answers 413 when `Cache-Control` says not to cache), so the stored copy
     never depends on it, as decided.
   **Built on #317** (`store-proxy/src/preview.ts`): HTML and `/shop-api` ask `StorefrontEdge.previewAccess` (an active
   merchant seat whose role holds `publish`, an active user, the same `preview_epoch`, the key still the store's, and
   neither store nor partner closed) and get the current folder; chunks are any path whose last part has an extension
   other than `.html`, read from the cookie's folder. Pages are only read: any method but GET and HEAD gets 405 before the
   re-check. `/shop-api` takes writes (the cart) and renews the session as step 2 says; a cross-site post never carries
   the `SameSite=Lax` cookie, so it gets the closed answer.

   *Why:* a removed team member or vendor, a user whose capability was taken away, or "End all
   preview links" loses the HTML and `/shop-api` at once. Because the session lives 15 minutes and
   is renewed only by a passing re-check, revocation reaches the chunks within 15 minutes too, with
   no API call per chunk. A theme's chunks are useless without its HTML.

   The Worker then serves `index.html` for any HTML path that isn't a file (the SPA fallback),
   with:
   - `Cache-Control: no-store` on HTML;
   - `X-Robots-Tag: noindex, nofollow`, and a `robots.txt` that disallows everything;
   - the same CSP as live sites, except under `/__studio/{session}/`, where the studio frame's
     stricter CSP applies: its own origin, plus the platform's media host for images (ARCHITECTURE
     §3.5).

   *Why:* a fresh change shows on the next load, a draft never reaches a search engine, and the
   browser's walls are the same as on the live site.
5. **`/shop-api/*` goes to the API Worker (its placed default `fetch`, #1292) only after the full re-check of step 4** (the slug
   isn't secret, so the hostname alone opens nothing: no test-mode cart or checkout either). The
   API Worker finds the store from the slug in the hostname
   ([../ARCHITECTURE.md](../ARCHITECTURE.md) §8). The SPA reads products, prices and stock live.
   *Built on #518, for the key it replaces:* the API Worker reads `{slug}-preview.<SHOP_DOMAIN>` only; a slug that names no
   store, or a closed partner's store, finds nothing, whatever public key comes with it. There
   the API ignores any shopper session and refuses sign-in, code requests and sign-out
   (`NOT_IN_PREVIEW`), so every caller is a guest.
   **What a link holder can do there** is exactly what a shopper can do on the live site, in
   test mode, and nothing more:
   - read the same public store-key surface: the published catalogue, prices and stock as
     shoppers see them, never a draft product, a cost, a stock count beyond what shoppers see,
     or another customer's or any order's data;
   - keep a **test-mode guest cart** and check out in test mode, as a guest. The holder is never
     the issuer: the cookie names the issuer only so step 4 can re-check their access, and the
     issuer's id never reaches the page, the cart or a log line;
   - an order placed there is a test order (test-mode checkout, decided 2026-10-05 on #284),
     kept apart from real ones.

   *Why:* catalogue changes show in the preview at once, with no build, and a shared link
   exposes nothing a shopper couldn't already see, apart from the draft's design.
6. **Checkout runs in each provider's test mode** (decided 2026-10-05 on #284). **Express wallets
   (Apple Pay, Google Pay) are hidden on every preview host** (decided 2026-10-13 with Gaurav on #313): a
   preview's checkout offers cards and the provider's other test-mode methods, never a wallet; wallets show only
   on a live shop, where the provider offers them.
   *Why:* each wallet registers the domain it runs on, and a preview's is the shared preview domain, not the shop's.
   **Built on #313:** core's Stripe adapter asks Stripe's Payment Element for Apple Pay and Google Pay (`'auto'`) only
   when the render mode is `live`, and `'never'` here and in the studio frame; core's sealed payment element says it is
   a test ("Test mode. No real payment is taken on this preview.", with Stripe's test card).
   **Test keys also serve the live storefront** (decided 2026-11-23, while stores integrate their providers): checkout
   uses the keys saved for its own mode, else the store's test keys, and talks to the provider in the mode of the keys it
   uses. So test keys alone take test payments on the live storefront too, on every environment, prod included. The
   order still follows the host: on a live storefront it is a real order (stock, emails, delivery), paid in test. Live
   keys never serve a preview: a preview's order is a test order, and must never take real money.

---

## 6. Isolation and security

- **One origin per store**, plus the Public Suffix List entry once accepted (§2 step 4).
- **The store comes only from the hostname's key**, looked up by the Worker. A path or a
  parameter can't name another store, and a link, cookie or studio-session id for one store is
  refused on another store's host (§5 steps 2–3; an isolation test on #317).
- **Nothing on a preview host answers without the cookie**:
  - HTML and `/shop-api` get the full access re-check on every request;
  - chunks get the cookie, which only a passing re-check renews, every 15 minutes;
  - the studio's frame on this host is cross-site inside the portal, where the cookie isn't
    sent. So everything under `/__studio/{session}/` (its HTML, chunks, `/shop-api` and
    WebSocket) presents the studio-session id in the path instead. The id is store-bound and live
    only while renewed through the same re-check (AI-STUDIO §3 step 6, §8).

  Each has an isolation test on #317 (§5 steps 3–5).
- **A draft is private**: its files sit behind the cookie check, never on the public asset host.
- **No secret reaches the browser** beyond the session cookie. The SPA uses only the public
  store key (ARCHITECTURE §5).
- **The demo host is the one open host** (§9): it serves only a store with `is_demo` that is an offered template's
  demo, and its Shop API is a guest-only preview's, so it can't open a merchant's draft or data.
- **The sealed "Preview" banner** sits in the browser's top layer, so a theme can't hide it
  (ARCHITECTURE §3.5).

---

## 7. Cost

Preview traffic is small: the merchant and their team. It costs one Worker request per page
($0.30 per million), R2 storage of a few hundred KB per change, and the domain's yearly fee.
There is no per-store hostname fee.

---

## 8. Open questions

- The Public Suffix List submission for `my-store.one` *(proposed)*.
- ~~The preview link's lifetime~~ 7 days (decided on #317). ~~Whether the merchant can revoke shared
  links.~~ Yes: access is re-checked on every page, and the store's revocation number ends every
  link at once (§5 step 4).
- ~~Whether a preview link may be passed to someone outside the store's team.~~ **Yes** (decided
  2026-10-09 with Gaurav, #520): a link works for whoever holds it, only while the user who issued
  it still has access and the store hasn't ended its links (§5 steps 2–4). A merchant can ask a
  friend for feedback. **End all preview links** stops every copy at once:
  - it is in Open preview's menu in the studio, for those with the `publish` capability
    (ACCESS §5; a Manager doesn't see it, and the API refuses them);
  - it asks first, then moves `storefront.preview_epoch`, and is recorded as
    `storefront.preview_links_ended` (LOGGING §3);
  - it is specified in ui/store/FIRST-RELEASE (the Storefront studio) and built on #318 (the API)
    and #319 (the screen).
- ~~The `storefront.preview_key` column and its format.~~ 10 lowercase base32 characters, made
  with the store (decided 2026-10-09; built on #518, migration 0232). Replaced by the store's slug
  (decided 2026-10-15, §2 step 5, built on #744); #746 drops the column.
- ~~Previews on dev and locally.~~ The domain is a Worker variable per environment,
  `SHOP_DOMAIN` (replacing `PREVIEW_DOMAIN`), validated at boot: `my-store.one` in prod and on dev, where
  `SHOP_LABEL_SUFFIX=-dev` ends every label (#2139; `my-shop.dev` before), and `my-store.localhost` locally (decided 2026-10-15;
  before it `webpreview.store`, decided 2026-10-09). It names live and preview hosts alike.
- ~~Whether the consoles show a store's preview address.~~ They don't: a preview opens only
  through the merchant's signed link (decided 2026-10-09, #518).
- ~~Express wallets in preview~~ Hidden on preview hosts, shown on live shops where the provider offers them
  (decided 2026-10-13 on #313, §5 step 6).
- ~~How long old preview folders are kept~~ Until the next publish goes live, then deleted bar the current one (decided on
  #317, §3).

---

## 9. The templates' demos

Each offered template's demo store (admin FIRST-RELEASE §11d, DATA-MODEL §7.2) opens at
**`https://demo.<SHOP_DOMAIN>/?theme=<template key>`**, for example `demo.my-store.one/?theme=thread`
(decided 2026-11-26 with Kshitij, #1732, §1). Built on #1732 (`store-proxy/src/demo.ts`).

1. **Open, with no link.** Anyone holding the address opens it: a demo is a template on its category's
   sample catalogue, nothing private.
2. **The theme sticks with a cookie.** `?theme=` takes the template's key or its name, in any case (`?theme=thread`
   and `?theme=Thread` alike; a key wins over another template's name, decided 2026-11-26 with Kshitij). It sets
   `__Host-df_demo` (HttpOnly, Secure, SameSite=Lax), which holds only the template's key, whichever was asked; later pages, chunks and `/shop-api` use it, and a new `?theme=`
   switches it. Two tabs on different themes share it: the last opened wins (accepted on #1732).
3. **What it serves.** The edge Worker asks the API's `StorefrontEdge.demoSite(asked)` for the template's key, its demo
   store and its preview folder: only an offered template whose `demo_store_id` is a store with `is_demo` and a preview in place,
   in an open store under an open partner. Its answer is kept a minute (the data is public). Anything else (no theme,
   an unknown, retired or unready template) gets "No demo for this template", with no store data.
4. **Headers.** As a preview's (§5 step 4): `X-Robots-Tag: noindex, nofollow`, a disallow-all `robots.txt`,
   `Referrer-Policy: no-referrer`, the files' own CSP, `no-store` on HTML. Chunks are `no-cache`: every theme shares
   the origin and its file names, so the browser asks again rather than keep another theme's copy. Pages are only read
   (405 for any other method); `/__open` and `/__studio/` answer nothing.
5. **Its Shop API.** `/shop-api/*` goes to the API, which finds the demo store from the cookie on the demo host
   alone (`auth/shopCaller.ts`). It is a preview caller: guests only (sign-in refused `NOT_IN_PREVIEW`), test-mode
   checkout, wallets hidden (§5 steps 5–6).
6. **Who links to it.** Admin › Templates › Preview (each opening logged, `storefront_template.preview_opened`) and
   the Store API's `storefrontTemplates.demoUrl` (the merchant portal's "View demo ↗"), once the demo is ready.
7. **The name.** The slug `demo` is reserved ([../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md) §2), and a live
   store's address never resolves `demo.`. Migration 0418 stops the deploy if a store already holds it, rather than
   rename that store.
