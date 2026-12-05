import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LibraryHitDTO, SearchModelDTO } from '@allemni/contract'
import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useAppState, useSurface } from '../../app/useAppState'
import { Button, Chip, Icon, Panel, ProgressBar } from '../../primitives'
import { ClipPlayer } from '../session/ClipPlayer'
import { useBytes } from './FreeSources'
import { eventsOf, KindTile, sourceTitle } from './Sources'

const SEARCH_MODEL_KEY = ['library', 'searchModel'] as const
const DEBOUNCE_MS = 250
const MAX_QUERY = 200
const LIMIT = 10

export const SEARCH_INPUT =
  'min-h-11 w-full rounded-md border border-input bg-card ps-9 pe-3 text-base text-fg desk:min-h-9 placeholder:text-muted'

/** `value` once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

export function SearchBox(p: { label: string; placeholder?: string; value: string; onChange(value: string): void }) {
  return (
    <div className="relative">
      <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        type="search"
        aria-label={p.label}
        placeholder={p.placeholder}
        maxLength={MAX_QUERY}
        value={p.value}
        onChange={(e) => p.onChange(e.currentTarget.value)}
        className={SEARCH_INPUT}
      />
    </div>
  )
}

export function LibrarySearch() {
  const t = useTranslations('library.search')
  const api = useApi()
  const onMac = useSurface() === 'desktop'
  const headingId = useId()
  // Snippets are passages of the active plan's language; a topic plan has none, so its passages keep their own direction.
  const language = useAppState().data?.plans.find((p) => p.active)?.language ?? null
  const [draft, setDraft] = useState('')
  const query = useDebounced(draft.trim(), DEBOUNCE_MS)
  const results = useQuery({
    queryKey: ['library', 'search', query],
    queryFn: () => api.searchLibrary({ query, limit: LIMIT }),
    enabled: query.length > 0,
  })
  const shown = query.length > 0 ? results.data : undefined

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 id={headingId} className="text-base font-semibold">
          {t('title')}
        </h2>
        {shown && <Chip tone={shown.mode === 'hybrid' ? 'accent' : 'neutral'}>{t(`mode.${shown.mode}`)}</Chip>}
      </div>
      <SearchBox label={t('label')} placeholder={t('placeholder')} value={draft} onChange={setDraft} />
      {onMac && <SmartSearch />}
      {query.length > 0 && results.isError && <p className="m-0 text-sm text-muted">{t('error')}</p>}
      {shown &&
        (shown.hits.length === 0 ? (
          <p className="m-0 text-sm text-muted">{t('empty', { query })}</p>
        ) : (
          <Panel>
            <ul aria-label={t('title')} className="m-0 flex list-none flex-col p-0">
              {shown.hits.map((hit) => (
                <Hit key={hit.chunkId} hit={hit} language={language} />
              ))}
            </ul>
          </Panel>
        ))}
    </section>
  )
}

function Hit({ hit, language }: { hit: LibraryHitDTO; language: string | null }) {
  return (
    <li className="flex flex-col gap-1.5 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
        <KindTile kind={hit.kind} />
        <span dir="auto" className="min-w-0 break-words">
          {sourceTitle({ title: hit.sourceTitle, uri: hit.sourceTitle })}
        </span>
      </div>
      {hit.clip ? (
        <div className="w-full max-w-90">
          <ClipPlayer clip={hit.clip} />
        </div>
      ) : (
        <p lang={language ?? undefined} dir={language ? 'ltr' : 'auto'} className="m-0 text-md break-words text-pretty">
          {hit.text}
        </p>
      )}
    </li>
  )
}

// The one-line offer to download the embedding model, and its progress once it runs. Mac only.
function SmartSearch() {
  const t = useTranslations('library.search.model')
  const api = useApi()
  const queryClient = useQueryClient()
  const bytes = useBytes()
  const model = useQuery({ queryKey: SEARCH_MODEL_KEY, queryFn: () => api.getSearchModelStatus() })
  const [progress, setProgress] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(
    () =>
      eventsOf(api)?.((event) => {
        if (event.type !== 'embed.download') return
        if (event.status === 'running') return setProgress(event.total > 0 ? event.done / event.total : 0)
        setProgress(0)
        void queryClient.invalidateQueries({ queryKey: SEARCH_MODEL_KEY })
      }),
    [api, queryClient],
  )

  async function run(call: () => Promise<SearchModelDTO>) {
    setFailed(false)
    setProgress(0)
    try {
      queryClient.setQueryData(SEARCH_MODEL_KEY, await call())
    } catch {
      setFailed(true)
    }
  }

  const status = model.data?.status
  if (!status || status === 'ready') return null
  return (
    <div className="flex flex-col gap-2">
      {status === 'not_downloaded' && (
        <button
          type="button"
          onClick={() => void run(() => api.downloadSearchModel())}
          className="self-start text-sm font-medium text-accent hover:underline max-desk:min-h-11"
        >
          {t('offer', { size: bytes(model.data?.sizeBytes ?? 0) })}
        </button>
      )}
      {status === 'downloading' && (
        <div className="flex items-center gap-3">
          <ProgressBar value={progress} label={t('downloading')} tone="accent" className="grow" />
          <Button variant="ghost" onClick={() => void run(() => api.cancelSearchModelDownload())}>
            {t('cancel')}
          </Button>
        </div>
      )}
      {status === 'failed' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-warn">{t('failed')}</span>
          <Button variant="ghost" onClick={() => void run(() => api.downloadSearchModel())}>
            {t('retry')}
          </Button>
        </div>
      )}
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('failed') : ''}
      </p>
    </div>
  )
}
