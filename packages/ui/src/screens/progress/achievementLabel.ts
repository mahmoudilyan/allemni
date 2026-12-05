import type { AchievementDTO } from '@allemni/contract'
import { LOCALES, type Locale, type Localized } from '@allemni/core'
import type { useTranslations } from 'use-intl'

export type ProgressTranslator = ReturnType<typeof useTranslations<'progress'>>

export type AchievementMessage = {
  key: `achievement.${AchievementDTO['kind']}`
  values: { level: string } | { title: string }
  // The language of `title` when it differs from the requested locale; undefined otherwise.
  titleLang: Locale | undefined
}

// Same fallback order as LocalizedText: requested locale, then English, then any locale with text.
function pickTitle(title: Localized | null, locale: Locale): { text: string; lang: Locale } | undefined {
  if (!title) return undefined
  for (const lang of [locale, 'en', ...LOCALES] as const) {
    const text = title[lang]
    if (text?.trim()) return { text, lang }
  }
  return undefined
}

export function achievementMessage(a: AchievementDTO, locale: Locale): AchievementMessage {
  const key = `achievement.${a.kind}` as const
  if (a.kind === 'level_complete') return { key, values: { level: a.ref }, titleLang: undefined }
  const picked = pickTitle(a.title, locale)
  return {
    key,
    values: { title: picked?.text ?? a.ref },
    titleLang: picked && picked.lang !== locale ? picked.lang : undefined,
  }
}

// Plain-text label, for places that cannot hold markup (notifications, accessible names).
export function achievementLabel(a: AchievementDTO, t: ProgressTranslator, locale: Locale = 'en'): string {
  const { key, values } = achievementMessage(a, locale)
  return t.markup(key, { ...values, name: (chunks) => chunks })
}
