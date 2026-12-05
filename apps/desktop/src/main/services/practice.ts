import { ApiError, type ExerciseResultDTO, type SubmitExerciseInput, type AllemniApi, toExerciseDTO } from '@allemni/contract'
import { judgeAnswer, type Judgement } from '@allemni/ai'
import {
  type Exercise,
  ExerciseSchema,
  exercisesFromItems,
  type Graph,
  type GraphNode,
  gradeDeterministic,
  interleaveByTopic,
  type LearnText,
  type Locale,
  LOCALES,
  type Localized,
  localDayKey,
  type Mistake,
  type MistakeAction,
} from '@allemni/core'
import { createCardsForNode, getContent, recordEvidence, recordMistake } from '@allemni/db'
import type { ServiceContext } from './context'
import { requireUser } from './user'

type PracticeApi = Pick<AllemniApi, 'getPractice' | 'submitExercise'>

/** A card face as the review step reads it. */
export interface CardFace {
  front: { target: string; audio: boolean }
  back: { gloss: Localized }
}

const MAX_PER_NODE = 3
/** Recent results kept to answer a repeated submission, including ungraded ones that leave no row. */
const MAX_REMEMBERED = 500
const UNGRADED: Judgement = { result: 'ungraded', feedback: '', mistake: null }

export function cardFaces(node: GraphNode): CardFace[] {
  return [...node.items, ...node.examples].map((t: LearnText) => ({
    front: { target: t.target, audio: t.audio ?? false },
    back: { gloss: t.gloss },
  }))
}

/**
 * Logs a mistake and applies its card actions. recordMistake's own create_card stores plain strings,
 * which the review step cannot read, so a node without cards first gets this face; recordMistake then boosts it.
 */
export async function recordMistakeWithCard(
  ctx: ServiceContext,
  userId: string,
  m: Mistake,
  face: CardFace,
): Promise<MistakeAction[]> {
  if (m.kind !== 'slip') await createCardsForNode(ctx.db, { userId, nodeId: m.nodeId, faces: [face], now: m.at })
  return recordMistake(ctx.db, userId, m)
}

export function practiceApi(ctx: ServiceContext): PracticeApi {
  const submitted = new Map<string, Promise<ExerciseResultDTO>>()

  async function stored(graphId: string, node: GraphNode, locale: Locale): Promise<Exercise[]> {
    const rows = await getContent(ctx.db, { graphId, nodeIds: [node.id], locale, kind: 'exercise' })
    return rows.flatMap((r) => {
      const parsed = ExerciseSchema.safeParse(r.payload)
      return parsed.success && parsed.data.nodeId === node.id ? [parsed.data] : []
    })
  }

  function fallback(graph: Graph, node: GraphNode, locale: Locale): Exercise[] {
    return exercisesFromItems(node, graph.nodes.filter((n) => n.level === node.level), locale)
  }

  async function submit(i: SubmitExerciseInput): Promise<ExerciseResultDTO> {
    const user = await requireUser(ctx)
    const now = ctx.clock()
    const locale = toLocale(user.explanationLocale)
    const { graphId, graph } = await ctx.graph()
    const node = nodeOf(graph, i.nodeId)
    const exercise = [...(await stored(graphId, node, locale)), ...fallback(graph, node, locale)].find((e) => e.id === i.exerciseId)
    if (!exercise) throw new ApiError('not_found', `Exercise ${i.exerciseId} not found for ${i.nodeId}`)

    const verdict = gradeDeterministic(exercise, i.answer, graph.targetLanguage ?? 'und')
    const llm = verdict === 'needs_judge' ? ctx.ai.llm() : null
    const judgement: Judgement =
      verdict !== 'needs_judge'
        ? { result: verdict, feedback: '', mistake: null }
        : llm
          ? await judgeAnswer(llm, { exercise, answer: i.answer, locale })
          : UNGRADED
    const correctAnswer = answerOf(exercise)
    const feedbackText = judgement.feedback.trim()
    const result: ExerciseResultDTO = {
      result: judgement.result,
      feedback: feedbackText ? { text: feedbackText, lang: locale, fallback: false, source: 'generated' } : null,
      correctAnswer,
      duplicate: false,
    }
    if (judgement.result === 'ungraded') return result

    const { duplicate } = await recordEvidence(ctx.db, {
      id: i.submissionId,
      userId: user.id,
      nodeId: node.id,
      source: 'exercise',
      correct: judgement.result === 'correct',
      checked: true,
      sessionDay: localDayKey(now, user.timeZone),
      at: now,
    })
    if (duplicate) return { ...result, duplicate: true }

    if (judgement.result === 'incorrect') {
      const correction = judgement.mistake?.correction.trim() || correctAnswer
      await recordMistakeWithCard(
        ctx,
        user.id,
        {
          id: i.submissionId,
          nodeId: node.id,
          kind: judgement.mistake?.kind ?? 'missing',
          utterance: i.answer,
          correction,
          source: 'exercise',
          at: now,
        },
        { front: { target: correction, audio: false }, back: { gloss: { [locale]: feedbackText || i.answer } } },
      )
    }
    return result
  }

  return {
    async getPractice(i) {
      const user = await requireUser(ctx)
      const locale = toLocale(user.explanationLocale)
      const { graphId, graph } = await ctx.graph()
      const perNode = await Promise.all(
        i.nodeIds.map(async (id) => {
          const node = nodeOf(graph, id)
          const own = (await stored(graphId, node, locale)).slice(0, MAX_PER_NODE)
          return own.length > 0 ? { generated: true, exercises: own } : { generated: false, exercises: fallback(graph, node, locale) }
        }),
      )
      // Mixed across the weak topics, each topic's exercises in their order; the same topics always mix the same way.
      const exercises = interleaveByTopic(perNode.flatMap((p) => p.exercises), (ex) => ex.nodeId, i.nodeIds.join(','))
      return {
        source: perNode.some((p) => p.generated) ? 'generated' : 'fallback',
        exercises: exercises.map(toExerciseDTO),
      }
    },

    async submitExercise(i) {
      const known = submitted.get(i.submissionId)
      if (known) return { ...(await known), duplicate: true }
      const pending = submit(i)
      submitted.set(i.submissionId, pending)
      if (submitted.size > MAX_REMEMBERED) submitted.delete(submitted.keys().next().value ?? '')
      try {
        return await pending
      } catch (error) {
        submitted.delete(i.submissionId)
        throw error
      }
    },
  }
}

function nodeOf(graph: Graph, nodeId: string): GraphNode {
  const node = graph.nodes.find((n) => n.id === nodeId)
  if (!node) throw new ApiError('not_found', `Node ${nodeId} not found`)
  return node
}

function answerOf(ex: Exercise): string {
  switch (ex.kind) {
    case 'cloze':
    case 'translate':
      return ex.answers[0] ?? ''
    case 'choose':
      return ex.options[ex.correct]
    case 'reorder':
      return ex.answer
  }
}

export function toLocale(value: string): Locale {
  const locale = LOCALES.find((l) => l === value)
  if (!locale) throw new ApiError('internal', `Stored locale ${value} is not supported`)
  return locale
}
