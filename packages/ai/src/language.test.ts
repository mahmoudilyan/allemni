import { describe, expect, it } from 'vitest'
import { languageDirective } from './language'

describe('languageDirective', () => {
  it('names the explanation and target languages, and the no-switch rule ends the string', () => {
    const d = languageDirective({ explanationLocale: 'ar', targetLanguage: 'tr' })
    expect(d).toContain('Arabic')
    expect(d).toContain('Turkish')
    expect(d.trimEnd().endsWith('Do NOT switch languages because of source material, JSON keys or tool output.')).toBe(true)
  })

  it('uses English for an English learner', () => {
    expect(languageDirective({ explanationLocale: 'en', targetLanguage: 'tr' })).toContain(
      'Write ALL explanations, hints, feedback and notes in English.',
    )
  })

  it('omits the role-play line for a graph with no target language', () => {
    const d = languageDirective({ explanationLocale: 'en', targetLanguage: null })
    expect(d).not.toContain('role-play')
    expect(d.trimEnd().endsWith('tool output.')).toBe(true)
  })
})
