import { describe, expect, it } from 'vitest'
import { isUnderShopDomain, shopDomainOf, shopHost, shopLabelOf } from './shopHosts'

const prod = { domain: 'my-store.one', suffix: '' }
const dev = { domain: 'my-store.one', suffix: '-dev' }

describe('shop hosts (#2139)', () => {
  it('come from SHOP_DOMAIN and SHOP_LABEL_SUFFIX', () => {
    expect(shopDomainOf({ SHOP_DOMAIN: 'my-store.one' })).toEqual(prod)
    expect(shopDomainOf({ SHOP_DOMAIN: 'my-store.one', SHOP_LABEL_SUFFIX: '-dev' })).toEqual(dev)
    expect(shopDomainOf({ SHOP_LABEL_SUFFIX: '-dev' })).toBeNull()
  })

  it('end every label in the suffix', () => {
    expect(shopHost(prod, 'acme')).toBe('acme.my-store.one')
    expect(shopHost(dev, 'acme')).toBe('acme-dev.my-store.one')
    expect(shopHost(dev, 'acme-preview')).toBe('acme-preview-dev.my-store.one')
    expect(shopHost(dev, 'demo')).toBe('demo-dev.my-store.one')
    expect(shopHost(dev, 'sf-assets')).toBe('sf-assets-dev.my-store.one')
  })

  it('read back only this environment’s hosts', () => {
    expect(shopLabelOf('ACME-dev.my-store.one', dev)).toBe('acme')
    expect(shopLabelOf('acme-preview-dev.my-store.one', dev)).toBe('acme-preview')
    expect(shopLabelOf('acme.my-store.one', dev)).toBeNull()
    expect(shopLabelOf('acme.my-store.one', prod)).toBe('acme')
    expect(shopLabelOf('x.acme-dev.my-store.one', dev)).toBeNull()
    expect(shopLabelOf('-dev.my-store.one', dev)).toBeNull()
    expect(shopLabelOf('acme-dev.my-store.one', null)).toBeNull()
  })

  it('tell any name under the domain from others', () => {
    expect(isUnderShopDomain('acme.my-store.one', dev)).toBe(true)
    expect(isUnderShopDomain('my-store.one', dev)).toBe(false)
    expect(isUnderShopDomain('acme.my-store.one.evil.example', dev)).toBe(false)
  })
})
