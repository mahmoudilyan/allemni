import { CEFR_LEVELS, CORRECTION_STYLES, GURU_COLORS, GURU_FACE, LOCALES, MAX_TALK_NODES, NODE_ID_PATTERN, PresetSkills, STAGES, WEEK_STARTS } from '@allemni/core'
import { z } from 'zod'
import type { AllemniApi } from './api'
import { AVATAR_FACES, type AvatarFaceId } from './dto'

const TIME_ZONES: ReadonlySet<string> = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC'])

const LocaleSchema = z.enum(LOCALES)
const DisplayName = z.string().trim().min(1).max(60)
const TimeZone = z.string().refine((tz) => TIME_ZONES.has(tz), { message: 'Unknown IANA time zone' })

export const OnboardingInput = z.object({
  displayName: DisplayName,
  locale: LocaleSchema,
  timeZone: TimeZone,
  targetLevel: z.string().min(1).max(8),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  minutesPerDay: z.int().min(5).max(120),
})
export type OnboardingInput = z.infer<typeof OnboardingInput>

export const SetLocaleInput = z.object({
  locale: LocaleSchema,
  scope: z.enum(['both', 'ui', 'explanation']).default('both'),
})
export type SetLocaleInput = z.input<typeof SetLocaleInput>

export const SettingsInput = z
  .object({
    displayName: DisplayName.optional(),
    timeZone: TimeZone.optional(),
    desiredRetention: z.number().min(0.7).max(0.99).optional(),
    voiceAutoplay: z.boolean().optional(),
    voiceRate: z.literal([0.75, 1]).optional(),
    /** Null follows the interface language. */
    weekStart: z.enum(WEEK_STARTS).nullable().optional(),
    /** Blank breaks: short eyes-closed rests between session steps. */
    blankBreaks: z.boolean().optional(),
  })
  .refine((s) => Object.values(s).some((v) => v !== undefined), { message: 'Provide at least one setting' })
export type SettingsInput = z.infer<typeof SettingsInput>

export const SubmitReviewInput = z.object({
  submissionId: z.uuid(),
  cardId: z.uuid(),
  outcome: z.object({
    correct: z.boolean(),
    hintsUsed: z.int().min(0),
    attempts: z.int().min(1),
    responseMs: z.int().min(0).max(600_000).optional(),
  }),
})
export type SubmitReviewInput = z.infer<typeof SubmitReviewInput>

export const CompleteNewNodeInput = z.object({
  nodeId: z.string().regex(NODE_ID_PATTERN),
})
export type CompleteNewNodeInput = z.infer<typeof CompleteNewNodeInput>

export const EmptyInput = z.undefined()

/** The weekdays a plan is on Today: Mon = bit 0 … Sun = bit 6, at least one. */
export const Days = z.int().min(1).max(127)

const NodeId = z.string().regex(NODE_ID_PATTERN)
const NodeIds = z.array(NodeId).min(1).max(8)
const SubmissionId = z.uuid()
const AnswerText = z.string().max(200)
const LearnerText = z.string().trim().max(1000)
const NoteText = z.string().trim().min(1).max(240)
const MAX_ANSWERS = 20

/** Answers keyed by item or question id. */
const Answers = z
  .record(z.string().min(1).max(200), AnswerText)
  .refine((a) => Object.keys(a).length <= MAX_ANSWERS, { message: `At most ${MAX_ANSWERS} answers` })

const DailyBudgetUsd = z.number().min(0.1).max(50).optional()

export const AiConnectionInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('none'), dailyBudgetUsd: DailyBudgetUsd }),
  z.object({ mode: z.literal('claude_code'), dailyBudgetUsd: DailyBudgetUsd }),
  z.object({
    mode: z.literal('api_key'),
    // Omitted keeps the stored key, so the budget can change without pasting the key again.
    apiKey: z.string().trim().min(20).max(300).regex(/^sk-ant-/).optional(),
    dailyBudgetUsd: DailyBudgetUsd,
  }),
])
export type AiConnectionInput = z.infer<typeof AiConnectionInput>

