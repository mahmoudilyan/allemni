import type { NewNodeDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'

/** One clip the Video Guru says: the speak api takes at most 500 characters. */
export type ScriptLine = { text: string; lang: string }

export const MAX_LINE = 480
/** A topic's first examples carry it; the rest stay on screen. */
const SPOKEN_EXAMPLES = 4

/** Splits at sentence ends, then at spaces, so no line is over `max`. */
export function splitForSpeech(text: string, max = MAX_LINE): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?؟。]+[.!?؟。]*\s*/gu) ?? []
  const out: string[] = []
  let current = ''
  const push = () => {
    if (current.trim() !== '') out.push(current.trim())
    current = ''
  }
  for (const sentence of sentences) {
    if ((current + sentence).length <= max) {
      current += sentence
      continue
    }
    push()
    // A sentence longer than a line breaks at the last space that fits.
    let rest = sentence
    while (rest.length > max) {
      const cut = rest.lastIndexOf(' ', max)
      const at = cut > 0 ? cut : max
      out.push(rest.slice(0, at).trim())
      rest = rest.slice(at)
    }
    current = rest
  }
  push()
  return out
}

/**
 * What the Video Guru says to open a topic: its title and explanation in the learner's language, then a few
 * examples, each in the target language and then its meaning.
 */
export function lessonScript(node: NewNodeDTO, locale: Locale, targetLanguage: string): ScriptLine[] {
  // Text missing in the learner's language falls back to English, and is said in English.
  const pick = (value: Partial<Record<Locale, string>>): ScriptLine | null => {
    const own = value[locale]
    if (own) return { text: own, lang: locale }
    return value.en ? { text: value.en, lang: 'en' } : null
  }
  const lines: ScriptLine[] = []
  const title = pick(node.title)
  if (title) lines.push(title)
  if (node.explanation) lines.push(...splitForSpeech(node.explanation.text).map((text) => ({ text, lang: node.explanation?.lang ?? locale })))
  for (const example of node.examples.slice(0, SPOKEN_EXAMPLES)) {
    lines.push({ text: example.target, lang: targetLanguage })
    const gloss = pick(example.gloss)
    if (gloss) lines.push(gloss)
  }
  return lines.filter((line) => line.text.trim() !== '')
}
