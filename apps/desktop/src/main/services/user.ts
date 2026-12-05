import { ApiError, type AppStateDTO, type GoalDTO, type AllemniApi, type UserDTO } from '@allemni/contract'
import { defaultWeekStart, LOCALES, type Locale, localDayKey } from '@allemni/core'
import { createGoal, createUser, type Db, getActiveGoal, type GoalRow, getFirstUser, getProfile, setActiveGoal, updateUser, upsertProfile, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { listPlans } from './plans'

type UserApi = Pick<AllemniApi, 'getAppState' | 'completeOnboarding' | 'setLocale' | 'updateSettings'>
type LanguageMode = 'follow_ui' | 'separate'

export async function requireUser(ctx: ServiceContext): Promise<UserRow> {
  const user = await getFirstUser(ctx.db)
  if (!user) throw new ApiError('no_user', 'Onboarding has not been completed')
  return user
}

export function userApi(ctx: ServiceContext): UserApi {
  async function setLanguageMode(userId: string, mode: LanguageMode): Promise<void> {
    const profile = await getProfile(ctx.db, userId)
    if (!profile) throw new ApiError('internal', `Profile missing for user ${userId}`)
    await upsertProfile(ctx.db, { ...profile, languagePrefs: { ...asRecord(profile.languagePrefs), mode } })
  }

  async function getAppState(): Promise<AppStateDTO> {
    const user = await getFirstUser(ctx.db)
    const goal = user ? await getActiveGoal(ctx.db, user.id) : null
    // The active plan's graph; the bundled course before the first plan.
    const { graphId, graph } = goal ? await ctx.graphOf(goal) : await ctx.seed()
    return {
      user: user ? toUserDTO(user) : null,
      goal: user && goal ? toGoalDTO(goal, user.timeZone) : null,
      subject: { graphId, subject: graph.subject, targetLanguage: graph.targetLanguage, levels: graph.levels, kind: goal?.kind ?? 'language' },
      plans: user ? await listPlans(ctx, user) : [],
      activePlanId: goal?.id ?? null,
    }
  }

  return {
    getAppState,

    // The first plan is always the bundled course: AI is set up only after onboarding.
    async completeOnboarding(i) {
      const { graphId, graph } = await ctx.seed()
      if (!graph.levels.includes(i.targetLevel)) {
        throw new ApiError('invalid_input', `Unknown level ${i.targetLevel}`, [`targetLevel: not one of ${graph.levels.join(', ')}`])
      }
      await ctx.db.transaction(async (tx) => {
        // The repos only issue queries, which a transaction supports; it lacks just the PGlite handle.
        const db = tx as unknown as Db
        if (await getFirstUser(db)) throw new ApiError('already_onboarded', 'A learner already exists')
        const user = await createUser(db, {
          displayName: i.displayName, uiLocale: i.locale, explanationLocale: i.locale, timeZone: i.timeZone,
        })
        await upsertProfile(db, { userId: user.id, knownLanguages: [], context: {}, languagePrefs: { mode: 'follow_ui' } })
        const goal = await createGoal(db, {
          userId: user.id,
          graphId,
          targetLevel: i.targetLevel,
          deadline: i.deadline === null ? null : endOfLocalDay(i.deadline, i.timeZone),
          minutesPerDay: i.minutesPerDay,
        })
        // The first plan; placement, if the learner takes it, runs against it next.
        await setActiveGoal(db, user.id, goal.id)
      })
      return getAppState()
    },

    async setLocale(i) {
      const user = await requireUser(ctx)
      const scope = i.scope ?? 'both'
      const patch = {
        both: { uiLocale: i.locale, explanationLocale: i.locale },
        ui: { uiLocale: i.locale },
        explanation: { explanationLocale: i.locale },
      }[scope]
      const updated = await updateUser(ctx.db, user.id, patch)
      await setLanguageMode(user.id, scope === 'both' ? 'follow_ui' : 'separate')
      return toUserDTO(updated)
    },

    async updateSettings(i) {
      const user = await requireUser(ctx)
      const { displayName, timeZone, desiredRetention, voiceAutoplay, voiceRate, weekStart, blankBreaks } = i
      const patch = { displayName, timeZone, desiredRetention, voiceAutoplay, voiceRate, weekStart, blankBreaks }
      // Drizzle leaves out undefined keys, so only the given settings change.
      return toUserDTO(await updateUser(ctx.db, user.id, patch))
    },
  }
}

function toUserDTO(u: UserRow): UserDTO {
  const uiLocale = toLocale(u.uiLocale)
  return {
    id: u.id,
    displayName: u.displayName,
    uiLocale,
    explanationLocale: toLocale(u.explanationLocale),
    timeZone: u.timeZone,
    desiredRetention: u.desiredRetention,
    weekStart: u.weekStart ?? defaultWeekStart(uiLocale),
    weekStartSetting: u.weekStart,
    blankBreaks: u.blankBreaks,
  }
}

function toGoalDTO(g: GoalRow, timeZone: string): GoalDTO {
  return {
    targetLevel: g.targetLevel,
    deadline: g.deadline ? localDayKey(g.deadline, timeZone) : null,
    minutesPerDay: g.minutesPerDay,
  }
}

function toLocale(value: string): Locale {
  const locale = LOCALES.find((l) => l === value)
  if (!locale) throw new ApiError('internal', `Stored locale ${value} is not supported`)
  return locale
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? { ...value } : {}
}

/** The last millisecond of calendar day `day` (YYYY-MM-DD) in `timeZone`. */
export function endOfLocalDay(day: string, timeZone: string): Date {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  const nextMidnightAsUtc = Date.UTC(y, m - 1, d + 1)
  // Two passes settle the offset when the day boundary sits near a DST change.
  let instant = nextMidnightAsUtc - offsetMs(new Date(nextMidnightAsUtc), timeZone)
  instant = nextMidnightAsUtc - offsetMs(new Date(instant), timeZone)
  return new Date(instant - 1)
}

/** How far the wall clock in `timeZone` is ahead of UTC at `at`. */
function offsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value)
  const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'))
  return wall - (at.getTime() - at.getMilliseconds())
}
