import type {
  CorrectionStyle,
  EmptyReason,
  GuruColor,
  GuruSourceKind,
  Exercise,
  LearnText,
  Locale,
  Localized,
  MistakeKind,
  NodeStatus,
  NodeType,
  PaceReport,
  PlacementItem,
  PlanKind,
  RungState,
  Weekday,
  WeekStart,
} from '@allemni/core'
import type { Interest, NativeLanguage, Purpose } from './schemas'

// All dates cross IPC as ISO strings.

export interface UserDTO {
  id: string
  displayName: string
  uiLocale: Locale
  explanationLocale: Locale
  timeZone: string
  desiredRetention: number
  /** The week's first day in the rhythm, resolved: the setting, else the interface language's default. */
  weekStart: WeekStart
  /** Null: follows the interface language. */
  weekStartSetting: WeekStart | null
  /** Blank breaks: a short eyes-closed rest between session steps every few minutes. */
  blankBreaks: boolean
}

export interface GoalDTO {
  targetLevel: string
  deadline: string | null // YYYY-MM-DD
  minutesPerDay: number
}

export type { PlanKind, RungState } from '@allemni/core'

/** The active plan's graph (the bundled course before the first plan). */
export interface SubjectDTO {
  graphId: string
  subject: string
  targetLanguage: string | null
  levels: string[]
  kind: PlanKind
}

/** One rung of a plan's ladder: a CEFR level or a topic stage, with how many topics it has so far. */
export interface RungDTO {
  level: string
  state: RungState
  topics: number
}

export type PlanStartMode = 'known' | 'test' | 'new'

/** A learning plan: one goal row. Explanations follow the learner's explanation locale. */
export interface PlanDTO {
  id: string
  /** `customName`, else the language's name in the interface language ("Turkish"). */
  name: string
  customName: string | null
  archived: boolean
  subject: string
  /** A language to learn, or a topic to master. */
  kind: PlanKind
  /** What a topic plan is about, as the learner wrote it; null for languages. */
  topic: string | null
  /** 2–3 letters for the plan's badge: `TR`, or the topic's code such as `GO`. */
  code: string
  /** The bundled course, or a graph the AI wrote for this plan. */
  origin: 'seed' | 'generated'
  /** Null for topic plans. */
  language: string | null
  /** From the plan's first level (or the one after a known level) through its target. */
  ladder: RungDTO[]
  targetLevel: string
  minutesPerDay: number
  explanationLocale: Locale
  startMode: PlanStartMode
  startLevel: string | null
  /** Null on plans made before the learner was asked. */
  nativeLanguage: NativeLanguage | null
  purpose: Purpose | null
  interests: Interest[]
  /** YYYY-MM-DD in the learner's time zone, or none. */
  targetDate: string | null
  /** `currentLevel` is the lowest level in the plan with nodes not yet mastered (the target once all are). */
  progress: { mastered: number; total: number; currentLevel: string }
  active: boolean
  /** The plan's Guru; a plan without one has Ahmet. */
  guru: GuruRefDTO
  /** The weekdays the plan is on Today: Mon = bit 0 … Sun = bit 6. Plans come in the learner's order. */
  days: number
}

/** `available`: a plan can be made now (AI is ready, or the language has a bundled course). `offline`: it has a bundled course. */
export interface LanguageOptionDTO {
  language: string
  available: boolean
  offline: boolean
}

/** What `createPlan` and `makePlanFromDraft` return; `next: 'placement'` means the placement test runs now. */
export interface CreatePlanResultDTO {
  plan: PlanDTO
  next: 'today' | 'placement'
}

export interface AppStateDTO {
  user: UserDTO | null
  /** The active plan's goal. */
  goal: GoalDTO | null
  subject: SubjectDTO
  plans: PlanDTO[]
  activePlanId: string | null
}

export interface NodeRefDTO {
  nodeId: string
  title: Localized
  type: NodeType
  level: string
  verified: boolean
}

export interface TutorTextDTO {
  text: string
  lang: Locale
  fallback: boolean
  source: 'node' | 'generated'
}

export interface NewNodeDTO extends NodeRefDTO {
  explanation: TutorTextDTO | null
  examples: LearnText[]
  items: LearnText[]
}

