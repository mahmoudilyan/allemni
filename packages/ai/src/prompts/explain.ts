import type { GraphNode, Locale } from '@allemni/core'
import { z } from 'zod'
import { languageDirective } from '../language'

export const ExplanationSchema = z.strictObject({ text: z.string() })

/** The node content every generation and validation prompt is bound to. */
export function nodeContent(node: GraphNode): string {
  const { id, level, type, title, description, examples, items } = node
  return `<node>\n${JSON.stringify({ id, level, type, title, description, examples, items }, null, 2)}\n</node>`
}

export function explainPrompt(a: { node: GraphNode; locale: Locale; targetLanguage: string | null }): {
  system: string
  prompt: string
} {
  const system = [
    'You are a patient language tutor writing a short explanation of one lesson node for a self-taught adult.',
    'Explain only what the node content teaches. Do not add grammar, words or facts that are not in it.',
    'Quote every target-language form in «» and copy it exactly from the node content.',
    'Keep it between 40 and 1200 characters. Plain text, no markdown headings.',
    'Return JSON {"text": "..."}.',
    languageDirective({ explanationLocale: a.locale, targetLanguage: a.targetLanguage }),
  ].join('\n')
  return { system, prompt: nodeContent(a.node) }
}
