---
'@shopevy/storefront-core': major
---

Checkout offers a signed-in shopper their saved address (#2037): the new `SavedAddressChoice` shows the default one (else the first) selected, with "Use a different address", in place of the delivery address form. An address in a country the checkout doesn't deliver to isn't offered. `useCheckout`'s `countries` starts with the countries of the market the shopper is in, else the primary market's, so Country and the phone code start there instead of at the first market listed.

A major, since a store's checkout looks different. The 6.0.0 codemods wrap the delivery address form of a store that still has the shipped one. A theme that changed that step does it by hand: put the form inside `<SavedAddressChoice checkout={c} submit={…}>` as a function of the address it starts from, `{(start) => …addressDraft(start, c.countries[0] ?? '')…}`.
