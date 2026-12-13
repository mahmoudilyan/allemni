import { CEFR_LEVELS, defaultWeekStart, EVERY_DAY, nextOnDay, onDay, STAGES, type Weekday, weekdayOf } from '@allemni/core'
import {
  ApiError,
  canTeach,
  METHODS,
  type AiStatusDTO,
  type AvatarSettingsDTO,
  DEFAULT_AVATAR_FACE,
  type AppEvent,
  type AppStateDTO,
  type DraftPlanInput,
  type DraftStepDTO,
  type FreeSourceDTO,
  type GuruDTO,
  type GuruRefDTO,
  type MemoryDTO,
  type Method,
  type PhoneStatusDTO,
  type PlacementStepDTO,
  type PlanDraftDTO,
  type PlanDTO,
  type PlanEstimateDTO,
  type RungDTO,
  SEARCH_MODEL_BYTES,
  type SearchModelDTO,
  type SourceDTO,
  type SubjectDTO,
  type AllemniApi,
  type TodayDTO,
  type UserDTO,
  type VoiceSettingsDTO,
  type VoiceStatusDTO,
  type WeeklyReviewDTO,
  type UpdateInstallDTO,
} from '@allemni/contract'

const AVATAR_OFF: AvatarSettingsDTO = { keySaved: false, enabled: false, faceId: DEFAULT_AVATAR_FACE }

export const FAKE_USER: UserDTO = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Mahmoud',
  uiLocale: 'en',
  explanationLocale: 'en',
  timeZone: 'Europe/Istanbul',
  desiredRetention: 0.9,
  weekStart: 'mon',
  weekStartSetting: null,
  blankBreaks: false,
}

export const FAKE_SUBJECT: SubjectDTO = {
  graphId: 'turkish',
  subject: 'Turkish',
  targetLanguage: 'tr',
  levels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
  kind: 'language',
}

/** The preset every plan has unless it is given another Guru. */
export const FAKE_AHMET: GuruDTO = {
  id: '00000000-0000-4000-8000-0000000000d1',
  name: 'Ahmet',
  face: 'A',
  color: 'a',
  role: 'Turkish language teacher',
  origin: 'preset',
  copyOf: null,
  blurb: 'Istanbul teacher. CEFR A1–C1, role-play, real clips from series and street interviews.',
  personality: 'Warm, patient, a little funny.',
  speaks: ['tr'],
  explainsIn: ['en', 'ar'],
  correction: 'gentle',
  skills: [
    { id: 'cefr-method', kind: 'method', name: 'CEFR language method', line: 'Builds a roadmap and daily sessions', active: true },
    { id: 'role-play', kind: 'helper', name: 'Role-play partner', line: 'Scenarios with corrections', active: true },
    { id: 'pronunciation', kind: 'helper', name: 'Pronunciation coach', line: 'Shadowing and minimal pairs', active: true },
    { id: 'placement', kind: 'helper', name: 'Placement check', line: 'Finds where you start', active: true },
  ],
  sources: [
    { kind: 'mcp', title: 'TDK dictionary' },
    { kind: 'mcp', title: 'Tatoeba sentences' },
    { kind: 'youtube_library', title: 'Turkish series shelf' },
    { kind: 'youtube_library', title: 'Easy Turkish' },
    { kind: 'youtube_library', title: 'Street interviews (TR)' },
    { kind: 'book', title: 'Yedi İklim Türkçe A1–B1' },
    { kind: 'book', title: 'İstanbul Yabancılar İçin Türkçe' },
  ],
  voice: null,
  plans: [{ id: '00000000-0000-4000-8000-0000000000a1', name: 'Turkish', archived: false }],
  editable: false,
}

export const guruRef = (g: GuruDTO): GuruRefDTO => ({ id: g.id, name: g.name, face: g.face, color: g.color, role: g.role })

export const FAKE_PLAN: PlanDTO = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'Turkish',
  customName: null,
  archived: false,
  subject: 'turkish',
  kind: 'language',
  topic: null,
  code: 'TR',
  origin: 'seed',
  language: 'tr',
  ladder: [{ level: 'A1', state: 'now', topics: 30 }, { level: 'A2', state: 'next', topics: 30 }],
  targetLevel: 'A2',
  minutesPerDay: 20,
  explanationLocale: 'en',
  startMode: 'new',
  startLevel: null,
  nativeLanguage: null,
  purpose: null,
  interests: [],
  targetDate: null,
  progress: { mastered: 0, total: 60, currentLevel: 'A1' },
  active: true,
  guru: guruRef(FAKE_AHMET),
  days: 127,
}

const AI_OFF: AiStatusDTO = { mode: 'none', hasKey: false, state: 'not_configured', issue: null, spentTodayUsd: 0, dailyBudgetUsd: 1 }
export const AI_READY: AiStatusDTO = { mode: 'claude_code', hasKey: false, state: 'ready', issue: null, spentTodayUsd: 0.25, dailyBudgetUsd: 1 }

