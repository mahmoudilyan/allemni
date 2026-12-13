import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { SpeakDTO, VoiceSettingsDTO, VoiceStatusDTO } from '@allemni/contract'
import { useSyncExternalStore } from 'react'
import { useApi } from '../app/ApiProvider'
import { noteVoiceFallback } from './VoiceNotice'

/** Shared with Settings → Voice, so a change saved there reaches every play and mic button. */
export const VOICE_STATUS_KEY = ['voiceStatus'] as const

export function useVoiceStatus(): VoiceStatusDTO | undefined {
  const api = useApi()
  return useQuery({ queryKey: VOICE_STATUS_KEY, queryFn: () => api.getVoiceStatus() }).data
}

/** Every clip url the renderer keeps, by language and text. A different voice or speed makes them stale. */
export const SPEAK_KEY = ['speak'] as const

/** The Settings → Voice choices, hands-free among them; Settings writes the answers of its saves here. */
export const VOICE_SETTINGS_KEY = ['voiceSettings'] as const

export function useVoiceSettings(): VoiceSettingsDTO | undefined {
  const api = useApi()
  return useQuery({ queryKey: VOICE_SETTINGS_KEY, queryFn: () => api.getVoiceSettings() }).data
}

/**
 * Where clips go while the video tutor is live: the face says them, and the local element plays muted to keep time.
 * `drain` resolves once the face has finished saying what it was sent.
 */
export interface AudioSink {
  play(url: string): void
  stop(): void
  drain(): Promise<void>
}

// One element for the whole app, so starting a clip always stops the one before it.
const player = {
  element: null as HTMLAudioElement | null,
  sink: null as AudioSink | null,
  playing: null as string | null,
  // Bumped by every play and stop; a play that resolves after a newer one gives up.
  ticket: 0,
  listeners: new Set<() => void>(),
  // Told each time the app falls silent: a clip ended, failed or was stopped.
  ended: new Set<() => void>(),
}

function setPlaying(text: string | null) {
  const wasPlaying = player.playing !== null
  player.playing = text
  player.listeners.forEach((listener) => listener())
  if (wasPlaying && text === null) player.ended.forEach((listener) => listener())
}

function onEnded(listener: () => void): () => void {
  player.ended.add(listener)
  return () => player.ended.delete(listener)
}

function idle(): Promise<void> {
  if (player.playing === null) return Promise.resolve()
  return new Promise((resolve) => {
    const off = onEnded(() => {
      off()
      resolve()
    })
  })
}

function audioElement(): HTMLAudioElement {
  if (!player.element) {
    const element = new Audio()
    element.addEventListener('ended', () => {
      const { sink, ticket } = player
      if (!sink) return setPlaying(null)
      // The face speaks a moment behind the muted element: the app falls silent when the face does.
      void sink.drain().then(() => {
        if (ticket === player.ticket) setPlaying(null)
      })
    })
    element.addEventListener('error', () => setPlaying(null))
    player.element = element
  }
  return player.element
}

/** The video tutor takes over the voice while it is live; null hands it back to the speakers. */
export function setAudioSink(sink: AudioSink | null): void {
  player.sink?.stop()
  player.sink = sink
  if (player.element) player.element.muted = sink !== null
  player.listeners.forEach((listener) => listener())
}

/** True while the Video Guru is live and saying the app's clips. */
export function useAudioSinkActive(): boolean {
  return useSyncExternalStore(subscribe, () => player.sink !== null)
}

function subscribe(listener: () => void) {
  player.listeners.add(listener)
  return () => player.listeners.delete(listener)
}

export type AudioPlayer = {
  /** False until the voice status loads, and while no voice for the target language is installed. */
  ready: boolean
  /** `lang` defaults to the target language; the Video Guru says explanations in the learner's own. */
  play(text: string, lang?: string): Promise<void>
  /** Plays a recording that needs no voice (a Tatoeba sentence); `playing` is then the url. */
  playSrc(src: string): Promise<void>
  stop(): void
  playing: string | null
  /** Called each time playback ends, fails or is stopped; returns the unsubscribe. */
  onEnded(listener: () => void): () => void
  /** Resolves once nothing is playing: at once when the app is already silent. */
  idle(): Promise<void>
}

export function useAudio(): AudioPlayer {
  const api = useApi()
  const queryClient = useQueryClient()
  const status = useVoiceStatus()
  const playing = useSyncExternalStore(subscribe, () => player.playing)
  const ready = Boolean(status?.tts.voice)

  async function play(text: string, lang = status?.tts.lang) {
    if (!status?.tts.voice || lang === undefined) return
    const ticket = ++player.ticket
    player.element?.pause()
    player.sink?.stop()
    setPlaying(text)
    let clip: SpeakDTO
    try {
      clip = await queryClient.fetchQuery({
        queryKey: [...SPEAK_KEY, lang, text],
        queryFn: () => api.speak({ text, lang }),
        staleTime: Infinity,
      })
    } catch {
      clip = { url: null, reason: 'failed' }
    }
    if (ticket !== player.ticket) return
    if (clip.url === null) {
      // A failed clip may work next time; only a playable url is worth keeping.
      queryClient.removeQueries({ queryKey: [...SPEAK_KEY, lang, text], exact: true })
      setPlaying(null)
      return
    }
    if (clip.fellBack) {
      // Plays now in the Mac voice; the next play asks the chosen voice again.
      queryClient.removeQueries({ queryKey: [...SPEAK_KEY, lang, text], exact: true })
      noteVoiceFallback(queryClient, clip.fellBack, clip.fellBackFrom)
    }
    // A Google clip is made at the learner's speed already; slowing it again would play it at 0.75 × 0.75.
    await start(clip.url, clip.paced ? 1 : status.rate, ticket)
  }

  async function playSrc(src: string) {
    const ticket = ++player.ticket
    player.element?.pause()
    setPlaying(src)
    await start(src, status?.rate ?? 1, ticket)
  }

  function stop() {
    player.ticket++
    player.element?.pause()
    player.sink?.stop()
    setPlaying(null)
  }

  return { ready, play, playSrc, stop, playing, onEnded, idle }
}

async function start(url: string, rate: number, ticket: number) {
  const element = audioElement()
  const { sink } = player
  element.muted = sink !== null
  // The face lip-syncs the clip as recorded, so it keeps the recorded speed.
  if (sink) {
    sink.stop()
    sink.play(url)
    rate = 1
  }
  element.src = url
  element.defaultPlaybackRate = rate
  element.playbackRate = rate
  try {
    await element.play()
  } catch {
    // Autoplay blocked or the clip unplayable: the button just returns to idle.
    if (ticket === player.ticket) setPlaying(null)
  }
}
