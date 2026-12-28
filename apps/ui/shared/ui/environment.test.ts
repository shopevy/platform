import { describe, expect, it } from 'vitest'
import { environmentFor } from './environment'

describe('environmentFor', () => {
  it.each(['admin.shopevy.com', 'platform.shopevy.com', 'admin.dripfunnel.ai', 'platform.dripfunnel.ai'])('is prod on %s and nowhere else', (host) => {
    expect(environmentFor(host)).toBe('prod')
  })

  it.each(['admin-dev.shopevy.com', 'platform-dev.shopevy.com'])('is dev on %s', (host) => {
    expect(environmentFor(host)).toBe('dev')
  })

  it.each(['17-admin-shell-admin.shopevy.com', '12-offers-platform.shopevy.com'])('is feature on %s', (host) => {
    expect(environmentFor(host)).toBe('feature')
  })

  it.each(['localhost', '127.0.0.1', 'admin.localhost', 'platform.localhost'])('is local on %s', (host) => {
    expect(environmentFor(host)).toBe('local')
  })

  it('never mistakes a look-alike or an unknown host for production', () => {
    for (const host of ['admin.shopevy.com.example.net', 'evil-admin.shopevy.com', 'store-dev.shopevy.com', 'shopevy.com', 'admin.dripfunnel.ai.example.net', 'evil-admin.dripfunnel.ai', 'platform.dripfunnel.ai.evil.net', 'ADMIN.DRIPFUNNEL.AI.attacker.io', 'something.else']) {
      expect(environmentFor(host)).not.toBe('prod')
    }
  })

  it('ignores case on the real hosts', () => {
    expect(environmentFor('Platform.Shopevy.com')).toBe('prod')
    expect(environmentFor('Platform.DripFunnel.ai')).toBe('prod')
  })
})