/** A topic plan the AI wrote: Backend engineering with Go, taught by Deniz, through Applied. */
export const FAKE_TOPIC_PLAN: PlanDTO = {
  ...FAKE_PLAN,
  id: '00000000-0000-4000-8000-0000000000a2',
  name: 'Backend with Go',
  customName: 'Backend with Go',
  subject: 'gen-topic',
  kind: 'topic',
  topic: 'Backend engineering with Go',
  code: 'GO',
  origin: 'generated',
  language: null,
  ladder: [{ level: 'basics', state: 'now', topics: 5 }, { level: 'core', state: 'next', topics: 5 }, { level: 'applied', state: 'unwritten', topics: 0 }],
  targetLevel: 'applied',
  progress: { mastered: 0, total: 10, currentLevel: 'basics' },
  guru: { id: '00000000-0000-4000-8000-0000000000d2', name: 'Deniz', face: 'D', color: 'b', role: 'Backend engineering mentor' },
}

/** Every draft the fake writes takes these four steps; a test moves them on with `drafts.step()`. */
const DRAFT_STEPS: DraftStepDTO['id'][] = ['sources', 'graph', 'critic', 'clips']

/** The bundled course's core A1 topics a fake Turkish draft misses when told to fail. */
export const FAKE_MISSING_CORE = ['Vowel harmony', 'The accusative case']

export type FakeDraftOptions = {
  /** The fake's AI: off (the default) or ready, as getAiStatus, listLanguages and estimatePlan say. */
  ai?: 'off' | 'ready'
  /** What is left of today's budget; the estimate's high end is $0.40. */
  remainingUsd?: number
  /** A Turkish draft's critic step fails, missing the bundled course's core topics. */
  missingCore?: boolean
}

const VOICE_OFF: VoiceStatusDTO = {
  tts: { lang: 'tr', voice: null, provider: 'mac' },
  stt: 'not_installed',
  sttReady: false,
  download: null,
  autoplay: true,
  rate: 1,
}

const VOICE_SETTINGS_OFF: VoiceSettingsDTO = {
  tts: 'mac',
  ttsVoiceId: null,
  stt: 'whisper',
  keySaved: false,
  usage: null,
  keyRejected: false,
  googleKeySet: false,
  googleKeyRejected: false,
  googleVoice: null,
  macVoice: null,
  macEnhanced: false,
  handsFree: true,
  speakReplies: true,
  endSilenceMs: 1000,
}

const PHONE_OFF: PhoneStatusDTO = { enabled: false, tailscale: 'not_installed', url: null, devices: [] }

const SEARCH_MODEL_OFF: SearchModelDTO = { status: 'not_downloaded', sizeBytes: SEARCH_MODEL_BYTES }

