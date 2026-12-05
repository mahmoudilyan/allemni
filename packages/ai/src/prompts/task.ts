import type { GraphNode, Locale } from '@allemni/core'
import { z } from 'zod'
import { learnerTextBlock } from '../context'
import { languageDirective } from '../language'
import { nodeContent } from './explain'
import { JUDGE_RULES } from './grade'

export const TaskQuestionsSchema = z.strictObject({
  questions: z.array(z.strictObject({ question: z.string().min(1).max(200), gloss: z.string().min(1).max(200) })).length(2),
})

export function taskQuestionsPrompt(a: { node: GraphNode; locale: Locale }): { system: string; prompt: string } {
  const system = [
    'The learner did a real-world task for this lesson node and will report back.',
    'Write 2 short follow-up questions that check they really used what the node teaches.',
    "Write each question in the language of the node's example sentences, at the node's level.",
    'gloss is a translation of the question.',
    'Return JSON {"questions": [{"question": "...", "gloss": "..."}, {"question": "...", "gloss": "..."}]}.',
    languageDirective({ explanationLocale: a.locale, targetLanguage: null }),
  ].join('\n')
  return { system, prompt: nodeContent(a.node) }
}

export function judgeTaskPrompt(a: {
  node: GraphNode
  report: string
  qa: { question: string; answer: string }[]
  locale: Locale
}): { system: string; prompt: string } {
  const system = [
    'You check a learner report of a real-world task for this lesson node, and their answers to follow-up questions.',
    'correct means the report and answers show they used what the node teaches.',
    ...JUDGE_RULES,
    languageDirective({ explanationLocale: a.locale, targetLanguage: null }),
  ].join('\n')
  const qa = a.qa.map((x) => `<question>${x.question}</question>\n${learnerTextBlock(x.answer)}`)
  return { system, prompt: [nodeContent(a.node), `<report>\n${learnerTextBlock(a.report)}\n</report>`, ...qa].join('\n') }
}