export interface ReviewCardDTO {
  cardId: string
  nodeId: string
  target: string
  gloss: Localized
  audio: boolean
  /** `recall`: the target is shown, the meaning revealed. `produce`: the meaning is shown and the target typed or said. */
  mode: 'recall' | 'produce'
}

export type StepDTO =
  | { kind: 'reviews'; minutes: number; cards: ReviewCardDTO[] }
  | { kind: 'new'; minutes: number; nodes: NewNodeDTO[] }
  | { kind: 'practice' | 'talk'; minutes: number; nodes: NodeRefDTO[] }
  | { kind: 'task'; minutes: number; node: NodeRefDTO; task: Localized | null }

export interface SessionDTO {
  id: string
  totalMinutes: number
  goalMinutes: number
  empty: EmptyReason | null
  steps: StepDTO[]
}

/** One step of a plan's session as a Today card shows it: no content, only what the chip says. */
export interface TodayStepDTO {
  kind: StepDTO['kind']
  minutes: number
  /** Cards in a reviews step; topics in new, practice and talk; 1 for a task. */
  count: number
  /** The first topic's title (new, talk, task); null for reviews and practice. */
  title: Localized | null
}

export interface TodayPlanDTO {
  planId: string
  /** Scheduled on today's weekday. */
  today: boolean
  /** A session of this plan was completed today (a `session` summary for the plan with today's day key). */
  done: boolean
  /** Cards due now on this plan's topics. */
  due: number
  minutes: number
  /** What the card's "next:" says: the first new topic, else the task, else null. */
  next: Localized | null
  steps: TodayStepDTO[]
  /** As `SessionDTO.empty`. */
  empty: SessionDTO['empty']
  /** The plan's next day after today. */
  nextDay: { weekday: Weekday; inDays: number }
}

export interface TodayDTO {
  /** Today's weekday in the learner's time zone. */
  weekday: Weekday
  /** Every unarchived plan, in the learner's order. */
  plans: TodayPlanDTO[]
  /** The minutes of today's plans not done yet. */
  minutes: number
  /** Cards due on today's plans not done yet: the sidebar's Today badge. */
  due: number
}

export interface RoadmapDTO {
  targetLevel: string
  /**
   * `clips`: how many real-video clips the plan's matcher stored for the topic; left out means none.
   * `unsourced`: a topic the AI wrote that no source backs (the critic marked it unverified); left out on the bundled course.
   */
  levels: { level: string; nodes: (NodeRefDTO & { status: NodeStatus; clips?: number; unsourced?: boolean })[] }[]
}

export interface AchievementDTO {
  key: string
  kind: 'can_do' | 'task_done' | 'level_complete'
  ref: string
  title: Localized | null
  unlockedAt: string
}

export interface ProgressDTO {
  pace: {
    status: PaceReport['status']
    requiredPerWeek: number | null
    actualPerWeek: number
    remaining: number
    projectedFinish: string | null
  }
  mastered: number
  inGoal: number
  achievements: AchievementDTO[]
  newlyUnlocked: string[]
}

/** `claude_code`: the learner's own installed Claude Code CLI, signed in with their own Claude plan. */
export type AiMode = 'none' | 'api_key' | 'claude_code'

/**
 * Why AI is not connected although a mode is chosen, beside `state` ('not_configured' then):
 * `key_unreadable` a saved API key can no longer be decrypted (after an app rename or re-sign);
 * `claude_code_missing` no `claude` was found on this Mac.
 */
export type AiIssue = 'key_unreadable' | 'claude_code_missing'

/** The API key itself never leaves main; `hasKey` is all the renderer learns. */
export interface AiStatusDTO {
  mode: AiMode
  hasKey: boolean
  state: 'ready' | 'not_configured' | 'auth_failed' | 'budget_exceeded' | 'unavailable'
  issue: AiIssue | null
  spentTodayUsd: number
  dailyBudgetUsd: number
}

/** A placement or quick-check item; the answer stays in main. */
export type PlacementItemDTO = Omit<PlacementItem, 'answer'>

export function toPlacementItemDTO({ id, nodeId, level, mode, prompt, options }: PlacementItem): PlacementItemDTO {
  return { id, nodeId, level, mode, prompt, options }
}

export type PlacementStepDTO =
  | { kind: 'level'; placementId: string; level: string; levelIndex: number; levelCount: number; items: PlacementItemDTO[] }
  | { kind: 'done'; placementId: string; assumedCount: number; stoppedAt: string | null }

