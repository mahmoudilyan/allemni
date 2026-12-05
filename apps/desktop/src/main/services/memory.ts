import { ApiError, type MemoryHitDTO, type NoteDTO, type AllemniApi } from '@allemni/contract'
import { buildLearnerContext, validateNote } from '@allemni/ai'
import { AHMET, type GraphNode, type Locale, LOCALES, localDayKey, normalizeTr } from '@allemni/core'
import {
  addSummary,
  archiveNote,
  getActiveGoal,
  getDocs,
  getProfile,
  type GoalRow,
  listGoals,
  listAssumed,
  listEvidence,
  listMistakes,
  listNotes,
  recentMistakeNodeIds,
  recentSummaries,
  recentTalkTurns,
  type SessionSummary,
  updateNote,
  type NoteRow,
  type UserRow,
} from '@allemni/db'
import type { Pregen } from '../ai/pregen'
import { consolidate, planDetails } from './consolidate'
import type { ServiceContext } from './context'
import { snapshot } from './learning'
import { findPassages } from './library'
import { toLocale } from './practice'
import { requireUser } from './user'

type MemoryApi = Pick<AllemniApi, 'listNotes' | 'updateNote' | 'archiveNote' | 'getTutorContextPreview' | 'completeSession' | 'getMemory' | 'searchMemory'>

const DAY_MS = 86_400_000
const RECENT_WINDOW_MS = 14 * DAY_MS
const MAX_SUMMARIES = 5
const MAX_MISTAKES = 10
const MAX_WEAK_NODES = 10
const MAX_VOCABULARY = 200
/** Per summary list; the summary schema the tutor's summaries follow allows 5. */
const SUMMARY_ITEMS = 5
const MAX_DAY_MISTAKES = 100
const MAX_PASSAGES = 3
/** Memory search reads this many of the newest summaries and talk turns; the data is small, so there is no index. */
const SEARCH_SCAN = 1_000
const MAX_MEMORY_HITS = 20

export function titleOf(node: GraphNode | undefined, locale: Locale): string {
  return node?.title[locale] ?? node?.title.en ?? node?.id ?? ''
}

export function mistakeLine(m: { utterance: string; correction: string }): string {
  return `"${m.utterance}" should be "${m.correction}"`
}

/** A note must pass the rules in every supported locale: the learner and the tutor may write in either. */
export function checkNote(text: string): ReturnType<typeof validateNote> {
  let checked: ReturnType<typeof validateNote> = { ok: false, reason: 'empty' }
  for (const locale of LOCALES) {
    checked = validateNote(text, locale)
    if (!checked.ok) return checked
  }
  return checked
}

/**
 * The exact learner-context block the tutor receives. Summaries and documents are the active plan's;
 * notes are the profile layer and stay global. Each `focus` query adds the library passages it finds.
 */
