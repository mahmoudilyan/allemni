import type { Locale } from '@allemni/core'
import { getActiveGoal, type GoalRow, putDoc, recentSummaries, type SummaryRow, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { listPlans } from './plans'
import { toLocale } from './practice'

const DAY_MS = 86_400_000
const RECENT_DAYS = 7
/** More than a week of sessions and talks can hold. */
const RECENT_SCAN = 200
const RECENT_CAP = 1200
const TOP_MISTAKES = 3
const TOP_TOPICS = 8

const LABELS = {
  en: {
    recent: (days: number) => `Last ${days} days`,
    counts: (sessions: number, talks: number) => `Sessions: ${sessions}, talks: ${talks}`,
    practised: 'Practised',
    mistakes: 'Recurring mistakes',
    nextFocus: 'Next focus',
    language: 'Language',
    targetLevel: 'Target level',
    currentLevel: 'Current level',
    started: 'Started from',
    start: { known: (level: string | null) => `known level ${level ?? ''}`.trim(), test: 'placement test', new: 'the beginning' },
    mastered: (n: number, total: number) => `Mastered: ${n} of ${total}`,
    minutes: (n: number) => `${n} minutes per day`,
    explanations: 'Explanations in',
    nativeLanguage: 'Native language',
    purpose: 'Learning for',
    interests: 'Interests',
    list: ', ',
    purposes: { 'live-there': 'living there', travel: 'travel', work: 'work', exam: 'an exam', family: 'family', heritage: 'heritage', fun: 'fun' },
    interestNames: {
      'daily-life': 'daily life', food: 'food', travel: 'travel', work: 'work', study: 'study', family: 'family', culture: 'culture',
      music: 'music', 'tv-series': 'TV series', football: 'football', tech: 'tech', religion: 'religion',
    },
    voiceSpeed: 'Voice speed',
    autoplay: 'Autoplay',
    on: 'on',
    off: 'off',
    ai: 'AI',
    aiMode: { none: 'off', api_key: 'own API key', claude_code: 'own Claude Code' },
  },
  ar: {
    recent: (days: number) => `آخر ${days} أيام`,
    counts: (sessions: number, talks: number) => `الجلسات: ${sessions}، المحادثات: ${talks}`,
    practised: 'ما تمرّنت عليه',
    mistakes: 'أخطاء متكررة',
    nextFocus: 'التركيز التالي',
    language: 'اللغة',
    targetLevel: 'المستوى المستهدف',
    currentLevel: 'المستوى الحالي',
    started: 'نقطة البداية',
    start: { known: (level: string | null) => `مستوى معروف ${level ?? ''}`.trim(), test: 'اختبار تحديد المستوى', new: 'من الصفر' },
    mastered: (n: number, total: number) => `المتقن: ${n} من ${total}`,
    minutes: (n: number) => `${n} دقيقة يوميًا`,
    explanations: 'لغة الشرح',
    nativeLanguage: 'اللغة الأم',
    purpose: 'سبب التعلّم',
    interests: 'الاهتمامات',
    list: '، ',
    purposes: { 'live-there': 'العيش هناك', travel: 'السفر', work: 'العمل', exam: 'امتحان', family: 'العائلة', heritage: 'لغة الأصل', fun: 'المتعة' },
    interestNames: {
      'daily-life': 'الحياة اليومية', food: 'الطعام', travel: 'السفر', work: 'العمل', study: 'الدراسة', family: 'العائلة', culture: 'الثقافة',
      music: 'الموسيقى', 'tv-series': 'المسلسلات', football: 'كرة القدم', tech: 'التقنية', religion: 'الدين',
    },
    voiceSpeed: 'سرعة الصوت',
    autoplay: 'التشغيل التلقائي',
    on: 'مفعّل',
    off: 'متوقف',
    ai: 'الذكاء الاصطناعي',
    aiMode: { none: 'متوقف', api_key: 'مفتاح API خاص', claude_code: 'Claude Code على جهازه' },
  },
} satisfies Record<Locale, unknown>

/**
 * Rewrites the learner's memory documents from what is stored, with no AI: `recent` and `scope`
 * for `plan` (the active plan when left out), `preferences` globally. Safe to run any number of times.
 */
export async function consolidate(ctx: ServiceContext, user: UserRow, plan?: GoalRow): Promise<void> {
  const now = ctx.clock()
  const locale = toLocale(user.explanationLocale)
  await putDoc(ctx.db, { userId: user.id, scope: 'global', kind: 'preferences', body: preferencesDoc(user, locale), now })

  const goal = plan ?? (await getActiveGoal(ctx.db, user.id))
  if (!goal) return
  const dto = (await listPlans(ctx, user)).find((p) => p.id === goal.id)
  const since = new Date(now.getTime() - RECENT_DAYS * DAY_MS)
  const summaries = await recentSummaries(ctx.db, user.id, RECENT_SCAN, { goalId: goal.id, since })
  await putDoc(ctx.db, { userId: user.id, scope: goal.id, kind: 'recent', body: recentDoc(summaries, locale), now })
  if (dto) {
    const t = LABELS[locale]
    const start = dto.startMode === 'known' ? t.start.known(dto.startLevel) : t.start[dto.startMode]
    const body = [
      `${t.language}: ${dto.language === null ? (dto.topic ?? dto.name) : languageName(dto.language, locale)}`,
      `${t.targetLevel}: ${dto.targetLevel}`,
      `${t.started}: ${start}`,
      `${t.currentLevel}: ${dto.progress.currentLevel}`,
      t.mastered(dto.progress.mastered, dto.progress.total),
      t.minutes(dto.minutesPerDay),
      ...planDetailLines(dto, locale),
    ].join('\n')
    await putDoc(ctx.db, { userId: user.id, scope: goal.id, kind: 'scope', body, now })
  }
  // A generated plan whose last written rung is 70% mastered gets its next rung written, when AI and the budget allow.
  await ctx.laterRungs.writeIfDue(goal.id)
}

/**
 * The learner's details as stored, named in `locale`: the scope document's lines, and the tutor
 * context's in English. An id from no list (a newer app's) is dropped.
 */
export function planDetails(
  plan: { nativeLanguage: string | null; purpose: string | null; interests: string[] },
  locale: Locale,
): { nativeLanguage: string | null; purpose: string | null; interests: string[] } {
  const t = LABELS[locale]
  return {
    nativeLanguage: plan.nativeLanguage ? languageName(plan.nativeLanguage, locale) : null,
    purpose: plan.purpose ? (labelOf(t.purposes, plan.purpose) ?? null) : null,
    interests: plan.interests.flatMap((i) => labelOf(t.interestNames, i) ?? []),
  }
}

function labelOf(labels: Record<string, string>, id: string): string | undefined {
  return Object.hasOwn(labels, id) ? labels[id] : undefined
}

function planDetailLines(plan: Parameters<typeof planDetails>[0], locale: Locale): string[] {
  const t = LABELS[locale]
  const d = planDetails(plan, locale)
  return [
    ...(d.nativeLanguage ? [`${t.nativeLanguage}: ${d.nativeLanguage}`] : []),
    ...(d.purpose ? [`${t.purpose}: ${d.purpose}`] : []),
    ...(d.interests.length > 0 ? [`${t.interests}: ${d.interests.join(t.list)}`] : []),
  ]
}

/** Newest first in, counted lines out; the most frequent topics and mistakes lead. */
function recentDoc(summaries: SummaryRow[], locale: Locale): string {
  const t = LABELS[locale]
  const counted = (items: string[], top: number) =>
    [...tally(items)].sort((a, b) => b[1] - a[1]).slice(0, top).map(([item, n]) => `${item} ×${n}`).join('; ')
  const topics = counted(summaries.flatMap((s) => s.summary.practiced), TOP_TOPICS)
  const mistakes = counted(summaries.flatMap((s) => s.summary.mistakes), TOP_MISTAKES)
  const nextFocus = summaries.find((s) => s.summary.nextFocus !== '')?.summary.nextFocus
  const lines = [
    t.recent(RECENT_DAYS),
    t.counts(summaries.filter((s) => s.kind === 'session').length, summaries.filter((s) => s.kind === 'talk').length),
    ...(topics ? [`${t.practised}: ${topics}`] : []),
    ...(mistakes ? [`${t.mistakes}: ${mistakes}`] : []),
    ...(nextFocus ? [`${t.nextFocus}: ${nextFocus}`] : []),
  ]
  const body = lines.join('\n')
  return body.length <= RECENT_CAP ? body : `${body.slice(0, RECENT_CAP - 1)}…`
}

function preferencesDoc(user: UserRow, locale: Locale): string {
  const t = LABELS[locale]
  return [
    `${t.explanations}: ${languageName(user.explanationLocale, locale)}`,
    `${t.voiceSpeed}: ${user.voiceRate}×`,
    `${t.autoplay}: ${user.voiceAutoplay ? t.on : t.off}`,
    `${t.ai}: ${t.aiMode[user.aiMode]}`,
  ].join('\n')
}

function tally(items: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1)
  return counts
}

function languageName(code: string, locale: Locale): string {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
}