export interface QuickCheckDTO {
  checkId: string
  nodeId: string
  items: PlacementItemDTO[]
}

export interface QuickCheckResultDTO {
  correct: number
  total: number
  assumed: boolean
}

type Answerless<T> = T extends unknown ? Omit<T, 'answers' | 'answer' | 'correct' | 'sourceQuote'> : never

/** An exercise as the learner sees it: no answers, no correct index, no source quote. */
export type ExerciseDTO = Answerless<Exercise>

export function toExerciseDTO(ex: Exercise): ExerciseDTO {
  switch (ex.kind) {
    case 'cloze':
      return { id: ex.id, nodeId: ex.nodeId, kind: ex.kind, prompt: ex.prompt, hint: ex.hint }
    case 'choose':
      return { id: ex.id, nodeId: ex.nodeId, kind: ex.kind, prompt: ex.prompt, options: ex.options }
    case 'translate':
      return { id: ex.id, nodeId: ex.nodeId, kind: ex.kind, prompt: ex.prompt }
    case 'reorder':
      return { id: ex.id, nodeId: ex.nodeId, kind: ex.kind, tokens: ex.tokens }
  }
}

export interface PracticeDTO {
  source: 'generated' | 'fallback'
  exercises: ExerciseDTO[]
}

/** `ungraded` means the answer could not be checked and counts neither way. */
export type ExerciseResult = 'correct' | 'partial' | 'incorrect' | 'ungraded'

export interface ExerciseResultDTO {
  result: ExerciseResult
  feedback: TutorTextDTO | null
  correctAnswer: string
  duplicate: boolean
}

export interface MistakeDTO {
  id: string
  nodeId: string
  kind: MistakeKind
  utterance: string
  correction: string
}

export interface TalkStartDTO {
  threadId: string
  opening: string
}

export interface TalkReplyDTO {
  reply: string
  mistakes: MistakeDTO[]
  turnsLeft: number
}

export interface TaskCheckDTO {
  checkId: string
  nodeId: string
  task: Localized | null
  /** Empty without AI; the self-report alone then completes the task. */
  questions: { id: string; question: string; gloss: string }[]
}

export interface TaskReportResultDTO {
  /** True only when the follow-up answers were judged correct; a self-report alone is not proof. */
  verified: boolean
  feedback: TutorTextDTO | null
  duplicate: boolean
}

export interface SuggestionDTO {
  id: string
  kind: 'minutes'
  minutesPerDay: number
  reason: string
  decision: 'accepted' | 'dismissed' | null
}

export interface WeeklyReviewDTO {
  week: string // YYYY-Www
  pace: ProgressDTO['pace']
  summary: TutorTextDTO | null
  suggestions: SuggestionDTO[]
}

export interface NoteDTO {
  id: string
  text: string
  source: string
  createdAt: string
}

export type VoiceRate = 0.75 | 1

export type SttStatus = 'ready' | 'not_installed' | 'model_missing' | 'downloading'
/** `quota`, `offline` and `bad_key` come from ElevenLabs Scribe; the recording is kept so the learner can retry it. */
export type SttError = 'not_ready' | 'bad_audio' | 'failed' | 'quota' | 'offline' | 'bad_key'

/** A playable clip url, or why there is none (the play button then hides). */
export type SpeakDTO =
  | {
      url: string
      /** The speech speed is already in the audio (Google's `speakingRate`): play it at 1×. */
      paced?: true
      fellBack?: VoiceFallback
      /** Set whenever `fellBack` is: the provider this Mac clip stood in for. */
      fellBackFrom?: 'elevenlabs' | 'google'
    }
  | { url: null; reason: 'voice_missing' | 'failed' | 'nothing_to_say' }

/** Why an ElevenLabs or Google clip was made with the Mac voice instead. */
export type VoiceFallback = 'quota' | 'offline' | 'bad_key' | 'failed'

export type TtsProvider = 'mac' | 'elevenlabs' | 'google'
export type SttProvider = 'whisper' | 'elevenlabs'

