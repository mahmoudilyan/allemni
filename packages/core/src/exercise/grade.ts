import { answersMatch } from '../text/normalize'
import type { Exercise } from './schema'

export type Verdict = 'correct' | 'incorrect' | 'needs_judge'

/**
 * Grades what code can grade. A `choose` answer is the chosen option's text. Only a translation
 * that matches no accepted answer can still be right, so only it goes to the LLM judge.
 */
export function gradeDeterministic(ex: Exercise, answer: string, language: string): Verdict {
  const matches = (expected: string) => answersMatch(answer, expected, language)
  switch (ex.kind) {
    case 'cloze':
      return ex.answers.some(matches) ? 'correct' : 'incorrect'
    case 'choose':
      return matches(ex.options[ex.correct]) ? 'correct' : 'incorrect'
    case 'reorder':
      return matches(ex.answer) ? 'correct' : 'incorrect'
    case 'translate':
      return ex.answers.some(matches) ? 'correct' : 'needs_judge'
  }
}
