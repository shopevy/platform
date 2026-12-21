# FEATURE-ENVIRONMENTS.md: a complete environment per feature branch

Every **`#<issue>/feature/<short-name>`** branch ([WORKFLOW.md](WORKFLOW.md) §2) gets its own separate copy of the platform:

- its own API Worker,
- its own merchant portal, partner console and admin console,
- its own database, branched on Neon,
- its own hostnames on `shopevy.com`.

It is deployed on every push and deleted when the branch goes. The workflow is
[`.github/workflows/feature-env.yml`](../../.github/workflows/feature-env.yml). The tooling is in
[`apps/api/scripts/feature-env/`](../../apps/api/scripts/feature-env/).

Last updated: 2026-12-21 (#2107: dev and feature environments moved to `shopevy.com` on the "Shopevy" Cloudflare account, dev's hosts `*-dev`). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`, its hosts without `dev-`). Before: 2026-10-31 (#1071: the default branch is frozen, kept for feature environments). Before: 2026-09-29.

---

## 1. Decisions

| Decision | Rejected | Why |
|---|---|---|
| **An environment only for `#<issue>/feature/<short-name>` branches**, which [WORKFLOW.md](WORKFLOW.md) §2 reserves for **new feature development**. Tasks (`#<issue>/task/…`) and bugs (`#<issue>/bug/…`) run the gates only | A preview for every pull request (the earlier ARCHITECTURE §6 plan) | Fewer environments and lower cost; only a new feature needs clicking through before it merges |
| **One Cloudflare account ("Shopevy") holds production, dev and every feature environment**, kept apart by hostname on the `shopevy.com` zone (decided 2026-12-21, Kshitij, #2107) | A separate dev account ("DripFunnel Dev" until 2026-12-21) | One account to run. The accepted cost: Cloudflare tokens can't be narrowed to certain Workers or projects, so the dev and feature tokens can change production's Workers and Pages too, and code on a feature branch runs with that token. Keep each token to the permissions below and each GitHub environment to its branches. Feature environments share the account's 25 Hyperdrive slots with dev and production |
| **A separate Neon project (`dripfunnel-dev`)**; each environment is a branch of its default branch (`production`), which holds seeded dummy data. It held the dev database until 2026-10-31 and is kept, frozen at that day's data, as every feature environment's starting copy (#1071) | Branching production; an empty database each time | No real personal data ever reaches a feature environment. A key scoped to that project can't reach production |
| **Same shape as production**: three Cloudflare Pages projects for the SPAs, and one Worker serving `/api/*` on each SPA's hostname plus the hooks host | One Worker serving the SPAs as static assets | Feature environments exercise the production setup. This includes the unverified "Worker route on a Pages custom hostname" check in [../ARCHITECTURE.md](../ARCHITECTURE.md) §2, which the first deploy answers |
| **Flat hostnames on a dev domain**: `<slug>-store.shopevy.com` and so on | Nested names (`admin.<slug>.dev…`); the production domain | Cloudflare's free certificate covers one level below the zone. Test cookies, email and search engines stay off the production domain |
| **Cloudflare Access** in front of every feature hostname, for anyone `@softobotics.com` | Open links | Unfinished work and test data stay private |
| **Deleted when the branch is deleted, and after 14 days without a commit** | Deleting manually only | Forgotten branches don't use up Neon branches, Hyperdrive slots and Pages domains. Pushing again recreates the environment from the seed |
| **Outside services use shared test accounts** (Stripe test mode, the SES sandbox, Razorpay test, a separate `dripfunnel-dev` GitHub org for storefront repos). Each environment tags what it creates with its slug | Fakes in feature environments | Real integration problems show up before staging. Applies as each integration is built; none exists yet |

---

## 2. What one environment is

For branch `#12/feature/offers` (slug `12-offers`):

| Part | Name | Notes |
|---|---|---|
| Merchant portal | `https://12-offers-store.shopevy.com` | Pages project `dripfunnel-feature-store`, branch deploy `12-offers` |
| Partner console | `https://12-offers-platform.shopevy.com` | Pages project `dripfunnel-feature-platform` |
| Admin console | `https://12-offers-admin.shopevy.com` | Pages project `dripfunnel-feature-admin` |
| API | `/api/*` on the three hosts above; all of `12-offers-hooks.shopevy.com` | Worker `dripfunnel-feature-12-offers`. Its `ADMIN_HOST`, `PLATFORM_HOST` and `HOOKS_HOST` point at the feature hosts, so the router behaves as in production |
| Database | Neon branch `feature/12-offers` in `dripfunnel-dev` | Copied from the default branch (frozen since 2026-10-31, #1071); the branch's own migrations are applied on each deploy |
| Pooling | Hyperdrive config `feature-12-offers`, bound as `HYPERDRIVE`, with `HYPERDRIVE_REQUIRED` set to `"1"` | Uses Neon's direct connection string, as Cloudflare advises for Hyperdrive. The flag makes `/health` answer 503 if the binding goes missing (docs/api/README.md §7). Production adds the same binding name and flag when the API gets its database (PLATFORM-PROMPT §8 slice 3) |

**Slug rules** (`names.ts`, tested). The branch name is read by the shared rules in
[`scripts/git/naming.mjs`](../../scripts/git/naming.mjs) ([WORKFLOW.md](WORKFLOW.md) §2):

- the slug is `<issue>-<short-name>`, e.g. `12-offers`;
- it is at most 20 characters, so it fits Pages' 28-character branch alias and DNS labels;
  longer names are cut and given a 4-character hash of the full branch name.

The issue number keeps slugs unique: two open features can't share an issue.

Queues, R2 buckets, KV and secrets are added to the environment the same way as the API
gains them. Each gets its own `<slug>`-named resource, created in `prepare` and removed in
`destroy`.

---

## 3. Lifecycle

| Event | Job | What happens |
|---|---|---|
| Push to a feature branch, or manual "deploy" | `deploy` | Gates → Neon branch (created once) → Pages projects and Hyperdrive config (created or updated) → migrations (`migrate`, once it exists) → the three SPA builds deployed to Pages branch `<slug>` → custom domains and proxied CNAMEs to `<slug>.<project>.pages.dev` → Worker deployed from a generated `wrangler.feature.json` → URLs in the run summary |
| Branch deleted | `destroy` | Removes, in this order: Worker routes and custom domain, Worker, Pages domains, DNS records, Pages branch deployments, Hyperdrive config, Neon branch. Every step tolerates "already gone". A partial failure fails the job and names what's left |
| Nightly (03:17 UTC) | `prune` | Finds every environment (Workers, Hyperdrive configs and Neon branches with the feature prefixes). Destroys those whose branch no longer exists or has had no commit for 14 days. This also catches missed delete events and half-created environments |
| Manual "destroy" | `destroy` | For the branch the workflow is run on |

**Migrations and the host guard (fixed on #73).** `migrate` refuses any non-local host unless
CI opts in with `ALLOW_REMOTE_MIGRATIONS=1` and names the one host it may reach in
`ALLOWED_MIGRATION_HOST`, matched exactly (#66). `dev` and `prod` each have one fixed host, so a
repository variable names it. A feature environment's host is created per branch by the run's
own *Database branch* step, so no fixed variable could name it, and a suffix such as `.neon.tech`
would let the opt-in reach production. The *Migrations* step therefore takes
`ALLOWED_MIGRATION_HOST` from `steps.neon.outputs.host`, the host this run just created, and
`DATABASE_URL` from the same step: it can never name a host the run didn't provision. A test
(`apps/api/scripts/migrate/host-guard.test.ts`) holds both the guard and that wiring.

The `destroy` path never touches a name without the feature prefix. It refuses to delete a
Neon default branch.

**GitHub runs `delete` and `schedule` events from the workflow on `main`**, so automatic
removal starts only once this workflow is merged to `main`.

---

## 4. One-time setup

1. **Cloudflare account** ("Shopevy", shared with production).
   1. Use the "Shopevy" account on Workers Paid.
   2. Add the `shopevy.com` zone to it. If the zone is in another account now, remove it
      there first; Cloudflare may assign new nameservers, so update them at the registrar.
   3. Set SSL to Full (strict).
2. **Cloudflare API token** (Shopevy account). Give it these permissions:
   - *Account*: Workers Scripts Edit, Cloudflare Pages Edit, Hyperdrive Edit;
   - *Zone `shopevy.com`*: Zone Read, DNS Edit, Workers Routes Edit.

   Add more permissions as resources are added (Queues Edit, Workers R2 Storage Edit,
   Workers KV Storage Edit).
3. **Cloudflare Access** (Zero Trust on the Shopevy account; login method: one-time PIN):
   1. Self-hosted application on **`*-admin.shopevy.com`**, **`*-platform.shopevy.com`** and **`*-store.shopevy.com`**
      (plus dev's `admin-dev`, `platform-dev`, `store-dev`), never `*.shopevy.com`, which would also lock
      the production `www` and `mystore` hosts, with an **Allow** policy for emails
      ending in `@softobotics.com`.
   2. Self-hosted application **`*-hooks.shopevy.com`**, with dev's **`hooks-dev.shopevy.com`** as a
      second domain (the wildcard doesn't match it), and a **Bypass** policy for
      everyone, so providers' test webhooks get through. The webhooks verify their own
      signatures.
   3. After the first deploy, turn on **Access for preview deployments** in each of the three
      `dripfunnel-feature-*` Pages projects. Otherwise the `*.pages.dev` branch aliases stay
      public.
4. **Neon.**
   1. Create a project `dripfunnel-dev`, on **Postgres 18.x** (confirmed 2026-09-30). Every
      branch of this project — feature and the CI test branch — inherits the
      project's major, so this is the version `REQUIRED_POSTGRES_MAJOR`
      (`apps/api/scripts/migrate/version-check.ts`, [docs/api/README.md](../api/README.md) §7)
      must match. Bump both together if it ever changes.
   2. Its default branch holds the seeded dummy data (partners, stores and products for US,
      DE and IN, as in the prototypes). The seed script comes with the database, in slice 3.
      Since 2026-10-31 the dev database is on PlanetScale (#1071): the default branch is no longer
      written to, and is kept because feature environments branch from it. Never delete it.
   3. Create a **project-scoped** API key.
5. **GitHub environment `feature`** in `dripfunnel/platform`:
   - Deployment branches: `main` (for delete and nightly runs) and the pattern
     `#*/feature/*`.
   - Secrets: `CLOUDFLARE_API_TOKEN`, `NEON_API_KEY`.
   - Variables: `CLOUDFLARE_ACCOUNT_ID` (Shopevy account), `FEATURE_ZONE_ID` (`shopevy.com`),
     `FEATURE_DOMAIN` = `shopevy.com`, `NEON_PROJECT_ID` (`dripfunnel-dev`).
6. Merge the workflow to `main`, then push a `#<issue>/feature/<short-name>` branch.

---

## 5. Limits

These were checked against Cloudflare's documentation on 2026-09-29. Re-check them before
relying on them.

| Limit | Value | Effect |
|---|---|---|
| Hyperdrive configs per account (Paid) | 25 | **At most about 25 feature environments at once** in the Shopevy account, fewer the more dev and production use. The 26th deploy fails at "Pages projects, Hyperdrive, Worker config" until one is removed |
| Custom domains per Pages project | 100 on Free, 250 on Pro | One domain per environment in each project |
| Pages branch alias length | 28 characters | The slug is at most 20 |
| Pages projects per account | 100 | Three are used, shared by every environment |
| Neon branches per project | Depends on the plan | One per environment, plus the default branch |

---

## 6. To verify on the first run

These follow Cloudflare's and Neon's documented behaviour, but no deploy has run yet:

- **Custom domain on a branch alias through the API.** The documentation describes adding
  the domain to the project and pointing its proxied CNAME at `<branch>.<project>.pages.dev`.
  `attach` does the same through the API.
- **A Worker route for `/api/*` on a Pages custom hostname.** This is ARCHITECTURE §2's
  open routing check. If it fails, production needs the Workers static assets fallback too.
- **Access partial wildcards**: `*-admin.shopevy.com` and the others should match feature hosts
  only, and no production host on the zone.
- **Deleting a Pages deployment that has an alias** with `?force=true`.
- **The token's permission list** in §4 step 2 is enough for Worker custom domains and route
  deletion.
- **`neondatabase/create-branch-action@v6` exposes a `host` output.** Its documented outputs
  include one, and the *Migrations* step's opt-in reads it (§3). If that step fails with
  "ALLOWED_MIGRATION_HOST is not set", the output is named differently; the guard refuses an
  empty host, so the failure is safe. Link the first green run on #73.

---

## 7. Open questions

- Should staging live in the dev account too? It would take Hyperdrive slots from feature
  environments.
- Cost ceiling: is about 25 concurrent environments enough, or should the idle limit be
  shorter than 14 days?
