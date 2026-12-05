import { createHash, randomUUID } from 'node:crypto'
import { open, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SttError as TranscribeError, SttProvider } from '@allemni/contract'
import type { Runner } from '../proc'
import type { ElevenLabs } from './elevenlabs'
import { parseWav } from './wav'

/** Pinned from the Git LFS pointer at https://huggingface.co/ggerganov/whisper.cpp/raw/main/ggml-small-q5_1.bin */
export const MODEL = {
  file: 'ggml-small-q5_1.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
  sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
  bytes: 190_085_487,
}

export type SttStatus = 'ready' | 'not_installed' | 'model_missing' | 'downloading'
export type SttError = 'not_ready' | 'bad_audio' | 'failed'
export type DownloadResult = 'ok' | 'checksum_mismatch' | 'failed' | 'aborted'

export interface Stt {
  status(): SttStatus
  transcribe(wav: Uint8Array, lang: string): Promise<{ text: string } | { error: SttError }>
  downloadModel(onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<DownloadResult>
}

const WHISPER_PATHS = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli']
const TIMEOUT_MS = 60_000

export function findWhisper(exists: (p: string) => boolean): string | null {
  return WHISPER_PATHS.find(exists) ?? null
}

/** Flags from whisper.cpp examples/cli/cli.cpp: plain text on stdout, no timestamps, no model/system logs. */
export function WHISPER_ARGS(model: string, lang: string, wav: string): string[] {
  return ['-m', model, '-l', lang, '-f', wav, '--no-timestamps', '--no-prints']
}

/** whisper marks non-speech as `[BLANK_AUDIO]`, `[MUSIC]`, `(music)` and the like; none of it is the learner's words. */
function spokenText(stdout: string): string {
  return stdout.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
}

export function createStt(a: {
  runner: Runner
  exists: (p: string) => boolean
  modelDir: string
  tmpDir: string
  fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>
  model?: typeof MODEL
}): Stt {
  const model = a.model ?? MODEL
  const modelPath = join(a.modelDir, model.file)
  let downloading = false

  function status(): SttStatus {
    if (!findWhisper(a.exists)) return 'not_installed'
    if (downloading) return 'downloading'
    return a.exists(modelPath) ? 'ready' : 'model_missing'
  }

  async function transcribe(wav: Uint8Array, lang: string): Promise<{ text: string } | { error: SttError }> {
    const whisper = findWhisper(a.exists)
    if (!whisper || status() !== 'ready') return { error: 'not_ready' }
    if (!parseWav(wav)) return { error: 'bad_audio' }
    if (!/^[a-z]{2,3}$/.test(lang)) return { error: 'failed' }

    const file = join(a.tmpDir, `${randomUUID()}.wav`)
    try {
      await mkdir(a.tmpDir, { recursive: true })
      await writeFile(file, wav, { mode: 0o600 })
      const res = await a.runner(whisper, WHISPER_ARGS(modelPath, lang, file), { timeoutMs: TIMEOUT_MS })
      return res.code === 0 ? { text: spokenText(res.stdout) } : { error: 'failed' }
    } catch {
      return { error: 'failed' }
    } finally {
      await rm(file, { force: true })
    }
  }

  async function downloadModel(onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<DownloadResult> {
    if (downloading) return 'failed'
    downloading = true
    const part = `${modelPath}.part`
    try {
      await mkdir(a.modelDir, { recursive: true })
      const res = await a.fetch(model.url, { signal })
      if (!res.ok || !res.body) return 'failed'
      const total = Number(res.headers.get('content-length')) || model.bytes
      const hash = createHash('sha256')
      const out = await open(part, 'w', 0o600)
      try {
        const reader = res.body.getReader()
        let done = 0
        for (let r = await reader.read(); !r.done; r = await reader.read()) {
          if (signal.aborted) {
            await reader.cancel()
            break
          }
          hash.update(r.value)
          await out.write(r.value)
          done += r.value.length
          onProgress(done, total)
        }
      } finally {
        await out.close()
      }
      if (signal.aborted) return 'aborted'
      if (hash.digest('hex') !== model.sha256) return 'checksum_mismatch'
      await rename(part, modelPath)
      return 'ok'
    } catch {
      return signal.aborted ? 'aborted' : 'failed'
    } finally {
      await rm(part, { force: true })
      downloading = false
    }
  }

  return { status, transcribe, downloadModel }
}

/** The learner's choice first, the other provider as a backup; only providers that can run now. */
export function sttOrder(chosen: SttProvider, ready: Record<SttProvider, boolean>): SttProvider[] {
  const backup: SttProvider = chosen === 'whisper' ? 'elevenlabs' : 'whisper'
  return [chosen, backup].filter((p) => ready[p])
}

const SCRIBE_ERRORS = { no_key: 'not_ready', bad_key: 'bad_key', quota: 'quota', offline: 'offline', failed: 'failed' } as const

/** ElevenLabs Scribe behind the same shape as whisper; only the recorder's WAV is sent. */
export function scribe(eleven: Pick<ElevenLabs, 'stt'>) {
  return async (wav: Uint8Array, lang: string): Promise<{ text: string } | { error: TranscribeError }> => {
    if (!parseWav(wav)) return { error: 'bad_audio' }
    const result = await eleven.stt(wav, lang)
    return typeof result === 'string' ? { text: result } : { error: SCRIBE_ERRORS[result.error] }
  }
}
