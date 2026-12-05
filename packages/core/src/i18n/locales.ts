// The single place locales are defined. Adding one here needs no other code change.
export const LOCALES = ['en', 'ar'] as const
export type Locale = (typeof LOCALES)[number]
export const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(['ar'])