/** The ElevenLabs and Google keys never leave main: the renderer sees only `keySaved` and `googleKeySet`. */
export interface VoiceSettingsDTO {
  tts: TtsProvider
  ttsVoiceId: string | null
  stt: SttProvider
  keySaved: boolean
  /** Characters used this billing period; null without a key or when ElevenLabs cannot be reached. */
  usage: { used: number; limit: number } | null
  /** The saved key was refused by ElevenLabs on this check (revoked or mistyped): Settings says "Key not accepted". */
  keyRejected: boolean
  /** A Google Cloud key is saved. */
  googleKeySet: boolean
  /** The saved Google key was refused on this check: Settings says "Key not accepted". */
  googleKeyRejected: boolean
  /** The chosen Google voice name (`tr-TR-Wavenet-B`); null until a Google key is saved. */
  googleVoice: string | null
  /** The Mac voice clips fall back to; null when none for the target language is installed. */
  macVoice: string | null
  macEnhanced: boolean
  /** The mic opens by itself and a turn ends when the learner stops talking; push-to-talk otherwise. */
  handsFree: boolean
  /** Hands-free plays each tutor reply aloud. */
  speakReplies: boolean
  /** The pause that ends a hands-free turn: short, normal or long. */
  endSilenceMs: EndSilenceMs
}

export type EndSilenceMs = 800 | 1000 | 1500

/** Simli's stock faces the learner can pick: ids from docs.simli.com/api-reference/preset-faces (checked 2026-12-13). */
export const AVATAR_FACES = [
  { id: '14c60d62-6ebf-424d-b626-1f4f91c33b04', name: 'Anna' },
  { id: 'f735e62c-dce7-4c0b-8e85-1c7e21774c45', name: 'Sara' },
  { id: '084479bf-de7c-4df0-8d9c-5484193ecd27', name: 'Mei' },
  { id: '545fe1a4-2e42-4b11-81fc-fe0ac8aec4b7', name: 'Kenji' },
] as const
export type AvatarFaceId = (typeof AVATAR_FACES)[number]['id']
export const DEFAULT_AVATAR_FACE: AvatarFaceId = AVATAR_FACES[0].id

/** The video tutor (a Simli face). The key never leaves main: the renderer sees only `keySaved`. */
export interface AvatarSettingsDTO {
  keySaved: boolean
  /** The tutor's face shows in sessions and Talk; only with a key saved. */
  enabled: boolean
  faceId: AvatarFaceId
}

/** One ICE server for the avatar's WebRTC connection, as Simli lists them. */
export interface AvatarIceServerDTO {
  urls: string | string[]
  username?: string
  credential?: string
}

/** The Guru's spoken answer to a question about a lesson, in the learner's explanation language. */
export interface LessonAnswerDTO {
  answer: string
}

/** A short-lived Simli session: the token is good for one connection; the key stays in main. */
export interface AvatarSessionDTO {
  token: string
  iceServers: AvatarIceServerDTO[]
}

/** Previews go through `previewVoice`, so no remote audio url reaches the renderer. */
export interface VoiceOptionDTO {
  id: string
  name: string
  accent: string | null
  previewUrl: null
}

/** A Turkish Google Cloud voice. The UI builds the label ("Wavenet B (male)") from `tier`, `variant` and `gender`. */
export interface GoogleVoiceDTO {
  /** The full voice name, e.g. `tr-TR-Wavenet-B`. */
  id: string
  tier: 'chirp3-hd' | 'neural2' | 'wavenet' | 'standard' | 'other'
  /** `B`, `Achernar`; for an `other` tier, everything after the locale. */
  variant: string
  gender: 'female' | 'male' | null
}

/** `provider` names who transcribed: Scribe stands in when the chosen whisper is not set up. */
export type TranscribeDTO = { text: string; provider?: SttProvider } | { text: null; reason: SttError }

export interface VoiceStatusDTO {
  /**
   * `lang` is the graph's target language; `voice` is null when no voice for it is installed. With Google chosen,
   * `voice` is the Google voice name; `provider` is the learner's choice.
   */
  tts: { lang: string; voice: string | null; provider: TtsProvider }
  /** Whisper on this Mac. */
  stt: SttStatus
  /** Whisper or ElevenLabs Scribe can transcribe now; when false every mic offers "Set up speech input". */
  sttReady: boolean
  download: { done: number; total: number } | null
  autoplay: boolean
  rate: VoiceRate
}

export type TailscaleState = 'ok' | 'not_installed' | 'not_running' | 'https_off' | 'serve_failed'

export interface DeviceDTO {
  id: string
  name: string
  createdAt: string
  lastSeenAt: string
}

