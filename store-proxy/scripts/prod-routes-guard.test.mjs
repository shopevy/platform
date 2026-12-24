import { describe, expect, it } from 'vitest'
import { missingRoutes, required } from './prod-routes-guard.mjs'

describe('production routes guard (#2140)', () => {
  it('passes once every required pattern is a Worker-less route', () => {
    expect(missingRoutes([...required.map((pattern) => ({ pattern })), { pattern: '*/*', script: 'dripfunnel-store-proxy-prod' }])).toEqual([])
  })

  it('names each one missing, and a route with a Worker does not count', () => {
    const routes = [{ pattern: 'shopevy.com/*' }, { pattern: 'admin.shopevy.com/*', script: 'dripfunnel-api' }]
    expect(missingRoutes(routes)).toEqual(['www.shopevy.com/*', 'admin.shopevy.com/*', 'platform.shopevy.com/*', '*-dev.shopevy.com/*'])
  })
})