export const AnswerPlacementInput = z.object({ placementId: z.uuid(), answers: Answers })
export type AnswerPlacementInput = z.infer<typeof AnswerPlacementInput>

export const StartQuickCheckInput = z.object({ nodeId: NodeId })
export type StartQuickCheckInput = z.infer<typeof StartQuickCheckInput>

export const AnswerQuickCheckInput = z.object({ checkId: z.uuid(), answers: Answers })
export type AnswerQuickCheckInput = z.infer<typeof AnswerQuickCheckInput>

export const GetPracticeInput = z.object({ nodeIds: NodeIds })
export type GetPracticeInput = z.infer<typeof GetPracticeInput>

export const SubmitExerciseInput = z.object({
  submissionId: SubmissionId,
  exerciseId: z.string().min(1).max(200),
  nodeId: NodeId,
  answer: AnswerText,
})
export type SubmitExerciseInput = z.infer<typeof SubmitExerciseInput>

export const StartTalkInput = z.object({ nodeIds: z.array(NodeId).min(1).max(MAX_TALK_NODES) })
export type StartTalkInput = z.infer<typeof StartTalkInput>

export const SendTalkInput = z.object({ threadId: z.uuid(), submissionId: SubmissionId, text: LearnerText.min(1) })
export type SendTalkInput = z.infer<typeof SendTalkInput>

export const EndTalkInput = z.object({ threadId: z.uuid() })
export type EndTalkInput = z.infer<typeof EndTalkInput>

export const StartTaskCheckInput = z.object({ nodeId: NodeId })
export type StartTaskCheckInput = z.infer<typeof StartTaskCheckInput>

export const SubmitTaskReportInput = z.object({
  submissionId: SubmissionId,
  checkId: z.uuid(),
  report: LearnerText,
  answers: Answers,
})
export type SubmitTaskReportInput = z.infer<typeof SubmitTaskReportInput>

export const CompleteSessionInput = z.object({ sessionId: z.uuid() })
export type CompleteSessionInput = z.infer<typeof CompleteSessionInput>

export const DecideSuggestionInput = z.object({
  week: z.string().regex(/^\d{4}-W\d{2}$/),
  id: z.string().min(1).max(64),
  accept: z.boolean(),
})
export type DecideSuggestionInput = z.infer<typeof DecideSuggestionInput>

export const UpdateNoteInput = z.object({ id: z.uuid(), text: NoteText })
export type UpdateNoteInput = z.infer<typeof UpdateNoteInput>

export const ArchiveNoteInput = z.object({ id: z.uuid() })
export type ArchiveNoteInput = z.infer<typeof ArchiveNoteInput>

/** Largest WAV the STT route and `transcribe` accept: 30 s of 16 kHz mono PCM16 is under 1 MB. */
export const STT_MAX_BYTES = 2 * 1024 * 1024

/** A BCP 47-ish language code; strict so it can never read as a command-line option. */
const Lang = z
  .string()
  .min(2)
  .max(8)
  .regex(/^[a-z]{2,3}(?:[-_][A-Za-z]{2,4})?$/)

export const SpeakInput = z.object({ text: z.string().trim().min(1).max(500), lang: Lang })
export type SpeakInput = z.infer<typeof SpeakInput>

export const TranscribeInput = z.object({
  audio: z.instanceof(Uint8Array).refine((a) => a.byteLength <= STT_MAX_BYTES, { message: 'Audio is over 2 MB' }),
  /** Omitted means the graph's target language. */
  lang: Lang.optional(),
})
export type TranscribeInput = z.infer<typeof TranscribeInput>

/** Settings → Voice "Pause between turns": the silence that ends a hands-free utterance (short, normal, long). */
export const END_SILENCE_MS = [800, 1000, 1500] as const

