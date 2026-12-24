# Dev environment setup

The shared, long-lived environment on `shopevy.com` that every push to the `dev` branch
redeploys. How to set it up once, how values get onto it, and how to deploy and check it.

> **Contributing from outside Shopevy?** You don't need this page: it sets up Shopevy's own
> dev environment on `shopevy.com`, which needs the org's accounts. Everything runs on your machine with
> [local.md](local.md).

Last updated: 2026-12-24 (#2140: production's store-proxy holds `shopevy.com`'s `*/*` and forwards dev's `-dev` custom hostnames; dev's has no route there, §2.11 step 1). Before: 2026-12-23 (#2139: dev's shops on `{slug}-dev.my-store.one`, §2.8, §2.12, §3). Before: 2026-12-23 (#2137: the `spf.` and `df1.dkim.` records partners' email senders point at, §3). Before: 2026-12-23 (#2107: dbpg01's Postgres on port 5432, shared with other projects' databases, §1, §2.3). Before: 2026-12-23 (#2107: the dev database on dbpg01, through a Cloudflare Tunnel behind Access, §1, §2.3–§2.5, §2.11). Before: 2026-12-21 (#2107: dev and feature environments moved to `shopevy.com` on the "Shopevy" Cloudflare account, dev's hosts `*-dev`). Before: 2026-12-06 (a pointer to local.md for contributors outside Shopevy). Before: 2026-12-03 (#1869: `PUBLISH_CHECKS=off` still refuses a build that wrote no site, §3). Before: 2026-11-25 (#1719: `UNSPLASH_ACCESS_KEY`, and `unsplash` in `AI_PHOTO_SOURCES`, §3). Before: 2026-11-18 (#1563: the DesignRun Workflow `dripfunnel-design-run-dev`, created by the first deploy, §2.8). Before: 2026-11-17 (#1543: Shopevy's test SMS and WhatsApp accounts are entered in the admin console and enabled per partner; the `MSG91_*`, `TWILIO_*`, `SNS_*` and `SMS_ROUTE_*` Worker values are gone, §2.8 item 6, §3, §6). Before: 2026-11-17 (#1542: partners' own SMS accounts send with no Shopevy SMS values, §6). Before: 2026-11-16 (#1018: a partner's own SMS account is entered in the console's SMS panel, §2.8 item 6). Before: 2026-11-16 (#1017 part 2: AWS SNS and the SMS routes, §2.8 item 6, §3, §6). Before: 2026-11-16 (#1017: Shopevy's own test SMS accounts are Worker values, §2.8 item 6, §3, §6). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`, its hosts without `dev-`, §2.9 restored and §2.10 added). Before: 2026-11-06 (#1308: `AI_PHOTO_SOURCES` sets the AI's photo sources as named, §3). Before: 2026-11-05 (#1301: `RELAY_KEY`, §3). Before: 2026-11-05 (#1244: `AI_PHOTOS` on by default and `AI_PHOTO_SOURCES` only Openverse and Commons, §3). Before: 2026-11-02 (#1169: the asset host's Cache Rule, §2.8 item 1). Before: 2026-11-02 (#1164: `PUBLISH_CHECKS`, §3, §4). Before: 2026-11-02 (#1002: `CODE_CHECK` skips text codes only, §3). Before: 2026-11-01 (#1112: `VITE_PLATFORM_URL`, §3). Before: 2026-10-31 (#1071: the dev database on PlanetScale, §1, §2.3, §2.4). Before: 2026-10-21 (#428: `shops.edge` in the `EDGE_ZONE` row). Before: 2026-10-20 (#809: the asset host is `sf-assets.my-shop.dev`, §2.8 item 1). Before: 2026-10-18 (#790: the dev studio's image and the `GHCR_PULL_TOKEN` org secret, §2.8 items 3 and 4). Before: 2026-10-17 (the `templates` workflow uploads the dev templates, §2.8). Before: 2026-10-15 (#744: `SHOP_DOMAIN` `my-shop.dev` replaces the preview domain, §2.8 items 2 and 8). Before: 2026-10-14 (#733: Workers Logs on, invocation logs and traces off, §4). Before: 2026-10-14 (#730: the dev storefront buckets, Workflows and studio Durable Objects bound, the one-off template upload, §2.8). Before: 2026-10-12 (#638: the studio cap is the `STUDIO_MAX_RUNNING` variable; the `STUDIO_CAPACITY` binding keeps its name). Before: 2026-10-11 (#317: the storefront buckets' names and bindings, the asset host, `CF_CACHE_PURGE_TOKEN` read; #518: `PREVIEW_DOMAIN` read). Before: 2026-10-09 (#520: storefront setup: `webpreview.store`, R2 upload credential, the App's permissions; #493: the merchant mobile app's `dev` profile).

Why dev looks the way it does is decided in [ARCHITECTURE.md §6](../ARCHITECTURE.md). What
each value is for and how to make it is in [THIRD-PARTY-ACCESS.md §8](../code/THIRD-PARTY-ACCESS.md).
Feature environments (one per `feature` branch) are a separate setup:
[FEATURE-ENVIRONMENTS.md](../code/FEATURE-ENVIRONMENTS.md).

---

## 1. What dev is

| Part | Dev |
|---|---|
| Cloudflare account | "Shopevy", shared with feature environments and production (#2107) |
| Zone | `shopevy.com` |
| API Worker | `dripfunnel-api-dev` (`wrangler.jsonc` › `env.dev`) |
| Hosts | `admin-dev.shopevy.com`, `platform-dev.shopevy.com`, `store-dev.shopevy.com` (each `/api/*` routes to the Worker), `hooks-dev.shopevy.com` (the Worker's own custom domain) |
| Consoles | Pages projects `dripfunnel-admin-dev`, `dripfunnel-platform-dev`, `dripfunnel-store-dev` |
| Database | Postgres 18 on Softobotics' own server dbpg01 (container `pgserver18`, `10.7.1.4:5432`, VPN only), database `shopevy`, reached through a Cloudflare Tunnel behind Access and Hyperdrive (#2107); on PlanetScale until the switch-over (#1071), on Neon before 2026-10-31 |
| Gate | Cloudflare Access: `{admin,platform,store}-dev.shopevy.com` and `*-{admin,platform,store}.shopevy.com` allow `@softobotics.com` (never `*.shopevy.com`: `www` and `mystore` are production); `hooks-dev.shopevy.com` and `*-hooks.shopevy.com` are bypassed so providers' test webhooks arrive |
| Merchant mobile app | Its `dev` profile points at `store-dev.shopevy.com` ([mobile-app/merchant/CONFIGURATION.md §2](../mobile-app/merchant/CONFIGURATION.md), #493); the Access gate above refuses the app's API calls until its own card solves that |
| Deploys | `.github/workflows/dev.yml`, on every push to `dev`, or by hand |
| Third parties | Test mode everywhere: Stripe test keys, the SES sandbox or a test identity, the Entra registration's dev redirect |

What one run of `dev.yml` does, in order:

1. **What changed:** works out which of the API and the three consoles changed since the last
   successful run.
2. **Guard rails:** stops unless `ALLOWED_TEST_HOST` and `ALLOWED_MIGRATION_HOST` are both set,
   and different.
3. **Gates:** `build typecheck lint test`, against the disposable **test** branch
   (`TEST_DATABASE_URL`), never the dev database.
4. **Database tunnel:** opens `db-dev.shopevy.com` on `127.0.0.1:15433` with the `github-db-dev`
   service token (§2.3). Only after the gates, so they can't reach the dev database.
5. **Migrations:** against the persistent dev database (`DEV_DATABASE_URL`), through that tunnel.
6. **Consoles:** deploys each console that changed to its Pages project. A missing project is
   created on the first deploy.
7. **API Worker:** `wrangler deploy --env dev`, if the API changed.

---

## 2. One-time setup

Done once, by whoever holds the Cloudflare, Neon and GitHub admin rights, with dbpg01's
administrator for §2.3. Each step can be checked off.

### 2.1 Cloudflare account, zone and Access

1. On the Shopevy account, use `shopevy.com`, set SSL to Full (strict), and create the two
   Access applications: [FEATURE-ENVIRONMENTS.md §4](../code/FEATURE-ENVIRONMENTS.md) steps 1
   and 3. Dev and feature environments share all of this.
2. Check that the Access applications cover `admin`, `platform` and `store`, and
   that `hooks` falls under the hooks Bypass. Dashboard state that doesn't match yet is
   tracked on #106.

### 2.2 Cloudflare API token for deploys

1. Cloudflare › My Profile › API Tokens › *Create token* › custom token, on the **Shopevy account
   only**.
2. Permissions: *Account*: Workers Scripts Edit, Cloudflare Pages Edit, Hyperdrive Edit,
   Workers R2 Storage Edit and Queues Edit; *Zone
   `shopevy.com`*: Zone Read, DNS Edit, Workers Routes Edit.
3. Copy it once. It goes into the GitHub `dev` environment (§2.5).

### 2.3 dbpg01 (the dev database), its tunnel, and Neon (the CI test branch)

The dev database moves from PlanetScale (#1071) to Softobotics' own server with `pg_dump` and
`pg_restore` (#2107). Production stays on PlanetScale. dbpg01 is reachable only over the office VPN,
so Cloudflare and GitHub reach it through a Cloudflare Tunnel that only Access service tokens pass.

1. **The server** (its administrator): Postgres **18** in the container `pgserver18` on `sbdbpg01`,
   published on `10.7.1.4:5432`, with SSL on. Its certificate is self-signed (`CN=sbdbpg01`, valid to
   **2027-12-22**); renewing it means uploading the new one as in §2.4 item 1. A daily `pg_dump` of
   `shopevy`, kept off the server, replaces PlanetScale's backups. Other projects' databases share this
   Postgres; only `shopevy` is the platform's.
2. **The migration role and the database**, as the server's superuser. The role keeps its Neon name,
   because a dump names its owners:
   ```sql
   create role neondb_owner login password '<password>' createrole bypassrls;
   create database shopevy owner neondb_owner;
   ```
   Then, in `shopevy`, `create extension if not exists pg_trgm schema public`. It owns the schema
   and runs migrations: `CREATEROLE` and `BYPASSRLS` because migrations create the request roles
   ([api/README.md §7](../api/README.md)).
3. **The app role**, what the Worker connects as, created **as `neondb_owner`** (so its grants match)
   and **without** `BYPASSRLS`: `create role app_login login password '<password>'`. Once the
   migrations or the restore have created the request roles, `grant app_request, app_system,
   app_platform, app_partner, app_supplier, app_shop, app_rider to app_login`
   ([DATA-MODEL.md §5.3](../api/DATA-MODEL.md)).
4. **The data**: restore a `pg_dump -Fc` of the previous dev database as `neondb_owner` into the
   empty `shopevy`, keeping owners and grants, then compare the table, policy and migration counts
   with the source. Redo it on the switch-over day into a freshly recreated `shopevy`.
5. **The tunnel** (Cloudflare › Networking › Tunnels): `dbpg01-dev`, run by the container
   `cloudflared-dev` (`--restart unless-stopped`) on the server `cloudflare-setup` (`10.7.2.16`). Its
   one route publishes `db-dev.shopevy.com` → `tcp://10.7.1.4:5432`. `pg_hba.conf` lets only that
   server in, encrypted: `hostssl shopevy app_login,neondb_owner 10.7.2.16/32 scram-sha-256`.
6. **Access** (Zero Trust › Access controls): the self-hosted application `db-dev` on
   `db-dev.shopevy.com`, with one policy, `service tokens only` (**Service Auth**, never Allow),
   including the two non-expiring service tokens `hyperdrive-db-dev` (§2.4) and `github-db-dev`
   (`dev.yml`'s tunnel, §2.5). The zone keeps a Worker-less route `db-dev.shopevy.com/*` (§2.11), or
   the store-proxy's `*/*` would take the tunnel's requests.
7. CI tests stay on a disposable **Neon** branch: the gates migrate and write to it freely.
   Its string → `TEST_DATABASE_URL`, its hostname → `ALLOWED_TEST_HOST`.

### 2.4 Hyperdrive, R2 and the outbox queue

1. **Hyperdrive** `shopevy-dev-db` already exists: its id is in `wrangler.jsonc` › `env.dev` ›
   `hyperdrive`. It reaches dbpg01 through the tunnel (§2.3) and trusts only the server's own
   certificate, uploaded as a CA. To make it again:
   ```bash
   wrangler cert upload certificate-authority --ca-cert pg18-primary-server.crt --name dbpg01-dev-ca
   wrangler hyperdrive create shopevy-dev-db --host db-dev.shopevy.com --user app_login \
     --password "<app_login's password>" --database shopevy \
     --access-client-id "<hyperdrive-db-dev's id>" --access-client-secret "<its secret>" \
     --ca-certificate-id "<the CA's id>" --sslmode verify-ca
   ```
   Then put the new id in `env.dev`, in a pull request. `verify-ca`, not `verify-full`: the
   certificate names `sbdbpg01`, not the tunnel's host. A creation that fails names the broken link:
   401 is the service token, 502 the tunnel's route or the server's firewall.
2. **R2**: `wrangler r2 bucket create dripfunnel-assets-dev`, then add
   `"r2_buckets": [{ "binding": "ASSETS", "bucket_name": "dripfunnel-assets-dev" }]` to
   `env.dev`. **Done** (2026-10-07): bucket created and bound. Raster brand files are served as
   WebP at most 512 px wide through the `IMAGES` binding (Cloudflare Images, top level of
   `wrangler.jsonc`; its free tier is 5,000 unique transformations a month).
   Create the bucket before adding the binding, or the deploy fails.

3. **Outbox queue** (#479): `wrangler queues create dripfunnel-outbox-wake-dev` on the Shopevy account (the deploy token needs *Queues: Edit*, §2.2), then deploy. `env.dev` binds it as `OUTBOX_WAKE` and consumes it. Create the queue first: a binding to a missing queue fails the deploy. Once deployed, if a send fails the every-minute cron delivers.

### 2.5 GitHub environment `dev`

Repository › Settings › Environments › *New environment* › `dev`:

1. **Deployment branches:** `dev` only.
2. **Secrets:**

   | Name | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the token from §2.2 |
   | `DEV_DATABASE_URL` | `postgres://neondb_owner:<password>@127.0.0.1:15433/shopevy?sslmode=require`: the migration role, through the workflow's tunnel (§1 step 4). `require`, because the certificate can't name `127.0.0.1` |
   | `DEV_DB_ACCESS_CLIENT_ID`, `DEV_DB_ACCESS_CLIENT_SECRET` | the `github-db-dev` service token (§2.3 step 6) |
   | `TEST_DATABASE_URL` | the test branch's string (§2.3) |

3. **Variables:**

   | Name | Value |
   |---|---|
   | `CLOUDFLARE_ACCOUNT_ID` | the Shopevy account's id (dashboard › account overview) |
   | `ALLOWED_MIGRATION_HOST` | `127.0.0.1`. The host guard always allows a loopback host, so on dev this only keeps the guard rails' check that it differs from the test host; the tunnel opening after the gates is what keeps them off the dev database |
   | `ALLOWED_TEST_HOST` | the hostname in `TEST_DATABASE_URL`; it must differ from the one above |

### 2.6 First deploy

1. Actions › **dev** › *Run workflow* on `dev` (or push to `dev`). This creates the Worker
   `dripfunnel-api-dev` and the three Pages projects.
2. The Worker refuses requests until its values are set (§3). That's expected at this point.

### 2.7 Put the consoles on their hostnames

Once the three Pages projects exist, attach `store-dev`, `platform-dev` and `admin-dev` to
them and create their DNS records:

```bash
CLOUDFLARE_API_TOKEN=<token from §2.2> CLOUDFLARE_ACCOUNT_ID=<Shopevy account id> \
DEV_ZONE_ID=<shopevy.com zone id> DEV_DOMAIN=shopevy.com \
pnpm --filter ./apps/api dev-env:attach
```

Running it again is safe. The Worker's `/api/*` routes on those hosts come from `wrangler.jsonc`.

### 2.8 Store and storefront accounts (INF 0, #287)

The Store strand needs these before its cards can run against real services. Each is created
by a person (the account's owner signs the terms); the cards build against local adapters until
then. Where each value is kept is THIRD-PARTY-ACCESS §8.

1. **Cloudflare, buckets** (Shopevy account): create `storefront-sites-dev` (private), `storefront-assets-dev` and
   `storefront-drafts-dev` (private) (names decided on #317). Make `storefront-assets-dev` public only through its custom
   domain `sf-assets-dev.my-store.one` (R2 › the bucket › Settings › Custom Domains; keep the r2.dev address off), give it a CORS
   rule allowing `GET` from any origin (the storefront's module scripts load cross-origin), add a Cache Rule on the
   `my-store.one` zone (Caching › Cache Rules: add `sf-assets-dev.my-store.one` to production's rule, `(http.host in {"sf-assets.my-store.one" "sf-assets-dev.my-store.one"})`, Eligible for cache, Edge TTL
   "Use cache-control header if present, cache request with Cloudflare's default TTL for the response status if not";
   the copies have no file extension, so nothing else caches them, #1169), and add a Worker route
   `sf-assets-dev.my-store.one/*` with **no Worker** (Workers Routes › Add route › Worker: None), so dev's store proxy's
   `*-dev.my-store.one/*` route never runs for it (LIVE-SHOP §5 step 7); `dev.yml` refuses to deploy the proxy without it (#2139). They are bound in `apps/api/wrangler.jsonc`'s `env.dev`
   (`STOREFRONT_SITES`, `STOREFRONT_ASSETS`, `STOREFRONT_DRAFTS`) with the five Workflows (`DESIGN_RUN` since #1563) and the studio's `STUDIO_SESSION` and `STUDIO_CAPACITY` Durable Objects as in `env.local` (#730; the deploy
   token needs *Workflows: Edit*). Create the buckets first: a binding to a missing bucket fails the deploy. Until the release uploads the templates (ARCHITECTURE §2.3), the `templates` workflow fills the sites bucket on a push to `dev` that touches `templates/storefront/**` and after each `release` run, naming the newest `-dev.N` core in the registry (set `R2_STOREFRONT_ACCESS_KEY_ID` and `R2_STOREFRONT_SECRET_ACCESS_KEY` as secrets and `STOREFRONT_SITES_BUCKET` as a variable on the `dev` environment; the account id is its `CLOUDFLARE_ACCOUNT_ID` variable). By hand: `pnpm --filter @shopevy/storefront-core build && pnpm --filter ./apps/api exec tsx --env-file=.env.local scripts/local/seed-templates.ts --remote --core <version>` (the bundle reads core's built guard, #1239) (reads `R2_STOREFRONT_*` and `STOREFRONT_SITES_BUCKET` from `.env.local`; `--core` defaults to `packages/storefront-core`'s version, which dev never publishes; the previews are each theme's real bundle, built from `apps/sandbox`'s `bundle()`). Create the R2 storefront
   upload credential (*Object Read & Write* on those three buckets only, able to create temporary
   credentials) → `R2_STOREFRONT_ACCOUNT_ID`, `R2_STOREFRONT_ACCESS_KEY_ID`,
   `R2_STOREFRONT_SECRET_ACCESS_KEY` and the token's value → `R2_STOREFRONT_API_TOKEN`, with the bucket names
   `STOREFRONT_SITES_BUCKET` and `STOREFRONT_DRAFTS_BUCKET` (all six or none, #517), and a cache purge token → `CF_CACHE_PURGE_TOKEN`
   (`../storefront/LIVE-SHOP.md` §2, §9). No Pages project per store.
2. **Shop domain**: dev's shops share production's `my-store.one` (#2139), every label ending in `-dev`: a store is at
   `{slug}-dev.my-store.one`, its preview at `{slug}-preview-dev.my-store.one`, the demos at `demo-dev.my-store.one`. Production's
   wildcard record `*.my-store.one` and its certificate cover them; production refuses every `-dev` slug (USERS-AND-DOMAINS §2).
   Dev's store-proxy holds only `*-dev.my-store.one/*` on the zone, next to production's `*.my-store.one/*` (§2.12).
3. **Cloudflare Containers and Durable Objects**: enable both on the Cloudflare account you use for dev. Measure the cold
   start of a 1.5–2 GB image at `basic` and `standard-1`, and record it with the date in
   THIRD-PARTY-ACCESS §2.1. Ask for a raise only if the limits are below the studio load (AI-STUDIO §7).
   Then give `env.dev` in `apps/api/wrangler.jsonc` what `env.local` has for the studio (#482): the
   `STUDIO_SESSION` and `STUDIO_CAPACITY` Durable Object bindings, their `studio-v1` migration, and a
   `containers` entry `{ "class_name": "StudioSession", "scheduling_policy": "durable_object", "images": { … } }`
   naming the image. A Durable Object starts only an image its config names, so on dev the entry's image is a placeholder that
   dev.yml's *Studio image* step swaps for the newest `storefront-build:<version>-dev.<n>` tag's digest in dev's Cloudflare registry
   (pushed by release.yml's `sandbox-image-dev` job) before it deploys: commit no digest (#790). The deploy token needs
   *Containers: Edit*. `STUDIO_MAX_RUNNING` (a Worker variable, default 5000) caps studios running at once.
   `PUBLISH_CHECKS=off` (a Worker variable, default on) stops a failing check from refusing a store build's publish; the report is still kept (LIVE-SHOP §4 step 7). Unset it to restore the walls.
4. **GitHub**: store builds pull the private `storefront-build` image with the organisation secret `GHCR_PULL_TOKEN`: a *classic*
   personal access token with `read:packages` (fine-grained tokens can't read Packages), repository access *All repositories*,
   created by an org owner (#790). The token belongs to that person's account, so builds fail if they leave the org. The org's plan is still to be decided on #287 (20 Actions jobs at once on Free, 60 Team,
   500 Enterprise; main's protection needs Team, ARCHITECTURE §6). Create
   the *DripFunnel Provisioning* App with *Administration*, *Contents*, *Workflows* and *Actions*
   write and *Metadata* read; install it on the org → `GITHUB_APP_ID`,
   `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`. Store repos need no package access.
   For a push to a store repo's `main` to go live (#968), turn on the App's webhook with the URL
   `https://hooks-dev.shopevy.com/github` and a random secret → `GITHUB_WEBHOOK_SECRET`, and subscribe it to **Push**.
5. **Stripe**: Connect (Standard, OAuth) enabled on Shopevy's account in test mode, with the
   redirect `https://hooks-dev.shopevy.com/stripe/connect/callback` (THIRD-PARTY-ACCESS §3.1's Stripe
   row says why it is one fixed address) → `STRIPE_CONNECT_CLIENT_ID`.
6. **SMS and WhatsApp**: Shopevy's own test accounts are entered by a Super admin through the Admin API
   (`savePlatformSmsAccount`, `setPlatformSmsRoute`, `savePlatformWhatsAppAccount`; the screens are #1544), never as
   Worker values (#1543): MSG91 and Twilio, or AWS SNS on either route. They send only for the partners Admin turns
   them on for (`setPartnerDfMessaging`); every partner starts with both off. A partner's own account is a partner
   credential entered in the partner console's Settings › Integrations › SMS (#1018), never a Worker value
   (THIRD-PARTY-ACCESS §4, §8.3). After #1543 deploys, delete the old `MSG91_*`, `TWILIO_*`, `SNS_*` and `SMS_ROUTE_*`
   Worker values: nothing reads them.
   - **Twilio** (US, no wait): sign up and verify, keep the trial account's Account SID and Auth Token,
     and create a Messaging Service holding the trial number (its `MG…` SID). A trial texts only
     verified numbers: verify the team's.
   - **MSG91** (India): sign up and verify the account. Delivery to Indian numbers waits for DLT.
   - **India DLT** (start now, takes days): on an operator's DLT portal (Jio, Airtel or Vi; one
     registration covers all) register Shopevy as the **entity** (company documents, PAN,
     authorised signatory letter), then a **sender ID**, then the **templates** (sign-in codes,
     order updates, the seven in THIRD-PARTY-ACCESS §4, word for word). MSG91 asks for the entity
     and template ids once approved; each template's MSG91 Flow id is entered with Shopevy's MSG91 account. Check
     the portal for its current documents.
7. **Sandboxes** for merchant testing: PayPal, Razorpay, Cashfree, PhonePe, Shiprocket and
   EasyPost. Merchant credentials are entered in a store's Settings, never Worker values (THIRD-PARTY-ACCESS §3).
8. `openssl rand -base64 32` → `PREVIEW_LINK_KEY` (the API Worker), and another → `PREVIEW_SESSION_KEY` (the store proxy,
   `wrangler secret put PREVIEW_SESSION_KEY --env dev` in `store-proxy`). Then give `store-proxy/wrangler.jsonc`'s `env.dev`
   the `SITES` bucket, the `EDGE` service on the `StorefrontEdge` entrypoint, the route `*-dev.my-store.one/*` and the
   variables `SHOP_DOMAIN=my-store.one`, `SHOP_LABEL_SUFFIX=-dev` and `NOINDEX=1`, as its comment lists (#317, #744, #2139).

### 2.9 Moving dev from `dripfunnel.ai` to `actuateminds.com` (#907)

One-off, done by a person; the repo already names the new zone.
1. Add `actuateminds.com` to the dev Cloudflare account, SSL Full (strict); create the Access
   applications `*.actuateminds.com` (allow `@softobotics.com`) and the `*-hooks.actuateminds.com` Bypass (§2.1).
2. Re-point the deploy token's zone scope (§2.2) and the Worker routes to the new zone; `dev-hooks` is a custom domain.
3. Set `EDGE_ZONE`, `ADMIN_HOST`, `PLATFORM_HOST`, `HOOKS_HOST`, `CF_SAAS_ZONE_ID` and the `CF_CACHE_PURGE_TOKEN`
   zone (§3), and the repo's `FEATURE_DOMAIN` and `FEATURE_ZONE_ID` variables (FEATURE-ENVIRONMENTS.md).
4. Create `portal.edge` and `shops.edge` on the new zone, then reset the dev domain rows so they get the new targets.
5. Update the callbacks: Stripe webhook and Connect redirect, SES/SNS subscription, the Entra redirect URIs.
6. Check `https://dev-platform.actuateminds.com/api/health` and the other `dev-` hosts.

### 2.10 Moving dev from `actuateminds.com` to `dripfunnel.dev` (#1441)

One-off, done by a person; the repo already names the new zone. The steps of §2.9, on the new zone:
1. Add `dripfunnel.dev` to the dev Cloudflare account, SSL Full (strict); create the Access
   applications `*.dripfunnel.dev` (allow `@softobotics.com`) and the hooks Bypass on `hooks.dripfunnel.dev` and `*-hooks.dripfunnel.dev` (§2.1). Dev's hosts drop the `dev-` prefix.
2. Re-point the deploy token's zone scope (§2.2) and the Worker routes to the new zone; `hooks` is a custom domain.
3. Set `EDGE_ZONE`, `ADMIN_HOST`, `PLATFORM_HOST`, `HOOKS_HOST`, `CF_SAAS_ZONE_ID` and the `CF_CACHE_PURGE_TOKEN`
   zone (§3), and the repo's `FEATURE_DOMAIN` and `FEATURE_ZONE_ID` variables (FEATURE-ENVIRONMENTS.md).
4. Create `portal.edge` and `shops.edge` on the new zone, then reset the dev domain rows so they get the new targets.
5. Update the callbacks: Stripe webhook and Connect redirect, SES/SNS subscription, the Entra redirect URIs.
6. Check `https://platform.dripfunnel.dev/api/health` and the other dev hosts.

### 2.11 Moving dev and feature environments to the "Shopevy" account and `shopevy.com` (#2107)

One-off, done by a person; the repo already names the new hosts (`admin-dev`, `platform-dev`,
`store-dev`, `hooks-dev` on `shopevy.com`). Workers, Pages projects, R2 buckets, queues and
Hyperdrive can't be moved between accounts: they are made again on the new one.
1. On the "Shopevy" account (Workers Paid): `shopevy.com` SSL Full (strict). Before the first dev deploy,
   add four Workers routes with Worker **None**, `shopevy.com/*`, `www.shopevy.com/*`, `mystore.shopevy.com/*` and
   `db-dev.shopevy.com/*` (zone › Workers Routes): store-proxy's `*/*` must stay to catch partner custom hostnames
   (SAAS.md §8), and these more specific routes keep the production site and portal, and the dev database's tunnel
   (§2.3), out of the dev Worker. Do the same for any other production host the zone serves proxied.
   **Since #2140** that `*/*` is production's store-proxy's (setup/prod.md §3.10 step 6): it forwards every custom
   hostname whose first label ends in `-dev` to dev's through a service binding, so dev's store-proxy has no route on
   `shopevy.com` (`dev.yml` refuses one), dev's partner portals and merchant domains must end their first label in
   `-dev` (`DEV_NAME_REQUIRED`), and the Worker-less routes are now `shopevy.com/*`, `www.`, `admin.`, `platform.`
   and `*-dev.shopevy.com/*`, which `pnpm triggers:prod` checks.
2. Access (Zero Trust on the account, one-time PIN): Allow `@softobotics.com` on
   `{admin,platform,store}-dev.shopevy.com` and `*-{admin,platform,store}.shopevy.com`; Bypass on
   `hooks-dev.shopevy.com` and `*-hooks.shopevy.com`. Never `*.shopevy.com`.
3. A new deploy token on this account (§2.2, zone `shopevy.com`), and the feature one
   (FEATURE-ENVIRONMENTS.md §4). Put them in the GitHub `dev` and `feature` environments with
   the new `CLOUDFLARE_ACCOUNT_ID`, `FEATURE_DOMAIN=shopevy.com` and `FEATURE_ZONE_ID`.
4. Make again on this account: the database's tunnel and Access (§2.3), Hyperdrive (§2.4; its new
   id is in `env.dev`), the R2 buckets and the outbox queue (§2.4, §2.8). Move `my-shop.dev` here
   with Registrar's *Move to another Cloudflare account*, once the Shopevy account has added it as a
   site with only `*.my-shop.dev` (the old account's routes and R2 custom domain removed first).
5. First delete the old account's `dripfunnel-*-dev` and `dripfunnel-feature-*` Pages projects: `*.pages.dev`
   names are global, and store-proxy's `PAGES_HOST` expects `dripfunnel-store-dev.pages.dev` exactly. Renaming one
   keeps its `.pages.dev` address, so delete it. The new account's registry has no studio image: run **release** on
   `dev` by hand (or let a push touching `release.yml` run it) before `dev.yml` reaches *Studio image*.
   Then run **dev** (§2.6), then `dev-env:attach` with `DEV_DOMAIN=shopevy.com` (§2.7), then the
   Worker's values (§3: the hosts, `EDGE_ZONE`, `CF_SAAS_ZONE_ID`, `CF_CACHE_PURGE_TOKEN`).
6. Create proxied `portal.edge` and `shops.edge` records on `shopevy.com`, set the fallback origin
   to `portal.edge.shopevy.com` (SSL/TLS › Custom Hostnames), then reset the dev domain rows.
7. Update the callbacks (§2.10 step 5) to `hooks-dev.shopevy.com` and `admin-dev.shopevy.com`.
8. Check `https://platform-dev.shopevy.com/api/health`, then delete the old account's Workers.

### 2.12 Moving dev's shops from `my-shop.dev` to `{slug}-dev.my-store.one` (#2139)

One-off, done by a person; the repo already names the new hosts. **A wrong route here serves production's shops from dev**,
so each step has a check, and the routes go live only after both are done.
1. **Prove the route precedence, away from `my-store.one`**: on the `my-shop.dev` zone add `*-dev.my-shop.dev/*` → a throwaway
   Worker answering `dev-route`, next to `*.my-shop.dev/*` → `dripfunnel-store-proxy-dev`. `curl https://x-dev.my-shop.dev/` must
   answer `dev-route` and `https://<a dev slug>.my-shop.dev/` the shop. Delete both after; record the result on #2139. If the
   wildcard wins, stop.
2. **Production refuses `-dev` slugs** (#2141) is promoted, and `select slug from store where slug like '%-dev'` on production
   (read-only) finds none.
3. **Before the change merges to `dev`**: the dev deploy token gets *Workers Routes: Edit* and *Zone: Read* on `my-store.one`;
   the asset host of §2.8 item 1 (custom domain, CORS, Cache Rule, Worker-less route `sf-assets-dev.my-store.one/*`).
4. **Merge**: `dev.yml` deploys store-proxy with `*-dev.my-store.one/*` (it refuses any other `my-store.one` route). Check in the
   dashboard that `my-shop.dev`'s `*.my-shop.dev/*` route is gone from the dev proxy, and delete it if not.
5. **Right after**: on `dripfunnel-api-dev`, `SHOP_DOMAIN` = `my-store.one` and `SHOP_LABEL_SUFFIX` = `-dev` (§3); each save
   deploys at once. If the shop or delivery app's dev profile names a `my-shop.dev` store host, update it.
6. **Check both sides**: a dev store answers at `https://<slug>-dev.my-store.one` with `x-robots-tag: noindex, nofollow`, Open
   preview opens `<slug>-preview-dev.my-store.one`, `demo-dev.my-store.one` shows dev's demos, and images load from
   `sf-assets-dev.my-store.one`. A production store and `demo.my-store.one` still answer from production (no `x-robots-tag`), and
   `https://<a slug only dev has>.my-store.one` is production's 404. `wrangler tail --env dev` in `store-proxy/` shows only `-dev` hosts.
7. **To back out**: delete `*-dev.my-store.one/*` in the dashboard (Workers Routes on `my-store.one`) and set the two Worker
   values back.
8. Dev stores built before the move still load images from `sf-assets.my-shop.dev`: keep that custom domain until each has
   published again. Retiring `my-shop.dev` is a later card.

---

## 3. The Worker's values

Every value the Worker reads lives on the Worker itself, never in a file: Cloudflare dashboard
› Workers & Pages › **`dripfunnel-api-dev`** › Settings › **Variables and Secrets** › *Add*. A
deploy keeps them (`keep_vars`), and saving one deploys it at once. From a terminal,
`wrangler secret put <NAME> --env dev` (in `apps/api`) writes to the same place.

Never reuse a value from local or production.

| Name | Type | Dev value | How to get it |
|---|---|---|---|
| `ADMIN_HOST` | Text | `admin-dev.shopevy.com` | fixed |
| `EDGE_ZONE` | Text | `shopevy.com` | The zone holding the Cloudflare for SaaS fallback origins (`portal.edge.<zone>` and `shops.edge.<zone>`, SAAS.md §8); the CNAME targets partners and merchants are shown. Both are proxied records in the zone pointing at the zone's one fallback origin (#428); check with `dig +short shops.edge.shopevy.com` |
| `CF_SAAS_ZONE_ID` | Text | the id of the `shopevy.com` zone | Cloudflare for SaaS custom hostnames (SAAS.md §8). Without it and the token no hostname is registered, and a portal address goes live on DNS alone |
| `CF_CUSTOM_HOSTNAMES_TOKEN` | Secret | an API token | THIRD-PARTY-ACCESS.md §2.1: *SSL and Certificates: Edit* on that zone only |
| `PLATFORM_HOST` | Text | `platform-dev.shopevy.com` | fixed |
| `HOOKS_HOST` | Text | `hooks-dev.shopevy.com` | fixed |
| `CODE_CHECK` | Text | `0` | Any **text (SMS)** code is accepted (expiry, tries and lockout still apply), so sign-in 2-factor, phone enrolment and sign-ups work while dev has no SMS account or a trial can't reach the tester's number (#1017). **Email codes are always checked** (#1002), because email reaches the people who test. Prod leaves it unset unless it accepts any code too (prod.md §4) |
| `PUBLISH_CHECKS` | Text | `off` | A failing check no longer refuses a store build's publish (a build that wrote no site is still refused), so a theme that breaks `sealed`, `checkout` or the others still goes live; the report keeps each check's real result (#1164, LIVE-SHOP §4 step 7). Unset or `on` restores the walls |
| `HYPERDRIVE_REQUIRED` | Text | `1` | fixed: the dev Worker has its binding |
| `CREDENTIALS_KEK` | Secret | a new key | `openssl rand -base64 32`. Keep a copy in the team's password manager: losing it makes every stored 2-factor secret and credential on dev unreadable |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | Secret | the staff registration | Entra admin center › App registrations (THIRD-PARTY-ACCESS.md §2.5). Its redirect URIs must include `https://admin-dev.shopevy.com/api/auth/callback` |
| `STRIPE_SECRET_KEY` | Secret | **test-mode** restricted key `rk_test_…` | Stripe › Developers › API keys › *Create restricted key*, with the permissions in §8 |
| `STRIPE_WEBHOOK_SECRET` | Secret | `whsec_…` | Stripe (test mode) › Developers › Webhooks › *Add endpoint* `https://hooks-dev.shopevy.com/stripe`, with the events in §8 and *Listen to events on Connected accounts* › *Reveal signing secret* Since #309 the same endpoint also receives connected merchant accounts' events (THIRD-PARTY-ACCESS §3.1) |
| `SES_REGION`, `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` | Secret | the sending IAM user, SES sandbox | THIRD-PARTY-ACCESS.md §2.4. In the sandbox only verified recipients receive mail: verify the team's addresses |
| `SES_SENDER_DOMAIN` | Text | `shopevy.com`, verified in that SES account | SES › Identities › *Create identity* › Domain, then its DKIM records in DNS. Partners' email senders point at two names on it, created by hand (THIRD-PARTY-ACCESS §2.4, #2137): TXT `spf.shopevy.com` = `v=spf1 include:amazonses.com ~all`, and the `df1` DKIM public key as TXT `df1.dkim.shopevy.com` |
| `EMAIL_SUPPRESSION_KEY` | Secret | a new key | `openssl rand -base64 32`; keys the suppression list's hashes. Email doesn't send without it |
| `SES_EVENTS_TOPIC_ARN` | Secret | the dev bounce topic's ARN | SNS topic with `SignatureVersion` 2, the configuration set's event destination, subscribed to `https://hooks-dev.shopevy.com/ses` (THIRD-PARTY-ACCESS.md §2.4) |
| ~~`CF_PAGES_POOL`~~ | — | — | Not needed since 2026-10-09: no Pages project per store; the R2 storefront upload credential replaces it (THIRD-PARTY-ACCESS §2.1, names on #317) |
| `STRIPE_CONNECT_CLIENT_ID` | Text | the test-mode `ca_…` | §2.8 item 5. Read since #309 |
| `STRIPE_PUBLISHABLE_KEY` | Text | the test-mode `pk_test_…` | Stripe (test mode) › Developers › API keys. Without it Stripe isn't offered at checkout, and Settings › Payout and payment in the partner console says the provider isn't switched on |
| `R2_STOREFRONT_ACCOUNT_ID` | Text | the Cloudflare account id | §2.8 item 1 |
| `R2_STOREFRONT_ACCESS_KEY_ID`, `R2_STOREFRONT_SECRET_ACCESS_KEY` | Secret | the upload credential's key pair | Shown once when the R2 token is created (§2.8 item 1) |
| `R2_STOREFRONT_API_TOKEN` | Secret | the same R2 token's value | Shown once with the key pair (§2.8 item 1). Read since #517 with the five values beside it: without all six a store build's calls don't exist |
| `STOREFRONT_SITES_BUCKET`, `STOREFRONT_DRAFTS_BUCKET` | Text | `storefront-sites-dev`, `storefront-drafts-dev` | The buckets of §2.8 item 1, by name: the build's credential and links name them (#517) |
| `CF_CACHE_PURGE_TOKEN` | Secret | a *Zone › Cache Purge* token on the `shopevy.com` zone | Profile › API Tokens (§2.8 item 1). Read since #317 with `CF_SAAS_ZONE_ID`: purges the store proxy's cached host lookups after a publish, a domain or a state change; without it they expire within 60 seconds |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID` | Text | the provisioning App's ids | §2.8 item 4 |
| `GITHUB_APP_PRIVATE_KEY` | Secret | the App's `.pem`, one line with `\n` for line breaks | §2.8 item 4 |
| `GITHUB_WEBHOOK_SECRET` | Secret | the App's webhook secret | §2.8 item 4. Read since #968: without it a push to a store repo's `main` builds nothing |
| `SHOP_LABEL_SUFFIX` | Text | `-dev` | Ends every shop host's label, so dev's shops share production's `my-store.one` (§2.12, #2139); validated at boot, unset in production and locally |
| `SHOP_DOMAIN` | Text | `my-store.one` (§2.8 item 2) | Validated at boot; `my-store.localhost` locally. Replaces `PREVIEW_DOMAIN` (#744): without it no store or preview host answers |
| `PREVIEW_LINK_KEY` | Secret | a new key | `openssl rand -base64 32` (§2.8 item 8). Read since #317: seals "Open preview" links; without it, or without `SHOP_DOMAIN`, Open preview answers "not set up" |
| `RELAY_KEY` | Secret | a new key | `openssl rand -base64 32`. Read since #1301: the queue consumer and the cron hand each outbox sweep to the Worker's own fetch handler through the `SELF` binding (wrangler.jsonc, `env.dev`), which runs placed next to the database; without it they sweep where they run, far from it (api/README.md §5) |
| `PEXELS_API_KEY` | Secret | a free key from pexels.com/api | Optional. Adds Pexels to the studio's free photo search (AI-STUDIO §8); unset leaves it out. Openverse and Wikimedia Commons need no key |
| `UNSPLASH_ACCESS_KEY` | Secret | the Access Key of an app at unsplash.com/developers | Optional. Adds Unsplash to the studio's free photo search (AI-STUDIO §8); unset leaves it out. The Secret Key isn't needed |
| `AI_PHOTOS` | Text | unset (on) | Optional, on unless `0` (#1244): the studio's AI searches and adds photos itself, from the sources `AI_PHOTO_SOURCES` names (AI-STUDIO §8). `0` leaves photos to the merchant's picker; only `1` or `0` is accepted; read at boot, so it needs a new version |
| `AI_PHOTO_SOURCES` | Text | unset, or `openverse,commons` | Optional: the AI's photo sources, any of `pexels,pixabay,unsplash,openverse,commons`; unset is `openverse,commons`. Pexels and Pixabay limit automated use (AI-STUDIO §8); an unknown name stops the Worker at boot |

Leaving out a whole group (all of Entra, Stripe or SES) switches that feature off: it answers
"not connected" instead of failing. Leaving out part of a group does the same, so set each
group whole.

The consoles' build flags (`VITE_STATE_HARNESS=1`, `VITE_ADMIN_URL=https://admin-dev.shopevy.com`
and the store portal's `VITE_PLATFORM_URL=https://platform-dev.shopevy.com`) are meant to be set in the
dev build (THIRD-PARTY-ACCESS.md §8), but **`dev.yml` doesn't set them yet**. Until it does, dev bundles
have no `?state=` harness, the portals' staff-session links point at production's admin console, and a
spent support link's "Back to the partner console" points at production's partner console.

---

## 4. Deploying and checking

1. Merge a pull request into `dev`. To redeploy without a change, use Actions › **dev** › *Run
   workflow*.
2. Watch the run. A failure at **Guard rails** means the `ALLOWED_*` variables are wrong; at
   **Gates**, a test failed; at **Migrations**, a migration failed (see
   [ROLLBACK.md](../code/ROLLBACK.md) before trying again).
3. Check the API. Access gates the hosts, so open this in a browser where you're signed in to
   Access:
   `https://platform-dev.shopevy.com/api/health` → `{"ok":true,"area":"platform","db":"ok","dbLatencyMs":…,…}`.
   `db: "missing"` means the Hyperdrive binding was lost; a 500 usually means a required value
   (§3) is missing.
4. Watch the Worker's logs: `pnpm --filter ./apps/api exec wrangler tail --env dev`.
   Workers Logs are on for dev and prod, but **invocation logs and traces are off on purpose** (LOGGING §9): they record
   request URLs, and some carry a token. Don't switch them on in the dashboard; the next deploy would turn them off again.

---

## 5. Data on dev

- Migrations run on every deploy. They must work with the version already running
  (AGENTS.md "Data").
- **Sample data:** ARCHITECTURE.md §6 says dev is seeded once and re-seeded only by a manual
  workflow. **Neither exists yet:** `pnpm seed` refuses any database that isn't on your machine,
  and there is no seed workflow. *(decide)*
- **The first staff member:** staff sign in only once their Microsoft account is linked to a
  `staff_user` row, which accepting an invitation does. Invitation emails aren't sent until
  #274, and nothing yet creates the first super admin on an empty database. *(decide)*

---

## 6. Checklist

- [ ] Cloudflare Shopevy account, `shopevy.com`, SSL Full (strict), Access applications (§2.1)
- [ ] Deploy token (§2.2)
- [x] dbpg01's `shopevy` database, migration and app roles, tunnel `dbpg01-dev`, Access application `db-dev` and its two service tokens (§2.3)
- [ ] The dev data restored on dbpg01 on the switch-over day, and its daily backup (§2.3 items 1 and 4)
- [x] Hyperdrive `shopevy-dev-db` and its id in `env.dev` (§2.4)
- [ ] GitHub `dev` secrets `DEV_DATABASE_URL`, `DEV_DB_ACCESS_CLIENT_ID`, `DEV_DB_ACCESS_CLIENT_SECRET` and the variable `ALLOWED_MIGRATION_HOST` = `127.0.0.1` (§2.5)
- [x] R2 bucket `dripfunnel-assets-dev` and binding (§2.4)
- [x] Queue `dripfunnel-outbox-wake-dev`, created 2026-10-08, and *Queues: Edit* on the deploy token (§2.4, §2.2); the first deploy shows whether the token has it
- [ ] `CODE_CHECK` = `0` on the Worker (§3): any text code is accepted, email codes are still checked
- [ ] Shopevy's test SMS (and WhatsApp) accounts entered through the Admin API and turned on for the partners that test with them (§2.8 item 6, #1543), or none: partners' own accounts still send, and a text no account serves is given up (#1542); the old `MSG91_*`, `TWILIO_*`, `SNS_*` and `SMS_ROUTE_*` Worker values deleted
- [ ] `PUBLISH_CHECKS` = `off` on the Worker (§3), only while store builds must publish despite failing checks
- [ ] `AI_PHOTOS` unset or `1`, and `AI_PHOTO_SOURCES` set to the sources wanted, on the Worker (§3, #1244)
- [ ] GitHub environment `dev`: three secrets, three variables (§2.5)
- [ ] First deploy (§2.6)
- [ ] `dev-env:attach` (§2.7)
- [ ] Every Worker value in §3
- [ ] `/api/health` shows `db: "ok"` (§4)
- [ ] Store and storefront accounts (§2.8), once the Store strand needs them

---

## 7. Open questions

1. How dev gets its sample data, and the re-seed workflow ARCHITECTURE.md §6 describes (§5). *(decide)*
2. How the first super admin is created on an empty dev database (§5). *(decide)*
3. Setting the two build flags in `dev.yml` (§3). *(decide)*