export interface PhoneStatusDTO {
  enabled: boolean
  tailscale: TailscaleState
  url: string | null
  devices: DeviceDTO[]
}

export interface PairingCodeDTO {
  code: string
  expiresAt: string
  url: string
  qrSvg: string
}

export type SourceKind = 'file' | 'web' | 'youtube' | 'tatoeba' | 'frequency' | 'wiktionary' | 'common_voice'

export interface SourceDTO {
  id: string
  kind: SourceKind
  title: string
  uri: string | null
  language: string | null
  /** Null for a source shared by every plan of its language. */
  planId: string | null
  items: number
  /** How many items already have an embedding; equals `items` once semantic search covers the source. */
  embedded: number
  status: 'queued' | 'indexing' | 'ready' | 'failed'
  error: string | null
  /** YouTube only: "12 of 15 videos had Turkish captions". */
  note: { listed: number; withCaptions: number } | null
  license: string | null
  createdAt: string
}

export type FreeSourceId = 'tatoeba' | 'frequency' | 'wiktionary'

export interface FreeSourceDTO {
  id: FreeSourceId
  title: string
  license: string
  licenseUrl: string
  /** Shown before the download starts. */
  sizeBytes: number
  installed: boolean
  status: 'idle' | 'running' | 'ready' | 'failed'
  error: string | null
}

export interface ClipDTO {
  videoId: string
  title: string
  startMs: number
  endMs: number
  text: string
  /** From YouTube's automatic captions rather than ones a person wrote. */
  auto: boolean
}

/** A clip picked for a roadmap topic, with the topic phrase it contains. */
export interface MatchedClipDTO extends ClipDTO {
  phrase: string
}

/** A roadmap topic's real speech: clips from the learner's YouTube channels, sentences from Tatoeba. */
export interface NodeMediaDTO {
  clips: MatchedClipDTO[]
  sentences: SentenceDTO[]
}

export interface LibraryHitDTO {
  chunkId: string
  sourceId: string
  sourceTitle: string
  kind: SourceKind
  text: string
  clip?: ClipDTO
}

/** `text` mode means semantic search was unavailable for this query; it never degrades silently. */
export interface LibrarySearchDTO {
  mode: 'hybrid' | 'text'
  hits: LibraryHitDTO[]
}

export interface SentenceDTO {
  /** Tatoeba sentence id. */
  id: number
  text: string
  translations: Partial<Record<'en' | 'ar', string>>
  audio: boolean
  /** https://tatoeba.org/sentences/show/<id> */
  url: string
}

export interface WordDTO {
  word: string
  /** Frequency rank, 1 = most common; null when the word isn't listed. */
  rank: number | null
  entries: { pos: string; glosses: string[] }[]
}

/** Size of the pinned multilingual-e5-small download. */
export const SEARCH_MODEL_BYTES = 118_308_185

export interface SearchModelDTO {
  status: 'not_downloaded' | 'downloading' | 'ready' | 'failed'
  sizeBytes: typeof SEARCH_MODEL_BYTES
}

export interface MemoryDTO {
  recent: string | null
  scope: string | null
  preferences: string | null
  notes: NoteDTO[]
}

export interface MemoryHitDTO {
  kind: 'note' | 'summary' | 'talk'
  text: string
  at: string
}

export type SetupStepId = 'ytdlp' | 'channels' | 'tatoeba' | 'match'
export type SetupStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

/** One background step of a plan's setup. `error` is a reason code: why it failed or was skipped. */
export interface SetupStepDTO {
  id: SetupStepId
  status: SetupStepStatus
  done?: number
  total?: number
  error?: string
}

export type DraftStepId = 'sources' | 'graph' | 'critic' | 'clips'

/** One step of writing a plan, in the order they run: sources, graph, critic, clips. */
export interface DraftStepDTO {
  id: DraftStepId
  status: SetupStepStatus
  done?: number
  total?: number
  error?: string
}

/** `checked`: its URL was fetched while the plan was written; otherwise the AI only named it. */
export interface PlanSourceDTO {
  title: string
  publisher: string | null
  url: string | null
  checked: boolean
}

/** What writing a plan should cost and take, shown before any AI call. `fallback: 'seed'`: the bundled course works without AI. */
export interface PlanEstimateDTO {
  usd: { low: number; high: number }
  minutes: { low: number; high: number }
  calls: number
  rungs: string[]
  remainingUsd: number
  dailyBudgetUsd: number
  fits: boolean
  ai: AiStatusDTO['state']
  fallback: 'seed' | null
}