export async function learnerContext(ctx: ServiceContext, user: UserRow, opts: { focus?: string[] } = {}): Promise<string> {
  const now = ctx.clock()
  const since = new Date(now.getTime() - RECENT_WINDOW_MS)
  const locale = toLocale(user.explanationLocale)
  const snap = await snapshot(ctx, user, now)
  const { graph, goal, state } = snap
  const [profile, notes, summaries, mistakes, weakIds, assumed, docs, passages] = await Promise.all([
    getProfile(ctx.db, user.id),
    listNotes(ctx.db, user.id, 'active'),
    recentSummaries(ctx.db, user.id, MAX_SUMMARIES, { goalId: goal.id }),
    listMistakes(ctx.db, user.id, { since, limit: MAX_MISTAKES }),
    // Mistakes belong to the learner; only those on the active plan's topics are this Guru's business.
    recentMistakeNodeIds(ctx.db, user.id, since, MAX_WEAK_NODES, graph.nodes.map((n) => n.id)),
    listAssumed(ctx.db, user.id),
    getDocs(ctx.db, user.id, [goal.id]),
    Promise.all((opts.focus ?? []).map((q) => findPassages(ctx, user, q, MAX_PASSAGES))),
  ])
  const library = [...new Map(passages.flat().map((p) => [p.text, { source: p.sourceTitle, text: p.text }])).values()]
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const known = new Set([...state.mastered, ...state.learning, ...assumed])
  return buildLearnerContext({
    profile: { displayName: user.displayName, knownLanguages: profile?.knownLanguages ?? [], context: stringEntries(profile?.context) },
    goal: {
      subject: graph.subject,
      targetLevel: goal.targetLevel,
      deadline: goal.deadline ? localDayKey(goal.deadline, user.timeZone) : null,
      minutesPerDay: goal.minutesPerDay,
      // English, like the rest of the tutor's data.
      ...planDetails(goal, 'en'),
    },
    notes: notes.map((n) => ({ text: n.text, at: n.createdAt })),
    summaries: summaries.filter((s) => !isEmptySummary(s.summary)).map((s) => ({ kind: s.kind, day: s.sessionDay, summary: s.summary })),
    weakNodes: weakIds.map((id) => ({ id, title: titleOf(nodes.get(id), locale) })),
    recentMistakes: mistakes.filter((m) => nodes.has(m.nodeId)).map(({ utterance, correction }) => ({ utterance, correction })),
    vocabulary: graph.nodes.filter((n) => known.has(n.id)).flatMap((n) => n.items.map((t) => t.target)).slice(0, MAX_VOCABULARY),
    plan: docs.find((d) => d.kind === 'scope')?.body ?? null,
    recent: docs.find((d) => d.kind === 'recent')?.body ?? null,
    library: library.slice(0, MAX_PASSAGES),
  })
}

const EMPTY_SUMMARY: SessionSummary = { practiced: [], mistakes: [], nextFocus: '' }

/** A completed session with nothing to say (new topics only): it marks the day done but tells the tutor nothing. */
export function isEmptySummary(s: SessionSummary): boolean {
  return s.practiced.length === 0 && s.mistakes.length === 0 && s.nextFocus === ''
}

