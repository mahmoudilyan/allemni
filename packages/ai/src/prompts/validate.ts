import type { Exercise, GraphNode, Locale } from '@allemni/core'
import { z } from 'zod'
import { languageDirective } from '../language'
import { nodeContent } from './explain'

export const ValidateSchema = z.strictObject({
  verdict: z.enum(['pass', 'reject']),
  issues: z.array(z.string().max(200)).max(5),
})

const VERDICT_RULES = [
  'Reject when you are unsure. A rejected item is discarded, never shown to the learner.',
  'Return JSON {"verdict": "pass" | "reject", "issues": ["..."]}. Use an empty issues list for pass.',
]

export function validateExplanationPrompt(a: { node: GraphNode; text: string; locale: Locale; targetLanguage: string | null }): {
  system: string
  prompt: string
} {
  const system = [
    'You independently review a tutor explanation of one lesson node before a learner sees it.',
    'Reject it if it states anything wrong about the target language, contradicts the node content,',
    'teaches material that is not in the node, or is not written in the required explanation language.',
    ...VERDICT_RULES,
    languageDirective({ explanationLocale: a.locale, targetLanguage: a.targetLanguage }),
  ].join('\n')
  return { system, prompt: `${nodeContent(a.node)}\n<explanation>\n${a.text}\n</explanation>` }
}

export function validateExercisePrompt(a: { node: GraphNode; exercise: Exercise; locale: Locale }): {
  system: string
  prompt: string
} {
  const system = [
    'You independently review one practice exercise built from a lesson node before a learner sees it.',
    'Reject it if the answer key is wrong, more than one option or answer fits but is not accepted,',
    'the target-language text is unnatural or ungrammatical, or it tests something outside the node content.',
    ...VERDICT_RULES,
    languageDirective({ explanationLocale: a.locale, targetLanguage: null }),
  ].join('\n')
  return { system, prompt: `${nodeContent(a.node)}\n<exercise>\n${JSON.stringify(a.exercise, null, 2)}\n</exercise>` }
}
