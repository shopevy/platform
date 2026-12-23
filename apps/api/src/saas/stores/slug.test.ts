import { describe, expect, it } from 'vitest'
import { isReservedSlug } from './slug'

describe('a reserved slug', () => {
  it('is any -dev name, which dev’s shops answer on the same domain (#2139)', () => {
    expect(isReservedSlug('acme-dev')).toBe(true)
    expect(isReservedSlug('acme-preview-dev')).toBe(true)
    expect(isReservedSlug('acme-devs')).toBe(false)
    expect(isReservedSlug('dev')).toBe(false)
  })
})
