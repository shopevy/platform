---
'@shopevy/storefront-core': minor
---

The sign-in, create-account and reset-password pages draw a skeleton while the store's sign-in ways load, where they showed a heading over a blank page. Every starting theme has it, and the 4.3.0 codemod adds it to an older store's sign-in view that still has the shipped markup. Under a market's own path (`/uk`) the sign-in ways are now asked for together with the market's settings instead of after them (`preloadSignInOptions`), so the form comes sooner.
