import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeTr } from '@allemni/core'
import { type DownloadResult, downloadModel, MODEL, type Model, modelMarker } from './model'

export type { DownloadResult } from './model'
export type EmbedStatus = 'not_downloaded' | 'downloading' | 'ready' | 'failed'
export type EmbedKind = 'query' | 'passage'

export interface Embedder {
  status(): EmbedStatus
  download(onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<DownloadResult>
  /** One unit-length vector per text, in order. Rejects when the model isn't ready. */
  embed(texts: string[], kind: EmbedKind): Promise<Float32Array[]>
  stop(): Promise<void>
}

export interface WorkerRequest {
  id: number
  texts: string[]
}

export type WorkerReply = { id: number; vectors: number[][] } | { id: number; error: string }

/** The slice of Electron's `UtilityProcess` the embedder uses, so tests can stand in for it. */
export interface WorkerPort {
  postMessage(message: WorkerRequest): void
  on(event: 'message', listener: (message: WorkerReply) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  kill(): boolean
}

const BATCH = 16

/** Without a model from main, semantic search is off and search runs in `text` mode. */
export const NO_EMBEDDER: Embedder = {
  status: () => 'not_downloaded',
  download: async () => 'failed',
  embed: async () => {
    throw new Error('search model not ready')
  },
  stop: async () => {},
}

/** e5 was trained with these prefixes; without them queries and passages land in the wrong places. */
export function withPrefix(texts: string[], kind: EmbedKind): string[] {
  return texts.map((t) => `${kind}: ${t}`)
}

export function createEmbedder(a: {
  dir: string
  /** `ALLEMNI_FAKE_EMBED=1`: deterministic vectors, no model, no worker. */
  fake?: boolean
  fetch?: (url: string, init: { signal: AbortSignal }) => Promise<Response>
  /** Starts the utilityProcess worker; called on the first embed, and again after it exits. */
  spawn?: () => WorkerPort
  exists?: (p: string) => boolean
  model?: Model
}): Embedder {
  if (a.fake) return fakeEmbedder()
  const model = a.model ?? MODEL
  const exists = a.exists ?? existsSync
  let downloading = false
  let failed = false
  let worker: WorkerPort | null = null
  let nextId = 0
  const pending = new Map<number, { resolve: (v: number[][]) => void; reject: (e: Error) => void }>()

  function status(): EmbedStatus {
    if (downloading) return 'downloading'
    if (exists(join(a.dir, modelMarker(model)))) return 'ready'
    return failed ? 'failed' : 'not_downloaded'
  }

  function rejectAll(error: Error): void {
    for (const p of pending.values()) p.reject(error)
    pending.clear()
  }

  function port(): WorkerPort {
    if (worker) return worker
    if (!a.spawn) throw new Error('no embedding worker')
    const w = a.spawn()
    w.on('message', (m) => {
      const p = pending.get(m.id)
      if (!p) return
      pending.delete(m.id)
      if ('error' in m) p.reject(new Error(m.error))
      else p.resolve(m.vectors)
    })
    w.on('exit', (code) => {
      if (worker === w) worker = null
      rejectAll(new Error(`embedding worker exited (${code})`))
    })
    worker = w
    return w
  }

  function request(texts: string[]): Promise<number[][]> {
    const w = port()
    const id = nextId++
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      w.postMessage({ id, texts })
    })
  }

  return {
    status,

    async download(onProgress, signal) {
      if (downloading) return 'failed'
      if (!a.fetch) return 'failed'
      downloading = true
      try {
        const result = await downloadModel({ dir: a.dir, model, fetch: a.fetch, onProgress, signal })
        failed = result === 'failed' || result === 'checksum_mismatch'
        return result
      } finally {
        downloading = false
      }
    },

    async embed(texts, kind) {
      if (status() !== 'ready') throw new Error('search model not ready')
      const prefixed = withPrefix(texts, kind)
      const out: Float32Array[] = []
      for (let i = 0; i < prefixed.length; i += BATCH) {
        for (const v of await request(prefixed.slice(i, i + BATCH))) out.push(Float32Array.from(v))
      }
      return out
    },

    async stop() {
      const w = worker
      worker = null
      rejectAll(new Error('embedding stopped'))
      w?.kill()
    },
  }
}

/**
 * Hashes each word and its prefixes into the 384 dimensions, so "evde" shares "ev" with "ev"
 * the way Turkish suffixes share a stem. Deterministic, for tests and e2e.
 */
export function fakeEmbedder(): Embedder {
  return {
    status: () => 'ready',
    download: async () => 'ok',
    embed: async (texts) => texts.map(fakeVector),
    stop: async () => {},
  }
}

function fakeVector(text: string): Float32Array {
  const v = new Float32Array(MODEL.dimensions)
  for (const word of normalizeTr(text).split(/[\s']+/u).filter(Boolean)) {
    for (let end = Math.min(2, word.length); end <= word.length; end++) {
      const bucket = fnv1a(word.slice(0, end)) % MODEL.dimensions
      v[bucket] = (v[bucket] ?? 0) + 1
    }
  }
  const norm = Math.hypot(...v)
  if (norm === 0) {
    v[0] = 1
    return v
  }
  return v.map((x) => x / norm)
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (const ch of s) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}
