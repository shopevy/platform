---
'@shopevy/storefront-core': minor
---

`<MarketPicker className>`: a dropdown on the home page for changing market, when the store sells in two or more markets with an address of their own. It names the shopper's market, and each entry links to that market's home page (`/`, `/uk/`). It is drawn on the live shop only and asks for the markets in the browser, so a market added or removed shows without a publish. Every starting theme places it in the header's tools, and in the menu on phones; the 4.2.0 codemods add it to an older store's header that still has the shipped markup.
