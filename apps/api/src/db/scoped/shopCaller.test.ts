import { describe, expect, it } from 'vitest'
import { isDemoHost, liveSlugOf, previewSlugOf } from './shopCaller'

// #1732: demo.<SHOP_DOMAIN> is the templates' demos, never a store's live or preview address (storefront PREVIEW.md §9).

const domain = { domain: 'my-store.one', suffix: '' }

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

describe('on dev, with SHOP_LABEL_SUFFIX -dev', () => {
  const dev = { domain: 'my-store.one', suffix: '-dev' }

  it('reads its own hosts', () => {
    expect(liveSlugOf('acme-dev.my-store.one', dev)).toBe('acme')
    expect(previewSlugOf('acme-preview-dev.my-store.one', dev)).toBe('acme')
    expect(isDemoHost('demo-dev.my-store.one', dev)).toBe(true)
    expect(liveSlugOf('demo-dev.my-store.one', dev)).toBeNull()
  })

  it('never reads production’s', () => {
    expect(liveSlugOf('acme.my-store.one', dev)).toBeNull()
    expect(previewSlugOf('acme-preview.my-store.one', dev)).toBeNull()
    expect(isDemoHost('demo.my-store.one', dev)).toBe(false)
  })
})
