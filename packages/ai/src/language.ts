import type { Locale } from '@allemni/core'

const languageName = new Intl.DisplayNames(['en'], { type: 'language' })

// Adapted from DeepTutor services/prompt/language.py. Callers append it last in the system prompt.
export function languageDirective(a: { explanationLocale: Locale; targetLanguage: string | null }): string {
  const explain = languageName.of(a.explanationLocale)
  const lines = [`Write ALL explanations, hints, feedback and notes in ${explain}.`]
  if (a.targetLanguage) {
    lines[0] += ` Write example sentences and role-play lines in ${languageName.of(a.targetLanguage)}.`
  }
  lines.push(
    "If the learner writes a message in another of these languages, answer that message in the learner's language.",
    'Do NOT switch languages because of source material, JSON keys or tool output.',
  )
  return lines.join('\n')
}