/** An ElevenLabs voice id: letters and digits only, so it is always one path segment. */
export const VoiceId = z.string().regex(/^[A-Za-z0-9]{1,64}$/)

/** A full Google Cloud voice name, `tr-TR-Wavenet-B` or `tr-TR-Chirp3-HD-Achernar`: locale, then letters, digits and dashes. */
export const GoogleVoiceName = z.string().regex(/^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9-]{1,48}$/)

export const SetVoiceSettingsInput = z.object({
  tts: z.enum(['mac', 'elevenlabs', 'google']).optional(),
  ttsVoiceId: VoiceId.nullable().optional(),
  googleVoice: GoogleVoiceName.nullable().optional(),
  stt: z.enum(['whisper', 'elevenlabs']).optional(),
  handsFree: z.boolean().optional(),
  speakReplies: z.boolean().optional(),
  endSilenceMs: z.literal(END_SILENCE_MS).optional(),
})
export type SetVoiceSettingsInput = z.infer<typeof SetVoiceSettingsInput>

// One printable line: a key can never smuggle a second header.
export const SaveElevenLabsKeyInput = z.object({ key: z.string().trim().min(1).max(200).regex(/^[\x21-\x7e]+$/) })
export type SaveElevenLabsKeyInput = z.infer<typeof SaveElevenLabsKeyInput>

export const PreviewVoiceInput = z.object({ voiceId: VoiceId })
export type PreviewVoiceInput = z.infer<typeof PreviewVoiceInput>

export const SaveGoogleKeyInput = z.object({ key: z.string().trim().min(1).max(200).regex(/^[\x21-\x7e]+$/) })
export type SaveGoogleKeyInput = z.infer<typeof SaveGoogleKeyInput>

export const PreviewGoogleVoiceInput = z.object({ voiceName: GoogleVoiceName })
export type PreviewGoogleVoiceInput = z.infer<typeof PreviewGoogleVoiceInput>

/** A question about the topic on screen; `history` is this lesson's earlier questions and answers, oldest first. */
export const AskLessonInput = z.object({
  nodeId: NodeId,
  question: LearnerText.min(1),
  history: z.array(z.object({ question: LearnerText.min(1), answer: z.string().max(2000) })).max(6).default([]),
})
export type AskLessonInput = z.input<typeof AskLessonInput>

export const SaveSimliKeyInput = z.object({ key: z.string().trim().min(1).max(200).regex(/^[\x21-\x7e]+$/) })
export type SaveSimliKeyInput = z.infer<typeof SaveSimliKeyInput>

export const SetAvatarSettingsInput = z.object({
  enabled: z.boolean().optional(),
  faceId: z.enum(AVATAR_FACES.map((f) => f.id) as [AvatarFaceId, ...AvatarFaceId[]]).optional(),
})
export type SetAvatarSettingsInput = z.infer<typeof SetAvatarSettingsInput>

const TargetLevel = z.string().min(1).max(8)

/** The languages a learner can name as their own. Shown with Intl.DisplayNames, so codes only. */
export const NATIVE_LANGUAGES = [
  'ar', 'en', 'tr', 'fr', 'de', 'es', 'ru', 'fa', 'ur', 'id', 'ms', 'hi', 'bn', 'zh', 'ja', 'ko', 'it', 'pt', 'nl', 'pl', 'uk', 'az', 'kk', 'uz',
] as const
export type NativeLanguage = (typeof NATIVE_LANGUAGES)[number]

export const PURPOSES = ['live-there', 'travel', 'work', 'exam', 'family', 'heritage', 'fun'] as const
export type Purpose = (typeof PURPOSES)[number]

export const INTERESTS = [
  'daily-life', 'food', 'travel', 'work', 'study', 'family', 'culture', 'music', 'tv-series', 'football', 'tech', 'religion',
] as const
export type Interest = (typeof INTERESTS)[number]
export const MAX_INTERESTS = 5

