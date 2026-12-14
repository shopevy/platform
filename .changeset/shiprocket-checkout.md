---
'@shopevy/storefront-core': minor
---

Shiprocket Checkout ("Fastrr") beside a store's own checkout. `useFastrr()` says whether the store offers it (the Shop API's `fastrrCheckout`) and opens it for the cart (`startFastrrCheckout`, with `ageConfirmed` once an age-restricted cart's box is ticked), loading Fastrr's script and stylesheet only then and never in the studio frame. `<FastrrButton>` is "Checkout with Shiprocket" in core's words (`checkout.fastrr.*`), drawing nothing where the store doesn't offer it and saying why when Fastrr refuses the cart (a gift card, tax added on top or a delivery offer: the shopper uses the store's own checkout). Core's baseline checkout shows it above its steps, and every starting theme beside Checkout on the cart page and above the steps at checkout.

Fastrr's webhook places the order a few seconds after the shopper lands on `/order/{id}/`, so `useOrder()` gains `awaitingOrder`: for a page reached from Fastrr (its `oid` parameter, or this tab having opened it for that cart) a missing order is asked again every 2.5 s for up to 90 s while `status` stays `loading`; the starting themes show "Confirming your order…" meanwhile (`order.confirming`, `order.confirmingLead`). A store's own theme needs no change: it shows its loading state while it waits.

The store CSP takes `fastrr` among `payments`, adding Fastrr's live and test hosts (`checkout-ui.shiprocket.com`, `customcheckoutfastrr.netlify.app`) to `script-src`, `style-src` and `frame-src`.
