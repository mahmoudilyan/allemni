import { ApiError, type OnboardingInput } from '@allemni/contract'
import { FakeLlm, type LlmPort } from '@allemni/ai'
import { getFirstUser, listGoals, openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import { createContext } from './context'
import { createApi } from './index'

// A Wednesday in ISO week 46.
const NOW = new Date('2026-11-11T09:00:00Z')

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: '2027-06-30',
  minutesPerDay: 20,
}

const review = {
  summary: 'A steady first week. Keep the daily habit.',
  suggestions: [{ kind: 'minutes', minutesPerDay: 30, reason: 'You are behind the pace your deadline needs.' }],
}

async function setup(llm?: LlmPort) {
  const db = await openDb({})
  let now = NOW
  const clock = () => now
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }) })
  const api = createApi(ctx)
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  const minutes = async () => (await listGoals(db, user.id))[0]?.minutesPerDay
  return { api, minutes, setNow: (d: Date) => (now = d) }
}

describe('weekly review', () => {
  it('a second call in the same week → no LLM call', async () => {
    const llm = new FakeLlm({ json: () => review })
    const { api } = await setup(llm)
    const first = await api.getWeeklyReview()
    expect(first).toMatchObject({
      week: '2026-W46',
      pace: { status: expect.any(String), remaining: expect.any(Number) },
      summary: { text: review.summary, lang: 'en', fallback: false, source: 'generated' },
      suggestions: [{ id: 's1', kind: 'minutes', minutesPerDay: 30, reason: review.suggestions[0]?.reason, decision: null }],
    })
    expect(await api.getWeeklyReview()).toEqual(first)
    expect(llm.calls).toHaveLength(1)
  })

  it('accepting a minutes suggestion changes the goal once; dismissing leaves it', async () => {
    const { api, minutes } = await setup(new FakeLlm({ json: () => review }))
    const { week } = await api.getWeeklyReview()

    const dismissed = await api.decideSuggestion({ week, id: 's1', accept: false })
    expect(dismissed.suggestions[0]?.decision).toBe('dismissed')
    expect(await minutes()).toBe(20)

    const accepted = await api.decideSuggestion({ week, id: 's1', accept: true })
    expect(accepted.suggestions[0]?.decision).toBe('accepted')
    expect(await minutes()).toBe(30)
    expect((await api.getWeeklyReview()).suggestions[0]?.decision).toBe('accepted')
  })

  it('without AI → pace only; ISO weeks follow the year boundary', async () => {
    const { api, setNow } = await setup()
    const offline = await api.getWeeklyReview()
    expect(offline).toMatchObject({ week: '2026-W46', summary: null, suggestions: [] })
    expect(offline.pace.requiredPerWeek).toBeGreaterThan(0)

    setNow(new Date('2027-01-01T09:00:00Z'))
    expect((await api.getWeeklyReview()).week).toBe('2026-W53')
  })

  it('an unknown week or suggestion → not_found', async () => {
    const { api } = await setup(new FakeLlm({ json: () => review }))
    const { week } = await api.getWeeklyReview()
    for (const input of [{ week: '2026-W01', id: 's1', accept: true }, { week, id: 's9', accept: true }]) {
      const error = await api.decideSuggestion(input).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).code).toBe('not_found')
    }
  })
})