const DAY_MS = 86_400_000

/** The days a plan's target date may fall on, as UTC day keys: two weeks out at the earliest, five years at the latest. */
export function targetDateRange(now: Date): { min: string; max: string } {
  const max = new Date(now)
  max.setUTCFullYear(max.getUTCFullYear() + 5)
  return { min: new Date(now.getTime() + 14 * DAY_MS).toISOString().slice(0, 10), max: max.toISOString().slice(0, 10) }
}

/** The languages a plan can teach, in the New plan window's order. */
export const PLAN_LANGUAGES = ['tr', 'en', 'ar', 'de', 'es', 'fr'] as const
export type PlanLanguage = (typeof PLAN_LANGUAGES)[number]

const PlanName = z.string().trim().min(1).max(60)
const NativeLanguageSchema = z.enum(NATIVE_LANGUAGES)
const PurposeSchema = z.enum(PURPOSES)
const Interests = z.array(z.enum(INTERESTS)).max(MAX_INTERESTS).refine((list) => new Set(list).size === list.length, { message: 'Interests repeat' })
// Checked against the real clock: this is the boundary, where "today" is the learner's today.
const TargetDate = z.iso.date().refine((day) => {
  const { min, max } = targetDateRange(new Date())
  return day >= min && day <= max
}, { message: 'Target date must be between 14 days and 5 years from today' })

/** Where a plan begins: a level the learner knows, the placement test, or from zero. */
const StartSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('known'), level: TargetLevel }),
  z.object({ mode: z.literal('test') }),
  z.object({ mode: z.literal('new') }),
])

/** The built-in course's path: a plan on a graph that already exists (the bundled Turkish course). */
export const CreatePlanInput = z.object({
  /** The language to learn, as a graph's target language code. */
  language: z.string().regex(/^[a-z]{2,3}$/),
  explanationLocale: LocaleSchema,
  /** Left out, the plan is named by its language. */
  name: PlanName.optional(),
  nativeLanguage: NativeLanguageSchema,
  purpose: PurposeSchema.optional(),
  interests: Interests.optional(),
  /** A day key; stored as the plan's deadline, the end of that day in the learner's time zone. */
  targetDate: TargetDate.optional(),
  targetLevel: TargetLevel,
  minutesPerDay: z.int().min(5).max(120),
  start: StartSchema,
  /** The plan's Guru; left out, Ahmet. It must speak the plan's language. */
  guruId: z.uuid().optional(),
  /** Left out, every day. */
  days: Days.optional(),
  /** Set up after the plan is created: Tatoeba's native audio, and the suggested YouTube channels. */
  materials: z.object({ native: z.boolean(), clips: z.boolean() }).default({ native: true, clips: true }),
}).refine((i) => i.nativeLanguage !== i.language, { path: ['nativeLanguage'], message: 'Native language must differ from the language to learn' })
/** The input shape: `materials` may be left out, and parsing fills in both on. */
export type CreatePlanInput = z.input<typeof CreatePlanInput>

/** What a topic plan is about, as the learner writes it. */
export const PlanTopic = z.string().trim().min(2).max(120)

const DraftCommon = {
  explanationLocale: LocaleSchema,
  nativeLanguage: NativeLanguageSchema,
  purpose: PurposeSchema.optional(),
  interests: Interests.optional(),
  targetDate: TargetDate.optional(),
  minutesPerDay: z.int().min(5).max(120),
  /** The Guru who writes and teaches the plan; left out, the default for its kind. */
  guruId: z.uuid().optional(),
  /** Whether the sources step may look things up on the web. */
  web: z.boolean().default(true),
  /** The days the plan will be on Today; left out, every day. */
  days: Days.optional(),
}

const cefrIndex = (level: string): number => CEFR_LEVELS.findIndex((l) => l === level)

