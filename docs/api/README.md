# docs/api: the API Worker (`apps/api`)

The guide to `apps/api`: what each API is for, who may call it, how the code is laid out,
and how to add to it. Read [../ARCHITECTURE.md](../ARCHITECTURE.md) and
[../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md) first; they win wherever this folder
disagrees.

**Status: skeleton.** The router, the five GraphQL endpoints (one `health` field each; the Delivery API, the fifth, since #839, DELIVERY.md), the
layer rules and a local Postgres with a migration runner and a `/health` DB check exist and
pass every gate. There is no engine or feature code yet.

Last updated: 2026-12-29 (#2157: the agent surface, `apis/mcp`, §2, §3). Before: 2026-12-23 (#2107: the dev database on dbpg01, migrated through its tunnel, §7). Before: 2026-12-21 (#2107: dev moved to `shopevy.com`, its hosts `*-dev`). Before: 2026-11-18 (#1590: a Shop API cart or checkout call reads in one scoped transaction, §7). Before: 2026-11-17 (#1543: texts wait without `CREDENTIALS_KEK` or `SMS_LOCAL`, Shopevy's SMS values gone, §5). Before: 2026-11-17 (#1542: a partner's own SMS account sends without Shopevy's values, §5). Before: 2026-11-16 (#1017: texts wait without Shopevy's SMS values, §5). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`, its hosts without `dev-`). Before: 2026-11-09 (#1367: the nightly cart purge keeps a cart holding a shopper's upload, §5.1). Before: 2026-11-05 (#1301: sweeps handed to the placed fetch handler, §5). Before: 2026-11-05 (#1300: a deliverer's own timeout; rows one at a time again, §5). Before: 2026-11-05 (#1267: the relay wakes itself when a sweep runs out of budget, and a deliverer may take rows concurrently, §5). Before: 2026-11-01 (#1124: system scope in one statement, each console's session check in one query, §7). Before: 2026-11-01 (#1086: the production database on PlanetScale, §7). Before: 2026-10-31 (#1071: the dev database on PlanetScale, §7). Before: 2026-10-31 (#1061: `withScope` sets the role with the settings, in one statement, §7). Before: 2026-10-26 (#842: dispatch, offer rounds and positions; the every-minute group and the relay's budget, §5.1). Before: 2026-10-26 (#840: pushes wait without `EXPO_PUSH_TOKEN`, §5). Before: 2026-10-23 (#839: the Delivery API built, `src/apis/delivery`, §1–§3). Before: 2026-10-22 (the Delivery API, its caller and folder, proposed: DELIVERY.md, §1–§3). Before: 2026-10-12 (#639: `dbLatencyMs` in the `/health` answer). Before: 2026-10-11 (#317: the storefront clean-up in the daily cron). Before: 2026-10-08 (#470: the sandbox Durable Objects; no GitHub webhook).

| Document | Covers |
|---|---|
| This guide | The APIs, callers, code layout, layers, how to add code, testing |
| [PLATFORM-PROMPT.md](PLATFORM-PROMPT.md) | The engine specification: what carries over, what we now own, tenancy, commerce modules, public APIs, jobs, testing, open questions |
| [ACCESS.md](ACCESS.md) | Identity, sessions, roles and permissions for every portal, invitations, vendors, support access, the authorization checks |
| [DATA-MODEL.md](DATA-MODEL.md) | Tables: the tenancy tree and table scopes, every identity pool, roles and supplier teams, row-level security policies (commerce tables added per module) |
| [LOGGING.md](LOGGING.md) | The activity (audit) log at every level: what is recorded, the entry, who sees what, search by person, retention; and technical logs |
| [SAAS.md](SAAS.md) | The platform layer: partners, merchant accounts, provisioning, plans and entitlements, billing, domains, publishing, fleet, metrics |
| [DELIVERY.md](DELIVERY.md) | Own delivery: the Shipping method, dispatch, riders, the Delivery API, tracking *(proposed)* |

---

## 1. What `apps/api` is

**One Cloudflare Worker** holds all server code: the commerce engine, the platform (SaaS)
layer, five GraphQL APIs (the Delivery API since #839, DELIVERY.md), inbound webhooks, and background work on Queues, Workflows and
Cron. The SPAs and storefronts are clients of it; none of them contains business logic.

It follows the usual headless-commerce shape (an engine exposing a Shop API and an admin-side
API) but is multi-tenant, vendor-aware and white-label from the first line
(PLATFORM-PROMPT §5.10).

---

## 2. The APIs

The router picks the API **by hostname first**, then path. Every API answers 404 on hosts it
doesn't belong to, and a test proves it (`src/router.test.ts`, `src/index.test.ts`).

| API | Served at | Schema | Client | Who calls it | Scope of every operation |
|---|---|---|---|---|---|
| **Admin API** (`src/apis/admin`) | `admin.shopevy.com/api` | `schema/admin.graphql` | `apps/ui/admin` | Shopevy staff (company SSO + 2FA) | The whole platform: every partner, every merchant account. Staff role decides what is allowed |
| **Platform API** (`src/apis/platform`) | `platform.shopevy.com/api` | `schema/platform.graphql` | `apps/ui/platform` | Partner users | **The caller's own partner only**, and its merchants at account level |
| **Store API** (`src/apis/store`) | `/api` on each partner's portal host | `schema/store.graphql` | `apps/ui/store`, integrations (API keys), installed apps | Merchants, their staff, vendors; API keys; apps; support sessions (read-only) | **The acting store**, and for vendors their own `seller_id` |
| **Shop API** (`src/apis/shop`) | `/shop-api` on each storefront host | `schema/shop.graphql` | `@shopevy/storefront-core`, merchants' own storefronts, the store's shop app | Shoppers (public store key + optional customer session) | One store, public data only |
| **Delivery API** (`src/apis/delivery`, #839) | `/delivery-api` on `{slug}.<SHOP_DOMAIN>` only ([DELIVERY.md](DELIVERY.md) §4) | `schema/delivery.graphql` | The store's delivery app | The store's riders (bearer session from a mobile code) | One store, the rider's own offers and deliveries |
| **Agent surface** (`src/apis/mcp`, `src/apis/shop/feeds.ts`, #2157) | `/mcp`, `/mcp/account`, `/oauth/*`, `/.well-known/oauth-*`, `/.well-known/ucp`, `/ucp/mcp`, `/feeds/google.xml` and `/feeds/products.json` on each storefront host ([AGENTS.md](AGENTS.md)) | none (JSON-RPC, JSON, XML); its tools run the Shop API | AI agents, product feeds | An agent as a guest, or for one customer by OAuth, read-only | One store, as the Shop API |
| **Cross-store comparison** (`src/apis/mcp/crossStore.ts`, #2157) | `<SHOP_DOMAIN>/mcp` ([AGENTS.md](AGENTS.md) §6) | none (JSON-RPC) | AI agents | Anyone, read-only | Public offers of stores that opted in |
| Webhooks (`src/hooks`) | `hooks.shopevy.com` (and `OLD_HOOKS_HOST`, #2140) | none | Stripe, Razorpay, Shiprocket, SES, GitHub | Providers (signature verified) | Per provider event |
| Build calls (`src/apis/builds.ts`) | `hooks.shopevy.com/builds/*` | none (JSON) | A store repo's locked workflow | A GitHub Actions run (its OIDC token, storefront/LIVE-SHOP.md §9) | The one build its token and build id name (#517) |

### 2.1 What belongs in which API

| Put it in | When the operation… | Examples |
|---|---|---|
| **Admin API** | spans partners, or is Shopevy's decision | Approve or pause a partner; every store across partners; staff and staff roles; fleet rollouts; platform settings and ceilings; integration health; platform-wide activity log; partner (wholesale) billing as the biller |
| **Platform API** | is a partner managing itself or its merchants' accounts | Its branding, domains, email sender; its plans, prices and entitlements (within platform ceilings); its merchants' accounts, plans, trials, suspend and restore; its billing with Shopevy as the payer; its team; start a support session |
| **Store API** | happens inside one store | Catalogue, stock, orders, customers, offers, storefront, settings, people and vendors, the store's own subscription |
| **Shop API** | a shopper or storefront needs it | Catalogue, search, cart, checkout, customer account, store content |
| **Delivery API** | a rider needs it | Sign-in, profile, online and position, offers, carrying a delivery |

- **Never share a schema type between the Admin API and the Platform API** just because the
  data looks alike. Both call the same `saas/` services; the Platform API resolver always
  passes the caller's partner as the scope, the Admin API resolver passes the staff member's
  chosen target. Separate schemas are what stop a partner reaching a staff-only field.
- **Nothing above a store goes in the Store API**: partners, plans, billing between
  Shopevy and partners, provisioning, staff (PLATFORM-PROMPT §5.5).
- **Nothing a shopper shouldn't see goes in the Shop API**, and no Shop API field returns a
  Store API type (PLATFORM-PROMPT §5.9).
- **Support access** is started from the Admin API (staff) or the Platform API (partner
  support) and then reads the merchant's store through the Store API as a read-only support
  caller (ACCESS.md §8). How the session reaches the partner's portal host is *(decide)*.

### 2.2 Callers

Every request resolves to one caller, and every caller resolves to one context before any
resolver runs. The full model is in [ACCESS.md](ACCESS.md) §3.

| Caller | API | Resolves to |
|---|---|---|
| Staff member | Admin | `StaffContext` (staff id, staff role) |
| Partner user | Platform | `PartnerContext` (user id, partner id, partner role) |
| Person in the portal | Store | `TenantContext` (acting store, `SellerScope`, permissions) from the session's membership set |
| Support session | Store | `TenantContext` with read-only permissions, the real actor recorded |
| API key | Store | `TenantContext` bound to its store (and seller, if vendor-bound), its scopes |
| Installed app | Store | `TenantContext` from its per-store grant and approved scopes |
| Shopper | Shop | Store from the public key or hostname, plus an optional customer session |
| Rider *(proposed)* | Delivery | `TenantContext` for the host's store with the rider caller and the fixed rider set (ACCESS.md §3) |

A caller never borrows another's power: an API key can't exceed its creator's role, and a
vendor's key never sees outside its `seller_id`.

---

## 3. Code layout

```
apps/api/
  src/
    index.ts                the Worker: fetch, queue, scheduled; exports the Workflow classes
    router.ts               hostname + path -> entry point; 404 anywhere else (../ARCHITECTURE.md §2)
    core/                   money, ids, errors (DfError), results, pagination, time, config
                            (env -> zod), logger and metrics, i18n and Intl formatting
    db/
      schema/               one file per area: saas.ts, auth.ts, catalog.ts, inventory.ts,
                            orders.ts, promotions.ts, outbox.ts, jobs.ts, ...
      scoped/               the scoped query layer every tenant read and write goes through
      rls/                  row-level security policies
      client.ts             Hyperdrive connection factory
    auth/                   users, password hashing, Google sign-in, verification codes,
                            sessions, memberships, roles, API keys, app grants, partner users,
                            staff identity, and resolving every caller into its context
    engine/
      index.ts              createEngine({ bindings, config })
      kernel/               event-bus/, jobs/, operations/, strategies/, custom-fields/
      modules/              one folder per area, each: index.ts, service.ts, events.ts, operations/
        catalog/  inventory/  pricing/  tax/  promotions/  cart/  orders/  payments/
        shipping/  customers/  search/  imports/  assets/
    integrations/
      payments/             stripe/, razorpay/, cashfree/
      couriers/             shiprocket/
      storage-r2/  search-postgres/  email-ses/  cloudflare/  github/
      sandbox/              the Durable Objects that hold Cloudflare Containers (StudioSession,
                            StorefrontBuild): the only code that talks to apps/sandbox
                            (storefront ARCHITECTURE §6.1)
    saas/                   partners, merchants' accounts, plans and entitlements ("Publish now"
                            allowances, publish schedule), billing, provisioning, domains,
                            storefront publishing, support access, activity/ (the activity log), ai-designer/
    apis/
      graphql/              Workers-compatible GraphQL server (Yoga + Pothos), scope.ts
                            (per-resolver API, permission and scope declaration)
      admin/                Admin API, for Shopevy staff
      platform/             Platform API, for partners
      store/                Store API: schema and resolvers per engine module
      shop/                 Shop API: catalog, cart, checkout, account, content
      delivery/             Delivery API: riders' sign-in and profile (#839); offers, deliveries (DELIVERY.md §4)
      mcp/                  the agent surface: MCP servers, OAuth for agents, UCP, cross-store comparison (AGENTS.md)
    hooks/                  one file per provider: stripe.ts, razorpay.ts, shiprocket.ts, ses.ts
    jobs/
      queues/               outbox-relay.ts, email.ts, search-index.ts, cache-purge.ts, import.ts
      workflows/            provision-store.ts, create-storefront.ts, publish-storefront.ts,
                            render-page.ts, core-upgrade.ts
      cron.ts               automatic publish, cleanups
  schema/                   generated and committed: admin, platform, store, shop, delivery .graphql
  migrations/               the single migration history: 0001_init.sql, ...
  tests/
    support/                local Postgres per run, Workers test pool, factories, isolation
                            matrix helpers, fake payment and courier providers, clock control
    ...                     integration tests (unit tests sit beside the code)
  scripts/                  Node-only tooling (print-schema.ts), with its own tsconfig
  wrangler.jsonc            routes, bindings, vars (ADMIN_HOST, PLATFORM_HOST, HOOKS_HOST), queues, crons, workflows
  package.json              "imports": #core/*, #db/*, ... (one alias per folder)
```

Folders with only a `.gitkeep` today are placeholders for the tree above.

**Inside each API folder** (`apis/<api>/`), as it grows:

```
apis/store/
  schema.ts                 builds the API's schema from its area files; exported as storeSchema
  catalog.ts, orders.ts...  one file per engine module: types, queries, mutations
  context.ts                caller -> context resolution for this API (calls auth/)
```

A resolver is thin: validate input (zod), call one engine or `saas/` service with the
context, map the result. No SQL, no business rules, no provider calls in `apis/`.

---

## 4. Layers

```
6 entry points   apis/  hooks/  jobs/        (plus index.ts, router.ts)
5 saas           saas/
4 integrations   integrations/
3 engine         engine/
2 data/identity  db/  auth/
1 core           core/
```

- A folder imports only from its own layer or lower. `index.ts` and `router.ts` may import
  anything. Enforced by `eslint.config.js` (`apiLayers`).
- Cross-layer imports use the `#layer/...` aliases (`#core/config`); relative paths only
  inside a layer.
- Only `db/` touches tables, and tenant data only through `db/scoped/`.
- Integrations depend on the engine's interfaces (`definePaymentHandler`, …); the engine
  never imports an integration. The Worker registers them in `createEngine`.
- Each module is imported through its `index.ts`; no deep imports into another module.
- No cycles.

**Where does my change go?** In the lowest layer it belongs to:

| The change is… | Layer |
|---|---|
| A value type, error code, formatter, config field | `core/` |
| A table, index, query, RLS policy | `db/` (+ a migration) |
| Who someone is, sessions, roles, keys, caller resolution | `auth/` |
| A commerce rule (price, tax, stock, offer, order state) | `engine/modules/<module>` |
| A provider adapter (Stripe, Shiprocket, SES, GitHub, Cloudflare) | `integrations/` |
| Partners, plans, billing, provisioning, domains, publishing, support, audit | `saas/` |
| Exposing any of the above to a client | `apis/<api>/` |
| Receiving a provider callback | `hooks/` |
| Work that is slow, multi-step or scheduled | `jobs/` |

---

## 5. How a request flows

```
request ─▶ router.ts (host, path) ─▶ apis/<api> Yoga server
        ─▶ context: session / key / grant / staff ─▶ auth/ resolves the caller's context
        ─▶ resolver: declared API + permission + scope checked (apis/graphql/scope.ts)
        ─▶ engine or saas service (pure rules, events)
        ─▶ db/scoped with the context (store_id, seller_id applied; RLS as backstop)
        ─▶ outbox rows in the same transaction for any side effect
```

Side effects (emails, webhooks, search indexing, cache purges, builds) are never done in the
request. They are outbox rows, delivered by `jobs/queues/outbox-relay.ts` after commit: a mutating request that succeeds (2xx) sends one wake message to the `OUTBOX_WAKE` queue, and a batch of wakes runs one sweep. Rows written after the response (in `waitUntil`) and sweeps that fail are picked up by the every-minute cron, which stays as the backstop (no binding, no wake). A sweep that stops on its time budget (rather than for want of rows) sends one wake itself, which may find nothing due, so a long run (an import's chunks) doesn't wait for the cron. Rows are delivered one at a time; a deliverer whose work outlasts the relay's 10 s per delivery sets its own `timeoutMs` (an import's chunks: #1300). Queue and cron handlers ignore the Worker's placement (they ran in Dallas and London on #1301's spike, the database is in Mumbai), so with `SELF` bound and `RELAY_KEY` set they hand each sweep to the Worker's own fetch handler at `/__relay`, which runs placed next to the database; that path answers 404 on every host without the key. Every successful write costs one Queues operation, whether or not it queued a row. A kind
with no deliverer registered (email without SES values, texts without `CREDENTIALS_KEK` or `SMS_LOCAL`, #1017, #1542, #1543, pushes without `EXPO_PUSH_TOKEN`) waits unclaimed. A
deliverer that will never deliver a row throws `GiveUp` with a reason, and the row is given up, not delivered. One whose row can't go yet for a reason outside it (a partner with no live portal host) throws `NotYet`: the row is tried again later and the attempt isn't counted.

### 5.1 Schedules

Cron is the clock (../ARCHITECTURE.md §4). `wrangler.jsonc` lists four crons, one per cadence (#477). For the
expression that fired, `scheduled()` runs that expression's group in `cronGroups` (`src/index.ts`); one with no group
logs `cron_unknown` and runs nothing. Each job catches and logs its own failure, so one that fails never stops the
rest of its group. Cloudflare gives a cron 30 s of CPU when it runs more often than hourly, and 15 minutes when it
runs hourly or less often.

| Cron | Jobs |
|---|---|
| `* * * * *` | the dispatch sweep (searching deliveries past their offer time to `unassigned`, stale rider positions deleted and those riders offline; api/DELIVERY.md §3), expired SMS, due core rollouts advanced, then the outbox relay (the backstop for any wake that never arrived), then due posts published |
| `*/5 * * * *` | due domain checks, stuck exports and imports failed, unpaid orders released, ended trials, overdue stores suspended, abandoned carts marked, due cart reminders and wishlist reminders queued |
| `0 * * * *` | exchange-rate refresh, every store's best-seller ranking (`product_rank`, DATA-MODEL §7.3), expired exports and imports deleted with stale and abandoned Shopify connections, shopper sign-in codes and sessions purged, unfinished sign-ups purged |
| `0 3 * * *` (UTC) | expired carts purged (one holding a shopper's upload is kept, so its files stay reachable; DATA-MODEL §7.6), webhook delivery log past a month purged, the storefront buckets cleaned (old builds, preview folders a publish made old, stores closed 90 days; storefront LIVE-SHOP.md §4 step 11, #317), the real-user vitals regression rule (storefront ARCHITECTURE §9, #484) |

A purge that deletes a batch of 500 at a time repeats its batch until one comes back short, up to 60 times an hour
or 1440 times a day, so it can delete as much as it did when it ran every minute. Rows a job queues in the outbox
go out with the relay that runs after it: a sweep keeps claiming rows that come due within `relayBudgetMs` (20 s,
checked between batches, each row tried once a sweep), so the pushes a `delivery.offer` row queues (an outbox job,
idempotent per delivery and round) go out in the same sweep. Rows queued later wait for the next minute's. Locally, `pnpm dev` fires each cron in the minute it is due
(`apps/api/scripts/local/dev.ts`, ../setup/local.md §6).

---

## 6. How to add things

**A field or mutation to an API**
1. Decide the API (§2.1) and the lowest layer for the logic (§4).
2. Write or extend the service in `engine/` or `saas/`, with unit tests beside it.
3. Add the resolver in `apis/<api>/<area>.ts`, declaring its permission and tenant scope.
   A resolver without a declaration fails the structural test.
4. `pnpm --filter ./apps/api schema` and commit the changed `schema/*.graphql`.
5. Add the field to the isolation matrix if it touches tenant data (§9).

**An engine module**: a folder under `engine/modules/` with `index.ts` (the only public
entry), `service.ts`, `events.ts`, `operations/`. It registers its tables, operations and
event handlers with the engine; other modules use its `index.ts` and its events, never its
tables (PLATFORM-PROMPT §4, §5.10).

**A table**: schema in `db/schema/<area>.ts`, a reviewed SQL migration in `migrations/`,
backward-compatible with the running release. Declare the table's scope: platform, partner,
store, or store-and-seller. Tenant tables get `store_id` (and `seller_id` where vendors own
rows), RLS policies for its scope (DATA-MODEL.md §2, §5), and per-store unique constraints.

**An integration**: a folder in `integrations/` implementing an engine interface, with its
credentials passed in from `env` or the store's encrypted settings, a timeout on every call,
and retries with backoff. A fake of it goes in `tests/support/`.

**A job**: single-step work is a Queue consumer in `jobs/queues/`; multi-step work with
compensation is a Workflow in `jobs/workflows/`, recording each step in the `job` table so
the consoles can show progress; a scheduled job joins the `cronGroups` group whose cadence fits it (§5.1). Every
handler is idempotent.

**A webhook**: one file per provider in `hooks/`: verify the signature, record the event id
for idempotency, write outbox rows or engine calls, return fast.

**A config value**: add it to `core/config.ts` (zod) and to `apps/api/.env.example` with a dummy
value; set the real one in each Worker's dashboard (Settings › Variables and Secrets) and in your
`.env.local`, never in `wrangler.jsonc` or the repo (#272; THIRD-PARTY-ACCESS §8). **A binding**
(Hyperdrive, R2, a queue, a rate limiter) goes in `wrangler.jsonc`, which holds bindings only. Pass it into `createEngine`, never
read it from a global.

**A migration**: add a numbered file to `migrations/` (`0002_...sql`, next number after the
last one committed, or the next in a block of ten reserved for a card built alongside others,
such as 0220–0229 for #519, so parallel branches never take the same number; the runner applies
every file not yet applied, in name order), reviewed SQL only, backward-compatible with the running release. Run
`pnpm --filter ./apps/api migrate` (it reads `DATABASE_URL` from `apps/api/.env.local`) to apply every pending file in order against your local database;
it refuses to run against anything but `localhost`/`127.0.0.1`/`::1` (AGENTS.md "Working
with the user" rule 3). Each file runs inside its own transaction, so statements that
cannot run in one (`create index concurrently`, `alter type ... add value`) must be their
own migration file with no other statements. Applied migrations are recorded in the
`schema_migrations` table so re-running is a no-op.

---

## 7. Local Postgres

This project requires Postgres 18.x; `pnpm migrate` refuses to run against any other major
(`scripts/migrate/version-check.ts`). This matches the production database (PlanetScale), dev's (dbpg01) and Neon's
test branch (`REQUIRED_POSTGRES_MAJOR` — confirmed 2026-09-30, [FEATURE-ENVIRONMENTS.md](../code/FEATURE-ENVIRONMENTS.md)
§4), so a version-specific issue is caught locally and in CI before it reaches a real
deploy. If either's major ever changes, bump `REQUIRED_POSTGRES_MAJOR` and update both docs
together. Install it natively — no Docker required.

**Installing it, creating the database, `apps/api/.env.local`, `pnpm setup:local`, `pnpm dev`
and what its local check stops on are in [setup/local.md](../setup/local.md).** This section
keeps how the Worker and the scripts use that database.

`.env.local` also needs `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` (the same
connection string as `DATABASE_URL`, **with a password in the URL**, even a dummy one a trust-auth
Postgres ignores): `wrangler dev --env local` uses it to make the `HYPERDRIVE` binding proxy to
local Postgres instead of a real Hyperdrive resource, and refuses a passwordless URL.

The runner applies migrations as the owner of the schema's tables (DATA-MODEL.md §5.3): when
the connecting role is another member of that owner it runs each migration under
`set local role <owner>`, so what the migration creates stays the owner's; when it is neither
the owner nor a member it stops before the first statement and names both roles and the grant
that fixes it, rather than failing on Postgres's bare "must be owner".

**Which role a request runs as** (DATA-MODEL.md §5.3, built on #205). `withScope`
(`src/db/scoped/index.ts`) sets the role, as `set_config('role', …, true)` in the same statement as the
settings (#1061), to what `roleFor` (`src/db/rls/settings.ts`) returns for the caller kind: staff on the Admin API run as
`app_platform`; partner users and staff setup sessions run as `app_partner` (#155);
merchant-side people and support sessions run as `app_request`; supplier users as `app_supplier`
(#295); shoppers as `app_shop` (#306), which `request_scope` holds to `shop` scope on the tables it reads;
jobs run as `app_system` through `withSystemScope`. After the role, `withScope` sets every
`app.*` setting of `settingsFor` in one statement, the names and values passed as two `pgArray`
parameters to `unnest`, never spliced into the SQL (#478), the role among them (#1061). A scoped
transaction therefore sends three statements besides its work (`begin`, the role with the settings,
`commit`), and `withSystemScope` does the same with `app_system` and `system` scope in one
statement of literals (#1124); `tests/scoped-settings.test.ts` holds the count and every caller
kind's values, `tests/session-check-one-query.test.ts` system scope's. Since every statement is a
round trip (ARCHITECTURE.md §6), a Shop API cart or checkout call reads in **one scoped transaction**:
the cart, its items, questions, uploads, tax setup and the shipping quote's reads (`loadView`,
`quoteIn`), independent reads sent together on it. The offers are read in system scope on a second
connection alongside it (`loadCartOffers`), and couriers are asked after it (#1590). `tests/shop-round-trips.test.ts` holds each call's statement count. Each console's person
session check is then **one query** inside it (#1124): the store portal's session, person and
seats in the store asked for (`selectStanding`), the partner console's session and partner user
(`selectPartnerStanding`), the Admin API's session and staff member (`selectStaffStanding`). Each
session's live condition is one shared fragment (`liveUserSession`, `livePartnerSession`,
`liveStaffSession`) that the older single readers use too, so they can't drift; the last-seen
write stays a separate statement, only when stale. Every policy names the roles that may use
it, and on every tenant table four restrictive policies (`request_scope`, `partner_scope`,
`platform_scope`, `system_scope`) hold each role to its own values of `app.scope`, so a role never passes another
role's branch. A card that adds a role adds, in one migration, the role, its grants, the
policies `TO` it and its pin on every tenant table (taking its scope out of `request_scope`), plus one case in `roleFor`. The
structural tests in `tests/isolation.test.ts` fail when a policy is `TO PUBLIC` or a table
lacks a pin; the role's grants and its `roleFor` case are proved by that card's own isolation
tests, which run its caller through `withScope`. **Expand, then contract**: a migration
must work with the release still live (AGENTS.md "Data"), and that release runs its callers
under the old role, so a new role is added *beside* the old one first (the policies name
both, the old role's pin keeps the scope), and a later card removes the old role once the
new Worker is promoted (#210 does this for `app_platform`). Two deploy facts follow. The role that
runs migrations creates these roles, so it needs `CREATEROLE` and, because `app_definer` is the
one role with `BYPASSRLS`, `BYPASSRLS` itself; 0010 then makes it a member of `app_definer` to
hand over the membership trigger. The Worker's login must be a member of every request role:
0010 grants `app_platform` to whatever is already a member of `app_request`, and a card adding a
role does the same.

Wrangler refuses that connection string without a password, so give the local role one even
where Postgres trusts loopback connections. The Worker's client runs with `fetch_types: false`
(`src/db/client.ts`), under which postgres.js neither sends a JavaScript array as a parameter
nor parses an array column: pass lists through `pgArray` with an explicit cast
(`src/db/scoped/index.ts`) and read `text[]` columns through `to_jsonb`. The test client runs
with the same option, so a query the Worker cannot run fails the integration tests too.

Sign-in needs the Entra registration (THIRD-PARTY-ACCESS.md §2.5) and `pnpm dev:https` ([setup/local.md](../setup/local.md) §7.2). Without them,
`pnpm --filter ./apps/api session <staff email>` creates a staff session for a seeded member
and prints the cookie to set in the console; it refuses any host but loopback.

There's no equivalent step in production: `apps/api/wrangler.jsonc` has no top-level
`hyperdrive` binding yet. To provision one, run
`wrangler hyperdrive create <name> --connection-string="postgres://..."` and add the returned
id as `{ "binding": "HYPERDRIVE", "id": "<resource-id>" }` under `hyperdrive` in
`wrangler.jsonc`, **with `"HYPERDRIVE_REQUIRED": "1"` in that environment's vars**. Until
that's done, `/health` reports `{ ok: true, db: "unconfigured" }` rather than failing. Where
`HYPERDRIVE_REQUIRED` is set (dev, local and every feature environment today, built on #30), a
missing binding answers 503 with `db: "missing"`, so a lost or renamed binding goes red.

Migrations may declare `create extension if not exists "..."`; the runner checks every
required extension is installed on the server before applying anything
(`scripts/migrate/extensions.ts`) and fails with the missing extension's name and how to
install it (`postgresql-contrib` / `postgresql-contrib-18`) rather than partially applying.

This is local only (AGENTS.md "Working with the user" rule 3): nothing in
`.env.example` or `wrangler.jsonc` ever points at
`dbpg01.softobotics.org`. The exceptions are the deploy workflows, each of
which sets `ALLOW_REMOTE_MIGRATIONS=1` to apply migrations to its own
database: `dev.yml` (the persistent dev database, `shopevy` on dbpg01, through its tunnel), `prod.yml`
(the production database, on PlanetScale) and `feature-env.yml` (the feature environment's Neon branch). The guard
(`scripts/migrate/host-guard.ts`) also requires `CI=true` (set automatically
by GitHub Actions) so the override can't be tripped by an env var left in a
shell profile or `.env` on a developer machine, and requires the connection
string's host to exactly match `ALLOWED_MIGRATION_HOST`, so a misconfigured
`DATABASE_URL` can't silently migrate a different database (production
included). In `dev.yml` and `prod.yml` that is the `ALLOWED_MIGRATION_HOST`
variable of the job's GitHub environment (`dev` or `prod`), set to that
database's literal hostname. Dev's is the tunnel's `127.0.0.1`, which the guard always allows, so
there it is the tunnel opening only after the Gates step that keeps the gates off the dev database
([setup/dev.md §1](../setup/dev.md)). In `feature-env.yml` it is the host the run's
own *Database branch* step just created (`steps.neon.outputs.host`), since a
feature branch's host is new per branch and no fixed variable could name it
([FEATURE-ENVIRONMENTS.md §3](../code/FEATURE-ENVIRONMENTS.md)).

The `dev` and `prod` workflows' Gates step (`build typecheck lint test`) is a second,
separate exception: it runs against `TEST_DATABASE_URL`, a dedicated,
disposable Neon branch kept only for CI test runs, not the persistent dev
database above (docs/code/THIRD-PARTY-ACCESS.md §2.2). **It runs behind the same
guard**, pinned by the `ALLOWED_TEST_HOST` variable instead of
`ALLOWED_MIGRATION_HOST`, because `scripts/migrate/runner.test.ts` applies the
migrations and that is the same privileged operation as the deploy step. The
guard lives inside `migrate()` rather than in `scripts/migrate/main.ts`, so
every caller of `migrate()` — CLI or test — passes through it.

A **local** host is always allowed, whether or not the override is set, so a
CI step can turn the override on for a whole test run without the local
database being refused by the host match.

`pnpm test` needs this same database up, and reads `DATABASE_URL` from `.env.local` (see above):
`scripts/health-check.test.ts`, `scripts/migrate/extensions.test.ts` and
`scripts/migrate/runner.test.ts` run against it via `DATABASE_URL` (falling back to the
default above when unset), the way CI's `postgres:18` service does
(`.github/workflows/ci.yml`).

`/health` is unauthenticated and opens a Hyperdrive connection per call, so it's rate-limited
(30/min per area, per IP, `HEALTH_RATE_LIMITER` in `wrangler.jsonc`) to stop a request storm
from exhausting Hyperdrive's connection pool. `cf-connecting-ip` is always set behind
Cloudflare; a request without it (only possible off Cloudflare, e.g. `wrangler dev`) gets
400 rather than falling back to an easily-exhausted shared bucket.

`/health` also returns the Worker's `version` (a Cloudflare-assigned version UUID, from
`CF_VERSION_METADATA`), unauthenticated, so that `promote.yml`'s post-promotion health check
can confirm prod is serving the version it just promoted. This is intentional: the UUID
identifies a build, not a secret, and knowing it grants no access. On dev and local hosts it also returns
`integrations` (which of Entra, Stripe, SES and assets are `configured` or `missing`, never a value); a production
host leaves it out, since which integration is missing would tell a caller where a check is off.
When `db` is `"ok"` it also returns `dbLatencyMs`, how long that database check took, on every host:
a timing grants no access, and prod is where it's worth watching (#639). Any other `db` leaves it
out, since nothing answered.

### Local, the same as dev

1. `cp apps/api/.env.example apps/api/.env.local` and put the dev test values in it (THIRD-PARTY-ACCESS §8).
2. `stripe listen --forward-to localhost:8787/stripe --headers "Host: hooks.localhost"`, and set the `whsec_…` it prints as `STRIPE_WEBHOOK_SECRET`.
3. `pnpm dev`, then `curl -H "cf-connecting-ip: 127.0.0.1" http://platform.localhost:8787/api/health`.
   `integrations` reads `configured` or `missing` for `entra`, `stripe`, `ses` and `assets`, from the
   presence of each value, never a value. Dev answers the same at `https://platform-dev.shopevy.com/api/health`.

---

## 8. Rules that apply to every line in `apps/api`

The full list is [AGENTS.md](../../AGENTS.md) "SaaS platform rules" and
[../code/DESIGN.md](../code/DESIGN.md). The ones that decide the shape of API code:

- **Workers runtime**: no Node-only or native modules, no `process.env`, no state between
  requests; CPU-heavy or slow work goes to Queues or Workflows (../ARCHITECTURE.md §4).
- **Tenancy is structural**: every tenant read and write goes through `db/scoped` with a
  context; a store, seller or partner id from the client is never authority.
- **Every resolver declares** its API, permission and scope; `SellerScope` has no default.
- **Money** is `Money` (integer minor units + currency); timestamps are UTC.
- **Errors** are `DfError` with stable codes; expected outcomes are typed results, not
  throws; nothing internal leaks to a client.
- **Every write and sign-in is logged** in the activity log with the real actor, scope,
  target and reason, by the resolver's declaration, in the same transaction (LOGGING.md).
- **Public APIs stay backward-compatible**: the Shop API above all, since every storefront
  depends on it. Schema diffs are checked in CI.

---

## 9. Testing

- **Unit tests** beside the code (`service.test.ts`), for pure rules: money, tax,
  promotions, stock. Property-based where the input space is large.
- **Integration tests** in `tests/` against a real Postgres (the local one from §7, with a
  freshly-created database per run, dropped afterwards — no Docker) and the
  Workers test pool. No mocks of our own data layer. *(Planned: `test:integration`.)*
- **Isolation matrix**: every endpoint × caller kind × role × acting store × seller, with
  two partners, two stores and two vendors per test, including a person in two stores under
  two partners. Nothing may cross (ACCESS.md §11).
- **Structural tests**: every GraphQL field declares its API, permission and scope; only
  `db/scoped` touches tenant tables; no Shop API field returns a Store API type; each API
  answers 404 off its hosts (exists today).
- **Contract tests**: the storefront template runs the Shop API contract in CI; schema diffs
  fail on a breaking change.

Run `pnpm turbo run build typecheck lint test` before reporting any change as done.

---

## 10. Open questions

Carried from PLATFORM-PROMPT §10 where they decide API shape:

- Is the Platform API GraphQL like the others? *(Today all four are GraphQL; confirm.)*
- How a support session opened from the partner console reaches the merchant's portal host
  (§2.1). Staff never open one (ACCESS §8); they impersonate.
- ~~Which of API keys, webhooks and apps ship first; API rate limits and quotas per plan.~~ All three in the first
  release, limits per plan and per store (decided on #337); keys are built on #330 (ACCESS §5.6).
