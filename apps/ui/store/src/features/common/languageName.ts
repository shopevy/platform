import { locale } from '../../messages'

const names = new Intl.DisplayNames([locale], { type: 'language' })

// The same languages as storefront-core's textDirection; the portal doesn't import core.
const rightToLeft = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv', 'ug', 'ckb'])

/** Which way text in a language such as "ar-SA" is written, for the fields that hold it (CATALOG-DESIGN N17). */
export const languageDirection = (code: string): 'rtl' | 'ltr' => (rightToLeft.has(code.split('-')[0] ?? '') ? 'rtl' : 'ltr')

/** "hi-IN" as people say it: Hindi (India); a code Intl can't read stays as it is. */
export const languageName = (code: string): string => {
  try {
    return names.of(code) ?? code
  } catch {
    return code
  }
}
