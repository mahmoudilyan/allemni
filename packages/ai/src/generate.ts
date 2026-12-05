import { createHash } from 'node:crypto'
import { checkExercise, ExerciseSchema, normalizeAnswer, type Exercise, type GraphNode, type Locale, type MistakeKind } from '@allemni/core'
import type { z } from 'zod'
import type { LlmErrorCode, LlmPort, LlmResult } from './port'
import { ExerciseBatchSchema, exercisePrompt } from './prompts/exercise'
import { CONFIDENCE_FLOOR } from './prompts/extract'
import { ExplanationSchema, explainPrompt } from './prompts/explain'
import { GradeSchema, gradePrompt } from './prompts/grade'
import { judgeTaskPrompt, TaskQuestionsSchema, taskQuestionsPrompt } from './prompts/task'
import { WeeklySchema, weeklyPrompt, type WeeklyInput } from './prompts/weekly'
import { ValidateSchema, validateExercisePrompt, validateExplanationPrompt } from './prompts/validate'

export type ExplanationRejection = LlmErrorCode | 'bad_length' | 'wrong_language' | 'unknown_form' | 'rejected'

export interface Judgement {
  result: 'correct' | 'partial' | 'incorrect' | 'ungraded'
  feedback: string
  mistake: { kind: MistakeKind; correction: string } | null
}

export interface WeeklySuggestion {
  id: string
  kind: 'minutes'
  minutesPerDay: number
  reason: string
}

const EXPLANATION_LENGTH = { min: 40, max: 1200 }
/** Explanations in these locales must be mostly in their script; quoted target forms don't tip the ratio. */
const LOCALE_SCRIPT: Partial<Record<Locale, RegExp>> = { ar: /\p{Script=Arabic}/u }
const MIN_SCRIPT_SHARE = 0.5
const QUOTED_FORM = /«([^»]*)»/gu
const MINUTES = { min: 5, max: 120 }
const UNGRADED: Judgement = { result: 'ungraded', feedback: '', mistake: null }

export async function generateExplanation(
  llm: LlmPort,
  a: { node: GraphNode; locale: Locale; targetLanguage: string | null },
): Promise<{ ok: true; text: string } | { ok: false; reason: ExplanationRejection }> {
  const generated = await llm.json({ task: 'generate', schema: ExplanationSchema, ...explainPrompt(a) })
  if (!generated.ok) return { ok: false, reason: generated.error }
  const text = generated.value.text.trim()
  const issue = explanationIssue(text, a.node, a.locale)
  if (issue) return { ok: false, reason: issue }
  const validated = await llm.json({ task: 'validate', schema: ValidateSchema, ...validateExplanationPrompt({ ...a, text }) })
  if (!validated.ok) return { ok: false, reason: validated.error }
  return validated.value.verdict === 'pass' ? { ok: true, text } : { ok: false, reason: 'rejected' }
}

function explanationIssue(text: string, node: GraphNode, locale: Locale): ExplanationRejection | null {
  if (text.length < EXPLANATION_LENGTH.min || text.length > EXPLANATION_LENGTH.max) return 'bad_length'
  const script = LOCALE_SCRIPT[locale]
  if (script) {
    const letters = text.match(/\p{L}/gu) ?? []
    if (letters.filter((l) => script.test(l)).length < MIN_SCRIPT_SHARE * letters.length) return 'wrong_language'
  }
  const content = nodeText(node)
  for (const [, form = ''] of text.matchAll(QUOTED_FORM)) {
    const folded = fold(form)
    if (folded === '' || !content.includes(folded)) return 'unknown_form'
  }
  return null
}

