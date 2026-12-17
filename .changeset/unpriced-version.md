---
'@shopevy/storefront-core': patch
---

A version with no price in the market's currency can't be added from the product page (#2048): `useProduct().soldHere` is false while it is chosen, as it already is for a product the market doesn't sell. Before, the cart refused it after it was added. No theme changes.
