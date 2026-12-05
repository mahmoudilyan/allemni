import { randomUUID } from 'node:crypto'
import { ApiError, type SubmitTaskReportInput, type TaskReportResultDTO, type AllemniApi } from '@allemni/contract'
import { type Judgement, judgeTask, taskQuestions } from '@allemni/ai'
import { type GraphNode, type Locale, localDayKey } from '@allemni/core'
import { recordEvidence, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { toLocale } from './practice'
import { requireUser } from './user'

type TaskApi = Pick<AllemniApi, 'startTaskCheck' | 'submitTaskReport'>

const MAX_REMEMBERED = 500

interface TaskCheck {
  user: UserRow
  node: GraphNode
  locale: Locale
  questions: { id: string; question: string; gloss: string }[]
}

/**
 * The task of the day. A self-report completes the task as unchecked evidence. Only follow-up answers
 * the judge finds correct add checked evidence, which is what masters a skill node.
 */
export function taskApi(ctx: ServiceContext): TaskApi {
  const checks = new Map<string, TaskCheck>()
  const submitted = new Map<string, Promise<TaskReportResultDTO>>()

  /** Null when there is nothing to judge: no AI, no questions, or a question left unanswered. */
  async function judge(check: TaskCheck, i: SubmitTaskReportInput): Promise<Judgement | null> {
    const llm = ctx.ai.llm()
    const qa = check.questions.map((q) => ({ question: q.question, answer: i.answers[q.id]?.trim() ?? '' }))
    if (!llm || qa.length === 0 || qa.some((x) => x.answer === '')) return null
    return judgeTask(llm, { node: check.node, report: i.report, qa, locale: check.locale })
  }

  async function submit(check: TaskCheck, i: SubmitTaskReportInput): Promise<TaskReportResultDTO> {
    const now = ctx.clock()
    const base = { userId: check.user.id, nodeId: check.node.id, source: 'task' as const, correct: true, sessionDay: localDayKey(now, check.user.timeZone), at: now }
    const { duplicate } = await recordEvidence(ctx.db, { ...base, id: i.submissionId, checked: false })
    if (duplicate) return { verified: false, feedback: null, duplicate: true }

    const judgement = await judge(check, i)
    const verified = judgement?.result === 'correct'
    if (verified) await recordEvidence(ctx.db, { ...base, id: randomUUID(), checked: true })
    const feedback = judgement?.feedback.trim()
    return {
      verified,
      feedback: feedback ? { text: feedback, lang: check.locale, fallback: false, source: 'generated' } : null,
      duplicate: false,
    }
  }

  return {
    async startTaskCheck(i) {
      const user = await requireUser(ctx)
      const { graph } = await ctx.graph()
      const node = graph.nodes.find((n) => n.id === i.nodeId)
      if (!node) throw new ApiError('not_found', `Node ${i.nodeId} not found`)
      const locale = toLocale(user.explanationLocale)
      const llm = ctx.ai.llm()
      const questions = llm ? await taskQuestions(llm, { node, locale }) : []
      const checkId = randomUUID()
      checks.set(checkId, { user, node, locale, questions })
      if (checks.size > MAX_REMEMBERED) checks.delete(checks.keys().next().value ?? '')
      return { checkId, nodeId: node.id, task: node.tasks[0] ?? null, questions }
    },

    async submitTaskReport(i) {
      const known = submitted.get(i.submissionId)
      if (known) return { ...(await known), duplicate: true }
      const check = checks.get(i.checkId)
      if (!check) throw new ApiError('not_found', `Task check ${i.checkId} not found`)
      const pending = submit(check, i)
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
