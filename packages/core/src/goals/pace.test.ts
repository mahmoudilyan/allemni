import { describe, expect, it } from 'vitest'
import { pace, type Goal } from './pace'

const DAY = 86_400_000
const now = new Date('2026-11-11T12:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * DAY)
const inDays = (d: number) => new Date(now.getTime() + d * DAY)
const goal = (deadline: Date | null): Goal => ({ targetLevel: 'a2', deadline, minutesPerDay: 20 })
// n masteries spread across the last 28 days
const mastered = (n: number) => Array.from({ length: n }, (_, i) => daysAgo(1 + (i % 27)))

describe('pace', () => {
  it('no deadline → no_deadline', () => {
    const r = pace({ goal: goal(null), inGoalNodeCount: 50, masteredAt: mastered(8), now })
    expect(r.status).toBe('no_deadline')
    expect(r.requiredPerWeek).toBeNull()
    expect(r.actualPerWeek).toBe(2)
    expect(r.remaining).toBe(42)
  })

  it('behind when mastering 2/week but need 5/week', () => {
    // 8 mastered in 28 days → 2/week; 50 remaining over 10 weeks → 5/week
    const r = pace({ goal: goal(inDays(70)), inGoalNodeCount: 58, masteredAt: mastered(8), now })
    expect(r.actualPerWeek).toBe(2)
    expect(r.requiredPerWeek).toBe(5)
    expect(r.status).toBe('behind')
    expect(r.projectedFinish).toEqual(inDays(25 * 7))
  })

  it('ahead case', () => {
    // 24 in 28 days → 6/week; 20 remaining over 10 weeks → 2/week
    const r = pace({ goal: goal(inDays(70)), inGoalNodeCount: 44, masteredAt: mastered(24), now })
    expect(r.status).toBe('ahead')
  })

  it('on_track within 10% of required', () => {
    const r = pace({ goal: goal(inDays(70)), inGoalNodeCount: 28, masteredAt: mastered(8), now })
    expect(r.requiredPerWeek).toBe(2)
    expect(r.status).toBe('on_track')
  })

  it('ignores masteries older than 28 days for actual pace', () => {
    const r = pace({ goal: goal(null), inGoalNodeCount: 10, masteredAt: [daysAgo(29), daysAgo(40)], now })
    expect(r.actualPerWeek).toBe(0)
    expect(r.remaining).toBe(8)
  })

  it('zero progress → projectedFinish null', () => {
    const r = pace({ goal: goal(inDays(70)), inGoalNodeCount: 30, masteredAt: [], now })
    expect(r.projectedFinish).toBeNull()
    expect(r.status).toBe('behind')
  })

  it('past deadline → behind with requiredPerWeek = remaining', () => {
    const r = pace({ goal: goal(daysAgo(3)), inGoalNodeCount: 30, masteredAt: mastered(4), now })
    expect(r.requiredPerWeek).toBe(26)
    expect(r.status).toBe('behind')
  })
})
