import { randomUUID } from 'node:crypto'
import { type EvidenceSource, type GraphNode, localDayKey, normalizeTr } from '@allemni/core'
import {
  addNote, addSummary, addTalkTurn, type ChunkMeta, createCardsForNode, createSource, getFirstUser, insertChunks, type LibraryKind, putDoc,
  recordEvidence, savePlanSetup, saveWeekly, setSourceStatus, type SourceNote,
} from '@allemni/db'
import { cardFaces, createApi, recordMistakeWithCard, type ServiceContext } from './services'
import { matchJourney } from './services/journey'
import { isoWeek } from './services/weekly'

const DAY_MS = 86_400_000
const TIME_ZONE = 'Europe/Istanbul'
const MASTERED = 18
const LEARNING = 2
const DUE_TODAY = 22
/** The oldest mastery evidence is this many days back; every mastered topic was seen on two days. */
const HISTORY_DAYS = 12

const TALK: { role: 'tutor' | 'learner'; text: string }[] = [
  { role: 'tutor', text: 'Merhaba! Ne içmek istersin?' },
  { role: 'learner', text: 'Bir çay istiyorum, lütfen.' },
  { role: 'tutor', text: 'Tabii. Şekerli mi, şekersiz mi?' },
  { role: 'learner', text: 'Şekersiz, lütfen.' },
  { role: 'tutor', text: 'Harika, çayın geliyor!' },
]

/** The Library the shots photograph: one of each kind the learner adds, plus installed Tatoeba sentences. */
const LIBRARY: {
  kind: LibraryKind
  title: string
  uri: string | null
  /** True for the free sources, shared by every Turkish plan. */
  shared?: boolean
  license?: string
  note?: SourceNote
  chunks: { text: string; meta: ChunkMeta }[]
}[] = [
  {
    kind: 'file',
    title: 'Ev notları',
    uri: '/Users/demo/Documents/ev-notlari.md',
    chunks: [
      { text: 'Evde kimse yok. Evler büyük.', meta: {} },
      { text: "İstanbul'da yaşıyorum. Evim Kadıköy'de.", meta: {} },
      { text: 'Bu akşam evde ne yapıyorsun?', meta: {} },
    ],
  },
  {
    kind: 'youtube',
    title: 'https://www.youtube.com/@EasyTurkish/videos',
    uri: 'https://www.youtube.com/@EasyTurkish/videos',
    note: { listed: 15, withCaptions: 12 },
    // Cues as yt-dlp's captions give them; the video ids are placeholders, never fetched by the seed.
    chunks: [
      { text: 'Merhaba, hoş geldiniz.', meta: { videoId: 'demoClip001', title: 'Easy Turkish 12', startMs: 1_000, endMs: 3_500, auto: false } },
      { text: 'Evde kimse yok.', meta: { videoId: 'demoClip001', title: 'Easy Turkish 12', startMs: 20_000, endMs: 22_500, auto: false } },
      { text: 'Akşam evde ne yapıyorsun?', meta: { videoId: 'demoClip002', title: 'Easy Turkish 14', startMs: 41_200, endMs: 43_100, auto: false } },
      // The demo lesson's first two examples (Buyurun, Lütfen tekrar edin), so its shot shows clips.
      { text: 'Buyurun, çayınız.', meta: { videoId: 'demoClip002', title: 'Easy Turkish 14', startMs: 63_400, endMs: 65_200, auto: false } },
      { text: 'Lütfen tekrar edin, anlamadım.', meta: { videoId: 'demoClip003', title: 'Easy Turkish 21', startMs: 8_300, endMs: 10_900, auto: true } },
    ],
  },
  {
    kind: 'tatoeba',
    title: 'Tatoeba',
    uri: 'https://downloads.tatoeba.org/exports/per_language/tur/',
    shared: true,
    license: 'CC BY 2.0 FR',
    // No audio, so a screenshot never asks Tatoeba for a recording.
    chunks: [
      { text: 'Evde kimse yok.', meta: { tatoebaId: 2_045_131, translations: { en: 'There is nobody at home.', ar: 'لا أحد في البيت.' }, audio: false, audioId: null } },
      { text: 'Bir çay, lütfen.', meta: { tatoebaId: 3_116_402, translations: { en: 'A tea, please.', ar: 'شاي من فضلك.' }, audio: false, audioId: null } },
      { text: 'Kimse beni anlamıyor.', meta: { tatoebaId: 1_987_334, translations: { en: 'Nobody understands me.' }, audio: false, audioId: null } },
      { text: 'Buyurun, oturun.', meta: { tatoebaId: 4_512_087, translations: { en: 'Please, have a seat.', ar: 'تفضّل، اجلس.' }, audio: false, audioId: null } },
      { text: 'Buyurun, ne istersiniz?', meta: { tatoebaId: 4_512_093, translations: { en: 'Go ahead, what would you like?' }, audio: false, audioId: null } },
    ],
  },
]

