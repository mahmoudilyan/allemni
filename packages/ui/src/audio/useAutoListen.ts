import { useQuery } from '@tanstack/react-query'
import type { EndSilenceMs } from '@allemni/contract'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useApi } from '../app/ApiProvider'
import { listen } from './recordWav'
import { useAudio, VOICE_SETTINGS_KEY, useVoiceStatus } from './useAudio'
import { isDenied, type SpeechError } from './useSpeechInput'

/** Hands-free practice: `on` once the learner left it on and speech input can run; undefined while loading. */
export function useHandsFreeSettings(): { on: boolean; endSilenceMs: EndSilenceMs } | undefined {
  const api = useApi()
  const status = useVoiceStatus()
  // Saves update this cache directly, so every practice spot shares one fetch instead of asking per card.
  const settings = useQuery({ queryKey: VOICE_SETTINGS_KEY, queryFn: () => api.getVoiceSettings(), staleTime: Infinity }).data
  if (!status || !settings) return undefined
  return { on: settings.handsFree && status.sttReady, endSilenceMs: settings.endSilenceMs }
}

// Mics waiting on a cue that is not app audio (a YouTube clip), by the cue's key.
const waiting = new Map<string, Set<() => void>>()

/** Says the cue `key` has played; true when a mic was waiting on it, so a "Your turn" prompt is worth showing. */
export function endCue(key: string): boolean {
  const mics = waiting.get(key)
  if (!mics?.size) return false
  mics.forEach((open) => open())
  return true
}

export type AutoListenState = 'idle' | 'listening' | 'hearing' | 'transcribing'

export type AutoListen = {
  state: AutoListenState
  error: SpeechError | null
  start(): void
  stop(): void
}

// A window left in the background this long closes the microphone.
const BACKGROUND_MS = 30_000

/**
 * One hands-free attempt: the mic opens when the cue (an app clip's text or src, or a key passed to endCue) ends,
 * closes on the learner's pause, and hands the transcript to onText. Nothing opens until start() or the cue.
 */
export function useAutoListen(o: { lang: string; endSilenceMs: number; cue?: string; onText(text: string): void }): AutoListen {
  const api = useApi()
  const audio = useAudio()
  const [state, setState] = useState<AutoListenState>('idle')
  const [error, setError] = useState<SpeechError | null>(null)
  // The attempt in flight, from opening the mic to the transcript; aborting it drops both.
  const attempt = useRef<AbortController | null>(null)

  async function run(controller: AbortController) {
    setError(null)
    setState('listening')
    try {
      const wav = await listen({ endSilenceMs: o.endSilenceMs, signal: controller.signal, onStart: () => setState('hearing') })
      if (wav === null || controller.signal.aborted) return
      setState('transcribing')
      const result = await api.transcribe({ audio: wav, lang: o.lang })
      if (controller.signal.aborted) return
      const text = result.text?.trim()
      if (result.text === null) setError(result.reason === 'bad_audio' ? 'failed' : result.reason)
      else if (!text) setError('empty')
      else o.onText(text)
    } catch (cause) {
      if (!controller.signal.aborted) setError(isDenied(cause) ? 'denied' : 'failed')
    } finally {
      if (attempt.current === controller) {
        attempt.current = null
        setState('idle')
      }
    }
  }

  function start() {
    if (attempt.current) return
    const controller = new AbortController()
    attempt.current = controller
    void run(controller)
  }

  function stop() {
    attempt.current?.abort()
    attempt.current = null
    setState('idle')
  }

  const micOpen = state === 'listening' || state === 'hearing'

  // Half-duplex: a clip that starts closes the mic; the cue's own end opens it.
  const previous = useRef(audio.playing)
  const onPlaying = useEffectEvent((playing: string | null, was: string | null) => {
    if (playing !== null) {
      if (micOpen) stop()
    } else if (o.cue !== undefined && was === o.cue) start()
  })
  useEffect(() => {
    const was = previous.current
    previous.current = audio.playing
    onPlaying(audio.playing, was)
  }, [audio.playing])

  const onCue = useEffectEvent(() => start())
  useEffect(() => {
    if (o.cue === undefined) return
    const cue = o.cue
    const mics = waiting.get(cue) ?? new Set()
    const open = () => onCue()
    waiting.set(cue, mics.add(open))
    return () => {
      mics.delete(open)
      if (mics.size === 0) waiting.delete(cue)
    }
  }, [o.cue])

  const closeInBackground = useEffectEvent(() => {
    if (micOpen) stop()
  })
  useEffect(() => {
    if (!micOpen) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onBlur = () => {
      clearTimeout(timer)
      timer = setTimeout(closeInBackground, BACKGROUND_MS)
    }
    const onFocus = () => clearTimeout(timer)
    const onVisibility = () => document.hidden && closeInBackground()
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [micOpen])

  // Leaving the screen closes the mic.
  useEffect(() => () => attempt.current?.abort(), [])

  return { state, error, start, stop }
}