const FREE_SOURCES: FreeSourceDTO[] = [
  { id: 'tatoeba', title: 'Tatoeba', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', sizeBytes: 44_903_242, installed: false, status: 'idle', error: null },
  { id: 'frequency', title: 'FrequencyWords', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', sizeBytes: 711_935, installed: false, status: 'idle', error: null },
  { id: 'wiktionary', title: 'Wiktionary (Kaikki)', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', sizeBytes: 462_889_173, installed: false, status: 'idle', error: null },
]

const MEMORY_EMPTY: MemoryDTO = { recent: null, scope: null, preferences: null, notes: [] }

const PLACEMENT_DONE: PlacementStepDTO = { kind: 'done', placementId: 'placement-1', assumedCount: 0, stoppedAt: null }

const WEEKLY_EMPTY: WeeklyReviewDTO = {
  week: '2026-W46',
  pace: { status: 'no_deadline', requiredPerWeek: null, actualPerWeek: 0, remaining: 0, projectedFinish: null },
  summary: null,
  suggestions: [],
}

function fakeSource(s: Pick<SourceDTO, 'kind' | 'title' | 'uri'>): SourceDTO {
  return {
    ...s,
    id: '00000000-0000-4000-8000-0000000000b1',
    language: 'tr',
    planId: FAKE_PLAN.id,
    items: 0,
    embedded: 0,
    status: 'queued',
    error: null,
    note: null,
    license: null,
    createdAt: '2026-11-12T09:00:00.000Z',
  }
}

/** `drafts.step()` moves every writing draft one step on and pushes `plan.draft`; `emit` pushes any event. */
export type FakeApi = AllemniApi & {
  calls: Record<Method, unknown[]>
  onEvent(listener: (event: AppEvent) => void): () => void
  emit(event: AppEvent): void
  drafts: { step(): Promise<void>; finish(): Promise<void>; list(): PlanDraftDTO[] }
}

// In-memory AllemniApi. `init.user: null` starts at first run; overrides replace single methods.
export function createFakeApi(
  overrides: Partial<AllemniApi> = {},
  init: { user?: UserDTO | null; gurus?: GuruDTO[]; plans?: PlanDTO[]; weekday?: Weekday; update?: string; updateInstall?: UpdateInstallDTO } & FakeDraftOptions = {},
): FakeApi {
  // A newer Allemni main found on GitHub, and the version the learner dismissed.
  const update = init.update ?? null
  let updateInstall: UpdateInstallDTO = init.updateInstall ?? { state: 'manual' }
  let dismissed: string | null = null
  let state: AppStateDTO = {
    user: init.user === undefined ? FAKE_USER : init.user,
    goal: init.user === null ? null : { targetLevel: 'A2', deadline: null, minutesPerDay: 20 },
    subject: FAKE_SUBJECT,
    plans: init.user === null ? [] : (init.plans ?? [FAKE_PLAN]),
    activePlanId: init.user === null ? null : ((init.plans ?? [FAKE_PLAN]).find((p) => p.active)?.id ?? null),
  }

  // Archived plans live apart from the app state's list, as the real service keeps them out of it.
  let archived: PlanDTO[] = []
  // The presets are Ahmet alone unless `init.gurus` gives others; a test adds more through createGuru.
  let gurus: GuruDTO[] = init.gurus ?? [FAKE_AHMET]

  function findGuru(id: string): GuruDTO {
    const guru = gurus.find((g) => g.id === id)
    if (!guru) throw new ApiError('not_found', `Guru ${id} not found`)
    return guru
  }

  // A Guru's plans, as the service reads them: every plan it teaches, archived ones too.
  function withPlans(guru: GuruDTO): GuruDTO {
    const plans = [...state.plans, ...archived].filter((p) => p.guru.id === guru.id)
    return { ...guru, plans: plans.map((p) => ({ id: p.id, name: p.customName ?? p.name, archived: p.archived })) }
  }

  function withActive(plans: PlanDTO[], activePlanId: string | null) {
    state = { ...state, plans: plans.map((p) => ({ ...p, active: p.id === activePlanId })), activePlanId }
    return state.plans
  }

  function currentUser(): UserDTO {
    if (!state.user) throw new Error('fake api: no user')
    return state.user
  }

  const listeners = new Set<(event: AppEvent) => void>()
  const emit = (event: AppEvent) => {
    for (const listener of listeners) listener(event)
  }

  // Plans written by AI: drafts step through `DRAFT_STEPS` when a test calls `drafts.step()`.
  const aiStatus: AiStatusDTO = init.ai === 'ready' ? { ...AI_READY, spentTodayUsd: 1 - (init.remainingUsd ?? 0.75) } : AI_OFF
  let drafts: PlanDraftDTO[] = []
  let draftCount = 0
  const languageName = (code: string) => new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code

  function estimateOf(i: DraftPlanInput): PlanEstimateDTO {
    const remainingUsd = Math.max(0, aiStatus.dailyBudgetUsd - aiStatus.spentTodayUsd)
    const high = 0.4
    return {
      usd: { low: 0.15, high },
      minutes: { low: 2, high: 4 },
      calls: 6,
      rungs: rungsOf(i),
      remainingUsd,
      dailyBudgetUsd: aiStatus.dailyBudgetUsd,
      fits: high <= remainingUsd,
      ai: aiStatus.state,
      fallback: i.kind === 'language' && i.language === 'tr' ? 'seed' : null,
    }
  }

  function levelsOf(i: DraftPlanInput): string[] {
    if (i.kind === 'topic') return STAGES.slice(0, STAGES.indexOf(i.depth) + 1)
    return CEFR_LEVELS.slice(0, CEFR_LEVELS.indexOf(i.targetLevel) + 1)
  }

  function rungsOf(i: DraftPlanInput): string[] {
    const known = i.kind === 'language' && i.start.mode === 'known' ? CEFR_LEVELS.indexOf(i.start.level as 'A1') : -1
    return levelsOf(i).filter((_, n) => n > known).slice(0, 2)
  }

  function ladderOf(i: DraftPlanInput, written: string[]): RungDTO[] {
    const known = i.kind === 'language' && i.start.mode === 'known' ? CEFR_LEVELS.indexOf(i.start.level as 'A1') : -1
    const first = rungsOf(i)[0]
    return levelsOf(i).map((level, n) => ({
      level,
      state: n <= known ? 'done' : level === first ? 'now' : written.includes(level) ? 'next' : 'unwritten',
      topics: written.includes(level) ? 5 : 0,
    }))
  }

  const inputs = new Map<string, DraftPlanInput>()

  function saveDraft(draft: PlanDraftDTO) {
    drafts = drafts.map((d) => (d.id === draft.id ? draft : d))
    emit({ type: 'plan.draft', draft })
    return draft
  }

  function findDraft(id: string): PlanDraftDTO {
    const draft = drafts.find((d) => d.id === id)
    if (!draft) throw new ApiError('not_found', `Plan draft ${id} not found`)
    return draft
  }

  // One step done, the next running; the last one makes the draft ready.
  function stepOn(draft: PlanDraftDTO): PlanDraftDTO {
    const input = inputs.get(draft.id)
    const at = draft.steps.findIndex((s) => s.status === 'running' || s.status === 'pending')
    const step = draft.steps[at]
    if (draft.status !== 'writing' || !step || !input) return draft
    if (step.status === 'pending') return { ...draft, steps: draft.steps.map((s, n) => (n === at ? { ...s, status: 'running' } : s)) }
    const rungs = draft.planId ? draft.ladder.filter((r) => r.state === 'unwritten').slice(0, 1).map((r) => r.level) : rungsOf(input)
    if (step.id === 'critic' && init.missingCore && input.kind === 'language' && input.language === 'tr') {
      return {
        ...draft, status: 'failed', failure: 'missing_core', missingCore: FAKE_MISSING_CORE,
        steps: draft.steps.map((s, n) => (n === at ? { ...s, status: 'failed', error: 'missing_core' } : s)),
      }
    }
    const done: Record<DraftStepDTO['id'], DraftStepDTO> = {
      sources: { id: 'sources', status: 'done', done: 3, total: 3 },
      graph: { id: 'graph', status: 'done', done: rungs.length * 5, total: rungs.length * 5 },
      critic: { id: 'critic', status: 'done', done: 2, total: rungs.length * 5 },
      clips: { id: 'clips', status: 'done', done: 0, total: rungs.length * 5 },
    }
    const steps = draft.steps.map((s, n): DraftStepDTO => {
      if (n === at) return done[s.id]
      if (n === at + 1 && s.status === 'pending') return { ...s, status: 'running' }
      return s
    })
    const counts = {
      sources: steps.some((s) => s.id === 'sources' && s.status === 'done') ? 3 : 0,
      checked: steps.some((s) => s.id === 'sources' && s.status === 'done') ? 2 : 0,
      topics: steps.some((s) => s.id === 'graph' && s.status === 'done') ? rungs.length * 5 : 0,
      unverified: steps.some((s) => s.id === 'critic' && s.status === 'done') ? 2 : 0,
      clips: 0,
    }
    const finished = steps.every((s) => s.status === 'done' || s.status === 'skipped')
    const written = steps.some((s) => s.id === 'graph' && s.status === 'done') ? rungs : []
    return {
      ...draft,
      steps,
      counts,
      status: finished ? 'ready' : 'writing',
      ...(!draft.planId && { ladder: ladderOf(input, written) }),
      ...(finished && !draft.planId && {
        name: input.kind === 'topic' ? input.topic : `${languageName(input.language)} for daily life`,
        code: input.kind === 'topic' ? 'GO' : input.language.toUpperCase(),
        intro: input.kind === 'topic' ? 'Here’s the plan, from the basics up. Every stage ends with something you build.' : 'Here’s your plan. Each level ends with a real task and a talk with me.',
        sources: [
          { title: 'Common European Framework of Reference', publisher: 'Council of Europe', url: 'https://www.coe.int/en/web/common-european-framework-reference-languages', checked: true },
          { title: 'Profile Deutsch', publisher: 'Goethe-Institut', url: 'https://www.goethe.de/', checked: true },
          { title: 'A textbook the AI named', publisher: null, url: null, checked: false },
        ],
        spentUsd: 0.31,
      }),
    }
  }

  function newDraft(i: DraftPlanInput, planId: string | null, guru: GuruRefDTO, ladder?: RungDTO[]): PlanDraftDTO {
    draftCount += 1
    const id = `00000000-0000-4000-8000-${String(0xf00 + draftCount).padStart(12, '0')}`
    inputs.set(id, i)
    return {
      id,
      kind: i.kind,
      language: i.kind === 'language' ? i.language : null,
      topic: i.kind === 'topic' ? i.topic : null,
      status: 'writing',
      guru,
      name: null,
      code: null,
      intro: null,
      steps: DRAFT_STEPS.filter((s) => !planId || s !== 'sources').map((s, n): DraftStepDTO => {
        if (s === 'clips' && i.kind === 'topic') return { id: s, status: 'skipped', error: 'no_clips_for_topics' }
        return { id: s, status: n === 0 ? 'running' : 'pending' }
      }),
      counts: { sources: 0, checked: 0, topics: 0, unverified: 0, clips: 0 },
      ladder: ladder ?? ladderOf(i, []),
      sources: [],
      failure: null,
      missingCore: [],
      spentUsd: 0,
      estimate: estimateOf(i),
      planId,
    }
  }

  // The default Guru for a draft, as the server picks it: the first preset who can teach the plan.
  function draftGuru(i: DraftPlanInput): GuruRefDTO {
    if (i.guruId) return guruRef(findGuru(i.guruId))
    const plan = { kind: i.kind, language: i.kind === 'language' ? i.language : null, explanationLocale: i.explanationLocale }
    const preset = gurus.find((g) => g.origin === 'preset' && canTeach(g, plan))
    return preset ? guruRef(preset) : guruRef(FAKE_AHMET)
  }

  const base: AllemniApi = {
    async getAppState() {
      return state
    },
    async completeOnboarding(i) {
      state = {
        ...state,
        user: { ...FAKE_USER, displayName: i.displayName, uiLocale: i.locale, explanationLocale: i.locale, timeZone: i.timeZone },
        goal: { targetLevel: i.targetLevel, deadline: i.deadline, minutesPerDay: i.minutesPerDay },
        plans: [{ ...FAKE_PLAN, targetLevel: i.targetLevel, minutesPerDay: i.minutesPerDay, explanationLocale: i.locale }],
        activePlanId: FAKE_PLAN.id,
      }
      return state
    },
    async setLocale({ locale, scope = 'both' }) {
      const user = currentUser()
      const next: UserDTO = {
        ...user,
        uiLocale: scope === 'explanation' ? user.uiLocale : locale,
        explanationLocale: scope === 'ui' ? user.explanationLocale : locale,
      }
      // A week start left to follow the language follows the new one.
      if (next.weekStartSetting === null) next.weekStart = defaultWeekStart(next.uiLocale)
      state = { ...state, user: next }
      return next
    },
    async updateSettings({ weekStart, ...i }) {
      const user = currentUser()
      const setting = weekStart === undefined ? user.weekStartSetting : weekStart
      const next: UserDTO = { ...user, ...i, weekStartSetting: setting, weekStart: setting ?? defaultWeekStart(user.uiLocale) }
      state = { ...state, user: next }
      return next
    },
    async getRoadmap() {
      return { targetLevel: state.goal?.targetLevel ?? 'A2', levels: [] }
    },
    async startSession() {
      return { id: 'session-1', totalMinutes: 0, goalMinutes: state.goal?.minutesPerDay ?? 20, empty: null, steps: [] }
    },
    async submitReview() {
      return { duplicate: false, nextDue: '2026-11-12T09:00:00.000Z' }
    },
    async completeNewNode() {
      return { cardsCreated: 0 }
    },
    async getProgress() {
      return {
        pace: { status: 'no_deadline', requiredPerWeek: null, actualPerWeek: 0, remaining: 0, projectedFinish: null },
        mastered: 0,
        inGoal: 0,
        achievements: [],
        newlyUnlocked: [],
      }
    },
    // AI methods: neutral defaults; UI tests override what they exercise.
    async getAiStatus() {
      return aiStatus
    },
    async configureAi() {
      return AI_OFF
    },
    async testAi() {
      return AI_OFF
    },
    async startPlacement() {
      return PLACEMENT_DONE
    },
    async answerPlacement() {
      return PLACEMENT_DONE
    },
    async startQuickCheck({ nodeId }) {
      return { checkId: 'check-1', nodeId, items: [] }
    },
    async answerQuickCheck() {
      return { correct: 0, total: 0, assumed: false }
    },
    async getPractice() {
      return { source: 'fallback', exercises: [] }
    },
    async submitExercise() {
      return { result: 'ungraded', feedback: null, correctAnswer: '', duplicate: false }
    },
    async startTalk() {
      return { threadId: 'thread-1', opening: '' }
    },
    async sendTalk() {
      return { reply: '', mistakes: [], turnsLeft: 0 }
    },
    async endTalk() {
      return { summarized: false }
    },
    async startTaskCheck({ nodeId }) {
      return { checkId: 'task-1', nodeId, task: null, questions: [] }
    },
    async submitTaskReport() {
      return { verified: false, feedback: null, duplicate: false }
    },
    async completeSession() {
      return { summarized: false }
    },
    async getWeeklyReview() {
      return WEEKLY_EMPTY
    },
    async decideSuggestion() {
      return WEEKLY_EMPTY
    },
    async listNotes() {
      return []
    },
    async updateNote({ id, text }) {
      return { id, text, source: 'learner', createdAt: '2026-11-11T09:00:00.000Z' }
    },
    async archiveNote() {
      return { archived: true }
    },
    async getTutorContextPreview() {
      return ''
    },
    // Voice and phone: nothing installed; UI tests override what they exercise.
    async speak() {
      return { url: null, reason: 'voice_missing' }
    },
    async getVoiceStatus() {
      return VOICE_OFF
    },
    async transcribe() {
      return { text: null, reason: 'not_ready' }
    },
    async downloadSttModel() {
      return VOICE_OFF
    },
    async cancelSttDownload() {
      return VOICE_OFF
    },
    async getVoiceSettings() {
      return VOICE_SETTINGS_OFF
    },
    async setVoiceSettings() {
      return VOICE_SETTINGS_OFF
    },
    async saveElevenLabsKey() {
      return VOICE_SETTINGS_OFF
    },
    async clearElevenLabsKey() {
      return VOICE_SETTINGS_OFF
    },
    async listElevenLabsVoices() {
      return []
    },
    async previewVoice() {
      return { url: null, reason: 'voice_missing' }
    },
    async saveGoogleKey() {
      return VOICE_SETTINGS_OFF
    },
    async clearGoogleKey() {
      return VOICE_SETTINGS_OFF
    },
    async listGoogleVoices() {
      return []
    },
    async previewGoogleVoice() {
      return { url: null, reason: 'voice_missing' }
    },
    async getAvatarSettings() {
      return AVATAR_OFF
    },
    async setAvatarSettings() {
      return AVATAR_OFF
    },
    async saveSimliKey() {
      return AVATAR_OFF
    },
    async clearSimliKey() {
      return AVATAR_OFF
    },
    async startAvatarSession() {
      throw new ApiError('not_ready', 'disabled')
    },
    async askLesson() {
      throw new ApiError('not_ready', 'ai_off')
    },
    async getPhoneStatus() {
      return PHONE_OFF
    },
    async setPhoneAccess() {
      return PHONE_OFF
    },
    // Plans: one in-memory list; the active flag mirrors activePlanId.
    async listPlans(i) {
      return i?.includeArchived ? [...state.plans, ...archived] : state.plans
    },
    async listLanguages() {
      return ['tr', 'en', 'ar', 'de', 'es', 'fr'].map((language) => ({ language, available: language === 'tr' || aiStatus.state === 'ready', offline: language === 'tr' }))
    },
    async createPlan(i) {
      const plan: PlanDTO = {
        ...FAKE_PLAN,
        id: `00000000-0000-4000-8000-${String(state.plans.length + 1).padStart(12, '0')}`,
        language: i.language,
        code: i.language.toUpperCase(),
        targetLevel: i.targetLevel,
        minutesPerDay: i.minutesPerDay,
        explanationLocale: i.explanationLocale,
        startMode: i.start.mode,
        startLevel: i.start.mode === 'known' ? i.start.level : null,
        ...(i.name !== undefined && { name: i.name, customName: i.name }),
        nativeLanguage: i.nativeLanguage,
        purpose: i.purpose ?? null,
        interests: i.interests ?? [],
        targetDate: i.targetDate ?? null,
        days: i.days ?? EVERY_DAY,
      }
      // As the service: a new plan goes last and keeps the one in progress, unless there is none or its placement test runs now.
      const activate = state.activePlanId === null || i.start.mode === 'test'
      withActive([...state.plans, plan], activate ? plan.id : state.activePlanId)
      return { plan: { ...plan, active: activate }, next: i.start.mode === 'test' ? 'placement' : 'today' }
    },
    async setActivePlan({ id }) {
      state = { ...state, plans: state.plans.map((p) => ({ ...p, active: p.id === id })), activePlanId: id }
      return state.plans
    },
    async archivePlan({ id }) {
      const plans = state.plans.filter((p) => p.id !== id)
      archived = [...state.plans.filter((p) => p.id === id).map((p) => ({ ...p, archived: true, active: false })), ...archived]
      return withActive(plans, state.activePlanId === id ? (plans[0]?.id ?? null) : state.activePlanId)
    },
    async updatePlan({ id, name, explanationLocale, targetLevel, minutesPerDay, ...details }) {
      const patch = (p: PlanDTO): PlanDTO => p.id !== id ? p : {
        ...p,
        ...(name !== undefined && { name: name ?? 'Turkish', customName: name }),
        ...(explanationLocale !== undefined && { explanationLocale }),
        ...(targetLevel !== undefined && { targetLevel }),
        ...(minutesPerDay !== undefined && { minutesPerDay }),
        ...Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined)),
      }
      archived = archived.map(patch)
      return withActive(state.plans.map(patch), state.activePlanId)
    },
    async unarchivePlan({ id }) {
      const back = archived.filter((p) => p.id === id).map((p) => ({ ...p, archived: false }))
      archived = archived.filter((p) => p.id !== id)
      return withActive([...state.plans, ...back], state.activePlanId ?? back[0]?.id ?? null)
    },
    async deletePlan({ id }) {
      archived = archived.filter((p) => p.id !== id)
      const plans = state.plans.filter((p) => p.id !== id)
      const activePlanId = state.activePlanId === id ? (plans[0]?.id ?? null) : state.activePlanId
      if (plans.length === 0) state = { ...state, goal: null }
      return withActive(plans, activePlanId)
    },
    async createPairingCode() {
      return { code: '000000', expiresAt: '2026-11-12T09:05:00.000Z', url: '', qrSvg: '<svg/>' }
    },
    async revokeDevice() {
      return PHONE_OFF
    },
    // Library and memory: empty, nothing installed; UI tests override what they exercise.
    async listSources() {
      return []
    },
    async addFiles() {
      return []
    },
    async addWebPage({ url }) {
      return fakeSource({ kind: 'web', title: url, uri: url })
    },
    async addYouTube({ url }) {
      return fakeSource({ kind: 'youtube', title: url, uri: url })
    },
    async addSuggestedChannels() {
      return []
    },
    async removeSource() {
      return []
    },
    async getFreeSources() {
      return FREE_SOURCES
    },
    async installFreeSource() {
      return FREE_SOURCES
    },
    async cancelFreeSource() {
      return FREE_SOURCES
    },
    async addCommonVoice() {
      return fakeSource({ kind: 'common_voice', title: 'Common Voice', uri: null })
    },
    async searchLibrary() {
      return { mode: 'text', hits: [] }
    },
    async findClips() {
      return []
    },
    async findSentences() {
      return []
    },
    async lookupWord({ word }) {
      return { word, rank: null, entries: [] }
    },
    async getSearchModelStatus() {
      return SEARCH_MODEL_OFF
    },
    async downloadSearchModel() {
      return SEARCH_MODEL_OFF
    },
    async cancelSearchModelDownload() {
      return SEARCH_MODEL_OFF
    },
    async getMemory() {
      return MEMORY_EMPTY
    },
    async searchMemory() {
      return []
    },
    // No plan setup unless a test gives one.
    async getPlanSetup() {
      return null
    },
    async retryPlanSetup() {
      return null
    },
    // Nothing matched to watch unless a test gives clips.
    async getWatchFeed() {
      return { items: [], next: null }
    },
    async getPhraseOfTheDay() {
      return null
    },
    // Nothing matched to a topic unless a test gives media; lessons then search live.
    async getLessonMedia() {
      return { clips: [], sentences: [] }
    },
    async getTopicMedia() {
      return { clips: [], sentences: [] }
    },
    // Gurus: one in-memory list, presets first; a plan's guru is set by setPlanGuru only.
    async listGurus() {
      return gurus.map(withPlans)
    },
    async getGuru({ id }) {
      return withPlans(findGuru(id))
    },
    async createGuru({ voice, correction, skills, ...draft }) {
      const guru: GuruDTO = {
        ...FAKE_AHMET,
        ...draft,
        id: `00000000-0000-4000-8000-${String(0xe00 + gurus.length).padStart(12, '0')}`,
        origin: 'user',
        blurb: '',
        correction,
        voice,
        skills: skills.map((s) => ({ id: s.id, kind: s.kind, name: s.id, line: '', active: true })),
        sources: [],
        plans: [],
        editable: true,
      }
      gurus = [...gurus, guru]
      return guru
    },
    async updateGuru({ id, voice, correction, skills, ...draft }) {
      const before = findGuru(id)
      if (!before.editable && (correction !== undefined || skills !== undefined || Object.values(draft).some((v) => v !== undefined))) {
        throw new ApiError('invalid_input', 'preset')
      }
      const after: GuruDTO = {
        ...before,
        ...Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined)),
        ...(voice !== undefined && { voice }),
        ...(correction !== undefined && { correction }),
        ...(skills !== undefined && { skills: skills.map((s) => ({ id: s.id, kind: s.kind, name: s.id, line: '', active: true })) }),
      }
      gurus = gurus.map((g) => (g.id === id ? after : g))
      return after
    },
    async copyGuru({ id, movePlans }) {
      const preset = findGuru(id)
      if (preset.origin !== 'preset') throw new ApiError('invalid_input', 'not_preset')
      const copy: GuruDTO = {
        ...preset, id: `00000000-0000-4000-8000-${String(0xe00 + gurus.length).padStart(12, '0')}`, origin: 'copy', copyOf: preset.name, editable: true, plans: [],
      }
      gurus = [...gurus, copy]
      if (movePlans) withActive(state.plans.map((p) => (p.guru.id === id ? { ...p, guru: guruRef(copy) } : p)), state.activePlanId)
      return copy
    },
    async deleteGuru({ id }) {
      if (findGuru(id).origin === 'preset') throw new ApiError('invalid_input', 'preset')
      gurus = gurus.filter((g) => g.id !== id)
      archived = archived.map((p) => (p.guru.id === id ? { ...p, guru: guruRef(FAKE_AHMET) } : p))
      withActive(state.plans.map((p) => (p.guru.id === id ? { ...p, guru: guruRef(FAKE_AHMET) } : p)), state.activePlanId)
      return gurus
    },
    async setPlanGuru({ planId, guruId }) {
      const guru = findGuru(guruId)
      return withActive(state.plans.map((p) => (p.id === planId ? { ...p, guru: guruRef(guru) } : p)), state.activePlanId)
    },
    async previewGuruVoice() {
      return { url: null, reason: 'voice_missing' }
    },
    async greetGuru(i) {
      return { text: `Merhaba, ben ${i.name}.`, lang: i.speaks[0] ?? 'tr', generated: false }
    },
    // Plans written by AI: drafts in memory, moved on by `drafts.step()`.
    async estimatePlan(i) {
      return estimateOf(i)
    },
    async draftPlan(i) {
      if (aiStatus.state !== 'ready') throw new ApiError('invalid_input', 'not_configured')
      if (!estimateOf(i).fits) throw new ApiError('invalid_input', 'over_budget')
      const draft = newDraft(i, null, draftGuru(i))
      drafts = [...drafts, draft]
      emit({ type: 'plan.draft', draft })
      return draft
    },
    async listPlanDrafts(i) {
      return drafts.filter((d) => (i?.planId ? d.planId === i.planId : d.planId === null) && d.status !== 'cancelled')
    },
    async getPlanDraft({ id }) {
      return findDraft(id)
    },
    async cancelPlanDraft({ id }) {
      // As main does: the first unfinished step is marked stopped.
      const draft = findDraft(id)
      const at = draft.steps.findIndex((s) => s.status === 'running' || s.status === 'pending')
      return saveDraft({
        ...draft,
        status: 'cancelled',
        failure: 'cancelled',
        steps: draft.steps.map((s, n): DraftStepDTO => (n === at ? { id: s.id, status: 'failed', error: 'cancelled' } : s)),
      })
    },
    async rewritePlanDraft({ id }) {
      const draft = findDraft(id)
      // "Write it again" keeps the sources; "Continue" runs the failed step and those after it.
      const again = draft.status === 'ready'
      const from = again ? draft.steps.findIndex((s) => s.id !== 'sources') : draft.steps.findIndex((s) => s.status === 'failed')
      const steps = draft.steps.map((s, n): DraftStepDTO => {
        if (n < from || s.status === 'skipped') return s
        return { id: s.id, status: n === from ? 'running' : 'pending' }
      })
      return saveDraft({ ...draft, status: 'writing', failure: null, missingCore: [], steps })
    },
    async discardPlanDraft({ id }) {
      drafts = drafts.filter((d) => d.id !== id)
    },
    async makePlanFromDraft({ draftId, name }) {
      const draft = findDraft(draftId)
      const input = inputs.get(draftId)
      if (draft.status !== 'ready' || !input) throw new ApiError('invalid_input', 'not_ready')
      const plan: PlanDTO = {
        ...FAKE_PLAN,
        id: `00000000-0000-4000-8000-${String(0xa00 + state.plans.length + 1).padStart(12, '0')}`,
        name: name ?? draft.name ?? '',
        customName: name ?? draft.name,
        subject: `gen-${draft.id}`,
        kind: draft.kind,
        topic: draft.topic,
        code: draft.code ?? '',
        origin: 'generated',
        language: draft.language,
        ladder: draft.ladder,
        targetLevel: input.kind === 'topic' ? input.depth : input.targetLevel,
        minutesPerDay: input.minutesPerDay,
        explanationLocale: input.explanationLocale,
        startMode: input.kind === 'language' ? input.start.mode : 'new',
        startLevel: input.kind === 'language' && input.start.mode === 'known' ? input.start.level : null,
        nativeLanguage: input.nativeLanguage,
        purpose: input.purpose ?? null,
        interests: input.interests ?? [],
        targetDate: input.targetDate ?? null,
        progress: { mastered: 0, total: draft.counts.topics, currentLevel: draft.ladder.find((r) => r.state === 'now')?.level ?? '' },
        guru: draft.guru,
        days: input.days ?? EVERY_DAY,
      }
      drafts = drafts.filter((d) => d.id !== draftId)
      const test = input.kind === 'language' && input.start.mode === 'test'
      const activate = state.activePlanId === null || test
      withActive([...state.plans, plan], activate ? plan.id : state.activePlanId)
      return { plan: { ...plan, active: activate }, next: test ? 'placement' : 'today' }
    },
    async writeNextRung({ id }) {
      const plan = state.plans.find((p) => p.id === id)
      if (!plan) throw new ApiError('not_found', `Plan ${id} not found`)
      if (plan.origin !== 'generated') throw new ApiError('invalid_input', 'seed_plan')
      if (aiStatus.state !== 'ready') throw new ApiError('invalid_input', 'not_configured')
      const input: DraftPlanInput = plan.kind === 'topic'
        ? { kind: 'topic', topic: plan.topic ?? '', depth: plan.targetLevel as 'applied', explanationLocale: plan.explanationLocale, nativeLanguage: 'en', minutesPerDay: plan.minutesPerDay }
        : { kind: 'language', language: (plan.language ?? 'de') as 'de', start: { mode: 'new' }, targetLevel: plan.targetLevel as 'B1', explanationLocale: plan.explanationLocale, nativeLanguage: 'en', minutesPerDay: plan.minutesPerDay }
      const draft = newDraft(input, plan.id, plan.guru, plan.ladder)
      drafts = [...drafts, draft]
      emit({ type: 'plan.draft', draft })
      return state.plans
    },
    // Every plan in order, nothing due and no steps: a test gives its own TodayDTO for what it checks.
    // The weekday is `init.weekday`, else the learner's real one.
    async getToday(): Promise<TodayDTO> {
      const weekday = init.weekday ?? weekdayOf(new Date(), currentUser().timeZone)
      const plans = state.plans.map((p) => ({
        planId: p.id,
        today: onDay(p.days, weekday),
        done: false,
        due: 0,
        minutes: p.minutesPerDay,
        next: null,
        steps: [],
        empty: null,
        nextDay: nextOnDay(p.days, weekday),
      }))
      const open = plans.filter((p) => p.today)
      return { weekday, plans, minutes: open.reduce((sum, p) => sum + p.minutes, 0), due: 0 }
    },
    // Swaps with the neighbour; at an end the list comes back unchanged.
    async movePlan({ id, direction }) {
      const at = state.plans.findIndex((p) => p.id === id)
      if (at === -1) throw new ApiError('not_found', `Plan ${id} not found`)
      const to = direction === 'up' ? at - 1 : at + 1
      const other = state.plans[to]
      const plan = state.plans[at]
      if (!other || !plan) return state.plans
      const plans = [...state.plans]
      plans[to] = plan
      plans[at] = other
      return withActive(plans, state.activePlanId)
    },
    // No newer release unless `init.update` names one; dismissing it hides that version.
    async getUpdateStatus() {
      return update && update !== dismissed
        ? { available: true, version: update, install: updateInstall }
        : { available: false, version: null, install: { state: 'manual' } }
    },
    async installUpdate() {
      if (!update || update === dismissed) throw new ApiError('not_found', 'No newer release')
      if (updateInstall.state === 'manual') throw new ApiError('not_ready', 'This update can only be downloaded by hand')
      updateInstall = { state: 'downloading', progress: null }
      return base.getUpdateStatus()
    },
    async restartToUpdate() {
      if (updateInstall.state !== 'ready') throw new ApiError('not_ready', 'No update downloaded')
    },
    async openUpdate() {
      if (!update || update === dismissed) throw new ApiError('not_found', 'No newer release')
    },
    async dismissUpdate({ version }) {
      dismissed = version
      return base.getUpdateStatus()
    },
  }

  const impl: AllemniApi = { ...base, ...overrides }
  const calls = Object.fromEntries(METHODS.map((m) => [m, [] as unknown[]])) as Record<Method, unknown[]>
  const recorded = Object.fromEntries(
    METHODS.map((m) => {
      const call = impl[m] as (input?: unknown) => Promise<unknown>
      const record = (input?: unknown) => {
        calls[m].push(input)
        return call(input)
      }
      return [m, record]
    }),
  ) as unknown as AllemniApi
  return {
    ...recorded,
    calls,
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit,
    drafts: {
      async step() {
        for (const draft of drafts.filter((d) => d.status === 'writing')) saveDraft(stepOn(draft))
        await Promise.resolve()
      },
      async finish() {
        for (let n = 0; n < 12 && drafts.some((d) => d.status === 'writing'); n++) {
          for (const draft of drafts.filter((d) => d.status === 'writing')) saveDraft(stepOn(draft))
        }
        await Promise.resolve()
      },
      list: () => drafts,
    },
  }
}
