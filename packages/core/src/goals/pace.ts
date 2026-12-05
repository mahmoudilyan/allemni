export interface Goal {
  targetLevel: string
  deadline: Date | null
  minutesPerDay: number
}

export interface PaceReport {
  requiredPerWeek: number | null
  actualPerWeek: number
  remaining: number
  status: 'ahead' | 'on_track' | 'behind' | 'no_deadline'
  projectedFinish: Date | null
}

const WEEK_MS = 7 * 86_400_000
const WINDOW_MS = 4 * WEEK_MS

export function pace(input: {
  goal: Goal
  inGoalNodeCount: number
  masteredAt: Date[]
  now: Date
}): PaceReport {
  const { goal, inGoalNodeCount, masteredAt, now } = input
  const t = now.getTime()
  const remaining = Math.max(0, inGoalNodeCount - masteredAt.length)
  const recent = masteredAt.filter((d) => d.getTime() <= t && t - d.getTime() <= WINDOW_MS).length
  const actualPerWeek = recent / 4
  const projectedFinish = actualPerWeek > 0 ? new Date(t + (remaining / actualPerWeek) * WEEK_MS) : null

  if (!goal.deadline) {
    return { requiredPerWeek: null, actualPerWeek, remaining, status: 'no_deadline', projectedFinish }
  }

  // Past deadline: everything left is due within a week.
  const weeksLeft = (goal.deadline.getTime() - t) / WEEK_MS
  const requiredPerWeek = weeksLeft > 0 ? remaining / weeksLeft : remaining
  const status =
    actualPerWeek >= 1.1 * requiredPerWeek ? 'ahead'
    : actualPerWeek >= 0.9 * requiredPerWeek ? 'on_track'
    : 'behind'

  return { requiredPerWeek, actualPerWeek, remaining, status, projectedFinish }
}
