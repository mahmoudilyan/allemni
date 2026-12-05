import { ApiError, type OnboardingInput } from '@allemni/contract'
import { getFirstUser, getProfile, listGoals, openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createContext, type ServiceContext } from './context'
import { userApi } from './user'

const NOW = new Date('2026-11-11T09:00:00Z')

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'ar',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: '2027-06-01',
  minutesPerDay: 20,
}

async function setup(): Promise<{ ctx: ServiceContext; api: ReturnType<typeof userApi> }> {
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW })
  return { ctx, api: userApi(ctx) }
}

async function count(ctx: ServiceContext, table: 'users' | 'profiles' | 'goals'): Promise<number> {
  const { rows } = await ctx.db.$client.query<{ n: number }>(`select count(*)::int as n from ${table}`)
  return rows[0]?.n ?? -1
}

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await p.then(() => null, (e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected ApiError, got ${String(error)}`)
  return error
}

describe('userApi', () => {
  it('getAppState before onboarding has user null and seed subject with levels A1..C2', async () => {
    const { ctx, api } = await setup()
    const state = await api.getAppState()
    expect(state.user).toBeNull()
    expect(state.goal).toBeNull()
    expect(state.subject).toEqual({
      graphId: (await ctx.graph()).graphId,
      subject: 'turkish',
      targetLanguage: 'tr',
      levels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
      kind: 'language',
    })
  })

  it('completeOnboarding creates user, profile and goal; getAppState returns them', async () => {
    const { ctx, api } = await setup()
    const returned = await api.completeOnboarding(onboarding)
    const state = await api.getAppState()
    expect(returned).toEqual(state)
    expect(state.user).toMatchObject({
      displayName: 'Mahmoud',
      uiLocale: 'ar',
      explanationLocale: 'ar',
      timeZone: 'Europe/Istanbul',
      desiredRetention: 0.9,
    })
    expect(state.goal).toEqual({ targetLevel: 'A2', deadline: '2027-06-01', minutesPerDay: 20 })

    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    expect(await getProfile(ctx.db, user.id)).toEqual({
      userId: user.id,
      knownLanguages: [],
      context: {},
      languagePrefs: { mode: 'follow_ui' },
    })
    const [goal] = await listGoals(ctx.db, user.id)
    expect(goal?.graphId).toBe((await ctx.graph()).graphId)
    // End of 2027-06-01 in Istanbul (UTC+3) is 20:59:59.999Z.
    expect(goal?.deadline?.toISOString()).toBe('2027-06-01T20:59:59.999Z')
  })

  it('completeOnboarding twice throws already_onboarded and keeps one user', async () => {
    const { ctx, api } = await setup()
    await api.completeOnboarding(onboarding)
    const error = await rejection(api.completeOnboarding({ ...onboarding, displayName: 'Other' }))
    expect(error.code).toBe('already_onboarded')
    expect(await count(ctx, 'users')).toBe(1)
    expect(await count(ctx, 'goals')).toBe(1)
  })

  it("completeOnboarding with targetLevel 'Z9' throws invalid_input and writes nothing", async () => {
    const { ctx, api } = await setup()
    const error = await rejection(api.completeOnboarding({ ...onboarding, targetLevel: 'Z9' }))
    expect(error.code).toBe('invalid_input')
    expect(await count(ctx, 'users')).toBe(0)
    expect(await count(ctx, 'profiles')).toBe(0)
    expect(await count(ctx, 'goals')).toBe(0)
  })

  it('completeOnboarding without a deadline stores none', async () => {
    const { api } = await setup()
    const state = await api.completeOnboarding({ ...onboarding, deadline: null })
    expect(state.goal?.deadline).toBeNull()
  })

  it('setLocale both sets ui and explanation to ar', async () => {
    const { api } = await setup()
    await api.completeOnboarding({ ...onboarding, locale: 'en' })
    const user = await api.setLocale({ locale: 'ar', scope: 'both' })
    expect(user).toMatchObject({ uiLocale: 'ar', explanationLocale: 'ar' })
    expect((await api.getAppState()).user).toEqual(user)
  })

  it('setLocale ui only leaves explanation unchanged', async () => {
    const { ctx, api } = await setup()
    await api.completeOnboarding({ ...onboarding, locale: 'en' })
    const user = await api.setLocale({ locale: 'ar', scope: 'ui' })
    expect(user).toMatchObject({ uiLocale: 'ar', explanationLocale: 'en' })
    expect((await getProfile(ctx.db, user.id))?.languagePrefs).toEqual({ mode: 'separate' })
  })

  it('setLocale before onboarding throws no_user', async () => {
    const { api } = await setup()
    expect((await rejection(api.setLocale({ locale: 'ar', scope: 'both' }))).code).toBe('no_user')
  })

  it('updateSettings desiredRetention 0.85 persists', async () => {
    const { api } = await setup()
    await api.completeOnboarding(onboarding)
    const user = await api.updateSettings({ desiredRetention: 0.85 })
    expect(user.desiredRetention).toBeCloseTo(0.85)
    expect(user.displayName).toBe('Mahmoud')
    expect((await api.getAppState()).user?.desiredRetention).toBeCloseTo(0.85)
  })

  it('updateSettings persists voice autoplay and rate', async () => {
    const { ctx, api } = await setup()
    await api.completeOnboarding(onboarding)
    await api.updateSettings({ voiceAutoplay: false, voiceRate: 0.75 })
    const row = await getFirstUser(ctx.db)
    expect(row?.voiceAutoplay).toBe(false)
    expect(row?.voiceRate).toBe(0.75)
  })

  it('the week start follows the interface language until set; null goes back to following it', async () => {
    const { api } = await setup()
    await api.completeOnboarding({ ...onboarding, locale: 'ar' })
    expect((await api.getAppState()).user).toMatchObject({ weekStart: 'sat', weekStartSetting: null })
    expect(await api.updateSettings({ weekStart: 'sun' })).toMatchObject({ weekStart: 'sun', weekStartSetting: 'sun' })
    expect((await api.getAppState()).user).toMatchObject({ weekStart: 'sun', weekStartSetting: 'sun' })
    expect(await api.updateSettings({ weekStart: null })).toMatchObject({ weekStart: 'sat', weekStartSetting: null })
    await api.setLocale({ locale: 'en', scope: 'both' })
    expect((await api.getAppState()).user).toMatchObject({ weekStart: 'mon', weekStartSetting: null })
  })

  it('blank breaks are off until turned on, and the choice is kept', async () => {
    const { api } = await setup()
    await api.completeOnboarding(onboarding)
    expect((await api.getAppState()).user?.blankBreaks).toBe(false)
    expect(await api.updateSettings({ blankBreaks: true })).toMatchObject({ blankBreaks: true })
    expect((await api.getAppState()).user?.blankBreaks).toBe(true)
    expect(await api.updateSettings({ weekStart: 'sun' })).toMatchObject({ blankBreaks: true })
  })
})
