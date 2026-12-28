# USERS-AND-DOMAINS.md

Who uses the platform, where each of them signs in, and which hostnames exist. **Decided
2026-09-27; Admin moved to its own console and host 2026-09-28.** Where older documents say
"brand" they mean a **partner**'s white-label identity, and where they say "DF Admin" they
mean the admin console at `admin.shopevy.com` (#2140; on `dripfunnel.ai` until setup/prod.md §3.10).

Last updated: 2026-12-24 (#2140: the consoles on `admin.shopevy.com` and `platform.shopevy.com`, the house partner's names on `shopevy.com`, dev's custom hostnames end in `-dev`). Before: 2026-12-23 (#2139: slugs ending in `-dev` reserved; dev's shops on `{slug}-dev.my-store.one`, §2). Before: 2026-12-07 (partners sign up themselves and go Live once the go-live checks pass, no approval, §3). Before: 2026-11-26 (#1732: the templates' demos on `demo.my-store.one`, and `demo` reserved, §2). Before: 2026-11-09 (#1344: staff impersonating keep the store's card and billing, never its payment gateways; support once allowed may set the store up, §4.1, §4.2). Before: 2026-11-08 (#1340: support makes changes without asking until the store's own domain connects, and never sees shoppers' details, §4.1). Before: 2026-11-06 (#1328: a partner support session lasts 90 minutes, extendable once by 30, §4.1). Before: 2026-11-05 (#1293: support may set up a new store before its Owner accepts, §4.1). Before: 2026-11-05 (#1289: a staff impersonation lasts 90 minutes, §4.2). Before: 2026-10-22 (riders, a sixth kind of user, §1, with Gaurav; api/DELIVERY.md). Before: 2026-10-15 (every store's free addresses on `my-store.one`: `{slug}.my-store.one` live,
`{slug}-preview.my-store.one` preview; the partner's shop domain retired; built on #744, #745, `SHOP_DOMAIN` replaces `PREVIEW_DOMAIN`). Before: 2026-10-09
(previews moved to `{key}.webpreview.store`; §5's checks answered).

---

## 1. The six kinds of user

| User | Who | Signs in at | Does | Never sees |
|---|---|---|---|---|
| **Admin** | Shopevy staff | `admin.shopevy.com` (staff only) | Runs the whole platform: approves and manages partners, sees every partner and merchant at account level, fleet, billing, integrations | Nothing is hidden, but store-level access is only ever by **impersonating a user** (§4.2), audited; staff never open a support session (§4.1) |
| **Partner** | A company that white-labels the platform and sells it to its merchants. **Shopevy is also a partner** (the house partner) and onboards its own merchants the same way | `platform.shopevy.com` (the same host for every partner; not white-labeled) | Self-onboards, sets its branding and domains, its plans and prices, and manages its merchants at account level | Other partners; merchants' customers, orders and catalogues (§4) |
| **Merchant** | Owns a store, with their staff (Owner, Manager, Staff) | The partner's **portal host**, e.g. `store.partnerdomain.com`, in the partner's look | Lists products, sets up the storefront and its domain, runs orders and offers, invites vendors | Other merchants; the partner's other data |
| **Vendor** (seller) | A supplier the merchant invites to list products in the merchant's store | The same partner portal host as the merchant | Manages only their own products, stock and (by tier) their order lines | The merchant's and other vendors' data (unchanged from the archived design) |
| **Customer** | Buys from a merchant's store | The merchant's storefront domain, or the store's own shop app | Browses, buys, manages their account and orders, tracks a delivery | Everything else |
| **Rider** *(proposed)* | The merchant's own delivery person, invited by the merchant | The store's own delivery app (Delivery API on `{slug}.my-store.one`) | Accepts orders offered from the store's warehouses, picks them up, delivers them, collects cash on delivery ([api/DELIVERY.md](api/DELIVERY.md)) | Everything but the deliveries offered to or held by them |

**Customer accounts are per store** (decided): a person who buys from two merchants has two
separate customer accounts, because each is the merchant's customer, not the platform's.
Each store chooses whether shoppers sign in by email, mobile number or both (decided
2026-09-28, api/ACCESS.md §2.1).

**Rider accounts are per store** *(proposed)*, like customers': a person delivering for two stores
has two rider accounts and two apps ([api/DELIVERY.md](api/DELIVERY.md) §5).

**Merchant and supplier accounts are per partner** (decided 2026-09-28): one login covers
every store a person belongs to under one partner; the same email under another partner is
a separate, unrelated account, so white label never leaks (api/ACCESS.md §2).

---

## 2. Hostnames

| Hostname | Serves | Who uses it | Set up by |
|---|---|---|---|
| `admin.shopevy.com` | The admin console (`apps/ui/admin`) and the Admin API at `/api` | Shopevy staff (Admin) only | Fixed |
| `platform.shopevy.com` | The platform console (`apps/ui/platform`) and the Platform API at `/api` | Partner users only | Fixed |
| **Partner portal host**, chosen by the partner (suggested `store.<partnerdomain>`) | The merchant portal (`apps/ui/store`) in the partner's look, and the Store API at `/api` | Merchants, their staff, vendors | Partner, on `platform.shopevy.com` |
| `{slug}-preview.my-store.one` | Each merchant's storefront **preview** (client-rendered SPA, live data) ([storefront/PREVIEW.md](storefront/PREVIEW.md)) | The merchant and their team, by a signed link | Fixed: one wildcard on our own zone |
| `{slug}.my-store.one` | Each merchant's **live** storefront, its free address, which keeps working after they connect their own domain ([storefront/LIVE-SHOP.md](storefront/LIVE-SHOP.md) §6) | Customers | Fixed: the same wildcard |
| `demo.my-store.one/?theme=<key or name>` | Every template's **demo** on sample data (#1732, [storefront/PREVIEW.md](storefront/PREVIEW.md) §9) | Anyone with the address: staff and merchants open it from Templates | Fixed: the same wildcard |
| The merchant's own domain, e.g. `www.merchantbrand.com` | The merchant's **live** storefront (static build) | Customers | Merchant, in the portal |
| The partner's email sender domain | Email from the partner's platform (verification, invitations, receipts, order emails) | None (email only) | Partner (SES DKIM, SPF, DMARC records) |

Shopevy, as the house partner, uses the same pattern on its own zone: `mystore.shopevy.com`, served inside
`shopevy.com` by production's store-proxy with no custom hostname (#2140), and its stores are on `my-store.one`
like every other partner's. Dev and production share `shopevy.com`'s custom hostnames: a dev portal host or merchant
domain ends its first label in `-dev` (`store-dev.northstar.com`), and production refuses one that does (SAAS §8).

**Every store's free addresses are on one domain we own, `my-store.one`, for every partner**
(decided 2026-10-15 with Gaurav):

| Decision | Rejected | Why |
|---|---|---|
| Live `{slug}.my-store.one` and preview `{slug}-preview.my-store.one`, one label deep | Previews on `{key}.webpreview.store` and live shops on `{shop}.shops.<partnerdomain>` (decided 2026-10-09 and 2026-10-11, replaced); a partner's shop domain as an option on top | One proxied wildcard record and Cloudflare's free certificate cover every store, so a new store's addresses work at once with no partner DNS step and no Cloudflare for SaaS hostname per store ($0.10 a month after the first 100). Wildcard custom hostnames need Enterprise, and a second level (`*.preview.my-store.one`) needs a paid certificate. The price: free addresses show our domain, not the partner's; a merchant who wants their own brand connects their own domain. |
| **`{slug}` is the store's `slug`**: unique across the platform, set at signup from the "web address" field (filled in from the store name, editable), never changed afterwards ([api/DATA-MODEL.md](api/DATA-MODEL.md) §2.1) | Reusing `store.code` (unique per partner only); a slug made silently from the name; a slug the merchant can change | One domain for every partner needs a name unique across all of them. A slug that never changes needs no redirect, reservation or rebuild. A merchant who wants another address connects their own domain. |
| **Reserved slugs**: any ending in `-preview` or `-dev` (#2139), `demo` (#1732), and signup's reserved names ([api/SAAS.md](api/SAAS.md) §4.1) | — | `acme-preview` would take over `acme`'s preview host, `demo` the templates' demos, and a `-dev` name a host dev's shops answer on `my-store.one` (#2139). |

Dev's shops share `my-store.one`, every label ending in `-dev` (#2139, decided 2026-12-23 with Kshitij; `my-shop.dev` before):
`{slug}-dev.my-store.one`, previews `{slug}-preview-dev.my-store.one`. Production refuses `-dev` slugs, and dev's edge Worker
holds only `*-dev.my-store.one/*`, so neither serves the other's shops; no cookie names a parent domain, so they don't share
cookies either. Dev's shops ask search engines not to index them. Local development uses `my-store.localhost` (setup/local.md).

**One portal host per partner** (decided): a partner has exactly one brand, one look and one
portal host.

---

## 3. Onboarding

**Partner** (self sign-up, decided 2026-12-07 with Gaurav, replacing 2026-09-29's invite only)
1. **Signs up** on `platform.shopevy.com` (company name, their name, work email, country), or
   **Admin creates the partner** on `admin.shopevy.com` (name, Owner email, country). Either
   way the partner starts as *Draft*, and its Owner gets an invitation email to the partner
   console. The Owner accepts it, sets a password and 2-factor (never a password sent by
   email), and signs in.
2. Sets up branding, portal host, email sender domain, plans and prices, and legal pages.
   Each domain shows the DNS records to add and live verification status.
3. **Goes live** from the checklist once the go-live checks pass (SAAS §3.2). There is no
   approval, KYC or contract step; Shopevy's Super admins and Partner managers are emailed,
   and can pause the partner. Until it is Live, **merchants can't sign up under it**.
4. The Owner invites the rest of the partner's team; nobody joins a partner any other way.
5. **Shopevy staff can do all of this for the partner** (decided 2026-09-29), in part or
   in full, when the partner needs help: every step from 2 onward, including going live,
   through a **setup session** opened from the admin console (ACCESS §8.2). It
   works before the Owner has accepted, and the Owner's invitation can be held until the
   setup is done. The partner enters its own payment method and payout details.

Partner states: *Draft → Live → Paused (no new merchant signups) → Offboarding → Closed*.
*Awaiting approval* remains only for partners submitted before 2026-12-07 (SAAS §3.1).

**Merchant** (on the partner's portal host, or created by the partner)
1. Signs up in the partner's look, **or the partner creates the merchant from
   `platform.shopevy.com`** and the merchant's Owner gets an invitation to set a password
   (never a password sent by email). Either way the store is provisioned automatically.
2. Gets a preview link (`{slug}-preview.my-store.one`) and a live link
   (`{slug}.my-store.one`) straight away.
3. Designs the storefront with the AI, publishes, and connects their own domain whenever
   they like.

**Vendor**: invited by a merchant; signs in at the same partner portal host.

**Customer**: creates an account on the merchant's storefront, or checks out as a guest.

---

## 4. What a partner can see and do

**Account level, plus audited support access.**

A partner **can**, for its own merchants only:
- see and manage merchant accounts: plans, prices, limits and entitlements (including
  "Publish now" allowances), billing status, trials, suspend and restore;
- see domain, provisioning and publishing status, and usage against the plan;
- see **each store's aggregate sales and order count per month** in reports (decided
  2026-09-28): totals only, never an order, customer or product;
- **open a merchant's portal read-only for support**, under the consent rules in §4.1.

A partner **can't**:
- browse or export a merchant's customers, orders or catalogue outside a support session;
- change anything inside a merchant's store;
- see anything of another partner.

**Admin** has the same support-access rules inside stores, and account-level access to every
partner and merchant.

### 4.1 Support access (decided: a standing setting)

- **Setting**: in the merchant's portal, *Settings › Support access*: "Allow [partner name]
  support to view my store: On / Off". **On by default**; the Owner can switch it off at any
  time. When it's off, support can only ask the merchant to switch it on.
- **Sessions are time-limited** (90 minutes, extendable once by 30, decided 2026-11-06 on #1328, replacing 30), and need a
  **reason or ticket number** before they start. They can't change passwords, payouts (the
  payment gateways), the team or ownership, can't edit or export customers, riders or the store's data, and can't
  make API keys, apps or webhooks; once allowed they may set the rest of the store up, its own card for its plan
  included (decided 2026-11-09 on #1344).
- **Changes until the site is the merchant's own** (decided 2026-11-08 on #1340): until the store's own
  domain first connects, support makes changes without asking; from then on sessions are **read-only**
  until the merchant allows changes for that one session (ACCESS.md §8).
- **Shoppers stay private** (decided 2026-11-08 on #1340): support never sees a shopper's name, contact
  details, address or notes, in any session.
- **A new store** (decided 2026-11-05 on #1293): until its Owner accepts the invitation, and while it has
  no active Owner or Manager, support may open a session as the Owner and make changes to set the
  store up (ACCESS.md §8).
- **Visible**: while a session is open, the merchant's portal shows a banner to everyone
  signed in to that store: "[Partner] support (Priya) is viewing your store. Read-only. Ends
  in 28 min."
- **Logged**: every session appears in the merchant's *Support access log* (who, when, why,
  how long) and in the platform audit log. The store's Owners are emailed when a session
  starts (decided 2026-10-05 on #337).
- **Changing anything** (for example fixing a product for the merchant) needs the merchant's
  approval for that one session: support requests write access, an Owner or a Manager clicks
  "Allow" or "Deny" (decided 2026-10-05 on #337), and the elevation is logged.
- These rules are for **partner support**. Shopevy staff don't use support sessions; they
  impersonate users (§4.2).

### 4.2 Staff impersonation (decided 2026-09-28)

- **Shopevy staff can sign in as any partner user or any store user** (Owner, Manager,
  Staff, supplier users), from the admin console, to see and do exactly what that person can.
  Never as another staff member, never as a shopper.
- **Full access as the user**: the staff member acts with that person's permissions,
  including writes, **except** changing the user's password, 2-factor or sign-in methods, payout details (in a store, the payment gateways shoppers pay through), or ownership (transferring the store or partner, or changing the Owner). Those stay blocked even while impersonating, so
  the real user can never be locked out and money can never be redirected.
- **No consent needed**: it works whatever the merchant's Support access setting says. **The
  platform's terms must say so**: partners' and merchants' terms state that Shopevy
  staff may sign in as their users for support, without asking (decided; exact wording by
  legal).
- **Only Super admin and Support** can start one, with a **reason or ticket**, after
  re-authentication; it lasts **90 minutes** (decided 2026-11-05 on #1289, replacing 30), **extendable once by 30 minutes** as an explicit,
  logged action (decided 2026-09-30) and never silently. Past that, a new session with a new
  reason.
- **Visible**: the impersonated side sees a banner while it's open (every person signed in
  to that store, or that partner's console): "Support (Arjun) is signed in as Priya. Ends in
  28 min." Always "Support", never "Shopevy", so white label holds. The staff member sees an unremovable bar
  naming the user, the store or partner, and the time left.
- **Customer accounts** (shoppers) are the one kind of store data staff also see directly,
  read-only, in the admin console's Customers menu, without impersonating (decided
  2026-09-28): contact details masked in lists, every detail view logged, never addresses,
  order contents or payment details. Shoppers are never impersonated.
- **Logged as both**: every action is recorded as "Arjun as Priya" (the user as actor, the
  staff member as the real agent), on the platform activity log, the store's or partner's
  log, and the user's own "My activity".

---

## 5. DNS and certificates

Every partner portal host and merchant domain is added to our zone as a **Cloudflare for SaaS
custom hostname**, with certificates issued automatically. The console shows each record to add,
checks it, and reports progress (the archived domain flow, DESIGN-BRIEF flow 58).

**Verify before building:**
- ~~**Wildcard custom hostnames** (`*.preview.<partnerdomain>`, `*.shops.<partnerdomain>`) and
  which Cloudflare plan supports them.~~ Enterprise only (checked 2026-10-09). So every store's
  free addresses are on our own `my-store.one` (§2, decided 2026-10-15), with no custom
  hostname per store.
- **Apex domains** for merchants (`merchantbrand.com` without `www`): most DNS providers can't
  point an apex at a CNAME, so decide between requiring `www` with a redirect, or supporting
  apex records.
- ~~Limits and pricing per custom hostname at thousands of merchants.~~ 100 included, then
  $0.10 a month each, up to 50,000 below Enterprise (checked 2026-10-09,
  [storefront/LIVE-SHOP.md](storefront/LIVE-SHOP.md) §6).

---

## 6. What this means for routing (docs/ARCHITECTURE.md §2)

| Hostnames | How many | Risk for "Pages + `/api` Worker route on the same host" |
|---|---|---|
| `admin.shopevy.com`, `platform.shopevy.com` | Two, on our own zone | Low: standard Pages custom domain plus a Worker route |
| Partner portal hosts | One per partner, on partners' domains | **Tested 2026-10-05 (dev):** a SaaS hostname cannot reach Pages directly (522; the `Host` rewrite is Enterprise only). A catch-all Worker in front of Pages and the API works; serving the portal from Workers static assets remains the fallback. SAAS.md §8 |
| Live storefronts and previews | One or more per merchant | None: free addresses and previews are on our own `my-store.one` zone and merchant domains are Cloudflare for SaaS hostnames, all on the edge Worker; none uses Pages ([storefront/LIVE-SHOP.md](storefront/LIVE-SHOP.md) §5–§6, [PREVIEW.md](storefront/PREVIEW.md) §2) |

---

## 7. Open questions

- Support access defaults: session length, the email notice when a session starts, and the
  Admin exception for investigations (§4.1).
