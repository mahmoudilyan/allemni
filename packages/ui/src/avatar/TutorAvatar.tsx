import { useQuery } from '@tanstack/react-query'
import { ApiError, type AvatarSessionDTO } from '@allemni/contract'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LogLevel, SimliClient } from 'simli-client'
import { useTranslations } from 'use-intl'
import { useApi } from '../app/ApiProvider'
import { useSurface } from '../app/useAppState'
import { type AudioSink, setAudioSink } from '../audio/useAudio'
import { Button } from '../primitives'
import { AVATAR_SAMPLE_RATE, chunks, decodeToPcm16 } from './pcm'

/** Shared with Settings → Voice, so turning the tutor on or off there shows here at once. */
export const AVATAR_SETTINGS_KEY = ['avatarSettings'] as const

/** Simli bills every connected minute: a minute with nothing said pauses the video until the learner resumes it. */
const IDLE_MS = 60_000
/** The longest the app waits for the face to finish a clip before it counts as silent. */
const DRAIN_MAX_MS = 4000
const DRAIN_POLL_MS = 100
/** The face lags the clip a little; a clip counts as said this long after its audio ran out. */
const TAIL_MS = 300

type Failure = 'offline' | 'bad_key' | 'quota' | 'face' | 'failed'
type State = { kind: 'connecting' } | { kind: 'live' } | { kind: 'paused' } | { kind: 'failed'; reason: Failure }

function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) return 'failed'
  const reason = error.message
  return reason === 'offline' || reason === 'bad_key' || reason === 'quota' || reason === 'face' ? reason : 'failed'
}

/**
 * The video tutor: a Simli face that says every clip the app plays while it is on screen. Desktop only, and only
 * with the tutor turned on in Settings; otherwise it renders nothing and clips play as they always have.
 */
export function TutorAvatar() {
  const api = useApi()
  const surface = useSurface()
  const settings = useQuery({ queryKey: AVATAR_SETTINGS_KEY, queryFn: () => api.getAvatarSettings(), enabled: surface === 'desktop' })
  if (surface !== 'desktop' || !settings.data?.enabled) return null
  return <Face key={settings.data.faceId} />
}

function Face() {
  const t = useTranslations('common.avatar')
  const api = useApi()
  const video = useRef<HTMLVideoElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const [state, setState] = useState<State>({ kind: 'connecting' })
  const [round, setRound] = useState(0)
  const resume = useCallback(() => {
    setState({ kind: 'connecting' })
    setRound((r) => r + 1)
  }, [])

  useEffect(() => {
    const videoEl = video.current
    const audioEl = audio.current
    if (!videoEl || !audioEl) return
    let client: SimliClient | null = null
    let closed = false
    let speaking = false
    // Bumped by every clip and stop, so a clip still decoding when the next starts is never sent.
    let generation = 0
    let saidUntil = 0
    let idle: ReturnType<typeof setTimeout> | undefined

    function close(next: State) {
      if (closed) return
      closed = true
      clearTimeout(idle)
      setAudioSink(null)
      void client?.stop().catch(() => undefined)
      setState(next)
    }

    function touch() {
      clearTimeout(idle)
      idle = setTimeout(() => close({ kind: 'paused' }), IDLE_MS)
    }

    const sink: AudioSink = {
      play(url) {
        const mine = ++generation
        touch()
        void fetch(url)
          .then((res) => res.arrayBuffer())
          .then(decodeToPcm16)
          .then((pcm) => {
            if (mine !== generation || closed || !client) return
            for (const chunk of chunks(pcm)) client.sendAudioData(chunk)
            saidUntil = Date.now() + (pcm.length / 2 / AVATAR_SAMPLE_RATE) * 1000 + TAIL_MS
          })
          .catch(() => undefined)
      },
      stop() {
        generation++
        saidUntil = 0
        try {
          client?.ClearBuffer()
        } catch {
          // Not connected yet: nothing is queued.
        }
      },
      drain() {
        const deadline = Date.now() + DRAIN_MAX_MS
        return new Promise((resolve) => {
          const check = () => {
            if ((!speaking && Date.now() >= saidUntil) || Date.now() >= deadline || closed) resolve()
            else setTimeout(check, DRAIN_POLL_MS)
          }
          check()
        })
      },
    }

    void (async () => {
      let session: AvatarSessionDTO
      try {
        session = await api.startAvatarSession()
      } catch (error) {
        close({ kind: 'failed', reason: failureOf(error) })
        return
      }
      if (closed) return
      // p2p: signalling is Simli's one websocket and media runs over WebRTC, so no other host needs allowing.
      client = new SimliClient(session.token, videoEl, audioEl, session.iceServers, LogLevel.ERROR, 'p2p')
      client.on('speaking', () => {
        speaking = true
        touch()
      })
      client.on('silent', () => {
        speaking = false
      })
      client.on('stop', () => close({ kind: 'paused' }))
      client.on('error', () => close({ kind: 'failed', reason: 'failed' }))
      try {
        await client.start()
      } catch {
        close({ kind: 'failed', reason: 'failed' })
        return
      }
      if (closed) return
      setAudioSink(sink)
      setState({ kind: 'live' })
      touch()
    })()

    return () => close({ kind: 'paused' })
  }, [api, round])

  const live = state.kind === 'live'
  return (
    <figure className="flex flex-col items-center gap-2" aria-label={t('label')}>
      <div className="relative aspect-square w-48 overflow-hidden rounded-xl bg-sunken desk:w-56">
        <video ref={video} autoPlay playsInline muted className={live ? 'size-full object-cover' : 'invisible size-full'} />
        <audio ref={audio} autoPlay />
        {!live && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted">
            {state.kind === 'connecting' && <p aria-busy="true">{t('connecting')}</p>}
            {state.kind === 'paused' && <p>{t('paused')}</p>}
            {state.kind === 'failed' && <p role="alert">{t(`error.${state.reason}`)}</p>}
            {state.kind !== 'connecting' && (
              <Button variant="secondary" onClick={resume}>
                {t('resume')}
              </Button>
            )}
          </div>
        )}
      </div>
      <figcaption className="text-xs text-muted">{t('caption')}</figcaption>
    </figure>
  )
}
