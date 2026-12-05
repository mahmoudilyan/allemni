import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type ClipDTO, type SourceDTO } from '@allemni/contract'
import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useAppState, useNav, useSurface } from '../../app/useAppState'
import { useVoiceStatus } from '../../audio/useAudio'
import { Button, Icon, Panel, TILE, cn } from '../../primitives'
import { LIBRARY_KEY, SOURCES_KEY, useLibraryProgress } from '../library/Sources'
import { ClipPlayer, clipCue } from './ClipPlayer'
import { Shadowing } from './Shadowing'

export type RealClipsProps = {
  nodeId: string
  /** Distinct target phrases, at most the first two items of the topic; searched live when the plan matched nothing yet. */
  phrases: string[]
  lang: string
}

const MAX_CLIPS = 3
const BREW_COMMAND = 'brew install yt-dlp'

/** What the section can show, from the learner's YouTube sources; clips once any channel is ready. */
type ClipsState =
  | { kind: 'loading' }
  | { kind: 'clips' }
  | { kind: 'indexing'; count: number }
  | { kind: 'ytDlp' }
  | { kind: 'failed'; count: number }
  | { kind: 'empty' }

function clipsState(sources: SourceDTO[] | undefined, ytDlpMissing: boolean): ClipsState {
  if (!sources) return { kind: 'loading' }
  const youtube = sources.filter((s) => s.kind === 'youtube')
  const count = (status: SourceDTO['status']) => youtube.filter((s) => s.status === status).length
  if (count('ready') > 0) return { kind: 'clips' }
  const indexing = count('indexing') + count('queued')
  if (indexing > 0) return { kind: 'indexing', count: indexing }
  if (ytDlpMissing || youtube.some((s) => s.error === 'yt_dlp_missing')) return { kind: 'ytDlp' }
  if (youtube.length > 0) return { kind: 'failed', count: youtube.length }
  return { kind: 'empty' }
}

/** The clips and sentences the plan's matcher stored for a topic; refetched with the library. */
export function useLessonMedia(nodeId: string) {
  const api = useApi()
  return useQuery({ queryKey: [...LIBRARY_KEY, 'media', 'lesson', nodeId], queryFn: () => api.getLessonMedia({ nodeId }) })
}

/**
 * Clips come only from the learner's YouTube sources: the plan's matched picks when there are any,
 * else a live search; until a channel is ready the section says what comes next.
 */
