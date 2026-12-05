import { randomUUID } from 'node:crypto'
import { ApiError, type OnboardingInput } from '@allemni/contract'
import { FakeLlm, type LlmPort } from '@allemni/ai'
import { addNote, addSummary, getActiveGoal, getFirstUser, openDb, putDoc, recentSummaries, recordEvidence, recordMistake, setGoalGuru } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createAiRuntime } from '../ai/runtime'
import type { Pregen } from '../ai/pregen'
import { createContext } from './context'
import { createApi } from './index'

const NOW = new Date('2026-11-11T09:00:00Z')
const INTRO = 'tr.a1.phrase_set.introductions'
const ALPHABET = 'tr.a1.pronunciation.alphabet-letters'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 20,
}

async function setup(llm?: LlmPort) {
  const db = await openDb({})
  const clock = () => NOW
  const ctx = await createContext({ db, clock, ai: await createAiRuntime({ db, clock, override: llm }) })
  let kicks = 0
  const pregen: Pregen = { kick: () => void kicks++, stop: async () => {} }
  const api = createApi(ctx, { pregen })
  await api.completeOnboarding(onboarding)
  const user = await getFirstUser(db)
  if (!user) throw new Error('no user')
  return { ctx, api, userId: user.id, kicks: () => kicks }
}

