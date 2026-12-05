import type { AllemniApi, TodayDTO, TodayPlanDTO, TodayStepDTO } from '@allemni/contract'
import { type GraphNode, localDayKey, type Localized, nextOnDay, onDay, type SessionStep, weekdayOf } from '@allemni/core'
import { countDue, type GoalRow, listGoals, recentSummaries, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { type LearnerRead, readLearner, snapshotOf } from './learning'
import { planSession } from './session'
import { requireUser } from './user'

type TodayApi = Pick<AllemniApi, 'getToday'>

/** Today's sessions were completed within the last 36 hours, whatever the learner's offset. */
const DONE_SCAN_MS = 36 * 3_600_000
const DONE_SCAN = 50

export function todayApi(ctx: ServiceContext): TodayApi {
  return {
    async getToday() {
      return today(ctx, await requireUser(ctx))
    },
  }
}

/** Every unarchived plan's day status and session preview at the clock's instant. No AI, no content, no audio. */
export async function today(ctx: ServiceContext, user: UserRow): Promise<TodayDTO> {
  const now = ctx.clock()
  const weekday = weekdayOf(now, user.timeZone)
  const goals = await listGoals(ctx.db, user.id)
  const read = await readLearner(ctx, user)
  const plans: TodayPlanDTO[] = []
  // One plan after another: they share the learner read and its per-graph state.
  for (const goal of goals) plans.push(await todayOf(ctx, user, goal, now, read))
  const open = plans.filter((p) => p.today && !p.done && p.empty === null)
  return {
    weekday,
    plans,
    minutes: open.reduce((sum, p) => sum + p.minutes, 0),
    due: open.reduce((sum, p) => sum + p.due, 0),
  }
}

async function todayOf(ctx: ServiceContext, user: UserRow, goal: GoalRow, now: Date, read: LearnerRead): Promise<TodayPlanDTO> {
  const weekday = weekdayOf(now, user.timeZone)
  const snap = await snapshotOf(ctx, user, goal, now, read)
  // The same composition startSession runs, so Start opens what the card shows; its due cards and mistakes are this plan's topics only.
  const plan = await planSession(ctx, snap)
  const nodes = new Map(snap.graph.nodes.map((n) => [n.id, n]))
  const steps = plan.steps.map((s) => toStep(s, nodes))
  return {
    planId: goal.id,
    today: onDay(goal.days, weekday),
    done: await doneToday(ctx, user, goal, now),
    due: await countDue(ctx.db, user.id, now, snap.graph.nodes.map((n) => n.id)),
    minutes: steps.reduce((sum, s) => sum + s.minutes, 0),
    next: (steps.find((s) => s.kind === 'new') ?? steps.find((s) => s.kind === 'task'))?.title ?? null,
    steps,
    empty: plan.empty,
    nextDay: nextOnDay(goal.days, weekday),
  }
}

/** A session of this plan was completed on the learner's today. */
async function doneToday(ctx: ServiceContext, user: UserRow, goal: GoalRow, now: Date): Promise<boolean> {
  const day = localDayKey(now, user.timeZone)
  const recent = await recentSummaries(ctx.db, user.id, DONE_SCAN, { goalId: goal.id, since: new Date(now.getTime() - DONE_SCAN_MS) })
  return recent.some((s) => s.kind === 'session' && s.sessionDay === day)
}

function toStep(s: SessionStep, nodes: ReadonlyMap<string, GraphNode>): TodayStepDTO {
  const title = (id: string | undefined): Localized | null => (id === undefined ? null : (nodes.get(id)?.title ?? null))
  switch (s.kind) {
    case 'reviews':
      return { kind: 'reviews', minutes: s.minutes, count: s.cardIds.length, title: null }
    case 'new':
    case 'talk':
      return { kind: s.kind, minutes: s.minutes, count: s.nodeIds.length, title: title(s.nodeIds[0]) }
    case 'practice':
      return { kind: 'practice', minutes: s.minutes, count: s.nodeIds.length, title: null }
    case 'task':
      return { kind: 'task', minutes: s.minutes, count: 1, title: title(s.nodeId) }
  }
}
