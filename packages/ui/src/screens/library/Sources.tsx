import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SourceDTO, SourceKind, AllemniApi, AllemniEvents } from '@allemni/contract'
import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { usePlanName } from '../../app/Sidebar'
import { Button, Chip, Dialog, Icon, IconButton, Panel, TILE, cn, type ChipTone, type IconName, type TileTone } from '../../primitives'

export const LIBRARY_KEY = ['library'] as const
export const SOURCES_KEY = ['library', 'sources'] as const

export const KIND: Record<SourceKind, { icon: IconName; tone: TileTone }> = {
  file: { icon: 'file', tone: 'a' },
  web: { icon: 'link', tone: 'c' },
  youtube: { icon: 'video', tone: 'd' },
  tatoeba: { icon: 'quote', tone: 'b' },
  frequency: { icon: 'chart', tone: 'b' },
  wiktionary: { icon: 'book', tone: 'b' },
  common_voice: { icon: 'mic', tone: 'b' },
}

export function KindTile({ kind }: { kind: SourceKind }) {
  const { icon, tone } = KIND[kind]
  return (
    <span aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-md *:size-3.75', TILE[tone])}>
      <Icon name={icon} />
    </span>
  )
}

/** A link names its source until the Mac knows a better title; it reads without its scheme and "www.". */
export function sourceTitle(source: Pick<SourceDTO, 'title' | 'uri'>): string {
  return source.title === source.uri ? source.title.replace(/^https?:\/\/(?:www\.)?/u, '') : source.title
}

const STATUS_TONE: Record<SourceDTO['status'], ChipTone> = { queued: 'warn', indexing: 'warn', ready: 'ok', failed: 'warn' }

export function useSources() {
  const api = useApi()
  return useQuery({ queryKey: SOURCES_KEY, queryFn: () => api.listSources() })
}

/** A reason code from the Mac, in words; codes this screen doesn't know read as a generic failure. */
export function useReason(): (code: string) => string {
  const t = useTranslations('library.error')
  return (code) => (t.has(code) ? t(code) : t('other'))
}

export type Progress = { done: number; total: number }

export function eventsOf(api: AllemniApi): AllemniEvents['onEvent'] | null {
  const client = api as AllemniApi & Partial<AllemniEvents>
  return typeof client.onEvent === 'function' ? client.onEvent.bind(client) : null
}

/** Running imports' progress by source id. An import that ends refetches everything the Library shows. */
export function useLibraryProgress(): ReadonlyMap<string, Progress> {
  const api = useApi()
  const queryClient = useQueryClient()
  const [progress, setProgress] = useState<ReadonlyMap<string, Progress>>(new Map())

  useEffect(
    () =>
      eventsOf(api)?.((event) => {
        if (event.type !== 'library.progress') return
        const { sourceId, status, done, total } = event
        if (status !== 'running') void queryClient.invalidateQueries({ queryKey: LIBRARY_KEY })
        setProgress((before) => {
          const next = new Map(before)
          if (status === 'running') next.set(sourceId, { done, total })
          else next.delete(sourceId)
          return next
        })
      }),
    [api, queryClient],
  )

  return progress
}

const CELL = 'px-3.5 py-2.5 align-middle'
const HEAD = 'px-3.5 py-2 text-start text-xs font-medium whitespace-nowrap text-muted'
// The plan and count columns give way to the name on a phone, so a long link wraps instead of scrolling.
const WIDE_ONLY = 'max-desk:hidden'

