---
'@shopevy/storefront-core': patch
---

Checkout's Country list holds every country when one of the store's markets is "Everywhere else" (#1991). Before, it held only the countries the markets name, so a shopper anywhere else couldn't enter their address. The markets' own countries still come first. No theme changes.
