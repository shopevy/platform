---
'@shopevy/storefront-core': minor
---

A product the shopper's market doesn't sell can't be added from its page (#1990). `useProduct` and its `product` gain `soldHere`; when it is false, `stock` and `version.stock` say it can't be bought, so a theme's Add to cart and Buy now are disabled. The 5.1.0 codemods make the stock line say "Not available in your country" in a store that still has the shipped one.