/** A plan for the AI to write: a language on the CEFR ladder, or a topic to some depth. */
export const DraftPlanInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('language'), language: z.enum(PLAN_LANGUAGES), start: StartSchema, targetLevel: z.enum(CEFR_LEVELS), ...DraftCommon })
    .refine((i) => i.nativeLanguage !== i.language, { path: ['nativeLanguage'], message: 'Native language must differ from the language to learn' })
    .refine((i) => i.start.mode !== 'known' || (cefrIndex(i.start.level) >= 0 && cefrIndex(i.start.level) < cefrIndex(i.targetLevel)), {
      path: ['start', 'level'], message: 'A known level must come before the target',
    }),
  z.object({ kind: z.literal('topic'), topic: PlanTopic, depth: z.enum(STAGES), ...DraftCommon }),
])
/** The input shape: `web` may be left out, and parsing turns it on. */
export type DraftPlanInput = z.input<typeof DraftPlanInput>
export type DraftPlanInputParsed = z.infer<typeof DraftPlanInput>

/** Left out, the drafts of plans not yet made; with `planId`, the later rung being written for that plan. */
export const ListPlanDraftsInput = z.object({ planId: z.uuid().optional() }).optional()
export type ListPlanDraftsInput = z.infer<typeof ListPlanDraftsInput>

export const PlanDraftIdInput = z.object({ id: z.uuid() })
export type PlanDraftIdInput = z.infer<typeof PlanDraftIdInput>

/** Left out, the name the Guru suggested. */
export const MakePlanInput = z.object({ draftId: z.uuid(), name: PlanName.optional() })
export type MakePlanInput = z.infer<typeof MakePlanInput>

export const PlanIdInput = z.object({ id: z.uuid() })
export type PlanIdInput = z.infer<typeof PlanIdInput>

export const ListPlansInput = z.object({ includeArchived: z.boolean().optional() }).optional()
export type ListPlansInput = z.infer<typeof ListPlansInput>

export const UpdatePlanInput = z.object({
  id: z.uuid(),
  /** Null goes back to the language's name. */
  name: PlanName.nullable().optional(),
  targetLevel: TargetLevel.optional(),
  minutesPerDay: z.int().min(5).max(120).optional(),
  explanationLocale: LocaleSchema.optional(),
  nativeLanguage: NativeLanguageSchema.optional(),
  purpose: PurposeSchema.nullable().optional(),
  interests: Interests.optional(),
  /** Null removes the target date. */
  targetDate: TargetDate.nullable().optional(),
  days: Days.optional(),
})
export type UpdatePlanInput = z.infer<typeof UpdatePlanInput>

export const MovePlanInput = z.object({ id: z.uuid(), direction: z.enum(['up', 'down']) })
export type MovePlanInput = z.infer<typeof MovePlanInput>

/** Which link of the newer release opens in the browser. Main holds the URLs; the renderer never names one. */
export const OpenUpdateInput = z.object({ link: z.enum(['download', 'notes']) })
export type OpenUpdateInput = z.infer<typeof OpenUpdateInput>

/** Hides the update notice for this version only; a later one shows it again. */
export const DismissUpdateInput = z.object({ version: z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?$/) })
export type DismissUpdateInput = z.infer<typeof DismissUpdateInput>

/** Left out, the active plan; with `planId`, that plan. */
export const PlanRefInput = z.object({ planId: z.uuid() }).optional()
export type PlanRefInput = z.infer<typeof PlanRefInput>

export const SetPhoneAccessInput = z.object({ enabled: z.boolean() })
export type SetPhoneAccessInput = z.infer<typeof SetPhoneAccessInput>

export const RevokeDeviceInput = z.object({ id: z.uuid() })
export type RevokeDeviceInput = z.infer<typeof RevokeDeviceInput>

const WebUrl = z.url({ protocol: /^https?$/, hostname: z.regexes.domain }).max(2000)

export const AddWebPageInput = z.object({ url: WebUrl })
export type AddWebPageInput = z.infer<typeof AddWebPageInput>