/** What the Mac's consolidation writes for the summaries seeded below, in the learner's Arabic. */
const RECENT_DOC = [
  'آخر 7 أيام',
  'الجلسات: 1، المحادثات: 1',
  'ما تمرّنت عليه: لاحقة الملكية ×1; المكان بـ de ×1; طلب مشروب في مقهى ×1',
  'أخطاء متكررة: Benim ev → Benim evim ×1',
  'التركيز التالي: لاحقة الملكية',
].join('\n')

/** Development only: ALLEMNI_DEMO_SEED=1 fills an empty data dir with the demo learner. */
export function demoSeedEnabled(isPackaged: boolean, env: NodeJS.ProcessEnv): boolean {
  return !isPackaged && env['ALLEMNI_DEMO_SEED'] === '1'
}

/**
 * The learner the screenshot harness photographs: mid-A1 Turkish, Arabic explanations, English UI.
 * Seeds only a data dir without a learner, so a second launch on the same dir changes nothing.
 */
export async function seedDemo(ctx: ServiceContext): Promise<{ seeded: boolean }> {
  if (await getFirstUser(ctx.db)) return { seeded: false }
  const api = createApi(ctx)
  const now = ctx.clock()
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS)
  const day = (at: Date) => localDayKey(at, TIME_ZONE)

  const state = await api.completeOnboarding({
    displayName: 'Mahmoud', locale: 'en', timeZone: TIME_ZONE, targetLevel: 'A2', deadline: null, minutesPerDay: 20,
  })
  if (!state.user) throw new Error('Onboarding created no learner')
  const userId = state.user.id
  await api.setLocale({ locale: 'ar', scope: 'explanation' })
  await api.updateSettings({ voiceAutoplay: true })

  const { graph } = await ctx.graph()
  const a1 = graph.nodes.filter((n) => n.level === 'A1')
  const mastered = a1.slice(0, MASTERED)
  const masteredIds = new Set(mastered.map((n) => n.id))
  const learning = a1.filter((n) => !masteredIds.has(n.id) && n.prerequisites.every((p) => masteredIds.has(p))).slice(0, LEARNING)

  const evidence = (node: GraphNode, at: Date, correct: boolean, source: EvidenceSource) =>
    recordEvidence(ctx.db, { id: randomUUID(), userId, nodeId: node.id, source, correct, checked: true, sessionDay: day(at), at })

  for (const [i, node] of mastered.entries()) {
    const first = ago(HISTORY_DAYS - Math.floor((i * (HISTORY_DAYS - 3)) / (MASTERED - 1)))
    const second = new Date(first.getTime() + 2 * DAY_MS)
    // A skill is mastered only by a task done in real life.
    const source = node.knowledgeType === 'skill' ? 'task' : 'review'
    await evidence(node, first, true, source)
    await evidence(node, second, true, source)
    await createCardsForNode(ctx.db, { userId, nodeId: node.id, faces: cardFaces(node), now: first })
  }
  for (const node of learning) {
    await evidence(node, ago(1), true, 'exercise')
    await evidence(node, ago(1), false, 'exercise')
    await createCardsForNode(ctx.db, { userId, nodeId: node.id, faces: cardFaces(node), now: ago(1) })
  }

  const [slipped] = learning
  const [face] = slipped ? cardFaces(slipped) : []
  if (slipped && face) {
    await recordMistakeWithCard(ctx, userId, {
      id: randomUUID(), nodeId: slipped.id, kind: 'missing', utterance: 'Benim ev güzel.', correction: 'Benim evim güzel.', source: 'exercise', at: ago(1),
    }, face)
  }
  await dueToday(ctx, userId, [...learning, ...mastered].map((n) => n.id), now)

  const threadId = randomUUID()
  for (const turn of TALK) await addTalkTurn(ctx.db, { userId, threadId, role: turn.role, text: turn.text, now: ago(2) })
  await addSummary(ctx.db, {
    userId, kind: 'talk', sessionDay: day(ago(2)), now: ago(2),
    summary: { practiced: ['طلب مشروب في مقهى'], mistakes: [], nextFocus: 'السؤال بـ mi' },
  })
  await addSummary(ctx.db, {
    userId, kind: 'session', sessionDay: day(ago(1)), now: ago(1),
    summary: { practiced: ['لاحقة الملكية', 'المكان بـ de'], mistakes: ['Benim ev → Benim evim'], nextFocus: 'لاحقة الملكية' },
  })
  await addNote(ctx.db, { userId, text: 'يفضّل أمثلة من الحياة اليومية في إسطنبول.', source: 'demo', now: ago(3) })
  await saveWeekly(ctx.db, {
    userId,
    week: isoWeek(day(now)),
    payload: {
      summary: 'أسبوع ثابت: أتقنت 18 موضوعًا من A1 وراجعت بطاقاتك كل يوم تقريبًا. انتبه إلى لاحقة الملكية، ففيها غلطة واحدة.',
      lang: 'ar',
      suggestions: [{ id: 'minutes-25', kind: 'minutes', minutesPerDay: 25, reason: 'خمس دقائق إضافية تُبقيك على الطريق إلى A2.' }],
    },
  })
  await seedLibrary(ctx, userId, state.activePlanId, now)
  // Lessons and the roadmap show clips matched from the seeded captions, as an earlier setup would have left them.
  if (state.activePlanId) await matchJourney(ctx, state.activePlanId)
  // Mid-setup, so Today's shot shows the setup card; main never runs the demo learner's setup.
  if (state.activePlanId) {
    await savePlanSetup(ctx.db, state.activePlanId, [
      { id: 'ytdlp', status: 'done' },
      { id: 'channels', status: 'running', done: 2, total: 4 },
      { id: 'tatoeba', status: 'done' },
      { id: 'match', status: 'pending' },
    ], now)
  }
  return { seeded: true }
}

