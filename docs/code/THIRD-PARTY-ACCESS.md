# THIRD-PARTY-ACCESS.md: every third-party account, token and key

This lists every outside account, credential and approval the platform needs. For each one
it says:

- what it is for,
- who owns it,
- where it is kept,
- which build slice first needs it,
- what must be applied for early because approval takes time.

It collects what the specs already decide. Where a spec leaves the provider open, the
provider is marked *(ask)* or *(decide)*. The list was built from `docs/` and from the
Claude Design prototypes in `../../designs/`.

Last updated: 2026-12-30 (#2179: Shipping Xpress beside Shiprocket in India, §3.2). Before: 2026-12-29 (#2165: UAE stores take Stripe through Connect and bank transfer, §3.1). Before: 2026-12-28 (#2152: the API signs store builds’ upload credentials itself, `R2_STOREFRONT_API_TOKEN` gone, §2.1, §8.1). Before: 2026-12-24 (#2148: no Cloudflare Access gate on dev or feature console hosts). Before: 2026-12-24 (#2140: production's callbacks on `admin.shopevy.com` and `hooks.shopevy.com`, `OLD_HOOKS_HOST`; the switch is setup/prod.md §3.10). Before: 2026-12-23 (#2139: dev's shops on `my-store.one`, `my-shop.dev` retiring). Before: 2026-12-23 (#2137: the records partners' email senders point at on the sender domain, §2.4). Before: 2026-12-23 (#2107: the dev database on dbpg01, its tunnel's service tokens and the dev workflow's new secrets, §2.2, §8). Before: 2026-12-21 (#2107: dev and feature environments moved to `shopevy.com` on the "Shopevy" Cloudflare account, dev's hosts `*-dev`). Before: 2026-12-16 (#2041: product photos no longer depend on Cloudflare image resizing). Before: 2026-12-08 (#1943: a partner's own Stripe keys for its merchants' plans, §3.1). Before: 2026-12-03 (#1869: `PUBLISH_CHECKS=off` still refuses a build that wrote no site, §8.1). Before: 2026-12-01 (a Notify code sends only `{{code}}`: AWS refuses `brandName`, filling it from the configuration's display name, §4). Before: 2026-11-30 (#1789: AWS End User Messaging Notify as a fourth SMS provider, one-time codes only, on either route, its codes waiting 30 s then 60 s between resends, §4, §8.1, §8.3). Before: 2026-11-26 (#1744: a partner's own Razorpay keys for its merchants' plans, §3.1). Before: 2026-11-25 (#1719: Unsplash's Access Key, `UNSPLASH_ACCESS_KEY`, §9). Before: 2026-11-23 (Shiprocket's adhoc order: 10-digit phones, cash on delivery, the sales channel, refusals logged by field; its tracking also asked every half hour, read from `current_status`; pickup locations looked up before they're added; COD remittance marks orders paid; checked against apidocs.shiprocket.in). Before: 2026-11-19 (#1612: Google Maps keys are saved in the admin and partner consoles, a partner's own or Shopevy's, no longer a Worker variable; the frame finds the store's key by its id, §2.12, §4, §8.1). Before: 2026-11-19 (#1609: the warehouse form's map is always shown and has an address search, so the browser key is also restricted to the Places API (New), §2.12). Before: 2026-11-18 (#1563: an OpenAI key, DeepInfra's included, is checked before saving like an Anthropic one, §4). Before: 2026-11-17 (#1543: Shopevy's own SMS and WhatsApp accounts are set in the admin console, not Worker values, the `MSG91_*`, `TWILIO_*`, `SNS_*` and `SMS_ROUTE_*` values gone; Admin enables them per partner and a partner with both chooses which sends, §1, §2.8, §4, §8.1, §8.3). Before: 2026-11-17 (#1542: a partner's complete SMS account sends whatever state Shopevy's is in; no fallback between accounts, §4, §8.1). Before: 2026-11-17 (#1489: Shiprocket is each store's own API user, sealed per store in `courier_account`; its tracking hook is per store, §3.2). Before: 2026-11-16 (#1018: the partner console's SMS panel built, §4). Before: 2026-11-16 (#1506: portal codes go by WhatsApp as `code.portal` on the `whatsapp` deliverer, §4). Before: 2026-11-16 (#1504: the partner's WhatsApp Business account on Meta's Cloud API and its WhatsApp switch, built; cart reminders go through it and the MSG91 WhatsApp adapter is gone, §2.8, §4, §8.3). Before: 2026-11-16 (#1017 part 2: AWS SNS as a third SMS provider, `india` and `rest` routes for Shopevy's default (`SNS_*`, `SMS_ROUTE_*`) and a partner's own, §2.8, §4, §8.1, §8.3). Before: 2026-11-16 (#1017: Shopevy's own MSG91 and Twilio send every partner's texts from five Worker values until the partner's own account for a provider is complete, and the partner's SMS switch; built, §2.8, §4, §8.1, §8.3). Before: 2026-11-16 (with Gaurav, not built yet: WhatsApp is Meta's Cloud API only, for portal codes and cart reminders; the partner's WhatsApp and SMS are two panels, §2.8, §4, §8.3). Before: 2026-11-16 (a Claude sign-in offers and runs only `claude-haiku-4-5`, §2.6). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`, its hosts without `dev-`). Before: 2026-11-06 (#1308: the AI's photo sources are `AI_PHOTO_SOURCES` as set, Pexels and Pixabay included when named, §9). Before: 2026-11-05 (#1244: the AI's photos only from Openverse and Wikimedia Commons, §9). Before: 2026-11-02 (#1178: Shopify's CSV files need no account, §3.4). Before: 2026-11-02 (#1164: `PUBLISH_CHECKS`, §8.1). Before: 2026-11-02 (#1002: `CODE_CHECK` skips text codes only, §8.1). Before: 2026-11-01 (#1112: `VITE_PLATFORM_URL`, §8, §8.1). Before: 2026-11-01 (#1086: the production database on PlanetScale, §2.1, §2.2, §8). Before: 2026-10-31 (#1071: the dev database on PlanetScale, §2.2, §8). Before: 2026-10-31 (Pexels, Openverse and Wikimedia Commons join the photo search, `PEXELS_API_KEY`, `AI_PHOTOS`, `AI_PHOTO_SOURCES`, §9). Before: 2026-10-30 (Pixabay for the studio's free photos, `PIXABAY_API_KEY`, §9). Before: 2026-10-29 (#1006: AI provider layers, the authentication-flow table in §2.6, SAAS §9.3). Before: 2026-10-29 (#878: Crashlytics for the merchant app, §2.8, §4, §7, §8). Before: 2026-10-29 (#872: Crashlytics built for the delivery app, §2.8). Before: 2026-10-28 (#876: Crashlytics for the shop app, §2.8, §8). Before: 2026-10-28 (#869: the shop app's per-store secrets named, §3.7). Before: 2026-10-28 (#950: the Claude and ChatGPT sign-ins and their gate, `AI_SIGN_IN`, §2.6, §8.1). Before: 2026-10-27 (#848: the delivery app's `STORE_KEY` and store file, §8). Before: 2026-10-27 (#858: `GOOGLE_MAPS_SERVER_KEY` read for arrival estimates, §2.12, §8.1). Before: 2026-10-26 (#842: silent pushes, §2.13). Before: 2026-10-26 (#860: the shop app's `STORE_KEY` and store file, §8). Before: 2026-10-26 (#840: Expo push built, `EXPO_PUSH_TOKEN` and `PUSH_LOCAL`, §2.13, §8.1). Before: 2026-10-23 (#839: riders' sign-in codes use `code.shopper_sign_in`, so no new template, §4). Before: 2026-10-23 (#838: the `rider.invited` text, §4). Before: 2026-10-22 (proposed for the shop and delivery apps: Expo push §2.13, the Routes and native Maps keys §2.12, the merchant's own store accounts §3.7). Before: 2026-10-22 (#815: warehouse pins in the merchant portal through the same frame, §2.12; Shiprocket takes a pinned location's coordinates, EasyPost doesn't, §3.2). Before: 2026-10-22 (#814: the Google Maps browser key, served only in the map frame's page and restricted by referrer to the hooks host, §2.12 and §8.1). Before: 2026-10-21 (#428: two edge targets, store-proxy in prod). Before: 2026-10-18 (#790: `GHCR_PULL_TOKEN` in §8.1, and the build image's pull is no longer token-free). Before: 2026-10-17 (the `templates` workflow reads the R2 storefront values, §8). Before: 2026-10-15 (with Gaurav: `my-store.one` bought for every store's live address and preview, replacing `webpreview.store`; `my-shop.dev` registered for dev, §2; `SHOP_DOMAIN` replaced `PREVIEW_DOMAIN`, §8, built on #744; #745 took out the per-store Cloudflare hostnames). Before: 2026-10-12 (#496: the merchant mobile app's `PARTNER_KEY` and partner-file values, §8.1). Before: 2026-10-11 (#517: the R2 storefront upload credential read, with its API token and the bucket names; #317: `CF_CACHE_PURGE_TOKEN` read; #518: `PREVIEW_DOMAIN` read by the code). Before: 2026-10-09 (#522: the Claude GitHub App now serves `@claude` in issues only; storefront builds on GitHub Actions with OIDC; R2 instead of Pages per store; `webpreview.store`).

---

## 1. Rules for every credential

These restate [../ARCHITECTURE.md](../ARCHITECTURE.md) §7 and the AGENTS.md security rules.

| Rule | Consequence |
|---|---|
| **Secrets live in Workers secrets or Cloudflare Secrets Store** | Never in the repo, a bundle, `.npmrc`, logs, error messages or a store repo |
| **One set per environment** | local, preview, staging and production each get their own. Local and preview use test or sandbox modes only |
| **Least scope the provider allows** | One Worker holds every secret, so each token is narrowed to exactly what it calls: named permissions, named zones, named accounts |
| **No secret in an SPA or a storefront** | Only publishable identifiers (Stripe publishable key, public store key, analytics IDs) may reach a browser |
| **Credentials partners and merchants give us are encrypted at rest** | A partner's AI, courier, SMS/WhatsApp, Google sign-in and support-chat credentials (§4) and a merchant's payment, courier, AI and Shopify credentials (§3) go in Postgres, encrypted with a platform key-encryption key (§5). They are never shown again after saving, only a masked hint and "connected on" |
| **Every credential has an owner and a rotation date** | DF Admin shows its health, last check and rotation date, never its value ([../ui/admin/CONSOLE-DESIGN.md](../ui/admin/CONSOLE-DESIGN.md) R1) |
| **CI secrets live in GitHub Actions** | Only secrets CI itself needs: deploying, Neon branches, publishing the package. Store repos hold **no platform secret** ([../api/SAAS.md](../api/SAAS.md) §5 step 5) |
| **Exception: Shopevy's own SMS and WhatsApp accounts live in Postgres** (decided 2026-11-17, #1543) | A Super admin enters them in the admin console, so they change without a deploy; they are sealed with `CREDENTIALS_KEK` in `platform_credential`, every column readable by `app_system` alone, shown back as their last four only, like a partner's (§4, §8.3). Every other Shopevy secret stays a Worker secret |

Legend:

- **Owner**: who holds the account. DF = Shopevy, Partner, or Merchant.
- **Slice**: the build step in [../api/PLATFORM-PROMPT.md](../api/PLATFORM-PROMPT.md) §8 that
  first needs it.
- **Lead time**: approval or verification that takes days or weeks. Start it early.

---

## 2. Accounts Shopevy must own

### 2.1 Cloudflare

This covers hosting, the API, jobs, files, domains and edge security.

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **Cloudflare account** on **Workers Paid** | Workers, Pages, Queues, Workflows, Hyperdrive, R2, KV, Cron, rate-limit bindings | Account | — | 1 |
| **Account ID** and **zone ID** for `shopevy.com` (and `dripfunnel.ai` until the clean-up after #2140) | Every API call and deploy | Identifier (not secret) | `wrangler.jsonc` and CI variables | 1 |
| **`shopevy.com` zone** on Cloudflare, and access to its registrar | admin, platform, hooks, the house partner's hosts, Cloudflare for SaaS (shared with dev); `dripfunnel.ai` keeps the old hooks host and two DNS-only edge CNAMEs until the clean-up after #2140 | Account | — | 1 |
| **CI deploy token** (production account) | `prod.yml`: `wrangler versions upload` of the API Worker, from `main` only. `promote.yml`: `wrangler versions deploy` to promote that Worker version and `wrangler pages deploy` of the three Pages projects, triggered by hand ([ROLLBACK.md](ROLLBACK.md)) | API token, scoped to *Workers Scripts: Edit*, *Pages: Edit*, *Workers Routes: Edit* on the zone, *Queues/Workflows/Hyperdrive: Edit* | GitHub environment `prod` secret `CLOUDFLARE_API_TOKEN`, variable `CLOUDFLARE_ACCOUNT_ID` | 1 |
| **Cloudflare account "Shopevy"** (Workers Paid) with the **`shopevy.com`** zone | Production, every feature environment **and the long-lived dev environment** (ARCHITECTURE §6), apart by hostname only. Tokens can't be narrowed to certain Workers, so the dev and feature tokens can reach production too ([FEATURE-ENVIRONMENTS.md](FEATURE-ENVIRONMENTS.md) §3, #2107) | Account | — | 1 |
| **Dev environment token** (Shopevy account) | The `dev` workflow: the Worker, the three Pages projects, and DNS and routes for `{admin,platform,store,hooks}-dev.shopevy.com` | API token: *Account*: Workers Scripts Edit, Cloudflare Pages Edit, Hyperdrive Edit; *Zone `shopevy.com`*: Zone Read, DNS Edit, Workers Routes Edit | GitHub environment `dev` secret `CLOUDFLARE_API_TOKEN` | 1 |
| **Feature environments token** (Shopevy account) | The `feature-env` workflow: Workers, Pages, Hyperdrive, DNS and routes for `<slug>-*.shopevy.com` | API token: *Account*: Workers Scripts Edit, Cloudflare Pages Edit, Hyperdrive Edit; *Zone `shopevy.com`*: Zone Read, DNS Edit, Workers Routes Edit | GitHub environment `feature` secret `CLOUDFLARE_API_TOKEN` | 1 |
| **Custom hostnames token** (runtime) | Creating, checking and deleting Cloudflare for SaaS custom hostnames for partner portal hosts and merchant domains ([../api/SAAS.md](../api/SAAS.md) §8) | API token, scoped to *SSL and Certificates: Edit* and *Custom Hostnames: Edit* on the SaaS zone only | Worker secret | 4 (partner hosts), 6 (merchant domains) |
| ~~**Storefront deploy tokens**~~ | **Not needed** (decided 2026-10-09): storefronts are files in R2 served by the edge Worker, not Pages projects ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §1); replaced by the row below | — | — | — |
| **R2 storefront upload credential** (runtime) | The parent R2 credential from which the API mints **15-minute temporary credentials for the private `storefront-sites` bucket, limited to one build's staging folder** (`stores/{id}/uploads/{build id}/`, never a build folder) for a store repo's upload step, after a GitHub OIDC check and a passing report. The API itself copies verified files into the write-once build folders ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §4, §9) | R2 API token with *Object Read & Write* on the storefront buckets only: its key pair signs the build's 15-minute read links and its temporary credential (#517). Cloudflare's REST API isn't asked for one, as it refuses a token limited to buckets | Worker secrets, by the names of §8.1. **Never in a store repo or a container** | 6 |
| **Cache purge token** (runtime) | Purging the edge Worker's cached host lookups after a publish, a domain change or a store's state change (the degraded page is the Worker's own, decided on #317) | API token, scoped to *Cache Purge* on the zone `CF_SAAS_ZONE_ID` names | Worker secret `CF_CACHE_PURGE_TOKEN`, read since #317 | 6 |
| **Cloudflare for SaaS** on the zone | Custom hostnames with automatic certificates for every partner and merchant host. Two edge records per zone, `portal.edge` and `shops.edge`, on the one fallback origin (#428). Wildcard hostnames are Enterprise only; 100 hostnames are included, then $0.10 a month each (checked 2026-10-09, USERS-AND-DOMAINS §5) | Plan add-on | — | 4 |
| — | ~~Wildcard custom hostnames may need **Enterprise**; per-hostname price~~ Checked 2026-10-09: wildcards are Enterprise only; 100 hostnames included, then $0.10 a month each, up to 50,000. So every store's free address and preview are on our own `my-store.one` (decided 2026-10-15, [../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md) §2, §5) | — | — | — |
| **`my-store.one`**, as its own zone on the main account | Every store's live address `{slug}.my-store.one` and preview `{slug}-preview.my-store.one`: one proxied wildcard record, Universal SSL, a Worker route ([../storefront/PREVIEW.md](../storefront/PREVIEW.md) §2) | Domain and zone (Free plan is enough) | Registrar; Cloudflare | 6. Bought by Gaurav (2026-10-15); the proxied `*.my-store.one` record and the `*.my-store.one/*` route to prod's store-proxy (#428's) are added by hand, and the zone's Logpush leaves out the path and query (LOGGING §9); replaces `webpreview.store` (planned 2026-10-09) |
| ~~**`my-shop.dev`**~~ | Dev's shops moved to `{slug}-dev.my-store.one` (#2139, setup/dev.md §2.12); kept only for dev builds' old asset links until it is retired | Domain and zone (Free plan) | Registrar; Cloudflare | 6. Registered by Gaurav (2026-10-15) |
| ~~**Workers for Platforms**~~ | **Not used**: one edge Worker serves every store's files from R2 (decided 2026-10-09; [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §1) | — | — | — |
| **Cloudflare Containers** and **Durable Objects** on the main account | Every studio session: `apps/sandbox`'s image, one container per store with a studio open, held by a Durable Object of the API Worker (decided 2026-10-08 on #470; [../storefront/AI-STUDIO.md](../storefront/AI-STUDIO.md)). Publish builds run on GitHub Actions since 2026-10-09 (§2.3). Limits checked 2026-10-09 and again 2026-10-11 (#482): 6 TiB of memory, 1,500 vCPU and 30 TB of disk running at once, 50 GB of images per account, raised through Cloudflare's account team; sizes and prices in [../storefront/AI-STUDIO.md](../storefront/AI-STUDIO.md) §7. **Size decided on #482: `basic`** (¼ vCPU, 1 GiB, 4 GB disk), started as custom resources because the `durable_object` scheduling policy's `start()` takes no `basic` name; the fast gate peaked at 365 MiB measured on the baseline theme (AI-STUDIO §9). That policy has no `max_instances`, so the platform counts studios itself (AI-STUDIO §7). Still to measure: cold-start time (INF 0) | Account feature; images pushed by `wrangler containers push`, which the `prod` environment's `CLOUDFLARE_API_TOKEN` needs the Containers edit permission for *(to grant on #287)* | Bindings in `apps/api/wrangler.jsonc`; the image is built by release.yml's `sandbox-image` job per core version, pushed to Cloudflare's registry and, publicly, to `ghcr.io/shopevy/storefront-build:<version>`, and its digest recorded in `core_release` (#482); a retired version's image is deleted by `retire-images.yml` with the same token and `PROD_DATABASE_URL` (AI-STUDIO §9, #485) | 6, 9 |
| **R2 buckets**, per environment | Assets, imports, exports, invoices, activity-log archive. **Assets wired on #219** as the `ASSETS` binding: `local` uses wrangler's local R2 (`dripfunnel-assets-local`); **`dripfunnel-assets-dev` is created and bound in `env.dev` (#448); create `dripfunnel-assets`, then add the binding to `env.prod`** (a binding to a missing bucket fails the deploy; until then prod brand uploads answer `NOT_CONNECTED`) | Worker binding (no key) | `wrangler.jsonc` | 5 |
| **R2 S3 API keys** *(decide)* | Only if browsers upload directly with presigned URLs (large imports, photos); a binding can't sign URLs | Access key ID + secret, scoped to the named bucket | Worker secret | 5 |
| **Cloudflare Images binding** (`IMAGES`, #448) | Brand logos and marks served as WebP at most 512 px wide (`apis/store/brandFiles.ts`); billed per unique transformation after 5,000 a month | Worker binding (no key) | `wrangler.jsonc` | 5 |
| **Cloudflare image resizing** (decided 2026-10-05 on #337) | Storefront banners and theme images, and product photos without stored sizes (#2041), from originals in R2 through one core image component | Zone setting | — | 6 |
| **Hyperdrive config**, per environment | Pooling to Postgres; holds the app role's connection string: PlanetScale's **direct** one on production, dbpg01 through its tunnel with the `hyperdrive-db-dev` service token on dev (§2.2) | Binding; the string is set once through `wrangler hyperdrive create` | Cloudflare | 3 |
| **Rate-limit bindings and WAF rules** | Sign-in, signup, invites, password reset, send code, Shop API (ARCHITECTURE §7) | Config | `wrangler.jsonc` and zone | 3 |
| **Turnstile** site key + secret *(proposed)* | Bot check on signup, send-code and password reset, on top of rate limits. Not in the specs yet | Site key (public), secret key | Secret in a Worker secret; site key in the SPA | 4 |
| **Cloudflare Access** on `admin.shopevy.com` (recommended; never less than `admin.dripfunnel.ai` had, #2140) | Extra gate in front of DF Admin | Zero Trust org, plus an identity provider connected to staff SSO (§2.5) | Cloudflare | 11 |
| **Access service token** *(decide)* | Lets CI smoke-test admin previews behind Access | Client ID + secret | GitHub Actions secret | 11 |
| **Logpush** job | Long-term technical logs. **Destination open** (LOGGING.md §7): R2 needs nothing more; a third party needs its token (§2.10) | Job config | Cloudflare | 12 |
| **Secrets Store** (optional) | Account-level secrets shared across environments instead of per-Worker secrets | — | — | 1 |

### 2.2 Postgres: Neon and PlanetScale

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **Neon organisation and production project**, on a paid plan | Production's database until 2026-11-01 (#1086), kept, frozen, as the rollback ([ROLLBACK.md](ROLLBACK.md)); prod's disposable CI test branch stays there | Account | — | 3 |
| **Neon dev project** `dripfunnel-dev` | One branch per feature environment ([FEATURE-ENVIRONMENTS.md](FEATURE-ENVIRONMENTS.md)); its default branch held the dev database until 2026-10-31 (#1071) and is kept, frozen, as feature environments' starting copy | Project | — | 1 |
| **dbpg01** `shopevy` (Postgres 18, Softobotics' own server, VPN only) | The persistent dev database (#2107), with the same roles, `neondb_owner` and `app_login` ([../setup/dev.md](../setup/dev.md) §2.3). Its server certificate is self-signed, valid to 2027-12-22, and uploaded to Cloudflare as Hyperdrive's CA | Server, run by Softobotics' database administrator | — | 1 |
| **Tunnel** `dbpg01-dev` and **Access application** `db-dev` | Publish dbpg01 at `db-dev.shopevy.com` to Access service tokens only (Service Auth) | Cloudflare Zero Trust (Free) | Cloudflare; the tunnel's run token only on the server running `cloudflared` | 1 |
| **Service tokens** `hyperdrive-db-dev`, `github-db-dev` (non-expiring) | Pass the `db-dev` Access application: Hyperdrive's, and `dev.yml`'s tunnel for migrations | Client id and secret | Inside the dev Hyperdrive config; GitHub environment `dev` secrets `DEV_DB_ACCESS_CLIENT_ID`, `DEV_DB_ACCESS_CLIENT_SECRET` | 1 |
| **PlanetScale database** `dripfunnel-dev` (Postgres 18, Mumbai, PS-10) | The persistent dev database from 2026-10-31 (#1071) until dbpg01 replaces it (#2107) | Account | PlanetScale, billed through Cloudflare or PlanetScale | 1 |
| **PlanetScale database** for production (Postgres 18, Mumbai, PS-40, single node) | The production database since 2026-11-01 (#1086), with the same roles as dev: its default `postgres` role only sets up `neondb_owner` and `app_login` ([../setup/prod.md](../setup/prod.md) §3.3) | Account | PlanetScale | 3 |
| **Neon API key** (scoped to `dripfunnel-dev`) | The `feature-env` workflow creates, and later deletes, each feature environment's branch | Project-scoped API key | GitHub environment `feature` secret `NEON_API_KEY`, variable `NEON_PROJECT_ID` | 1 |
| **App role** connection string (`app_login`, direct) | The Worker's runtime role, **without** `BYPASSRLS`, for row-level security ([../api/DATA-MODEL.md](../api/DATA-MODEL.md) §5) | Password | Inside the Hyperdrive config only | 3 |
| **Migration role** connection string (direct) | Owns the schema; runs `apps/api/migrations` before each deploy, over the direct connection, not Hyperdrive | Password | GitHub environment `prod` secret, production environment only | 3 |
| **Persistent dev database** (`DEV_DATABASE_URL`) | The `dev` workflow's Migrations step runs `apps/api/migrations` against dbpg01's `shopevy` before each deploy, through the tunnel the workflow opens on `127.0.0.1`; unlike `TEST_DATABASE_URL` above, this one is not disposable — it backs the shared dev environment | Password | GitHub environment `dev` secret | 1 |
| **Production database** (`PROD_DATABASE_URL`) | The `prod` workflow's Migrations step runs `apps/api/migrations` against this PlanetScale database before each deploy, using the migration role above, over the direct connection | Password | GitHub environment `prod` secret | 1 |
| **CI test database** (`TEST_DATABASE_URL`) | A dedicated, disposable Neon branch the `dev` workflow's Gates step (`build typecheck lint test`) runs against; separate from the persistent dev database (`DEV_DATABASE_URL` above, on dbpg01) and safe to write/reset freely. The gates apply migrations to it, so it is guarded by `ALLOWED_TEST_HOST` exactly as the deploy step is guarded by `ALLOWED_MIGRATION_HOST` | Password | GitHub environment `dev` secret | 1 |
| **`ALLOWED_TEST_HOST`** | The literal hostname of the disposable branch above. The gates refuse to run if `TEST_DATABASE_URL`'s host doesn't match it, so pointing that secret at the `dev` or prod branch fails closed instead of migrating it | Not a secret: a variable | GitHub environment `dev` variable | 1 |
| **`ALLOWED_MIGRATION_HOST`** | `127.0.0.1`, the tunnel's host in `DEV_DATABASE_URL` above. The guard always allows a loopback host, so on dev this variable only keeps the guard rails' check that it differs from `ALLOWED_TEST_HOST`; the tunnel opening after the gates is what keeps them off the dev database ([../setup/dev.md](../setup/dev.md) §1) | Not a secret: a variable | GitHub environment `dev` variable | 1 |
| **`ALLOWED_MIGRATION_HOST`** (prod) | The literal hostname of `PROD_DATABASE_URL` above, same fail-closed purpose as the `dev` variable of the same name — a distinct GitHub environment variable, not shared with `dev` | Not a secret: a variable | GitHub environment `prod` variable | 1 |
| **CI test database** (`TEST_DATABASE_URL`, prod) | A dedicated, disposable Neon branch the `prod` workflow's own `gates` step (`build typecheck lint test`) runs against, since `main` isn't protected yet and this job can't rely on `ci.yml` having run; separate from `PROD_DATABASE_URL` and from `dev`'s own `TEST_DATABASE_URL`, and safe to write/reset freely. Guarded by `ALLOWED_TEST_HOST` (prod) exactly as `dev`'s is | Password | GitHub environment `prod` secret | 1 |
| **`ALLOWED_TEST_HOST`** (prod) | The literal hostname of the disposable branch above, same fail-closed purpose as the `dev` variable of the same name — a distinct GitHub environment variable, not shared with `dev` | Not a secret: a variable | GitHub environment `prod` variable | 1 |
| Read-only role *(proposed)* | Support and engineer-on-call investigations, reporting | Password | Password manager | 12 |

Local development uses a local Postgres (tests create a fresh database on it per run, and
need no Docker) and **never** Neon or
`dbpg01.softobotics.org` (AGENTS.md rule 3). The `dev` and `prod` workflows' own Gates steps
are the exception, and only because each `TEST_DATABASE_URL` is a disposable branch **pinned
by its own `ALLOWED_TEST_HOST`** — "it is disposable" is an intention, and the variable is
what makes it a control.

### 2.3 GitHub

GitHub holds the code, the store repos (each store's published theme and its history, **public**) and the package. Storefront builds run in each store repo's locked workflow on GitHub Actions, with no secret in any repo but the image pull token `GHCR_PULL_TOKEN` (§8.1; decided on #790, after 2026-10-09's none; [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md)).

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **`dripfunnel` org on GitHub Team** | Branch protection on `main` before the first deploy workflow ([../ARCHITECTURE.md](../ARCHITECTURE.md) §6). Also sets how many Actions jobs every store repo shares at once: 20 on Free, 60 on Team, 500 on Enterprise (checked 2026-10-09), so the plan follows the number of stores *(decide on #287)* | Plan | — | 1 |
| **GitHub App** "DripFunnel Provisioning", installed on the org | Every repo operation. Short-lived installation tokens per request, never a token per store ([../api/SAAS.md](../api/SAAS.md) §2) | App ID, **private key (PEM)**, installation ID | Worker secret (PEM); IDs as variables | 6 |
| — | Permissions to request (decided 2026-10-09, builds back on Actions): *Administration: write* (create and delete public repos), *Contents: write* (the template, the draft pushed at each Publish, the upgrade bot's commits), *Workflows: write* (the locked build workflow), *Actions: write* (start a build with `workflow_dispatch`, read its state), *Metadata: read*. No Secrets, Variables, Pull requests or Checks: store repos have no secrets or variables | — | — | — |
| — | Webhook events: **Push** only (#968), sent to `https://<hooks host>/github` and signed with the App's webhook secret, so a push to a store repo's `main` builds and goes live (LIVE-SHOP §4, "A push to `main`"). The upload job still reports to the API itself | Webhook secret | Worker secret `GITHUB_WEBHOOK_SECRET` | 6 |
| **GitHub OIDC** for store repos' builds | Each build job proves which repo, workflow and run it is, and, after a passing report, the API answers with a 15-minute R2 credential for that build's private staging folder only (never a build folder) ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §9) | No secret: the API checks the token against GitHub's published signing keys | — | 6 |
| **Claude GitHub App** (`github.com/apps/claude`), installed on `dripfunnel/platform` | **No longer needed by the review** (the `review` job in `ci.yml`) since #167's follow-up (2026-10-02): it runs the Claude Code CLI and comments with the workflow's own token ([WORKFLOW.md](WORKFLOW.md) §7). Kept installed for `@claude` in issues (`claude.yml`); `@claude` on a pull request runs the CLI with the workflow's token instead, since the action refuses `#` branch names (WORKFLOW.md §7) | App installation, no secret to keep | Installed by a repo admin; nothing stored | 1 |
| **Release workflow token** | Publishing `@shopevy/storefront-core` to GitHub Packages with attestations, and tagging the release (`.github/workflows/release.yml`) | Built-in `GITHUB_TOKEN` with `contents: write` (the tag), `packages: write`, `id-token: write`, `attestations: write` | Workflow permissions | 6 |
| ~~**Package read access for store repos**~~ | **Not needed** (decided 2026-10-08 on #470): store repos never install the package; the sandbox image for each core version has it preinstalled, built by the release workflow with its own `GITHUB_TOKEN` ([ARCHITECTURE.md](ARCHITECTURE.md) §5), and published on `ghcr.io`, which stays private: store builds pull it with `GHCR_PULL_TOKEN` (§8.1, decided on #790; 2026-10-09 had it public with no token) | — | — | — |
| **Actions minutes and storage** | This repo's CI and the release workflow. Store repos' builds run on GitHub-hosted runners in public repos, which cost no minutes but share the org's jobs-at-once limit (2026-10-09, §2.3); the AI sandbox runs in Cloudflare Containers (§2.1) | Billing | — | 1 |
| Turborepo remote cache *(optional)* | Faster CI | Vercel token or a self-hosted cache | GitHub Actions secret | 1 |

### 2.4 Amazon SES (email)

SES sends every email for every partner, from Shopevy's own account; a partner gives only its
sender domain's DNS records (§4). **Needed now** (decided 2026-10-04 on #272): the outbox already
holds invitations (partner owner, partner team, staff, store owner), password resets, lock notices
and plan, store, card and payout notices that nothing sends; **#274** builds the sender.

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **AWS account** and one SES region *(decide: e.g. `eu-west-1` or `ap-south-1`; data residency matters)* | Every email: verification, invitations, resets, order emails, receipts, trial and dunning | Account | — | 4 |
| **SES production access** | Leaves the sandbox, where SES only sends to verified addresses | Support request with use case, bounce handling and volumes | — | **Lead time**: days |
| **IAM user for sending** | The Worker signs SES v2 HTTP calls with SigV4 (`integrations/ses`). Workers can't use IAM roles; SMTP over a TCP socket would be possible but was **rejected on 2026-10-05 (#274)**: one HTTP request per email, no extra dependency, and the bounce hook and partner identities need the HTTP API anyway | Access key ID + secret, policy limited to `ses:SendEmail` / `ses:SendRawEmail` on the platform's identities and configuration set. **In the sandbox SES also checks the recipient's identity**, so the resource is `identity/*` until production access, then the sender domain's identity; a missing grant answers `AccessDeniedException` (logged as `email_refused`) | Worker secrets | 4 |
| **IAM permissions for identities** (same or a second user) | Creating and checking each partner's sender-domain identity and its DKIM records ([../api/SAAS.md](../api/SAAS.md) §3.6) | `ses:CreateEmailIdentity`, `ses:GetEmailIdentity`, `ses:DeleteEmailIdentity` | Worker secrets | 11 |
| **Sender domain** `SES_SENDER_DOMAIN` (production: `dripfunnel-mail.com`), verified in SES with DKIM, SPF, DMARC | Shopevy's own email from `no-reply@<it>`; every partner's merchants' email from its fallback `no-reply@<partner label>.<it>` until the partner's own domain has an SES identity (SAAS §3.6). SES lets a verified domain's subdomains send | DNS records on our zone | — | 4 |
| **Partner sender records on the sender domain** (#2137) | Partners' email senders ask for `include:spf.<sender domain>` and a CNAME to `df1.dkim.<sender domain>` (SAAS §3.6), so Shopevy publishes TXT `spf.<it>` = `v=spf1 include:amazonses.com ~all` and the public half of one `df1` DKIM key pair as TXT `df1.dkim.<it>`; each partner identity is created in SES with "Bring your own DKIM", selector `df1` and that private key | DNS records on our zone; the private key | Shopevy's secret store, never the repo | 11 |
| **Configuration set + SNS topic** subscribed to `https://hooks.shopevy.com/ses` | Permanent bounces and complaints add the address's keyed hash (`EMAIL_SUPPRESSION_KEY`) to `email_suppression`, and it gets no merchant notice again; invitations, resets and lock notices still go (`src/hooks/ses.ts`, built on #274). Make the configuration set the sender domain's **default**, with an SNS event destination for Bounce and Complaint; set the topic's **`SignatureVersion` to 2** (the hook refuses SHA-1); subscribe the hook over HTTPS, which confirms itself | The topic's ARN as `SES_EVENTS_TOPIC_ARN`: the hook reads only that topic, since SNS signs every account's messages | Worker secret | 7 |
| Partner sender domains | One verified SES identity per partner (`mail.<partnerdomain>`) | DNS records the partner adds; no credential | — | 11 |

### 2.5 Staff sign-in (DF Admin)

The staff identity provider is **Microsoft Entra ID** (decided 2026-10-01), settling a
disagreement in which the design prompts said Google Workspace and the Admin prototype
designed Entra with Microsoft Authenticator. The prototype won: it designs the flow in full,
including the failure states #17 already ships. Both prompts are corrected.

#13 built staff identity against a stubbed provider; **#89** wires the real exchange
(`apps/api/src/integrations/entra/`). The code is complete and tested against a fake Entra —
including that a token from another tenant is refused — and the Worker falls back to refusing
every sign-in as `provider_unconfigured` until the three secrets below are set, so the
registration is the only thing still outstanding.

**How the ID token is trusted** (decided 2026-10-01): its RS256 signature is verified against
the tenant key set with `jose`, then `iss`, `aud`, `exp`, `nonce` and `tid` are checked. OIDC
Core §3.1.3.7 would allow skipping the signature, because the token arrives straight from the
token endpoint over TLS; verifying it anyway means the check does not depend on the exchange
staying shaped that way.

**`tid` is checked on every token.** A registration left on "any Microsoft account" would
otherwise let a personal account reach the staff lookup.

**Add `amr` as an optional ID-token claim** on the registration (#39): the Staff list shows
whether each member's last sign-in used a second factor, read from `amr` containing `mfa`.
Without the claim every sign-in reads as without one, and the list warns accordingly.

The OIDC app's values below belong to the API Worker, and the Cloudflare Access client to
Cloudflare Zero Trust. The admin SPA needs none: it sends the browser to
the Worker's `/api` sign-in route, and the Worker redirects to the identity provider, handles
the callback and sets the session cookie. A `VITE_*` variable is built into the public
bundle, so the client secret must never be one. The tenant and client IDs aren't secret, but
the SPA has no use for them either.

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **Entra ID app registration** | Staff SSO with 2-factor on `admin.shopevy.com`; re-authentication before impersonation | `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | Worker secrets | 11 |
| — | Redirect URIs: `https://admin.shopevy.com/api/auth/callback` (added beside the old one, #2140), `https://admin.dripfunnel.ai/api/auth/callback` (until the clean-up), `https://admin-dev.shopevy.com/api/auth/callback` (ARCHITECTURE §6) and `https://admin.localhost/api/auth/callback` for local dev (`pnpm dev:https`, docs/api/README.md §7) | — | — | — |
| — | Single tenant ("Accounts in this organizational directory only"), so `tid` cannot be another tenant's | — | — | — |
| **Same identity provider connected to Cloudflare Access** | The outer gate (§2.1) | A second OIDC client, or the same one | Cloudflare Zero Trust | 11 |
| Group or role claims — **not used** | Staff roles live in our own table: DATA-MODEL.md §3.1 puts `role_key` on `staff_user` and #39 builds invite and change-role against it | — | — | — |

### 2.6 AI provider

The AI runs the storefront designer and the portal's AI helpers.

**Subscriptions and OAuth (decided 2026-10-28 on #950, revised the same day).** A Claude or ChatGPT *subscription* is not an
API account. A store's Owner or a partner's console may **sign in** to their own account through one adapter per provider
(`integrations/ai/oauth`); an API key stays a separate, always-available way to connect.

**The user chose to ship both sign-ins on each provider's own CLI client, with the code pasted back.** Neither is a registration of
Shopevy's: both present Shopevy to the provider as that provider's own CLI, and both screens say so before the person
connects. The risk lands on the connecting person's own account (refusal, restriction or suspension), and the endpoints can change
without notice. An API key is the supported way for both.
- **Anthropic (Claude): Claude Code's public PKCE client** (`9d1c250a-…`). Authorize at `claude.ai/oauth/authorize` with
  `code=true`, redirect `https://platform.claude.com/oauth/code/callback` (it shows `code#state`), scopes
  `user:profile user:inference`; token at `api.anthropic.com/v1/oauth/token` as JSON; calls use the SDK with `authToken` and the
  `anthropic-beta: oauth-2025-04-20` header. The storefront designer offers a sign-in only `claude-haiku-4-5`, the one model Anthropic runs on it outside Claude Code
  (every other answers a bare `429 rate_limit_error` with the account's limits unused; checked 2026-11-16), and streams a Messages
  call at the model's maximum output, with reference images as standard image blocks. **Anthropic's terms do not allow this** (no Claude.ai login or Free, Pro or Max
  credentials in a third-party product: <https://code.claude.com/docs/en/legal-and-compliance>). It is built on the user's decision,
  not Anthropic's authorisation; revisit if Anthropic objects.
- **OpenAI (ChatGPT): the Codex CLI's public PKCE client** (`app_EMoamEEZ…`), redirect `http://localhost:1455/auth/callback`
  (nothing listens; the browser's "can't be reached" page still shows the full address), authorize at `auth.openai.com/oauth/authorize`
  with `originator=codex_cli_rs`, token at `/oauth/token` form-encoded; the workspace id comes from the id token and is sent as
  `ChatGPT-Account-ID`. Inference is the private `chatgpt.com/backend-api/codex/responses` (`store: false`, `stream: true`),
  not OpenAI's API. **Not verified against a live account.**
- **Paste, not callback.** The person opens the provider in a new tab, signs in, and pastes the code (`code#state`) or the whole
  address back; the Worker checks `state`, exchanges with PKCE and seals the tokens (SAAS §9.3). There is no hooks-host callback
  and no client id or secret in configuration. Neither provider has a revocation we call: Disconnect deletes the tokens here and
  the person revokes in the provider's own settings.
- **Gated and studio-only:** the sign-ins exist only where `AI_SIGN_IN=1` (unset in every environment until an operator turns it on, and
  switchable off without a code change), and serve the designer, never `/api/v1`.
- **The one exception to the rule below** (approved by Akshay in the card's sign-off comment, https://github.com/dripfunnel/platform/issues/950#issuecomment-6466197555, 2026-10-28): these two sign-ins, which use another product's client id and,
  for OpenAI, an undocumented endpoint, are allowed because the person connecting their own account chose them knowingly. It covers
  nothing else and lapses if either provider objects. Local testing the same day: Claude answered 403
  (`oauth_not_allowed_for_organization`), then 429 on every model; ChatGPT refused every `gpt-*` model on the Codex endpoint. Treat
  both as unreliable and an API key as the dependable path.
**Authentication flows, by status** (checked against the code 2026-10-29):

| Flow | Status | What it needs |
|---|---|---|
| Claude API key (partner profile, store's own account) | **Supported** | Nothing more: the provider's documented `x-api-key` |
| ChatGPT / OpenAI API key | **Supported** | Nothing more: a Bearer key on `api.openai.com` |
| Claude sign-in (Claude Code's client id, Bearer plus `anthropic-beta: oauth-2025-04-20`) | **Built, not approved**; off unless `AI_SIGN_IN=1` | Anthropic's terms do not allow a Claude.ai login in a third-party product. Needs an OAuth client registered to Shopevy and Anthropic's written approval; neither exists, so it is not production-safe |
| ChatGPT sign-in (Codex CLI's client id, `originator`, private `chatgpt.com/backend-api/codex`) | **Built, not approved**; off unless `AI_SIGN_IN=1` | No documented third-party OAuth for subscription inference; needs a client registered to Shopevy and OpenAI's approval. The Codex endpoint is reached only by `oauth/openaiResponses.ts`, never by the shared executors |
| Token exchange or device-code login in the browser | **Not supported** | Tokens are exchanged, refreshed and sealed on the Worker only; none reaches the browser |
| Codex Responses over WebSocket with a copied `Origin` and `User-Agent` | **Not supported** | Needs the spoofing this repo does not do; blocked on the same approval |
| "Sign in with ChatGPT" (identity sign-in for the portal) | **Not built** | OpenAI's partner registration; it signs people in, it does not give inference |

- Everywhere else: never use a consumer login token, a session cookie or an undocumented endpoint as a key, and no client id of another product.

In the prototypes it covers:

- the storefront designer: "Describe a change" and "describe your shop" at setup;
- "Write it for me" product descriptions;
- "Suggest a translation";
- the HS/HSN code "Find";
- A+ content suggestions.

**Decided 2026-10-04 on #272: Shopevy holds no AI key of its own.** On a partner's plans that
include AI, the **partner's** key pays (§4); on plans without it, the merchant brings their own
(§3.3). The house partner's key is that partner's credential like any other.

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **The partner's AI provider key** (Anthropic, or another provider) | Every AI call on the partner's plans that include AI; metered per run in `ai_run` ([../api/SAAS.md](../api/SAAS.md) §9.2) | API key per partner | Partner credential in Postgres (§4, #275) | 9 (portal helpers can come earlier, in 5) |
| — | The designer's model call is made by the **Worker**; the AI's changes run in the store's container (Cloudflare Containers, decided 2026-10-08 on #470, replacing GitHub Actions). The partner's (or merchant's) key never enters a container or a store repo | — | — | 9 |
| Cloudflare AI Gateway *(optional)* | Caching, rate limits and a cost log in front of the provider | Gateway ID; authenticated gateway token | Worker secret | 9 |
| *Built on #318* | The designer's Anthropic adapter (`integrations/ai`, Claude Opus 5.5, a 3-minute timeout and two retries with backoff) takes the key from **`AI_PROVIDER_KEY`**, a Worker secret standing in for the partner's credential until #275 stores partners' keys; unset, a request on a plan with AI answers `AI_NOT_CONNECTED`. A merchant's own key has no home yet, so a store on `ai_mode` own key answers the same. `AI_LOCAL=1` is the local stand-in. A sample site's screenshot is taken by **Cloudflare Browser Rendering** (`BROWSER_RENDERING_ACCOUNT_ID`, `BROWSER_RENDERING_TOKEN`, a token with Browser Rendering: Edit), only after the address is checked as public https (`../ARCHITECTURE.md` §7); unset, `askDesign` with a `sampleUrl` answers `NOT_CONNECTED` | — | Worker secrets | 9 |
| Pixabay *(optional)* | The merchant's free photo picker in the studio, and the AI's when `AI_PHOTO_SOURCES` names it (its API asks for no automated queries, AI-STUDIO §8) | API key | Worker secret **`PIXABAY_API_KEY`**; unset leaves Pixabay out (the picker stays while any source is on) | 9 |
| Pexels *(optional)* | The same picker, and the AI's when `AI_PHOTO_SOURCES` names it (its terms read on #1244 don't clearly allow automated use, AI-STUDIO §8) | API key | Worker secret **`PEXELS_API_KEY`**; unset leaves Pexels out. Openverse and Wikimedia Commons need no credential | 9 |
| Unsplash *(optional)* | The same picker, and the AI's when `AI_PHOTO_SOURCES` names it (its guidelines ask for hotlinking, a visible credit and no automated use; none is met, AI-STUDIO §8) | Access Key (not the Secret Key) | Worker secret **`UNSPLASH_ACCESS_KEY`**; unset leaves Unsplash out | 9 |
| Openverse, Wikimedia Commons | The same picker, and the AI's own photos when `AI_PHOTO_SOURCES` is unset (on unless `AI_PHOTOS=0`); CC0 and public domain only | None (Wikimedia asks for a contact in the `User-Agent`) | — | 9 |
| A second provider (e.g. OpenAI) *(optional)* | A partner may connect one too, for fallback or cheaper translation models | API key | Partner credential (§4) | later |
| **`CLAUDE_CODE_OAUTH_TOKEN`** | Claude's review on every pull request ([WORKFLOW.md](WORKFLOW.md) §7, the `review` job in `.github/workflows/ci.yml`). **The check fails without it** (reversed 2026-09-30): the job stops in its first step with a message naming this secret, before installing or running anything. Minted from a Claude Pro or Max subscription with `claude setup-token`; it is **personal**, expires, and every review runs as whoever minted it | OAuth token | GitHub Actions secret on `dripfunnel/platform` | 1 |

### 2.7 Stripe: Shopevy's own account

This account handles **platform** billing. Shoppers' payments are §3.1.

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **Stripe account for Shopevy** (business verification, bank account; test and live mode) | **Stripe Billing**: merchant and partner subscriptions, invoices, dunning, usage overage ([../api/SAAS.md](../api/SAAS.md) §7) | Account | — | 11. **Lead time**: activation |
| **Restricted secret key**, per mode | Customers, subscriptions, invoices, payment methods, usage records; nothing else | `rk_…` | Worker secret | 11 |
| **Publishable key**, per mode | Stripe.js and its card Element in Settings › Payout and payment, so card and bank numbers never touch our servers (#278; the prototype's Billing screen draws a hosted Stripe card field since 2026-10-02) | `pk_…` (public) | Worker variable `STRIPE_PUBLISHABLE_KEY`; the Platform API answers it as `billingClientConfig` and the console loads Stripe.js from `js.stripe.com` when the tab opens, no SPA build variable (#272 rule 4) | 11 |
| **Webhook signing secret** for `hooks.shopevy.com/stripe` | Verifying billing events; idempotent through `billing_event` | `whsec_…` per endpoint and mode | Worker secret | 11 |
| **Stripe Connect** (platform) | "Shopevy bills merchants on the partner's behalf" **ships first** (SAAS §7.1): partners are connected accounts, receive monthly payouts, and are verified by a test deposit (Platform prototype) | Connect enabled; Connect webhook secret; one connected account ID per partner | Worker secret; IDs in Postgres | 11. **Lead time**: Connect platform review |
| **Stripe Tax** (chosen for US sales tax on #184) | Tax on Shopevy's own invoices (VAT, GST per payer country, SAAS §7.2), on this account. Also US sales tax at merchants' checkouts (decided on #184; each merchant's nexus set up), **on the merchant's own Stripe account through Connect** (decided 2026-10-05 on #284), so Shopevy is never the tax vendor for merchants; what a store taking US payments only through PayPal uses is still open (SAPI 7) | Enabled on Shopevy's account for its invoices; on each merchant's connected account for its checkouts | — | 11 |
| **Customer portal** configuration *(optional)* | Stripe-hosted "manage card / invoices" | Config | Stripe | 11 |

**Registered so far: nothing** (#201, 2026-10-04). The Worker reads `STRIPE_SECRET_KEY` (the
restricted key, `rk_…`) and `STRIPE_WEBHOOK_SECRET` (`whsec_…`) as Worker secrets; without them
the billing writes answer `NOT_CONNECTED` and `hooks.shopevy.com/stripe` doesn't exist. The
restricted key needs write on Accounts (Connect, Custom), Customers and Payment Methods, and read
on Charges, Invoices and Payouts. The webhook endpoint listens for `invoice.*`, `charge.*`,
`payout.*` (Connect) and `account.*` (Connect). Billing's retry schedule is set to four attempts
until SAAS §7.3's dunning policy is decided. The publishable key and Stripe.js reach the console
with the Billing wiring (#278).

**The store's own plan (#329)** uses the same key and endpoint, with no new value. The restricted
key also needs write on Products, Subscriptions, Subscription schedules and Invoices (paying an
open one), and the endpoint also listens for `customer.subscription.*`. Still to register on dev:
the test-mode `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, and the endpoint itself; until
then the Store API's plan and card writes answer `NOT_CONNECTED` there, and a move to a free plan
still works.

### 2.8 Services still to choose

Each row is an open question in the specs. Each needs an account and key once chosen.

| Need | Where it's specified | Candidates | Credentials | Lead time |
|---|---|---|---|---|
| **SMS and WhatsApp one-time codes** — **each partner's own account** (decided 2026-10-04 on #272: the sender name is the partner's, and DLT and Meta verification are per business; credentials in §4); Shopevy's own SMS accounts (MSG91, Twilio, AWS SNS, with an India and a rest route) and its own WhatsApp account are set in the admin console and used only by the partners Admin enables them for, a partner with both choosing which sends (decided 2026-11-17, built on #1543; before, from 2026-10-30, Shopevy's SMS sent for every partner from Worker values, #1017; the routes, the choice and the switches in §4) | Shoppers' order updates (confirmed, shipped, delivered) (decided 2026-10-05 on #337); Portal sign-up phone code and the SMS variant of two-step sign-in (ACCESS.md §2; the authenticator-app variant needs no provider); shoppers' mobile + code sign-in (ACCESS.md §2.1); **MSG91 (India) and Twilio (US)**, decided 2026-10-05 on #284; **AWS SNS** on either route, added 2026-11-16 | Twilio Verify, MSG91, AWS SNS, Gupshup, Vonage | Account ID + auth token or API key; sender IDs per country | **India: DLT registration** (entity ID, sender header, every template approved) takes weeks; US: A2P 10DLC or toll-free verification; EU: alphanumeric sender registration in some countries |
| **WhatsApp messages** — **the partner's own WhatsApp Business account** (§4) | Abandoned-cart reminders in India (Carts prototype), shipping with email in the first release (decided 2026-10-05 on #337); portal codes, WhatsApp first (ACCESS §4); WhatsApp codes (ACCESS §2.1) | **Meta WhatsApp Cloud API directly, nothing else** (decided 2026-11-16 with Gaurav; built on #1504, which deleted the MSG91 path #321 built); Shopevy's own account too, for the partners Admin enables it for (#1543, §4) | Meta Business Manager, WhatsApp Business Account ID, phone number ID, **permanent system-user access token** (no app secret: we take no Meta webhook, decided 2026-11-16) | **Meta business verification** and **per-template approval**; display name per sender. per partner (decided on #272) |
| **Exchange rates** | Automatic currency conversion, "rates updated 2 hours ago" (CATALOG-DESIGN §3 fact 26, *(release: decide)*) | ECB reference rates (free, no key, EUR base, daily), Open Exchange Rates, Fixer, currencyapi | API key (none for ECB) | — |
| **Duties and import taxes at checkout** | Business plan feature (Pricing, SetMarkets, designed 2026-10-02: from each product's classification code or a flat percentage of the basket, with a de-minimis threshold); the provider behind it is still to choose | Zonos, Avalara Cross-Border, Stripe Tax (limited) | API key | Contract |
| **Search engine** (only if Postgres full-text isn't enough) | PLATFORM-PROMPT §5.4 "Typesense later" | Typesense Cloud | Admin key (server) + search-only scoped keys | later |
| **Logpush destination** | ARCHITECTURE §8 *(confirm)* | R2 (nothing extra), Axiom, Better Stack, Datadog | Ingest token | 12 |
| **Error tracking** *(proposed, not in specs)* | Exceptions from the Worker and SPAs with request and store IDs, no personal data | Sentry | DSN (public in SPAs), auth token for source-map upload in CI | 1 |
| **Crash reporting in the mobile apps** — **Firebase Crashlytics, in each store's own Firebase project** (shop and delivery apps) **and each partner's own** (merchant app) (decided 2026-10-22; built for the shop app on #876, the merchant app on #878 and the delivery app on #872, which has no iOS file) | Crashes of a store's shop and delivery apps and a partner's merchant app, with no personal or payment data: a report carries an error code or class, stack frames, an opaque user id and, in the merchant app, the acting store's id | Firebase Crashlytics (`@react-native-firebase/crashlytics`) | **None held by Shopevy**: the project's two client files (`google-services.json`, `GoogleService-Info.plist`) are public and sit in the store's folder (the merchant app's are EAS file variables for the partner, mobile-app/merchant/CONFIGURATION.md §3); the Firebase project is the one its Android push already uses | 1 |
| **Support chat and help centre** — **the partner's own widget** (decided on #272: merchants contact their partner's support, never Shopevy's; credentials in §4) | Pricing promises a "Help centre", "Email", "Chat", "Priority chat & phone" per plan | Intercom, Crisp, Zendesk, Help Scout | Workspace token; identity-verification secret (HMAC of the user ID) | 11 *(ask)* |
| **Status page** *(proposed)* | "Stripe is slow" / "Microsoft isn't answering" style notices, and our own uptime (Partner plan: uptime guarantee) | Better Stack, Instatus, Atlassian Statuspage | API token | 12 |

### 2.9 Google (portal sign-in)

"Continue with Google" appears on the portal (ACCESS.md §2, PortalAuth prototype) and possibly
on the partner console (*(ask)*, platform/README).

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **Google Cloud project** with an OAuth consent screen ("External", verified) | People (merchants, vendors) sign in with Google | Project | — | 4. **Lead time**: brand verification if sensitive scopes; only `openid email profile` are needed |
| **OAuth client** (web), **one per partner** (decided 2026-10-04 on #272) | The sign-in flow; the consent screen shows the partner's name and the redirect URI is on the partner's own host | Client ID + **client secret** | Partner credential in Postgres (§4, #275) | 4 |
| — | ~~Redirect URIs on white-label hosts: a central callback, or one OAuth client per partner?~~ **One client per partner** (decided on #272): each partner registers `https://<portal host>/api/auth/google/callback` in its own Google Cloud project, so Google's per-client limits and the consent screen's name are the partner's | — | — | 4 |
| *Built on #1046* | The partner enters its client ID and secret on Platform console › Settings › Integrations › Google sign-in, which shows the redirect URI to register; the secret is sealed in `partner_google_sign_in` and shown back as Google's `GOCSPX-` prefix, when it has one, and its last 4. With no client, or with it turned off, no Google button shows: there is no Shopevy client to fall back on (decided 2026-10-30). The merchant app's native sign-in (built on #1048, `@react-native-google-signin/google-signin`) needs the partner's iOS and Android clients in the same project; its ID token is issued for the web client, and the app's build carries the web and iOS client IDs (mobile-app/merchant CONFIGURATION §2, BUILD-CHECKLIST §1). Locally, `GOOGLE_SIGN_IN_LOCAL=1` serves a page on the portal host that stands in for Google (docs/setup/local.md) | — | — | — |
| Google sign-in for shoppers *(not in specs)* | Not planned (ACCESS §2.1 allows email + password and/or mobile + code) | — | — | — |

### 2.10 Development and CI tools

| Item | Credential |
|---|---|
| pnpm, Turborepo, Vitest, Playwright, a local Postgres 18 (docs/api/README.md §7) | None |
| Changesets | None (uses `GITHUB_TOKEN`) |
| Dependency and vulnerability scanning ("known critical vulnerabilities fail the build") | GitHub Dependabot/advisories (none), or Snyk/Socket token *(decide)* |
| Claude Design, Claude Code | Individual seats; not part of the product |
| Unsplash (`designs/image-slot.js`) | The prototype's own use; the product's is the row above |
| GitHub MCP server for Claude Code (§2.11) | A **personal** fine-grained token per developer, in `GITHUB_PAT` |

### 2.11 GitHub MCP server for Claude Code (every developer)

[`.mcp.json`](../../.mcp.json) connects Claude Code to GitHub's remote MCP server with each
developer's **own** fine-grained token in `GITHUB_PAT` (issues, pull requests and projects on
`dripfunnel/platform` only, 90 days at most). Setup, use, troubleshooting and rotation:
[GITHUB-MCP.md](GITHUB-MCP.md).

### 2.12 Google Maps (storefront and warehouse "Pin on map")

Shoppers may pin their delivery address on a map at checkout and in My addresses (#814;
storefront ARCHITECTURE §2.1), and merchants and suppliers may pin a warehouse in the merchant portal
(#815), through the same map frame, so the portal never holds the key. The key is a partner's own or
Shopevy's, never per store (**decided on #1612**, below). **Decided on #1609 (2026-11-19):** the warehouse form shows its map as soon as it opens (#815 loaded
Google only when the map was opened), and a search box above the map suggests places as it is typed in, through Places Autocomplete (#815 left
autocomplete out). Typing in the address fields does not search. Both run in the same frame; the list page still loads no Google. **Decided on #1615 (2026-11-19):** the storefront's address form (checkout and My addresses) does the same, with the same search through the same frame, in place of #814's "Pin on map" button.

| Item | What it is for | Kind | Kept in | Slice |
|---|---|---|---|---|
| **Google Cloud project** with billing | The Maps JavaScript API and the Geocoding API, and the Places API (New) for the address search (the warehouse form's and the storefront's) | Project | — | #814, #1609 |
| **Browser API key**, a partner's own or Shopevy's | Loads the map in the shopper's browser, so it is public by design. **Restricted by referrer** to the hooks host (`https://hooks.<host>/*`; locally `https://hooks.localhost/*`): Google is loaded only inside the map frame, whose page sends its origin as the referrer, so no store domain needs listing. Also **restricted by API** (Maps JavaScript API, Geocoding API and, since #1609, Places API (New) only), with a daily quota (decided 2026-10-22 on #814) | `AIza…` (public) | The database, sealed with `CREDENTIALS_KEK` like a partner's credentials (`partner_credential`, `platform_credential`; shown as "AIza…abcd"); only the map frame's page on the hooks host carries it (`hooks.<host>/maps/<store id>/pin`), never the Shop API, a build or a repo | #814, #1612 |

**Maps keys (decided on #1612, 2026-11-19, built).** Like WhatsApp: a partner may save its own browser key (Platform API
`saveMapsKey`, `integrations.write`, never an impersonation) and a Super admin may save Shopevy's (Admin API
`savePlatformMapsKey`, `messaging.manage`). A key is checked before it is kept, by one Geocoding request from the Worker with
the hooks host as its referrer, a 5-second timeout and no retry; a refusal names its reason (`invalid`, `geocoding_disabled`,
`restricted` or `other`) and nothing is saved. Google's web Geocoding service refuses a key restricted to websites ("API keys
with referer restrictions cannot be used with this API"); the check takes that answer as the key existing and passes it, since
only the browser can show whether the referrer is allowed. So a key restricted to the wrong website still shows *Working* and its
stores show a map Google then refuses to draw; a distinct "not verifiable" status is for the panels (#1613, #1614). A key shows back as "AIza…abcd", is sealed with `CREDENTIALS_KEK`,
and is never returned, logged or put in an error or an activity entry. A store's maps use one key, found in one place
(`saas/mapsKey`): the partner's choice (`partner.maps_account`, `own` or `dripfunnel`) where both are usable, else the one that
is. A partner's own key is usable while its last check is *Working*; Shopevy's while it is *Working*, Super admin turned it on
(`platform_messaging.maps_enabled`) and Admin let the partner use it (`partner.df_maps_enabled`, §4). **No usable key means no
maps:** `warehouseMapFrame` and `store.mapFrame` are `null` and the frame answers 404, so the warehouse form and the shopper's
address pin show plain fields. The frame's address carries the store's id (`hooks.<host>/maps/<store id>/pin`), which is how its
page finds the key; the key is public in that page by design. The page is never cached, so a removed or switched-off key stops at once, and
the route is rate-limited per address (`SHOP_RATE_LIMITER`, key `maps-frame:<ip>`) before it reads the database; the script is cached for five minutes.
**Decided on #1612: the frame's address is not signed.** The key is in the page of every shopper's browser by design, so binding the address to a store's origin would protect nothing a shopper can't already read; what limits a key is Google's website restriction and daily quota. An unrestricted key is therefore usable by anyone who holds it, store id or not, and the instructions on both panels (#1613, #1614) say to restrict it to the hooks host and the three APIs and to set a quota. A published storefront's content-security-policy always allows the
hooks host as a frame, since the frame says whether there is a key. `GOOGLE_MAPS_BROWSER_KEY` is gone from the Worker and
`.env.example`: deploying this leaves each environment with no map until a key is saved in the admin console.

**Built on #858 (api/DELIVERY.md §7):** own delivery adds a **server key** restricted to the Routes API (**API restriction: Routes API only**, no application restriction since a Worker has no
fixed address), for arrival estimates (Worker secret `GOOGLE_MAPS_SERVER_KEY`, validated at boot, optional; without it no estimate), with a daily quota. It is read only by the `delivery.eta`
job, which sends it in a header, never in an address or a log. *(proposed, mobile-app/README.md)* The shop and delivery apps need **Maps SDK for Android keys** restricted to each store's package and
signing certificate. **Decided on #862:** each store's key is an optional `GOOGLE_MAPS_ANDROID_KEY` in its `stores/<store>.env` (mobile-app/README.md §3), so one key listing every package and one per store are both possible; which to create is an operations choice, not the code's.

### 2.13 Expo push service (built on #840, api/DELIVERY.md §6)

Pushes to the shop and delivery apps go through Expo's push service. Shopevy's Expo account holds an
**access token** for sending (Worker secret `EXPO_PUSH_TOKEN`, §8.1); each store's APNs key and Firebase
project are kept in EAS with the store's build credentials (mobile-app/README.md §3). The Worker calls
`https://exp.host/--/api/v2/push/send` (100 messages a call) and `/getReceipts` (300 ids a call) with that token
as a bearer, an 8-second timeout and no retry of its own: the outbox relay retries (`integrations/expoPush`). Only
Expo's error codes are kept, never its messages, a token or a push's body. A silent push (#842, the offer taken) sends no title, body or sound, only `_contentAvailable` and its data.

---

## 3. Credentials merchants bring

Each merchant enters these in the portal. They are stored encrypted per store (§1) and are
used only by that store's calls. The region packs in the Store prototype decide which ones
appear.

### 3.1 Payment providers (Settings › Payment setup)

Decided: the merchant's **own** accounts and keys
([../api/PLATFORM-PROMPT.md](../api/PLATFORM-PROMPT.md) §3.2, §5.4). **At launch (decided
2026-10-04 on #184, PLATFORM-PROMPT §8; the UAE added on 2026-12-29, #2165):** India, the US and the UAE, with **Stripe** (US, UAE), **PayPal** (US),
**Razorpay**, **Cashfree**, **PhonePe** and **cash on delivery** (India), and **bank transfer**
(all three). `apps/api/src/integrations/payments` plans one adapter each. Klarna and the DE region stay
in the Store prototype as a demo control only.

The Platform prototype's provider list also has Adyen.

| Provider | Region (prototype) | What the merchant gives | Webhook | Notes |
|---|---|---|---|---|
| **Stripe** | US, UAE (#2165) (DE: prototype only) | Nothing pasted: the merchant connects through **Stripe Connect OAuth**, which returns to **one fixed redirect on the hooks host**, `https://hooks.<host>/stripe/connect/callback` (dev `hooks-dev.shopevy.com`, prod `hooks.shopevy.com`, #2140) (decided on #309): Stripe returns only to registered URLs and every partner's portal host differs, so the callback sends the merchant back to their own portal; the platform's `ca_…` id is `STRIPE_CONNECT_CLIENT_ID` (§8.2) | **One Connect endpoint** on Shopevy's account, receiving every connected merchant account's events, each routed to its store by the connected account id; no per-store endpoints or secrets. **Built on #309**: the existing `hooks.<host>/stripe` endpoint; an event whose `account` is a store's connected account is a shopper's payment, read back from Stripe and settled, and never reaches billing | **Stripe Connect Standard (OAuth)**, decided 2026-10-05 on #284, instead of pasted keys: no secret handling, one webhook, and Apple Pay / Google Pay **payment-method domain registration** per merchant domain through the API. Pasted keys need the merchant to register each domain. **Built on #309**: a payment is a PaymentIntent on the connected account made with the platform's key in the checkout's mode (test on preview storefronts: `STRIPE_TEST_*` in prod), its client secret and `STRIPE_PUBLISHABLE_KEY` handed to Stripe's own field; Disconnect ends the platform's access (`oauth/deauthorize`). **For the shop app (#856)**: a signed-in shopper's Customer on the connected account (searched by `metadata[df_customer_id]`, else created with idempotency key `df-customer:<id>`) and an ephemeral key for the app SDK's API version, handed to Payment Sheet (mobile-app/shop/ARCHITECTURE.md §4) |
| **Razorpay** | IN | Key ID, key secret | Webhook secret the merchant sets in Razorpay | Razorpay **Route** if vendors are paid out (PLATFORM-PROMPT §10 *(ask)*) |
| **Cashfree** | IN | App ID (client ID), secret key | Signed with the secret key | In the old plugins and the api layout |
| **PayPal** | US (DE: prototype only) | REST app client ID + secret | Webhook ID (verified through PayPal's API) | Or PayPal partner onboarding *(later)* |
| **Klarna** | DE | API username (UID) + password, region (EU/NA/OC) | Push/notification URLs | **Not at launch**: a Store-prototype demo control only (above); usually through Stripe or Adyen when the EU comes *(decide then)* |
| **PhonePe** | IN | Merchant ID, salt key + salt index (legacy), or client ID + secret (current PG API) | Callback checksum | — |
| **Adyen** | Platform prototype list | API key, merchant account, client key (public), HMAC key | HMAC | Usually for larger merchants |
| **Cash on delivery, bank transfer** | Cash on delivery IN; bank transfer IN, US and UAE (DE: prototype only) | No credential; bank details as text for the shopper | — | Orders stay "Payment pending" until marked paid (`orders.mark_paid`, ACCESS §5.1) |

**Built on #309 (part 3), the providers paid with pasted keys.** Payment setup's `connectGateway(provider, mode, keys)` takes
each provider's keys for a mode (`live` for the store, `test` for its preview storefront). It checks their shape, Razorpay's key
id against the mode, and refuses unknown fields. It tries them once with the provider (`KEYS_REFUSED`, `PROVIDER_UNAVAILABLE`),
then seals them as one JSON value in `credentials_enc`. The webhook's secret sits inside it; `webhook_secret_enc` stays unused.
Each connected account gets its own webhook address, `https://hooks.<host>/payments/<provider>/<account id>`, which Payment
setup shows for the merchant to paste. A webhook is checked with that account's secret, then the payment it names is read back
from the provider and settled. A webhook is never taken as the truth. The address is rate-limited per account, and an unknown
account answers 400 as a bad signature does, so addresses can't be probed.

| Provider | Keys | Payment | Webhook check |
|---|---|---|---|
| Razorpay | `keyId` (`rzp_test_…`/`rzp_live_…`, shown to checkout), `keySecret`, `webhookSecret` | an Order in paise; its payments read back, an authorised one captured; an Order never expires and can't be cancelled, so the checkout window is opened with the order's time left as `timeout` (#2163); for an agent, a Payment Link whose order is read back the same way (api/AGENTS.md §4) | `X-Razorpay-Signature`, HMAC-SHA-256 of the body; an event whose `created_at` is over 2 days old is answered and ignored (replay) |
| Cashfree | `appId`, `secretKey` (sandbox in test mode) | an order (API 2023-08-01) whose `payment_session_id` checkout opens; **needs the shopper's mobile number** (`PHONE_REQUIRED`); closed by terminating it (`PATCH /orders/{id}`) before a retry or a cancellation (#2163) | `x-webhook-signature`, base64 HMAC-SHA-256 of timestamp + body with the secret key, within 5 minutes |
| PhonePe | `clientId`, `clientSecret`, `clientVersion`, `webhookUsername`, `webhookPassword`, and `merchantId` (optional: the id PhonePe issues at onboarding, which only the shop app's SDK needs, #857). **The current PG API only** (decided on #309; the salt-key API is PhonePe's legacy one) | a token, then a payment page the shopper is sent to (`redirectUrl`), rupees only; the page closes after 20 minutes, or the order's time left when that is less (`expireAfter`, 300 seconds at the least; #2163). For the shop app, an SDK order (`/payments/v2/sdk/order`) whose id and token the app's SDK takes with the merchant id | `Authorization`, SHA-256 of `username:password` |
| PayPal | `clientId` (shown to PayPal's button), `clientSecret`, `webhookId` | a CAPTURE order the shopper approves; captured when read back. For the shop app (#856) the order is made with a return and cancel URL on the app's scheme and its `payer-action` page is handed on as `redirectUrl`, only if it is on `paypal.com` | PayPal's own `verify-webhook-signature` against the webhook id |

**Refunds** (#310) go back on the payment the money came in on, one provider refund a request whatever owners it covers,
asked with an id derived from the order's state as the provider's idempotency key or reference: Stripe `POST /v1/refunds` on
the PaymentIntent (the connected account's), Razorpay `POST /payments/{id}/refund` on the order's captured payment (its
`receipt` isn't an idempotency key, so the payment's refunds are read first and one carrying our id is returned), Cashfree `POST /orders/{order}/refunds` with our `refund_id`,
PhonePe `POST /payments/v2/refund` with our `merchantRefundId`, and PayPal `POST /v2/payments/captures/{id}/refund` with
`PayPal-Request-Id`. Each answers done, pending (most, until the bank does) or failed; the provider refusing or not
answering keeps nothing on our side. Cash on delivery and transfers are given back by the store itself and recorded as done.


**Vendor payouts** (Stripe Connect or Razorpay Route) would add connected accounts per
vendor. **Decided 2026-10-02: not in the platform for now.** A per-store supplier ledger
records refund overrides and the merchant settles outside (PLATFORM-PROMPT §5.4 Payments);
connected accounts come with a later card, if ever.

**Shiprocket Checkout (fastrr), beside the store's own checkout** *(built 2026-12-14; India only)*. A one-click checkout
the merchant has with Shiprocket: Fastrr's own window takes the shopper's OTP sign-in, address, delivery, cash-on-delivery
risk check and payment, through the merchant's gateway inside Fastrr. It is optional per store and never replaces the
store's own checkout. Shiprocket publishes no developer documentation for it. The contract below is read from a working
custom-platform integration and Shiprocket's support pages, and **must be checked against a merchant's keys** (live only)
before the first live store.
- **Credentials**: the merchant's Fastrr **API key** and **secret key**, pasted in Settings › Payment setup. Fastrr has
  **no test mode**: the keys are always live, so it is never offered on a preview (storefront PREVIEW §5 step 6). They are
  checked with one signed call (`POST /api/v1/custom-platform-order/details/list`; only 511, 401 or 403 refuses them, since
  any other answer means the signature was accepted) and sealed under `CREDENTIALS_KEK` (`checkout_account`, DATA-MODEL
  §7.6). Every call goes to `checkout-api.shiprocket.com` and sends `X-Api-Key` and `X-Api-HMAC-SHA256`, a base64 HMAC-SHA256 of the exact body
  with the secret key. A wrong key or signature answers 511.
- **Opening it** (Shop API `startFastrrCheckout`): the engine prices the cart and freezes it (`fastrr_checkout`). It then
  asks `POST /api/v1/access-token/checkout` with the lines at our prices (rupees), our offers' line discount as one
  `cart_discount`, the cart id in `custom_attributes.df_cart_id` and `redirect_url` = the store's `/order/{id}/`. Fastrr's
  own coupons don't apply on top of a `cart_discount`. The storefront or the app then loads Fastrr's script
  (`checkout-ui.shiprocket.com`) and calls `HeadlessCheckout.addToCart` with the token, which lasts about 25 minutes.
  Carts Fastrr can't carry use the store's own checkout: a currency other than rupees, tax added on top of prices, a gift
  card, an offer on delivery, or a customisation extra. Rupees cross as their digits, never float arithmetic.
- **Its order** places ours. Fastrr's webhook is set in its dashboard to `hooks.<host>/checkout/fastrr/<store id>` and is
  **unsigned**, so the hook takes only `order_id`, and only for a checkout that store opened, queued at most twice per order
  (before and once Fastrr says `SUCCESS`, whatever status the body claims). A queued job (`fastrr.order`)
  then reads the order back with `POST /api/v1/custom-platform-order/details`, and places the frozen cart once Fastrr says
  `SUCCESS`. It uses Fastrr's contact, addresses, delivery and cash-on-delivery charges, its own discounts and its total. Cash on delivery
  becomes a `cod` order. Prepaid becomes a paid `fastrr` order, refunded in the merchant's own dashboards as cash on
  delivery is. A Fastrr order whose items aren't the frozen cart's, or whose cart was placed meanwhile, is not placed: it
  is logged (`fastrr.order_refused`) for the merchant to handle in Fastrr. A total that differs from ours, by a paisa
  or more, is placed and logged (`payment.amount_mismatch`).
- **Not done yet**: Fastrr's catalog sync (it can read a store's products and collections for its own pages), and a sweep
  for orders whose webhook never came.

**A partner's own Razorpay, for its merchants' plans (#1744; SAAS §7.4).** Apart from the shoppers' providers above: the
partner pastes its Key ID, key secret and webhook secret in Partner console › Billing, live and test, checked with
Razorpay before they are sealed under `CREDENTIALS_KEK` (`partner_credential`, kind `billing`). Plans are billed through
**Razorpay Subscriptions**, which a Razorpay account has without asking Support; Card and UPI are turned on in Razorpay ›
Subscriptions › Settings. Its webhook is set in Razorpay to `hooks.<host>/razorpay/partner/<partner id>` for subscription
events. Razorpay charges a Subscriptions add-on on top of its payment fee (its pages quote about 0.5–1%; the account's own
rates decide), and UPI AutoPay works for a Subscriptions charge under ₹15,000 only.

**A partner's own Stripe, for its merchants' plans in the currencies it takes through Stripe (#1943; SAAS §7.5, §7.6: by
default every currency but INR).** The partner pastes a
secret key, or a restricted key, and its webhook's signing secret in Partner console › Billing, live and test, checked with
one read before they are sealed under `CREDENTIALS_KEK` (`partner_credential`, kind `billing`, provider `stripe`). A
restricted key needs write on Customers, Products, Checkout Sessions, Subscriptions and Subscription schedules, and read on
Invoices and Payment methods. Its webhook is set in Stripe to `hooks.<host>/stripe/partner/<partner id>` for
`checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and
`invoice.payment_failed`. Stripe Billing charges its own fee on top of card fees (the account's own rates decide).

### 3.2 Couriers (Settings › Shipping › Delivery partners)

The prototypes show per courier: *Pricing*, *Standby*, *Login rejected* and *Not connected*.
They also show live rates at checkout from Growth Pro and label booking. Shiprocket comes
first (PLATFORM-PROMPT §5.4). The UAE has none yet (#2165).

| Courier | Region | What the merchant gives | Notes |
|---|---|---|---|
| **Shiprocket** | IN | **The partner's account** (decided on #272, §4), not each merchant's: API user email + password (a dedicated API user); we exchange it for a token that lasts about 10 days and refresh it | Webhook for tracking, or polling as in the old plugin; needs the HSN code on products |
| **Shipping Xpress** | IN | The merchant's own API token (one per account; Shipping Xpress → Integrations → API) | Sent orders and tracking only: its API has no rates, labels, pickups, cancelling or webhooks |
| **USPS** | US | USPS APIs OAuth client ID + secret, plus the account for labels (EPS/permit) | The old Web Tools user ID is retired |
| **UPS** | US | OAuth client ID + secret, shipper account number | — |
| **FedEx** | US | API key + secret key, account number (production keys need FedEx validation of labels) | **Lead time**: label certification |
| **Canada Post** | Platform prototype (US partner) | API username + password, customer number | — |
| **DHL** | DE | DHL Parcel DE: API key (app) + business customer user, password and EKP billing number; DHL Express: site ID + password, account number | Two different DHL APIs *(decide which)* |
| **DPD** | DE | Delis ID + password per country | — |
| **Hermes / Evri** | DE | API client ID + secret, customer number | — |
| **Österreichische Post** | Platform prototype (DE partner) | API client ID + secret, customer number | — |

The US carriers (USPS, UPS, FedEx) come **through one courier aggregator** (one aggregator decided
on #184; **EasyPost** (decided 2026-10-05 on #337)), and India uses **Shiprocket**. **Shiprocket is the merchant's own API user** (decided 2026-11-13 on #1489 and agreed with Gaurav 2026-11-17, replacing
the partner's own account of #272): entered in Settings › Shipping, checked with Shiprocket, stored encrypted per store,
never a Shopevy key. **EasyPost stays the partner's own account** (decided 2026-10-04 on #272, §4) and is not
connectable yet; a merchant's own carrier account can be connected inside the partner's aggregator. The EU rows wait with the EU
region.

**Built on #311** (part 1): each adapter books a label at its courier's cheapest service and asks a pickup (Shiprocket's
adhoc order, courier, label and pickup, its pickup address registered once per location; EasyPost's shipment bought, and a
pickup bought from its rates), each call with a timeout and only reads retried; a label file is taken only from the
courier's file store over https. Locally the stand-in books too. Part 2: tracking arrives on each account's hook,
`hooks.<host>/couriers/shiprocket/{storeId}` (the merchant sets a token on its Shiprocket webhook, sent as `x-api-key`,
and enters the same token when connecting; #1489) and `hooks.<host>/couriers/easypost/{storeId}` (an EasyPost webhook with
a secret, which signs each event; **not live yet**: no EasyPost account can be connected, so outside local it answers 400, and only the local
stand-in answers it). Shiprocket's tracking is also asked for every half hour (migration 0414): a cron queues `courier.track` for each store
with a parcel on its way, booked in the last 60 days, which logs in once and asks `GET /courier/track/shipment/{id}` for up to 40
parcels, applied as a hook's events are, so neither the hook nor the poll can apply a status twice. Its status is
`tracking_data.shipment_track[0].current_status`, the hook's own words, at the latest activity's `date` (each activity's
`status` is the courier's own code, never read); a parcel with no activity yet is skipped, and a cancellation with none is
taken at the time asked. **COD remittance**: a delivered parcel whose order's cash on delivery is still owed is asked about
every six hours, up to 20 a store: `GET /shipments/{id}` gives Shiprocket's order id, `GET /orders/show/{id}` its
`remittance_utr`, and a non-empty UTR (the bank transfer's reference) marks the order paid, by the job "Shiprocket
remittance" (`remittance_status`'s values aren't documented, so it isn't read). All four calls and their answers are
Shiprocket's documented ones (apidocs.shiprocket.in, read 2026-11-23). Still missing: EasyPost's key and webhook secret (#275 stores
them with the partner's account), and the hook address shown to the merchant in Settings › Shipping.

**Shiprocket's adhoc order**: phones go as their 10 national digits (`+919800000001` → `9800000001`); a shopper's number
that isn't Indian books nothing. An order whose cash-on-delivery payment is pending goes as `COD`, its `sub_total` the
amount due (FIRST-RELEASE §19); any other as `Prepaid`. The account's optional sales channel id (`courier_account.channel_id`,
migration 0413) is sent as `channel_id`; without it the order lands in Shiprocket's default channel. A location is looked
up in the account's list (`GET /settings/company/pickup`, `data.shipping_address[].pickup_location`) and added only when
missing; any refusal of `addpickup` is the location's address or phone, which the merchant fixes (Shiprocket refuses a
first address line with no house, flat or road number). An order answered 200 without a `shipment_id` is a refusal. Every refusal
(pickup, order, courier assignment, phone) is logged as `courier_refused` with the step, status and the field names
Shiprocket gave, never its messages; one after the order is made names its shipment id, as that order is on the store's
Shiprocket board. A courier assignment answered `awb_assign_status: 0` (no courier, or the wallet short) is a refusal.

**Shipping Xpress** (built 2026-12-30 on #2179; India only), beside Shiprocket: an aggregator whose API is three calls to
`https://shippingxpress.in/ship/api`, sent the store's token as a bearer. The token is entered in Settings › Shipping, checked
by asking for an order that can't exist, and sealed in `courier_account` with no email (migration 0463).
- **Send**: `bookLabel` with `courier: shippingxpress` posts `/order/store`: phones as 10 digits, the pickup address named by
  store and location, a 10 cm box, surface mode, `cod` for a pending cash-on-delivery order (the amount due). The merchant then
  picks the courier and prints the label **in Shipping Xpress's dashboard**, so the shipment has no label, pickup or tracking
  number here yet, and the shopper isn't told. The order id sent is the order's number and a digest of what is in the parcel,
  and a send is never retried by itself. `/order/details` is asked for that id before every send, so one tried again after a
  lost answer finds the order already there and makes no second one; any answer but the order itself or "not found" sends nothing.
- **Track**: `courier.track` asks `/order/details` for each sent order's `awb_number` and `courier_name`, saves them, records
  `order.tracking_added` and tells the shopper; from then on `/order/tracking` gives the status, at its newest
  `history[].event_time` (read as Indian time). Its couriers' words differ, so a status not in the adapter's list is left
  unapplied, never guessed.
- **Disconnect** deletes the token, so orders already sent are no longer asked about and their shoppers hear nothing more; the
  dialog says so. Connecting again within 60 days of a send picks its tracking up where it stopped.
- **Not covered**: it never prices checkout, and cash it collects is marked paid by hand, as no call says when it is paid out.
- **Seen on a live account** (2026-12-30, read only): `/order/details` finds an order by its order id, the field we send, not by
  Shipping Xpress's internal one, and answers 404 "order not found!" for an unknown id, as the lookup before a send needs. The wallet's history
  has a charge only when a courier is assigned ("ship now"), none for an order made; a cancelled one got its charge back.
- **Not seen yet**: what `/order/store` answers (its `status` is read, and our own id is kept whatever it says), whether
  `items[].amount` is per unit (taken so; its dashboard shows a unit price), and how a refused token answers (401, 403 or a
  message naming the token are read as one).

**Warehouse pins (#815)**: a pinned location's coordinates go to Shiprocket's add-pickup call as `lat` and `long`
(optional strings; confirmed from a client library and an integration, as its own docs page wouldn't render, so the card's
open question asks for a check against the official docs). EasyPost's address takes no coordinates (only its verification
answers them), so it keeps the text address. Shiprocket registers a location once, at its first label, so a pin added or
moved after that isn't sent.

**Built on #305**: the adapters (`integrations/couriers/`: Shiprocket's serviceability rates after a login per quote,
since the Worker keeps nothing between requests; EasyPost's shipment rates, one carrier's at a time) and a store's choice
of couriers. Since #1489 a store connects Shiprocket with its own API user (`courier_account`, migration 0409: the email,
and the password with the tracking token sealed as one value, read back by system scope alone where a call goes out);
EasyPost has no account to connect yet, so a US store can't connect a courier and checkout charges its flat rate.
Locally `COURIERS_LOCAL=1` gives every store both, quoting a fixed tariff ([setup/local.md](../setup/local.md) §6.1).

### 3.3 The merchant's own AI key

On Starter (Free) and Growth, "the AI runs on your own OpenAI or Anthropic account" (Store
prototype, Pricing, PortalBilling).

| Provider | What the merchant gives | Notes |
|---|---|---|
| **Anthropic** | API key | Used only for that store's runs; metered the same way in `ai_run`; never logged |
| **OpenAI** | API key (project key) | Needs a second model adapter; the designer's prompts must work on both *(decide)* |

### 3.4 Shopify import ("Import from Shopify")

| Item | Owner | What it is for | Kind | Lead time |
|---|---|---|---|---|
| **Shopify Partner account** and an app (public, or custom distribution) | DF | "Connect your Shopify store" read-only import (CatImport prototype, CATALOG-DESIGN part K; built on #301) | App **client ID + client secret** (`SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, §8); scopes `read_products`, `read_inventory` (images come with `read_products`); allowed redirection URL `https://hooks.shopevy.com/shopify/callback` (dev: `https://hooks-dev.shopevy.com/shopify/callback`) | **Public app review** by Shopify, including the mandatory privacy webhooks (`customers/data_request`, `customers/redact`, `shop/redact`) |
| **Per-merchant access token** | Merchant or supplier (by OAuth) | Reading their catalogue during import | Offline access token, sealed with `CREDENTIALS_KEK` in `external_connection`, **deleted once the import has read the shop, or after a day unused** (built on #301) | — |
| CSV import | — | "Import from a spreadsheet", and "Import CSV from Shopify" (Shopify's own Products and Inventory exports, #1178) | None | — |

### 3.5 Storefront analytics and marketing IDs

**Google Analytics 4, Meta Pixel and Google Tag Manager** ship, each loaded only after consent (decided 2026-10-05 on #337). Server-side events and feeds stay out of the first release.

| Item | Kind | Notes |
|---|---|---|
| Google Analytics 4 measurement ID, Google Tag Manager container ID | Public ID | Loaded by storefront-core only after consent; the theme may not add scripts |
| Meta Pixel ID | Public ID | — |
| Meta Conversions API access token *(if server-side events)* | **Secret** | Would be stored like payment keys |
| Google Merchant Center / Meta catalogue feeds *(not designed, MISSING-FEATURES)* | OAuth grants | Later |

### 3.6 Things merchants set up without giving us a credential

- **Custom domain**: DNS records only (a CNAME to our Cloudflare for SaaS target plus the
  ownership record).
- **Outbound webhooks** and **API keys** in Settings › Developers: **we** generate these
  secrets (§5), shown once.

### 3.7 The merchant's own app store accounts *(proposed, mobile-app/README.md §2)*

A store with its own shop and delivery apps enrols as an organization with the Apple Developer Program
and Google Play Console, and gives Shopevy least-privilege access (an App Store Connect API key; a Play
service account), as partners do for the merchant app (mobile-app/merchant/BUILDS-AND-STORE-ACCOUNTS.md §2,
§5). The keys live in EAS per store, never in the platform's database or the repo.

**Per store, for the shop app** (decided on #869; mobile-app/shop/BUILD-CHECKLIST.md): each store has its own EAS project in an
Expo organization made for it, and these are recorded here by name, owner and store, never by value:

| Secret | Kept in | Given by | For |
|---|---|---|---|
| App Store Connect API key (`.p8`, key id, issuer id), at the least role that can upload builds | The store's EAS project | The merchant, from its App Store Connect | `eas submit` to TestFlight |
| iOS distribution certificate and provisioning profile | The store's EAS project | Made by EAS in the merchant's Apple account | Signing the iOS build |
| Android upload keystore | The store's EAS project; kept for the app's life | Made by EAS, one per store | Signing the Android build |
| Google Play service account key (JSON), with only the Play permissions to release to the app | The store's EAS project | The merchant, from its Google Cloud project | `eas submit` to Play |
| FCM v1 service account key, and the Apple push (APNs) key | The store's EAS project | The merchant's Firebase project and Apple account | Push, only for a store that has it |
| The demo customer's email and password for store review | Held by the merchant and entered in App Store Connect and Play Console; no file of the repo | The merchant, for the review | Apple and Google reviewers (shop/BUILD-CHECKLIST.md §6) |

Public values stay in `stores/<key>.env` and `stores/<key>/` (the Maps key restricted to the package and signing certificate, the Apple merchant id, the EAS project id, `google-services.json`), as ../mobile-app/README.md §3 says.

---

## 4. What partners provide

**Decided 2026-10-04 on #272:** besides DNS, a partner brings its **own accounts** for the services
below. They are partner credentials, encrypted in Postgres with `CREDENTIALS_KEK` (§1, §5), never
environment variables. The partner's Owner or Admin enters them in the partner console
(Settings › Integrations); the admin console shows each one's status and staff may set them in a
setup session (ACCESS §8.2). Each shows a masked hint, its last check and *Test connection*, and is
never shown again once saved (**#275** builds the table, the APIs and both screens).

*Built on #275 (migration 0368):* **AI provider keys** only, in `partner_credential`: named profiles for Anthropic or
OpenAI, one default, sealed with `CREDENTIALS_KEK` (`v1.` values), `key_enc` readable by `app_system` alone. Anthropic
keys are checked with one `models.list` call before saving, an OpenAI key with OpenAI's `/models` (*since 2026-11-16*; before,
*Not tested*) and a DeepInfra key (`sk-di-…`, saved under OpenAI) with DeepInfra's.
The designer's model is the partner's default Anthropic key, else `AI_PROVIDER_KEY` (the Worker secret stays as the
fallback; the publish workflow's repair still uses it). Couriers, WhatsApp (#1504, below), Google sign-in, the chat widget and
merchants' own keys are not built here.

*Built on #1017 (migrations 0399, 0400):* **SMS accounts** in the same table, `kind 'sms'`, one per provider (`msg91`,
`twilio` or `sns`, AWS SNS added 2026-11-16 by Gaurav): the secret sealed in `key_enc` (MSG91's auth key, Twilio's auth
token, SNS's secret access key), the rest in `settings` (MSG91's seven template ids; Twilio's account SID and messaging
service SID; SNS's access key id, region and, to serve India, its DLT sender id, entity id and seven template ids, all or
none). Saving checks the account with one read-only call (MSG91's balance, Twilio's Messaging Service, SNS's
`GetSMSAttributes`), refuses a rejected one and a set of India template ids that isn't all seven, and shows back only the
provider, the secret's last four, *Working* or *Rejected*, when it was checked and whether India's templates are complete.

**AWS End User Messaging Notify (`notify`, migration 0426; #1789).** A Notify configuration sends **one-time codes
only** (`code.second_factor`, `code.verify_phone`, `code.shopper_sign_in`) through `SendNotifyTextMessage`, in AWS's
pre-approved template filled with `{{code}}` only: AWS fills `{{brandName}}` from the configuration's display name and
refuses it as a variable, so the text names the configuration, never the partner's product or the store. It needs no DLT registration, so it serves
both routes. Secret: the IAM user's secret access key; `settings`: its access key id, the region and the configuration id
(`notify-…`); the configuration must have a default template. Saving describes the configuration (`DescribeNotifyConfigurations`).
On a route Notify serves, **order updates and rider invites are not sent**: the deliverer gives them up as
`notify_codes_only`. Notify's own limits apply (its spend limit; the Basic tier's 1 text a second, 200 a day and 10 a day
to one number); a refusal for a quota (`ServiceQuotaExceededException`) is given up, not retried. Codes through Notify
also wait 30 seconds, then 60, between resends to a number (ACCESS §2.1, §4).

**Routes.** A text goes by its number's route: `india` (`+91`, DLT) takes MSG91, SNS or Notify, `rest` takes Twilio, SNS or Notify, one
provider per route at a time, never mixed within a message. A partner picks which of its saved accounts serves each route
(`partner.sms_route_india`, `sms_route_rest`); with no pick, or a pick whose account is gone, the first of the route's
providers whose account serves it (MSG91, SNS then Notify for India; Twilio, SNS then Notify for the rest). An account serves a route once
complete: India needs all seven templates, and SNS its header and entity too; Notify serves both, codes only.

**Shopevy's own accounts (built on #1543, migration 0410).** Shopevy's MSG91, Twilio and SNS accounts and its
WhatsApp account are `platform_credential` rows, one per provider, set in the admin console by a **Super admin only**
(`messaging.manage`): saved only once checked, as a partner's are, tested, replaced and removed, each with a reason and
audited. Its route choice (`platform_messaging.sms_route_india`, `sms_route_rest`) works as a partner's. Every other staff
role sees their status (`messaging.read`): the provider, the last four, *Working* or *Rejected*, the last check and the
routes, never a secret. Shopevy's WhatsApp has its own switch (`platform_messaging.whatsapp_enabled`), held to the
partner's rules: on only with a *Working* account that names `code.portal`; a save without `code.portal` is refused while
on; a *Test* Meta rejects turns it off; removing it turns it off.

**Admin's per-partner switches** (`partner.df_sms_enabled`, `partner.df_whatsapp_enabled`, off for every partner until
turned on): **Shopevy's SMS** and **Shopevy's WhatsApp**, set by a Super admin or the partner's assigned Partner manager
(`partners.messaging`) with a reason, audited (ACCESS §5.4). While a switch is on, the partner may use Shopevy's account
for that channel. A partner can always set up its own accounts.

**Google Maps** (#1612) joins them: Shopevy's key (`platform_credential` `maps`/`google`) has its own switch
(`platform_messaging.maps_enabled`, on only with a *Working* key; a *Test* Google rejects, or removing the key, turns it off),
Admin's third per-partner switch (`partner.df_maps_enabled`, channel `maps`, audited `partner.df_maps_enabled` and
`partner.df_maps_disabled`) lets a partner use it, and the partner chooses with `setMapsChoice` (`partner.maps_account`;
`dripfunnel` is refused, `DRIPFUNNEL_UNAVAILABLE`, unless it is usable). How a store's maps pick a key is §2.12.

**Which account sends** (decided 2026-11-17, built on #1543, `saas/sms` `senderOf`, the same rule per SMS route and for
WhatsApp): Shopevy's account sends for a partner **only where Admin enabled it for that partner**, and then **when the
partner chose it** (`dripfunnel` as the route's choice; `partner.whatsapp_account = 'dripfunnel'`) **or has no account of its
own** for the route. Otherwise the partner's own sends; otherwise none. With both and no choice, its own sends. With
Admin's switch off, a partner without its own account has no SMS or WhatsApp at all. An account that doesn't serve the
route (SNS without India's part, MSG91 without all seven templates) counts as none for that route; an own account that
serves it but can't be opened sends nothing rather than hand over to Shopevy's. When Admin turns Shopevy's off for a
partner using it, each route (or WhatsApp) it had set to Shopevy's goes back to its own account if it has one, else has
no account; the choice is kept for when it is on again. Shopevy's WhatsApp counts only while usable (on, *Working*, its
own `code.portal` approved). **Nothing falls back between accounts** (#1542): a text or message its account refuses or
can't send is retried or given up on that account, never sent through the other. The partner's **SMS switch** (`partner.sms_enabled`, on by default) turned off sends
its stores no text through any account, Shopevy's included: each one is given up with `sms_off`. Owner and Admin
(`integrations.write`), or staff in a setup session; never an impersonation (ACCESS §8.1). The console's panel is Settings › Integrations › SMS (built on #1018, docs/ui/platform/FIRST-RELEASE.md §14.5).

| Item | What it is for | Credential | Instead of |
|---|---|---|---|
| Portal host, sender domain ([../api/SAAS.md](../api/SAAS.md) §3.5; every store's free address and preview are on our own `my-store.one`, and #745 took out the partner `shops` wildcard, decided 2026-10-15) | White-label hosts and email (Shopevy's SES sends from it) | DNS records only; no credential | — |
| **AI provider key** (Anthropic; optionally a second provider) | AI on the partner's plans that include it (§2.6); merchants on other plans bring their own (§3.3) | API key, with the partner's own spend limit | A Shopevy platform key, which no longer exists |
| **Shiprocket** (India) | Rates, labels, pickups and tracking for the partner's Indian stores (§3.2) | API user email + password | A key per merchant |
| **US courier aggregator** (**EasyPost**, #337) | USPS, UPS and FedEx rates, labels and tracking (§3.2) | API key | A Shopevy key |
| **SMS sender** (India: MSG91, AWS SNS or AWS Notify; the rest: Twilio, AWS SNS or AWS Notify; Notify codes only) | Two-step and portal codes on request, shopper codes, order updates, in the partner's sender name (§2.8), except a Notify code, which carries the configuration's display name | MSG91: auth key and the seven template ids (its own DLT entity, header and templates); Twilio: account SID, auth token, messaging service SID; SNS: access key id, secret access key, region, and for India the DLT sender id, entity id and seven template ids; Notify: access key id, secret access key, region, configuration id | Shopevy's account for the route, where Admin enabled it for the partner and the partner chose it or has none of its own (#1543) |
| **WhatsApp Business account** (Meta's Cloud API only, decided 2026-11-16; built on #1504) | Portal codes first (ACCESS §4, #1506), cart reminders, in the partner's display name (§2.8) | WhatsApp Business Account id, phone-number id, permanent system-user token; the approved templates' names and language (no app secret: we take no Meta webhook) | Shopevy's account, where Admin enabled it for the partner and the partner chose it or has none of its own (#1543); with neither, cart reminders go by email |
| **Google sign-in OAuth client** | "Continue with Google" on the partner's portal host, its name on the consent screen (§2.9) | Client id + client secret, redirect URI on the partner's host | None: no Google button (#1046) |
| **Support chat widget** (Intercom, Crisp, Zendesk, Help Scout) | Merchants chatting with their partner's support from the portal (§2.8) | Widget / app id (public) + identity-verification secret | A Shopevy widget |
| **Payout account** (Platform prototype: IBAN or account number, "checked with a small test deposit") | Monthly payouts when Shopevy bills on the partner's behalf | Through Stripe's own fields as a token (#201), never typed into our forms | — |
| Card for Shopevy's charges to the partner | Partner billing | Stripe Elements (§2.7) | — |
| Partner's own billing system *(later, "partner bills its own merchants")* | How the platform learns a store's status (SAAS §14 *(ask)*) | A Platform API key we issue, or their webhook secret | — |
| **Firebase project** (the merchant app's crash reports, optional; #878) | Crashes of the partner's merchant app, in the partner's own Crashlytics (§2.8) | Two public client files, `google-services.json` and `GoogleService-Info.plist`, as EAS file variables for the partner; no key | A Shopevy Firebase project |
| Partner brand fonts, logos | Branding | None | — |

**The texts a partner registers (India's DLT; built on #289).** MSG91 sends only registered
templates, and SNS sends India's with their DLT ids, so Shopevy registers these seven for its own
India route (entered with its MSG91 or SNS account in the admin console, #1543), and a partner with its own MSG91 or SNS
account for India registers them with its own sender header, word for word, the variables in this
order, and enters all seven template ids with it (#1017). Twilio, and SNS outside India, send the
same words as plain text. `apps/api/src/saas/sms/index.ts` holds the wording; a
change there needs Shopevy and every Indian partner with its own account to register it again.

| Message | Wording (variables numbered) |
|---|---|
| `code.second_factor`, `code.shopper_sign_in` (also riders' codes, #839) | {1}: {2} is your sign-in code. It works for 10 minutes. Never share it. |
| `code.verify_phone` | {1}: {2} is your code to confirm this number. It works for 10 minutes. |
| `order.confirmed` | {1}: thanks for your order {2}. We'll text you when it ships. |
| `order.shipped` | {1}: order {2} is on its way with {3}. Track it: {4} |
| `order.delivered` | {1}: order {2} was delivered. Need help? {3} |
| `rider.invited` (#838) | {1}: you're invited to deliver our orders. Get the app and sign in with this number: {2} |

{1} is the sender's name (the partner's product, or the store's), and a code is 6 digits. The
`sms` outbox deliverer (`jobs/queues/deliverers/sms.ts`) sends each text on its number's route (above), through the
account the rule above picks (#1543); SNS sends it `Transactional` and, for India,
with `AWS.SNS.SMS.SenderID`, `AWS.MM.SMS.EntityId` and `AWS.MM.SMS.TemplateId`. It drops a code past its expiry, a
refusal, a text with no account for its route (`no_india_account`, `no_rest_account`) or no template, a text Notify can't send (`notify_codes_only`), and every text of a
partner whose SMS is off (`sms_off`), logging only a code, and retries an outage or a refused credential (401, 403).
The Worker registers the `sms` deliverer wherever sealed accounts, partners' and Shopevy's, can be opened
(`CREDENTIALS_KEK`), or locally `SMS_LOCAL` (`saas/sms` `smsDeliveryFor`, #1542, #1543); without either, SMS is closed
and texts wait in the outbox until the sweep gives them up, as email waits without SES. A dropped text is recorded as given up, with its reason as `last_error`, never
as delivered. Order updates are queued by the `order.notify` deliverer (#312): `order.confirmed` once an order goes through,
`order.shipped` once a shipment has a courier and a tracking link. A code needs an expiry, and an order update unsent after 3 days is given up too (the
cron's sweep, which leaves a row the relay holds); once a text is sent or given up, its row keeps only
the message kind, never the number or the code.
Neither provider takes an idempotency key, so a crash between its acceptance and the row being marked
can text twice.

**The partner's WhatsApp account (built on #1504, migration 0401).** One `partner_credential` row, `kind 'whatsapp'`,
`provider 'meta'`, per partner: the system-user token sealed in `key_enc` (readable by `app_system` alone), and in
`settings` the WhatsApp Business Account id, the phone-number id, the templates' language and the name of each template
it uses (`code.portal`, `cart.reminder`, `cart.reminder_code`; one left blank is a message it doesn't send by WhatsApp).
Saving checks the account with read-only calls and refuses one Meta rejects; *Test* repeats them and marks it *Working* or
*Rejected*, naming what Meta refused: it reads the phone number (`GET /{phone-number-id}?fields=display_phone_number,verified_name`)
and, in the business account's `message_templates`, each named template, which must exist in the account's language
and be `APPROVED`. No test message is sent. The console sees the token's last four only, the ids, the template names,
the status and when it was checked. The partner's **WhatsApp switch** (`partner.whatsapp_enabled`) is off by default.
**On needs `code.portal`** (decided 2026-11-16 with Gaurav): it turns on only when the account that would send carries
codes, else `NO_ACCOUNT` or `NO_CODE_TEMPLATE`: its own saved account naming `code.portal` with a *Working* last check
(Meta approved every named template), or Shopevy's where that is the one that sends (#1543). While on and its own
account sends, a save without `code.portal` is refused the same way and a *Test* Meta rejects turns it off in the same
transaction (`partner.whatsapp_disabled`, reason `test_rejected`); removing its own account turns it off unless
Shopevy's is there to send. The partner chooses whose account sends with `setWhatsAppChoice` (`own` or `dripfunnel`,
`partner.whatsapp_account_chosen`); `dripfunnel` is refused (`DRIPFUNNEL_UNAVAILABLE`) unless Admin enabled it and it is
usable. Admin enabling Shopevy's WhatsApp starts nothing: the partner's own On decides, and sign-up asks for a number
only once it is on. Owner and Admin (`integrations.write`), or
staff in a setup session; never an impersonation (ACCESS §8.1). The console's panel is #1505.

**The WhatsApp templates a partner has Meta approve (built on #321, on Meta since #1504).** Every WhatsApp message goes
through Meta's Cloud API on the partner's own account (`apps/api/src/integrations/meta/whatsapp.ts`, the Graph API
version pinned in `graphApiVersion`) as an approved template: `POST /{phone-number-id}/messages`, `type: 'template'`,
its variables as body parameters in order. A portal code (ACCESS §4, sent since #1506) uses an **authentication**
template, whose wording is Meta's own (the code, its security note, a 10-minute expiry and a Copy code button, sent as a
`button` component, `sub_type: 'url'`, `index: '0'`, with the code as its parameter), so the partner registers only its
name. Cart reminders in India use the two below, registered word for word: `apps/api/src/saas/whatsapp/index.ts` holds
the wording. The store's own subject and message never go by WhatsApp, since an approved template can't carry free text.

| Message | Wording (variables numbered) |
|---|---|
| `cart.reminder` | {{1}}: you left {{2}} in your cart. It’s saved for you: {{3}} |
| `cart.reminder_code` | {{1}}: you left {{2}} in your cart. Use {{3}} for {{4}}% off, once, for 48 hours: {{5}} |
| `code.portal` (its name saved with the account on #1504; sent since #1506) | Meta's authentication template: {{1}} is your verification code, with its security note, "This code expires in 10 minutes." and a Copy code button carrying the code |

{{1}} is the store's name, {{2}} the count of items ("2 items"), and the link is the reminder's return link. The Worker
registers the `whatsapp` deliverer wherever it can open sealed credentials (`CREDENTIALS_KEK`), and locally under
`SMS_LOCAL`, whose stand-in gives every partner an account and prints each message. Each message goes through the account
the rule above picks, the partner's own or Shopevy's (#1543). A reminder whose partner has no such account, has
WhatsApp off, or whose account names no template for it goes by email, as `cart.remind` decides and again as it is sent:
through Shopevy's account, only where Shopevy's cart templates are saved.
A portal code's row (#1506) carries the number, the code and its expiry: it is given up, never sent late, once expired
(the deliverer, and the cron's sweep as for texts), or when the partner has no account, WhatsApp off or no `code.portal`,
and once sent or given up keeps only its message kind; it never falls back to email or SMS, since the person asks for SMS.
Meta's refusal of the message or number (e.g. `131026`, not on WhatsApp; `132001`, no such approved template) gives the
reminder up as undeliverable; a refused token, a throttle, a billing problem or an outage is retried. Only Meta's error
code is logged, never the number, the code or the token. Meta takes no idempotency key, so a crash between its acceptance
and the row being marked can send twice.

---

## 5. Secrets the platform generates itself

These are not third-party, but the Worker needs each one per environment before the matching
slice.

| Secret | What it is for | Slice |
|---|---|---|
| **Credential key-encryption key** (KEK), with a version for rotation | Encrypting merchant payment, courier, AI and Shopify credentials, 2-factor secrets and the signup row's password (SAAS §4.1, DATA-MODEL §2) | 3 |
| CSRF secret / double-submit key | Cookie sessions (AGENTS.md security rules) | 3 |
| One-time handoff token signing key | Support and impersonation entry, Google-callback handoff across hosts (ACCESS.md §8) | 4 / 11 |
| Invitation, reset and verification tokens | CSPRNG, stored hashed; **no** key needed (ACCESS.md §6) | 4 |
| Merchant API key and app grant secrets | Shown once, stored hashed with a visible prefix (ACCESS.md §5.6) | 10 |
| **Outbound webhook signing secret** per endpoint | Merchants verify our webhooks | 10 |
| Public store key | Identifies a store to the Shop API; public, not a secret | 6 |
| Preview link signing key, `PREVIEW_LINK_KEY` (previews are gated by a signed link, decided 2026-10-05 on #284; storefront §4.1) | Signed preview URLs from the portal | 6 (ST 1a, INF 2) |
| Shopper session token signing (if not opaque) | Storefront shopper sessions (storefront §5) | 7 |

---

## 6. When each is needed

Start the lead-time items (**bold**) at the beginning, whichever slice uses them.

| Slice (PLATFORM-PROMPT §8) | Needs |
|---|---|
| 1. Monorepo, deploy pipeline | Cloudflare account, zone, CI deploy token; GitHub Team; (Sentry) |
| 2. Engine skeleton | Queues, Workflows, KV bindings |
| 3. Tenancy core | Neon project, app and migration roles, Neon API key, Hyperdrive; KEK; CSRF secret |
| 4. Signup, sign-in, invitations | **SES production access**, IAM send key, fallback sender domain; Google OAuth client; **SMS adapters: MSG91 (India) and Twilio (US)** (phone code, 2FA; decided 2026-10-05 on #284); Turnstile; custom hostnames token for the house partner's portal host |
| 5. Catalogue, inventory, tax | R2 (and S3 keys if presigned uploads); exchange rates; Anthropic key for product helpers |
| 6. Shop API, storefront, hosting, domains | **GitHub App** (with Actions and Workflows permissions); **Cloudflare Containers** (limits checked 2026-10-09); the **R2 storefront upload credential**; **`my-store.one`** (and **`my-shop.dev`** for dev); cache purge; Cloudflare for SaaS; image resizing |
| 7. Cart, checkout, payments, shipping, orders, emails | Merchant payment adapters in test mode (Stripe, PayPal, Razorpay, Cashfree, PhonePe; cash on delivery and bank transfer need no account); the aggregator's test account on the house partner (§4) and, for Shiprocket, a test API user entered in a test store's Settings › Shipping (a store's own since #1489, §3.2); SES configuration set and SNS; **WhatsApp** on the house partner's own Meta account for cart reminders (decided 2026-10-05 on #337; Meta's Cloud API since #1504); **Stripe Tax** in test mode for US checkouts, on each merchant's connected account (§2.7) |
| 8. Offers | None new |
| 9. AI designer, sync bot | Each partner's AI key and spend limit (the house partner's first, §4); the studio sandbox in Cloudflare Containers (decided 2026-10-08 on #470) |
| 10. Headless: API keys, webhooks, apps | Our own generated secrets only |
| 11. Billing, DF Admin, white label | **Stripe account activation and Connect review**, Billing keys and webhooks; **staff identity provider** and Cloudflare Access; SES identity permissions for partner domains; support chat tool |
| 12. Search, import/export, reporting | **Shopify app review**; Logpush destination; (Typesense) |

---

## 7. Open questions

1. **Staff identity provider**: Microsoft Entra ID (docs) or Microsoft Entra ID (Admin
   prototype)? (§2.5)
2. ~~**SMS and WhatsApp provider** to recommend to partners.~~ **MSG91 (India) and Twilio (US)**,
   adapters built in the first release (decided 2026-10-05 on #284); WhatsApp is Meta's Cloud API directly (decided 2026-11-16). ~~Whether each partner needs its own
   sender~~: yes, the partner's own account (#272, §4). (§2.8)
3. ~~**Google sign-in on white-label hosts**: a central callback, or a client per partner?~~
   A client per partner (#272). (§2.9)
4. ~~**Merchant Stripe**: pasted keys (decided so far) or Stripe Connect OAuth?~~ **Connect OAuth**
   (decided 2026-10-05 on #284). (§3.1)
5. ~~**Where the AI designer runs**~~ ~~**GitHub Actions** (decided 2026-10-05 on #284)~~
   **Cloudflare Containers** (decided 2026-10-08 on #470); the key is the partner's or
   merchant's and stays in the Worker (§2.6)
6. ~~**How store repos deploy to Cloudflare** without holding a platform token~~ They don't
   build or deploy: the platform builds in its containers and deploys the output itself, and
   no store repo reads the package (decided 2026-10-08 on #470). **Since 2026-10-09** they build
   in their own Actions workflow, still holding no token: the upload proves itself with GitHub
   OIDC and, after a passing report, gets a 15-minute credential for a private staging folder only; the API copies the verified files into the write-once build folder (storefront LIVE-SHOP §4, §9). (§2.1, §2.3)
7. ~~**Couriers**: a direct integration per courier, or one aggregator?~~ An aggregator for the US and
   Shiprocket for India, both the partner's accounts (#184, #272). Which DHL API, when the EU comes? (§3.2)
8. **Exchange rates and duties providers.** ~~US sales tax~~: Stripe Tax (#184), on the merchant's own account through Connect (#284). (§2.8)
9. **Logpush destination, error tracking, support chat and status page.** (§2.8) Crashes of the mobile apps are settled: Crashlytics (§2.8, #876, #878); the web apps and the Worker are not.
10. **SES region**, and whether EU partners need EU sending and storage.
11. ~~The Maps SDK for Android keys for per-store apps~~ **Decided on #862:** an optional value in each store's env file (§2.12); whether one key per environment or one per store is created is an operations choice.

---

## 8. Every variable, key and secret, by name

The one list of every value the code reads, with what it is for, how to make it, where it is
kept and what reads it. **Decided 2026-10-04 on #272**: there is no central env file. Each app
that reads values has its own **`.env.example`** (dummy values, committed) and **`.env.local`**
(your real local values, gitignored): `apps/api`, the three consoles in `apps/ui/*` and the merchant and shop mobile apps (`apps/ui/mobile-app/merchant`, #496; `shop`, #860). A value
two apps use is repeated in each. **A new variable is added to its app's `.env.example` and to
this table in the change that first reads it.**

Where it is kept:

- **Worker variable / Worker secret** (dev, prod): the Cloudflare dashboard › **Workers & Pages ›
  `dripfunnel-api-dev` or `dripfunnel-api` › Settings › Variables and Secrets** › *Add*, type
  *Text* or *Secret*. Read at runtime. `wrangler.jsonc` holds **bindings only** and sets
  `keep_vars`, so a deploy never deletes what is set there; the Worker refuses to start if a
  required value is missing (`core/config.ts`). From a terminal, `wrangler secret put <NAME>
  --env dev` writes the same place.
- **Feature Worker**: set by the `feature-env` workflow when it creates the Worker: the hosts in
  its generated config, and a fresh `CREDENTIALS_KEK`. Integrations it leaves unset (Entra,
  Stripe, SES) answer `NOT_CONNECTED`.
- **Local**: `apps/api/.env.local` (copy `apps/api/.env.example`). `pnpm dev`, the scripts and
  the tests load it themselves; nothing to export. A value already in your shell wins.
- **GitHub secret / var**: only what CI uses before or around the Worker (deploying, migrations,
  feature databases, the review): repository → Settings → Environments → `dev`, `prod` or
  `feature`. Migrations moving into the Worker is #276.
- **Build var**: the consoles' public flags, `VITE_STATE_HARNESS`, `VITE_ADMIN_URL` and the store portal's `VITE_PLATFORM_URL`, read
  at build time (decided on #272): `apps/ui/<app>/.env.local` locally, the CI build step
  otherwise. Compiled into the public bundle, so **never** a secret.
- **Partner file** (mobile app): a partner's public build-time values in the committed
  `apps/ui/mobile-app/merchant/partners/<partner>.env`, picked by `PARTNER_KEY`, which is set in the shell,
  in that app's `.env.local` or in the EAS build profile's `env` in `eas.json`. Public values only: they can
  end up in the app bundle, so never a secret. A partner's signing credentials and store keys live in EAS's
  credential store ([mobile-app/merchant/CONFIGURATION.md](../mobile-app/merchant/CONFIGURATION.md) §3).
- **Your shell profile**: personal tokens (`GITHUB_PAT`).

### 8.1 Read by the code today

| Name | Role, and the least scope it needs | How to make it | Kept in (local · dev · prod) | Read by |
|---|---|---|---|---|
| `ADMIN_HOST`, `PLATFORM_HOST`, `HOOKS_HOST` | Which hostname is which API; the router answers 404 elsewhere (ARCHITECTURE §2) | Fixed per environment: `*.localhost`, `{admin,platform,store,hooks}-dev.shopevy.com`, `{admin,platform,hooks}.shopevy.com` (`*.dripfunnel.ai` until setup/prod.md §3.10) | `.env.local` · Worker variable · Worker variable | `core/config.ts` |
| `OLD_HOOKS_HOST` | A retired hooks host that still answers, because merchants' and partners' own provider dashboards hold its webhook addresses; each call logs `old_hooks_host` (LOGGING §9, #2140). Every address built is `HOOKS_HOST`'s | Prod only: `hooks.dripfunnel.ai`, from setup/prod.md §3.10 step 3 until the clean-up card | Worker variable | `core/config.ts` |
| `HYPERDRIVE_REQUIRED` | `"1"` where a Hyperdrive binding exists, so losing it turns `/health` red (#30) | — | `.env.local` · Worker variable · Worker variable once prod's binding exists | `core/config.ts` |
| `SHOP_DOMAIN` | Built on #744 (decided 2026-10-15, USERS-AND-DOMAINS §2). The domain every store's free address and preview are on, `{slug}.<domain>` and `{slug}-preview.<domain>` (PREVIEW.md §8, LIVE-SHOP.md §6): the edge Worker and the Shop API find the store by `store.slug`. Replaced `PREVIEW_DOMAIN`. Validated at boot: apart from the consoles' hosts and `EDGE_ZONE`, and on localhost only locally | Fixed per environment: `my-store.localhost`, `my-store.one` (dev and prod; dev adds `SHOP_LABEL_SUFFIX=-dev`, #2139) | `.env.local` · Worker variable · Worker variable | `core/config.ts` |
| `HYPERDRIVE` *(binding)* | Postgres through Hyperdrive. Holds the app role's string, without `BYPASSRLS`: PlanetScale **direct**, `app_login.<branch id>`, on production; dbpg01's `app_login` through its tunnel on dev (§2.2) | `wrangler hyperdrive create <name> --connection-string=<url>`, then its id in `wrangler.jsonc` | Cloudflare; `wrangler.jsonc` names it | `index.ts`, `db/client.ts` |
| `ASSETS` *(binding)* | R2 bucket for uploads, exports and invoices (§2.1) | `wrangler r2 bucket create dripfunnel-assets-dev` (and `dripfunnel-assets`) | `wrangler.jsonc` | `index.ts` (brand uploads) |
| `IMAGES` *(binding)* | Cloudflare Images transformations for brand files (§2.1); billed per unique transformation after 5,000 a month | Nothing to create; declared at the top level of `wrangler.jsonc` | `wrangler.jsonc` | `index.ts` (brand files) |
| `HEALTH_RATE_LIMITER`, `SIGN_IN_RATE_LIMITER`, `STAFF_SESSION_RATE_LIMITER` *(bindings)* | Rate limits on `/health`, sign-in and codes, and the staff-session routes (ARCHITECTURE §7) | Declared in `wrangler.jsonc` `ratelimits` | `wrangler.jsonc` | `index.ts` |
| `BUILD_RATE_LIMITER` *(binding)* | A store build's calls on `hooks.<host>/builds/*`, per address, before the token is checked (storefront LIVE-SHOP §9); unbound, they answer 500 | Declared in `wrangler.jsonc` `ratelimits` | `wrangler.jsonc` | `index.ts` (since #517) |
| `CF_VERSION_METADATA` *(binding)* | The running Worker version, for `/health` and logs | Declared in `wrangler.jsonc` | `wrangler.jsonc` | `index.ts` |
| `CREDENTIALS_KEK` | Encrypts 2-factor secrets, every merchant and partner credential, and Shopevy's own SMS and WhatsApp accounts at rest (§1, §5). One per environment; never reused across them. Unset, no SMS or WhatsApp is sent outside `SMS_LOCAL` (§4, #1542, #1543) | `openssl rand -base64 32` | `.env.local` · Worker secret · Worker secret | `core/config.ts`, `auth/secretBox.ts` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | Staff sign-in to the admin console (§2.5). Single-tenant registration, `openid profile email`, the `amr` optional claim | Entra admin center → App registrations → New (single tenant) → redirect URIs from §2.5 → *Certificates & secrets* → New client secret (copy it once; 24 months at most) | `.env.local` (optional) · Worker secret · Worker secret | `core/config.ts`, `integrations/entra` |
| `STRIPE_SECRET_KEY` | Shopevy's Stripe account: Connect accounts, customers, payment methods; reads charges, invoices, payouts (§2.7); since #309 also shoppers' PaymentIntents and Stripe Tax calculations on merchants' connected accounts, and Connect OAuth's code exchange. A **restricted** key (`rk_`), test mode outside prod | Stripe Dashboard → Developers → API keys → *Create restricted key*, with write on Accounts, Customers, Payment methods, PaymentIntents, Tax calculations and Connect (OAuth), and read on Charges, Invoices, Payouts, Refunds. *(Open, #309)*: if Stripe refuses the OAuth exchange to a restricted key, that one call needs the secret key | `.env.local` (optional, test) · Worker secret (test) · Worker secret (live) | `core/config.ts`, `integrations/stripe` (since #201) |
| `STRIPE_WEBHOOK_SECRET` | Verifies events at `hooks.<host>/stripe` (SAAS §7.2) | Stripe → Developers → Webhooks → *Add endpoint* `https://hooks.shopevy.com/stripe` (dev: `https://hooks-dev.shopevy.com/stripe`) with `invoice.*`, `charge.*`, `payout.*`, `account.*` and *Listen to events on Connected accounts* → *Reveal signing secret*. Locally `stripe listen --forward-to localhost:8787/stripe --headers "Host: hooks.localhost"` prints one (the Worker picks the API by host, [setup/local.md](../setup/local.md) §8) | `.env.local` (optional) · Worker secret · Worker secret | `core/config.ts`, `hooks/stripe.ts` (since #201) |
| `STRIPE_CONNECT_CLIENT_ID` | Merchants connect their own Stripe account by Connect OAuth (#284): the platform's `ca_…` id, test mode outside prod. Absent, Connect Stripe says it isn't set up and the callback route doesn't exist | Stripe → Connect → Settings, with the redirect `https://hooks.<host>/stripe/connect/callback` | — · Worker variable (test) · Worker variable (live) | `core/config.ts`, `hooks/stripeConnect.ts` (since #309) |
| `STRIPE_PUBLISHABLE_KEY` | What checkout's card field acts with on the merchant's account, and what the partner console's Stripe.js acts with for its payout account and card (`pk_…`, #278), in `STRIPE_SECRET_KEY`'s mode (the Worker refuses another). Absent, Stripe isn't offered at checkout and Settings › Payout and payment says the provider isn't switched on | Stripe → Developers → API keys | `.env.local` (optional, test) · Worker variable (test) · Worker variable (live) | `core/config.ts`, `integrations/stripe/payments.ts` (since #309), `saas/billing` (`billingClientConfig`, #278) |
| `GOOGLE_MAPS_SERVER_KEY` | A delivery's arrival estimate (§2.12, #858): a server key restricted to the Routes API, with a quota. Absent, the shop answers no `etaAt` and nothing else changes | Google Cloud → APIs & Services → Credentials → Create API key, then API restrictions → Routes API only | `.env.local` (optional) · Worker secret · Worker secret | `core/config.ts`, `index.ts` (`routesFor`), `integrations/googleRoutes` |
| `STRIPE_TEST_SECRET_KEY`, `STRIPE_TEST_PUBLISHABLE_KEY` | Prod only, both or neither: test-mode keys for preview storefronts' checkout (storefront ARCHITECTURE §4.1) where the keys above are live; the secret is restricted as `STRIPE_SECRET_KEY` is | Stripe (test mode) → Developers → API keys | — · — · Worker secret and variable | `core/config.ts` (since #309) |
| `SES_REGION`, `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` | Every email the outbox holds (§2.4, #274). An IAM user limited to `ses:SendEmail`/`ses:SendRawEmail` on the sender domain's identity. **All with `SES_SENDER_DOMAIN` and `EMAIL_SUPPRESSION_KEY`, or email waits in the outbox** | IAM → Users → *Create user* with that inline policy → *Security credentials* → *Create access key*; the region is the SES account's | `.env.local` (optional; the SES sandbox) · Worker secret (sandbox, verified recipients) · Worker secret (production access) | `core/config.ts`, `integrations/ses`, `jobs/queues/deliverers/email.ts` |
| `SES_SENDER_DOMAIN` | The domain email is sent from: Shopevy's `no-reply@<it>`, partners' fallbacks `no-reply@<label>.<it>` (SAAS §3.6) | A domain verified in that SES account (SES → Identities → *Create identity* → Domain, then its DKIM records). Locally, any domain you can add DNS records to | `.env.local` · Worker variable · Worker variable (`dripfunnel-mail.com`) | `core/config.ts`, `saas/email` |
| `EMAIL_SUPPRESSION_KEY` | Keys the HMAC-SHA-256 the suppression list stores instead of an address (migrations/0034), so the table can't confirm a guessed address without it. One per environment, never reused. Losing it only stops old rows matching, which is safe. **Needed with the four `SES_*` values for email to send** | `openssl rand -base64 32` | `.env.local` · Worker secret · Worker secret | `core/config.ts`, `db/scoped/emailSuppression.ts` |
| `SES_EVENTS_TOPIC_ARN` | The one SNS topic `hooks/<host>/ses` reads bounces and complaints from (§2.4) | SNS → Topics → *Create topic* (Standard, `SignatureVersion` 2) → its ARN | — (SNS can't reach your machine) · Worker secret · Worker secret | `core/config.ts`, `hooks/ses.ts` |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | Connect Shopify (§3.4, CATALOG K7): the OAuth app and the callback's signature check. Without both, Connect Shopify says it isn't set up and `hooks.<host>/shopify/callback` doesn't exist | Shopify Partners → Apps → *Create app* → *Configuration*: App URL the portal, allowed redirection URL from §3.4, scopes `read_products`, `read_inventory` → *Client credentials* | `.env.local` (optional, a development store) · Worker secret · Worker secret | `core/config.ts`, `integrations/shopify`, `hooks/shopify.ts` (since #301) |
| `SHOPIFY_LOCAL` | `1` answers Connect Shopify with a logging stand-in: approval comes straight back, the shop is empty. It skips Shopify's signature, so the Worker refuses to start with it unless `HOOKS_HOST` is on `localhost`; set, it wins over the two values above | — | `.env.local` only · — · — | `core/config.ts`, `index.ts` |
| `EMAIL_LOCAL` | `1` sends email through a local stand-in: the outbox, templates and relay run as on dev, and each email prints in the `pnpm dev` terminal and `apps/api/.local-mail/` (docs/setup/local.md §6.1). Needs `EMAIL_SUPPRESSION_KEY`; the Worker refuses to start with it unless `HOOKS_HOST` is on `localhost`; set, it wins over SES | — | `.env.local` only · — · — | `core/config.ts`, `index.ts`, `integrations/local` |
| `SMS_LOCAL` | `1` delivers texts and WhatsApp messages through a local stand-in: Shopevy's own SMS and WhatsApp accounts are the stand-in's (still used only where Admin enabled them for the partner, #1543; the local seed turns Shopevy's SMS on for every partner), a saved account, a partner's or Shopevy's, checks as *Working* without a call, and the composed message prints instead of reaching a provider. Local only, as above | — | `.env.local` only · — · — | `core/config.ts`, `index.ts`, `integrations/local` |
| `PUSH_LOCAL` | Built on #840. `1` delivers pushes through a local stand-in: each push prints in the `pnpm dev` terminal and `apps/api/.local-mail/`, to its subject (`rider:<id>`), never the phone's token, and every receipt reads as delivered. Local only, as above; set, it wins over `EXPO_PUSH_TOKEN` | — | `.env.local` only · — · — | `core/config.ts`, `index.ts`, `integrations/local` |
| `AI_SIGN_IN` | Built on #950. `1` turns on the Claude and ChatGPT sign-ins (§2.6): the console and the Storefront › AI tab offer them, and a connected sign-in's token is used by the studio. Unset or anything else, both read "Not available" and a connected one is not used. Off by default in every environment; enabling it in dev or prod needs its own go-ahead. Never read by `/api/v1`, which never runs on a sign-in | — | Worker variable | `core/config.ts`, `integrations/ai/oauth` (since #950) |
| `EXPO_PUSH_TOKEN` | Built on #840. Sends pushes to the shop and delivery apps through Expo (§2.13), as a bearer on every send and receipts call. Optional: without it pushes wait in the outbox (production: setup/prod.md §3.9). Validated at boot (letters, digits, `_` and `-`, at least 20) | expo.dev → Shopevy's account → *Access tokens* → *Create token* (a robot user's token, for this purpose only); turn on *Enhanced Security for Push Notifications* in the project's settings so sends need it | — (`PUSH_LOCAL` instead) · Worker secret · Worker secret | `core/config.ts`, `index.ts`, `integrations/expoPush`, `jobs/queues/deliverers/push.ts` |
| `PUBLISH_CHECKS` | `off` makes the API pass every store build's report whatever its checks say, except a build that wrote no site (LIVE-SHOP §4 step 7); the report keeps each check's real result. `on` or unset refuses on the safety checks (LIVE-SHOP §4 step 7). The Worker takes `off` on any host, prod included (#1164) | — | dev and prod Worker vars · — · — | `core/config.ts`, `saas/storefronts/builds.ts` |
| `CODE_CHECK` | `0` accepts any text (SMS) code; email codes are always checked (#1002). Only the comparison with the stored code is skipped, expiry, tries and lockout stay. `1` or unset checks codes. The Worker takes `0` on any host, prod included; prod unsets it once real texts arrive (#1017) | — | dev Worker vars, `.env.local` · — · — | `core/config.ts`, `auth/codeCheck.ts` |
| `DNS_LOCAL` | `1` answers a `*.localhost` name with what its partner domain record expects, so a partner's local addresses verify through the real check, and lets a partner add `*.localhost` addresses. With the `CF_*` values set, a `*.localhost` portal host is live at once and never sent to Cloudflare. Every other name goes to the real resolver and, with those values, to Cloudflare. Local only, as above | — | `.env.local` only · — · — | `core/config.ts`, `index.ts`, `integrations/local`, `saas/partnerDomains` |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY` | Store repos through the *DripFunnel Provisioning* App (§2.3): its five permissions, asked for again on each installation token. All three or none; the key is PEM, PKCS#1 as GitHub issues it or PKCS#8, with real or `\n` newlines | GitHub → the org → Settings → Developer settings → GitHub Apps → *New GitHub App*: the webhook of `GITHUB_WEBHOOK_SECRET`, the five permissions of §2.3, installable on this org only → *Generate a private key*; install it on the org for **selected repositories** (#287 confirms a repo it creates joins the installation; otherwise all repositories), and the installation id is the number in that installation's settings URL | — · Worker variables and a Worker secret (#287) · the same | `core/config.ts`, `integrations/github` (since #316) |
| `GITHUB_WEBHOOK_SECRET` | The provisioning App's webhook secret (§2.3, #968): the API checks each push event's `x-hub-signature-256` with it. At least 20 characters. Without it `hooks.<host>/github` doesn't exist and a push builds nothing | In the App's settings: *Webhook* active, URL `https://<hooks host>/github`, a random secret (`openssl rand -hex 32`), and under *Permissions & events* subscribe to **Push** | — · Worker secret · the same | `core/config.ts`, `hooks/github.ts` (since #968) |
| `GITHUB_LOCAL` | `1` makes store repos in an in-memory GitHub that the App's real client talks to (docs/setup/local.md §6.1), whatever the `GITHUB_APP_*` values; since #517 a store build's calls also take tokens from a local OIDC issuer and answer with credentials and links that name nothing real, whatever the `R2_STOREFRONT_*` values. Local only, as above | — | `.env.local` only · — · — | `core/config.ts`, `integrations/github`, `integrations/local` (since #316) |
| `STOREFRONT_SITES`, `CREATE_STOREFRONT` *(bindings)* | The sites bucket (templates, previews, builds: storefront LIVE-SHOP §2) and the `create-storefront` Workflow (SAAS §5 steps 4–8). Locally only until #317 names the buckets and #287 makes the App: without both and the App, a store's first template choice waits in the outbox | `wrangler r2 bucket create` with #317's name; the Workflow is declared in `wrangler.jsonc` `workflows` | `wrangler.jsonc` (`local` today) | `index.ts`, `jobs/workflows/create-storefront.ts` (since #316) |
| `R2_STOREFRONT_ACCOUNT_ID`, `R2_STOREFRONT_ACCESS_KEY_ID`, `R2_STOREFRONT_SECRET_ACCESS_KEY` | The R2 storefront upload credential (§2.1): its account, its access key id and S3 secret, which sign a build's 15-minute read links and its 15-minute temporary credential (`storefront-sites` only, its staging folder only: storefront LIVE-SHOP §4 step 8). With the two bucket names below, all five or none: without them a store build's calls don't exist. Never logged or answered | R2 › *Manage R2 API tokens* › *Create API token*: *Object Read & Write* on the three storefront buckets only; the access key id and secret are shown once | — · Worker variable (account id) and Worker secrets (#287) · the same; the `dev` GitHub environment too (key id and secret as secrets; the account id is read from its `CLOUDFLARE_ACCOUNT_ID` variable) | `core/config.ts`, `integrations/cloudflare/r2.ts` (since #517), `.github/workflows/templates.yml` |
| `GHCR_PULL_TOKEN` *(org secret)* | The token a store build's `pull` step logs in to `ghcr.io` with, to pull the private `storefront-build` image (storefront LIVE-SHOP §3 step 3, #790). It is read only by the store repos' locked workflow, never by the API Worker | A **classic** personal access token with `read:packages` (fine-grained tokens can't read Packages), created by a `dripfunnel` org owner → org *Settings* › *Secrets and variables* › *Actions* › *New organization secret*, repository access *All repositories*. It belongs to that person's account: when they leave the org every store build fails until a new token replaces it | — · GitHub org secret · — | `templates/storefront/.github/workflows/build.yml` |
| `STOREFRONT_SITES_BUCKET`, `STOREFRONT_DRAFTS_BUCKET` | The names of the buckets bound as `STOREFRONT_SITES` and `STOREFRONT_DRAFTS`, which a temporary credential and a signed link must name (a binding doesn't know its own name) | #317's names: `storefront-sites-dev` and `storefront-drafts-dev` on dev, without the suffix on prod | — · Worker variable · Worker variable; `STOREFRONT_SITES_BUCKET` also a variable on the `dev` GitHub environment | `core/config.ts` (since #517), `.github/workflows/templates.yml` |
| `GITHUB_ACTIONS_JOBS` | The org's GitHub Actions jobs at once (20 on Free, 60 on Team, 500 on Enterprise), which a core rollout's waves are sized to (storefront LIVE-SHOP §10, SAAS §10); 20 unless set *(the plan is #287's)* | — | — · Worker variable (optional) · Worker variable (optional) | `core/config.ts` (since #485) |
| `GITHUB_STORE_ORG` | The organisation store repos are created in; `dripfunnel` unless set *(whether dev shares it is #287's)* | — | — · Worker variable (optional) · Worker variable (optional) | `core/config.ts` (since #316) |
| `SEED_PASSWORD` | Optional, at least 10 characters: `pnpm --filter ./apps/api seed` gives every active seeded merchant, supplier and partner user this password. Read by the seed only, never the Worker | — | `.env.local` only · — · — | `scripts/seed/local.ts` |
| `DATABASE_URL` | The local Postgres the migrate, seed and session scripts and the integration tests use. **Never** Neon or `dbpg01` locally (AGENTS.md rule 3) | Your local Postgres 18 (api/README §7) | `.env.local` · — · — | `scripts/*`, `tests/support/database.ts` |
| `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | What `wrangler dev --env local` uses in place of the Hyperdrive binding. Needs a password in the URL, even a dummy one | Same local Postgres as above | `.env.local` | wrangler |
| `GITHUB_PAT` | Each developer's own GitHub token for Claude Code's GitHub MCP server: issues, pull requests and projects on `dripfunnel/platform` only (§2.11) | GitHub → Settings → Developer settings → Fine-grained tokens, 90 days at most ([GITHUB-MCP.md](GITHUB-MCP.md)) | Your shell profile, never a file in the repo | `.mcp.json` |
| `ALLOWED_MIGRATION_HOST` | The one remote host migrations may touch; anything else fails closed (§2.2) | The hostname of `DEV_DATABASE_URL` or `PROD_DATABASE_URL` | — · GitHub var `dev` · GitHub var `prod` | `scripts/migrate/host-guard.ts` |
| `ALLOWED_TEST_HOST` | The disposable test branch's host; the gates step passes it to the runner as `ALLOWED_MIGRATION_HOST` (§2.2) | The hostname of `TEST_DATABASE_URL` | — · GitHub var `dev` · GitHub var `prod` | `dev.yml`, `prod.yml` |
| `ALLOW_REMOTE_MIGRATIONS`, `CI` | `"1"` with `CI=true` lets migrations reach the allowed remote host; locally both stay off | Set by the workflow step | — · workflow · workflow | `scripts/migrate/host-guard.ts` |
| `CLOUDFLARE_API_TOKEN` | Deploys. One per GitHub environment, each on its own Cloudflare account and scoped as §2.1 lists (prod: Workers Scripts, Pages, Routes, Queues/Workflows/Hyperdrive; dev and feature: the `shopevy.com` zone) | Cloudflare → My Profile → API Tokens → *Create token* → custom, with §2.1's permissions on the named account and zone only | — · GitHub secret `dev` and `feature` · GitHub secret `prod` | `dev.yml`, `feature-env.yml`, `prod.yml`, `promote.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | Which account a deploy targets | Cloudflare dashboard → the account's overview → *Account ID* | — · GitHub var · GitHub var | the same workflows |
| `DEV_DATABASE_URL`, `PROD_DATABASE_URL` | Migrations before each deploy, as the migration role over the **direct** connection (§2.2) | dev: `neondb_owner` at `127.0.0.1:15433`, database `shopevy`, `sslmode=require`, through `dev.yml`'s tunnel ([../setup/dev.md](../setup/dev.md) §2.5); prod: PlanetScale's direct string, user `neondb_owner.<branch id>`, `sslmode=verify-full` ([../setup/prod.md](../setup/prod.md) §3.3) | — · GitHub secret `dev` · GitHub secret `prod` | `dev.yml`, `prod.yml` |
| `DEV_DB_ACCESS_CLIENT_ID`, `DEV_DB_ACCESS_CLIENT_SECRET` | Open dbpg01's tunnel for dev's migrations and core rollout (§2.2) | Zero Trust → Access controls → Service credentials → `github-db-dev`; the secret is shown once, at creation or rotation | — · GitHub secret `dev` · — | `dev.yml` |
| `TEST_DATABASE_URL` | The disposable branch the CI gates run against (§2.2) | Neon → a branch made for tests → *Connection details* | — · GitHub secret `dev` · GitHub secret `prod` | `dev.yml`, `prod.yml` |
| `NEON_API_KEY`, `NEON_PROJECT_ID` | Creating and deleting each feature environment's branch, in the dev project only (§2.2) | Neon → the dev project → Settings → *API keys* → project-scoped key; the project id from its settings | — · GitHub secret / var `feature` · — | `feature-env.yml`, `scripts/feature-env` |
| `FEATURE_DOMAIN`, `FEATURE_ZONE_ID` | The `shopevy.com` zone feature environments live in ([FEATURE-ENVIRONMENTS.md](FEATURE-ENVIRONMENTS.md)) | Cloudflare Shopevy account → the zone → overview → *Zone ID* | — · GitHub var `feature` · — | `feature-env.yml`, `scripts/feature-env` |
| `FEATURE_DATABASE_URL` | The feature branch's connection string, handed between the workflow's own steps | Output of the Neon branch step; nothing to set | — · workflow · — | `scripts/feature-env` |
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude's review on every pull request (§2.6). Personal and expiring; reviews run as whoever minted it | `claude setup-token` on a Pro or Max subscription | — · GitHub repository secret · — | `ci.yml` |
| `GITHUB_TOKEN` | Per-run token GitHub makes for each workflow | Nothing to make or set | — | `ci.yml`, `naming.yml` |
| `VITE_STATE_HARNESS` | `"1"` builds the `?state=` harness into a console; dev and feature builds only, never production | — | Build var (feature and dev builds) | `apps/ui/*/src/harness.ts`, `shared/ui/screenState.ts` |
| `VITE_ADMIN_URL` | Where the portals' staff-session links lead outside `vite dev`; https only, defaults to production | The admin console's address for that build | Build var | `shared/ui/adminConsoleUrl.ts` |
| `VITE_PLATFORM_URL` | Where a spent partner-support link sends the agent from the store portal, outside `vite dev`; https only, defaults to production (#1112) | The partner console's address for that build | Build var | `apps/ui/store/src/partnerConsole.ts` |
| `PARTNER_KEY` | Which partner a mobile build is for: it picks `partners/<PARTNER_KEY>.env`, the EAS build profile and the update channel (equal to `UPDATES_CHANNEL`). Not a secret | Chosen once when the partner's app is set up ([mobile-app/merchant/CONFIGURATION.md](../mobile-app/merchant/CONFIGURATION.md) §2); `dev` for development | `apps/ui/mobile-app/merchant/.env.local` · the `dev` profile's `env` in `eas.json` · that partner's EAS profile | `apps/ui/mobile-app/merchant/app.config.ts` (since #496) |
| `PARTNER_DOMAIN`, `APP_NAME`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `APP_SCHEME`, `ICON_IMAGE`, `ANDROID_ICON_FOREGROUND`, `ANDROID_ICON_BACKGROUND`, `SPLASH_IMAGE`, `SPLASH_BACKGROUND`, `UPDATES_CHANNEL` | A partner's mobile app: its portal host, name, store ids, URL scheme, icon and splash, and update channel. Public values only. `app.config.ts` validates each with zod and fails on a missing or malformed one; only `PARTNER_DOMAIN` (and, with crash reports on, a `crashReporting` flag) reaches the running app (`expo-constants` `extra`), and no variable uses `EXPO_PUBLIC_` | What each is and where its value comes from: [mobile-app/merchant/CONFIGURATION.md](../mobile-app/merchant/CONFIGURATION.md) §2 | `apps/ui/mobile-app/merchant/partners/<partner>.env` (committed; `partners/dev.env` for development) | `apps/ui/mobile-app/merchant/app.config.ts` (since #496) |
| `CRASH_REPORTING`, `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST` | The merchant app's crash reports (#878). `CRASH_REPORTING=on` is a public value in `partners/<partner>.env`; the other two are EAS file variables holding the partner's Firebase client files, whose paths `app.config.ts` reads at build time, and the build fails if `on` has no files | The partner's own Firebase project ([mobile-app/merchant/CONFIGURATION.md](../mobile-app/merchant/CONFIGURATION.md) §2, §3) | The partner's file · the partner's EAS project | `apps/ui/mobile-app/merchant/app.config.ts` |
| `STORE_KEY` | Which store a shop-app build is for: it picks `stores/<STORE_KEY>.env`, the EAS build profile and the update channel (equal to `UPDATES_CHANNEL`). Not a secret | Chosen once when the store's app is set up ([mobile-app/README.md](../mobile-app/README.md) §3); `dev` for development | `apps/ui/mobile-app/shop/.env.local` · the `dev` profile's `env` in `eas.json` · that store's EAS profile | `apps/ui/mobile-app/shop/app.config.ts` (since #860) |
| `STORE_HOST`, `APP_NAME`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `APP_SCHEME`, `ICON_IMAGE`, `ANDROID_ICON_FOREGROUND`, `ANDROID_ICON_BACKGROUND`, `SPLASH_IMAGE`, `SPLASH_BACKGROUND`, `UPDATES_CHANNEL` | A store's shop app: its Shop API host, name, store ids, URL scheme, icon and splash, and update channel. Public values only. `app.config.ts` validates each with zod, refuses an unknown variable and an image outside `stores/<STORE_KEY>/`; only `STORE_HOST` and `APP_SCHEME` (and, for a store with both Firebase files, a `crashReporting` flag) reach the running app (`expo-constants` `extra`), and no variable uses `EXPO_PUBLIC_` | What each is: [mobile-app/README.md](../mobile-app/README.md) §3 | `apps/ui/mobile-app/shop/stores/<store>.env` (committed; `stores/dev.env` for development, host `dev.my-store.localhost`) | `apps/ui/mobile-app/shop/app.config.ts` (since #860) |
| `STORE_KEY` | Which store a delivery-app build is for: it picks `stores/<STORE_KEY>.env`, the EAS build profile and the update channel (equal to `UPDATES_CHANNEL`). Not a secret | Chosen once when the store's app is set up ([mobile-app/README.md](../mobile-app/README.md) §3); `dev` for development | `apps/ui/mobile-app/delivery/.env.local` · the `dev` profile's `env` in `eas.json` · that store's EAS profile | `apps/ui/mobile-app/delivery/app.config.ts` (since #848) |
| `STORE_HOST`, `APP_NAME`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `APP_SCHEME`, `ICON_IMAGE`, `ANDROID_ICON_FOREGROUND`, `ANDROID_ICON_BACKGROUND`, `SPLASH_IMAGE`, `SPLASH_BACKGROUND`, `UPDATES_CHANNEL` | A store's delivery app: its Delivery API host, name, store ids, URL scheme, icon and splash, and update channel. Public values only. `app.config.ts` validates each with zod, refuses an unknown variable and an image outside `stores/<STORE_KEY>/`; only `STORE_HOST` reaches the running app (`expo-constants` `extra`), and no variable uses `EXPO_PUBLIC_` | What each is: [mobile-app/README.md](../mobile-app/README.md) §3 | `apps/ui/mobile-app/delivery/stores/<store>.env` (committed; `stores/dev.env` for development, host `dev.my-store.localhost`) | `apps/ui/mobile-app/delivery/app.config.ts` (since #848) |

### 8.2 Not read yet

Named now so each card uses the same name. The rest join their app's `.env.example` in the card that first reads them. Each row's role, scope and
generation are in the section it cites. *First needed* names a slice (§6) for the rows that predate the Store strand, and a Store card (FIRST-RELEASE §20: INF 1, SAPI 10, ST 1a…) for the rows it added.

| Name | Role | Kept in | Section | First needed |
|---|---|---|---|---|
| `CF_CUSTOM_HOSTNAMES_TOKEN`, `CF_SAAS_ZONE_ID` | Partner and merchant custom hostnames | Worker secret; zone id as Worker variable | §2.1 | slice 4 |
| ~~`CF_PAGES_POOL`~~ | **Not needed** (decided 2026-10-09): no Pages project per store. Replaced by the R2 storefront upload credential (§2.1), names decided on #317 | — | §2.1 | — |
| `CF_CACHE_PURGE_TOKEN` | Purging storefront caches | Worker secret | §2.1 | INF 2 |
| `PREVIEW_LINK_KEY` | Seals and opens the preview storefront's links (#284, storefront PREVIEW §5 step 1). *Decided on #317:* AES-GCM under a key derived with HKDF, not only a signature, since the link is shared and must not show its issuer; 7 days. One per environment (named on #287) | API Worker secret | §5 | INF 2 |
| `PREVIEW_SESSION_KEY` | Seals the preview session cookie the store proxy sets (storefront PREVIEW §5 step 2), AES-GCM, 32 bytes in base64 (decided on #317) | store proxy Worker secret | §5 | INF 2 |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | **Not needed** (decided on #309): connected merchant accounts' events arrive on the existing `hooks.<host>/stripe` endpoint, which already listens on connected accounts (`STRIPE_WEBHOOK_SECRET`); only a separate merchant endpoint would need it | — | §2.7, §3.1 | — |
| `AI_GATEWAY_TOKEN` | Cloudflare AI Gateway in front of every partner's AI calls *(optional)* | Worker secret | §2.6 | slice 9 |
| `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY` | Bot check on signup and codes *(proposed)* | Worker secret; site key as build var | §2.1 | slice 4 |
| `HANDOFF_SIGNING_KEY` | Signing one-time handoff tokens across hosts | Worker secret | §5 | slice 4 / 11 |

### 8.3 Partner credentials: in the database, never environment variables

Each partner's own accounts (§4), encrypted with `CREDENTIALS_KEK` in Postgres (#275), and each store's own Shiprocket login or Shipping Xpress token in `courier_account` (#1489,
§3.2), sealed the same way. They have no variable name: the partner enters its own in the partner console, or staff in a setup session; a merchant enters
its Shiprocket login or Shipping Xpress token in Settings › Shipping.
Shopevy's own SMS and WhatsApp accounts are kept the same way, in `platform_credential`, and entered by a Super admin
in the admin console (§1's exception, §4; #1543): MSG91 after Shopevy's DLT entity, header and seven templates are
approved, with each template's id; Twilio's account SID, auth token and Messaging Service SID, its US sender registered;
SNS's IAM user (only `sns:Publish` and `sns:GetSMSAttributes`), region and, for India, its DLT header, entity and template
ids; Notify's IAM user (only `sms-voice:SendNotifyTextMessage` and `sms-voice:DescribeNotifyConfigurations`), region and
configuration id; Meta's WhatsApp Business Account id, phone-number id, permanent system-user token and approved templates, `code.portal`
among them.

| Credential | Role | How the partner makes it | Read by *(when built)* |
|---|---|---|---|
| AI provider key | AI on its plans that include AI | Anthropic Console → its own organisation → API keys, with a spend limit | AI runs (`ai_run`) |
| ~~Shiprocket API user~~ | Since #1489 a store's own, in `courier_account` (§3.2), entered by the merchant in Settings › Shipping | Shiprocket → Settings → API → create an API user | Courier adapter |
| US courier aggregator key | USPS, UPS, FedEx through **EasyPost** (#337) | The aggregator's dashboard → API keys (production key) | Courier adapter |
| SMS sender | Codes on request, shoppers' order updates in its name; where Admin enabled Shopevy's too, the partner chooses per route which sends (#1543) | MSG91: its console's auth key, after DLT registration (India: the seven templates in §4, whose ids it enters); Twilio: the account SID and auth token, and a Messaging Service holding its numbers; AWS SNS: an IAM user allowed only `sns:Publish` and `sns:GetSMSAttributes`, its access key, the region, and for India its DLT header, entity id and the seven templates' DLT ids; AWS Notify (codes only): a Notify configuration (End User Messaging › Notify configurations, use case code verification, with a default template) and an IAM user allowed only `sms-voice:SendNotifyTextMessage` and `sms-voice:DescribeNotifyConfigurations`, its access key, the region and the configuration id | The `sms` deliverer (#289), through `partner_credential` `kind 'sms'` and the partner's routes (#1017) |
| WhatsApp Business account | Portal codes first and cart reminders in its name (decided 2026-11-16) | Meta Business Manager: business verification, a system user with a permanent token (`whatsapp_business_messaging` and `whatsapp_business_management`), the WhatsApp Business Account id, the number's phone-number id, the approved templates' names and language | The `whatsapp` deliverer and the account's *Test*, through `partner_credential` `kind 'whatsapp'`, `partner.whatsapp_enabled` and the partner's choice, `partner.whatsapp_account` (#1504, #1543) |
| Google OAuth client | "Continue with Google" on its portal host | Google Cloud → APIs & Services → Credentials → OAuth client (web), redirect `https://<portal host>/api/auth/google/callback` | Portal sign-in |
| Support chat widget | Its support chat in the portal | The chat tool's settings → install / identity verification | The portal's chat widget |

Merchants' own payment, courier, AI and Shopify credentials (§3) are stored the same way.