/** Generate, drop anything that fails the deterministic checks, then keep only what the validator passes. May be []. */
export async function generateExercises(
  llm: LlmPort,
  a: { node: GraphNode; siblings: GraphNode[]; locale: Locale; count: number },
): Promise<Exercise[]> {
  const generated = await llm.json({ task: 'generate', schema: ExerciseBatchSchema, ...exercisePrompt(a) })
  if (!generated.ok) return []
  const checked = new Map<string, Exercise>()
  for (const raw of generated.value.exercises) {
    const parsed = ExerciseSchema.safeParse(raw)
    if (!parsed.success || parsed.data.nodeId !== a.node.id || checkExercise(parsed.data, a.node).length > 0) continue
    const ex = { ...parsed.data, id: contentId(parsed.data) }
    checked.set(ex.id, ex)
  }
  const candidates = [...checked.values()].slice(0, a.count)
  const verdicts = await Promise.all(
    candidates.map((exercise) =>
      llm.json({ task: 'validate', schema: ValidateSchema, ...validateExercisePrompt({ node: a.node, exercise, locale: a.locale }) }),
    ),
  )
  return candidates.filter((_, i) => {
    const v = verdicts[i]
    return v?.ok === true && v.value.verdict === 'pass'
  })
}

/** Stable across reruns, so stored content dedupes on id instead of trusting model-chosen ids. */
function contentId(ex: Exercise): string {
  return `gen-${createHash('sha256').update(JSON.stringify({ ...ex, id: '' })).digest('hex').slice(0, 16)}`
}

export async function judgeAnswer(llm: LlmPort, a: { exercise: Exercise; answer: string; locale: Locale }): Promise<Judgement> {
  if (a.answer.trim() === '') return UNGRADED
  return toJudgement(await llm.json({ task: 'grade', schema: GradeSchema, ...gradePrompt(a) }))
}

export async function judgeTask(
  llm: LlmPort,
  a: { node: GraphNode; report: string; qa: { question: string; answer: string }[]; locale: Locale },
): Promise<Judgement> {
  if (a.report.trim() === '' && a.qa.every((x) => x.answer.trim() === '')) return UNGRADED
  return toJudgement(await llm.json({ task: 'grade', schema: GradeSchema, ...judgeTaskPrompt(a) }))
}

function toJudgement(r: LlmResult<z.infer<typeof GradeSchema>>): Judgement {
  if (!r.ok) return UNGRADED
  const { result, confidence, feedback, mistake } = r.value
  if (result === 'ungraded' || confidence < CONFIDENCE_FLOOR) return { result: 'ungraded', feedback, mistake: null }
  return { result, feedback, mistake: result === 'correct' ? null : mistake }
}

/** [] means the model was unavailable; the task falls back to self-report only. */
export async function taskQuestions(
  llm: LlmPort,
  a: { node: GraphNode; locale: Locale },
): Promise<{ id: string; question: string; gloss: string }[]> {
  const r = await llm.json({ task: 'generate', schema: TaskQuestionsSchema, ...taskQuestionsPrompt(a) })
  return r.ok ? r.value.questions.map((q, i) => ({ id: `q${i + 1}`, ...q })) : []
}

/** An empty summary means the model was unavailable; the review shows pace numbers only. */
export async function weeklyReview(llm: LlmPort, a: WeeklyInput): Promise<{ summary: string; suggestions: WeeklySuggestion[] }> {
  const r = await llm.json({ task: 'summarize', schema: WeeklySchema, ...weeklyPrompt(a) })
  if (!r.ok) return { summary: '', suggestions: [] }
  return {
    summary: r.value.summary,
    suggestions: r.value.suggestions.map((s, i) => ({
      id: `s${i + 1}`,
      kind: s.kind,
      minutesPerDay: Math.min(MINUTES.max, Math.max(MINUTES.min, Math.round(s.minutesPerDay))),
      reason: s.reason,
    })),
  }
}

/** Same fold as core's source binding, so a form copied verbatim from the node always matches. */
const fold = (s: string) => normalizeAnswer(s, 'und')

function nodeText(node: GraphNode): string {
  const texts = [
    ...Object.values(node.description),
    ...[...node.examples, ...node.items].flatMap((t) => [t.target, ...Object.values(t.gloss)]),
  ]
  return texts.map((t) => fold(t ?? '')).join('\n')
}
