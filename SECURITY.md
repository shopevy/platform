# Security policy

## Reporting a vulnerability

**Please don't open a public issue, discussion or pull request for a security problem.**

Email **contact@dripfunnel.com** with "Security" in the subject, and include:

- what the problem is and what an attacker could do with it;
- the steps to reproduce it, against a local setup ([docs/setup/local.md](docs/setup/local.md)) where you can;
- the commit (`git rev-parse --short HEAD`) or the `@shopevy/storefront-core` version;
- whether you'd like to be credited, and under what name.

We'll confirm we got your report, keep you updated while we fix it, and agree with you when the
details can be made public.

## Testing

Test against your own local setup. Don't test against stores, partner portals or consoles you
don't own, including `dripfunnel.ai`, `dripfunnel.dev`, `shopevy.com` and `my-store.one`, and never access,
change or keep other people's data.

## What we're most interested in

Shopevy is multi-tenant, so the most serious problems are those that cross a boundary:

- one store, vendor, brand or partner seeing or changing another's data, including through counts,
  search results, exports, logs or error messages;
- a caller reaching an API, or an operation, its role doesn't allow;
- an AI-written storefront theme getting past the walls in
  [docs/storefront/ARCHITECTURE.md §3](docs/storefront/ARCHITECTURE.md): network calls, scripts,
  or changes to prices, checkout or sealed components;
- secrets or personal data in code, logs, client bundles or error messages.

## Supported versions

Fixes land on `dev` and ship with the next release from `main`. For
`@shopevy/storefront-core`, the latest released version gets security fixes.