export type PlanDraftFailure = 'missing_core' | 'budget' | 'not_configured' | 'invalid_output' | 'unavailable' | 'cancelled' | 'failed'

/** A plan being written by its Guru, before the learner makes it. `planId` is set once it is a plan. */
export interface PlanDraftDTO {
  id: string
  kind: PlanKind
  language: string | null
  topic: string | null
  status: 'writing' | 'ready' | 'failed' | 'cancelled'
  guru: GuruRefDTO
  name: string | null
  code: string | null
  intro: string | null
  steps: DraftStepDTO[]
  counts: { sources: number; checked: number; topics: number; unverified: number; clips: number }
  ladder: RungDTO[]
  sources: PlanSourceDTO[]
  failure: PlanDraftFailure | null
  /** The bundled course's core topics a Turkish rung still lacks, by title. */
  missingCore: string[]
  spentUsd: number
  estimate: PlanEstimateDTO
  planId: string | null
}

/** Steps in the order they run: ytdlp, channels, tatoeba, match. */
export interface PlanSetupDTO {
  planId: string
  steps: SetupStepDTO[]
}

/** A clip matched to one roadmap topic of the active plan. */
export interface WatchItemDTO {
  clip: ClipDTO
  nodeId: string
  nodeTitle: Localized
  level: string
}

/** `next` is the cursor of the page after this one; null on the last page. */
export interface WatchFeedDTO {
  items: WatchItemDTO[]
  next: string | null
}

export type { CorrectionStyle, GuruColor } from '@allemni/core'

export type GuruOrigin = 'preset' | 'user' | 'copy'

/** Null is the voice chosen in Settings. */
export type GuruVoiceDTO = { provider: 'mac' } | { provider: 'elevenlabs'; voiceId: string } | { provider: 'google'; voiceName: string } | null

/** What a plan shows of its Guru. A preset's role is in the interface language. */
export interface GuruRefDTO {
  id: string
  name: string
  face: string
  color: GuruColor
  role: string
}

/** A skill from the built-in catalogue, in the interface language; `active: false` ones say when they come. */
export interface GuruSkillDTO {
  id: string
  kind: 'method' | 'helper'
  name: string
  line: string
  active: boolean
}

export interface GuruSourceDTO {
  kind: GuruSourceKind
  title: string
}

export interface GuruDTO extends GuruRefDTO {
  origin: GuruOrigin
  /** On a copy, its preset's name ("Ahmet"); else null. */
  copyOf: string | null
  blurb: string
  personality: string
  speaks: string[]
  explainsIn: Locale[]
  correction: CorrectionStyle
  skills: GuruSkillDTO[]
  /** Read-only for now: a preset's (or its copy's) declared books, YouTube libraries and MCP servers. */
  sources: GuruSourceDTO[]
  voice: GuruVoiceDTO
  /** The learner's plans with this Guru, archived ones too. */
  plans: { id: string; name: string; archived: boolean }[]
  /** False for presets: their character is copied to be changed. */
  editable: boolean
}

export interface GuruGreetingDTO {
  text: string
  lang: string
  /** False when it is the fixed greeting, written without AI. */
  generated: boolean
}

/**
 * How the newer release reaches this Mac.
 * - `manual`: the notice opens the DMG in the browser. The release has no signed update, or the app runs from
 *   somewhere it cannot replace itself (the DMG, a translocated copy, a folder it cannot write).
 * - `idle`: the app can update itself; nothing downloaded yet.
 * - `downloading`: `progress` is 0–1, or null before the size is known.
 * - `ready`: downloaded, signature and app checked; a restart swaps it in.
 * - `failed`: the download or a check failed; the notice offers the DMG instead.
 */
export type UpdateInstallDTO =
  | { state: 'manual' }
  | { state: 'idle' }
  | { state: 'downloading'; progress: number | null }
  | { state: 'ready' }
  | { state: 'failed' }

/** A newer Allemni on GitHub. `available` is false when there is none, it was dismissed, or this build does not check (dev, e2e). */
export interface UpdateStatusDTO {
  available: boolean
  /** The newer version ("1.2.0"); null when there is none. */
  version: string | null
  install: UpdateInstallDTO
}
