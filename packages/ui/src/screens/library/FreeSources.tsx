import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { FreeSourceDTO, FreeSourceId } from '@allemni/contract'
import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Button, Chip, Dialog, ProgressBar } from '../../primitives'
import { KindTile, LIBRARY_KEY, SOURCES_KEY, useLibraryProgress, useReason, useSources } from './Sources'

export const FREE_SOURCES_KEY = ['library', 'free'] as const

const COMMON_VOICE_DATASETS = 'https://commonvoice.mozilla.org/datasets'
/** Downloads at least this big say so before they start. */
const LARGE_BYTES = 100_000_000

/** "45 MB", "0.7 MB": whole megabytes from 10 MB up. */
export function useBytes(): (bytes: number) => string {
  const format = useFormatter()
  return (bytes) =>
    format.number(bytes / 1_000_000, { style: 'unit', unit: 'megabyte', maximumFractionDigits: bytes < 10_000_000 ? 1 : 0 })
}

const LINK = 'font-medium text-accent hover:underline'

export function FreeSources({ onClose }: { onClose(): void }) {
  const t = useTranslations('library.free')
  const api = useApi()
  const queryClient = useQueryClient()
  const free = useQuery({ queryKey: FREE_SOURCES_KEY, queryFn: () => api.getFreeSources() })
  const sources = useSources()
  const progress = useLibraryProgress()

  const change = useMutation({
    mutationFn: ({ id, start }: { id: FreeSourceId; start: boolean }) =>
      start ? api.installFreeSource({ id }) : api.cancelFreeSource({ id }),
    onSuccess: (list) => {
      queryClient.setQueryData(FREE_SOURCES_KEY, list)
      void queryClient.invalidateQueries({ queryKey: SOURCES_KEY })
    },
  })
  const commonVoice = useMutation({
    mutationFn: () => api.addCommonVoice(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LIBRARY_KEY }),
  })

  // A free source's progress events carry the id of its row in the sources table.
  function progressOf(id: FreeSourceId): number {
    const row = sources.data?.find((s) => s.kind === id)
    const p = row && progress.get(row.id)
    return p && p.total > 0 ? p.done / p.total : 0
  }

  const voiceRow = sources.data?.find((s) => s.kind === 'common_voice')

  return (
    <Dialog title={t('title')} onClose={onClose}>
      <p className="m-0 text-muted text-pretty">{t('intro')}</p>
      {free.isError && <p className="m-0 text-sm text-muted">{t('failed')}</p>}
      {!free.data && !free.isError && <div aria-busy="true" className="min-h-40" />}
      <ul className="m-0 flex list-none flex-col p-0">
        {free.data?.map((source) => (
          <FreeRow
            key={source.id}
            source={source}
            progress={progressOf(source.id)}
            pending={change.isPending && change.variables.id === source.id}
            onStart={() => change.mutate({ id: source.id, start: true })}
            onCancel={() => change.mutate({ id: source.id, start: false })}
          />
        ))}
        <Row
          kind="common_voice"
          title={t('cv.title')}
          meta={
            <>
              <span>{t('cv.body')}</span>
              {' · '}
              <a href={COMMON_VOICE_DATASETS} target="_blank" rel="noreferrer" className={LINK}>
                {t('cv.link')}
              </a>
              {' · '}
              <span dir="ltr">{t('cv.license')}</span>
            </>
          }
          action={
            voiceRow?.status === 'ready' ? (
              <Chip tone="ok">{t('installed')}</Chip>
            ) : (
              <Button variant="secondary" pending={commonVoice.isPending} onClick={() => commonVoice.mutate()}>
                {t('cv.choose')}
              </Button>
            )
          }
        />
      </ul>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {change.isError || commonVoice.isError ? t('failed') : ''}
      </p>
    </Dialog>
  )
}

function FreeRow(p: { source: FreeSourceDTO; progress: number; pending: boolean; onStart(): void; onCancel(): void }) {
  const t = useTranslations('library.free')
  const reason = useReason()
  const bytes = useBytes()
  const { id, title, license, licenseUrl, sizeBytes, status, error } = p.source
  const size = bytes(sizeBytes)

  let action: ReactNode
  if (status === 'running') {
    action = (
      <Button variant="ghost" pending={p.pending} onClick={p.onCancel}>
        {t('cancel')}
      </Button>
    )
  } else if (status === 'ready') {
    action = <Chip tone="ok">{t('installed')}</Chip>
  } else {
    action = (
      <Button variant="secondary" pending={p.pending} onClick={p.onStart}>
        {t(status === 'failed' ? 'retry' : 'install')}
      </Button>
    )
  }

  return (
    <Row
      kind={id}
      title={title}
      meta={
        <>
          <a href={licenseUrl} target="_blank" rel="noreferrer" dir="ltr" className={LINK}>
            {license}
          </a>
          {' · '}
          <span>{sizeBytes >= LARGE_BYTES ? t('large', { size }) : t('size', { size })}</span>
        </>
      }
      action={action}
    >
      {status === 'running' && <ProgressBar value={p.progress} label={t('progress', { title })} tone="accent" />}
      {status === 'failed' && <p className="m-0 text-sm font-medium text-warn">{reason(error ?? 'other')}</p>}
    </Row>
  )
}

function Row(p: { kind: FreeSourceId | 'common_voice'; title: string; meta: ReactNode; action: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-2.5 border-b border-border py-3.5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <KindTile kind={p.kind} />
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
          <h3 dir="ltr" className="self-start font-medium">
            {p.title}
          </h3>
          <p className="m-0 text-sm text-muted text-pretty">{p.meta}</p>
        </div>
        <div className="shrink-0">{p.action}</div>
      </div>
      {p.children}
    </li>
  )
}
