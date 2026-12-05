import { LOCALES, type LearnText, type Locale, type Localized } from '@allemni/core'

export function TargetText(p: { text: string; lang: string; block?: boolean }) {
  // The paragraph follows the UI's direction (so it lines up with the page's start edge, right in
  // Arabic); the isolate keeps the target text in its own reading order.
  return p.block ? (
    <p>
      <bdi lang={p.lang}>{p.text}</bdi>
    </p>
  ) : (
    <bdi lang={p.lang}>{p.text}</bdi>
  )
}

// Order: the requested locale, then English, then any other locale with text.
function pick(value: Localized, locale: Locale): { lang: Locale; text: string } | undefined {
  for (const lang of [locale, 'en', ...LOCALES] as const) {
    const text = value[lang]
    if (text?.trim()) return { lang, text }
  }
  return undefined
}

export function LocalizedText(p: { value: Localized; locale: Locale; block?: boolean }) {
  const picked = pick(p.value, p.locale)
  if (!picked) return null
  const Tag = p.block ? 'p' : 'span'
  return (
    <Tag dir="auto" lang={picked.lang} data-fallback={picked.lang === p.locale ? undefined : 'true'}>
      {picked.text}
    </Tag>
  )
}

export function GlossText(p: { text: LearnText; locale: Locale }) {
  return <LocalizedText value={p.text.gloss} locale={p.locale} />
}
