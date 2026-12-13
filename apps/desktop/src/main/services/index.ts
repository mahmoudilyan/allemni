import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type AllemniApi } from '@allemni/contract'
import type { Pregen } from '../ai/pregen'
import type { Fetch } from '../library/free/download'
import { ensureYtDlp, type YtDlpPin } from '../library/ytdlp-bin'
import { aiSettingsApi } from './ai-settings'
import type { ServiceContext } from './context'
import type { PhoneApi } from './phone'
import { gurusApi } from './gurus'
import { learningApi } from './learning'
import { type MaterialsDeps, materialsApi } from './materials'
import { type LibraryDeps, libraryApi } from './library'
import { memoryApi } from './memory'
import { placementApi } from './placement'
import { plansApi } from './plans'
import { practiceApi } from './practice'
import { searchModelApi } from './search-model'
import { type ClipsFor, clipTopics, createPlanDrafts, type PlanDrafts } from './drafts'
import { createJourney } from './journey'
import { createPlanSetup, type MatchJourney, type PlanSetup, suggestedChannels } from './setup'
import { talkApi } from './talk'
import { todayApi } from './today'
import { taskApi } from './task'
import { type UpdateSource, updateApi } from './update'
import { userApi } from './user'
import { voiceApi } from './voice'
import { avatarApi } from './avatar'
import { lessonAskApi } from './lesson-ask'
import { type JourneyClips, watchApi } from './watch'
import { weeklyApi } from './weekly'
import { defaultYouTubeDeps, ingestYouTube, youtubeApi, type YouTubeDeps } from './youtube'

export { createContext, type ServiceContext } from './context'
export { type ContentProvider, nodeContentProvider } from './content'
export { type ExplanationPayload, generatedContentProvider } from './content'
export { type CardFace, cardFaces, recordMistakeWithCard } from './practice'
export { ensureSeedGraph, SEED } from './seed'
export { ensurePresetGurus, resolveGuru } from './gurus'
export { createPhone, fileFlagStore, PHONE_PORT, type PhoneDeps } from './phone'
export { findPassages } from './library'
export { requireUser } from './user'
export { type AudioPrefetch, voiceApi } from './voice'
export { type MatchJourney, type PlanSetup } from './setup'
export { type ClipsFor, type PlanDrafts } from './drafts'
export { type JourneyClip, type JourneyClips } from './watch'

const IDLE_PREGEN: Pregen = { kick() {}, async stop() {} }

type PendingMethod =
  | 'speak'
  | 'getVoiceStatus'
  | 'transcribe'
  | 'downloadSttModel'
  | 'cancelSttDownload'
  | 'getPhoneStatus'
  | 'setPhoneAccess'
  | 'createPairingCode'
  | 'revokeDevice'

// Placeholders until the voice (Plan 4 Task 5) and phone (Task 7) services land.
function pendingApi(): Pick<AllemniApi, PendingMethod> {
  const notYet = async (): Promise<never> => {
    throw new ApiError('internal', 'Not available yet')
  }
  return {
    speak: notYet,
    getVoiceStatus: notYet,
    transcribe: notYet,
    downloadSttModel: notYet,
    cancelSttDownload: notYet,
    getPhoneStatus: notYet,
    setPhoneAccess: notYet,
    createPairingCode: notYet,
    revokeDevice: notYet,
  }
}

/** Where the app keeps its own yt-dlp and how it downloads it; T3's matcher plugs in as `matchJourney`. */
export interface SetupWiring {
  binDir: string
  fetch: Fetch
  /** The release to download; the pinned yt-dlp when left out. */
  pin?: YtDlpPin
  matchJourney?: MatchJourney
  pollMs?: number
}

/** Without main's wiring there is no network: a missing yt-dlp fails to download, never reaching GitHub. */
const OFFLINE_SETUP: SetupWiring = {
  binDir: join(tmpdir(), 'allemni', 'bin'),
  fetch: async () => Promise.reject(new TypeError('offline')),
}

