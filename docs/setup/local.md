# Local setup

Running the whole platform on your own machine: the API Worker, the three consoles and a local
Postgres, with nothing pointing at dev or production (AGENTS.md "Working with the user" rule 3).

Last updated: 2026-12-30 (#2179: the Shipping Xpress stand-in, §6.1). Before: 2026-12-24 (#2148: no Cloudflare Access gate on dev or feature console hosts). Before: 2026-12-21 (#2107: dev moved to `shopevy.com`, its hosts `*-dev`). Before: 2026-12-07 (§7.4: a partner signs up or is created, then goes live itself). Before: 2026-12-06 (written for contributors outside Shopevy too: getting the code, no account or secret needed). Before: 2026-11-25 (#1719: `unsplash` may be named in `AI_PHOTO_SOURCES`). Before: 2026-11-24 (#1579: a refused partner Email sender address is logged as `email_sender_refused`, §8). Before: 2026-11-23 (`seed:live-shop --draft` serves every address, not only the home page, §6.3). Before: 2026-11-19 (#1561: `DNS_LOCAL` also lets an import read a `.localhost` shop-asset photo link from the local Worker, §6.1 and the variables table). Before: 2026-11-17 (#1543: Shopevy's SMS and WhatsApp locally are the stand-in's, used where Admin's switch is on; the seed turns Shopevy's SMS on for every local partner, §6.1). Before: 2026-11-17 (#1489: local couriers per store, the refused password, the hook per store, §6.1). Before: 2026-11-16 (#1504: the local WhatsApp account and its check, §6.1). Before: 2026-11-16 (#1017: which SMS account a local text goes through, §6.1). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`, its hosts without `dev-`). Before: 2026-11-06 (#1328: a support agent goes back to `https://platform.localhost` under `pnpm dev:https`, §4). Before: 2026-11-06 (#1308: `AI_PHOTO_SOURCES` sets the AI's photo sources as named, §6.1). Before: 2026-11-01 (#1112: the store portal's `VITE_PLATFORM_URL`, §4). Before: 2026-11-01 (#1086: dev and production run Postgres 18 on PlanetScale, §2 step 3). Before: 2026-10-26 (#840: `PUSH_LOCAL` among the stand-ins, §6.1). Before: 2026-10-26 (`seed:templates` builds real previews and takes `--released`, §6.3). Before: 2026-10-17 (`seed:templates --core`, §6.3). Before: 2026-10-15 (#744: `SHOP_DOMAIN` `my-store.localhost` replaces `PREVIEW_DOMAIN`; #745: no shops address for a partner, §6.1). Before: 2026-10-15 (#720: the studio's `PREVIEW_LINK_KEY`, §6.0). Before: 2026-10-15 (#738: `pnpm dev:https:all`, §6). Before: 2026-10-14 (#730: `seed:templates --remote`, §6.3). Before: 2026-10-14 (#726: `seed:live-shop --draft`, §6.3). Before: 2026-10-14 (#723: `seed:live-shop`, §6.3). Before: 2026-10-13 (#716: preview and store hosts locally, §6.3). Before: 2026-10-12 (#496: running the mobile app, §6.2). Before: 2026-10-11 (#517: the build calls' stand-ins; #518: three partner addresses, `PREVIEW_DOMAIN`). Before: 2026-10-06 (#420: every partner's merchant portal, the local stand-ins, adding a partner and a store).

What each value is for, and how to make the real ones, is in
[THIRD-PARTY-ACCESS.md §8](../code/THIRD-PARTY-ACCESS.md). How the Worker uses the database
(roles, row-level security, the migration guards) is in [api/README.md §7](../api/README.md).
This page is the order to do things in.

**You don't need to work at Shopevy to follow it.** No account, invitation or secret is
needed: email, texts, push, couriers, DNS, GitHub and Shopify all have local stand-ins (§6.1),
and every key the Worker needs you make yourself. The short version is in
[CONTRIBUTING.md](../../CONTRIBUTING.md); this page is the full one.

**Get the code** first. Fork `dripfunnel/platform` on GitHub, then:

```bash
git clone https://github.com/<you>/platform.git dripfunnel
cd dripfunnel
```

`pnpm git-hooks` turns on the hooks that enforce the team's branch and commit names
(../code/WORKFLOW.md §2). In a fork they're optional: only your pull request's title has to
start with `#<issue> ` (WORKFLOW.md §2.3).

---

## 1. What you end up with

| What | Address | Started by |
|---|---|---|
| API Worker (every API, by hostname) | `http://localhost:8787` | `wrangler dev --env local` |
| Merchant portal (`apps/ui/store`), one per partner | `https://store.<partner>.localhost` with `pnpm dev:https` (e.g. `https://store.northstar.localhost`); `http://localhost:5173?as=owner` for the sample harness only | Vite, behind Caddy |
| Partner console (`apps/ui/platform`) | `http://localhost:5174`, or `https://platform.localhost` with `pnpm dev:https` | Vite |
| Admin console (`apps/ui/admin`) | `http://localhost:5175`, or `https://admin.localhost` with `pnpm dev:https` | Vite |
| Merchant mobile app (`apps/ui/mobile-app/merchant`) | Expo's dev server on port 8081, opened on an emulator, a simulator or a phone (§6.2); not part of `pnpm dev` | `pnpm dev:mobile` |
| Postgres 18 | `localhost:5432` (or the port you choose) | Homebrew, apt or the Windows installer |
| R2, rate limiters, version metadata | inside `wrangler dev` | Wrangler's local simulation |

Each console sends `/api` to the Worker on 8787 with its own hostname (`admin.localhost`,
`platform.localhost`), which is how the Worker knows which API to answer. A merchant portal is
the partner's own host, as on dev and prod: `https://store.northstar.localhost` reaches the Worker
as `store.northstar.localhost`, which finds Northstar by its portal address (ARCHITECTURE.md §2).
Browsers send every `*.localhost` name to your machine, so nothing goes in `/etc/hosts`.

---

## 2. Install the tools (once per machine)

1. **Node 22 or later.** Check with `node -v`.
2. **pnpm**, the version in the root `package.json` (`packageManager`). Run `corepack enable`
   and pnpm picks the right version itself.
3. **Postgres 18.** Version 18 exactly: migrations refuse any other major, because dev and
   production run 18 on PlanetScale. No Docker.
   - **macOS:**
     ```bash
     brew install postgresql@18
     brew services start postgresql@18
     ```
     Homebrew keeps `postgresql@18` off your `PATH`, so its tools are at
     `/opt/homebrew/opt/postgresql@18/bin/` (Intel Macs: `/usr/local/opt/postgresql@18/bin/`).
     If another Postgres already uses port 5432, give 18 its own port: set `port = 5434` in
     `/opt/homebrew/var/postgresql@18/postgresql.conf`, then
     `brew services restart postgresql@18`.
   - **Debian/Ubuntu:** `sudo apt install postgresql-18`.
   - **Windows:** the postgresql.org installer, version 18.
4. **Chrome**, for the consoles. Safari refuses the `__Host-` session cookies on plain
   `http://localhost`.
5. **Caddy** (`brew install caddy`), for `pnpm dev:https`: the merchant portals (§7.3) and
   real Microsoft sign-in (§7.2) need HTTPS on their own hosts.

---

## 3. Create the database (once)

Use the port you chose in §2 (5432 below). On macOS, prefix each command with the Homebrew
path from §2 if it isn't on your `PATH`.

```bash
createuser -p 5432 -s dripfunnel_dev
createdb   -p 5432 -O dripfunnel_dev dripfunnel
psql       -p 5432 -d dripfunnel -c "alter user dripfunnel_dev with password 'dripfunnel_dev'"
```

On Debian/Ubuntu, run the first two as `sudo -u postgres …`. The role needs a password even
when Postgres trusts local connections: wrangler refuses a connection string without one.
These names match the defaults in `apps/api/.env.example`, so you won't need to edit them. You
can use your own role and database names, as long as you put them in `.env.local` (§4).

---

## 4. Write `apps/api/.env.local` (once)

1. Copy the example:
   ```bash
   cp apps/api/.env.example apps/api/.env.local
   ```
   The file is gitignored. Never commit it, and never copy dev or production values into it.
2. Go through it line by line:

   | Line | What to put locally |
   |---|---|
   | `ADMIN_HOST`, `PLATFORM_HOST`, `HOOKS_HOST` | Leave as `admin.localhost`, `platform.localhost`, `hooks.localhost`. |
   | `SHOP_DOMAIN` | Leave `my-store.localhost`: a store answers at `{slug}.my-store.localhost` and its preview at `{slug}-preview.my-store.localhost` (storefront PREVIEW.md §8). |
   | `HYPERDRIVE_REQUIRED` | Leave `1`. |
   | `DATABASE_URL` | Your local database from §3, e.g. `postgres://dripfunnel_dev:dripfunnel_dev@localhost:5432/dripfunnel`. Change the port if you moved it. |
   | `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | The same host, port and database as `DATABASE_URL`, **with a password** (any password, if Postgres ignores it). |
   | `CREDENTIALS_KEK` | Your own key: `openssl rand -base64 32`. Never one from dev or production. |
   | `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | **Delete these three lines** unless you have the real registration's values (§7.2). With them deleted, Microsoft sign-in is off and you sign in with a local session (§7.1). |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | **Delete** unless you have Stripe **test-mode** values (§8). Without them, billing answers "not connected". |
   | `SES_REGION`, `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY`, `SES_SENDER_DOMAIN` | Left commented out unless you have the SES values (§8.1). Locally the email stand-in sends instead (`EMAIL_LOCAL`). |
   | `EMAIL_SUPPRESSION_KEY` | Keep it, or your own `openssl rand -base64 32`: SES and the email stand-in both need it. |
   | `SES_EVENTS_TOPIC_ARN` | **Delete.** Bounces arrive through SNS, which can't reach your machine. |
   | `CODE_CHECK` | Keep `1`: codes are checked. `0` accepts any text (SMS) code, as on dev; email codes are always checked (#1002). |
   | `EMAIL_LOCAL`, `SMS_LOCAL`, `PUSH_LOCAL`, `DNS_LOCAL`, `COURIERS_LOCAL`, `GITHUB_LOCAL` | Keep `1`: the local stand-ins (§6.1). Emails, texts and pushes appear in the `pnpm dev` terminal and `apps/api/.local-mail/`, couriers quote a fixed tariff on every partner's behalf, and a partner's `*.localhost` addresses verify without reaching Cloudflare, even with the `CF_*` values set. `DNS_LOCAL` also lets an import fetch the photo links a local export wrote (`http(s)://<store>.localhost/shop-api/assets/…`) from the local Worker, since the public-address check refuses `.localhost` names (ARCHITECTURE §7). Each wins over the provider's real values, and the Worker refuses to start with them anywhere but localhost. |
   | `SEED_PASSWORD` | Optional, at least 10 characters: every seeded merchant, supplier and partner user gets this password at the next seed (§5). Without it, they sign in after **Forgot password**. |
   | `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | Left commented out unless you have a Shopify app's values (and then remove `SHOPIFY_LOCAL`). Without them or `SHOPIFY_LOCAL`, Connect Shopify says it isn't set up. |
   | `SHOPIFY_LOCAL` | Keep `1` to try Connect Shopify without an app: approval comes straight back and the shop is empty, every call logged. It wins over the two values above, and the Worker refuses to start with it anywhere but localhost. |

   Keep a whole group or delete the whole group: two of the three Entra values switch nothing
   on. The example's placeholder values (`dummy…`, all-zero ids) make that feature fail, and
   the local check (§6) warns about them.
3. A value already set in your shell wins over the file. Nothing needs exporting: every script
   reads `.env.local` itself.

The three consoles need no `.env.local` under `pnpm dev`. Their build flags
(`VITE_STATE_HARNESS`, `VITE_ADMIN_URL`, and the store portal's `VITE_PLATFORM_URL`) only matter for built bundles.
Under `pnpm dev` the store portal sends a support agent back to `http://localhost:5174`; when the
portal runs on a `*.localhost` host behind Caddy (`pnpm dev:https`) it uses `https://platform.localhost`,
where the agent is signed in (#1328).

---

## 5. Set up (once, and after pulling new migrations)

```bash
pnpm setup:local
```

This runs, in order:

1. `pnpm install`;
2. the local check, in setup mode (§6): `.env.local` and the Postgres connection;
3. `migrate`: applies every migration in `apps/api/migrations` that isn't applied yet;
4. `seed`: loads the sample platform (partners, partner users, plans, stores, people, staff,
   activity). The seed replaces everything it owns on each run, so running it again gives you
   a clean sample. Then it finishes for your machine (`apps/api/scripts/seed/local.ts`):
   - each partner's addresses move from `.example` to `.localhost`, so Northstar's portal is
     `https://store.northstar.localhost`, Bazaar Cloud's `https://portal.bazaarcloud.localhost`, and
     so on (`select p.name, d.host from partner_domain d join partner p on p.id = d.partner_id where d.kind = 'portal'`);
   - with `SEED_PASSWORD` set, every active seeded person gets it.

It ends with `Seeded … partners, …`, `Moved … partner addresses to .localhost` and how seeded
people sign in. Running it again is safe.

---

## 6. Run

```bash
pnpm dev:https    # the Worker and the three apps behind https://admin.localhost, https://platform.localhost
                  # and every partner's https://store.<partner>.localhost: what you normally run
pnpm dev:https:all  # all of that plus the studio's sandbox (§6.0), store-proxy (§6.3), storefront-core and the
                    # template's next dev: everything but the mobile app, in one terminal
pnpm dev          # the same without Caddy: the consoles on localhost ports, no merchant portal
pnpm dev:api      # or one app on its own: dev:api, dev:store, dev:platform, dev:admin
```

The first `pnpm dev:https` asks for your password once, to trust Caddy's local certificate
authority. Caddy makes a certificate for each portal host on its first visit, and only for a
`.localhost` name (`scripts/local/Caddyfile`).

Before the Worker starts, `pnpm dev` runs `pnpm --filter ./apps/api check:local`
(`apps/api/scripts/local/`). The check stops with the problem and its fix when:

- `apps/api/.env.local` doesn't exist, or lacks a required line;
- a value would be refused by the Worker (e.g. a malformed Stripe key);
- a connection string isn't local, or Hyperdrive's has no password, or the two name different
  databases;
- Postgres isn't answering, isn't version 18, or lacks the database or role (the fix names the
  exact `createdb` or `createuser` command);
- a migration isn't applied;
- port 8787 is already taken, usually by another `pnpm dev`. Wrangler would quietly move to
  8788 while the consoles kept calling the old Worker on 8787.

Locally nothing fires the Worker's crons (`wrangler dev` never does), so `pnpm dev` starts it
with `--test-scheduled` and, at the start of each minute, calls `/__scheduled` for every cron in
`wrangler.jsonc` due then (`apps/api/scripts/local/dev.ts`, in UTC as on Cloudflare): the outbox
(email, exports, domain checks) and the clean-ups run as on dev (../api/README.md §5.1).

It warns and carries on when there is no sample data, or when a feature's values are partial or
still the example's placeholders. The consoles start with `--strictPort`, so a taken console
port is an error too, not a silent move to the next port.

### 6.0 The studio's sandbox

The studio runs each store's changes in a container on Cloudflare (`../storefront/AI-STUDIO.md`); here
`apps/sandbox` runs as a plain Node process instead, one working copy per store (#482):

```bash
pnpm --filter ./apps/sandbox start:local   # http://127.0.0.1:8790, with an empty environment
```

Then set `SANDBOX_LOCAL_URL=http://127.0.0.1:8790` in `apps/api/.env.local`. The Worker refuses it
anywhere but on localhost. Without it the local `StudioSession` has no sandbox and answers that the
studio is unavailable. It needs no Docker: the sandbox's own tests and the API's studio tests start it
the same way. The studio frame also needs `SHOP_DOMAIN=my-store.localhost` and a `PREVIEW_LINK_KEY`
of your own (`openssl rand -base64 32`) in `apps/api/.env.local`; without either, Open studio says it
isn't set up.

### 6.1 Where emails, texts, courier quotes and domain checks go

With `EMAIL_LOCAL`, `SMS_LOCAL`, `PUSH_LOCAL`, `DNS_LOCAL` and `COURIERS_LOCAL` (the defaults in `.env.example`), everything
runs as on dev up to the provider: the outbox, the every-minute relay, the templates in the
partner's look, the SMS route (+91 or the rest) and account (the partner's own, or Shopevy's where Admin's switch is on
and the partner chose it or has none of its own; none while the partner's SMS is off; #1017, #1543), the domain-check
job. Shopevy's own SMS and WhatsApp accounts are the stand-in's locally, and the seed (`pnpm --filter ./apps/api seed`)
turns Shopevy's SMS on for every local partner, so texts reach the stand-in as before; Shopevy's WhatsApp is off
until a partner's switch is turned on through the Admin API (`setPartnerDfMessaging`). Only the last call is local
(`apps/api/src/integrations/local/`), and an SMS or WhatsApp account, a partner's or Shopevy's, checks as *Working*
without one. With `SMS_LOCAL` every partner also has a WhatsApp number with every template, so a cart reminder
set to WhatsApp goes by it whatever the partner saved or switched on (#1504); the stand-in prints the template and its
variables:

- **Email, SMS, WhatsApp and push** print in the `pnpm dev` terminal as a block, and each is kept as a file in
  `apps/api/.local-mail/` (gitignored); a push is shown to its subject (`rider:<id>`), never the phone's token, e.g.
  ```
  ── email to lena@juniperhome.example
     from "Northstar Shops" <no-reply@northstar.…>
     You're invited to Juniper Home
  …
  Accept and set your password: https://store.northstar.localhost/accept-invite?token=…
  ──
  ```
  They arrive within a minute: the relay runs once a minute, as on dev.
- **DNS:** a `*.localhost` name answers with what its partner domain record expects, so a new
  partner's addresses go from waiting to live through the real check, and never reach Cloudflare
  for SaaS. Every other name goes to the real resolver and, with the `CF_*` values, to Cloudflare.
- **Couriers** (`COURIERS_LOCAL`): every store has a Shiprocket and an EasyPost account, which quote a fixed
  tariff within their own country (a base and a step per started 500 g), so Settings › Shipping and checkout's live
  rates work without either provider (#305). Booking a label answers a made-up tracking number (`LOCAL…`, linked at
  `track.localhost`) and a one-page PDF, and a pickup is always accepted (#311). Track one by posting a Shiprocket status
to `https://hooks.localhost/couriers/shiprocket/<store id>` with `x-api-key: local-courier-hook` and a body such as
`{"awb": "LOCAL…", "current_status": "DELIVERED", "current_timestamp": "2026-10-12 11:00:00"}`; EasyPost's events sign
with the same secret. Connecting Shiprocket in Settings › Shipping accepts any email and password and keeps them
sealed (needs `CREDENTIALS_KEK`); the password `wrong-password` is refused, to see the refusal message (#1489).
Shipping Xpress accepts any token of 16 characters or more; an order sent to it gets its `LOCAL…` tracking number when
`courier.track` next runs.
- **Google sign-in** (`GOOGLE_SIGN_IN_LOCAL`): "Continue with Google" on the portal goes to a page on the portal host
  that asks for an address and a name, then back to the callback as Google would (#1046). The partner still needs a
  Google client saved on Integrations (any `….apps.googleusercontent.com` and secret do), since the button shows only
  while one is on.
- **The designer's model** (`AI_LOCAL`): every studio request answers "nothing changed" without calling a provider
  (#318), so the studio's chat, metering and gate run end to end; set `AI_PROVIDER_KEY` instead to use a real model.
- **The AI's own photos** (on unless `AI_PHOTOS=0`, #1244): the designer searches and adds photos itself from the sources `AI_PHOTO_SOURCES` names (unset is Openverse and Wikimedia Commons, which need no key; `pexels`, `pixabay` and `unsplash` may be named, each with its key); set `AI_PHOTOS=0` to keep the picker human-only.
- **GitHub** (`GITHUB_LOCAL`): store repos are made in an in-memory GitHub that the App's real client talks to (#316), so
  a store's first template choice runs the whole `create-storefront` Workflow without the App. The repos last until
  `pnpm dev` restarts. The templates come from the local `storefront-sites-local` bucket (bound with `storefront-assets-local` and
  `storefront-drafts-local`, storefront LIVE-SHOP.md §2), which stays empty until the release
  uploads them (storefront ARCHITECTURE §2.3, #486). Nothing runs a workflow, and a push's publish (#968) fails as
  `no_source`, since the stand-in's repos aren't on github.com. Run `pnpm --filter ./apps/api seed:templates` (§6.3; add `--remote` to write the bucket named by `STOREFRONT_SITES_BUCKET` over R2's S3 API with the `R2_STOREFRONT_*` keys, as for dev, #730; `--released` names the newest `core_release` row in `DATABASE_URL`, or with `--core` requires that version's row (what prod's workflow uses); `--core <version>` names the core, defaulting to `packages/storefront-core`'s), or the run
  stops at its first step and undoes itself.
  A store build's calls on `https://hooks.localhost/builds/*` (#517) take tokens from a local OIDC issuer whose key
  lives as long as the Worker, and answer with credentials and links that name nothing real: no runner reaches this
  machine, so the integration tests are what drive them (`apps/api/tests/build-uploads.test.ts`). A publish's post-deploy
  checks (#484) read the switched build's pages from the bucket as the edge Worker would serve them, and skip the Shop
  API checks, since no store build runs here and a store's own address answers 404 (§6.3).

Check that it's up:

```bash
curl -H "host: admin.localhost" -H "cf-connecting-ip: 127.0.0.1" http://localhost:8787/api/health
# {"ok":true,"area":"admin","db":"ok","dbLatencyMs":3,"version":"…"}
```

`/api/health` is per API host; a request without `cf-connecting-ip` gets 400 by design.
`dbLatencyMs` is how long the database check took, and is present only when `db` is `"ok"`.

### 6.2 Run the mobile app

The merchant mobile app (`apps/ui/mobile-app/merchant`) isn't part of `pnpm dev` or `pnpm dev:https`:
it starts on its own, after `pnpm install`.

```bash
cp apps/ui/mobile-app/merchant/.env.example apps/ui/mobile-app/merchant/.env.local   # once; holds PARTNER_KEY=dev
pnpm dev:mobile                                                                      # Expo's dev server (Metro)
```

`PARTNER_KEY` picks `partners/<PARTNER_KEY>.env`, and `app.config.ts` stops with the variable named
when that file is missing, or a value in it is missing or malformed
([mobile-app/merchant/CONFIGURATION.md](../mobile-app/merchant/CONFIGURATION.md) §2). Then open it
on one of these, from Expo's terminal:

| On | How |
|---|---|
| **Android emulator** | Install Android Studio and make a virtual device, start it, then press `a` (or `pnpm --filter @dripfunnel/mobile-merchant android`) |
| **iOS simulator** | Mac only: Xcode and its simulator, then press `i` |
| **A real phone with Expo Go** | Install Expo Go from the store, put the phone on the same network, and scan the QR code |
| **A real phone with a development build** | `pnpm --filter @dripfunnel/mobile-merchant exec eas build --profile dev` (needs an Expo account; the first run asks to link the project), install the build, then open it from the QR code |

The `dev` partner points the app at `https://store-dev.shopevy.com/api/`, the one exception to
using only a local database (AGENTS.md "Working with the user" rule 3). At start the app asks that
host for the partner's look (the public `brand` query). When the call fails, the app starts in the
last look it saved, or Shopevy's defaults the first time.

**The Hermes check.** In a development build or Expo Go, open `/hermes-check` (on an Android emulator:
`adb shell am start -a android.intent.action.VIEW -d "exp://localhost:8081/--/hermes-check"`, after
`adb reverse tcp:8081 tcp:8081`). It runs the format inputs on that phone and prints a `HERMES_CHECK` report
to the log (`adb logcat -s ReactNativeJS`); what it found is in
[REACT-NATIVE.md](../mobile-app/merchant/REACT-NATIVE.md) §6.1. Restart `pnpm dev:mobile` after a package is
installed, or Metro answers 500 for the new module.

---

### 6.3 Previews and store hosts

`pnpm dev:https` sends every other `.localhost` host to the merchant portal. To see the studio's preview pane, **Open
preview** and a store's own address (`{slug}.my-store.localhost`), also run `pnpm dev:proxy` in another terminal
(with `pnpm dev` already running): `store-proxy` on port 8788, which Caddy sends `*.my-store.localhost` to. It reads the API Worker's local bucket and calls its `StorefrontEdge`.

1. `cp store-proxy/.env.example store-proxy/.env.local` and put `openssl rand -base64 32` after `PREVIEW_SESSION_KEY=`.
2. `SHOP_DOMAIN=my-store.localhost` in `apps/api/.env.local` (§4), as for the studio.
3. `pnpm --filter ./apps/api seed:templates` once, so a store can pick a template.

A store that was never published answers 404 on its own address; no build runs here. To see a store's address working,
run `pnpm --filter ./apps/api seed:live-shop <store code or id>` (#723): it writes a one-page stand-in build into the local
sites bucket, records it as the store's live build and prints the address. Running it again replaces the stand-in; other
stores are untouched. The proxy caches the host lookup for up to a minute, so the address may still answer 404 for that
long.
`seed:live-shop <store> --draft` (#726) copies the studio's current preview instead, so the address shows the design the
studio made. The preview is one page drawn in the browser, so every address of the copy falls back to it, as on the preview. In order:

1. Start everything, each in its own terminal: `pnpm dev` (or `pnpm dev:api`), `pnpm dev:https`, `pnpm dev:proxy`, and the
   sandbox, `pnpm --filter ./apps/sandbox start:local` (§6.0), with `SANDBOX_LOCAL_URL` set in `apps/api/.env.local`.
2. Open the store's studio in the merchant portal and make a change (Edit text needs no model key), so a draft preview
   exists. A store without one is refused.
3. Run `pnpm --filter ./apps/api seed:live-shop <store code or id> --draft`. It prints the address.
4. Open the address and hard-reload (Cmd+Shift+R): the browser keeps the previous build's page, and the proxy caches the
   host lookup for up to a minute.

A preview imports core's runtime (`assets/core/*`), which is not in its folder; the command fetches those files from the
store's slot in the sandbox. So open the studio again after any sandbox restart: it answers `NOT_LOADED` until you do,
and the command refuses, naming the file it could not get.

Nothing is built: the copy is the preview's own files plus those runtime files, so the page keeps the preview's "not your
live shop" banner. It writes no version, so the Storefront tab still says "Not published yet". A file the copy lacks
answers 404.

A preview shows files the studio wrote, so open the studio first, then the preview.

## 7. Sign in

### 7.1 With a local session (staff and partner users, no Microsoft account needed)

1. Pick a seeded user:
   - **Staff** (admin console): `arjun@softobotics.example` (super admin),
     `priya@softobotics.example` (partner manager), `neha@softobotics.example` (support),
     `dev@softobotics.example` (read-only).
   - **Partner users** (partner console): `maya@northstar.example` (owner),
     `diego@northstar.example` (admin), `alex@northstar.example` (finance),
     `ravi@dripfunnel.example` (owner of the house partner).
2. Print a session cookie:
   ```bash
   pnpm --filter ./apps/api session arjun@softobotics.example             # admin console
   pnpm --filter ./apps/api session --partner maya@northstar.example      # partner console
   ```
   It refuses any database that isn't on your machine.
3. Open the console in Chrome (`http://localhost:5175` or `http://localhost:5174`), open
   DevTools › Console and run:
   ```js
   document.cookie = "<the printed line>; path=/; secure"
   ```
4. Reload.

Partner users can also sign in for real at `https://platform.localhost` with `SEED_PASSWORD`.

### 7.2 With real Microsoft sign-in (staff)

Microsoft sends the browser back to `https://admin.localhost/api/auth/callback`, so the admin
console has to be served there over HTTPS.

1. Ask whoever administers the Entra registration to add the redirect URI
   `https://admin.localhost/api/auth/callback` (THIRD-PARTY-ACCESS.md §2.5), and to give you the
   tenant id, client id and a client secret.
2. Put the three `ENTRA_*` values in `apps/api/.env.local`.
3. Link your Microsoft account to a seeded staff member. Sign-in matches staff by the
   account's **Object ID** (`staff_user.sso_subject`), not by email. Normally accepting a staff
   invitation links them, but no invitation email is sent yet (#274). Find your Object ID in
   the Entra admin center › Users › you, then, against your **local** database only:
   ```bash
   psql -p 5432 -d dripfunnel -c "update staff_user set sso_subject = '<your Object ID>' where email = 'arjun@softobotics.example'"
   ```
   You then sign in as that member, with that member's role. A reseed undoes the link.
4. `brew install caddy`, once.
5. Run `pnpm dev:https`. The first run asks for your password once, to trust Caddy's local
   certificate authority.
6. Open `https://admin.localhost` and sign in.

If `pnpm dev:https` stops, it says why: Caddy is missing, port 443 or 2019 is taken (often
another `pnpm dev:https`), or the certificate isn't trusted yet.

### 7.3 A merchant portal, as a seeded merchant

Every seeded partner is Live with its portal on `.localhost` (§5); its stores' people sign in
there, exactly as on dev. Nothing here is a shortcut.

1. Run `pnpm dev:https`.
2. Pick a store's owner (or manager, staff or supplier) and its partner's portal:
   ```sql
   select u.email, m.role_key, s.name as store, d.host as portal
   from membership m join "user" u on u.id = m.user_id join store s on s.id = m.store_id
   join partner_domain d on d.partner_id = s.partner_id and d.kind = 'portal'
   where m.status = 'active' and u.status = 'active' order by d.host, s.name limit 20;
   ```
   For example `jenna@harborcoffee.example`, owner of Harbor Coffee Co., on
   `https://store.northstar.localhost`.
3. Open the portal and sign in with `SEED_PASSWORD`; without one, use **Forgot password** and
   take the link from the terminal (§6.1).
4. The first sign-in asks for 2-factor, as on dev: an authenticator app, or a text whose code
   appears in the terminal.
5. A person in stores of more than one partner sees, on each partner's portal, only that
   partner's stores.

### 7.4 Add a new partner

The real onboarding (SAAS.md §3.2), through the consoles. What each step writes is under it; check
it with the query.

1. **The partner signs up**, at `https://platform.localhost/sign-up`: company `Acme Commerce`,
   your name, email `asha@acme.example`, a country. Or **staff create it**: at
   `https://admin.localhost` (a Partner manager or Super admin, §7.1), Partners › **Create
   partner**: name, country, Owner name and email, **Send invitation now**.
   *Writes* `partner` (Draft), its `company` setup item, a `partner_user` invited as Owner, a
   `partner_invitation`, and the invitation email in `outbox` (a sign-up writes them a minute
   later, from its `partner_signup.request` row).
   ```sql
   select p.state, u.email, u.status from partner p join partner_user u on u.partner_id = p.id where p.name = 'Acme Commerce';
   ```
2. **The Owner accepts.** The email appears in the terminal within a minute (§6.1): open its
   `https://platform.localhost/accept-invite?token=…` link, choose a password, and turn on
   2-factor if the console asks.
   *Writes* the `partner_user` (active, with its password) and the invitation as accepted.
3. **The Owner works through setup** in the partner console's checklist:
   - **Domains** (`/domains`): portal `store.acme.localhost` and
     email sender `mail.acme.localhost`. There is no shops or preview address: stores answer on
     `{slug}.my-store.localhost` (storefront PREVIEW.md). On dev these are the
     partner's real domains; locally any `<name>.<partner>.localhost` works, as long as it isn't
     a bare `<partner>.localhost` (a portal on a bare domain is refused, as on dev).
     *Writes* two `partner_domain` rows (waiting) and their `partner_domain_record` rows, and a
     `domain.recheck` per address in `outbox`. Within a minute the domain check turns each live
     (§6.1):
     ```sql
     select d.kind, d.host, d.status from partner_domain d join partner p on p.id = d.partner_id where p.name = 'Acme Commerce';
     ```
   - **Plans** (`/plans`): at least one plan with a price, made Live. Its limits must be within
     what Shopevy's contract allows Acme (a new partner keeps "Powered by").
     *Writes* `plan`, `plan_version`, `plan_price`, `plan_entitlement`.
   - **Branding** (`/branding`): product name, colours that pass the contrast check, font,
     support email, and the terms and privacy links (the legal pages).
     *Writes* `partner_branding` and the `branding` and `legal` setup items.
   ```sql
   select item, status from partner_setup_item i join partner p on p.id = i.partner_id where p.name = 'Acme Commerce' order by item;
   ```
   The `plan` row there is not the checklist's plan item: the checklist reads that item from the
   plans themselves (done while a Live plan has a monthly price), so check it in the console, or with
   ```sql
   select pl.name, pl.status from plan pl join partner p on p.id = pl.partner_id where p.name = 'Acme Commerce';
   ```
4. **Go live**, in the partner console. The go-live checks run first: portal host live, email
   domain live, a priced plan, legal pages. *Writes* `partner.state = 'live'`, the
   `partner.went_live` entry, and the staff email in `outbox`; merchant sign-up opens on
   `https://store.acme.localhost`.

### 7.5 Add a store to a partner

For any Live partner: a seeded one (Northstar's owner `maya@northstar.example`, with
`SEED_PASSWORD`) or one added in §7.4.

1. **The partner creates the store.** At `https://platform.localhost`, Stores › **Create store**:
   store name (`Juniper Home`), country, plan, the owner's name and email
   (`lena@juniperhome.example`), trial days.
   *Writes* `store`, `store_subscription`, the `provision-store` `job`, the owner's `invitation`
   and its email in `outbox`.
   ```sql
   select s.name, s.status, j.state, j.step from store s left join job j on j.store_id = s.id where s.name = 'Juniper Home';
   ```
   Provisioning runs as jobs, as on dev; the store's page in the partner console follows it.
2. **The owner accepts.** The invitation appears in the terminal in the partner's look: open its
   `https://store.northstar.localhost/accept-invite?token=…` link, set a password, and turn on
   2-factor (a text code appears in the terminal).
   *Writes* the owner's `user` (active) and their `membership` (owner, active).
3. **The owner signs in** at the partner's portal; the store is in the store switcher. Repeat 1–2
   with the same email for a second store; on another partner's portal, they see only that
   partner's stores.
   ```sql
   select u.email, s.name, m.role_key, m.status from membership m join "user" u on u.id = m.user_id join store s on s.id = m.store_id where u.email = 'lena@juniperhome.example';
   ```

Once the partner is Live, a merchant can also sign up on their own at
`https://store.<partner>.localhost/sign-up`, with the codes from the terminal.

---

## 8. Optional: Stripe in test mode

1. Put a **test-mode** restricted key (`rk_test_…`) in `STRIPE_SECRET_KEY`
   (THIRD-PARTY-ACCESS.md §8 says which permissions it needs).
2. Install the Stripe CLI (`brew install stripe/stripe-cli/stripe`) and run `stripe login`.
3. Forward events to the local hooks API. The Worker picks the API by hostname, so the hooks
   host has to be sent as a header:
   ```bash
   stripe listen --forward-to localhost:8787/stripe --headers "Host: hooks.localhost"
   ```
4. Copy the `whsec_…` it prints into `STRIPE_WEBHOOK_SECRET` and restart `pnpm dev`.
5. For the console's payout account and card fields (#278) and card checkout (#309), also the test-mode `pk_test_…` in `STRIPE_PUBLISHABLE_KEY`, and for
   Connect Stripe the test-mode `ca_…` in `STRIPE_CONNECT_CLIENT_ID`, with
   `https://hooks.localhost/stripe/connect/callback` added to the Connect redirects (the Worker
   names the hooks host over https, so run `pnpm dev:https`).

---

### 8.1 Optional: real email through SES

1. Ask for the SES sandbox credentials (region, access key id and secret) and put them in
   `SES_REGION`, `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY`, and your own `EMAIL_SUPPRESSION_KEY`
   (`openssl rand -base64 32`). Remove `EMAIL_LOCAL`: asked for, the stand-in wins.
2. `SES_SENDER_DOMAIN`: a domain verified in that SES account (SES › Identities). Emails come from
   `no-reply@<it>` and, for a partner's merchants, `no-reply@<partner label>.<it>`.
3. In the sandbox, SES delivers only to **verified recipients**: add your own address under SES ›
   Identities › *Create identity* › Email address and click the link it sends.
4. Restart `pnpm dev`. The outbox job runs every minute: invite yourself from the admin
   console's Staff page and the email arrives within a minute. A refusal is logged in the
   terminal as `email_refused` with SES's reason, e.g. `MessageRejected` for an unverified
   recipient; a partner's own Email sender address SES refuses is logged as `email_sender_refused`
   first, and the email is resent from the fallback (SAAS §3.6).

## 9. Before you say a change works

```bash
pnpm turbo run build typecheck lint test
```

The API tests use the same local Postgres as `DATABASE_URL`.

---

## 10. When something goes wrong

| Symptom | Fix |
|---|---|
| The check says Postgres isn't answering | `brew services restart postgresql@18` (it can die silently), then check the port in `.env.local`. |
| The check says migrations aren't applied | `pnpm setup:local`, or just `pnpm --filter ./apps/api migrate`. |
| You want a clean sample again | `pnpm --filter ./apps/api seed`. |
| You want a completely empty start | `dropdb dripfunnel && createdb -O dripfunnel_dev dripfunnel` (with your port), then `pnpm setup:local`. |
| A console shows you as signed out after the Worker restarted | Sessions live in the database and survive restarts. A reseed replaces the seeded users, so make a new session (§7.1). |
| Sign-in page says sign-in is unavailable | The `ENTRA_*` values aren't set: use §7.1, or §7.2. |
| `/api/health` answers 400 | Add `-H "cf-connecting-ip: 127.0.0.1"`. |
| A merchant portal's page loads but every call answers 404 | No partner holds that host as a live portal: `select host, status from partner_domain where kind = 'portal'`. Reseed (§5), or wait a minute for a new partner's domain check (§6.1). |
| `https://store.<partner>.localhost` won't open | Run `pnpm dev:https`, not `pnpm dev`. The name must end in `.localhost`, and Chrome may need a moment for the first certificate. |
| A new partner's domain stays waiting | `DNS_LOCAL=1` in `.env.local`, the host ends in `.localhost`, and the relay has run (once a minute). |
| No email, text or push appears | Wait a minute (the relay runs once a minute), and check `EMAIL_LOCAL` / `SMS_LOCAL` / `PUSH_LOCAL` are `1`. The files are in `apps/api/.local-mail/`. |
| A seeded merchant's password is refused | `SEED_PASSWORD` is read at seed time: set it, then reseed (§5). |