/** Notes, the context preview, and the session summary that completing a session writes. */
export function memoryApi(ctx: ServiceContext, pregen: Pregen): MemoryApi {
  const completed = new Map<string, Promise<{ summarized: boolean }>>()

  /** Deterministic: what today's evidence and mistakes show, with no AI involved. */
  async function summarizeToday(user: UserRow): Promise<{ summarized: boolean }> {
    const now = ctx.clock()
    const day = localDayKey(now, user.timeZone)
    const locale = toLocale(user.explanationLocale)
    const { graph } = await ctx.graph()
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
    // Evidence and mistakes belong to the learner; the day's summary is the active plan's, so only its topics count.
    const evidence = (await listEvidence(ctx.db, user.id)).filter((e) => e.sessionDay === day && nodes.has(e.nodeId))
    const mistakes = (await listMistakes(ctx.db, user.id, { since: new Date(now.getTime() - DAY_MS), limit: MAX_DAY_MISTAKES }))
      .filter((m) => localDayKey(m.at, user.timeZone) === day && nodes.has(m.nodeId))
    const goal = await getActiveGoal(ctx.db, user.id)
    if (evidence.length === 0 && mistakes.length === 0) {
      // Nothing to summarize, but the session was completed: an empty summary records it, which Today's "Done today" reads.
      if (goal) await addSummary(ctx.db, { userId: user.id, goalId: goal.id, kind: 'session', sessionDay: day, summary: EMPTY_SUMMARY, now })
      return { summarized: false }
    }

    const practiced = [...new Set(evidence.map((e) => e.nodeId))].map((id) => titleOf(nodes.get(id), locale))
    const focus = mistakes[0]?.nodeId ?? evidence.find((e) => !e.correct)?.nodeId
    await addSummary(ctx.db, {
      userId: user.id,
      goalId: goal?.id ?? null,
      kind: 'session',
      sessionDay: day,
      summary: {
        practiced: practiced.slice(0, SUMMARY_ITEMS),
        mistakes: mistakes.slice(0, SUMMARY_ITEMS).map(mistakeLine),
        nextFocus: focus ? titleOf(nodes.get(focus), locale) : '',
      },
      now,
    })
    return { summarized: true }
  }

  /** The active plan when it is this Guru's, else the Guru's newest unarchived plan; a plan with no Guru is Ahmet's. */
  async function planOfGuru(user: UserRow, active: GoalRow | null, guruId: string): Promise<GoalRow | null> {
    const ahmet = (await ctx.presets())[AHMET]
    const isGurus = (g: GoalRow) => (g.guruId ?? ahmet) === guruId
    if (active && isGurus(active)) return active
    // listGoals is in the learner's order; the newest is by creation, whatever that order is.
    const mine = (await listGoals(ctx.db, user.id)).filter(isGurus)
    return mine.reduce<GoalRow | null>((newest, g) => (newest === null || g.createdAt > newest.createdAt ? g : newest), null)
  }

  return {
    async listNotes() {
      const user = await requireUser(ctx)
      return (await listNotes(ctx.db, user.id, 'active')).map(toNoteDTO)
    },

    async updateNote(i) {
      const user = await requireUser(ctx)
      const checked = checkNote(i.text)
      if (!checked.ok) throw new ApiError('invalid_input', `The note was not saved: ${checked.reason}`, [`text: ${checked.reason}`])
      const row = await updateNote(ctx.db, user.id, i.id, checked.text)
      if (!row) throw new ApiError('not_found', `Note ${i.id} not found`)
      return toNoteDTO(row)
    },

    async archiveNote(i) {
      const user = await requireUser(ctx)
      if (!(await archiveNote(ctx.db, user.id, i.id))) throw new ApiError('not_found', `Note ${i.id} not found`)
      return { archived: true }
    },

    async getTutorContextPreview() {
      return learnerContext(ctx, await requireUser(ctx))
    },

    async completeSession(i) {
      const known = completed.get(i.sessionId)
      if (known) return known
      const pending = requireUser(ctx)
        .then(async (user) => {
          const result = await summarizeToday(user)
          await consolidate(ctx, user)
          return result
        })
        .finally(() => pregen.kick())
      completed.set(i.sessionId, pending)
      try {
        return await pending
      } catch (error) {
        completed.delete(i.sessionId)
        throw error
      }
    },

    async getMemory(i) {
      const user = await requireUser(ctx)
      const active = await getActiveGoal(ctx.db, user.id)
      const goal = i?.guruId ? await planOfGuru(user, active, i.guruId) : active
      const [docs, notes] = await Promise.all([
        getDocs(ctx.db, user.id, goal ? ['global', goal.id] : ['global']),
        listNotes(ctx.db, user.id, 'active'),
      ])
      const body = (scope: string | undefined, kind: string) => docs.find((d) => d.scope === scope && d.kind === kind)?.body ?? null
      return { recent: body(goal?.id, 'recent'), scope: body(goal?.id, 'scope'), preferences: body('global', 'preferences'), notes: notes.map(toNoteDTO) }
    },

    async searchMemory(i) {
      const user = await requireUser(ctx)
      const query = normalizeTr(i.query)
      if (query === '') return []
      const [notes, summaries, turns] = await Promise.all([
        listNotes(ctx.db, user.id, 'active'),
        recentSummaries(ctx.db, user.id, SEARCH_SCAN),
        recentTalkTurns(ctx.db, user.id, SEARCH_SCAN),
      ])
      const all: { kind: MemoryHitDTO['kind']; text: string; at: Date }[] = [
        ...notes.map((n) => ({ kind: 'note' as const, text: n.text, at: n.createdAt })),
        ...summaries.map((s) => ({ kind: 'summary' as const, text: summaryText(s.summary), at: s.at })),
        ...turns.map((t) => ({ kind: 'talk' as const, text: t.text, at: t.at })),
      ]
      return all
        .filter((h) => normalizeTr(h.text).includes(query))
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, MAX_MEMORY_HITS)
        .map((h) => ({ kind: h.kind, text: h.text, at: h.at.toISOString() }))
    },
  }
}

function summaryText(s: SessionSummary): string {
  return [...s.practiced, ...s.mistakes, s.nextFocus].filter((x) => x !== '').join('; ')
}

function toNoteDTO(n: NoteRow): NoteDTO {
  return { id: n.id, text: n.text, source: n.source, createdAt: n.createdAt.toISOString() }
}

function stringEntries(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'))
}
