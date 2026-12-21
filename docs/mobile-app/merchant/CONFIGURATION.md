# mobile-app/merchant: per-partner configuration

Every value that differs between partners' apps, where it is kept, and what reads it. Why each
partner gets its own build is in [BUILDS-AND-STORE-ACCOUNTS.md](BUILDS-AND-STORE-ACCOUNTS.md);
the code that reads these values is in [ARCHITECTURE.md](ARCHITECTURE.md).

**Status: built for the `dev` partner (#496).** `app.config.ts`, `partners/dev.env`, `.env.example` and
`eas.json`'s `dev` profile exist. Other partners' files and profiles are added when their apps are set up.

Last updated: 2026-12-21 (#2107: dev moved to `shopevy.com`, its hosts `*-dev`). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`, its hosts without `dev-`). Before: 2026-10-29 (#878: `CRASH_REPORTING` from a build profile, §2). Before: 2026-10-28 (#878: crash reports, §2, §3). Before: 2026-10-12 (#496: how the file is read). Before: 2026-10-09 (#493: the `dev` profile).

---

## 1. Rules

- **One environment file per partner**: `apps/ui/mobile-app/merchant/partners/<partner>.env`.
  It is committed and holds **public values only**, because everything in it can end up in the
  app bundle. The build picks a file by its EAS build profile, one profile per partner.
- **`.env.example`** (committed, dummy values) lists every variable; **`.env.local`**
  (gitignored) holds your local values, which for the app is only `PARTNER_KEY`. This follows the repo rule in
  [code/THIRD-PARTY-ACCESS.md](../../code/THIRD-PARTY-ACCESS.md) §8.
- **Secrets never go in an env file** (§3). They live in EAS's credential store, per partner.
- **`app.config.ts` validates every value with zod** and fails the build on a missing or
  malformed one, so a partner's app can never ship with another partner's or a blank value.
  It also refuses a variable it doesn't know (a typo), an image that doesn't exist, and an
  `UPDATES_CHANNEL` that isn't `PARTNER_KEY`, and it never reads outside `partners/`.
- **Quote a colour**: `ANDROID_ICON_BACKGROUND="#0A2A4A"`. In an env file an unquoted `#` starts a comment.
- **Only `PARTNER_DOMAIN` reaches the running app**, through `expo-constants` `extra`. Every
  other value is used only by the build. No variable uses the `EXPO_PUBLIC_` prefix, so
  nothing reaches the bundle by accident.
- A variable is added to `.env.example`, to §2 below and to THIRD-PARTY-ACCESS.md §8 in the
  change that first reads it.

---

## 2. Variables per partner (`partners/<partner>.env`)

| Variable | Example | What it sets | Where the value comes from |
|---|---|---|---|
| `PARTNER_KEY` | `northstar` | The partner's id in the build: picks this file, the EAS profile and the update channel | Chosen once when the partner's app is set up |
| `PARTNER_DOMAIN` | `store.northstar.com` | The portal host: the API at `https://<domain>/api/`, the brand query, deep links | The partner's live portal host (SAAS.md §3.5) |
| `APP_NAME` | `Northstar Shops` | The name under the icon | The partner's product name (SAAS.md §3.4) |
| `IOS_BUNDLE_ID` | `com.northstar.shops` | iOS bundle id | Registered in the partner's Apple account |
| `ANDROID_PACKAGE` | `com.northstar.shops` | Android package name | Registered in the partner's Play Console |
| `APP_SCHEME` | `northstarshops` | The app's own URL scheme, for links that open the app | Chosen once; unique per partner |
| `ICON_IMAGE` | `partners/northstar/icon.png` | App icon (1024 × 1024) | The app-icon upload on the partner console's branding screen (BUILDS-AND-STORE-ACCOUNTS.md §5) |
| `ANDROID_ICON_FOREGROUND` | `partners/northstar/icon-foreground.png` | Android adaptive icon foreground | Same upload |
| `ANDROID_ICON_BACKGROUND` | `#0A2A4A` | Android adaptive icon background colour | The partner's primary colour (`partner_branding`) |
| `SPLASH_IMAGE` | `partners/northstar/splash.png` | Splash screen image | The splash upload on the branding screen |
| `SPLASH_BACKGROUND` | `#FDFAF7` | Splash background colour | `partner_branding` |
| `UPDATES_CHANNEL` | `northstar` | The EAS Update channel, so an over-the-air update reaches only this partner's app | Equal to `PARTNER_KEY` |
| `CRASH_REPORTING` | `on` | *Optional.* Sends the app's crashes to the partner's own Firebase project (Crashlytics). It adds the two Firebase plugins and files to the build and the `crashReporting` flag the app reads; the build **fails** if it is `on` and the two files (§3) are not there. Absent in `dev`, and development builds report nothing either way. A build profile's `env` in `eas.json` can set it too (the `preview` profile does, for the `dev` partner's test build), so a partner file that stays silent keeps local runs working without the files | Set once the partner's Firebase project exists (BUILD-CHECKLIST.md §1) |
| `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_IOS_CLIENT_ID` | `<number>-<id>.apps.googleusercontent.com` | *Optional, both or neither* (#1048). Turns on **Continue with Google** on Sign in: the iOS client's reversed ID becomes the Google plugin's URL scheme, and the app asks Google for an ID token for the web client, which the API checks (ACCESS §2). The button shows only while the partner's Google sign-in is also on (`brand.googleSignIn`) | The partner's own Google Cloud project: the web client is the one on Settings › Integrations; the iOS client is made for the bundle id (BUILD-CHECKLIST §1). Public IDs, not secrets |

**The development target is a `dev` partner profile**, `partners/dev.env` with
`PARTNER_DOMAIN=store-dev.shopevy.com`, the dev environment's portal host (docs/setup/dev.md)
(decided 2026-10-09: an exception to AGENTS.md "Working with the user" rule 3 for the mobile app
only). Cloudflare Access gates that host (docs/setup/dev.md §1), so the app's API calls are
refused there until that is solved on its own card.

Images are downloaded from `partner_branding` into `partners/<partner>/` before a build. The
store listing's text and screenshots are kept in the same folder and entered by hand
(BUILDS-AND-STORE-ACCOUNTS.md §2).

**Not per partner** (shared by every build): the EAS project id, the app version, and the
build number, which EAS increments per store.

**Never in this file**: colours, logo, fonts, wording and the support contact. The app reads
those at runtime from the brand query, so a rebrand needs no new build
(BUILDS-AND-STORE-ACCOUNTS.md §2).

---

## 3. Secrets per partner (EAS credential store, never in the repo)

| Secret | What it is for | Who provides it |
|---|---|---|
| App Store Connect API key (`.p8`, key id, issuer id) | Submitting to the partner's Apple account | The partner, from its App Store Connect, at the least role (BUILDS-AND-STORE-ACCOUNTS.md §5) |
| iOS distribution certificate and provisioning profile | Signing the iOS app | Made by EAS in the partner's Apple account |
| Android upload keystore | Signing the Android app | Made by EAS, one per partner; kept for the app's life |
| Google Play service account key (JSON) | Submitting to the partner's Play Console | The partner, from its Google Cloud project, with only the Play permissions needed |
| Push credentials (APNs key; Firebase `google-services.json`) | Push notifications, when the app adds them | The partner's Apple account and Firebase project |
| Firebase client files, `google-services.json` and `GoogleService-Info.plist`, as **EAS file variables** named `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST` | Crash reports (Crashlytics) when the partner's file says `CRASH_REPORTING=on`. EAS writes each to disk for the build and `app.config.ts` reads its path, so neither file is in the repo | The partner's own Firebase project, with its Android and iOS apps registered under the bundle id and package (BUILD-CHECKLIST.md §1) |

Each secret is recorded by name, owner and partner in THIRD-PARTY-ACCESS.md, never by value
(AGENTS.md "Security").
