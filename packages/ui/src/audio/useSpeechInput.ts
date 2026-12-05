import type { SttError } from '@allemni/contract'
import { useEffect, useRef, useState } from 'react'
import { useApi } from '../app/ApiProvider'
import { recordWav, type Recorder } from './recordWav'

export type SpeechState = 'idle' | 'recording' | 'transcribing'
export type SpeechError = 'denied' | 'not_ready' | 'empty' | 'failed' | 'quota' | 'offline' | 'bad_key'

// After these the same recording is worth sending again, so it is kept for retry().
export const RETRYABLE: ReadonlySet<SttError> = new Set(['failed', 'quota', 'offline'])

/** Longest recording; the STT route rejects more than 30 s of audio. */
export const MAX_RECORDING_SECONDS = 30
/** recordWav's header; a WAV no longer than this holds no samples. */
const WAV_HEADER_BYTES = 44

export type SpeechInput = {
  state: SpeechState
  error: SpeechError | null
  start(): void
  /** Stops, transcribes and hands the text to onText; null when there was nothing to hand over. */
  stop(): Promise<string | null>
  /** A recording that failed to transcribe is kept until the next one; retry() sends it again. */
  canRetry: boolean
  retry(): Promise<string | null>
}

// The browser and Electron both name a refused microphone NotAllowedError; Safari has used SecurityError.
export const isDenied = (error: unknown) => error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')

/** Push-to-talk: `lang` omitted means the graph's target language. `onText` also receives what stop() resolves to. */
export function useSpeechInput(lang: string | undefined, onText?: (text: string) => void): SpeechInput {
  const api = useApi()
  const [state, setState] = useState<SpeechState>('idle')
  const [error, setError] = useState<SpeechError | null>(null)
  const [kept, setKept] = useState<Uint8Array<ArrayBuffer> | null>(null)
  // The recorder while the microphone opens or records; null otherwise.
  const recorder = useRef<Promise<Recorder> | null>(null)
  const latest = useRef({ stop, onText })
  useEffect(() => {
    latest.current = { stop, onText }
  })

  // A screen left mid-recording must not keep the microphone on.
  useEffect(
    () => () => {
      recorder.current?.then((r) => r.stop()).catch(() => undefined)
      recorder.current = null
    },
    [],
  )

  function start() {
    if (recorder.current || state === 'transcribing') return
    setError(null)
    setKept(null)
    setState('recording')
    const opening = recordWav({ maxSeconds: MAX_RECORDING_SECONDS, onLimit: () => void latest.current.stop() })
    recorder.current = opening
    opening.catch((cause: unknown) => {
      if (recorder.current === opening) recorder.current = null
      setState('idle')
      setError(isDenied(cause) ? 'denied' : 'failed')
    })
  }

  async function stop(): Promise<string | null> {
    const opening = recorder.current
    if (!opening) return null
    recorder.current = null
    let open: Recorder
    try {
      open = await opening
    } catch {
      return null
    }
    setState('transcribing')
    let audio: Uint8Array<ArrayBuffer>
    try {
      audio = await open.stop()
    } catch {
      setError('failed')
      setState('idle')
      return null
    }
    // Stopped before the microphone delivered any sound: nothing was said, and nothing is sent.
    if (audio.byteLength <= WAV_HEADER_BYTES) {
      setError('empty')
      setState('idle')
      return null
    }
    return send(audio)
  }

  async function send(audio: Uint8Array<ArrayBuffer>): Promise<string | null> {
    setState('transcribing')
    setError(null)
    setKept(null)
    try {
      const result = await api.transcribe(lang ? { audio, lang } : { audio })
      if (result.text === null) {
        setError(result.reason === 'bad_audio' ? 'failed' : result.reason)
        if (RETRYABLE.has(result.reason)) setKept(audio)
        return null
      }
      const text = result.text.trim()
      if (text === '') {
        setError('empty')
        return null
      }
      latest.current.onText?.(text)
      return text
    } catch {
      setError('failed')
      setKept(audio)
      return null
    } finally {
      setState('idle')
    }
  }

  async function retry(): Promise<string | null> {
    if (!kept || state !== 'idle') return null
    return send(kept)
  }

  return { state, error, start, stop, canRetry: kept !== null, retry }
}

/** Adds dictated text after what the learner already typed, so dictation never wipes an edit. */
export function appendTranscript(current: string, transcript: string): string {
  const kept = current.trimEnd()
  return kept === '' ? transcript : `${kept} ${transcript}`
}