export function RealClips({ nodeId, phrases, lang }: RealClipsProps) {
  const t = useTranslations('session.clips')
  const api = useApi()
  const queryClient = useQueryClient()
  const titleId = useId()
  // Adding channels runs on the Mac only; the phone just explains.
  const onMac = useSurface() === 'desktop'
  const level = useAppState().data?.plans.find((p) => p.active)?.targetLevel
  // The clip the learner played last is the one to repeat.
  const [current, setCurrent] = useState(0)
  const sources = useQuery({ queryKey: SOURCES_KEY, queryFn: () => api.listSources() })
  // Refetches the sources as each channel's import ends.
  useLibraryProgress()
  const add = useMutation({
    mutationFn: () => api.addSuggestedChannels(isChannelLevel(level) ? { level } : undefined),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: LIBRARY_KEY }),
  })
  const ytDlpMissing = add.error instanceof ApiError && add.error.message === 'yt_dlp_missing'
  const media = useLessonMedia(nodeId)
  const stored = media.data?.clips ?? []
  const state: ClipsState = !media.data && !media.isError ? { kind: 'loading' } : stored.length > 0 ? { kind: 'clips' } : clipsState(sources.data, ytDlpMissing)
  const found = useQuery({
    queryKey: ['clips', phrases],
    queryFn: async () => {
      const found = await Promise.all(phrases.map(async (phrase) => (await api.findClips({ phrase, limit: MAX_CLIPS })).map((clip) => ({ phrase, clip }))))
      // A clip found for both phrases counts once, under the first.
      const unique = new Map<string, { phrase: string; clip: ClipDTO }>()
      for (const hit of found.flat()) if (!unique.has(clipKey(hit.clip))) unique.set(clipKey(hit.clip), hit)
      return [...unique.values()].slice(0, MAX_CLIPS)
    },
    enabled: state.kind === 'clips' && stored.length === 0 && phrases.length > 0,
  })
  const hits = stored.length > 0 ? stored.map((clip) => ({ phrase: clip.phrase, clip })) : found.data
  if (state.kind === 'loading' || (state.kind === 'clips' && !hits)) return null

  const clips = hits?.map((hit) => hit.clip) ?? []
  // Example sentences end in a full stop; the heading lists them as "Buyurun, Lütfen tekrar edin".
  const heard = [...new Set(hits?.map((hit) => hit.phrase.replace(/[\s.!?…]+$/u, '')) ?? [])]
  const selected = clips[current] ?? clips[0]
  const addButton = (label: string, variant: 'primary' | 'secondary') =>
    onMac && (
      <Button variant={variant} pending={add.isPending} onClick={() => add.mutate()}>
        {label}
      </Button>
    )
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 id={titleId} className="font-semibold">
          {t('title')}
          {heard.length > 0 && (
            <>
              {' · '}
              <span lang={lang} dir="ltr">
                {heard.join(', ')}
              </span>
            </>
          )}
        </h3>
        <p className="text-sm text-muted">{t('subtitle')}</p>
      </div>
      {state.kind === 'clips' &&
        (clips.length === 0 ? (
          <p className="text-sm text-muted">{t('none')}</p>
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-3 desk:grid-cols-2 wide:grid-cols-3">
              {clips.map((clip, i) => (
                <li key={clipKey(clip)} className="min-w-0">
                  <ClipPlayer clip={clip} onPlay={() => setCurrent(i)} />
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted text-pretty">{t('note')}</p>
          </>
        ))}
      {state.kind === 'empty' && (
        <NextStep body={t(onMac ? 'empty.body' : 'empty.phone')}>
          {addButton(t('empty.add'), 'primary')}
          {onMac && <ChooseOwn />}
        </NextStep>
      )}
      {state.kind === 'indexing' && <NextStep busy body={t('indexing.body', { count: state.count })} hint={t('indexing.hint')} />}
      {state.kind === 'ytDlp' && (
        <NextStep
          body={
            <span className="flex flex-wrap items-center gap-2">
              <span>{t('ytDlp.body')}</span>
              <code dir="ltr" className="rounded-sm bg-sunken px-2 py-1 font-mono text-sm text-fg select-all">
                {BREW_COMMAND}
              </code>
            </span>
          }
        >
          {addButton(t('ytDlp.check'), 'secondary')}
        </NextStep>
      )}
      {state.kind === 'failed' && (
        <NextStep body={t('failed.body', { count: state.count })} hint={t('failed.hint')}>
          {addButton(t('failed.retry'), 'secondary')}
        </NextStep>
      )}
      {add.isError && !ytDlpMissing && (
        <p role="alert" className="m-0 text-sm font-medium text-warn">
          {t('addFailed')}
        </p>
      )}
      {selected && <ShadowPanel key={clipKey(selected)} expected={selected.text} lang={lang} cue={clipCue(selected)} />}
    </section>
  )
}

const CHANNEL_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
const isChannelLevel = (level: string | undefined): level is (typeof CHANNEL_LEVELS)[number] => CHANNEL_LEVELS.some((l) => l === level)

/** The section's one next step while there are no clips: what is going on, and what the learner can do. */
function NextStep({ body, hint, busy, children }: { body: ReactNode; hint?: string; busy?: boolean; children?: ReactNode }) {
  return (
    <Panel className="flex items-start gap-3 px-4 py-3.5">
      <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md *:size-4', TILE.d)}>
        <Icon name="video" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div role={busy ? 'status' : undefined} className="flex flex-col gap-0.5">
          <div className="font-medium text-pretty">{body}</div>
          {hint && <p className="m-0 text-sm text-muted text-pretty">{hint}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2 empty:hidden">{children}</div>}
      </div>
    </Panel>
  )
}

function ChooseOwn() {
  const t = useTranslations('session.clips')
  const { go } = useNav()
  return (
    <Button variant="ghost" onClick={() => go('library')}>
      {t('empty.own')}
    </Button>
  )
}

export function ShadowPanel({ expected, lang, cue }: { expected: string; lang: string; cue?: string }) {
  const t = useTranslations('session.shadow')
  const status = useVoiceStatus()
  if (status?.stt !== 'ready') return null
  return (
    <Panel className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex flex-col gap-0.5">
        <p className="font-semibold">
          {t('title')} ·{' '}
          <span lang={lang} dir="ltr" className="font-normal">
            {expected}
          </span>
        </p>
        <p className="text-sm text-muted">{t('hint')}</p>
      </div>
      <Shadowing expected={expected} lang={lang} cue={cue} />
    </Panel>
  )
}

const clipKey = (clip: ClipDTO) => `${clip.videoId}:${clip.startMs}`