export interface ServiceOptions {
  pregen?: Pregen
  phone?: PhoneApi
  library?: Partial<LibraryDeps>
  youtube?: YouTubeDeps
  materials?: Partial<MaterialsDeps>
  setup?: SetupWiring
  /** Where the Watch page reads a plan's matched clips; the journey matcher's stored picks when left out. */
  journeyClips?: JourneyClips
  /** How long sources must stop changing before every plan is matched again; tests shorten it. */
  journey?: { rematchMs?: number }
  /** How a draft counts the topics with clips; the learner's indexed captions when left out. */
  drafts?: { clipsFor?: ClipsFor }
  /** Main's update checker; without it there is never a newer release. */
  update?: UpdateSource
}

/** `pregen` is what completing a session kicks; main passes the real one, tests may leave it idle. `library` carries main's file dialog. */
export function createApi(ctx: ServiceContext, a: ServiceOptions = {}): AllemniApi {
  return createServices(ctx, a).api
}

/** The api, plus the plan setup and plan draft runners main resumes on launch and stops on quit. */
export function createServices(ctx: ServiceContext, a: ServiceOptions = {}): { api: AllemniApi; planSetup: PlanSetup; drafts: PlanDrafts } {
  const youtubeDeps = a.youtube ?? defaultYouTubeDeps()
  const journey = createJourney(ctx, { channels: youtubeDeps.channels, rematchMs: a.journey?.rematchMs })
  const youtube = youtubeApi(ctx, { ...youtubeDeps, sourcesChanged: journey.schedule })
  const materials = materialsApi(ctx, { ...a.materials, sourcesChanged: journey.schedule })
  const wiring = a.setup ?? OFFLINE_SETUP
  const planSetup = createPlanSetup(ctx, {
    // The youtube finder already looked for Homebrew's and the app's own copy (or the fake), so only the download is left.
    async ytDlp({ onProgress, signal }) {
      const found = youtubeDeps.ytDlp()
      return found ? { path: found } : ensureYtDlp({ dir: wiring.binDir, fetch: wiring.fetch, pin: wiring.pin, onProgress, signal, exists: () => false })
    },
    async indexChannel({ sourceId, url, language, ytDlp }) {
      await ingestYouTube(ctx, youtubeDeps.tmpDir, { sourceId, ytDlp, url, auto: false, language })
    },
    materials,
    matchJourney: wiring.matchJourney ?? journey.match,
    channels: suggestedChannels(youtubeDeps.channels),
    pollMs: wiring.pollMs,
  })
  const drafts = createPlanDrafts(ctx, { clipsFor: a.drafts?.clipsFor ?? clipTopics(ctx), setup: planSetup, journey: journey.schedule })
  // Consolidating a plan's memory may start writing its next rung.
  ctx.laterRungs.writeIfDue = drafts.writeIfDue
  const api = {
    ...pendingApi(),
    ...a.phone,
    ...userApi(ctx),
    ...learningApi(ctx),
    ...todayApi(ctx),
    ...aiSettingsApi(ctx),
    ...placementApi(ctx),
    ...practiceApi(ctx),
    ...talkApi(ctx),
    ...taskApi(ctx),
    ...weeklyApi(ctx),
    ...memoryApi(ctx, a.pregen ?? IDLE_PREGEN),
    ...voiceApi(ctx),
    ...avatarApi(ctx),
    ...lessonAskApi(ctx),
    ...plansApi(ctx, planSetup, journey.schedule),
    ...gurusApi(ctx),
    ...searchModelApi(ctx),
    ...libraryApi(ctx, { ...a.library, sourcesChanged: journey.schedule }),
    ...youtube,
    ...materials,
    ...planSetup.api,
    ...drafts.api,
    ...watchApi(ctx, a.journeyClips ?? journey.clips),
    ...journey.api,
    ...updateApi(a.update),
  } satisfies AllemniApi
  return { api, planSetup, drafts }
}
