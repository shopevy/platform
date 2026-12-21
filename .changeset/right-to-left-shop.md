---
'@shopevy/storefront-core': minor
---

A shop in a right-to-left language reads right to left (#2101). `StorefrontProvider` sets the page's `lang` and `dir` from the shop's language, and the new `textDirection(locale)` says which way a language is written. The breadcrumbs, the customise window's counter and the size chart use start and end instead of left and right.
