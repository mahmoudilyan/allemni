import { MODEL_FOR, type SpendLedger } from '@allemni/ai'
import { localDayKey } from '@allemni/core'
import { type Db, getFirstUser, logAiCall, spentOnDay, type UserRow } from '@allemni/db'

/** Per-day spend in the learner's time zone. Failed calls count: they cost money too. */
export function createLedger(a: { db: Db; clock: () => Date }): SpendLedger {
  async function user(): Promise<UserRow> {
    const row = await getFirstUser(a.db)
    if (!row) throw new Error('AI call before onboarding')
    return row
  }

  return {
    async spentToday() {
      const u = await user()
      return spentOnDay(a.db, u.id, localDayKey(a.clock(), u.timeZone))
    },
    async budgetUsd() {
      return (await user()).dailyBudgetUsd
    },
    async record(task, r) {
      const u = await user()
      const now = a.clock()
      await logAiCall(a.db, {
        userId: u.id,
        task,
        model: r.usage?.model ?? MODEL_FOR[task],
        ok: r.ok,
        error: r.ok ? undefined : r.error,
        inputTokens: r.usage?.inputTokens ?? 0,
        outputTokens: r.usage?.outputTokens ?? 0,
        costUsd: r.usage?.costUsd ?? 0,
        localDay: localDayKey(now, u.timeZone),
        now,
      })
    },
  }
}
