# docs: the Shopevy platform specification

Everything in this folder is the specification of the `platform` repo. Code follows the
docs; when they disagree, fix one of them in the same change and say which. This page is
the map: what each document is for, what to read for a task, and how to write docs here.

Last updated: 2026-12-23 (#2107: the dev database on Softobotics' server dbpg01). Before: 2026-12-21 (#2107: dev moved to `shopevy.com`, its hosts `*-dev`). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`). Before: 2026-11-01 (#1086: the production database on PlanetScale). Before: 2026-10-31 (#1071: the dev database on PlanetScale). Before: 2026-10-22 (with Gaurav: the shop and delivery apps, own delivery, api/DELIVERY.md, proposed). Before: 2026-10-09 (#520: storefront LIVE-SHOP, PREVIEW and AI-STUDIO added; #493: the mobile app's first release has no Billing or in-app purchase).

---

## 1. The platform in one paragraph

Shopevy is a multi-tenant, white-label commerce platform built on **our own headless
engine**. **Partners** resell it under their own brand (Shopevy is the house partner);
their **merchants** each get a store, a merchant portal in the partner's look, and a
storefront designed by an AI; merchants can invite **vendors** (suppliers) who see only
their own; **shoppers** buy on the storefronts. Shopevy **staff** run everything from an
admin console. One API Worker serves everything; three static SPAs and the storefronts are
its clients; everything runs on Cloudflare, with Postgres on PlanetScale (dev on Softobotics' server dbpg01; feature environments and CI tests on Neon).

---

## 2. The portals at a glance

| Portal | App | Host | Users and roles | API | Guide |
|---|---|---|---|---|---|
| **Admin console** | `apps/ui/admin` | `admin.dripfunnel.ai` | Shopevy staff: Super admin, Partner manager, Support, Finance, Engineer on call, Read-only | Admin API | [ui/admin/](ui/admin/README.md) |
| **Partner console** | `apps/ui/platform` | `platform.dripfunnel.ai` | Partner users: Owner, Admin, Support, Finance, Read-only | Platform API | [ui/platform/](ui/platform/README.md) |
| **Merchant portal** | `apps/ui/store` | each partner's portal host, e.g. `store.<partnerdomain>` | Merchant Owner, Manager, Staff; vendors: Stock only, Products and stock, Products, stock and their orders | Store API | [ui/store/](ui/store/README.md) |
| **Storefront** | one public repo per store, from `templates/storefront` + `@shopevy/storefront-core` | `{slug}.my-store.one`, the merchant's domain; preview on `{slug}-preview.my-store.one` | Shoppers | Shop API | [storefront/](storefront/ARCHITECTURE.md) |

All five APIs live in one Worker, `apps/api`: [api/](api/README.md). The fifth, the Delivery API for
riders, is specified in [api/DELIVERY.md](api/DELIVERY.md) *(proposed)*.

---

## 3. The map

The folders mirror the code: `docs/api` ↔ `apps/api`, `docs/ui/<app>` ↔ `apps/ui/<app>`,
`docs/mobile-app/<app>` ↔ `apps/ui/mobile-app/<app>`,
`docs/storefront` ↔ `templates/storefront`, `packages/storefront-core` and `apps/sandbox`. `docs/code` holds
what applies across the whole repo. `docs/setup` is the one folder that follows environments
instead of code: a step-by-step runbook per environment, linking to the documents that hold the
facts (decided 2026-10-04).

```
docs/
  README.md                 this map
  ARCHITECTURE.md           WINS: deployables, hostnames, routing, repo layout, Workers rules, data flow, deploy
  USERS-AND-DOMAINS.md      WINS: the six kinds of user, hostnames, onboarding, partner reach, support access, DNS
  api/
    README.md               guide: the five APIs and callers, apps/api layout, layers, how to add code, testing
    PLATFORM-PROMPT.md      spec: the engine (tenancy, identity, commerce modules, public APIs, jobs), open questions
    ACCESS.md               spec: identity, sessions, roles and permissions for every portal, invitations, vendors, support access, authorization checks
    DATA-MODEL.md           spec: tenancy tree, table scopes, users and roles in every pool, supplier teams, row-level security, the commerce tables (§7)
    LOGGING.md              spec: the activity (audit) log at every level, who sees what, search by person, retention
    SAAS.md                 spec: partners, merchant accounts, provisioning, plans, billing, domains, publishing, fleet, metrics
    DELIVERY.md             spec: own delivery, riders, dispatch, the Delivery API, tracking (proposed)
  ui/
    README.md               guide: how every SPA is built (structure, API calls, text, navigation, states, adding a screen)
    admin/README.md         guide: the admin console: purpose, staff roles, navigation, code, rules
    admin/FIRST-RELEASE.md  what the admin console's first release contains: Dashboard, Partners, Stores and the menus to manage them
    admin/CONSOLE-DESIGN.md design prompt: every admin console part, with its partner-console counterpart
    admin/CLAUDE-DESIGN-PROMPT.md   design prompt for a Claude Design session: the first release's screens
                            (with -CUSTOMERS.md and -IMPERSONATION.md for those two features)
    platform/README.md      guide: the partner console: purpose, partner roles, navigation, code, rules
    platform/FIRST-RELEASE.md  what the partner console's first release contains: every screen the prototype draws, and what the Platform API needs for them
    platform/CLAUDE-DESIGN-PROMPT.md  design prompt for a Claude Design session: the partner console
    store/README.md         guide: the merchant portal: purpose, roles and permissions, navigation, code, rules
    store/FIRST-RELEASE.md  what the merchant portal's first release contains, what the Store and Shop APIs need, and the cards that build it
    store/DESIGN-BRIEF.md   design prompt: the portal's facts, users and every flow
    store/CATALOG-DESIGN.md design prompt: the catalogue in depth
    store/OFFERS-DESIGN.md  design prompt: offers in depth
    shared/README.md        guide: @dripfunnel/shared, what belongs in it
  mobile-app/
    README.md               the three apps: who gives which to whom, builds per partner or per store
    shop/                   the store's shopping app (apps/ui/mobile-app/shop): FIRST-RELEASE, ARCHITECTURE (proposed), BUILD-CHECKLIST (what to prepare and check before a store's build and submission)
    delivery/               the store's riders' app (apps/ui/mobile-app/delivery): FIRST-RELEASE, ARCHITECTURE (proposed)
    merchant/               the merchant mobile app (apps/ui/mobile-app/merchant, set up with placeholder screens):
      REACT-NATIVE.md         React Native with Expo, native sign-in, Intl on Hermes, the SDK policy
      BUILDS-AND-STORE-ACCOUNTS.md  one build and one developer account per partner, and the store rules behind it
      FIRST-RELEASE.md        what the first release contains; no Billing or in-app purchase in the app
      DESIGN.md               which prototype decides what; the shell and mobile patterns
      ARCHITECTURE.md         code layout, startup, talking to the API; no API change without permission
      CONFIGURATION.md        the per-partner env file and per-partner secrets
      BUILD-CHECKLIST.md      the files to change for a partner's branding, and the checks before every build
  code/
    ARCHITECTURE.md         repo-wide: workspace decisions, storefront-core package and releases, tooling
    DESIGN.md               repo-wide: how modules, config, errors, tenancy data and UI components are written
    THIRD-PARTY-ACCESS.md   every third-party account, token and key: owner, scope, where kept, when needed, lead times; §8 lists every variable by name and where it lives (each app's .env.example and .env.local, the Worker's settings)
    FEATURE-ENVIRONMENTS.md a complete, separate environment per `feature` branch: design, lifecycle, one-time setup, limits
    GITHUB-MCP.md           connect Claude Code to GitHub (issues, project cards, pull requests) with a personal token
    HOW-TO-WORK-A-CARD.md   the loop a developer repeats for every card: read it, branch, work with Claude, gates, pull request, review
    HOW-TO-WRITE-A-CARD.md  turning a request into a card: what to read, the questions to ask, the task/feature/bug templates, the prompt and acceptance criteria
    WORKFLOW.md             how work is planned, named (#<issue>/<kind>/<name>, #<issue> commits), enforced, reviewed, merged
    ROLLBACK.md             rolling back a bad prod deploy: API Worker, SPAs, a bad migration
  setup/
    local.md                runbook: your machine: tools, local Postgres, .env.local, setup:local, dev, dev:https, signing in
    dev.md                  runbook: the dev environment on shopevy.com: one-time setup, the Worker's values, deploying, checklist
    prod.md                 runbook: production on dripfunnel.ai: what is missing, one-time setup, values, releasing, checklist
  storefront/
    ARCHITECTURE.md         the storefront template, storefront-core, the walls around AI-written themes,
                            render modes, the publish pipeline, the studio sandbox, fleet upgrades
    DESIGN.md               what the AI may design and the rules every design keeps
    LIVE-SHOP.md            infra: the store repo, the build on GitHub Actions, R2, the edge Worker, domains
    PREVIEW.md              infra: the preview link on my-store.one, its files in R2, access
    AI-STUDIO.md            infra: the studio's container and Durable Object, the private draft, the live frame
```

**Outside `docs/`, at the repo root, is [`designs/`](../designs/design.md)**: one clickable
prototype per portal, plus a pricing page and the style guide. All dummy data, no backend.
Open the entry file in a browser.

| File | Is | For |
|---|---|---|
| `designs/DF Store Prototype.dc.html` | Merchant portal | `apps/ui/store` |
| `designs/DF Platform Prototype.dc.html` | Partner console | `apps/ui/platform` |
| `designs/DF Admin Prototype.dc.html` | Admin console | `apps/ui/admin` |
| `designs/DF Store Pricing.dc.html` | Public pricing page: the plans, what each one includes, the feature comparison, FAQ, month/year toggle | Plan limits and entitlements ([api/SAAS.md](api/SAAS.md)), and any screen that gates a feature by plan |
| `designs/Shopevy Style Guide.dc.html` | The brand specimen: colour, type, buttons, forms, cards, badges, icons, light and dark | The `--df-*` tokens in `apps/ui/shared/ui/tokens.css` |

[`designs/design.md`](../designs/design.md) maps every screen to its file.
[`MISSING-FEATURES.md`](../designs/MISSING-FEATURES.md) and
[`INCOMPLETE-FEATURES.md`](../designs/INCOMPLETE-FEATURES.md) say what the prototypes leave
out or leave half-done — read the relevant entry before building a screen, so you don't
implement a dead end.

**Precedence**: `ARCHITECTURE.md` and `USERS-AND-DOMAINS.md` win wherever another document
disagrees. Then the specs (`api/*.md`, `storefront/ARCHITECTURE.md`), then the guides, then
the design prompts.

**The prototypes and the docs answer different questions** (decided 2026-09-29). `docs/`
decides **scope and rules**: what is in a release, who may see it, what the server enforces.
The prototype decides **behaviour**: layout, states, interactions, wording, and the order of
steps in a flow. So when a prototype shows a screen this release doesn't include, the doc
wins and the screen waits; when a screen is in the release, it is built to match the
prototype. If the prototype and a doc disagree about *behaviour*, ask — don't pick one.

---

## 4. What to read

**New to the repo (person or AI agent)**: this page, `ARCHITECTURE.md`,
`USERS-AND-DOMAINS.md`, then `../AGENTS.md` (the rules for working here),
`code/WORKFLOW.md` (branches, pull requests, review) and
`code/HOW-TO-WORK-A-CARD.md` (the loop for one card), then [setup/local.md](setup/local.md) to
run it, then the guide for the part you'll touch.

| Task touches | Read |
|---|---|
| Any server code | [api/README.md](api/README.md), [code/DESIGN.md](code/DESIGN.md) |
| Engine, commerce modules, public APIs | [api/PLATFORM-PROMPT.md](api/PLATFORM-PROMPT.md) |
| Sign-in, sessions, roles, permissions, invitations, vendors, support access | [api/ACCESS.md](api/ACCESS.md) |
| Tables, tenancy, where users and roles are stored, row-level security, the commerce tables | [api/DATA-MODEL.md](api/DATA-MODEL.md) |
| Partners, plans, billing, provisioning, domains, publishing, fleet | [api/SAAS.md](api/SAAS.md), and `designs/DF Store Pricing.dc.html` for what each plan includes |
| Activity log, who did what, technical logs | [api/LOGGING.md](api/LOGGING.md) |
| Own delivery, riders, dispatch, delivery tracking | [api/DELIVERY.md](api/DELIVERY.md) |
| AI agents: MCP servers, OAuth for agents, payment links, feeds, UCP, cross-store comparison | [api/AGENTS.md](api/AGENTS.md) |
| The shop or delivery app | [mobile-app/README.md](mobile-app/README.md), then [mobile-app/shop/](mobile-app/shop/FIRST-RELEASE.md) or [mobile-app/delivery/](mobile-app/delivery/FIRST-RELEASE.md) |
| Any SPA code | [ui/README.md](ui/README.md), then the app's guide, then the screen in its prototype ([../designs/design.md](../designs/design.md)) |
| Merchant portal screens | [ui/store/](ui/store/README.md), [FIRST-RELEASE](ui/store/FIRST-RELEASE.md) (build this first), [DESIGN-BRIEF](ui/store/DESIGN-BRIEF.md), [CATALOG-DESIGN](ui/store/CATALOG-DESIGN.md), [OFFERS-DESIGN](ui/store/OFFERS-DESIGN.md), and `designs/DF Store Prototype.dc.html` |
| Partner console screens | [ui/platform/](ui/platform/README.md), [FIRST-RELEASE](ui/platform/FIRST-RELEASE.md) (build this first), [CONSOLE-DESIGN](ui/admin/CONSOLE-DESIGN.md) "Partner console" lines, and `designs/DF Platform Prototype.dc.html` |
| Admin console screens | [ui/admin/](ui/admin/README.md), [FIRST-RELEASE](ui/admin/FIRST-RELEASE.md) (build this first), [CONSOLE-DESIGN](ui/admin/CONSOLE-DESIGN.md), and `designs/DF Admin Prototype.dc.html` |
| Shared UI, tokens, formatting | [ui/shared/](ui/shared/README.md), and `designs/Shopevy Style Guide.dc.html` for the tokens themselves |
| Running locally, setting up or deploying dev or production | [setup/local.md](setup/local.md), [setup/dev.md](setup/dev.md), [setup/prod.md](setup/prod.md) |
| Storefront template, `storefront-core`, AI design | [storefront/ARCHITECTURE.md](storefront/ARCHITECTURE.md), [storefront/DESIGN.md](storefront/DESIGN.md), [code/ARCHITECTURE.md](code/ARCHITECTURE.md) §5 |
| Storefront builds, hosting, preview, the studio's sandbox | [storefront/LIVE-SHOP.md](storefront/LIVE-SHOP.md), [storefront/PREVIEW.md](storefront/PREVIEW.md), [storefront/AI-STUDIO.md](storefront/AI-STUDIO.md) |

---

## 5. Kinds of document

| Kind | Examples | Holds | Written for |
|---|---|---|---|
| **Guide** (`README.md` in a folder) | `api/README.md`, `ui/store/README.md` | What the thing is, who uses it, roles, structure, rules, how to add to it; links to the specs | Anyone about to change that part |
| **Spec** | `ARCHITECTURE.md`, `ACCESS.md`, `SAAS.md`, `PLATFORM-PROMPT.md` | Decisions (with the rejected alternative and why), requirements, open questions | Anyone designing or reviewing |
| **Design prompt** | `CONSOLE-DESIGN.md`, `DESIGN-BRIEF.md`, `CATALOG-DESIGN.md`, `OFFERS-DESIGN.md` | A pasteable §1 prompt for a design session, vocabulary, facts, roles, parts or flows with numbered scenarios, states, never-do rules | A design session (human or AI), and the screens built from it |

---

## 6. How to write docs here

- **Update the doc in the same change as the code** it describes. A change that contradicts
  a doc either fixes the doc or is wrong.
- **Record decisions as a table**: decision | rejected | why. Don't relitigate a recorded
  decision without saying so.
- **Mark what isn't settled**, never invent an answer:
  - *(ask)*: a product question for the user;
  - *(confirm)*: a proposed answer awaiting a yes;
  - *(decide)*: an engineering choice still to make;
  - *(proposed)*: written down, not yet agreed;
  - *(release: decide)*: an engine requirement whose release is undecided.
  Each document keeps its open questions in its last section.
- **Section numbers, fact numbers, flow numbers and part letters are stable**: others cite
  them ("CATALOG-DESIGN §3 fact 16", "flow 58", "part L"). Never renumber; retire an item
  with a note instead.
- **Cite as `DOC §N`** and link with relative paths.
- **One home per fact.** Say a thing once, in the most specific document, and link to it.
  Guides summarise and link; they don't copy specs.
- **Plain words**; "Last updated: YYYY-MM-DD" under the title of every spec and guide.

---

## 7. The first platform

The first version of the platform was built on a third-party commerce framework. Everything
in its documents that
still holds was ported here on 2026-09-28: AUTH-PLAN and its ARCHITECTURE §4 into
`api/ACCESS.md`, SAAS-PLAN into `api/SAAS.md`, DESIGN-BRIEF, CATALOG-DESIGN-PROMPT and
OFFERS-DESIGN-PROMPT into `ui/store/`. Its repository was then removed from the workspace
and is **not a reference any more**. Citations such as "the first platform's AUTH-PLAN §8.5"
are history, kept to explain a decision; this repo's documents are the only source.
