# SAAS.md: the platform layer

The specification of the SaaS layer, `apps/api/src/saas/` ([README.md](README.md) §3): partners, merchants' accounts, plans and entitlements, "Publish now" allowances and the
publish schedule, billing, provisioning, domains, storefront publishing, the AI designer, the
fleet, support access, the activity (audit) log ([LOGGING.md](LOGGING.md)) and the platform metrics. It sits above the commerce
engine (`src/engine`) and below the entry points (`src/apis`, `src/hooks`, `src/jobs`). It was
ported from the first platform's SAAS-PLAN (with the job, domain and
`ai_run` parts of its ARCHITECTURE) on 2026-09-28, with
framework, AWS and tRPC facts replaced by engine facts. Where this document disagrees with
[../ARCHITECTURE.md](../ARCHITECTURE.md) or [../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md),
those two win.

**Status: specification only.** `apps/api/src/saas/` is an empty folder. Nothing below is
built; which release each part ships in is **(release: decide)** unless it says otherwise.

Last updated: 2026-12-24 (#2140: the house partner's names on `shopevy.com`, §3.5; production and dev share `shopevy.com`'s Cloudflare for SaaS, `-dev` custom hostnames, the re-check's current target and the house portal on the zone, §8). Before: 2026-12-23 (#2139: slugs ending in `-dev` reserved, §4.1). Before: 2026-12-23 (#2137: the email sender's records on the sender domain, §3.6). Before: 2026-12-22 (#2131: a skipped logo step also lets `chooseTemplate` start, §5). Before: 2026-12-21 (#2107: dev moved to `shopevy.com`, its hosts `*-dev`). Before: 2026-12-18 (#1949: the Owner adds the card in the trial and updates it later, nothing charged; no Remove, §7.4, §7.5). Before: 2026-12-18 (#1855: a retired plan can be edited and made live again, cancelling a store move still to come, §6.3). Before: 2026-12-17 (#1862: a plan paid for in the trial starts and is first charged when the trial ends, §7.4, §7.5). Before: 2026-12-14 (§7.6: a partner picks Razorpay or Stripe per plan currency; a switch moves the stores on the other one). Before: 2026-12-09 (#1939: a partner's scheduled plan move takes effect at its date for a store no subscription pays for, and wins over the free plan at a trial's end, §4.2, §6.3). Before: 2026-12-08 (#1843: a smaller plan pauses what its switches gate, a custom domain after 30 days, §6.2, §8). Before: 2026-12-08 (#1842: a smaller plan pauses the live offers, currencies and languages over it, and the Owner chooses what stays, §6.2). Before: 2026-12-08 (#1942: a partner's Change plan made now tells the Owners what changed, by email and a portal banner until one dismisses it, §6.2). Before: 2026-12-08 (#1943: a merchant pays a plan in any currency but INR through the partner's own Stripe, §7.5). Before: 2026-12-07 (#1841: a smaller plan pauses the staff, suppliers and riders over it, and the Owner chooses who stays; a partner's Change plan runs the same keep step, §6.2). Before: 2026-12-07 (#1840: a partner's Change plan pauses what is over the new plan too, §6.2). Before: 2026-12-07 (partner sign-up proves the Owner's number and starts with a copy of Shopevy's default plan, §3.2). Before: 2026-12-07 (partner self sign-up; Go live replaces Submit for approval and Admin's approval, §1, §3.1, §3.2, §13). Before: 2026-12-03 (#1894: a Super admin's Extend trial reopens a trial that ran out, §4.2). Before: 2026-12-03 (#1879: only a Live plan holds its name; drafts and retired plans may share one, §6.1). Before: 2026-12-01 (#1837: a self-signup store starts its trial on the partner's default plan, else the cheapest live plan, §4.1; the default can't be retired, §6.3). Before: 2026-11-30 (the partner console offers a choice of colour themes; the API still stores and checks the two colours, §3.3). Before: 2026-11-30 (#1487: what a publish carried stops waiting once it is live; changes made during it wait from its freeze; the bar never names a past automatic publish, §9.1). Before: 2026-11-27 (#1759: a Razorpay plan payment's invoice is Razorpay's own, recorded in Billing › Invoices, §7.4). Before: 2026-11-26 (#1744: a merchant pays its partner for its plan through the partner's own Razorpay, §7.4; §14's question on how the platform learns a store's status is answered). Before: 2026-11-26 (#1743: every partner bills its own merchants; Shopevy no longer bills them on a partner's behalf, §7.1). Before: 2026-11-26 (the scheduled domain check also takes portal hosts and merchant domains Cloudflare is still verifying or issuing, §8). Before: 2026-11-24 (#1579: once a partner's Email sender is live, its stores' email comes from it, §3.6). Before: 2026-11-18 (#1581: answerDesignQuestions and changeDesignPlan take a required `run` and start a `DesignRun` too, §9.2). Before: 2026-11-18 (#1563: askDesign and buildDesignPlan take a required `run` and start a `DesignRun` Workflow, read by `designRun`, §9.2; a DeepInfra key's models come from its own list on every call, `/api/v1` and a DeepInfra fallback included, §9.3). Before: 2026-11-17 (#1537: chooseTemplate later brings the template's own images, §9.2). Before: 2026-11-16 (#1506: the number step only while the partner's WhatsApp is on, its code by WhatsApp first and by SMS on request after 20 s, built, §4.1). Before: 2026-11-16 (with Gaurav, not built yet: a portal code goes by the partner's WhatsApp on Meta's Cloud API first, by SMS on request after 20 s; sign-up asks for a number only while the partner's WhatsApp is on, §4.1). Before: 2026-11-13 (DeepInfra's models only from families that call tools, §9). Before: 2026-11-13 (`OUT_OF_CREDIT` for a provider account out of credit, and a model that can't see images gets a note in place of each, §9). Before: 2026-11-13 (a failed tool result reaches the OpenAI formats as `Error:` text, §9.3). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`). Before: 2026-11-11 (#1416: the upgrade's commit refreshes the repo's template files from the new core, §10). Before: 2026-11-10 (#1406: a new store's default Cash on delivery and flat rate, §5 step 2). Before: 2026-11-08 (#1340: `store.domain_connected_at`, §8). Before: 2026-11-06 (#1316: a lost or crashed upgrade pins its store, `upgrade_stuck` and `upgrade_crashed`, §10). Before: 2026-11-06 (#1312: the Admin API's `coreRolloutStores` and the paused-rollouts badge, §10). Before: 2026-11-05 (#1243: a vague request's questions, plan and page-by-page build, one prompt unit with a run per page, §9.2). Before: 2026-11-05 (#1241: the studio's container stops when unused and wakes on `studioActivity`; a change's save follows the frame's swap, §9.2). Before: 2026-11-05 (#1238: the AI designer answers with edits, and its prompt is cached and priced at the cache rates, §9.2, §9.3). Before: 2026-11-05 (#1242: the AI designer's store summary and lookups, §9.2). Before: 2026-11-05 (#1237: the studio's live progress socket, §9.2). Before: 2026-11-02 (#1008: a new store's Owner is no longer held at enrolment, §5). Before: 2026-11-01 (#1107: portal hosts reach the API's default fetch, so its placement applies, §8). Before: 2026-10-31 (a release starts its own rollout, §10). Before: 2026-10-30 (the studio's `askDesign` mode, `cancelDesign`, `importDesignImage`, stock photos and the AI's photo tools, §9.2). Before: 2026-10-29 (#872: dispatch measurements, §12). Before: 2026-10-24 (#895: the house partner is refused only the fallback origins under `edge.`, not the whole environment zone, §3.5). Before: 2026-10-23 (#890: the house partner may add its `dripfunnel.ai` names, §3.5). Before: 2026-10-22 (own_delivery, riders and own_apps plan settings, §6.1, proposed). Before: 2026-10-21 (#428: two edge targets, store-proxy in prod). Before: 2026-10-18 (#790: the one secret a store repo reads is the org's `GHCR_PULL_TOKEN`, for the build image's pull). Before: 2026-10-15 (with Gaurav: every store's free addresses on `my-store.one` by its platform-unique `slug`, the partner's shop wildcard and #519's per-store hostnames removed in #744 and #745, §3.5, §4.1, §5, §8). Before: 2026-10-15 (#720: Remove address in the partner console, §5). Before: 2026-10-14 (#730: Retry and Undo of a failed `create-storefront` job, §5). Before: 2026-10-13 (#637: the portal host lookup kept 60 s in the cache, §8). Before: 2026-10-12 (#485: the upgrade bot, §10). Before: 2026-10-12 (#471: the merchant's domains on the Store API and the primary address, §8). Before: 2026-10-11 (#317: `cache.purge` delivered; before it #518: the partner preview address retired in the code, previews found by
`storefront.preview_key`). Before: 2026-10-09 (#520, with Gaurav: public store repos built by GitHub Actions, files in R2
served by the edge Worker, previews on `webpreview.store` (since moved), drafts private until their publish is live; #493: no
in-app purchase in the merchant mobile app).

---

## 1. Decisions

Recorded so they aren't relitigated.