export function Sources({ onMac }: { onMac: boolean }) {
  const t = useTranslations('library')
  const sources = useSources()
  const [removing, setRemoving] = useState<SourceDTO | null>(null)
  // Only for its refetch: a row turns Ready or Failed when its import ends.
  useLibraryProgress()

  if (sources.isError) return <p className="m-0 text-sm text-muted">{t('loadError')}</p>
  if (!sources.data) return <div aria-busy="true" className="min-h-24" />
  if (sources.data.length === 0) {
    return (
      <Panel className="flex items-start gap-3 px-4 py-4">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md bg-sunken text-muted">
          <Icon name="library" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-base font-semibold">{t('empty.title')}</h2>
          <p className="m-0 text-sm text-muted text-pretty">{t(onMac ? 'empty.body' : 'empty.phone')}</p>
        </div>
      </Panel>
    )
  }

  return (
    <Panel className="overflow-hidden">
      <table aria-label={t('table.label')} className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={HEAD}>
              {t('table.name')}
            </th>
            <th scope="col" className={cn(HEAD, WIDE_ONLY, 'w-36')}>
              {t('table.plan')}
            </th>
            <th scope="col" className={cn(HEAD, WIDE_ONLY, 'w-44')}>
              {t('table.items')}
            </th>
            <th scope="col" className={cn(HEAD, 'w-28')}>
              {t('table.status')}
            </th>
            {onMac && (
              <th scope="col" className={cn(HEAD, 'w-14')}>
                <span className="sr-only">{t('table.actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sources.data.map((source) => (
            <SourceRow key={source.id} source={source} onRemove={onMac ? () => setRemoving(source) : null} />
          ))}
        </tbody>
      </table>
      {removing && <RemoveDialog source={removing} onClose={() => setRemoving(null)} />}
    </Panel>
  )
}

function SourceRow({ source, onRemove }: { source: SourceDTO; onRemove: (() => void) | null }) {
  const t = useTranslations('library')
  const reason = useReason()
  const planName = usePlanName()
  const title = sourceTitle(source)
  const note =
    source.status === 'failed'
      ? reason(source.error ?? 'other')
      : source.note && source.note.withCaptions < source.note.listed
        ? t('captions', source.note)
        : source.license
  return (
    <tr className="border-b border-border last:border-b-0 hover:bg-hover">
      <td className={CELL}>
        <div className="flex min-w-0 items-center gap-2.5">
          <KindTile kind={source.kind} />
          <div className="flex min-w-0 flex-col">
            <span dir="auto" className="break-words text-control">
              {title}
            </span>
            {note && (
              <span dir="auto" className={cn('text-xs break-words', source.status === 'failed' ? 'text-warn' : 'text-muted')}>
                {note}
              </span>
            )}
          </div>
        </div>
      </td>
      <td className={cn(CELL, WIDE_ONLY)}>
        {source.language && (
          <Chip>
            <span aria-hidden="true" className={cn('grid size-3.5 place-items-center rounded-xs text-2xs leading-none font-bold', TILE.a)}>
              {source.language.toUpperCase()}
            </span>
            {planName({ language: source.language })}
          </Chip>
        )}
      </td>
      <td className={cn(CELL, WIDE_ONLY, 'text-muted tabular-nums')}>
        {source.status === 'ready' ? t(`items.${source.kind}`, { count: source.items }) : null}
      </td>
      <td className={CELL}>
        <Chip tone={STATUS_TONE[source.status]}>{t(`status.${source.status}`)}</Chip>
      </td>
      {onRemove && (
        <td className={cn(CELL, 'py-1 text-end')}>
          <IconButton icon="close" label={t('remove.label', { title })} onClick={onRemove} />
        </td>
      )}
    </tr>
  )
}

function RemoveDialog({ source, onClose }: { source: SourceDTO; onClose(): void }) {
  const t = useTranslations('library.remove')
  const api = useApi()
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api.removeSource({ id: source.id }),
    onSuccess: (left) => {
      queryClient.setQueryData(SOURCES_KEY, left)
      void queryClient.invalidateQueries({ queryKey: LIBRARY_KEY })
      onClose()
    },
  })
  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t('cancel')}
      </Button>
      <Button variant="primary" pending={remove.isPending} onClick={() => remove.mutate()}>
        {t('confirm')}
      </Button>
    </>
  )
  return (
    <Dialog title={t('title')} onClose={onClose} footer={footer}>
      <p dir="auto" className="m-0 font-medium break-words">
        {sourceTitle(source)}
      </p>
      <p className="m-0 text-muted text-pretty">{t('body')}</p>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {remove.isError ? t('failed') : ''}
      </p>
    </Dialog>
  )
}
