import { ApiError, type AllemniApi, type WeeklyReviewDTO } from '@allemni/contract'
import { weeklyReview } from '@allemni/ai'
import { LOCALES, localDayKey } from '@allemni/core'
import { decideWeekly, getWeekly, listMistakes, recentSummaries, saveWeekly, updateGoalMinutes, type UserRow, type WeeklyRow } from '@allemni/db'
import { z } from 'zod'
import type { ServiceContext } from './context'
import { snapshot } from './learning'
import { isEmptySummary } from './memory'
import { toLocale } from './practice'
import { paceReport, toPaceDTO } from './progress'
import { requireUser } from './user'

type WeeklyApi = Pick<AllemniApi, 'getWeeklyReview' | 'decideSuggestion'>

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS
const MAX_SUMMARIES = 7
const MAX_MISTAKES = 10

/** The cached AI part of a week's review. Pace is always computed fresh. */
const PayloadSchema = z.object({
  summary: z.string(),
  lang: z.enum(LOCALES),
  suggestions: z.array(z.object({ id: z.string(), kind: z.literal('minutes'), minutesPerDay: z.number(), reason: z.string() })),
})
type Payload = z.infer<typeof PayloadSchema>

/** ISO 8601 week of a calendar day (YYYY-MM-DD), as YYYY-Www. */
export function isoWeek(day: string): string {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  // The week belongs to the year of its Thursday.
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7))
  const year = date.getUTCFullYear()
  const week = Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / WEEK_MS) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function weeklyApi(ctx: ServiceContext): WeeklyApi {
  const pending = new Map<string, Promise<Payload | null>>()

  /** One model call per week: the result is cached, and a concurrent request shares the call in flight. */
  async function aiPart(user: UserRow, week: string, pace: ReturnType<typeof paceReport>): Promise<Payload | null> {
    const llm = ctx.ai.llm()
    if (!llm) return null
    const now = ctx.clock()
    const locale = toLocale(user.explanationLocale)
    const [summaries, mistakes] = await Promise.all([
      recentSummaries(ctx.db, user.id, MAX_SUMMARIES),
      listMistakes(ctx.db, user.id, { since: new Date(now.getTime() - WEEK_MS), limit: MAX_MISTAKES }),
    ])
    const r = await weeklyReview(llm, {
      pace,
      summaries: summaries.filter((s) => !isEmptySummary(s.summary)).map((s) => ({ day: s.sessionDay, summary: s.summary })),
      mistakes: mistakes.map(({ utterance, correction }) => ({ utterance, correction })),
      locale,
    })
    // An empty summary means the model was unavailable: serve pace only and try again next time.
    if (r.summary.trim() === '') return null
    const payload: Payload = { summary: r.summary, lang: locale, suggestions: r.suggestions }
    await saveWeekly(ctx.db, { userId: user.id, week, payload })
    return payload
  }

  async function current(): Promise<{ user: UserRow; week: string; pace: ReturnType<typeof paceReport> }> {
    const user = await requireUser(ctx)
    const now = ctx.clock()
    return { user, week: isoWeek(localDayKey(now, user.timeZone)), pace: paceReport(await snapshot(ctx, user, now)) }
  }

  function toDTO(week: string, pace: ReturnType<typeof paceReport>, payload: Payload | null, decided: WeeklyRow['decided']): WeeklyReviewDTO {
    return {
      week,
      pace: toPaceDTO(pace),
      summary: payload ? { text: payload.summary, lang: payload.lang, fallback: false, source: 'generated' } : null,
      suggestions: (payload?.suggestions ?? []).map((s) => ({ ...s, decision: decided[s.id] ?? null })),
    }
  }

  return {
    async getWeeklyReview() {
      const { user, week, pace } = await current()
      const row = await getWeekly(ctx.db, user.id, week)
      if (row) return toDTO(week, pace, parsePayload(row), row.decided)
      const key = `${user.id}:${week}`
      let payload = pending.get(key)
      if (!payload) {
        payload = aiPart(user, week, pace).finally(() => pending.delete(key))
        pending.set(key, payload)
      }
      return toDTO(week, pace, await payload, {})
    },

    async decideSuggestion(i) {
      const { user, pace } = await current()
      const row = await getWeekly(ctx.db, user.id, i.week)
      if (!row) throw new ApiError('not_found', `No weekly review for ${i.week}`)
      const payload = parsePayload(row)
      const suggestion = payload.suggestions.find((s) => s.id === i.id)
      if (!suggestion) throw new ApiError('not_found', `Suggestion ${i.id} not found in ${i.week}`)

      const decision = i.accept ? 'accepted' : 'dismissed'
      const updated = await decideWeekly(ctx.db, { userId: user.id, week: i.week, suggestionId: i.id, decision })
      // Accepting again must not re-apply; the goal may have been edited since.
      if (i.accept && row.decided[i.id] !== 'accepted') await updateGoalMinutes(ctx.db, user.id, suggestion.minutesPerDay)
      return toDTO(i.week, pace, payload, updated?.decided ?? row.decided)
    },
  }
}

function parsePayload(row: WeeklyRow): Payload {
  const parsed = PayloadSchema.safeParse(row.payload)
  if (!parsed.success) throw new ApiError('internal', `Weekly review ${row.week} has an unknown shape`)
  return parsed.data
}
