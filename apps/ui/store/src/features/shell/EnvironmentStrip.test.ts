import { describe, expect, it } from 'vitest'
import { isNonProdHost } from './EnvironmentStrip'

describe('isNonProdHost', () => {
  it.each(['localhost', '127.0.0.1', 'store.localhost', 'store-dev.shopevy.com', '12-offers-store.shopevy.com'])(
    'shows the strip on %s',
    (host) => expect(isNonProdHost(host)).toBe(true),
  )
  it.each(['mystore.dripfunnel.com', 'store.dripfunnel.ai', 'shop.kesarithreads.in', 'www.shopevy.com', 'mystore.shopevy.com', 'shopevy.com', 'acme-store.shopevy.com', 'evilshopevy.com', 'store-dev.shopevy.com.evil.net'])(
    'hides the strip on %s',
    (host) => expect(isNonProdHost(host)).toBe(false),
  )
})
