// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createShopClient } from '../api/client'
import { textDirection } from '../i18n/i18n'
import { StorefrontProvider } from './context'
import { completeStore } from './store'

afterEach(cleanup)

const store = completeStore({ name: 'Juniper', mainLanguage: 'ar-SA', pricingCurrency: 'SAR', pricesIncludeTax: true, timeZone: 'Asia/Riyadh' })
const shop = (locale: string) => render(<StorefrontProvider value={{ client: createShopClient(), store, locale, mode: 'live', poweredBy: null }}>page</StorefrontProvider>)

describe('the page direction (CATALOG-DESIGN N17)', () => {
  it('reads right to left in a right-to-left language, and left to right in any other', () => {
    expect(['ar-SA', 'he-IL', 'fa-IR', 'ur-PK', 'ps-AF', 'sd-PK', 'yi-US', 'dv-MV', 'ug-CN', 'ckb-IQ'].map(textDirection)).toEqual(Array(10).fill('rtl'))
    expect(['en-US', 'hi-IN', 'fr-FR', 'zh-CN'].map(textDirection)).toEqual(['ltr', 'ltr', 'ltr', 'ltr'])
  })

  it('names the page’s language and direction from the shop’s language', () => {
    shop('ar-SA')
    expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['ar-SA', 'rtl'])
    cleanup()
    shop('en-US')
    expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['en-US', 'ltr'])
  })
})