async function seedLibrary(ctx: ServiceContext, userId: string, goalId: string | null, now: Date): Promise<void> {
  for (const [i, source] of LIBRARY.entries()) {
    const row = await createSource(ctx.db, {
      userId, goalId: source.shared ? null : goalId, kind: source.kind, title: source.title, uri: source.uri, language: 'tr',
      license: source.license ?? null, note: source.note ?? null,
    })
    // Newest first in the table, so the first listed here is the newest.
    await ctx.db.$client.query('update library_sources set created_at = $2 where id = $1', [row.id, new Date(now.getTime() - (i + 1) * 60_000)])
    await insertChunks(ctx.db, row.id, source.chunks.map((c, ord) => ({ ord, text: c.text, norm: normalizeTr(c.text), meta: c.meta })))
    await setSourceStatus(ctx.db, row.id, { status: 'ready', items: source.chunks.length, note: source.note ?? null })
  }
  if (goalId) await putDoc(ctx.db, { userId, scope: goalId, kind: 'recent', body: RECENT_DOC, now })
}

/**
 * Turns every card into a reviewed one and makes exactly DUE_TODAY of them due now, in `order` of their
 * nodes; the rest fall due from tomorrow on.
 */
async function dueToday(ctx: ServiceContext, userId: string, order: string[], now: Date): Promise<void> {
  await ctx.db.$client.query(
    `with ranked as (
       select id, row_number() over (order by array_position($2::text[], node_id), id) as n from cards where user_id = $1
     )
     update cards c set fsrs = c.fsrs || jsonb_build_object(
       'state', 'review', 'reps', 2, 'stability', 4, 'difficulty', 5, 'lastReview', $4::text,
       'due', case when r.n <= $3 then $5::text else to_char(($5::timestamptz + interval '1 day' + (r.n - $3) * interval '4 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
     )
     from ranked r where c.id = r.id`,
    [userId, order, DUE_TODAY, new Date(now.getTime() - 4 * DAY_MS).toISOString(), new Date(now.getTime() - 60_000).toISOString()],
  )
}
