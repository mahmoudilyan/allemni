import { randomUUID } from 'node:crypto'
import type { OnboardingInput } from '@allemni/contract'
import { getFirstUser, listAchievements, openDb, recordEvidence } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createContext, type ServiceContext } from './context'
import { learningApi } from './learning'
import { userApi } from './user'

const NOW = new Date('2026-11-11T09:00:00Z')

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

async function setup(): Promise<{ ctx: ServiceContext; api: ReturnType<typeof learningApi> }> {
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW })
  await userApi(ctx).completeOnboarding(onboarding)
  return { ctx, api: learningApi(ctx) }
}

describe('learningApi progress', () => {
  it('getProgress on fresh learner: mastered 0, status no_deadline when goal has no deadline, achievements []', async () => {
    const { ctx, api } = await setup()
    const progress = await api.getProgress()
    const roadmap = await api.getRoadmap()
    expect(progress.mastered).toBe(0)
    expect(progress.inGoal).toBe(roadmap.levels.flatMap((l) => l.nodes).length)
    expect(progress.pace).toEqual({
      status: 'no_deadline', requiredPerWeek: null, actualPerWeek: 0, remaining: progress.inGoal, projectedFinish: null,
    })
    expect(progress.achievements).toEqual([])
    expect(progress.newlyUnlocked).toEqual([])
    expect((await ctx.graph()).graph.levels).toContain('A2')
  })

  it('getProgress persists newly unlocked achievements once', async () => {
    const { ctx, api } = await setup()
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    const { graph } = await ctx.graph()
    const canDo = graph.nodes.find((n) => n.type === 'can_do' && n.level === 'A1')
    if (!canDo) throw new Error('seed has no A1 can_do node')
    await recordEvidence(ctx.db, {
      id: randomUUID(), userId: user.id, nodeId: canDo.id, source: 'task',
      correct: true, checked: true, sessionDay: '2026-11-11', at: NOW,
    })

    const first = await api.getProgress()
    expect(first.newlyUnlocked).toContain(`can_do:${canDo.id}`)
    expect(first.mastered).toBe(1)
    expect(first.achievements).toContainEqual({
      key: `can_do:${canDo.id}`, kind: 'can_do', ref: canDo.id, title: canDo.title, unlockedAt: NOW.toISOString(),
    })

    const second = await api.getProgress()
    expect(second.newlyUnlocked).toEqual([])
    expect(second.achievements).toEqual(first.achievements)
    expect(await listAchievements(ctx.db, user.id)).toHaveLength(first.achievements.length)
  })
})
