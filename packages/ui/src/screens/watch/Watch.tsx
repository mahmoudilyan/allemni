import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import type { GetWatchFeedInput, PlanSetupDTO, RoadmapDTO } from '@allemni/contract'
import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { useAppState, useLocaleControl, useNav } from '../../app/useAppState'
import { Button, EmptyState, Icon, PageHeader, Select, Tabs } from '../../primitives'
import { eventsOf } from '../library/Sources'
import { SetupCard } from '../today/SetupCard'
import { ClipCard } from './ClipCard'

const ALL = 'all'
const WATCH_KEY = ['watch'] as const

/** Matching runs in the background, during setup and again after sources change; either may store new clips. */
export function useWatchRefresh(planId: string | undefined) {
  const api = useApi()
  const queryClient = useQueryClient()
  useEffect(
    () =>
      eventsOf(api)?.((event) => {
        const matched = (event.type === 'plan.setup' && event.goalId === planId) || (event.type === 'data.changed' && event.scope === 'library')
        if (matched) void queryClient.invalidateQueries({ queryKey: WATCH_KEY })
      }),
    [api, queryClient, planId],
  )
}

/** The active plan's matched clips, by level and topic, a page at a time. */
export function Watch() {
  const t = useTranslations('watch')
  const common = useTranslations('common')
  const api = useApi()
  const planId = useAppState().data?.plans.find((p) => p.active)?.id
  const [level, setLevel] = useState(ALL)
  const [nodeId, setNodeId] = useState('')
  const roadmap = useQuery({ queryKey: ['roadmap'], queryFn: () => api.getRoadmap() })
  const filter: GetWatchFeedInput = { ...(level !== ALL && { level }), ...(nodeId && { nodeId }) }
  const feed = useInfiniteQuery({
    queryKey: [...WATCH_KEY, planId, filter],
    queryFn: ({ pageParam }) => api.getWatchFeed({ ...filter, ...(pageParam && { cursor: pageParam }) }),
    initialPageParam: '',
    getNextPageParam: (page) => page.next,
  })

  useWatchRefresh(planId)

  const levels = roadmap.data?.levels ?? []
  const items = feed.data?.pages.flatMap((p) => p.items) ?? []
  const filtered = level !== ALL || nodeId !== ''
  function chooseLevel(next: string) {
    setLevel(next)
    if (next !== ALL && !levels.find((l) => l.level === next)?.nodes.some((n) => n.nodeId === nodeId)) setNodeId('')
  }

  return (
    <div className="flex flex-col gap-7">
      <PageHeader icon={<Icon name="video" />} title={common('nav.watch')} subtitle={t('subtitle')} />
      {levels.length > 0 && <Filters levels={levels} level={level} nodeId={nodeId} onLevel={chooseLevel} onTopic={setNodeId} />}
      {feed.isPending ? (
        <div aria-busy="true" className="min-h-72" />
      ) : feed.isError ? (
        <ErrorState onRetry={() => void feed.refetch()} pending={feed.isFetching} />
      ) : items.length > 0 ? (
        <div className="flex flex-col items-center gap-4">
          <ul className="m-0 grid w-full list-none grid-cols-1 items-start gap-3 p-0 desk:grid-cols-2">
            {items.map((item) => (
              <li key={`${item.nodeId}:${item.clip.videoId}:${item.clip.startMs}`} className="min-w-0">
                <ClipCard item={item} />
              </li>
            ))}
          </ul>
          {feed.hasNextPage && (
            <Button variant="secondary" pending={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
              {t('more')}
            </Button>
          )}
        </div>
      ) : filtered ? (
        <EmptyState
          icon={<Icon name="video" />}
          title={t('filtered.title')}
          body={t('filtered.body')}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setLevel(ALL)
                setNodeId('')
              }}
            >
              {t('filtered.all')}
            </Button>
          }
        />
      ) : (
        planId && <NoClips planId={planId} />
      )}
    </div>
  )
}

function Filters(p: { levels: RoadmapDTO['levels']; level: string; nodeId: string; onLevel(level: string): void; onTopic(nodeId: string): void }) {
  const t = useTranslations('watch')
  const { locale } = useLocaleControl()
  const topicId = useId()
  const nodes = p.levels.filter((l) => p.level === ALL || l.level === p.level).flatMap((l) => l.nodes)
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <Tabs
        label={t('levels')}
        value={p.level}
        onChange={p.onLevel}
        options={[{ value: ALL, label: t('allLevels') }, ...p.levels.map((l) => ({ value: l.level, label: <bdi>{l.level}</bdi> }))]}
      />
      <div className="flex w-full min-w-0 items-center gap-2 desk:w-auto">
        <label htmlFor={topicId} className="shrink-0 text-sm font-medium text-muted">
          {t('topic')}
        </label>
        <Select id={topicId} value={p.nodeId} onChange={(event) => p.onTopic(event.target.value)} className="min-w-0 desk:w-60">
          <option value="">{t('allTopics')}</option>
          {nodes.map((n) => (
            <option key={n.nodeId} value={n.nodeId}>
              {n.title[locale] ?? n.title.en}
            </option>
          ))}
        </Select>
      </div>
    </div>
  )
}

type NoClipsReason = 'noSetup' | 'off' | 'noChannels' | 'noMatch'

/** Why a finished setup left nothing to watch. */
function reasonOf(setup: PlanSetupDTO | null): NoClipsReason {
  const channels = setup?.steps.find((s) => s.id === 'channels')
  if (!channels) return 'noSetup'
  if (channels.status === 'skipped' && channels.error === 'off') return 'off'
  if (channels.status === 'skipped' && channels.error === 'no_channels_for_language') return 'noChannels'
  return 'noMatch'
}

const settled = (setup: PlanSetupDTO | null) => !setup || setup.steps.every((s) => s.status === 'done' || s.status === 'skipped')

/** While the plan still sets itself up, its setup card says how far it got; after that, what is missing. */
function NoClips({ planId }: { planId: string }) {
  const t = useTranslations('watch.none')
  const api = useApi()
  const { go } = useNav()
  // The setup card's own query, so both read the same live steps.
  const setup = useQuery({ queryKey: ['planSetup', planId], queryFn: () => api.getPlanSetup() })
  if (setup.isPending) return null
  const data = setup.data?.planId === planId ? setup.data : null
  if (!settled(data)) return <SetupCard planId={planId} />
  return (
    <EmptyState
      icon={<Icon name="video" />}
      title={t('title')}
      body={t(reasonOf(data))}
      action={
        <Button variant="primary" onClick={() => go('library')}>
          {t('library')}
        </Button>
      }
    />
  )
}
