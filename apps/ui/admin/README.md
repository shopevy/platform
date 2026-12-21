# admin

The admin console for Shopevy staff (DF Admin): a static SPA on Cloudflare Pages at
`admin.dripfunnel.ai`, calling the Admin API at `/api`. It manages every partner and platform.
Guide: [docs/ui/admin/](../../../docs/ui/admin/README.md); design: [CONSOLE-DESIGN.md](../../../docs/ui/admin/CONSOLE-DESIGN.md).

```bash
pnpm --filter ./apps/ui/admin dev   # http://localhost:5175, /api proxied to the local Worker
```

## The shell

`src/routes/_app.tsx` is the shell every signed-in screen sits in (`src/features/shell/`):
the header, the side bar, the banners under the header, and the phone drawer. Its loader
reads the signed-in staff member and the nav badge counts from `src/api/me.ts` and
`src/api/navBadges.ts` (the Admin API's `me` and `navBadges`); a visitor with no session is
sent to `/sign-in`. The header's search dialog asks `search(query)` once two characters are
typed, debounced, and lists the partners and stores the API returns.

## Talking to the API

Every module in `src/api/` sends its GraphQL operation through the app's one client
(`src/api/client.ts`, `createApiClient` from `@dripfunnel/shared/graphql`) and decodes the
answer with a zod schema written from `apps/api/schema/admin.graphql`; an answer in another
shape fails with the code `BAD_RESPONSE`. Errors are handled by their stable code
(docs/ui/README.md §3): `features/common/RouteError.tsx` maps a loader failure
(`UNAUTHENTICATED` → sign-in, `FORBIDDEN` → the screen's denied view, else its error state with
the code behind "Technical details") and `features/common/failure.ts` words a refused write
from `messages.common.failures`. Every screen reads the real API: Dashboard, Partners, Stores
and the header since #41; Customers, Provisioning, Activity log, Staff and Impersonate since
#68. Each `src/api/<area>.ts` sends only the filter keys the API declares (`filterOf`), so a
harness key in the address never reaches a query. When the API doesn't answer, the shell shows
its load error (`ShellError`). The samples (`*Sample.ts`) remain only as the screen tests'
fixtures. A `?state=` that asked the sample for another role (`denied`, a refusal on a row) no
longer can: sign in as that role with a local session (below) to see it.

**A local session.** Real sign-in needs the Entra registration and `pnpm dev:https`
(docs/api/README.md §7). Without them, create a session for a seeded staff member and set the cookie it prints on
`http://localhost:5175` (Chrome accepts a `Secure` cookie on localhost):

```bash
pnpm --filter ./apps/api session arjun@softobotics.example   # prints __Host-df_admin_session=…
```

- **Navigation is data** in `src/nav.ts`: one row per screen, with the roles that may use it.
  A row a role can't use is absent, not disabled. Adding a screen means one route file under
  `src/routes/_app/`, one folder under `src/features/`, and one row in `nav.ts`.
- **Shared chrome**: the side bar, phone drawer, user menu, icon set, `initials` and
  `shell.css` come from `@dripfunnel/shared/ui` since #111, when the partner console became
  their second user. `navView.ts` turns this app's rows into what the shared side bar draws.
  `AppHeader`, `AppShell` and the search dialog (`search.css`) stay here.
- **Environment**: the shared `environmentFor` and `EnvironmentBanner` (#65): Production on
  `admin.dripfunnel.ai`, Dev on `admin-dev.shopevy.com`, Feature on a feature environment's
  `<slug>-admin.shopevy.com` host and Local on localhost; a look-alike or unknown host is never
  Production. The words are this app's (`shell.environment` in `messages/en.json`).
- **Widths**: at 1024px and below the side bar is a 64px icon rail; below 640px it becomes a
  drawer opened from the menu button.

## Dashboard

`/dashboard` (`src/features/dashboard/`) shows the five cards of FIRST-RELEASE.md §3, from
`src/api/dashboard.ts` and the Admin API's `dashboard(partnerId)`. Every number links to the
list it counts with the filter in the URL; the partner filter is `?partner=`, and a partner
the API doesn't know or the caller can't see means all partners. Its states: `?state=loading`,
`empty`, `error`, `stale` and `offline` (the API marks nothing stale yet; the notice is the
harness's).

## Partners

`/partners` (`src/features/partners/`) is the list of FIRST-RELEASE.md §4.1: filters
`?status=` and `?setup=`, search `?q=`, and cursor pages `?after=` / `?before=`, all in the URL.
The list primitives every list here is built from (`ListHeader`, `SearchField`,
`FilterSelect`, `ClickableRow` and `list.css`) come from `@dripfunnel/shared/ui`, the
URL-search helpers from `@dripfunnel/shared/search` and `PageInfo` from
`@dripfunnel/shared/graphql`, moved on #115 for the partner console's Stores list;
the detail-page pieces (`DetailTabs`, `MoreActions`, `ActionControl`, `Tile`, `InfoNote`,
`Toast` and `detail.css`) followed on #116 for the partner console's Store detail.
`/partners/<id>` is the detail page with the seven tabs of §4.2 (`?tab=`) and the §4.3 actions
through `ConfirmDialog`. Both read `src/api/partners.ts`, the only place the app talks to the
API about partners (`partners`, `partner` and the §12 mutations). Whether each action is
allowed, and why not, comes from `partner(id)`; no component works it out. The list has no
total: the API pages by cursor (§12). States: the list takes `?state=loading`, `empty`,
`error`, `readonly` and `denied`; the detail takes `loading`, `error`, `readonly`, `denied` and
`confirm`. `denied` shows the API's record with every action refused by the role code the API
gives that action (`partnerHarness.ts`). `/stores` and `/stores/<id>` work the same way through
`src/api/stores.ts` (`storeHarness.ts`); `src/api/partnersSample.ts` and `storesSample.ts`
remain only as the screen tests' fixtures.

## Impersonate

`/impersonate` (`src/features/impersonate/`) lists the users of FIRST-RELEASE.md §8;
`/impersonate/sessions` shows both kinds of staff session and `/impersonate/sessions/<id>` one
of them. One start flow (`StartSessionDialog`) serves Impersonate, a partner's Team tab, a
store's Users tab and a partner's setup entry. Everything goes through
`src/api/impersonation.ts` (#40's queries and mutations). A started session opens the store
portal (port 5173) or the partner console (port 5174) in a new tab. The start asks the API
first; when it answers `REAUTH_REQUIRED` (no fresh company sign-in in the last 5 minutes), the
same new tab runs the SSO re-authentication (`/api/auth/reauth`) and the start is asked again,
so the dialog keeps its place. Without Entra settings the local Worker refuses that sign-in. States: Users takes
`?state=loading`, `empty`, `error`, `denied`, `nomatch`, `reauthFailed` and `reauthCancelled`;
Sessions takes `loading`, `empty`, `error` and `denied`.

## Sign-in

`/sign-in` (`src/features/sign-in/`) is the staff sign-in with Microsoft Entra ID, following
the prototype. The Microsoft button goes to the Worker's `/api/auth/sign-in`, which sends you
to Microsoft (#89); locally that needs `pnpm dev:https` ([setup/local.md](../../../docs/setup/local.md) §7.2).
With `?state=` in the address and the harness on (below), the button instead steps through
the prototype's flow without an API: "Signing you in…", then the Authenticator request; "use
a code" and Verify lead to the dashboard; "Use another Microsoft account" goes back to the
start. `?state=start` opens that walkthrough at the first step; the other values are
`signing`, `approve`, `code`, `cancelled`, `denied`, `unavailable`, `blocked`, `refused`,
`expired`. The environment banner shows here too.

The SPA needs no sign-in variables. The tenant ID, client ID and client secret belong to the
API Worker ([THIRD-PARTY-ACCESS.md §2.5](../../../docs/code/THIRD-PARTY-ACCESS.md)); never put
them in a `VITE_*` variable, which ends up in the public bundle.

## Screen states

The state kit (`EmptyState`, `LoadingState`, `ErrorState`, `PermissionDenied`,
`ReadOnlyNotice`, `ConfirmDialog`) comes from `@dripfunnel/shared/ui`; it moved there from
`src/features/common/` on #110 when the partner console became its second user. Every word
comes in as a prop from `src/messages/`. A screen that uses the kit's classes without a kit
component imports `@dripfunnel/shared/ui/states.css` itself.

Any screen can be forced into one state without an API by adding `?state=` to its address
(`empty`, `loading`, `error`, `denied`, `readonly`, `confirm`). The screen calls
`useScreenState([...], harnessEnabled)` with the states it offers and lists them in its
header comment; an unknown or unoffered value is ignored. `harnessEnabled` is this app's
flag, computed once in `src/harness.ts`.

`/states` (`src/features/common/StateGallery.tsx`, with `StateView` and `ConfirmDemo`) shows
every state and the dialog in one place; it stays in this app, as each console has its own.

The harness (both `?state=` and `/states`) is on under `vite dev`, and in a build only when
`VITE_STATE_HARNESS=1` is set at build time. Production never sets it, so there `?state=` is
ignored and `/states` shows the router's "Not Found" page (Pages still answers 200, as it
does for every SPA path).