/** Only YouTube urls ever reach yt-dlp, so the learner's Mac can't be pointed at other sites through it. */
const YouTubeUrl = z.url({ protocol: /^https?$/, hostname: /^(?:(?:www|m)\.)?youtube\.com$|^youtu\.be$/ }).max(2000)

export const AddYouTubeInput = z.object({
  url: YouTubeUrl,
  autoCaptions: z.boolean(),
})
export type AddYouTubeInput = z.infer<typeof AddYouTubeInput>

const ChannelLevel = z.enum(['A1', 'A2', 'B1'])
const ChannelId = z.string().regex(/^[a-z0-9-]{1,60}$/)

/** A learner channel the app suggests; each was checked to have Turkish captions a person wrote. */
export const SuggestedChannel = z.object({
  id: ChannelId,
  title: z.string().min(1).max(80),
  url: YouTubeUrl,
  level: ChannelLevel,
  why: z.object({ en: z.string().min(1), ar: z.string().min(1) }),
})
export type SuggestedChannel = z.infer<typeof SuggestedChannel>

export const SuggestedChannels = z
  .array(SuggestedChannel)
  .min(4)
  .max(6)
  .refine((list) => new Set(list.map((c) => c.url)).size === list.length && new Set(list.map((c) => c.id)).size === list.length, 'ids and urls must be unique')

/** Only the channels at or below `level`, or only the one with `id`; all of them when both are left out. */
export const AddSuggestedChannelsInput = z
  .object({ level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).optional(), id: ChannelId.optional() })
  .optional()
export type AddSuggestedChannelsInput = z.infer<typeof AddSuggestedChannelsInput>

export const RemoveSourceInput = z.object({ id: z.uuid() })
export type RemoveSourceInput = z.infer<typeof RemoveSourceInput>

export const FreeSourceIdInput = z.object({ id: z.enum(['tatoeba', 'frequency', 'wiktionary']) })
export type FreeSourceIdInput = z.infer<typeof FreeSourceIdInput>

const Query = z.string().trim().min(1).max(200)
const Phrase = z.string().trim().min(1).max(80)

export const SearchLibraryInput = z.object({ query: Query, limit: z.int().min(1).max(20).default(10) })
export type SearchLibraryInput = z.input<typeof SearchLibraryInput>

export const FindClipsInput = z.object({ phrase: Phrase, limit: z.int().min(1).max(5).default(3) })
export type FindClipsInput = z.input<typeof FindClipsInput>

export const FindSentencesInput = z.object({ phrase: Phrase, limit: z.int().min(1).max(10).default(5) })
export type FindSentencesInput = z.input<typeof FindSentencesInput>

export const LookupWordInput = z.object({ word: z.string().trim().min(1).max(60) })
export type LookupWordInput = z.infer<typeof LookupWordInput>

export const SearchMemoryInput = z.object({ query: Query })
export type SearchMemoryInput = z.infer<typeof SearchMemoryInput>

/** `cursor` is the `next` of the page before. */
export const GetWatchFeedInput = z.object({
  level: TargetLevel.optional(),
  nodeId: NodeId.optional(),
  cursor: z.string().regex(/^\d{1,6}$/).optional(),
  limit: z.int().min(1).max(12).default(12),
})
export type GetWatchFeedInput = z.input<typeof GetWatchFeedInput>

export const NodeMediaInput = z.object({ nodeId: NodeId })
export type NodeMediaInput = z.infer<typeof NodeMediaInput>

export const GuruId = z.uuid()
export const GuruIdInput = z.object({ id: GuruId })
export type GuruIdInput = z.infer<typeof GuruIdInput>

/** One letter of any script (`Ş`, `ن`): what the Guru's tile shows. */
export const GuruFace = z.string().regex(GURU_FACE)

