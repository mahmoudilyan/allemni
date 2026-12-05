import type { GraphNode, Locale } from '@allemni/core'
import { z } from 'zod'
import { languageDirective } from '../language'
import { nodeContent } from './explain'

/** Items stay unknown here so one malformed exercise is dropped alone instead of failing the batch. */
export const ExerciseBatchSchema = z.strictObject({ exercises: z.array(z.unknown()).max(10) })

const SHAPES = `Each exercise is exactly one of these JSON objects, with no other keys:
{"id": "e1", "nodeId": "<node id>", "kind": "cloze", "prompt": "sentence with exactly one ____", "answers": ["..."], "hint": {"<locale>": "..."}, "sourceQuote": "..."}
{"id": "e2", "nodeId": "<node id>", "kind": "choose", "prompt": "...", "options": ["a", "b", "c", "d"], "correct": 0, "sourceQuote": "..."}
{"id": "e3", "nodeId": "<node id>", "kind": "translate", "prompt": {"<locale>": "..."}, "answers": ["..."], "sourceQuote": "..."}
{"id": "e4", "nodeId": "<node id>", "kind": "reorder", "tokens": ["..."], "answer": "...", "sourceQuote": "..."}`

export function exercisePrompt(a: { node: GraphNode; siblings: GraphNode[]; locale: Locale; count: number }): {
  system: string
  prompt: string
} {
  const system = [
    `You write ${a.count} short practice exercises for one lesson node. Mix the kinds.`,
    SHAPES,
    'nodeId is always the id of the node in <node>.',
    'sourceQuote is copied verbatim from the node content, and the answer must appear inside it.',
    'For choose, the correct option is not noticeably longer than the others, and options are distinct.',
    'Distractors may come from the sibling nodes; never test them as the answer.',
    'Return JSON {"exercises": [...]}.',
    languageDirective({ explanationLocale: a.locale, targetLanguage: null }),
  ].join('\n')
  const siblings = a.siblings.map((s) => s.items.map((i) => i.target).join(', ')).filter((s) => s !== '')
  return { system, prompt: `${nodeContent(a.node)}\n<siblings>\n${siblings.join('\n')}\n</siblings>` }
}
