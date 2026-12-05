import { LOCALES, RTL_LOCALES, type Locale } from '@allemni/core'

// Endonyms are never translated: each language is shown in its own script.
export const LOCALE_ENDONYMS: Record<Locale, string> = { en: 'English', ar: 'العربية' }

// Arabic UI keeps Western digits (spec §10b).
const INTL_TAGS: Record<Locale, string> = { en: 'en', ar: 'ar-u-nu-latn' }

export function dirFor(locale: Locale): 'ltr' | 'rtl' {
  return RTL_LOCALES.has(locale) ? 'rtl' : 'ltr'
}

export function intlTag(locale: Locale): string {
  return INTL_TAGS[locale]
}

export function isLocale(x: unknown): x is Locale {
  return typeof x === 'string' && (LOCALES as readonly string[]).includes(x)
}

export function detectInitialLocale(navigatorLanguages: readonly string[]): Locale {
  for (const tag of navigatorLanguages) {
    const primary = tag.split('-')[0]?.toLowerCase()
    if (isLocale(primary)) return primary
  }
  return 'en'
}
