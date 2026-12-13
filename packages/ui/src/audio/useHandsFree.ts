import type { TranscribeDTO } from '@allemni/contract'
import { canSpeak, speakableText } from '@allemni/core'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useApi } from '../app/ApiProvider'
import { listen } from './recordWav'
import { useAudio } from './useAudio'
import { isDenied, RETRYABLE, type SpeechError } from './useSpeechInput'

/**
 * `listening` and `hearing` are the only states with the microphone open. `waiting` is the tutor writing its reply;
 * `speaking` is the reply playing. `off` with an error is a refused microphone, where typing takes over.
 */
export type HandsFreeState = 'off' | 'listening' | 'hearing' | 'transcribing' | 'waiting' | 'speaking' | 'paused' | 'error'
export type HandsFreeError = Exclude<SpeechError, 'empty'>

/** The tutor's answer to a turn; `last` ends hands-free once it has been said. */
export type HandsFreeReply = { text: string; last: boolean }

export type HandsFreeOptions = {
  /** The spoken language, for speech-to-text. */
  lang: string
  /** The pause that ends a turn. */
  endSilenceMs: number
  speakReplies: boolean
  /**
   * Full duplex: the microphone stays open while a reply plays, and speaking over it silences the reply and takes the
   * turn, as on a call. Off, the microphone opens only once the reply has finished.
   */
  bargeIn?: boolean
  /** Sends the heard turn; null when it could not be sent, and the learner simply says it again. */
  onUtterance(text: string): Promise<HandsFreeReply | null>
}

export type HandsFree = {
  state: HandsFreeState
  error: HandsFreeError | null
  /** The last turn as speech-to-text heard it. */
  heard: string | null
  /** The microphone stays open over replies, so the learner can cut in. */
  bargeIn?: boolean
  /** `opening` is a tutor line to say before the first listen. Does nothing while hands-free runs. */
  start(opening?: string): void
  pause(): void
  resume(): void
  stop(): void
}

// Two failed transcriptions in a row stop the loop: a spent quota or a lost connection must not spin.
const MAX_FAILURES = 2
// The room's echo of the tutor's voice dies down before the microphone opens again.
const REARM_MS = 300
// A window left in the background this long closes the microphone.
const BACKGROUND_MS = 30_000

