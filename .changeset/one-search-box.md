---
'@shopevy/storefront-core': minor
---

One search box (#2030): the starting themes' Search page no longer draws a second one under the header's, and a `SearchField` with an empty `value` shows the searched words on the Search page, so the header's box keeps them. The 4.3.0 codemods take the page's box out of an older store whose header has a `SearchField`; a store with no search in its header keeps it. A codemod can now depend on another theme file (`onlyIf`). Search suggestions start from the first letter instead of the second.