| Decision | Rejected | Why |
|---|---|---|
| **A repo per store**, created when the merchant first picks a template; **the AI writes the store's theme code** (`src/theme/**`, `content/**`, `routes.json`) behind a file allowlist, a code validator, sealed components and gates; each change that passes is a commit in the store's private draft, pushed to its **public** repo once its publish is live (decided 2026-10-08 with Gaurav on #470, "Plan A"; public repos and drafts decided 2026-10-09, [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §1) | The AI editing a fixed site-data schema (`site.json`; decided earlier the same day, reversed); a design tree or HTML blocks | Merchants want any design they can describe or show; every schema caps that. Logic stays in core and the engine, and the walls don't depend on the AI behaving ([../storefront/ARCHITECTURE.md](../storefront/ARCHITECTURE.md) §1, §3). |
| **AI changes run in Cloudflare Containers**: one container per store with a studio open, held by one Durable Object per store that runs one change at a time (decided 2026-10-08 on #470). **Publish builds run in the store repo's locked GitHub Actions workflow**, inside the build image (a private ghcr package, pulled with the org's `GHCR_PULL_TOKEN`, #790), and upload to R2 through credentials minted after a GitHub OIDC check (decided 2026-10-09 with Gaurav) | GitHub Actions for AI changes (decided 2026-10-05 on #284; 30–90 s per change); builds in a container pool (2026-10-08, replaced); a third-party sandbox | Seconds per change, beside R2 and the Worker, and stores never share a machine ([../storefront/AI-STUDIO.md](../storefront/AI-STUDIO.md)). Builds cost nothing on public repos, and no repo holds a secret but the image pull token ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §1). |
| **Nothing reaches live that hasn't passed**: a deterministic build, a full gate, an atomic deploy, post-deploy checks and automatic rollback; repairs and bisecting before refusing; repairs and gate runs at the platform's cost (decided 2026-10-08 on #470) | Build on publish and hope | A failure leaves the live site as it was and never costs the merchant ([../storefront/ARCHITECTURE.md](../storefront/ARCHITECTURE.md) §4.2). |
| **Commerce in a versioned package**, `@shopevy/storefront-core`, which store repos pin (the build image has it preinstalled) | A `core/` folder in each repo guarded only by a CI path check | The AI can't edit a dependency, and a fleet upgrade is a version bump instead of a merge into 1,000 diverged folders (§10). The path check stays as a second line. |
| **Live storefront is a static build on Cloudflare**; preview is a client-rendered SPA | One runtime multi-tenant server-rendered storefront | Static plus edge is fast and cheap; SSR would trade that away. The cost is fleet maintenance and build volume, which §9 and §10 exist to control. |
| **A partner is a row above stores**, and Shopevy is the **house partner**, configured on the same screens | Shopevy special-cased; per-partner deployments | One code path for every partner; the house partner differs only in a badge and in not being deletable (CONSOLE-DESIGN §8). |
| **One partner, one brand, one look, one portal host** | Several brands per partner | Decided in [../USERS-AND-DOMAINS.md](../USERS-AND-DOMAINS.md) §2. |
| ~~**Partners are invite only**~~ (2026-09-29). **Replaced 2026-12-07 (Gaurav): partners sign up on `platform.shopevy.com`, or Admin creates them, and go Live themselves once the go-live checks pass**; no KYC or contract step, staff are emailed and can pause (§3.2). The row's rejected option and reason below are 2026-09-29's | Partner self-sign-up on `platform.shopevy.com` | Every partner is a business relationship Shopevy has already started, so there is no public sign-up to abuse or screen. The partner still does its own setup; approval is where contract, KYC and billing are checked (USERS-AND-DOMAINS §3). |
| **Provisioning is a Cloudflare Workflow** with a compensation per step, mirrored in the `job` table | A polling job runner; one database transaction | Workers have no always-on process. Provisioning spans Postgres, GitHub and Cloudflare, so no single transaction covers it; failure midway is normal and must leave nothing behind (§5). |
| **Plans and entitlements are a first-class, server-enforced model** | Feature checks scattered through the UI | Hiding a button is not access control. Every limit is checked where the write happens (§6). |
| **Platform billing is its own Stripe Billing integration**, separate from merchants' checkout payments | Reusing the checkout payment adapters | Checkout Stripe takes shoppers' money on each merchant's own keys; platform billing charges partners and merchants. Mixing them mixes two ledgers. |
| **Custom hostnames through Cloudflare for SaaS** | AWS ACM + CloudFront (built in the first platform) | The whole platform is on Cloudflare ([../ARCHITECTURE.md](../ARCHITECTURE.md) §1). The verify, certificate, live flow and the portal's step-by-step experience carry over (§8). |
| **A GitHub App** for every repo operation, short-lived tokens per request, used by the platform only (never inside a sandbox). A store repo's build proves itself with GitHub OIDC and holds no upload token (decided 2026-10-09); its one secret is the org's read-only `GHCR_PULL_TOKEN` (#790) | A personal access token per store; a Cloudflare token in each repo's secrets | A token per store means a secret per store; it breaks long before 1,000 stores. Done before onboarding in volume, because retrofitting credentials across a live fleet is much harder. |
| **Catalogue changes don't rebuild on every edit**; they are published by "Publish now" (limited per plan) and an automatic schedule | Rebuild on every product change (the old deployment tracker) | Build volume would dominate cost at 1,000 stores. New pages still work at once through a client-rendered fallback (§9). |

---

## 2. The hierarchy and table scope

```
Platform (Shopevy staff, admin console, Admin API)
  └── Partner (a white-label reseller, or Shopevy as the house partner; platform console, Platform API)
        └── Store (one merchant's store; merchant portal, Store API)
              └── Vendor (a supplier inside a store; UI word "Supplier"; seller_id)
```

- **A store belongs to exactly one partner** (CONSOLE-DESIGN §3 fact 21). Moving it is a
  guided, audited, second-approver flow (§4.4).
- **Vendors belong to a store, never to a partner.** They have no billing record, no repo and
  no build; the SaaS layer only counts them (CONSOLE-DESIGN §3 fact 15).
- **Customers are per store** (USERS-AND-DOMAINS §1) and are the engine's concern, not this
  layer's.

Every table declares its scope; none is "global by accident" (PLATFORM-PROMPT §5.1; the lesson
of SAAS-PLAN §11.3: which rows are tenant-scoped must be declared, not discovered). The SaaS
layer's tables, by scope:

| Scope | Tables (proposed names) | Read and written through |
|---|---|---|
| **Platform** | `staff_user`, platform settings (automatic publish interval, entitlement ceilings, feature flags), `core_release`, storefront templates, integration credentials (references only) | Admin API only |
| **Partner** (`partner_id`) | `partner`, `partner_user`, `partner_look` (versioned), `partner_words`, `partner_domain`, `partner_email_sender`, `email_template`, `plan`, `plan_entitlement`, `plan_price`, partner billing account and invoices | Platform API for that partner; Admin API for staff |
| **Store** (`store_id`, with its `partner_id` for account-level reads) | `store` (with `partner_id`), `store_subscription`, `store_limit_override`, `store_trial_extension`, `store_usage` (DATA-MODEL §2.4), `custom_domain`, `storefront` (repo, hosting target, core version, publish state), `publish_run`, `ai_run`, `support_session`, `job` rows for the store (the merchant's support-access consent is the `store.support_access_allowed` column, DATA-MODEL §2.1, not a table) | Store API for the merchant; Platform API at account level for its partner; Admin API for staff |
| **Store and seller** | None of its own. Audit entries and usage attributed to a vendor carry `seller_id` for filtering | n/a |
| **Cross-scope, append-only** | `activity_log` (actor, partner, store, seller, customer where relevant; [LOGGING.md](LOGGING.md)), `billing_event` (Stripe event ids), `job` (platform-wide rows such as fleet rollouts carry no `store_id`) | Written by the SaaS layer only; read per scope |

A partner reads its stores **at account level**: plan, status, usage, domains, provisioning and
publishing state, never catalogue, orders or customers (USERS-AND-DOMAINS §4). The scoped data
layer enforces that as a scope, not as a UI choice.

---

## 3. Partners

### 3.1 Lifecycle

| State | Meaning | Merchants can sign up | Portal host serves |
|---|---|---|---|
| **Draft** | Signed up, setting up | No | A "not open yet" page |
| **Awaiting approval** | Retired 2026-12-07: Go live passes through it in one transaction (§3.2). Only partners submitted before then wait here, for Admin's approval | No | The same |
| **Live** | Approved | Yes | The portal in the partner's look |
| **Paused** | No new merchant signups; existing stores run normally | No | The portal, sign-up closed |
| **Offboarding** | Stores being moved to another partner or closed | No | The portal |
| **Closed** | No stores remain | No | Nothing |

What happens to a closed partner's stores is contractual and open (§14). The house partner
can't be paused, offboarded or closed.

### 3.2 Onboarding

Self sign-up or Admin's invitation (USERS-AND-DOMAINS §3, decided 2026-12-07):

1. **The partner signs up** on `platform.shopevy.com/sign-up`: company name, their name, work
   email, mobile number (E.164) and country (one Shopevy sells in). `POST /api/auth/sign-up`
   answers every valid form alike. **While the house partner's WhatsApp sends codes, the number is
   proved first** (decided 2026-12-07, Gaurav, as merchant sign-up's is, §4.1): the form is held
   in `partner_signup` for a day and answers a token; `sign-up/send-code` sends a code from the
   house partner's WhatsApp, by SMS on request after 20 seconds (three per number a day, 200 an
   hour, logged in `signup_text` under the house partner); `sign-up/verify` takes it (five tries)
   and queues the sign-up with the number verified. With that WhatsApp off the form queues it at
   once, the number unverified. Either way only `partner_signup.request` is queued; its deliverer
   makes the `partner` (Draft), its Owner (`partner_user`, invited, with the number) and the
   Owner's invitation (`invited_by_kind` `self`), marks the company item done, **copies
   Shopevy's default plan** (the house partner's default, else its cheapest live plan) as the
   partner's own Live default plan with "Powered by" removal off (only a contract allows it,
   §6.1; decided 2026-12-07, Gaurav), logs `partner.created` as the Owner and `plan.created` as
   the job, and sends the `partner-sign-up` email. A name another partner holds becomes the first free "Name (2)"…
   (the Owner renames it in Settings); an email already on three partners' teams makes nothing
   (ACCESS §2). Rate-limited per address and per email. **Or Admin creates the partner** in the
   Admin API (Partner manager or Super admin): name, Owner email, country, and the Owner gets
   an invitation from Shopevy. Either way the Owner accepts on `platform.shopevy.com`,
   sets a password and 2-factor, and signs in. Admin can resend an invitation; the old link
   stops working.
2. It works through a **checklist that can be saved and resumed** (CONSOLE-DESIGN E1): partner
   details, look, words, portal host, email sender domain,
   plans and prices, billing with Shopevy. Each domain shows the records to add and live
   status. It can start from a copy of the house partner's offer (E2).
3. It **goes live** (`submitForApproval`, the name kept for the API's callers). **Go-live
   checks** run first and each failure links to its fix (E3): portal host live, email domain
   verified (or the fallback sender accepted), at least one priced plan, legal pages set. (A
   test signup was dropped from the checks on #421: sign-up opens only once a partner is Live,
   so it could never pass.) When they pass, one transaction moves the partner Draft → Awaiting
   approval → Live (the first keeps who submitted and when; migration 0445 lets a partner make
   the second itself), logs `partner.went_live`, purges the portal host's cache and emails every
   active Super admin and Partner manager (`partner-went-live`). Merchant sign-up opens on its
   portal host at once.
4. ~~**Admin approves**~~ Retired 2026-12-07: no approval, KYC or contract step. Staff can still
   pause a Live partner (§3.1), and set its contract from its page. Admin's Approve and Send
   back stay for partners submitted before then; removing them is a card of its own.
5. **Staff-assisted onboarding** (decided 2026-09-29): Partner managers and Super admins can
   do any or all of steps 2 and 3 for the partner, including going live, through a
   **setup session** into the partner console (ACCESS §8.2). It uses the same screens and
   the same go-live checks, needs no partner user to exist, and every write is attributed
   to the staff member. At creation, staff choose whether to send the Owner invitation now
   or hold it until the setup is done (decided 2026-09-30, per partner). The partner's payment method and payout
   details are the one exception: only a partner user can enter them. They aren't go-live
   checks, but payouts wait for them.

Partner users hold one of **Owner, Admin, Support, Finance, Read-only** (decided 2026-10-01 on #109);
their permissions are fixed sets in code, as for merchants ([ACCESS.md](ACCESS.md)).

### 3.3 Look

Design tokens applied to the portal and to emails before anything renders, including sign-in,
sign-up, password reset and invitation emails (CONSOLE-DESIGN §3 facts 4, 17; part F):

- name, logo (light and dark), mark and favicon, primary and accent colours, font, corner
  style, sign-in background;
- the merchant mobile app's icon, Android icon foreground and splash, which each partner's app
  build takes (#495; mobile-app/merchant/BUILD-CHECKLIST §2);
- **contrast checked to WCAG AA before saving**, with an explanation when a colour fails; the
  partner console picks the two colours from themes that pass (ui/platform/FIRST-RELEASE §8.1);
- **versioned**: every change is recorded, can be rolled back, and can be scheduled (F8)
  (`partner_branding`, built on #211, DATA-MODEL §2.5; publishing is #162);
- resolved **by hostname** at the edge of every request, cached with explicit invalidation on
  change (PLATFORM-PROMPT §5.3).

### 3.4 Words

Product name ("Northstar Shops"), support email and URL, help centre, terms, privacy policy,
data-processing agreement (an **Impressum** too where the law requires one: a partner in DE, AT
or CH, built on #162), and the **"Powered by Shopevy"** line: on, off, or by the
partner's plan with Shopevy (fact 18). Whether a partner may hide Shopevy everywhere is
open (§14). Email templates (verification code, invitation, password reset, trial ending,
payment failed, store suspended, receipts) are editable in subject and a small set of blocks,
per language *(ask which languages)*, with variables shown as chips (F6). "Continue with Google" on
the portal uses the partner's own Google client, set on Settings › Integrations, and shows only
while it is on (THIRD-PARTY-ACCESS §2.9, ACCESS §2; #1046).

### 3.5 Domains

A partner owns two kinds of hostname (USERS-AND-DOMAINS §2), both verified through §8:

| Hostname | Example | Records |
|---|---|---|
| Portal host | `store.<partnerdomain>` | CNAME to our Cloudflare for SaaS target, plus verification |
| ~~Preview wildcard~~ | ~~`*.preview.<partnerdomain>`~~ | Retired: previews are on `{key}.webpreview.store` (decided 2026-10-09; now `{slug}-preview.my-store.one`, [../storefront/PREVIEW.md](../storefront/PREVIEW.md)). Removed on #518: migration 0232 deleted every preview row and narrowed `partner_domain.kind` to portal, shops and email (then to portal and email, below), and the Platform and Admin APIs refuse kind `preview` as `INVALID_INPUT` |
| ~~Shop wildcard~~ | ~~`*.shops.<partnerdomain>`~~ | Retired: every store's live address is `{slug}.my-store.one` (decided 2026-10-15, USERS-AND-DOMAINS §2). Removed on #745: migration 0355 queued `domain.remove` for each registered store host, deleted the `shops` rows, their records and the `wildcards` setup items, and narrowed `partner_domain.kind` to portal and email; the Platform and Admin APIs refuse kind `shops` as `INVALID_INPUT`, and the checklist has eight items without the wildcards. Partners are not emailed about it |
| Email sender domain | `mail.<partnerdomain>` | SES DKIM, SPF, DMARC (§3.6) |

The house partner uses the same pattern on `shopevy.com` (#2140; `dripfunnel.ai` before): Add an address accepts Shopevy's
own `shopevy.com` names from the house partner (`partner.is_house`) only, except its apex and exactly `www.`, `admin.`, `platform.` and `hooks.` (names beneath them, such as `x.admin.shopevy.com`, are allowed), any name whose first label ends in `-dev` (dev's), and the fallback origins under `edge.` on
the environment's zone; `dripfunnel.ai`, its mail and `.net` names stay refused to everyone; every other partner is refused `DRIPFUNNEL_DOMAIN` (ui/platform/FIRST-RELEASE.md §9.2). Changing a live portal host keeps
the old one redirecting for a period *(ask how long)* (F4).

### 3.6 Email sender

Email is sent through **Amazon SES** from the partner's own verified sender domain. Until the
DKIM, SPF and DMARC records verify, email goes from a **fallback sender** on a Shopevy
domain with the partner's name as display name (fact 6). The partner console shows each
record's status and offers a test send (F5). Every email a merchant, vendor or customer
receives uses the partner of the store (or portal host) it concerns, never another partner's.

**Built on #274** (`saas/email`, `jobs/queues/deliverers/email.ts`):

- **Who speaks.** Email to partner users and staff (invitations, resets, lock, domain and
  billing notices) comes from Shopevy, in Shopevy's look, since both consoles are
  Shopevy-branded. Email to merchants (plan changes, suspension, restore) comes from the
  store's partner, in its live branding: product name, primary and accent colours, its support
  contact (never Shopevy's), and "Powered by" unless the partner's setting is off (§3.4). No logo
  until brand files have a public address.
- **From.** Once the partner's Email sender is **live**, every email for its stores (shoppers', merchants'
  and vendors') comes from `no-reply@<that address>` in the same display name (#1579). Otherwise, and when SES
  refuses that address (its domain isn't verified as an SES identity), the email is sent at once from the fallback
  `no-reply@<label>.<SES_SENDER_DOMAIN>` (THIRD-PARTY-ACCESS §2.4) and the refusal is logged
  (`email_sender_refused`), so nothing is lost; the label is that of the partner's portal host, else its email host.
  A partner's address is never used for another partner's stores, and Shopevy's own email stays on
  `no-reply@<SES_SENDER_DOMAIN>`. *Not built yet:* Shopevy verifies each partner domain as an SES identity by hand
  in the SES console; creating the identity through the SES API and showing SES's records in Domains is a later card.
- **The sender's records** (#2137) are on the environment's sender domain, as the portal CNAME is on `EDGE_ZONE`:
  SPF `v=spf1 include:spf.<sender domain> ~all`, DKIM CNAME `df1._domainkey.<host>` → `df1.dkim.<sender domain>`,
  DMARC `v=DMARC1; p=quarantine`; the sender domain is the one email goes from (`SES_SENDER_DOMAIN`, `mail.localhost`
  with the local stand-in). Shopevy publishes those two names and sets each partner identity up with the `df1` key
  (THIRD-PARTY-ACCESS §2.4). With no sender domain an email sender is refused `EMAIL_NOT_SET_UP` and no fallback is shown.
  An address keeps the records it was given: one added before #2137 still asks for `dripfunnel.net`, and is re-added to
  get these.
- **Recipients.** Domain live: the Owner. Card declined and payout account failed: the Owner
  and every active Finance user. Store notices: the store's Owners.
- **Links** are minted when the email is sent, in the transaction that sends it.
- **Merchant links** (store invitations, password reset; #290) lead to the partner's live portal
  host; until it has one, the email waits, checked hourly and never counted toward giving up (`NotYet`). An invitation to an account that
  already has a password links to `/join`, any other to `/accept-invite` (ACCESS.md §6.2).
- **Suppression.** An address SES reports as a permanent bounce or a complaint gets no merchant
  notice again. Account email (staff and partner invitations, password reset, lock notice) is
  still sent: it is asked for, and one that never arrives locks someone out; SES's own
  account-level suppression still stops dead addresses. The list holds an HMAC of the address
  under `EMAIL_SUPPRESSION_KEY` (migrations/0034): pseudonymous, and unreadable without the key.
- **Shoppers** (#312) hear from the store: its name as the sender's, its partner's colours and "Powered by", and the
  store's contact email as the support line; the order confirmation and the shipping news (FIRST-RELEASE §19, SAPI 13).
- **Language:** English only until partners or stores have one.
  The confirmation sets out the lines, subtotal, delivery, discount, GST/VAT, gift card and total, the delivery address
  and the way of payment, and where R2 is bound a **Download invoice** button: the GST/VAT invoice issued just before it
  (DATA-MODEL `order_document`), at a signed link good for 30 days, never attached. It and the invoice wear the shop's own
  colour and logo where Storefront › Brand sets them.

---

## 4. Merchant accounts

### 4.1 Signup

A merchant signs up on the partner's portal host, in its look, **or the partner creates the
merchant** from the platform console and the Owner receives an invitation to set a password
(never a password by email). Either way the store is provisioned automatically (§5). Sign-up
is open only while the partner is Live. Signup answers live in a `signup` row between steps
(the password kept as its hash, never reversible, decided on #290); nothing else exists until
provisioning starts, and the row is deleted once the store exists, or by the cron a day after
it was started. **Built on #290** (`apis/store/signup.ts`): name, email and password; a code
emailed when the email is sent (made for every sign-up, so the next step answers alike; an
address that already has an account is emailed how to sign in instead, without it); starts
capped per typed address, per client address and per partner (500 an hour); store name, web address and country (the partner's live plans'
currencies decide which countries, the country decides the currency; the step starts on Cloudflare's country for the request
(`suggestedCountry`, when offered), else the browser's time zone's, else the United States, else the first offered); a code to the number (three per sign-up in ten minutes, three per number a day, 200 per partner an hour, WhatsApp and SMS counted together); then
steps 1–3. **The number step only while the partner's WhatsApp is on** (decided 2026-11-16 with Gaurav, built on #1506): its
code goes by WhatsApp first, by SMS on request after 20 seconds ([ACCESS.md](ACCESS.md) §4). `sign-up/store` answers
`step: 'phone'` with `codeChannels` while the partner's WhatsApp is on; with it off it makes the store there and then, with no
number, and answers as `verify-phone` does (`step: 'done'`, the `storeId`, the session cookie). `send-phone` and `verify-phone`
are refused `STEP_SKIPPED` while it is off; a sign-up held at the number when it went off posts the store step again. The
Owner adds a number later in My profile. The store starts in Trial on the partner's **default plan** (`partner.default_plan_id`,
set on the Plans list, built on #1837) when it is live with a monthly price in that currency, otherwise on the cheapest live plan
in that currency (decided on #290), for the plan's trial days or 14 when it sets none. A signed-in merchant's next store
(#1136) is made the same way. Signup, like every account endpoint, responds identically
whether or not the email has an account ([ACCESS.md](ACCESS.md)).

**Create another store** (#1136, `apis/store/newStore.ts`): a person already signed in on the portal, in any role
(Owner, Manager, Staff or supplier), opens another store under that partner as its Owner. `POST /api/auth/new-store/options`
answers step 3's countries; `POST /api/auth/new-store` takes step 3's store name, web address and country, checked as
sign-up checks them, and provisions the store for the existing account in one transaction, with no texted code. Each
store starts its own trial as a sign-up does. **At most five per person** (decided 2026-11-01, Gaurav, replacing one a
day): both routes answer `STORE_LIMIT` (403, with the `limit`, which the portal states) once the person is the active Owner of five stores that aren't Closed,
however they were made, and the portal asks them to contact the partner's support, who can create the next one from the
partner console's Create store, which this limit doesn't touch. A lock per person makes parallel requests wait for each
other, so they never pass the limit between them. Refused `SIGNUP_CLOSED` while the partner isn't Live, `FORBIDDEN` in a support session, and
`RATE_LIMITED` by the attempt throttle on the person's requests or past 500 new stores under the partner in an hour.
A retry within 10 minutes answers the store it already made. The new Owner goes straight in: 2-factor is optional
(ACCESS.md §4, #1008).

**The web address is the store's `slug`** (decided 2026-10-15 with Gaurav, USERS-AND-DOMAINS §2):
the field is filled in from the store name and can be edited, the store is at `{slug}.my-store.one`
and its preview at `{slug}-preview.my-store.one`, and the slug never changes afterwards. The partner
console's Create store asks for it the same way. The format and reserved names are signup's
today (`apis/store/signup.ts`: up to 40 of `a-z`, `0-9` and inner `-`), plus any slug ending in
`-preview`, which would take another store's preview host, or in `-dev`, the names dev's shops answer
on the same domain (#2139). What changes is the scope: a slug is
**unique across the platform**, against every store and every sign-up in progress, not only the
partner's. A taken or reserved one is refused as today's `SUBDOMAIN_TAKEN` with two free
suggestions, never saying which store holds it. `store.code` stays as it is (unique per partner,
DATA-MODEL §2).

### 4.2 States

| State | Set by | Portal | Storefront |
|---|---|---|---|
| **Trial** | Signup; ends at `trial_ends_at` | Full use within the plan | Live |
| **Active** | A paid subscription | Full use | Live |
| **Past due** | A failed payment (billing webhook) | **Sign-in works, reads work, writes are blocked** with a clear notice and the way to pay (Owner); the store's suppliers keep their stock and shipping going and aren't told (below) | **Keeps selling** as normal (decided 2026-10-05 on #284) |
| **Suspended** | A person: Admin, or the partner (confirmed 2026-09-30: a partner's Owner and Admin may suspend and restore their own merchants, ACCESS §5.3), with a required reason; or dunning, **after 14 days past due** (decided 2026-10-05 on #284) | Sign-in shows why and whom to contact: **the partner's support, never Shopevy's** (decided 2026-09-30), so white label holds; no writes | A degraded page served by an edge rule, without a rebuild. It tells shoppers to contact the store and carries no Shopevy contact route |
| **Cancelled** | The Owner, or the end of billing | Read-only until the period ends, then export only | Live until the paid period ends, then offline; kept 90 days (decided 2026-10-05 on #337) |
| **Closed**, shown as **Archived** | Staff or the partner, after export is offered: **Archive store** (built on #1056) | Gone | Gone; repo and assets kept **90 days**, then deleted (decided 2026-10-05 on #337) |

The row keeps the facts of each state (DATA-MODEL.md §2.1, built on #32); a suspended store
remembers the status it had, so Restore returns to it exactly (decided on #20).

- **Past due blocks writes, never sign-in** (PLATFORM-PROMPT §2 item 7). The gate is applied
  once, in the Store API's resolver scope, from the subscription status cached on the
  session and invalidated by the billing webhook. The store's **suppliers keep working** while it
  is past due (stock, shipping) and aren't told about its billing (decided 2026-10-05 on #337,
  Store FIRST-RELEASE §1). Built on #295 in the Store API's access policy: a supplier's
  `storeState` isn't read-only, and its stock, warehouse and fulfilment writes go on; its other
  writes (its products, its team) wait as the merchant's do. A cancelled store is read-only for everyone.
- **Past due, suspended, cancelled and closed are never confused** on any screen
  (CONSOLE-DESIGN §8). Suspended is a person's decision; past due is a billing fact.
- Every state change writes an audit entry and an outbox event (email to the Owner, cache
  purge of the storefront's degraded rule).
- **Built on #329, part 2**: `cancelStore` (the Owner's, also through staff impersonating them or a support session allowed to write, ACCESS §8, §8.1, #1344) makes the store
  cancelled and read-only at once. A paid plan ends at its period's end through Stripe's
  `cancel_at_period_end`, and the Shop API keeps selling until `cancel_at`; a trial or a free plan
  ends at once. The Owner gets `store-cancelled`, which says the data is kept 90 days, and
  `exportStoreData` works while read-only. The cron ends each trial past `trial_ends_at` with no plan
  chosen (one paid for is its provider's to end, §7.4): it moves to the partner's free plan in the store's currency, with Choose what to keep
  applied (§6.2), or becomes past due where the partner has none. Each store ends in its own
  transaction, and one that fails goes behind the others in the next run. A partner's move scheduled for the
  trial's end or earlier (§6.3) wins over the free plan: the trial step leaves that store to the move step, which runs
  first (#1939). *Decided here*: that past-due
  store may still choose a plan while read-only, since paying is how it leaves (ui/store
  FIRST-RELEASE.md §3.3). The 90-day deletion is Closed's, not built here.
- **A lapsed trial can be reopened** by a Super admin's Extend trial (ui/admin/FIRST-RELEASE.md §5.3): a store past
  due because its trial ended with no plan, whose subscription no payment provider holds, goes back to Trial with
  the new end, and `past_due_since` is cleared. The partner console still extends trials only.
- **Archive, built on #1056** (decided 2026-10-31): a Super admin, or the partner's Owner or Admin for its own
  stores (never in an impersonation), archives a **Cancelled or Suspended** store with a reason and its name typed.
  A suspended store passes through Cancelled; either way it becomes **Closed**, with `closed_at` and `closed_by_label`.
  Any live Stripe subscription (a suspended store's, or a cancelled one still in its paid period) is cancelled at
  Stripe **first and at once, with no refund**, so a refusal there leaves the store as it was; then the subscription
  row ends. At once the store leaves its people's store lists, a session acting in it is refused, and its storefront
  and Shop API answer 404 (they already refuse Closed). The Owner gets `store-archived` in the partner's voice
  (archived, data kept 90 days, ask the partner's support for a copy); the storefront's lookups are purged; the
  activity log has `store.archived` with the reason. Both consoles keep listing the store as **Archived**. There is
  no way back. "After export is offered": a cancelled store's Owner had the export while read-only; a suspended
  store's asks the partner's support.

### 4.3 What the partner can do to an account

For its own stores only: change plan and entitlement overrides, extend a trial, suspend and
restore, see billing status, domains, provisioning, publishing and usage, create a merchant,
and open support access under §11. It can't change anything inside the store.

**Suspend and restore are confirmed** (2026-09-30, ACCESS §5.3: Owner and Admin): a partner
owns the commercial relationship with its merchants and often bills them, so waiting on a
Shopevy ticket to stop a non-paying merchant doesn't scale. A reason is required and the
action is audited, as for staff.

### 4.4 Moving a store to another partner

Rare and dangerous (fact 21): it changes the store's look, emails, portal host, plans, billing
and storefront subdomains. A guided Admin API flow that states each change, needs a second
approver, re-points hostnames, moves the subscription, and is recorded as one audited job.

---

## 5. Provisioning

**Signup is automated, with no staff, target under two minutes, and never leaves a half-made
store** (PLATFORM-PROMPT §2 item 8). The merchant sees a real progress experience driven by the
job's actual steps.

`jobs/workflows/provision-store.ts` runs it as a **Cloudflare Workflow**. Each step is
idempotent (a retry after a crash must not create a second store or repo), records itself in
the `job` table (`state`, `attempts`, `last_error`, compensation log), and registers its
compensation before moving on. On an unrecoverable failure the compensations run in reverse,
and the console offers **Retry** or **Undo and clean up** (CONSOLE-DESIGN K2).

| # | Step | Compensation |
|---|---|---|
| 1 | **Account and store**: the user (if new), the `store` row under the partner, the Owner `membership`, `store_subscription` in Trial on the chosen plan. One database transaction | Delete the store and its rows; delete the user only if this signup created it |
| 2 | **Defaults**: store settings from the partner's defaults for new stores (region, currency, languages, tax behaviour, units, sample product), default warehouse, a saved flat delivery rate of 0 and, in India, Cash on delivery live (0394). **Per-store rows only**, never a shared one (the first platform's `TaxRate` lesson) | Deleted with the store |
| 3 | **Hostnames**: none to register. The store's `slug` (§4.1), written in step 1, gives it `{slug}.my-store.one` and `{slug}-preview.my-store.one` on our own zone (decided 2026-10-15, [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §6, [../storefront/PREVIEW.md](../storefront/PREVIEW.md) §2); before it, `{shop}.shops.<partnerdomain>` registered per store (#519, removed on #745) and `{key}.webpreview.store` | None: the slug goes with the store |
| 4 | **Repo** (when the merchant first picks a template): the GitHub App creates an empty **public** repo with an opaque name in the `dripfunnel` org and copies `templates/storefront/` with the chosen template's theme and the locked build workflow into it through the GitHub API ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §3) | Delete the repo |
| 5 | **Store config**: generate `store.config.ts` (the public store key and the Shop API's path; hostnames, locales and currencies come from the Shop API at build, so a settings change needs no commit, decided on #316) and pin the current `@shopevy/storefront-core` version in `package.json`; the route shims are generated at build from `routes.json` (storefront ARCHITECTURE §2.2, decided on #316). **The repo holds no secret or variable of its own (the org's `GHCR_PULL_TOKEN`, #790, is the only secret its workflow reads), and one locked workflow** that builds inside the build image and uploads through GitHub OIDC ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §4); every Cloudflare credential stays with the platform | Revert the commit (removed with the repo) |
| 6 | **Hosting target**: the store's folder in R2, served by the edge Worker; nothing to create (decided 2026-10-09, replacing a Pages project per store: 100 projects per account; [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §1) | Delete the store's folders in both storefront buckets, and its draft, source bundles and snapshots in the drafts bucket (storefront LIVE-SHOP §4 step 11) |
| 7 | **First preview**: the template's ready-made preview bundle copied into the store's preview folder in R2 (seconds, no container; [../storefront/PREVIEW.md](../storefront/PREVIEW.md) §4), **confirmed complete** from the copy's result, not assumed (the first platform's gap at this step). The first live build is the merchant's first Publish (§9) | Delete the copied folder and the `design_draft` row: a failure at any of steps 4–8 undoes them all, so the store can try again (decided on #316) |
| 8 | **Done**: write `storefront.core_version`, `template` and the repo name, `repo_state = 'ready'`, emit `storefront.created` | n/a |

- Steps 1–3 make a usable store: the merchant can enter the portal once they finish. **Built on
  #290** (`saas/provisioning/provisionStore.ts`): all three are database writes today, so they
  run in one transaction with the texted code that starts them, and a failure anywhere leaves
  nothing (tested at each step); step 2's defaults arrive with each settings table's card, and
  step 3 is the slug, `store.slug` (migration 0354, unique on `lower(slug)`), set in step 1 by signup and
  the partner console's Create store (#744). Signup ends there:
  `store.provisioned`, the welcome email through the outbox, the `signup` row deleted.
  A failed signup leaves no row, so nothing needs undoing.
- Steps 4–8 make the storefront **when the merchant first picks a template** (decided
  2026-10-08 on #470), as the `create-storefront` Workflow with their compensations (INF 1).
  They **never run for a store that uses its own frontend** (it gets a public store key and
  allowed origins instead; PLATFORM-PROMPT §5.6), and run whenever such a store first picks a
  template. **Built on #316**: `saas/storefronts/start.ts` names the repo (`sf-` and ten letters
  or digits), starts a `create-storefront` job and queues `storefront.create` in the choosing
  transaction; its deliverer starts `jobs/workflows/create-storefront.ts` under the job's id after
  commit. Each step moves the job, registers its compensation in `job_detail` before acting, and
  is retried by the Workflow; a step that still fails undoes every step before it, newest first,
  and leaves `storefront.repo_state = 'failed'` and the job failed with plain words (staff see the
  step and an error code in its details), so choosing again starts afresh; a store left
  `creating` with no job keeps its repo's name, so the next run reuses that repo. Until dev has the GitHub App (#287) and the sites bucket (#317), the
  choice waits in the outbox.
- **Retry and Undo of a failed `create-storefront` job** (Admin API, built on #730; nothing runs
  inside the request). **Retry** does what choosing the template again does: a **new** job, with
  the template read from the failed job's `storefront.create` outbox row, queuing
  `storefront.create` after commit (the failed run's cleanup left no repo, so the new run names a
  new one); asked twice, it is one job. **Undo** (a reason is required) marks the job `cleaning`
  and queues `storefront.undo`; the same Workflow runs the job's registered compensations
  (`undoStep`), then the job is `undone` and the store is as before the template pick, free to
  try again. Both act only on the store's newest job, and only on a failed one. Staff cannot touch
  `storefront` (restrictive policy), so the start goes through two security-definer functions
  bound to one failed `create-storefront` job (`0352_staff_storefront_retry.sql`). A
  `provision-store` job (steps 1–3) has no executor, and a stuck job keeps its refusal. Both are
  audited (`job.retried`, `job.undone`) with actor, store and, for Undo, the reason.
- **A custom domain is not part of signup**; the merchant connects it whenever they like (§8).
- "Under two minutes" means a **usable portal and preview** (decided 2026-10-05 on #337): the
  portal at signup, the preview within seconds of picking a template (steps 4–8); the first
  live build is the first Publish, shown as 'Publishing…'.
- The test that matters: inject a failure at every step and assert nothing survives (archived
  ARCHITECTURE §12).

---

## 6. Plans and entitlements

### 6.1 The model

- **Plans are per partner.** Each has a name, description, monthly and yearly price per
  currency, trial length, and entitlements (CONSOLE-DESIGN G1). **A name is unique, ignoring
  case, among the partner's Live plans only** (decided 2026-12-03 on #1879): a draft or retired
  plan never blocks a name, so drafts and retired plans may share one with each other; a plan
  may not be created, renamed or made live with a name another Live plan holds (`NAME_TAKEN`). The house partner's plans are
  Shopevy's retail plans. Plan names and contents are open (§14). **Decided 2026-10-02**: the
  house partner's plans carry a **10-day trial** (`designs/DF Store Pricing.dc.html`), trial
  length staying a per-plan value; and Shopevy's own prices to a merchant are quoted and
  invoiced **in the store's currency when it is USD, EUR or INR, and in USD for any other
  currency**. Rejected: a nearest-regional-currency mapping (one more table to explain) and
  restricting sign-up to the three currencies.
- **Four kinds of plan setting** (card #458; the keys are `apps/api/src/db/scoped/planKeys.ts`,
  51 rows in the order and groups of `designs/DF Store Pricing.dc.html`; `live_offers` added on #320): **on/off** (custom
  domain, offers, suppliers, "Powered by" removal, A+ content, size charts, badges, product
  video, imports, reports, white-label and more); **limit** (products, staff seats, suppliers,
  languages, currencies, photos, markets, couriers and more); **meter**, counted per billing
  period (**"Publish now" presses**, AI prompts); **choice** (support level, abandoned-cart
  reminders, AI mode), stored as an index. A limit of **Unlimited** is the int4 maximum
  (2147483647). A row is **enforced** when the server checks it where the write happens, or
  **Planned** when its feature isn't built: the value is stored and the console tags the row,
  and nothing checks it until the feature ships. Enforced today: the original 13 and badges,
  FAQs and related products, product video, spreadsheet import and Shopify import; since #1961 `photos_per_product`
  (a product's save and an import, within DripFunnel's own 20, so Unlimited is 20; a product already over a lowered
  limit keeps its photos and saves, and can't gain one; an import takes the first that download, up to the limit); and since #320 `live_offers`, `group_offers` (customer-group and chosen-customer offers,
  tiers, single-use codes) and `offer_results`; since #321 `cart_reminders` (decided there: `youSend` sends by hand only,
  one a cart; `onePerCart` sends the first reminder automatically; `automatic` sends all three, with codes and WhatsApp); since #338 `blog` (writing a post; without it the Shop API shows no posts, paused and never deleted, and a post kept through a downgrade can still be deleted, and plan versions 0070 wrote keep its stored off until the partner turns it on); a version
  written before the five catalogue rows existed starts with them on, and one written before `live_offers` with it
  unlimited, so no store loses a section or an offer.
- **Own delivery and the store's own apps** ([DELIVERY.md](DELIVERY.md) §9): three more rows since
  #838 (migration 0359), `own_delivery` (on/off) and `riders` (limit), both enforced at `inviteRider`,
  and `own_apps` (on/off), **Planned** until the apps are built. They are off and 0 in every plan:
  Enterprise only, turned on per store by Shopevy staff (decided 2026-10-22 with Gaurav). Not yet
  possible: `store_limit_override` holds amounts only and has no admin console screen, so only the
  riders limit can be raised for one store today; switching the two on per store needs a follow-up card.
- **Platform ceilings**: Shopevy sets a maximum per entitlement in the Admin API; a partner
  can't configure a plan above it (G2, R3). **Built on #157** with the versioned catalogue,
  Shopevy's wholesale fee per plan and the partner's contract (fee currency, the other
  currencies its plans may be priced in with an optional conversion rate, whether a plan may
  remove "Powered by"): DATA-MODEL.md §2.3. Admin sets the contract (admin FIRST-RELEASE §4.3).
- **Who sets what**: the partner sets its plans and their entitlement values, including the
  monthly "Publish now" allowance, in the Platform API (USERS-AND-DOMAINS §4); Admin can set
  them on the partner's behalf, and sets the ceilings. The automatic publish interval is an
  Admin setting with per-plan overrides; **a partner may set its own per plan, never more often
  than hourly** (decided 2026-10-05 on #337).
- **Per-store overrides**: a partner or Admin can raise or lower one store's entitlement
  (for example extra publishes this month), recorded and audited (`store_limit_override`,
  built on #212; the stored usage it is measured against is `store_usage`).
- Allowed storefront templates, regions, currencies, languages, payment and courier providers,
  whether vendors are offered, and defaults for new stores are partner-level settings within
  platform limits (fact 19, G4–G5).
- **The partner's pricing page reads its live plans from the Store API** (decided 2026-10-08 with
  Gaurav on #459; built there, API only, no screen): `pricing(currency)`, public, on the partner's
  portal host. The partner is the host's, found as `brand` finds it, never an argument. It answers
  the partner's **live** plans by name (the portal's plan order), up to 100, each with its name,
  description, the current version's trial days, its monthly and yearly price per currency as minor
  units with the currency (a currency with neither is left out), and its settings by key as Billing
  reads them (`BillingPlanValue`: a switch's `enabled`, a number's `amount`, `unlimited`, a choice as
  its index in `planKeys.ts`). Asked for a currency, a plan keeps only that currency's prices and is
  listed with none when it has none: nothing is converted. Never a draft or retired plan,
  Shopevy's fee, the ceilings or the contract. Rate-limited per host and address on
  `SHOP_RATE_LIMITER`, `RATE_LIMITED` with no address or no limiter. A partner's own site reads it
  server-side, with a GET (no Origin needed) or from the portal host; there is no CORS. *Decided
  here*: name order, since plans hold no display order; no gate on the partner's state, as `brand`
  has none and a closed partner's host answers 404 (within 60 s, the portal-host cache's limit, §8).

### 6.2 Enforcement

- **Server-enforced, always.** One service, `saas/entitlements`, answers `can(store, key)` and
  `remaining(store, meter)`; the engine and the Store API call it at the write (creating the
  51st product, inviting a supplier on a plan without suppliers, pressing "Publish now"). The UI
  shows the same answer but never decides it.
- **Meters count atomically** and reset per the store's billing period. A **failed build never
  counts** against the "Publish now" allowance (decided).
- A limit reached explains itself and points to the upgrade, shown to the Owner only.
- **Lowering a limit below current usage pauses what is over it, never deletes it, and the
  Owner chooses what stays** (decided 2026-10-02 with Gaurav on #186's review, recorded on #182, with the prototype's *Choose what to keep*;
  this reverses "existing items keep working"): before the smaller plan takes effect, the
  Owner picks which products, staff, payment gateways, couriers and markets remain within
  the new limits; the rest is paused, invisible to shoppers and kept intact, and comes back
  on an upgrade. Adding more is blocked with a clear explanation. Rejected: everything
  existing keeps selling (over-limit catalogues would make the limit meaningless).
- **What it covers.** A row tagged **Planned** (§6.1) is never checked, so no store can be over
  it and nothing pauses; the card that enforces a row adds its keep-or-pause rule. An
  **Unlimited** limit is never near and never over: usage reads it as no cap, whatever an
  override adds.
- **Built on #329, part 2, for products** (`planKeep`, `keepProducts(ids)`): the picks are for a
  scheduled smaller plan, the free plan a trial ends on, or else the plan the store is on, where
  they apply at once, to that area only (each area's save leaves the others as they are). What
  stays is every product with an order waiting to ship, then the Owner's picks, then the best
  sellers and the most recently changed. The rest gets `hidden_by = 'plan'` when
  the plan takes effect, and a bigger plan brings it back. `NOTHING_TO_KEEP` answers when the
  catalogue already fits. Gateways, couriers and markets get their keep rule with the card that
  enforces their limit (above).
- **Built on #1841 for staff, suppliers and riders** (`planKeep`'s `staff`, `suppliers` and
  `riders`, each present only when over its limit; `keepStaff`, `keepSuppliers`, `keepRiders(ids)`,
  refused as `keepProducts` is). The Owner ticks who stays in each area, capped at its limit; the
  rest gets `paused_by = 'plan'` (DATA-MODEL §7.1) when the plan takes effect, and a bigger plan
  clears it. What stays, after the Owner's picks and then whoever is not paused now: **staff**, the
  earliest added (Owners never take a seat and are never paused); **riders**, every rider with a
  delivery on the way first (always kept, even past the limit), then the earliest added; **suppliers**,
  those with an order waiting to ship, then the most recent sale. Their products follow the product
  rule above. Only active people are ranked: invitations and invited people pause nothing, but
  accepting an invitation, resuming a supplier and restoring a rider each check the limit,
  counting invited riders and suppliers as the plan does (`PLAN_LIMIT`); an Owner's Suspend clears the plan's pause, so Resume and Restore check afresh. Each
  area lists its first 100 with every kept id (`kept`, `always`); `planKeepPeople(area, after)` reads on. A paused person keeps their account and session: the seat stops, so the store
  drops out of their stores (ACCESS §4) and a rider's sessions end (DELIVERY §9). Each pause and
  return is an activity entry with actor `Billing` and the plan's name as reason (LOGGING §3).
  *Decided here* (the card was silent): staff and riders default to the earliest added, as the user
  asked on the card's work; ranking keeps whoever is not paused now, so a later keep run (a renewal,
  another area's save) never undoes the Owner's choice.
- **Built on #1842 for live offers, currencies and languages** (`planKeep`'s `offers`,
  `currencies` and `languages`; `keepOffers`, `keepCurrencies`, `keepLanguages(ids)`, refused as
  `keepStaff` is; decided 2026-12-01, reversing #337's "offers keep running"). The Owner ticks what
  stays in each area, capped at its `live_offers`, `currencies` or `languages` limit; the rest gets
  `paused_by = 'plan'` (DATA-MODEL §7.1, §8) and a bigger plan clears it. What stays, after the picks
  and then what is not paused now: **offers**, the earliest started among those running or scheduled
  (a cart reminder's offer is never counted); **currencies**, the main one always (it fills a slot,
  as the limit counts it), then the most used in placed orders; **languages**, the main one always,
  then the most used in placed orders. A paused offer is under **Off**, is not applied at checkout and
  its code answers `NOT_ELIGIBLE`; orders already placed keep their discount. A paused currency or
  language keeps its prices and translations but the Shop API stops offering it, and a shopper on
  one gets the main one. The Owner's Off on a paused offer clears the pause, so On checks the limit
  afresh; Store info's save counts only the currencies and languages not paused, and removing one
  clears its pause. Each pause and return is an activity entry (`offer.`, `currency.`,
  `language.plan_paused` / `plan_restored`, actor `Billing`, LOGGING §3). *Not yet*: the plan notice
  (#1942) counts only products, staff, suppliers and riders, and a storefront build still carries a
  paused language's routes.
- **Built on #1843 for the switches**: every enforced on/off row (§6.1) the new plan turns off pauses
  what it gates when the plan takes effect, keeps it, and a plan with the switch brings it back; a
  **Planned** row pauses nothing. The keep step diffs the plan's switches against those it last saw
  (`store_subscription.switches_on`, DATA-MODEL §7.1), logs `plan.feature_paused` /
  `plan.feature_restored` per key (actor `Billing`, LOGGING §3), and `planKeep.features` lists the
  keys the coming plan turns off, which Choose what to keep shows as lines with nothing to tick.
  **offers** off pauses every live offer and `group_offers` off the group ones (customer-group and
  chosen-customer conditions, tiers; single-use codes are not counted, as `needsGroupOffers` does not),
  both through #1842's `paused_by = 'plan'`; **suppliers_enabled** off pauses every supplier through
  #1841's rule. The catalogue sections (size charts, badges, FAQs and related, A+, product video) are
  hidden by the Shop API while the plan lacks them (#1847). **powered_by_removal** off shows "Powered by"
  again: the publish snapshot reads the plan as well as the partner's rule. A site switch that changes
  marks the storefront changed (`settings`), so the automatic publish carries it within its interval.
  **own_delivery** off: deliveries already assigned or picked up finish with their rider (DELIVERY §9).
  **custom_domain** off: a domain not serving yet (not live or expiring) is paused at once, with no email; a live one serves 30 more days (`custom_domain.plan_ends_at`), the Owners get
  `store-domain-ending` through the outbox and Billing says until when; the daily cron then pauses it
  (`paused_by = 'plan'`, `domain.plan_paused`) and purges the edge's cache, and the edge answers a 302
  to the free address (§8). The row is kept; a plan with `custom_domain` clears both columns and the
  domain answers again (`domain.plan_ending`, `domain.plan_restored`). *Decided here*: the live site
  waits for the next automatic publish rather than publishing at once; the first keep run after this
  ships only records the switches. *Not yet*: Site settings › Domains doesn't show the paused state,
  and the plan notice (#1942) doesn't list paused switches.
- **A partner's Change plan pauses the same way** (#1840, #1841). A move made **now** runs the
  merchant's own keep step (`keepWithinPlan`, every area above) in system scope once the partner's
  change commits, and a `plan.keep` outbox row queued with the change runs it again through the relay, so a failure
  (logged `partner_plan_keep_failed`) never undoes the plan change and is retried until it applies.
  0447's `partner_keep_within_plan` is no longer called; it is dropped by a later migration once this code is live,
  since the Worker before it still calls it (ARCHITECTURE §6). A move at the **next billing date** is not
  applied yet, so nothing pauses for it (#1939).
- **The Owners are told a partner's move made now** (#1942). Once its keep step has run (`keepAfterPartnerChange`,
  in the request or on the `plan.keep` row's retry, which carries the change), the change becomes the store's plan
  notice (`store_plan_notice`, DATA-MODEL §7.1): the settings the new plan turns on or raises and those it lowers, from
  the two versions' entitlements (**Planned** rows left out, as nothing checks them), and how many products, staff,
  suppliers and riders are paused for the plan then. The active Owners get one email, `store-plan-notice`, in the
  partner's voice, once per change (keyed by the change's time), linking to Choose what to keep only when something is
  paused; a newer change replaces the notice, and an older change's email that has not gone yet is dropped. The portal
  shows the notice to Owners only until one dismisses it (`dismissPlanNotice`, LOGGING §3), which hides it for every
  Owner. `store-plan-changed` now tells only a move at the next billing date. An Owner's own change tells nothing here,
  and a scheduled move is told when it takes effect (#1939).

### 6.3 Changing and retiring plans

- **Grandfathering is explicit** (G6): changing a plan that stores are on asks "Apply to new
  signups only, or to everyone at renewal?". Plans are versioned so a store's subscription
  points at the version it bought (built on #157: an edit writes the next `plan_version`).
- **Retiring a plan** (G7) hides it from signup; existing stores keep it or move on a stated
  date. The partner's default plan (§4.1) can't be retired (`DEFAULT_PLAN`) until another live plan is
  made the default (#1837).
- **A scheduled move takes effect at its date** (#1939, decided 2026-12-07). A partner's Change plan › Next billing
  date, a plan edit applied to everyone at renewal and a retirement with a move date each write the store's
  `next_plan_id`, `next_plan_version` and `change_at`. The billing cron's move step (every five minutes, before the
  trial step) applies each due move for a store **no subscription pays for**: on trial, on a free plan or past due,
  with no Razorpay or Stripe subscription (decided 2026-12-09: Stripe counts as Razorpay does). The store goes to
  the new plan version at its price, its period starting at `change_at`; the schedule is cleared, Choose what to keep
  runs (§6.2), the Owners get the plan notice (#1942; decided 2026-12-09) and the activity log has
  `billing.plan_changed` by `Billing` with `scheduled` as its reason. A free plan leaves the store active; a paid
  one with nothing paying for it leaves it **past due**, as a trial without a free plan does (§4.2), and the Owner
  pays from Billing. Each store is its own transaction; one that fails (`move_failed_at`) goes behind the rest.
  Running the step twice applies a move once. A suspended or cancelled store keeps its schedule, and a trial keeps
  its plan to its end, where a move due by then takes the free plan's place (*decided here*, the docs being silent). A move that
  failed no longer holds the trial's end back: the trial ends as §4.2 says, so it never stays on trial. A move the partner schedules again
  forgets the earlier failure. A move dated after the trial's end waits for the trial to end first, however late the cron reaches both,
  and outlives the free plan the trial ends to.
- **A store a subscription pays for is moved only by its provider** (§7.4: a new price is a new subscription the
  Owner approves). The partner's Next billing date is refused for it with `PAID_BY_SUBSCRIPTION`, and the console
  says to move it now instead. A plan edit at renewal and a retirement with a move date skip it; the partner's
  answer (`leftOnPlan`) counts the stores left on their plan, and the console's confirmation says how many. The
  Stripe webhook's own scheduled change (§7.2) and the Owner's own Razorpay change are unchanged.
- **A retired plan can come back** (#1855): it can be edited and saved while retired, and Make live
  makes it Live again. A store move its retirement scheduled and that is still to come is cancelled
  in the same transaction; its stores stay on the plan. Moves already made stay made.
- Promotions on plans (first months discounted, signup coupons) are open (G8).

---

## 7. Billing

### 7.1 Two relationships

Never mixed on one screen without labels, and never a price without its currency and who
charges it (fact 20, H1–H2):

| Relationship | Payer | Payee | What it counts |
|---|---|---|---|
| **Partner billing** | Partner | Shopevy | Contract terms: per store, per plan, revenue share, minimum commitment or flat fee *(ask)*; usage over allowance |
| **Merchant billing** | Merchant | Either **the partner** (it invoices its merchants itself; Shopevy never sees them as payers) or **Shopevy on the partner's behalf** (Stripe Connect or similar, paying the partner out) | The store's plan, overage (AI, builds) |

These are different products. **Decided 2026-09-28: both are designed; Shopevy billing on
the partner's behalf ships first** (merchant payments, monthly payouts to the partner, the
partner's margin shown against Shopevy's wholesale cost), and "the partner bills its own
merchants" follows as a per-partner setting. For the house
partner, Shopevy bills its merchants directly, which is the second model with Shopevy as
the partner.

**Decided 2026-11-26 (Kshitij, #1743): every partner bills its own merchants.** Shopevy
charges partners by hand, now and for the foreseeable future, and no longer bills merchants on
a partner's behalf. Migration 0419 set every partner, the house partner included, to `own` and
made it the default; the Platform API's `setBillingMode` is removed, and the partner console no
longer offers the choice. The Stripe merchant-billing path below (§7.2's store subscriptions,
`merchant_charge`, Connect payouts) stays in the code but is no longer reached; deleting it is a
card of its own. How a partner charges its merchants through its own Razorpay account is #1744 (§7.4), and through its own
Stripe account #1943 (§7.5): the partner picks which for each currency its plans are priced in (§7.6), by default INR
Razorpay and any other Stripe.

**Built on #212**: `partner.billing_mode` (`dripfunnel` | `own`) and `store.billing_status`
(DATA-MODEL §2.4). When the partner bills its merchants itself, the platform still needs the store's status.
How it learns it (the partner sets status through the Platform API, a webhook from the
partner's billing, or both) is open (§14).

### 7.2 Mechanics

- **Stripe Billing** for subscriptions, invoices and payment methods, on Shopevy's
  platform Stripe account; card details never touch our servers, and screens show the last 4
  digits only.
- **Webhooks** arrive at `hooks.shopevy.com/stripe` (`src/hooks/stripe.ts`), are verified
  by signature, and are **idempotent through `billing_event`**: the Stripe event id is
  inserted first, and a duplicate is acknowledged and ignored. Webhooks arrive more than once
  and out of order; the handler reads the current object from Stripe rather than trusting the
  event's order.
- **Built on #201** (`hooks/stripe.ts`, `saas/billing`): the signature is checked within five
  minutes, the object is read back from Stripe before anything is written, and the event id and
  its effects are one transaction, so a replay or a late event changes nothing twice. A merchant's
  subscription invoice is one `merchant_charge` row whichever retry paid it, a refund its own row;
  each Connect payout is its own row for the month before it arrives, carrying what the month's
  other live payouts don't (a failed one carries none), so a month is counted once; whatever its
  charges don't explain is the adjustment. Money in a currency the contract doesn't pay out in is
  logged as `currency_mismatch` with the partner, marks its feed stale, isn't kept and is answered
  503 so Stripe keeps delivering it; never shown as handled. A read that
  commits after a newer one never takes a paid charge, Billing's attempt count, a failed payout or
  a decided test deposit back. Stripe ids are committed before the calls that make Stripe
  send events about them, and an event no partner holds the ids of is therefore not ours: it isn't
  kept and is answered 200, so it never holds the endpoint up. Stripe slow answers 503 so Stripe delivers again, and marks the partner's
  feed stale, found by the event's Connect account or customer. Store-side writes (`store_subscription`, the merchant's invoices) are the Store
  strand's (ui/store/FIRST-RELEASE.md §20, SAPI 19).
- **Built on #329** (`saas/storeBilling`, `apis/store/billing.ts`), the store's own plan: one Stripe
  subscription per store on Shopevy's account, priced from the plan version it buys, with the
  store, plan and version in its metadata. Leaving the trial starts the first period now (the
  prototype's "Choose plan"), and a free plan needs no card and nothing on Stripe. A plan at a
  higher monthly price, or monthly to yearly, may move now, prorated by Stripe and invoiced at once
  (`error_if_incomplete`: a declined card leaves the plan as it was); a lower one, or yearly to
  monthly, waits for the period's end as a Stripe subscription schedule, recorded as
  `next_plan_*` and applied when the subscription's metadata names it. Asking for the plan it has
  calls a scheduled change off. One change at a time per store (`billing_claim`, two minutes), and
  each Stripe write's idempotency key is the change and the store's `billing_revision`, which moves
  only when a change is recorded or Stripe refuses one: two tabs, or a retry after a commit that was
  lost once Stripe had answered, never charge twice.
  `customer.subscription.*` events set the subscription's status and period and the store's
  past due, paid and cancelled; merchant invoices are also kept as `invoice` rows with their lines.
  *Decided here*: Stripe's own PDF is the invoice's PDF (as the partner's), so no `pdf_asset_id`;
  the partner's Connect transfer and Shopevy's fee on these subscriptions are a follow-up.
- The webhook updates `store_subscription` (or the partner's account), invalidates the cached
  status on sessions, and writes outbox events for emails and storefront rules, in one
  transaction.
- **What was charged and paid out** is stored as rows (built on #163, DATA-MODEL §7.9):
  `merchant_charge` with Shopevy's fee and the partner's share in the payout currency,
  `partner_payout` per month, and `store_sales_month`. The Dashboard and Reports sum these, never
  a plan price times a count.
- **Trials** end at `trial_ends_at`, with a "trial ending" email from the partner's templates.
- **A paid-to-paid plan change is prorated** (decided 2026-10-02, `PortalBilling`): the
  merchant is charged today for the days left in the period on the new plan minus the unused
  part of the old one, then the new price from the next period; the screen states both amounts
  and the date before confirming. The change is one invoice with a charge line and a credit
  line (DATA-MODEL §2.2's billing row; the tables in full on #187). A downgrade is scheduled for the period end and the chosen plan is
  recorded on the subscription until then (§6.3).
- **The merchant's billing details** on Shopevy's invoices (decided 2026-10-02): legal name,
  address, email and an optional tax number (GSTIN for India, VAT number for the EU), editable
  by the Owner. Where the number is valid, the invoice applies the local rule (reverse charge
  in the EU; input tax credit on the GST invoice in India). New invoices follow new details;
  issued ones are never rewritten.
- **Finance actions** (H3): change plan, extend trial, apply credit, refund, retry a failed
  payment, mark an invoice paid, cancel at period end or now. Each states the money effect
  before confirming and is audited. Money is integer minor units with a currency.
- **Usage billing** (H6): AI and build overage per store is shown before it is invoiced.
- **Tax invoices** per the payer's country (VAT, GST) for partner billing.
- **Stripe down or late**: screens say the status may be minutes behind, with the time of the
  last event (H7). Nothing blocks a merchant because a webhook is late.

### 7.3 Dunning

Past due stores by age (1–7, 8–14, 15+ days), the retry schedule, emails sent, and the moment
past due becomes suspended (H4): **after 14 days unpaid** (decided 2026-10-05 on #284). **Built on
#329**: the cron suspends every store 14 days past due, by `Billing` with the partner's support as
its contact, and emails the Owner. A suspended store can't pay in the portal (§4.2), so its reason
names no way to but that contact, which may restore it (ACCESS §5.3); Stripe reporting it paid
afterwards (its own retry) restores it and makes it active, while a person's suspension stays. Payouts to partners, when
Shopevy bills on their behalf, show period, gross, fees, payout and status (H5).

### 7.4 Plan billing through the partner's Razorpay (#1744)

**Decided 2026-11-26 (Kshitij, #1744).** A partner that bills its own merchants (every partner, §7.1) connects its own
Razorpay account in Partner console › Billing, and its merchants pay their plan into it by card or UPI AutoPay through
**Razorpay Subscriptions**, which needs no request to Razorpay. Shopevy never holds the money. Without Razorpay connected
the partner sets each store's billing status by hand, as before. *An earlier version that held the mandate itself and
charged it from the cron (Razorpay's on-demand Recurring Payments API) is kept in `git stash` on this card, for later.*

- **Keys.** Key ID, key secret and webhook secret, per mode (`live`, `test`), Owner and Finance (`billing.write`), never a
  staff session. Checked with Razorpay before they are sealed (THIRD-PARTY-ACCESS §3.1's way); shown back as
  `rzp_live_••••AbCd`. **A store is billed with the partner's live keys where they are connected, else its test keys**
  (no environment flag exists), and the merchant's screen says when it is test mode. Connecting another account's keys, or
  disconnecting, leaves the stores' subscriptions on the old account: they subscribe again.
- **Plans.** Each partner plan version, period and price becomes a Razorpay plan on the partner's account the first time a
  store needs it (`razorpay_plan`), and is kept; a new price is a new Razorpay plan.
- **Paying in the trial never costs trial days** (decided 2026-12-17, Kshitij, #1862; it replaces paying early ending the
  trial). Any plan picked in the trial, its own or another, starts and is first charged **when the trial ends**: the Owner
  approves a subscription whose `start_at` is the trial's end, nothing is due today (Razorpay may take its small
  authorisation charge), and the store stays on trial, on the trial's plan, with the pick in `next_plan_*`.
  - **The trial's end is then the provider's**: the cron leaves the store alone, the first charge makes it active on the plan
    picked, and a failed one makes it past due as a failed renewal does. The reminder email goes the day before.
  - **Another pick** is a new subscription from the same date, ending the first. A free plan, Close my store, or AutoPay
    revoked before the end drops the pick and charges nothing; after a revoke the trial goes on unpaid. From the trial's end
    until the first charge settles, closing and every plan change are refused (`CHANGE_IN_PROGRESS`).
  - A trial with under an hour left (Stripe: 49 hours) runs on until the provider can take a first charge, never shorter.
  - **Extend trial and Change plan are refused** (`PLAN_PAID_IN_TRIAL`) in both consoles meanwhile.
- **The first payment out of the trial.** The Owner picks a plan; the platform creates a Razorpay subscription on
  it and Checkout opens on that subscription: one payment of the plan's own amount (₹1,999 for Growth) pays the first period
  and sets up AutoPay. UPI AutoPay only for a charge under ₹15,000 (Razorpay's rule for Subscriptions); a card always.
  Nothing the browser says is taken as paid: Checkout's signature (`payment|subscription`) is checked and the subscription
  read back first; then the plan applies from the period Razorpay started, and the store's subscription and customer ids are
  kept. A store past due with no subscription (a trial that ended unpaid, §4.2, or a scheduled move, §6.3) makes its first
  payment the same way, on any plan, from today and with no new trial (#1862); on Stripe too (§7.5).
- **Renewals and failures are Razorpay's.** Razorpay charges each period, sends the pre-debit notice and retries. The
  platform follows: a new period it charged moves the store's period on (one `store_plan_charge` per period), a `pending` or
  `halted` subscription makes the store past due (§7.3's 14 days then apply), and paid again it is active. **A reminder
  email goes the day before** (`plan-renewal-reminder`: the amount, the plan, the date and the method), once per period.
- **Plan changes are a new subscription** (decided 2026-11-27, Kshitij): Razorpay changes no plan on a card mandate (it
  refuses both `now` and `cycle_end`), so the Owner approves a new subscription in Checkout, starting when the current
  period ends (`start_at`), and confirming it ends the old one at once, so only one ever charges.
  - **Upgrade now:** today's prorated part (§7.2's quote) is a one-time add-on paid at approval, and the store is on the
    new plan at once for the same period; a longer period starts today and renews a period from now.
  - **Downgrade or a shorter period:** nothing is due today (Razorpay may take its small authorisation charge); the change
    is scheduled, and the new subscription's first charge at the period's end applies it.
  - **Keeping the plan** after a scheduled downgrade is a new subscription on the current plan the same way, ending the
    downgrade's.
  - **A free plan** at the period's end cancels the subscription at the cycle's end; when it ends, the free plan applies and
    the store has no subscription left, so a paid plan later is a first payment again.
- **Close my store** cancels the subscription at the cycle's end; the storefront sells until then.
- **Outcomes are read back.** The webhook (`hooks.<host>/razorpay/partner/<partner id>`, signed with the partner's webhook
  secret, subscription events), the hourly backstop for stores whose period has ended, and the Owner's own confirmation each
  read the subscription back from Razorpay and settle it the same way, once.
- **The card that pays** (decided 2026-12-08, Swati, #1949). Billing's box is the Owner's alone (`billing`), and offers
  no Remove: once saved, one card or UPI AutoPay always stays.
  - **Add card** shows only in the trial of a paid plan, with nothing saved: it is the trial's own plan paid for in the trial
    (above), so the card is saved with nothing charged today and the plan renews on it at the trial's end. Outside the
    trial a card comes with the first payment.
  - **Update card** (`startCardChange`): Razorpay changes no subscription's card, so the Owner approves a new subscription
    in Checkout on the plan charged next (a scheduled change's, else the current one), from when that charge is due (the
    trial's end, a scheduled change's date, else the period's end), with nothing today; `confirmPlanPayment` ends the old
    one, as a keep does. Refused past due (read-only), closing, and while a first charge out of the trial settles.
  - Until the answer is confirmed the old subscription and card stay, so a card Razorpay refuses changes nothing. Each add
    or update is `billing.payment_method_set` with the method's brand and last 4 only; an update's subscription carries
    `df_purpose: card` in its notes, read back at confirmation, so it logs no plan change.
- **Refunds** (decided 2026-11-26, Kshitij): the partner refunds a plan payment in its own Razorpay dashboard; the platform
  isn't told, and the partner changes the store's plan or billing status in the partner console if it should follow.
- **Invoices are Razorpay's own** (decided 2026-11-27, Kshitij; built on #1759; it replaces 2026-11-26's "the platform makes
  an invoice"). Razorpay Subscriptions issues one for each charge, in the partner's business name with the GST the partner
  set up in Razorpay. The platform does not number, render or tax its own. When the first payment, a renewal or an upgrade's
  add-on is applied, its paid Razorpay invoice (read before the transaction) becomes one `invoice` row in that same
  transaction (DATA-MODEL §7.9): kind `subscription`, or `proration` for the add-on, with one line labelled with the plan's
  name and the store's billing details snapshotted as Stripe's are. It is recorded once, by `razorpay_invoice_id`, however
  many of the webhook, the hourly run and the Owner's confirmation report it. An authorisation alone (a downgrade's or a
  keep's) gets none. Billing › Invoices lists them with Stripe's, and the PDF opens Razorpay's page (`short_url`, only on
  `rzp.io` or `razorpay.com`). There is no backfill, no email and no activity entry: the payment is already logged. A refund
  leaves the invoice as it was.
- **Fees:** Razorpay charges a Subscriptions add-on on top of its payment fee (THIRD-PARTY-ACCESS §3.1).
- **Not in this card:** emails for receipts and failures, and deleting the Stripe merchant-billing path.

### 7.5 Plan billing through the partner's Stripe (#1943)

**Decided 2026-12-08 (Kshitij, #1943).** Next to Razorpay (§7.4), a partner connects its own Stripe account in Partner
console › Billing, and its merchants pay their plan into it by card through **Stripe Billing** subscriptions. Shopevy never
holds the money. **Which one bills a store is the provider its partner chose for the plan's currency (§7.6), by default
INR Razorpay and any other currency Stripe**; a store whose provider isn't connected is billed by hand, as before.

- **Keys.** A secret key (`sk_`) or a restricted key (`rk_`) and the webhook's signing secret (`whsec_`), per mode (`live`,
  `test`), Owner and Finance (`billing.write`), never a staff session. The key must be of the mode it is connected for, and
  is checked with one read (customers) before it is sealed (THIRD-PARTY-ACCESS §3.1's way); shown back as `sk_live_••••AbCd`.
  Live where connected, else test, as §7.4. Connecting the same account's new key keeps the stores' subscriptions; another
  account's key (Stripe answers `resource_missing` for a store's subscription), or disconnecting, forgets them (`stripe_*`
  cleared): those stores subscribe again. A key Stripe refuses to read the subscriptions with for any other reason (a
  restricted key without Subscriptions read) is rejected, and the stores keep theirs.
- **In the trial, §7.4's rule holds**: Checkout saves the card and makes the subscription with Stripe's own trial
  (`subscription_data[trial_end]`) until the store's trial ends; Stripe's zero invoices for it aren't kept. Another pick
  changes the price on the same subscription (#1862).
- **The first payment is Stripe Checkout.** The Owner picks a paid plan; the platform makes the
  store's customer on the partner's account (once) and a Checkout session in subscription mode at the plan's own price
  (`price_data` on a product per plan, #329's `ensurePlanProduct`, so no price table), and the browser goes to Stripe's page.
  Stripe comes back to `/billing?stripe_session=…`. Nothing the address says is taken as paid: the session is read back with
  the partner's key and settles only when it is complete, names this store and partner, and its subscription is active at
  the plan's current price. Then the plan applies from the period Stripe started, the card's brand and last four are kept, and
  the store's customer, subscription and mode are saved. The return, a repeated return and the webhook settle it once.
- **Renewals, failures and changes are #329's.** The partner's Stripe charges and retries; the platform follows the
  subscription as §7.2 and §7.3 do for Shopevy's (`applyStoreSubscription`): past due, active again, a scheduled change
  applied, ended. An upgrade now is prorated and invoiced at once on the same subscription; a downgrade, a shorter period or a
  free plan is scheduled for the period's end (a free plan as a price-0 phase); Close my store cancels at the period's end.
- **Outcomes are read back.** The webhook (`hooks.<host>/stripe/partner/<partner id>`, signed with the partner's signing
  secret: `checkout.session.completed`, `customer.subscription.*`, `invoice.*`), the hourly backstop for stores whose period
  has ended, and the Owner's return each read the object back from Stripe and settle it once (`billing_event`).
- **Invoices are Stripe's own**, recorded as #329's are (`upsertStoreInvoice`, once per `stripe_invoice_id`); the PDF opens
  Stripe's page (`stripe.com` over https only). No `store_plan_charge` rows: Stripe's invoices are the record.
- **The card that pays** (#1949): as §7.4's. Add card is Checkout in the trial as above. **Update card**
  (`startStripeCardChange`) is Stripe Checkout in setup mode on the store's customer, nothing charged, which comes back to
  `/billing?stripe_card=…`. `confirmStripeCardChange` and the webhook read the session and its SetupIntent back, and only a
  succeeded one for this store's customer and subscription becomes the subscription's `default_payment_method` and the
  store's saved card; logged once (the Owner's, or Stripe's when the webhook settles it first).
- **Not offered yet:** the backstop can't settle a Checkout whose return and webhook were both lost before a subscription is
  saved: the Owner pays again or the partner sets the status.
- **Refunds** as §7.4: in the partner's own Stripe dashboard.

### 7.6 Which provider takes each currency

**Decided 2026-12-14 (Kshitij).** A partner picks Razorpay or Stripe for each currency its plans are priced in, in Partner
console › Billing › How merchants pay, so INR can go through Stripe too. A currency it hasn't picked for keeps §7.5's rule.

- **Stored** in `partner.plan_providers` (DATA-MODEL §2.4), currency to provider; read wherever §7.4 and §7.5 ask which
  provider bills a store (`db/scoped/planProviders`).
- **Set** by Owner and Finance (`billing.write`), never a staff session, only for a currency a plan is priced in and only to
  a provider connected in some mode (`NOT_CONNECTED` otherwise, so no store is left with nothing to pay on). Logged as
  `partner.plan_provider_set`, the currency as its reason.
- **A switch moves everyone at once.** In the same transaction a `plan.provider_switch` job is queued; it queues one
  `plan.provider_move` per store in the currency with a running subscription on the provider no longer chosen. Each move
  cancels that subscription at its period's end (Razorpay's cancel at cycle end, Stripe's `cancel_at_period_end`, a
  scheduled change released first), with nothing refunded, then forgets it on the store (§7.4's and §7.5's `razorpay_*` or
  `stripe_*` cleared) and emails the Owners (`plan-provider-moved`). Only a subscription the provider shows ending (its
  cancel accepted, or read back as ended or set to cancel; a Razorpay one started but never paid is cancelled at once) is forgotten: a provider that doesn't answer, a refused cancel
  on a subscription still live, or the old provider's keys disconnected meanwhile leave it on the store, and the relay
  retries the move. A move the relay gives up on leaves the store on its old subscription, still refused
  `CHANGE_IN_PROGRESS` until the currency is switched back to that provider, then over again once its keys work. Logged
  as `billing.provider_moved` by the job.
- **Disconnecting a provider** a currency goes through is not refused: as in §7.4 and §7.5, its stores are then billed by
  hand (`BILLED_BY_PARTNER` on a new payment) until it is connected again or the currency is switched.
- **The store keeps its plan to the period's end**, then is billed by hand as any store without a subscription (§7.4). Its
  Owner pays again through the new provider as a first payment, from that day. Until its move has run, the store's plan
  changes and payments are refused `CHANGE_IN_PROGRESS`, so it is never paying on both.
- **Not offered yet:** carrying the paid period over to the new provider (a first payment that starts at the old period's
  end), so a merchant who pays again at once pays for the overlap.

---

## 8. Domains

Every partner and merchant hostname is a **Cloudflare for SaaS custom hostname** on our zone,
with the certificate issued automatically (USERS-AND-DOMAINS §5). `saas/domains` calls the
Cloudflare API through `integrations/cloudflare`; **no provider call ever comes from a
browser.**

**States** (CONSOLE-DESIGN M1): waiting for DNS → verifying → issuing certificate → live, or
failed; a live hostname can become expiring or broken if its records change.

1. The merchant (portal) or partner (platform console) enters the hostname.
2. The platform creates the custom hostname and shows the exact records to add: the CNAME
   target and the ownership record Cloudflare asks for.
3. A check runs on a schedule and on "Re-check now"; a stuck domain shows the record expected
   next to what DNS returns (M2). The portal keeps the step-by-step experience of DESIGN-BRIEF
   flow 58. **Partner addresses on #197**: each address's records (DATA-MODEL §2.1), all of
   which must match for live; waiting and failed addresses, and a portal host Cloudflare is still
   verifying or issuing, are re-checked every 10 minutes from the per-minute cron, and `partner-domain-live` is queued for the partner when one goes live
   (delivered once SES's `email` deliverer is wired). **Built on #33 for partner hostnames**: the console queues the check through the
   outbox and `jobs/queues/deliverers/domainRecheck.ts` asks one fixed DNS-over-HTTPS resolver
   for the record after commit, so a user's hostname never becomes a host the Worker connects
   to; it moves waiting → live, or failed, or broken once a live record changes. **Merchant
   domains the same way on #34** (`custom_domain.recheck`): the CNAME decides the status until
   it passes, and the ownership TXT is recorded. For the portal host (#422) and **a merchant
   domain (#468)**, once DNS passes the hostname is registered as a Cloudflare for SaaS custom
   hostname and the status is Cloudflare's own: verifying, issuing, live (`hostStatusOf`, through
   `saas/domains` `registerHostname`, shared by both deliverers). The same cron re-checks a merchant domain in
   verifying or issuing every 15 minutes until Cloudflare answers live or failed, so it never waits
   on *Check now*, which the portal hides in those states. Cloudflare being down rethrows,
   so the outbox retries; a refusal fails the address; an address removed while it was being
   registered is taken back out. With no Cloudflare token configured, the DNS answer stands.
   **Edge routing (checked 2026-10-05, dev):** each environment's zone holds a proxied
   fallback-origin record, `portal.edge.<zone>` → the store Pages project, set as the zone's
   Cloudflare for SaaS fallback origin; `EDGE_ZONE` names the zone and so the CNAME targets
   partners are shown (`shopevy.com`, dev and prod alike since #2140; prod was `dripfunnel.ai`). **Two edge targets, dev and
   prod (decided 2026-10-09, #428):** `portal.edge.<zone>` for portal hosts and
   `shops.edge.<zone>` for merchant domains, both on the zone's one fallback origin; there is
   no `preview.edge`. In prod the store-proxy Worker is uploaded by `prod.yml` and promoted
   with the API by `promote.yml` (setup/prod.md §3.5). Custom hostnames need a
   token with *SSL and Certificates: Edit* on that zone. Adding one returns `pending` and an
   ownership record of Cloudflare's own (`_cf-custom-hostname.<host>`).
   **Origin routing (checked 2026-10-05, dev, free plan):** a SaaS hostname reaches the fallback
   origin with the partner's own `Host`, and Pages answers only hostnames added to its project,
   so it returns 522. Rewriting `Host` to the Pages name is an Origin Rule, **Enterprise only**;
   adding every partner host to the Pages project hits its per-project domain cap and cannot
   take wildcards. What works is a **Worker on a catch-all route** (`*/*` on the zone): it
   receives the partner host first, sends `/api/*` to the API Worker and the rest to Pages
   (whose own URL gives it the right `Host`), and keeps the partner's own `Host` on `/api/*`.
   Hosts on our own zone pass through untouched, and `dev-admin`, `dev-platform`, `dev-store`
   and `dev-hooks` answered as before.
   **Dev and production share `shopevy.com` (decided 2026-12-23, #2140):** a zone has one fallback origin and one
   Worker on `*/*`, so production's store-proxy holds it and dev's has no route there. Production's store-proxy
   passes its own zones' hosts through (`OWN_ZONE`, `shopevy.com,dripfunnel.ai`) except `OWN_ZONE_PORTALS`
   (`mystore.shopevy.com`, the house partner's portal, a proxied record on the zone with no custom hostname), and hands
   any other host whose first label ends in `-dev` to dev's store-proxy through its `DEV_PROXY` service binding. So a
   dev partner portal host, email sender or merchant domain must end its first label in `SHOP_LABEL_SUFFIX`
   (`kshitijshop-dev.gauravkunal.com`; else `DEV_NAME_REQUIRED`), and production, with no suffix, refuses one that
   ends in `-dev` (`DEV_NAME_RESERVED`). Worker-less routes keep `shopevy.com/*`, `www.`, `admin.`, `platform.` and
   `*-dev.shopevy.com/*` out of production's `*/*`; `pnpm triggers:prod` in `store-proxy/` refuses to apply the routes
   without them. **The re-check** (`domain.recheck`, `custom_domain.recheck`) takes the stored CNAME target or the
   environment's current `portal.edge.` / `shops.edge.<EDGE_ZONE>`, so a host re-pointed from an older zone stays live,
   and a house portal host on `EDGE_ZONE` itself is live with no lookup and is never registered with Cloudflare.
   **How a portal host reaches the API (#426, decided on #422; the entrypoint replaced
   on #1107):** the proxy's `API` service binding calls the API Worker's default
   `fetch` (`store-proxy/wrangler.jsonc`), so the API's placement next to the database applies
   (ARCHITECTURE §6), and sends the request with the partner's own `Host`: no forwarded-host
   header, no shared secret. A host outside our zone on `/api` can only arrive that way, so the
   Worker reads it as a portal entry (`entryOf`, ARCHITECTURE §2), finds the partner among `partner_domain`'s portal
   rows that have gone live (`live`, `expiring`, `broken`) of a partner not closed, and serves
   only `/api/*`; anything else is 404. **The lookup is cached (#637):** a found partner is kept
   in the data centre's `caches.default` for 60 s under the lower-cased host, a host not found is
   never kept, and nothing purges it: a removed domain or a closed partner resolves for up to 60 s,
   the edge lookup's limit below. The session and membership checks still run on every request. The Worker's own routes match only
   our own zone's hosts, so a forged `Host` on them never reaches the portal entry
   (ARCHITECTURE §2). *Decided here (#426): our own zone is the admin host's parent, so feature
   environments and `*.localhost` work with no new setting; verifying and issuing hosts are not
   yet live, as the card says.*
   Removing a partner domain (`removePartnerDomain`) queues `domain.remove`, which deletes the
   SaaS hostname after commit; the partner console's Remove address (#429) calls it for an Owner or
   Admin and in a staff setup session, never while impersonating (#720). Removing a merchant domain
   queues the same `domain.remove` through `queueMerchantDomainRemoval` (the row change and the
   endpoint are #471's `removeDomain`). A host another partner or store still holds is left
   alone, and one Cloudflare doesn't know is already gone.
   **The edge Worker's lookup (#468):** a merchant domain going live or removed also queues
   `cache.purge` with `{ storeId, host, reason: 'domain-live' | 'domain-removed' }`, the
   best-effort purge of LIVE-SHOP §5 step 1. **Delivered on #317** (`jobs/queues/deliverers/cachePurge.ts`): it purges
   the edge lookup's tags for the store, the host and the partner the payload names, where `CF_CACHE_PURGE_TOKEN` is set,
   and otherwise waits in the outbox; the lookup's 60-second limit is what guarantees the change. Made primary
   queues the same purge with `reason: 'domain-primary'` (#471). *Decided here (#468): the purge names the
   host and its store, so #317 can purge by either; the removal is a function #471 calls in its
   own transaction, since the row's removal (DATA-MODEL §7.2's planned `removed_at`) is #471's.*
   **Each store's shops host (#519), removed on #745** (decided 2026-10-15: every store's free
   address is `{slug}.<SHOP_DOMAIN>` on our own zone, LIVE-SHOP §6). The `store_host.sync` and
   `store_hosts.register` and `store_hosts.remove` jobs, `saas/domains/storeHosts.ts`, the
   `storeHost` deliverer and the `store.shops_host_refused` and `store_host.refused` records are
   gone, and migration 0355 queued `domain.remove` for each registered `{code}.shops.` hostname and
   deleted the partners' `shops` rows. **Deploy window**: between the migration and the promote, the
   old build answers `{code}.shops.` hosts with 404, so promote straight after. `shops.edge.<EDGE_ZONE>`
   stays, only as the CNAME target of merchant custom domains.
4. Once the certificate is issued the hostname is live and routed to the store's live site
   (merchant domain) or the portal (partner host).
   **The portal's four steps** (decided 2026-10-02, `SetStore`): *Add the record* → *We check
   it* → *Security certificate* → *Live*; their mapping onto the built states, the re-check
   schedule and removal are data facts in DATA-MODEL.md §7.2.
5. The hostname and its state live in `custom_domain` (merchant) or `partner_domain`
   (partner), never on the store row.
6. **A store's free address and preview host are none of these**: `{slug}.<SHOP_DOMAIN>` and
   `{slug}-preview.<SHOP_DOMAIN>` are on our own zone with no custom hostname, and the edge
   Worker and the Shop API find the store by `store.slug` (#744,
   [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §6, [../storefront/PREVIEW.md](../storefront/PREVIEW.md) §2).
   `SHOP_DOMAIN` replaces `PREVIEW_DOMAIN`: `my-store.one` in prod and dev, where `SHOP_LABEL_SUFFIX=-dev` makes them `{slug}-dev.` (#2139),
   `my-store.localhost` locally. `storefront.preview_key` is read for a while longer (#746 drops it).
   **By hand, once:** dev, the route `*-dev.my-store.one/*` on the dev store-proxy (setup/dev.md §2.12); prod, zone
   `my-store.one` in the main account, a proxied `*.my-store.one` record and the route
   `*.my-store.one/*` on the prod store-proxy (#816, #428). Each zone's Logpush
   leaves out the request path and query (LOGGING §9).

A merchant's custom domain is an entitlement (§6). Until one is connected the live site is at
`{slug}.my-store.one`. The first time one reaches *Connected* the domain check sets
`store.domain_connected_at`, never moved or cleared after; from then on a partner's support session asks before
changing anything (ACCESS.md §8, #1340).

**The merchant's side** (decided 2026-10-08 on #470, drawn in `PortalStorefront` › Site
settings › Domains, which replaces the Store info card planned on #300): the free address is
listed first and always works; the merchant connects **one** domain they own (a paid plan's
entitlement; on Free the button opens the upgrade), sees the records to add with Copy buttons,
and presses **Check now**; the states read *Waiting for DNS* → *Securing (SSL)…* → *Connected ·
secure*. A connected domain can be made **primary** (the other addresses redirect to it) or
**removed** (shoppers on it stop reaching the shop; the free address keeps working). Only one
domain waits for DNS at a time. Domain changes need no publish. The records shown are this
partner's (`EDGE_ZONE`, above); the prototype's values are examples. Built on #471 (the Store
API) and #468 (registration through Cloudflare for SaaS).
**Built on #471** (`saas/storefrontSettings/domains.ts`): the records are the CNAME to `shops.edge.<EDGE_ZONE>`
and the TXT `_df-verify.<host>`; *Check now* queues `custom_domain.recheck` at most once a minute (`TOO_SOON`), and
connecting queues the first. Refused: a plan without `custom_domain` (`PLAN_LIMIT`), a domain while one waits
(`DOMAIN_PENDING`) or once one is connected (`DOMAIN_LIMIT`), Shopevy's names and `EDGE_ZONE`
(`DRIPFUNNEL_DOMAIN`; names under `SHOP_DOMAIN` join them, #744), another store's domain or a partner's address or a name under one, a store's free address
included (`DOMAIN_TAKEN`), and a bare domain (`APEX_NOT_AVAILABLE`, suggesting `www.`). The primary address is the
store's own domain once made so while live or expiring, else its free address; the edge Worker redirects every other
address of the store to it with a 301 keeping the path and query (`/shop-api/*` excepted; a 302 from a domain the plan
paused, §6.2, so browsers don't remember it), canonical links and the
sitemap name it from the next publish, and the post-deploy checks probe it. *Decided here (#471): an apex waits on
"Apex" below, as a partner's portal does; domains already live when primary was built stay the main address, and one
going live from now on becomes primary only when the Owner makes it so; removing a domain deletes its row.* A domain
the plan paused (§6.2) is never primary, and the Shop API refuses it.

**Verify before building** (USERS-AND-DOMAINS §5):
- ~~**Wildcards**: can `*.preview.<partnerdomain>` and `*.shops.<partnerdomain>` be wildcard
  custom hostnames, on which Cloudflare plan?~~ Enterprise only (checked 2026-10-09), so every
  store's free address and preview are on our own `my-store.one` (decided 2026-10-15).
- **Apex**: most DNS providers can't CNAME an apex (`merchantbrand.com`). Require `www` with a
  redirect from the apex, or support apex records (CNAME flattening, fixed IPs)?
- ~~**Limits and price** per custom hostname at thousands of merchants.~~ 100 included, then
  $0.10 a month each, up to 50,000 below Enterprise (checked 2026-10-09).

---

## 9. Storefront publishing and the AI designer

### 9.1 Publishing the live site

Specified in [../storefront/ARCHITECTURE.md](../storefront/ARCHITECTURE.md) §4.2 (the publish
pipeline: freeze, build, full gate, repair or bisect, deploy, post-deploy checks, rollback); the
SaaS layer owns the state and the rules:

- **Verdict**: the API derives a build's verdict from the gate report's check names (#806): only the safety checks refuse; budgets, no-JS, crawl and a free-to-change visual diff are suggestions kept on the run and shown in the studio.
- **Change detection**: engine events (product, version, collection, filter, menu, content,
  storefront-visible settings) mark the store's `storefront` **"has unpublished changes"**,
  with what changed and since when. This is an engine table, not in-memory state (the old
  tracker broke with more than one instance).
- **"Publish now"**: the merchant presses it (a `publish` capability, [ACCESS.md](ACCESS.md));
  it uses one press from the plan's **monthly allowance** (§6). The button shows what is
  waiting, presses left, and the next automatic publish. At zero it explains itself.
- **Built on #318:** change detection is `storefront.changes_since`, `changed_kinds`, `changed_count`, moved by triggers
  (DATA-MODEL §7.8); "Publish now" (`publishNow`) takes a press only when changes wait, counting a press queued or
  running, and `store_usage.publish_now` counts it once live; the automatic publish runs from the five-minute cron
  (`autoPublish` in `index.ts`, `saas/storefronts/automatic.ts`) for stores whose changes have waited a day, the
  platform default until the Admin setting exists (R5); the history is pruned daily to the plan's `history_days`.
- **After a publish goes live (#1487)**: what it carried is no longer waiting. Changes made after it froze them keep waiting,
  dated from the freeze (`publish_run.started_at`), not from the older `changes_since`. The next automatic publish is
  then worked out again, and the bar never shows it earlier than now. While a publish runs the bar names its step.
- **Automatic publish** (`jobs/cron.ts`): every store with unpublished changes is published on
  the **schedule set in the Admin API**: a platform default interval with per-plan overrides
  (CONSOLE-DESIGN R5, which shows the fleet build-minute cost before saving). It never uses
  the allowance. Stores with no changes aren't rebuilt.
- **New and renamed products** get a **single-page render** at once (the page, its sitemap
  entry, the old address's redirect, IndexNow), using no allowance (decided 2026-10-08 on #470;
  storefront ARCHITECTURE §4.2). **Built on #484** (storefront LIVE-SHOP §7): a page run (`kind = 'page'`) of the live
  commit in the store's workflow; a waiting page run takes later addresses, and a press behind it widens it into that
  publish. Saving the home page's search and sharing queues `storefront.render` with `/` (#471 calls it).
- **Staff publishes**: Admin can run a publish without using the allowance, for example after a
  failure on our side (L5).
- **A push to the store repo's `main`** (#968): a publish of the pushed commit (`kind = 'repo'`), started by the
  GitHub App's push event, using no allowance (storefront LIVE-SHOP §4, "A push to `main`"). A waiting page or
  catalogue run becomes it, and its press is then not counted; a page or catalogue run that starts after it builds it.
- **One build at a time per store**: a press during a build queues the next; changes made
  during a build go in the next one. Publish builds run in the store repo's workflow on GitHub
  Actions ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §4); "Publish now" goes
  ahead of automatic publishes.
- **Real status**: queued, building, checking, deploying, live, failed, rolled back, recorded in
  `publish_run` from the Workflow (`jobs/workflows/publish-storefront.ts`), the build's run and
  the switch of the live pointer, with the gate's report. **Built on #317:** queued → deploying → live | failed, the
  switch, one running and one queued run per store, and go back (storefront LIVE-SHOP §4 steps 1 and 9); **on #483**
  building (frozen and dispatched) and checking (a failing report the run decides on: repair and bisect for a design
  publish, then refuse), `build_minutes`, `publishBefore`, and `allowanceUsed`, which counts only presses that went live (#318's Publish now reads it; nothing does yet); **Built on #484:** the post-deploy checks and rolled back
  (LIVE-SHOP §4 step 10); a switched run stays deploying until its checks end, and a rolled-back press uses no allowance. A refused or rolled-back publish keeps the previous
  live site, says so plainly, and **never uses an allowance**.
- **Who pays for checking**: repair attempts and gate runs are the platform's cost, recorded
  for §12 and never counted on the merchant's meters (decided 2026-10-08 on #470).
- **Design changes** go live only when the merchant publishes them (§9.2).
- **Degraded store** (past due, suspended): an edge rule, no rebuild.
- Publishing is a capability, **separate from settings**: holding it grants nothing else
  (the lesson of the first platform's `UpdateChannel` trap, where one permission both published and
  could rewrite deploy credentials). Deploy credentials are never on a row a merchant can
  write, and never in a repo or a sandbox; a build gets only a 15-minute credential for a private
  staging folder, after a passing report, and never one that names a build folder
  ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §4 step 8, §9).

### 9.2 The AI designer loop

`saas/ai-designer`, with the storefront side in [../storefront/ARCHITECTURE.md](../storefront/ARCHITECTURE.md) §6.
**Decided 2026-10-08 with Gaurav on #470 ("Plan A")**: the AI writes the store's theme code in
the store's own sandbox, behind the walls of storefront ARCHITECTURE §3.

```
"Your brand" saved (shop name and logo at least), or Home's logo step skipped (#2131)
  → chooseTemplate: the template becomes the theme (the store category's own, without the gallery, when it
    has one: #1537); the first time, the store repo is created
    (§5 steps 4–8); later, "keep my words" or "use template text", and the template's own images replace the old
    template's, never one the store pushed itself (storefront ARCHITECTURE §3.4 "Images")
  → Storefront › Assets: `libraryAssets` lists the merchant's files; the composer picks one as `image`
  → importDesignImage(url) (optional, before askDesign): the platform fetches a public image into the store's files
  → askDesign(text, image?, sampleSite?, model?, page, device, mode?, run) (`run`, the client's UUID: it answers the run
    id at once and runs as a `DesignRun` Workflow whose answer `designRun(run)` reads; AI-STUDIO §4 "A design run", #1563)
    (`text` up to 10,000 characters, so a whole design
    brief fits; the composer counts from 8,000 and won't send past it; `mode: chat` answers in words only: no files, no
    sandbox, no change; it takes one `ai_prompts` unit like a change and is metered as a `design` run): the Worker asks the model (one of
    `studioSession.models`, the account's models, the default first) with the
    store's theme files, core's theme API and its rules, the page and screen size, the last
    four requests with the AI's replies and the store summary (storefront ARCHITECTURE §6.2, #1242: settings, brand, collections, best
    sellers, top collections and cities, offers on now; never personal data), with read-only lookups it may call
  → every open studio of the store follows it live over `/api/studio/live` (#1237): each step (reading, asking,
    checking, each repair, saving, updating), a chat's words as they stream, then the outcome askDesign answers; events
    only, never the request's words or a file ([../storefront/AI-STUDIO.md](../storefront/AI-STUDIO.md) §4 "Live progress")
  → a short or vague request for a new look may be answered with up to 3 quick questions, each with 2 to 4 answers from the
    store summary, or a plan, instead of edits (#1243; AI-STUDIO §4 "A plan"): answerDesignQuestions(messageId, answers,
    skip?, run) → the plan (pages home first, their sections, the header and footer); changeDesignPlan(messageId, text, run) (≤3), both design runs like askDesign;
    buildDesignPlan(messageId, run) → every page, home first, each its own change through the fast gate below, swapping into the
    frame as it passes; cancelDesign ends it after the current page; the build is one history entry, so one Undo takes it back
  → the model answers with edits (#1238: exact search-and-replace edits, new files whole, deletions named); the store's
    Durable Object applies them to the theme it holds and runs the whole files in the store's container: the fast gate
    (allowlist, validator, typecheck, bundle, byte budgets, content checks)
      fail, or an edit that doesn't apply → the model repairs from the exact errors (≤3) → else refused: nothing
      changes and the reply says so
  → pass → a commit in the store's private draft, kept first in the Durable Object's own storage; the studio frame
    shows it at once, and the draft bundle, the preview (the same bundle) and design_draft follow in the background;
    askDesign answers once that save and its message are written ([../storefront/AI-STUDIO.md](../storefront/AI-STUDIO.md) §4, #1241)
  → undo (revert the latest change), discard (back to the live version's commit),
    Open preview (signed link)
  → publishDesign: the publish pipeline (§9.1) builds the draft from private storage → a new
    version in the history; once it is live, its tree is pushed to the store repo as one squashed
    commit with a platform-written message (GitHub App)
```

**Guardrails, in priority order** (PLATFORM-PROMPT §2 item 14):

1. **Walls, not prompting**: a change becomes the draft only after the file allowlist, the
   validator and the fast gate accept it, and goes live only after the full gate
   (storefront ARCHITECTURE §3.3, §4.2). Prices, stock, products, shipping and checkout
   behaviour are core's and the engine's, so asking for them changes nothing; the reply
   points to Products or Settings.
2. **Never trusted, never given anything**: the model's output is a file diff, data until the
   gates pass it. The sandbox has no network and no credential; the model call, the keys, the
   draft and the push to GitHub stay in the Worker and the Durable Object.
3. **Per-plan budgets**: AI tokens per month (or the merchant's own OpenAI or Anthropic key
   on plans without included AI; *since 2026-11-13* a DeepInfra key, `sk-di-…`, is an OpenAI key that the key's prefix
   sends to DeepInfra's fixed OpenAI-compatible host, with the studio offering the chat models that key lists, priced from
   DeepInfra's own list, only from families known to call tools (the studio's agent needs them: Claude, DeepSeek V3 and later,
   Qwen3, GLM-4.5 and later, Kimi K2 and later, Gemini, gpt-oss, Llama 4); a model it doesn't tag `vision` is sent a note in place of each image: `integrations/ai/deepinfra.ts`) and build minutes (meters, §6). A budget reached stops new
   requests and publishes, never one in progress. Repairs and gate runs don't count (§9.1).
4. **Draft before publish, always**: the AI never writes straight to live.

**Studio sessions** (storefront ARCHITECTURE §6.1): one Durable Object and one container per
store with a studio open; one change at a time per store (a second tab waits); a container
stops 2 minutes after the studio closes, after 5 idle minutes and at 3 hours, and restarts from the last saved draft
(private R2) with any change kept in the object's storage reapplied ([../storefront/AI-STUDIO.md](../storefront/AI-STUDIO.md)
§7, #1241); `studioActivity` (the studio's read access, open to staff impersonating and a support session that may write (#1344), unlogged) wakes it on
focus or typing, at most every 30 s; when the account's container limit
is reached, studios queue and show their place. Container time is recorded per request in
`ai_run.sandbox_ms`.

**Versions**: every publish is a numbered version holding its commit, template, core version,
gate report and build in R2. **Go back to this** makes that version's build live again by moving
the pointer (no build, no build minutes; a rebuild, uncharged, if the build is gone, **or if a security
release of core is newer than the version's core**, so a forced fix is never undone; a version
whose theme fails the gate on the fixed core can't be gone back to, and the merchant is told why), then resets
the draft to that version's commit (decided 2026-10-08 on #470). The history is kept for the plan's
number of days; the live version always stays.

**Brand and search and sharing** (`storefront_brand`, `storefront_seo`, #471) reach the theme
through core (`useStorefront()`), never through the AI's files; they go out with the next
publish of any kind, except the home page's search and sharing, which re-renders the home page
at once (a single-page render, no allowance).

**Metering**: every request writes an `ai_run` row: store, requesting user, prompt, model,
tokens in and out, cost (minor units and currency), container time, repair attempts and their
cost, outcome (changed, nothing changed, refused, failed). Tokens in count every input token, cached ones too; the
cost prices each part at its own rate (#1238): input read from the provider's prompt cache at the cache-read price,
input written to it at the cache-write price (Anthropic's 1.25×), the rest at the input price (`registry.ts`,
`costOf`). The merchant's meter counts the request's own tokens; repairs are recorded as the platform's cost. It is the source for the AI
meter, usage billing and §12's metrics; build minutes come from `publish_run`. **A plan is one prompt unit** (#1243): the
request that asks the questions (or plans at once) takes the month's `ai_prompts` unit and its `ai_run` is the flow's run;
the plan's call, each changed plan's and each built page's are `design` runs with `parent_run_id` that run, billed like it,
taking no unit; a page's repairs are `repair` runs under the page's, the platform's. The meter's request count and recent
requests count only runs with no parent.

~~**Open**: where the agent executes~~ **GitHub Actions** (decided 2026-10-05 on #284);
~~one Store API call, no agent run (2026-10-08 on #470)~~ **Cloudflare Containers**, one per
store with a studio open (decided 2026-10-08 on #470, "Plan A"); publish builds in the store
repo's GitHub Actions (decided 2026-10-09). ~~Whether the AI reads the
store's catalogue~~ ~~**It reads a sample** (about 12 products: names and prices; photos dropped
on #470), metered in `ai_run` (decided 2026-10-05 on #337)~~ **It knows its own store** (decided 2026-11-04 on
#1242): everything of the store but personal data, as a summary in every prompt and read-only lookups (the full
catalogue with photos, best sellers, offers), each one query for the acting store, the summary kept beside the studio
and rebuilt after 10 minutes (storefront ARCHITECTURE §6.2). No customer's name, phone, email or address, no single order
and no discount code reaches the model; a city appears only with orders from at least 5 shoppers. Themes show best sellers and offers
live through core (`useProducts({ sort: 'best-selling' })`, `useOffers()`), never written into theme code.

### 9.3 The AI gateway (#950)

One request shape for Claude and ChatGPT, for a store's API key (`ai.run`) on the portal host: `POST /api/v1/chat/completions`
(JSON, or SSE with `"stream": true`), `GET /api/v1/providers`, `GET /api/v1/providers/{provider}/models`. Code:
`integrations/ai` (`gateway.ts` the interface and error codes, `anthropicChat.ts`, `openaiChat.ts`, `registry.ts`, `retry.ts`),
`saas/aiGateway` (whose key pays, the budget, metering), `apis/store/aiGateway.ts` (the REST path), `saas/storeAiAccount`.

**Layers (the studio's path).** `/api/v1` still goes through the chat adapters above. The studio's model call is built from
separate layers in `integrations/ai`, each knowing one thing:

| Layer | Folder | Does | Never does |
|---|---|---|---|
| Canonical format | `canonical.ts` | One internal request, response and stream-event shape: text and image parts, tools, reasoning effort, structured output | Knows no provider |
| Request and response translators | `translators/` | Canonical ↔ Anthropic Messages, OpenAI Chat, OpenAI Responses; registered by format id. A feature a provider lacks is `UnsupportedFeature`, never dropped; a stream that ends with no terminal event yields an `error` event | Touch a credential or the network |
| Executors | `executors/` | Fixed host, headers (only through `headers.ts`), the credential, the deadline and the caller's abort, SSE parsing, upstream status → `GatewayError` with `Retry-After` read as seconds or an HTTP date; one renewal and one retry after a 401 on a sign-in | Translate, retry on their own, or pick a route |
| Credential connections | `saas/aiConnections` | Which connections a store may use now, their health and cooldown, the refresher that calls `saas/aiOAuth` (which locks the row and rotates the refresh token) | Reach another tenant's connection |
| Router | `routing/` | Primary route, authorised fallbacks, the one retry loop (`withRetry`, three tries, full jitter, honours `Retry-After`; a 429 is not retried), cooldown, cancellation | Fall back after the first streamed byte, on a refused key, a bad request, a refusal or a cancel |

Outbound headers: `headers.ts` is the only place. Defaults first, then the credential's, then the call's; each name is set once.
A Claude key is `x-api-key` with `anthropic-version`; a Claude sign-in is `Authorization: Bearer` with
`anthropic-beta: oauth-2025-04-20` and no `x-api-key`; an OpenAI key is a Bearer alone. `originator` and `chatgpt-account-id` go only
to the ChatGPT sign-in's endpoint (THIRD-PARTY-ACCESS §2.6).

- **Whose key.** A plan whose `ai_mode` is own key always runs on the store's own account. Otherwise the partner's default
  profile (#275) while the month's `ai_prompts` last, one prompt a call (taken before the call, given back if the provider was
  never reached). Once they are used up the store's own account takes over only if its Owner switched on *Use my own AI account
  when the plan's runs are used up* (`store_ai_account.use_when_plan_used`, off by default, audited); otherwise `AI_BUDGET_REACHED`.
  A key reaches only its own provider's models (`MODEL_NOT_FOUND` otherwise): no silent switch from Claude to ChatGPT.
  A DeepInfra key's models are the ones it lists (§9.2 rule 3), read from DeepInfra on every call, on `/api/v1` too, and never
  kept in the Worker: a model it doesn't list is `MODEL_NOT_FOUND`, and the answer's limit and price come from that list. A
  DeepInfra fallback runs its `preferred_model` if listed, else its first listed model, and is skipped when it lists none.
- **Connection health** (`saas/aiConnections`, migration 0373): each key profile and the store's account carries
  `last_validated_at`, `last_validation_status`, `cooldown_until` and `preferred_model` in the database, never in a Worker. A
  provider's `Retry-After` starts a cooldown (capped at 15 minutes, never shortened) on the model that was limited
  (`cooldown_models`, model to end time), so one model's 429 doesn't block the others on the same credential, and a cooled
  connection or model is skipped; a
  rejected sign-in shows as *needs reconnect*. Behind the partner's default only the store's own account can follow, and only
  when its Owner turned on `store_ai_account.fallback_authorized` (off by default, audited, `setStoreAiFallback`): a fallback
  changes who pays, so it is never silent and never another tenant's credential. Connecting a different key or sign-in turns it
  off again: the Owner's yes was for the account they authorised.
- **Rejected or unreadable partner default:** the gateway pauses (`AI_NOT_CONNECTED`); only a partner with no key at all uses
  `AI_PROVIDER_KEY`.
- **Validation before any provider or budget:** `.strict()` zod schema, 50 messages, 100,000 characters each, 400 kB a body,
  a model from `registry.ts` only (a name not listed is refused), tokens and temperature within the model's range. Provider-only
  parameters go in `options`; the OpenAI adapter takes `top_p`, `presence_penalty`, `frequency_penalty`, `seed`, `stop`,
  `response_format` and refuses the rest. Endpoints are fixed: no caller picks a host or a header.
- **Retries:** rate limits, an unreachable provider and a timeout are tried up to three times with exponential backoff and full
  jitter, honouring `retry-after`; a refused key, a bad request or an unknown model never. The router (the studio's path) never
  resends a rate-limited call: it records the cooldown from the first 429's `Retry-After` and goes to the next authorised route,
  or fails at once when there is none. Calls carry the caller's abort and a deadline: 60 s on `/api/v1`, and on the studio's path 180 s a try
  (the executors' own default is 120 s). The SDK clients retry nothing (`maxRetries: 0`), so there is one loop. `Retry-After` is read as seconds or an HTTP date.
  **Fallback is off unless the store's Owner authorised it** (`fallback_authorized`, below) and then goes only to that account, on a
  rate limit, an unreachable provider or a timeout, before any streamed byte; the call says it was used (`ai_fallback_used` in the
  technical log). It never rotates credentials to get round a limit, and never switches silently.
- **Errors** are codes only (`INVALID_CREDENTIALS`, `RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `TIMEOUT`, `CANCELLED`, `BAD_REQUEST`,
  `MODEL_NOT_FOUND`, `CONTENT_REFUSED`, `OUT_OF_CREDIT` for a 402 or an exhausted quota, never retried) with no upstream text,
  header or key.
- **Metering:** each call is an `ai_run` of kind `gateway`: model, provider, tokens, cost in US cents, `billed_to`, the key's
  id; the prompt column is empty and no answer is kept.
- **Prompt caching (the studio's path, #1238):** a canonical text part may carry `cache` and a request `cacheSystem`; the
  Anthropic Messages translator turns each into a `cache_control: { type: 'ephemeral' }` marker (5 minutes) on that block,
  at most three a request (the rules, the shop, the theme: storefront ARCHITECTURE §6.2), and the OpenAI translators drop
  them, since OpenAI caches a request's prefix itself. The usage carries `cachedTokensIn` (read) and `cacheWriteTokensIn`
  (written), both counted in `tokensIn` too, and the cost prices each at the model's `cacheRead` and `cacheWrite` rates in
  `registry.ts` (Claude Opus 5.5 and Sonnet 5.5 read at the published $0.20 per million; the other Claude models at 0.1× and
  writes at 1.25× their input price; OpenAI's cached input at its published price, with no write premium). Anything that
  changes between two asks goes after the last marker, and the tools offered never change within a change. The Store API's per-minute and per-month call limits (ACCESS §5.6)
  apply as to any key.
- **Differences between the providers.** Both take a system message and turns; `system` may be text or native text blocks, and
  a `role: system` turn is accepted. A request with no `user` turn is refused with `INVALID_INPUT`. Claude moves every system
  turn into its top-level `system` field after any supplied system text or blocks, so a system turn placed after a user turn is
  read before the conversation, not at its place in it; OpenAI-compatible Chat Completions keeps them as system messages in
  order. Claude takes the system apart from the messages and caps temperature at 1, OpenAI at 2. Tool calling, structured
  outputs and images are **not** in `/api/v1`'s shape yet: a provider-only feature goes through `options` where the adapter
  lists it, and is refused otherwise. The studio's translators do take images (all three formats), tools, reasoning effort and
  structured output where the model allows them, and refuse the rest with `UnsupportedFeature`. A failed tool result goes to the
   OpenAI formats as text starting `Error:`, since they have no flag for it. The ChatGPT sign-in is text only.
- **Output size:** `maxTokens` is optional and defaults to the model's maximum output; above the maximum it is refused with
  `INVALID_INPUT`. The allowance counts calls, so a bare call with the default is not charged more against it; only its tokens
  and cost are recorded.
- **Studio failures (HTTP stays 200).** A provider failure leaves the draft untouched, records the chat's error line as
  `change_failed:{reason}` and the technical log's `code` as the error class and code. Reasons: `RATE_LIMITED`,
  `PROVIDER_UNAVAILABLE`, `TIMEOUT`, `SIGN_IN_EXPIRED`, `CREDENTIALS_REJECTED`, `BAD_REQUEST`, `DECLINED`, `OUT_OF_CREDIT`; the portal words each, and any
  other reads as the plain "I couldn't make that change". The month's request is **still counted** after a provider failure (as before this change); only a studio that never reached the model gives it back. The code is read on the Worker's side, because
  an error's class and code do not survive the studio's RPC. A refusal, a cut-off answer or a stream error never returns text the
  studio could apply.
- **Streaming:** `text/event-stream` with `text` events (`{text}`) then one `end` (`{provider, model, finish, usage}`), or an
  `error` (`{code}`); closing the connection cancels the call and gives the plan's prompt back.
- **Deploying and rolling back.** Migration 0373 adds nullable or defaulted columns to `store_ai_account` and `partner_credential`, so
  the previous Worker reads and writes both as before; roll the Worker back first and leave the columns. No new variable: the layers
  read the keys and tokens the gateway already resolves (`AI_SIGN_IN` still gates the sign-ins). Fallback is off for every store
  until an Owner turns it on. The migrations folder has three `0369_*` files already; 0373 follows the highest number (0372 is #874's).
  Every statement is `add column if not exists`, so a database that ran this file under its earlier name, 0372, applies it again harmlessly.
- **Not built.** Limits on concurrent calls per connection across Workers (a cooldown after a rate limit is the only shared state;
  a counter would need a table or a Durable Object); a third provider (the `provider` CHECK constraints name two); revoking a
  grant at the provider (Disconnect deletes the tokens here only); key-encryption-key rotation.
- **Not OpenAI-compatible:** the path and body are Shopevy's own. An OpenAI-compatible layer is a card of its own.
- **Signing in instead of pasting a key (#950; THIRD-PARTY-ACCESS §2.6).** A store's Owner (Storefront › AI) and a partner's
  console (Integrations) may connect a Claude or ChatGPT account, each on the provider's own CLI client and with the code pasted
  back (§2.6 states the risk). Owners are separate: a store's account is `store_ai_account` (one per store), a partner's a
  `partner_credential` profile with `auth_type 'oauth'`; neither is ever read for the other. Code: `integrations/ai/oauth` (the adapter:
  authorize URL, exchange, refresh, the model adapter), `saas/aiOAuth` (begin, submit, the token for a call).
  Flow: `beginStoreAiOauth` or `beginPartnerAiOauth` seals the PKCE verifier and keeps only the hash of `state` in
  `ai_oauth_attempt` (one live attempt per owner, ten minutes) and answers the provider's address, which the screen opens in a new
  tab; the person pastes back `code#state` or the address, and `finishStoreAiOauth(response)` or `finishPartnerAiOauth(response)`
  checks that the attempt is this owner's and this person's, exchanges the code and stores the tokens in one transaction. A wrong,
  replayed, expired or other-owner answer is `OAUTH_EXPIRED`. **A sign-in's token** is renewed under the row's lock when within a
  minute of its end (the provider rotates the refresh token); a grant the provider refuses marks the account `rejected`, and the
  gateway answers `AI_ACCOUNT_EXPIRED` (409), or `AI_ACCOUNT_UNAVAILABLE` (503) when the provider can't be reached for the renewal,
  with no model call. **Runs on a sign-in** are `ai_run` rows with `auth_method 'oauth'` and a cost of 0: the person's own plan pays.
  The ChatGPT route refuses `temperature` and every provider option and sends no output-token cap. Neither provider is asked to
  revoke on Disconnect or replacement; the tokens are deleted here. A sign-in, a partner's or a store's, serves the studio (§9.2) and
  never `/api/v1` (one person's subscription is not a shared API: THIRD-PARTY-ACCESS §2.6). Both sign-ins are off unless the Worker
  variable `AI_SIGN_IN=1`; off, the console shows them unavailable and a connected one is not used.

---

## 10. Fleet

This is where repo-per-store fleets normally die. The AI never touches core, so **core stays
upgradable across every store**, but every store's theme is its own code, so each upgrade is
built and gated per store, and the upgrade bot must exist from day one.

- **Core versions**: `@shopevy/storefront-core` follows semver on GitHub Packages
  (`core_release` records each one, with its sandbox image). Every store's pinned version is
  on its `storefront` row, so drift is visible (CONSOLE-DESIGN L1: "132 stores are 3+ versions
  behind").
- **Upgrade bot** (`jobs/workflows/core-upgrade.ts`): for a release, build each store's current
  published commit with the new core in its repo's workflow, in the new version's build image
  ([../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md) §8), apply the release's codemods, run the full
  gate and a visual diff against the live site; for a **patch or minor**, a store that passes
  goes live on the new core and its repo's `package.json` (core's pin) and template files are committed; for a **major**, the
  result is recorded and the new core reaches the store only at its merchant's next publish
  (below); a store that fails gets the **migration agent**
  (the AI with the errors and the upgrade notes, under the same walls); a store still failing
  **stays on its old version**, pinned, with an alert (CONSOLE-DESIGN L1–L3).
  **Built on #485** (`saas/fleet/upgrade.ts`, one `jobs/workflows/core-upgrade.ts` instance per store, named by its
  `core_rollout_store` id): the store's StudioSession makes the upgrade's commit in a sandbox of the new version
  (storefront ARCHITECTURE §7.1) on the store's own code (its live build's source bundle, or the build of its own theme
  the baseline replaced), with the template files of the new core read from `templates/{to}/skeleton.json` and those
  only `templates/{from}/skeleton.json` had removed (#1416; storefront ARCHITECTURE §2.2, §7.1; the security fallback's
  commit too, a missing `skeleton.json` failing the upgrade as `upgrade_crashed`), kept privately under `upgrades/{store}/` with the files it changed; then a publish run of kind
  `upgrade` (`security` for a security fix) with the new core, which starts only when the store has no publish running or
  waiting, never merged into one. A patch or minor that stays live is `live`, and `storefront.upgrade_push` takes its
  files to the repo's `main` through the push API; a major is built and gated with `check_only` (checked, never
  uploaded or switched), `passed`, and waits on `storefront.core_upgrade_version`/`_commit` for the merchant's next
  publish; anything else is `pinned` with the code on `core_pinned_reason`, `storefront.core_pinned` in the activity log
  and `core_upgrade_pinned` in the technical log, and the live build as it was. *Decided on #485:* while the merchant's
  studio is open the sandbox answers busy, and the bot waits 10 minutes at a time, two hours at most, then pins the store
  as `studio_busy`; a store with a publish running or waiting is waited for 5 minutes at a time, six hours at most
  (`store_busy`); a build is waited for four hours at most (`build_timed_out`), then its run is failed unless its build already switched, whose post-deploy checks get half an hour more to end, so a build never goes live behind a store marked pinned.
  An upgrade whose Workflow fails past its step retries pins its store at once (`upgrade_crashed`); one still running
  past the longest those waits allow (`upgradeDeadlineMs`, about 37 hours) was lost, and the tick pins it
  (`upgrade_stuck`), so a rollout never waits on it for ever: a canary pinned either way pauses the rollout as any other.
- **Canaries, then waves**: a canary group first, then percentages, with pause and roll back
  per rollout; per-store gate result shown (L2). A rollout is a platform-level `job`.
  **Built on #485** (`saas/fleet/rollout.ts`, `saas/fleet/admin.ts`; the Admin API's `coreRollouts`, `coreRollout`,
  `coreRolloutStores` (#1312: one rollout's stores by position, filterable by state, never the gate's report) and
  `navBadges.pausedRollouts` (#1312), `startCoreRollout`, `pauseCoreRollout`, `resumeCoreRollout` and `rollBackCoreRollout`, `fleet.read` and `fleet.manage`,
  each write audited with its reason as `core_rollout.*`): a rollout is a `core_rollout` row, not a `job`, and the
  every-minute cron moves it. Its first tick enrols every store not closed whose live build is on an older core (and
  that has no passed major at or past the version waiting); five stores, picked by a hash of the store and the rollout,
  are the canaries (`position` 0), the rest get a place from 1 to 100. Each tick starts pending stores, lowest place
  first, while upgrades running across every rollout stay under the org's Actions jobs at once
  (`GITHUB_ACTIONS_JOBS`, 20 unless set; storefront LIVE-SHOP §10): half of them for a rollout, all of them for a
  security fix, which so goes ahead of merchants' own and automatic publishes. Once the canaries end, a canary
  pinned or on the baseline pauses the rollout (`core_rollout.paused`, `canary_failed`, for an engineer to look);
  otherwise the waves reach 10, 25, 50 and 100 stores in a hundred, each once the one before has ended, and the rollout
  is done. Pause stops new starts (running upgrades finish); resume goes back to the phase it left, except that resuming a rollout whose canaries have all ended (the pause `canary_failed` causes) accepts them and starts the first wave, so it isn't paused again for the same canary. Roll back stops
  new starts and puts back, twenty a minute, every store it took live: the pointer moves back to the build before the
  upgrade (`storefront.rolled_back`, `core_rolled_back`), and a passed major's waiting upgrade is dropped; a store
  whose live build moved on since (a publish or a page render) keeps it, marked `moved_on`. *Decided on #485:* one
  rollout at a time, so no store is upgraded by two at once.
  **A release starts its own rollout once promoted:** promote.yml's last step (`release:rollout`) starts the rollout of
  the promoted commit's core version as the `core-release` job (`core_rollout.started` with `release`), patches, minors
  and majors alike, so no store moves before the API it needs is live. It starts none when release.yml hasn't recorded
  that version yet, when a rollout to it already exists, or while another rollout is running or paused; that last one
  says so (`core_rollout.not_started` with `rollout_active`, technical log `core_rollout_not_started`), for staff to
  start it once that one ends. *Decided 2026-10-31 (Kshitij).* Dev does the same for every `<version>-dev.<run>` it publishes: dev.yml's last step (*Core rollout*) records the dev build whose image the API Worker was just deployed with, and starts its rollout, so dev's stores follow the dev core without anyone starting it (#1205). A change to core or the sandbox redeploys the Worker too, so the Worker and the rollout always name the same image. A push that lands before release.yml has pushed its image rolls out the previous build; the next push catches up.
- **Majors** may change the look or the theme contract and ship **upgrade notes** and
  codemods. Each published version is **pinned** to the core version it was built with
  (decided 2026-10-08 on #470); a major's new look reaches a store only at its merchant's next
  publish, so **the merchant** still approves visual changes (decided 2026-10-05 on #337).
- **Security fixes** are forced to every store as a patch. A store whose theme can't build on
  it, even after the migration agent, is served the **baseline theme** with its own colours,
  fonts and words until repaired or republished, and its merchant is told (decided 2026-10-08
  on #470).
  **Built on #485**: when the upgrade's build fails the gate, the **migration agent**
  (`StudioRunner.migrate`) asks the model with the build's failing checks and the releases' notes, on the upgrade's
  commit in a sandbox of the new version, through the same validator and fast gate with up to five repairs; each ask
  is an `ai_run` of kind `migration` (its repairs `repair`), billed to `platform`, asked by no one; its commit is built
  again and, live, the store reads `migrated` (a major's, `migrated` and waiting). *Decided on #485:* the agent repairs
  only what the gate refused; a build the post-deploy checks rolled back, or one that never ran, is pinned as it is. The
  Workflow passes no agent until a model reaches it (the partner's AI key, #275; Shopevy holds none,
  THIRD-PARTY-ACCESS §2.6), so until then a failing store goes straight to pinned or the baseline. For a security fix
  still failing, the store's sandbox writes the **baseline fallback** (storefront ARCHITECTURE §7.1) as a commit of its
  own, built with `baseline` (the look may change) and switched like any build; live, the row reads `baseline` with
  the failure's code, `storefront.theme_mode` is `baseline` with `baseline_reason` and the own-theme build it replaced,
  `storefront.baseline_served` is recorded, and the merchant gets the `storefront-baseline` email once (keyed by the
  store's upgrade). The baseline is **never pushed** to the repo, whose `main` keeps the store's own theme; the studio
  of a store without a draft opens on its own theme, and a later rollout upgrades that theme, not the baseline. The
  merchant's next design publish, or that upgrade going live, sets `theme_mode` back to `own`. A baseline build that
  fails too leaves the store pinned on its old core.
- Without this, a checkout fix or a dependency CVE becomes 1,000 manual pull requests.

**Templates** are the starting themes of storefront ARCHITECTURE §2.3, and merchants **never
get direct repo access** (decided 2026-10-05 on #337).

---

## 11. Support access and audit

Specified in [ACCESS.md](ACCESS.md) §8 (support access) and §10 (audit), from
USERS-AND-DOMAINS §4.1. In short, and not to be restated elsewhere:

- A standing merchant setting, **On by default**, that the Owner can switch off; sessions are
  **read-only, time-limited, need a reason or ticket**, show a banner to everyone in the store,
  and appear in the merchant's support access log and the audit log. Write access is a
  one-session elevation the merchant approves. **This is a partner capability only**: staff
  never open a support session, they impersonate (ACCESS §8.1).
- **Every write and every sign-in is logged** with the real actor, scope, action, target,
  changes and reason, in the activity log ([LOGGING.md](LOGGING.md)). It can't be edited or
  deleted, and its entries appear on the store and partner pages they concern
  (CONSOLE-DESIGN P1–P3).

The SaaS layer owns `store.support_access_allowed`, the `support_session` table and the `activity_log`
and the services that write them; every Platform and Admin API write goes through a resolver
scope that writes the activity entry structurally, so "did this write log?" is never a review
question.

---

## 12. Metrics from day one

The model's viability rests on two numbers, tracked **per store per month from the first
store** (PLATFORM-PROMPT §2 item 24). They need a home at the moment the work runs, which is
why `ai_run`, `publish_run` and `job` are tables, not logs:

- **Build minutes**: if not roughly flat per store, repo-per-store doesn't reach 1,000 stores.
- **AI tokens and cost**: the input to plan pricing, **container time and repairs included**
  (the platform's own cost, §9.1).

Also: provisioning success rate and **time to first store**, failed builds after AI edits,
**changes refused after repairs, publishes refused, bisected or rolled back, and stores pinned
or on the baseline theme** (storefront ARCHITECTURE §4.2, §7), studio queue waits, core version
drift, "Publish now" presses against allowance, automatic publish volume, domain
time to live. Each is available per partner and per store (CONSOLE-DESIGN B2, K3, N1–N3), with
outlier alerts ("AI cost 6× plan allowance this month"). Every log line carries request,
partner, store and seller ids.

**Dispatch** (the time to accept, deliveries reaching unassigned, offers per delivery, failed push sends and late steps) is measured **per store only**, as log lines that carry the store id and no
partner id (DELIVERY §3, Measured); a partner's view joins each store to its partner.

---

## 13. Which API exposes what

The SaaS layer is services; the APIs expose them with a declared API, permission and scope per
resolver (PLATFORM-PROMPT §2 item 17). The Store API never carries platform operations above a
store (§5.5 there).

| Capability | **Store API** (merchant, portal host) | **Platform API** (partner, `platform.shopevy.com`) | **Admin API** (staff, `admin.shopevy.com`) |
|---|---|---|---|
| Create a partner and invite its Owner (or the partner signs up, §3.2) | | Sign-up: anyone, `POST /api/auth/sign-up` | Partner manager, Super admin |
| Partner checklist, go-live checks, go live | | Own partner | Any, through a setup session (ACCESS §8.2): Partner manager, Super admin |
| **Approve** or send back a partner (only those submitted before 2026-12-07, §3.2); pause, offboard, close | | Request only | Partner manager, Super admin |
| Look, words, email templates, email sender | | Own | Any |
| Partner domains (portal host, email sender) | | Own | Any; re-check |
| Plans, prices, entitlement values, "Publish now" allowance | Read own plan and usage; public: the host partner's live plans (`pricing`, §6.1) | **Edit own**, within ceilings | Any; set ceilings |
| Automatic publish interval | Read next run | Set per plan, never more often than hourly (decided 2026-10-05 on #337) | Set default and per-plan overrides |
| Merchant signup | Sign-up on the portal host | Create a merchant (invitation) | Create for any partner |
| Store state: trial extension, suspend, restore, close | Owner: cancel own | Own stores, account level *(ask suspend)* | Any; move to another partner (second approver) |
| Subscription and payment method | Owner: own | Own merchants, when it bills them | Finance: any |
| Billing with Shopevy (partner invoices, payouts) | | Own (Finance, Owner) | Finance: any |
| Custom domain | Owner: connect, re-check | See status | Any; re-check |
| Provisioning progress and retry | Own signup progress | See status | Retry, undo and clean up |
| "Publish now", publish status | Publish capability | See status | Publish without allowance |
| AI designer runs, undo | Own store | Usage only | Usage and runs for support |
| Fleet: core releases, rollouts, drift, pinned stores and stores on the baseline theme | | | Engineer on call, Super admin |
| Support access setting and log | Owner: setting; everyone: log | Start a session (own stores) | See the setting and every session; **staff never start one** — they impersonate (ACCESS §8.1) or open a setup session (§8.2) |
| Activity log ([LOGGING.md](LOGGING.md) §6) | The store's entries, shoppers' included (Owner); own actions (everyone) | Own users, own partner account and merchants' accounts; never inside stores or shoppers | Everything |
| Metrics and usage | Own usage against plan | Own partner and stores | Everything |
| Integration credentials | | | Status only, never the value |

The Platform API is GraphQL like the others (decided 2026-10-03 on #155;
`apps/api/schema/platform.graphql`).

---

## 14. Open questions

**Partners and accounts**
- What happens to a closed partner's stores (contractual)?
- Can a partner hide Shopevy completely (portal, emails, storefront, invoices)?
- Which partner-console actions need a second approver?
- How long does an old portal host keep redirecting after a change?
- Which email templates and languages are editable per partner?

**Plans and billing**
- Plan names and contents (house partner and defaults for new partners).
- ~~The merchant billing model: by the partner, by Shopevy on its behalf, or both, and
  which comes first.~~ By the partner (decided 2026-11-26 on #1743, §7.1). Wholesale pricing: per
  store, per plan, revenue share, minimums?
- ~~When the partner bills its merchants, how does the platform learn a store's status?~~ From its Razorpay, read back
  (decided 2026-11-26 on #1744, §7.4); without Razorpay connected, the partner sets it by hand.
- ~~Dunning policy: when does past due become suspended, and what does a suspended or past-due
  storefront show?~~ After 14 days; past due keeps selling, suspended shows the unavailable page
  (decided 2026-10-05 on #284).
- ~~What does past due mean for the store's vendors?~~ They keep working and aren't told (decided 2026-10-05 on #337; §4.2).
- Promotions on plans for merchant signups.
- ~~May partners set their own automatic publish interval, within a platform minimum?~~ Yes, per plan, minimum hourly (decided 2026-10-05 on #337).

**Provisioning, storefronts and fleet**
- ~~Does "under two minutes" include the first live build?~~ No: the portal and preview (decided 2026-10-05 on #337).
- ~~Cloudflare hosting model per store (Pages, Workers, Workers for Platforms).~~ A Pages project
  per store (decided 2026-10-05 on #284); replaced by R2 and one edge Worker for every store
  (decided 2026-10-09, [../storefront/LIVE-SHOP.md](../storefront/LIVE-SHOP.md)).
- ~~Wildcard custom hostnames~~ (Enterprise only) and ~~per-hostname limits and price~~ ($0.10
  after 100, up to 50,000) answered 2026-10-09; apex domains still open (§8).
- ~~Where the AI agent runs~~ (GitHub Actions, decided 2026-10-05 on #284; **Cloudflare
  Containers**, decided 2026-10-08 on #470; builds moved to store repos' GitHub Actions on
  2026-10-09); ~~does the AI read the catalogue~~ ~~a sample of about
  12 products (decided 2026-10-05 on #337)~~ its own store's summary and lookups, never personal data (#1242, §9.2).
- The container limits and price at the expected number of open studios, and whether a plan caps
  simultaneous studio sessions *(decide, INF 0 #287 and the sandbox card)*.
- ~~Staging storefronts per store, or preview builds only?~~ Preview builds only (decided 2026-10-05 on #337).
- ~~One template, or several theme families?~~ One template (decided 2026-10-05 on #337), with
  six starting themes and "Start from scratch" in it (decided 2026-10-08 on #470).
- ~~Do merchants ever get direct repo access?~~ Never (decided 2026-10-05 on #337).
- ~~Who approves visual changes from a core major?~~ The merchant (decided 2026-10-05 on #337).

**Retention**
- ~~What happens to a store's repo, live site, assets and data on cancellation and on closure:
  retention window and export path?~~ Live to the end of the paid period, then everything kept 90 days with export, then deleted (decided 2026-10-05 on #337).