/** Null is the voice chosen in Settings. */
export const GuruVoiceInput = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('mac') }),
  z.object({ provider: z.literal('elevenlabs'), voiceId: VoiceId }),
  z.object({ provider: z.literal('google'), voiceName: GoogleVoiceName }),
]).nullable()
export type GuruVoiceInput = z.infer<typeof GuruVoiceInput>

/** One to six skills from the catalogue: exactly one method skill, no repeats, each of its catalogue kind. */
export const GuruSkillsInput = PresetSkills
export type GuruSkillsInput = z.infer<typeof GuruSkillsInput>

/** Everything the Make a Guru dialog fills in. */
export const GuruDraft = z.object({
  name: z.string().trim().min(1).max(40),
  face: GuruFace,
  color: z.enum(GURU_COLORS),
  role: z.string().trim().min(1).max(80),
  personality: z.string().trim().max(600),
  speaks: z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1).max(6),
  explainsIn: z.array(LocaleSchema).max(2),
  correction: z.enum(CORRECTION_STYLES),
  skills: GuruSkillsInput,
  voice: GuruVoiceInput,
})
export type GuruDraft = z.infer<typeof GuruDraft>

export const CreateGuruInput = GuruDraft
export type CreateGuruInput = z.infer<typeof CreateGuruInput>

/** On a preset only `voice` may be given; anything else is `invalid_input` 'preset'. */
export const UpdateGuruInput = GuruDraft.partial().extend({ id: GuruId })
export type UpdateGuruInput = z.infer<typeof UpdateGuruInput>

export const CopyGuruInput = z.object({ id: GuruId, movePlans: z.boolean().default(false) })
export type CopyGuruInput = z.input<typeof CopyGuruInput>

export const SetPlanGuruInput = z.object({ planId: z.uuid(), guruId: GuruId })
export type SetPlanGuruInput = z.infer<typeof SetPlanGuruInput>

export const PreviewGuruVoiceInput = z.object({ voice: GuruVoiceInput.unwrap(), lang: Lang })
export type PreviewGuruVoiceInput = z.infer<typeof PreviewGuruVoiceInput>

/** The character the Meet step greets with, before the Guru is saved. */
export const GreetGuruInput = GuruDraft.pick({ name: true, role: true, personality: true, speaks: true, explainsIn: true, correction: true })
export type GreetGuruInput = z.infer<typeof GreetGuruInput>

/** Left out, the active plan's memory; with a Guru, the memory of that Guru's plan. */
export const GetMemoryInput = z.object({ guruId: GuruId.optional() }).optional()
export type GetMemoryInput = z.infer<typeof GetMemoryInput>

