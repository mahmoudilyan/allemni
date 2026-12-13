import type { AppEvent } from '@allemni/contract'
import { type Graph } from '@allemni/core'
import { activeGraphId, type Db, type GoalRow, loadGraph } from '@allemni/db'
import { type AiRuntime, createAiRuntime } from '../ai/runtime'
import type { SecretStore } from '../ai/secrets'
import { type ElevenLabs, NO_ELEVENLABS } from '../audio/elevenlabs'
import { type GoogleTts, NO_GOOGLE_TTS } from '../audio/google'
import { NO_SIMLI, type Simli } from '../audio/simli'
import { desktopAudioUrl } from '../audio/protocol'
import type { Stt } from '../audio/stt'
import type { createTts } from '../audio/tts'
import { type Embedder, NO_EMBEDDER } from '../embed/embedder'
import { createIndexer, type Indexer } from '../library/indexer'
import { type ContentProvider, generatedContentProvider } from './content'
import { ensurePresetGurus } from './gurus'
import { ensureSeedGraph } from './seed'
import { type AudioPrefetch, createAudioPrefetch, currentTtsChoice } from './voice'

export type Tts = Pick<ReturnType<typeof createTts>, 'voices' | 'synthesize'>

/** Without engines from main there is no voice and no speech input; the play and mic buttons hide. */
const NO_TTS: Tts = { voices: async () => [], synthesize: async () => ({ error: 'voice_missing' }) }
const NO_STT: Stt = {
  status: () => 'not_installed',
  transcribe: async () => ({ error: 'not_ready' }),
  downloadModel: async () => 'failed',
}

export interface ServiceContext {
  db: Db
  clock: () => Date
  content: ContentProvider
  ai: AiRuntime
  tts: Tts
  stt: Stt
  /** Where the ElevenLabs and Google keys live; null without main's safeStorage (tests), so no key can be saved. */
  secrets: SecretStore | null
  /** The ElevenLabs client, reading its key from `secrets`. */
  eleven: ElevenLabs
  /** The Google Cloud Text-to-Speech client, reading its key from `secrets`. */
  google: GoogleTts
  /** The Simli client behind the video tutor, reading its key from `secrets`. */
  simli: Simli
  /** Clips synthesized ahead of the session step that plays them. */
  prefetch: AudioPrefetch
  /** Where this surface plays a cached clip from: `allemni-audio://` on the Mac, `/audio/` over HTTP. */
  audioUrl: (key: string) => string
  /** Pushes an event to the renderer. Without a window, events are dropped. */
  emit: (e: AppEvent) => void
  /** The active plan's graph; the seed before the first plan. Cached per graph id. */
  graph: () => Promise<LoadedGraph>
  /** Any plan's graph. */
  graphOf: (goal: Pick<GoalRow, 'graphId'>) => Promise<LoadedGraph>
  /** The bundled Turkish course: onboarding, the offline fallback and the critic's reference. */
  seed: () => Promise<LoadedGraph>
  /** Drops a cached graph after nodes were appended to it. */
  graphChanged: (graphId: string) => void
  /** Local multilingual embeddings for library search. */
  embedder: Embedder
  /** Embeds new library chunks in the background; kick it after an add. */
  indexer: Indexer
  /** The preset Gurus' row ids by preset id ('ahmet'), put in place once at start. */
  presets: () => Promise<Record<string, string>>
  /** Where `consolidate` asks for a generated plan's next rung; the plan drafts service fills it in, and it does nothing until then. */
  laterRungs: { writeIfDue: (goalId: string) => Promise<void> }
}

export interface LoadedGraph {
  graphId: string
  graph: Graph
}

export async function createContext(a: {
  db: Db
  clock?: () => Date
  content?: ContentProvider
  ai?: AiRuntime
  tts?: Tts
  stt?: Stt
  secrets?: SecretStore
  eleven?: ElevenLabs
  google?: GoogleTts
  simli?: Simli
  audioUrl?: (key: string) => string
  emit?: (e: AppEvent) => void
  embedder?: Embedder
}): Promise<ServiceContext> {
  const { graphId: seedId } = await ensureSeedGraph(a.db)
  const presets = await ensurePresetGurus(a.db)
  const clock = a.clock ?? (() => new Date())
  const loaded = new Map<string, Promise<LoadedGraph>>()
  function graphOf({ graphId }: Pick<GoalRow, 'graphId'>): Promise<LoadedGraph> {
    let graph = loaded.get(graphId)
    if (!graph) {
      graph = loadGraph(a.db, graphId).then((g) => ({ graphId, graph: g }))
      loaded.set(graphId, graph)
      // A failed read is not cached, so the next call tries again.
      void graph.catch(() => loaded.delete(graphId))
    }
    return graph
  }
  const activeId = async (): Promise<string> => (await activeGraphId(a.db)) ?? seedId
  const graph = async (): Promise<LoadedGraph> => graphOf({ graphId: await activeId() })
  const tts = a.tts ?? NO_TTS
  const emit = a.emit ?? (() => {})
  const embedder = a.embedder ?? NO_EMBEDDER
  return {
    db: a.db,
    clock,
    content: a.content ?? generatedContentProvider({ db: a.db, graphId: activeId }),
    // Without a runtime from main there is no key storage, so AI stays off.
    ai: a.ai ?? (await createAiRuntime({ db: a.db, clock })),
    tts,
    stt: a.stt ?? NO_STT,
    secrets: a.secrets ?? null,
    eleven: a.eleven ?? NO_ELEVENLABS,
    google: a.google ?? NO_GOOGLE_TTS,
    simli: a.simli ?? NO_SIMLI,
    // Prefetched clips use the same voice as `speak` (the active plan's Guru, else Settings), so the session plays them from the cache.
    prefetch: createAudioPrefetch({ synthesize: async (text, lang) => tts.synthesize(text, lang, await currentTtsChoice(a.db, a.secrets ?? null, lang)) }),
    audioUrl: a.audioUrl ?? desktopAudioUrl,
    emit,
    graph,
    graphOf,
    seed: () => graphOf({ graphId: seedId }),
    graphChanged: (graphId) => {
      loaded.delete(graphId)
    },
    embedder,
    indexer: createIndexer({ db: a.db, embedder, emit }),
    presets: async () => presets,
    laterRungs: { writeIfDue: async () => {} },
  }
}
