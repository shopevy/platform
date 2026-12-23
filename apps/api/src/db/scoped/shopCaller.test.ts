import { describe, expect, it } from 'vitest'
import { isDemoHost, liveSlugOf, previewSlugOf } from './shopCaller'

// #1732: demo.<SHOP_DOMAIN> is the templates' demos, never a store's live or preview address (storefront PREVIEW.md §9).

const domain = 'my-store.one'

describe('the demo host', () => {
  it('is demo.<SHOP_DOMAIN> alone, in any case', () => {
    expect(isDemoHost('demo.my-store.one', domain)).toBe(true)
    expect(isDemoHost('DEMO.my-store.one', domain)).toBe(true)
    expect(isDemoHost('demo-preview.my-store.one', domain)).toBe(false)
    expect(isDemoHost('demo.other.one', domain)).toBe(false)
    expect(isDemoHost('demo.my-store.one', null)).toBe(false)
  })

  it('names no store’s live or preview address', () => {
    expect(liveSlugOf('demo.my-store.one', domain)).toBeNull()
    expect(previewSlugOf('demo.my-store.one', domain)).toBeNull()
    expect(liveSlugOf('demos.my-store.one', domain)).toBe('demos')
    expect(liveSlugOf('acme.my-store.one', domain)).toBe('acme')
  })
})

// #2139: dev's shops answer `-dev` names on the same domain, so none is a store here.
describe('a -dev name', () => {
  it('is never a live store, preview or demo', () => {
    expect(liveSlugOf('acme-dev.my-store.one', domain)).toBeNull()
    expect(liveSlugOf('acme-preview-dev.my-store.one', domain)).toBeNull()
    expect(liveSlugOf('demo-dev.my-store.one', domain)).toBeNull()
    expect(previewSlugOf('acme-preview-dev.my-store.one', domain)).toBeNull()
    expect(isDemoHost('demo-dev.my-store.one', domain)).toBe(false)
    expect(liveSlugOf('acme-devs.my-store.one', domain)).toBe('acme-devs')
  })
})
