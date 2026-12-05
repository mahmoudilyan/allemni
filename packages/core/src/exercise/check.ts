import type { GraphNode, Localized } from '../graph/schema'
import { normalizeAnswer } from '../text/normalize'
import type { Exercise } from './schema'

export type ExerciseIssue =
  | 'cloze_needs_one_blank'
  | 'answer_not_in_options'
  | 'correct_option_too_long'
  | 'duplicate_options'
  | 'quote_not_in_node'
  | 'answer_not_supported_by_quote'
  | 'reorder_tokens_mismatch'
  | 'empty_answers'

export const BLANK = '____'
const BLANK_PATTERN = /_{4,}/gu
/** DeepTutor anti-giveaway: the correct option may not be noticeably longer than the distractors. */
const MAX_CORRECT_LENGTH_RATIO = 1.5

/**
 * Nodes don't carry their subject's language, so source binding folds case with the root locale.
 * Quote and node text go through the same fold, so verbatim quotes always match.
 */
const SOURCE_LOCALE = 'und'

export const foldSource = (s: string) => normalizeAnswer(s, SOURCE_LOCALE)

/** Structural and source-binding checks; an exercise is usable only with zero issues. */
export function checkExercise(ex: Exercise, node: GraphNode): ExerciseIssue[] {
  const issues: ExerciseIssue[] = []
  const quote = foldSource(ex.sourceQuote)
  if (quote === '' || !nodeText(node).includes(quote)) issues.push('quote_not_in_node')

  switch (ex.kind) {
    case 'cloze':
      if ((ex.prompt.match(BLANK_PATTERN) ?? []).length !== 1) issues.push('cloze_needs_one_blank')
      if (!hasAnswers(ex.answers)) issues.push('empty_answers')
      else if (!ex.answers.every((a) => quote.includes(foldSource(a)))) issues.push('answer_not_supported_by_quote')
      break
    case 'choose':
      issues.push(...optionIssues(ex.options, ex.correct))
      break
    case 'translate':
      if (!hasAnswers(ex.answers)) issues.push('empty_answers')
      break
    case 'reorder':
      if (foldSource(ex.answer) === '') issues.push('empty_answers')
      else if (!quote.includes(foldSource(ex.answer))) issues.push('answer_not_supported_by_quote')
      if (multisetKey(ex.tokens) !== multisetKey(ex.answer.split(/\s+/u))) issues.push('reorder_tokens_mismatch')
      break
  }
  return issues
}

function optionIssues(options: [string, string, string, string], correct: 0 | 1 | 2 | 3): ExerciseIssue[] {
  const folded = options.map(foldSource)
  const issues: ExerciseIssue[] = []
  if (foldSource(options[correct]) === '') issues.push('answer_not_in_options')
  if (new Set(folded).size !== folded.length) issues.push('duplicate_options')
  const others = options.filter((_, i) => i !== correct)
  const meanOther = others.reduce((sum, o) => sum + o.trim().length, 0) / others.length
  if (options[correct].trim().length > MAX_CORRECT_LENGTH_RATIO * meanOther) issues.push('correct_option_too_long')
  return issues
}

const hasAnswers = (answers: string[]) => answers.length > 0 && answers.every((a) => foldSource(a) !== '')

function multisetKey(tokens: string[]): string {
  return tokens.map(foldSource).filter((t) => t !== '').sort().join('\u0000')
}

/** Every text the node shows a learner, folded, joined with a separator no quote can span. */
function nodeText(node: GraphNode): string {
  const localized = (l: Localized) => Object.values(l)
  const texts = [
    ...localized(node.description),
    ...[...node.examples, ...node.items].flatMap((t) => [t.target, ...localized(t.gloss)]),
  ]
  return texts.map((t) => foldSource(t ?? '')).join('\n')
}