// Over the tutor's voice the bar is higher: echo cancellation leaves a residue, so only clearly louder, longer
// sound is the learner cutting in.
const BARGE_IN_VAD = { startDb: 20, startMs: 300 }

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A conversation with no buttons: listen, send what was heard, say the reply, listen again. */
export function useHandsFree(options: HandsFreeOptions): HandsFree {
  const api = useApi()
  const audio = useAudio()
  const [state, setState] = useState<HandsFreeState>('off')
  const [error, setError] = useState<HandsFreeError | null>(null)
  const [heard, setHeard] = useState<string | null>(null)
  // The running loop; aborting it ends the loop wherever it waits.
  const run = useRef<AbortController | null>(null)
  // The open microphone, closed on its own when another clip starts.
  const mic = useRef<AbortController | null>(null)
  // A reply hands-free is saying; leaving or stopping silences it, and only it.
  const saying = useRef(false)
  const latest = useRef({ options, audio })
  useEffect(() => {
    latest.current = { options, audio }
  })

  /**
   * Plays nothing itself: listens while the reply already playing runs, and resolves with what the learner said over
   * it, or null when the reply ended (or was skipped) with no one cutting in.
   */
  async function listenOver(signal: AbortSignal): Promise<Uint8Array<ArrayBuffer> | null> {
    const opened = new AbortController()
    const close = () => opened.abort()
    signal.addEventListener('abort', close, { once: true })
    let cutIn = false
    void latest.current.audio.idle().then(() => cutIn || opened.abort())
    try {
      return await listen({
        endSilenceMs: latest.current.options.endSilenceMs,
        vad: BARGE_IN_VAD,
        signal: opened.signal,
        onStart: () => {
          if (signal.aborted) return
          cutIn = true
          saying.current = false
          latest.current.audio.stop()
          setState('hearing')
        },
      })
    } catch {
      // A microphone that will not open here is reported by the ordinary listen after the reply.
      await latest.current.audio.idle()
      return null
    } finally {
      signal.removeEventListener('abort', close)
    }
  }

  async function loop(signal: AbortSignal, opening: string | undefined) {
    let reply: HandsFreeReply | null = opening === undefined ? null : { text: opening, last: false }
    let failures = 0
    const fail = (reason: HandsFreeError, next: HandsFreeState) => {
      run.current = null
      setError(reason)
      setState(next)
    }

    while (!signal.aborted) {
      // What the learner said over the reply, cutting it short.
      let wav: Uint8Array<ArrayBuffer> | null = null
      if (reply && latest.current.options.speakReplies && canSpeak(reply.text)) {
        setState('speaking')
        saying.current = true
        void latest.current.audio.play(speakableText(reply.text))
        // The closing line is said whole: the conversation is over, so there is nothing to cut in on.
        if (latest.current.options.bargeIn && !reply.last) wav = await listenOver(signal)
        else await latest.current.audio.idle()
        saying.current = false
        if (signal.aborted) return
      }
      if (reply?.last) {
        run.current = null
        setState('off')
        return
      }
      reply = null

      if (wav === null) {
        // Whatever the app is playing finishes, and its echo fades, before the microphone opens.
        await latest.current.audio.idle()
        await delay(REARM_MS)
        if (signal.aborted) return

        setState('listening')
        const opened = new AbortController()
        const close = () => opened.abort()
        signal.addEventListener('abort', close, { once: true })
        mic.current = opened
        try {
          wav = await listen({
            endSilenceMs: latest.current.options.endSilenceMs,
            signal: opened.signal,
            onStart: () => signal.aborted || setState('hearing'),
          })
        } catch (cause) {
          if (signal.aborted) return
          if (isDenied(cause)) fail('denied', 'off')
          else fail('failed', 'error')
          return
        } finally {
          mic.current = null
          signal.removeEventListener('abort', close)
        }
        if (signal.aborted) return
        // A clip started and closed the microphone before the learner finished: listen again after it.
        if (wav === null) continue
      }

      setState('transcribing')
      let result: TranscribeDTO
      try {
        result = await api.transcribe({ audio: wav, lang: latest.current.options.lang })
      } catch {
        result = { text: null, reason: 'failed' }
      }
      if (signal.aborted) return
      if (result.text === null) {
        const reason = result.reason === 'bad_audio' ? 'failed' : result.reason
        failures++
        if (!RETRYABLE.has(reason) || failures >= MAX_FAILURES) {
          fail(reason, 'error')
          return
        }
        continue
      }
      failures = 0
      const text = result.text.trim()
      if (text === '') continue

      setHeard(text)
      setState('waiting')
      reply = await latest.current.options.onUtterance(text).catch(() => null)
    }
  }

  function begin(opening?: string) {
    run.current?.abort()
    const controller = new AbortController()
    run.current = controller
    setError(null)
    void loop(controller.signal, opening)
  }

  function halt(next: HandsFreeState) {
    run.current?.abort()
    run.current = null
    if (saying.current) {
      saying.current = false
      latest.current.audio.stop()
    }
    setState(next)
  }

  // A clip the learner plays mid-listen closes the microphone; the loop reopens it once the clip ends.
  useEffect(() => {
    if (audio.playing !== null) mic.current?.abort()
  }, [audio.playing])

  const pauseInBackground = useEffectEvent(() => {
    if (run.current) halt('paused')
  })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onBlur = () => {
      clearTimeout(timer)
      timer = setTimeout(pauseInBackground, BACKGROUND_MS)
    }
    const onFocus = () => clearTimeout(timer)
    const onVisibility = () => document.hidden && pauseInBackground()
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Leaving the screen closes the microphone and silences the reply.
  useEffect(
    () => () => {
      run.current?.abort()
      run.current = null
      if (saying.current) latest.current.audio.stop()
    },
    [],
  )

  return {
    state,
    error,
    heard,
    bargeIn: options.bargeIn === true,
    start: (opening) => {
      if (run.current === null) begin(opening)
    },
    pause: () => halt('paused'),
    resume: () => begin(),
    stop: () => {
      halt('off')
      setError(null)
    },
  }
}