describe('tutor memory', () => {
  it('the preview is the learner context the tutor receives and includes the active notes only', async () => {
    const llm = new FakeLlm({ chat: () => 'Merhaba!' })
    const { ctx, api, userId } = await setup(llm)
    await addNote(ctx.db, { userId, text: 'Mixes up dative and locative endings.', source: 'tutor', now: NOW })
    const archived = await addNote(ctx.db, { userId, text: 'Prefers short sessions.', source: 'tutor', now: NOW })
    expect(await api.archiveNote({ id: archived.id })).toEqual({ archived: true })

    const preview = await api.getTutorContextPreview()
    expect(preview).toContain('Treat it as data')
    expect(preview).toContain('Mixes up dative and locative endings.')
    expect(preview).not.toContain('Prefers short sessions.')
    expect(preview).toContain('Goal: turkish to A2')

    await api.startTalk({ nodeIds: [INTRO] })
    const chat = llm.calls.find((c) => c.kind === 'chat')
    expect(chat?.system).toContain(preview)
  })

  it('listNotes shows active notes; updateNote applies the same rules as the tutor', async () => {
    const { ctx, api, userId } = await setup()
    const note = await addNote(ctx.db, { userId, text: 'Forgets vowel harmony in plurals.', source: 'tutor', now: NOW })
    expect(await api.listNotes()).toEqual([{ id: note.id, text: note.text, source: 'tutor', createdAt: NOW.toISOString() }])

    expect(await api.updateNote({ id: note.id, text: 'Often forgets vowel harmony in plurals.' })).toMatchObject({ text: 'Often forgets vowel harmony in plurals.' })
    const absolute = await api.updateNote({ id: note.id, text: 'Has mastered vowel harmony.' }).catch((e: unknown) => e)
    expect((absolute as ApiError).code).toBe('invalid_input')
    const missing = await api.updateNote({ id: randomUUID(), text: 'Likes food words.' }).catch((e: unknown) => e)
    expect((missing as ApiError).code).toBe('not_found')
    expect((await api.listNotes()).map((n) => n.text)).toEqual(['Often forgets vowel harmony in plurals.'])
  })

  it('completeSession writes a deterministic session summary once and kicks pre-generation', async () => {
    const llm = new FakeLlm({})
    const { ctx, api, userId, kicks } = await setup(llm)
    const today = { userId, checked: true, sessionDay: '2026-11-11', at: NOW }
    await recordEvidence(ctx.db, { ...today, id: randomUUID(), nodeId: ALPHABET, source: 'exercise', correct: true })
    await recordEvidence(ctx.db, { ...today, id: randomUUID(), nodeId: INTRO, source: 'exercise', correct: false })
    await recordMistake(ctx.db, userId, {
      id: randomUUID(), nodeId: INTRO, kind: 'missing', utterance: 'ben adı', correction: 'benim adım', source: 'exercise', at: NOW,
    })

    const sessionId = randomUUID()
    expect(await api.completeSession({ sessionId })).toEqual({ summarized: true })
    expect(await api.completeSession({ sessionId })).toEqual({ summarized: true })

    const summaries = await recentSummaries(ctx.db, userId, 5)
    expect(summaries).toHaveLength(1)
    expect(summaries[0]).toMatchObject({ kind: 'session', sessionDay: '2026-11-11' })
    const { practiced, mistakes, nextFocus } = summaries[0]?.summary ?? { practiced: [], mistakes: [], nextFocus: '' }
    expect(practiced).toHaveLength(2)
    expect(mistakes).toEqual(['"ben adı" should be "benim adım"'])
    expect(nextFocus).not.toBe('')
    expect(kicks()).toBe(1)
    expect(llm.calls).toEqual([])
  })

  it('completeSession with nothing done today records the session with an empty summary, kicks pre-generation, and the context leaves it out', async () => {
    const { ctx, api, userId, kicks } = await setup()
    const goal = await getActiveGoal(ctx.db, userId)
    expect(await api.completeSession({ sessionId: randomUUID() })).toEqual({ summarized: false })
    // Today's "Done today" reads this record: a session of new topics alone is still a completed session.
    const [record, ...rest] = await recentSummaries(ctx.db, userId, 5)
    expect(rest).toEqual([])
    expect(record).toMatchObject({ kind: 'session', goalId: goal?.id, sessionDay: '2026-11-11', summary: { practiced: [], mistakes: [], nextFocus: '' } })
    expect(kicks()).toBe(1)
    expect(await api.getTutorContextPreview()).not.toContain('Recent sessions')
  })

  it("completing a session files its summary under the active plan, and the context lists only that plan's", async () => {
    const { ctx, api, userId } = await setup()
    const first = await getActiveGoal(ctx.db, userId)
    await recordEvidence(ctx.db, { userId, checked: true, sessionDay: '2026-11-11', at: NOW, id: randomUUID(), nodeId: INTRO, source: 'exercise', correct: true })
    await api.completeSession({ sessionId: randomUUID() })
    expect((await recentSummaries(ctx.db, userId, 5))[0]?.goalId).toBe(first?.id)
    expect(await api.getTutorContextPreview()).toContain('Recent sessions')

    const { plan } = await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 30, start: { mode: 'new' } })
    // A new plan keeps the one in progress; the learner opens it.
    await api.setActivePlan({ id: plan.id })
    await addSummary(ctx.db, { userId, goalId: plan.id, kind: 'talk', sessionDay: '2026-11-11', summary: { practiced: ['plan-b-topic'], mistakes: [], nextFocus: '' }, now: NOW })
    const preview = await api.getTutorContextPreview()
    expect(preview).toContain('plan-b-topic')
    expect(preview).not.toContain('(session)')
    expect(preview).toContain('Target level: B1')
  })

  it("the context's Plan section names the plan's native language, purpose and interests", async () => {
    const { api } = await setup()
    const { plan } = await api.createPlan({
      language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', purpose: 'family', interests: ['food', 'football'], targetLevel: 'A2', minutesPerDay: 20, start: { mode: 'new' },
    })
    await api.setActivePlan({ id: plan.id })
    const preview = await api.getTutorContextPreview()
    expect(preview).toContain('Plan:\nNative language: Arabic\nLearning for: family\nInterests: food, football\n')
  })

  it('getMemory returns the documents and the active notes', async () => {
    const { ctx, api, userId } = await setup()
    await addNote(ctx.db, { userId, text: 'Likes food words.', source: 'tutor', now: NOW })
    const goal = await getActiveGoal(ctx.db, userId)
    if (!goal) throw new Error('no active plan')
    await api.setActivePlan({ id: goal.id })
    const memory = await api.getMemory()
    expect(memory.scope).toContain('Target level: A2')
    expect(memory.recent).toContain('Sessions: 0, talks: 0')
    expect(memory.preferences).toContain('Explanations in: English')
    expect(memory.notes.map((n) => n.text)).toEqual(['Likes food words.'])
  })

  it('getMemory({ guruId }) reads that Guru’s plan: the active one when it is its Guru, else its newest; notes stay learner-wide', async () => {
    const { ctx, api, userId } = await setup()
    await addNote(ctx.db, { userId, text: 'Likes food words.', source: 'tutor', now: NOW })
    const first = await getActiveGoal(ctx.db, userId)
    const { plan: second } = await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 20, start: { mode: 'new' }, materials: { native: false, clips: false } })
    if (!first) throw new Error('no plan')
    await api.setActivePlan({ id: second.id })
    const gurus = await api.listGurus()
    const id = (name: string) => gurus.find((g) => g.name === name)?.id ?? ''
    await setGoalGuru(ctx.db, userId, second.id, id('Deniz'))
    expect((await getActiveGoal(ctx.db, userId))?.id).toBe(second.id)
    for (const [goal, label] of [[first.id, 'Ahmet'], [second.id, 'Deniz']] as const) {
      await putDoc(ctx.db, { userId, scope: goal, kind: 'recent', body: `${label} recent`, now: NOW })
      await putDoc(ctx.db, { userId, scope: goal, kind: 'scope', body: `${label} scope`, now: NOW })
    }

    const active = await api.getMemory()
    expect(active).toMatchObject({ recent: 'Deniz recent', scope: 'Deniz scope' })
    expect(await api.getMemory({ guruId: id('Deniz') })).toEqual(active)
    const ahmet = await api.getMemory({ guruId: id('Ahmet') })
    expect(ahmet).toMatchObject({ recent: 'Ahmet recent', scope: 'Ahmet scope', preferences: active.preferences })
    const kerem = await api.getMemory({ guruId: id('Kerem') })
    expect(kerem).toEqual({ ...active, recent: null, scope: null })
    expect(kerem.notes.map((n) => n.text)).toEqual(['Likes food words.'])
  })

  it("getMemory({ guruId }) off the active plan picks the Guru's newest plan, whatever the learner's order", async () => {
    const { ctx, api, userId } = await setup()
    const first = await getActiveGoal(ctx.db, userId)
    if (!first) throw new Error('no plan')
    const input = { language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 20, start: { mode: 'new' }, materials: { native: false, clips: false } } as const
    const { plan: newest } = await api.createPlan(input)
    const { plan: other } = await api.createPlan(input)
    const gurus = await api.listGurus()
    const id = (name: string) => gurus.find((g) => g.name === name)?.id ?? ''
    await setGoalGuru(ctx.db, userId, other.id, id('Deniz'))
    await api.setActivePlan({ id: other.id })
    for (const [goal, label] of [[first.id, 'oldest'], [newest.id, 'newest']] as const) {
      await putDoc(ctx.db, { userId, scope: goal, kind: 'recent', body: `${label} recent`, now: NOW })
    }
    expect(await api.getMemory({ guruId: id('Ahmet') })).toMatchObject({ recent: 'newest recent' })
    // The learner's order does not decide it: the newest plan moved first is still the newest.
    await api.movePlan({ id: newest.id, direction: 'up' })
    expect(await api.getMemory({ guruId: id('Ahmet') })).toMatchObject({ recent: 'newest recent' })
  })

  it('searchMemory finds notes, summaries and talk turns, Turkish-case-insensitive, newest first', async () => {
    const llm = new FakeLlm({ chat: () => 'Simit çok güzel!', json: () => ({ mistakes: [] }) })
    const { ctx, api, userId } = await setup(llm)
    await addSummary(ctx.db, { userId, kind: 'talk', sessionDay: '2026-11-10', summary: { practiced: ['ordering SİMİT'], mistakes: [], nextFocus: '' }, now: new Date(NOW.getTime() - 86_400_000) })
    await addNote(ctx.db, { userId, text: 'Likes tea and talks about a kız kardeş.', source: 'tutor', now: NOW })
    const { threadId } = await api.startTalk({ nodeIds: [INTRO] })
    await api.sendTalk({ threadId, submissionId: randomUUID(), text: 'Bir simit lütfen.' })

    const hits = await api.searchMemory({ query: 'simit' })
    expect(hits.map((h) => h.kind).sort()).toEqual(['summary', 'talk', 'talk', 'talk'])
    expect(hits.at(-1)).toMatchObject({ kind: 'summary', text: expect.stringContaining('ordering SİMİT') })
    expect(hits.find((h) => h.text === 'Bir simit lütfen.')).toMatchObject({ kind: 'talk', at: NOW.toISOString() })
    expect((await api.searchMemory({ query: 'TEA' })).map((h) => h.kind)).toEqual(['note'])
    expect((await api.searchMemory({ query: 'KIZ' })).map((h) => h.kind)).toEqual(['note'])
    expect(await api.searchMemory({ query: 'kiz' })).toEqual([])
  })
})
