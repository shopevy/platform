import { describe, expect, it } from 'vitest'
import { cleanLanguages, cleanMarket, offeredLanguages } from './rules'

describe('the languages a store may add (CATALOG N17, N18)', () => {
  it('accepts any left-to-right language as language-region, and keeps the launch three', () => {
    expect(cleanLanguages(['en-IN', 'ta-IN', 'fr-FR'], 'en-IN')).toEqual({ languages: ['en-IN', 'ta-IN', 'fr-FR'], main: 'en-IN' })
    for (const tag of ['en-IN', 'en-US', 'hi-IN']) expect(offeredLanguages).toContain(tag)
  })

  it('accepts the right-to-left languages too, as the main language or another (N17, #2101)', () => {
    const rtl = ['ar-SA', 'he-IL', 'fa-IR', 'ur-PK', 'ps-AF', 'sd-PK', 'yi-US', 'dv-MV', 'ug-CN', 'ckb-IQ']
    expect(cleanLanguages(['en-IN', ...rtl], 'ar-SA')).toEqual({ languages: ['en-IN', ...rtl], main: 'ar-SA' })
  })

  it('refuses an unknown or a malformed tag', () => {
    for (const bad of ['ar-XX', 'xx-XX', 'ta', 'ar']) expect(cleanLanguages(['en-IN', bad], 'en-IN')).toBe('INVALID_LANGUAGE')
  })

  it('offers each tag once, in the language-region shape the database check expects', () => {
    expect(new Set(offeredLanguages).size).toBe(offeredLanguages.length)
    for (const tag of offeredLanguages) expect(tag).toMatch(/^[a-z]{2,3}-[A-Z]{2}$/)
  })
})

const market = { name: 'USA', countries: ['US'], currency: 'USD', language: 'en-US' }

describe('a market’s own delivery charge (SAPI 23)', () => {
  it('is money in the market’s currency, or nothing to charge the store’s', () => {
    expect(cleanMarket({ ...market, deliveryAmount: '499' })).toMatchObject({ deliveryAmount: '499' })
    expect(cleanMarket({ ...market, deliveryAmount: '0' })).toMatchObject({ deliveryAmount: '0' })
    expect(cleanMarket({ ...market, deliveryAmount: ' ' })).toMatchObject({ deliveryAmount: null })
    expect(cleanMarket(market)).toMatchObject({ deliveryAmount: null })
  })

  it('refuses one that isn’t whole minor units', () => {
    for (const bad of ['4.99', '-1', 'abc', '1e3']) expect(cleanMarket({ ...market, deliveryAmount: bad })).toBe('INVALID_INPUT')
  })
})
