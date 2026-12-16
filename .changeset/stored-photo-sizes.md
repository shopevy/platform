---
'@shopevy/storefront-core': minor
---

A live page loads each catalogue picture at a size stored when the store was published, and a picture that fails to load is asked for again: from Cloudflare's resizer, then as the original. Before, a used-up Cloudflare limit left the picture blank. `Storefront` gains an optional `photoBase`. Cloudflare is asked for three sizes of a picture, where it was six. No theme changes.