export const INPUT_SCHEMAS = {
  getAppState: EmptyInput,
  completeOnboarding: OnboardingInput,
  setLocale: SetLocaleInput,
  updateSettings: SettingsInput,
  getRoadmap: EmptyInput,
  startSession: EmptyInput,
  submitReview: SubmitReviewInput,
  completeNewNode: CompleteNewNodeInput,
  getProgress: EmptyInput,
  getAiStatus: EmptyInput,
  configureAi: AiConnectionInput,
  testAi: EmptyInput,
  startPlacement: EmptyInput,
  answerPlacement: AnswerPlacementInput,
  startQuickCheck: StartQuickCheckInput,
  answerQuickCheck: AnswerQuickCheckInput,
  getPractice: GetPracticeInput,
  submitExercise: SubmitExerciseInput,
  startTalk: StartTalkInput,
  sendTalk: SendTalkInput,
  endTalk: EndTalkInput,
  startTaskCheck: StartTaskCheckInput,
  submitTaskReport: SubmitTaskReportInput,
  completeSession: CompleteSessionInput,
  getWeeklyReview: EmptyInput,
  decideSuggestion: DecideSuggestionInput,
  listNotes: EmptyInput,
  updateNote: UpdateNoteInput,
  archiveNote: ArchiveNoteInput,
  getTutorContextPreview: EmptyInput,
  speak: SpeakInput,
  getVoiceStatus: EmptyInput,
  transcribe: TranscribeInput,
  downloadSttModel: EmptyInput,
  cancelSttDownload: EmptyInput,
  getVoiceSettings: EmptyInput,
  setVoiceSettings: SetVoiceSettingsInput,
  saveElevenLabsKey: SaveElevenLabsKeyInput,
  clearElevenLabsKey: EmptyInput,
  listElevenLabsVoices: EmptyInput,
  previewVoice: PreviewVoiceInput,
  saveGoogleKey: SaveGoogleKeyInput,
  clearGoogleKey: EmptyInput,
  listGoogleVoices: EmptyInput,
  previewGoogleVoice: PreviewGoogleVoiceInput,
  getAvatarSettings: EmptyInput,
  setAvatarSettings: SetAvatarSettingsInput,
  saveSimliKey: SaveSimliKeyInput,
  clearSimliKey: EmptyInput,
  startAvatarSession: EmptyInput,
  askLesson: AskLessonInput,
  getPhoneStatus: EmptyInput,
  setPhoneAccess: SetPhoneAccessInput,
  createPairingCode: EmptyInput,
  revokeDevice: RevokeDeviceInput,
  listPlans: ListPlansInput,
  listLanguages: EmptyInput,
  createPlan: CreatePlanInput,
  setActivePlan: PlanIdInput,
  archivePlan: PlanIdInput,
  updatePlan: UpdatePlanInput,
  unarchivePlan: PlanIdInput,
  deletePlan: PlanIdInput,
  listSources: EmptyInput,
  addFiles: EmptyInput,
  addWebPage: AddWebPageInput,
  addYouTube: AddYouTubeInput,
  addSuggestedChannels: AddSuggestedChannelsInput,
  removeSource: RemoveSourceInput,
  getFreeSources: EmptyInput,
  installFreeSource: FreeSourceIdInput,
  cancelFreeSource: FreeSourceIdInput,
  addCommonVoice: EmptyInput,
  searchLibrary: SearchLibraryInput,
  findClips: FindClipsInput,
  findSentences: FindSentencesInput,
  lookupWord: LookupWordInput,
  getSearchModelStatus: EmptyInput,
  downloadSearchModel: EmptyInput,
  cancelSearchModelDownload: EmptyInput,
  getMemory: GetMemoryInput,
  searchMemory: SearchMemoryInput,
  getPlanSetup: PlanRefInput,
  retryPlanSetup: PlanRefInput,
  getWatchFeed: GetWatchFeedInput,
  getPhraseOfTheDay: PlanRefInput,
  getLessonMedia: NodeMediaInput,
  getTopicMedia: NodeMediaInput,
  listGurus: EmptyInput,
  getGuru: GuruIdInput,
  createGuru: CreateGuruInput,
  updateGuru: UpdateGuruInput,
  copyGuru: CopyGuruInput,
  deleteGuru: GuruIdInput,
  setPlanGuru: SetPlanGuruInput,
  previewGuruVoice: PreviewGuruVoiceInput,
  greetGuru: GreetGuruInput,
  estimatePlan: DraftPlanInput,
  draftPlan: DraftPlanInput,
  listPlanDrafts: ListPlanDraftsInput,
  getPlanDraft: PlanDraftIdInput,
  cancelPlanDraft: PlanDraftIdInput,
  rewritePlanDraft: PlanDraftIdInput,
  discardPlanDraft: PlanDraftIdInput,
  makePlanFromDraft: MakePlanInput,
  writeNextRung: PlanIdInput,
  getToday: EmptyInput,
  movePlan: MovePlanInput,
  getUpdateStatus: EmptyInput,
  openUpdate: OpenUpdateInput,
  dismissUpdate: DismissUpdateInput,
  installUpdate: EmptyInput,
  restartToUpdate: EmptyInput,
} as const satisfies { [M in keyof AllemniApi]: z.ZodType }
