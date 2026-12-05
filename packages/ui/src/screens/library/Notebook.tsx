import { useQuery } from '@tanstack/react-query'
import type { UseQueryResult } from '@tanstack/react-query'
import type { MemoryDTO } from '@allemni/contract'
import { useId, useState, type MouseEvent, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSessionPreview } from '../../app/Sidebar'
import { useAppState, useNav } from '../../app/useAppState'
import { Panel } from '../../primitives'
import { memoryKey } from '../gurus/useGurus'
import { settingsHref } from '../settings/Settings'
import { SearchBox, useDebounced } from './LibrarySearch'

const DEBOUNCE_MS = 250

/** A memory document's lines, without list markers: the Mac writes them as plain text. */
export function docLines(body: string | null): string[] {
  if (!body) return []
  return body
    .split('\n')
    .map((line) => line.trim().replace(/^[-•*]\s+/u, ''))
    .filter(Boolean)
}

export type NotebookProps = {
  /** On a Guru's profile: that Guru's notebook, which names it. Without one, Library's notebook for every Guru. */
  guruId?: string
  guruName?: string
}

/** What the Gurus know about the learner: Diary, Recaps and About me (spec §2, was memory L1 / L2 / L3). */
export function Notebook({ guruId, guruName }: NotebookProps) {
  const t = useTranslations('library.memory')
  const api = useApi()
  const headingId = useId()
  const memory = useQuery({ queryKey: memoryKey(guruId), queryFn: () => api.getMemory(guruId ? { guruId } : undefined) })
  const guru = guruId ? guruName : undefined
  return (
    // On a Guru the tab names the section, so it has no heading of its own.
    <section
      aria-labelledby={guruId ? undefined : headingId}
      aria-label={guruId ? t('guruTitle') : undefined}
      className="flex flex-col gap-3"
    >
      {!guruId && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <h2 id={headingId} className="text-base font-semibold">
            {t('title')}
          </h2>
          <p className="m-0 text-sm text-muted">{t('subtitle')}</p>
        </div>
      )}
      <MemorySearch />
      <div className="grid gap-3 wide:grid-cols-3">
        <Diary memory={memory} />
        <Recaps memory={memory} guru={guru} />
        <AboutMe memory={memory} guru={guru} />
      </div>
    </section>
  )
}

function MemorySearch() {
  const t = useTranslations('library.memory.search')
  const api = useApi()
  const format = useFormatter()
  const [draft, setDraft] = useState('')
  const query = useDebounced(draft.trim(), DEBOUNCE_MS)
  const hits = useQuery({ queryKey: ['memory', 'search', query], queryFn: () => api.searchMemory({ query }), enabled: query.length > 0 })
  const shown = query.length > 0 ? hits.data : undefined
  return (
    <>
      <SearchBox label={t('label')} placeholder={t('placeholder')} value={draft} onChange={setDraft} />
      {shown &&
        (shown.length === 0 ? (
          <p className="m-0 text-sm text-muted">{t('empty', { query })}</p>
        ) : (
          <Panel>
            <ul aria-label={t('results')} className="m-0 flex list-none flex-col p-0">
              {shown.map((hit, i) => (
                <li key={i} className="flex flex-col gap-0.5 border-b border-border px-4 py-2.5 last:border-b-0">
                  <span className="text-xs text-muted">
                    {t(`kind.${hit.kind}`, { date: format.dateTime(new Date(hit.at), { dateStyle: 'medium' }) })}
                  </span>
                  <span dir="auto" className="text-sm break-words">
                    {hit.text}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ))}
    </>
  )
}

function Layer(p: { title: string; body: ReactNode; children: ReactNode }) {
  const headingId = useId()
  return (
    <Panel role="region" aria-labelledby={headingId} className="flex flex-col gap-1.5 px-4 py-3.5">
      <h3 id={headingId} className="text-base font-semibold">
        {p.title}
      </h3>
      <p className="m-0 text-sm text-muted text-pretty">{p.body}</p>
      {p.children}
    </Panel>
  )
}

const LIST = 'm-0 mt-1 flex list-disc flex-col gap-0.75 ps-4.5 text-sm'

// What a layer shows while it loads, fails or is empty; `items` once it has some.
function LayerItems<T>(p: { query: UseQueryResult<T>; items: (data: T) => ReactNode[]; empty: string }) {
  const t = useTranslations('library.memory')
  if (p.query.isError) return <p className="m-0 mt-1 text-sm text-muted">{t('loadError')}</p>
  if (!p.query.data) return <div aria-busy="true" className="min-h-10" />
  const items = p.items(p.query.data)
  if (items.length === 0) return <p className="m-0 mt-1 text-sm text-muted text-pretty">{p.empty}</p>
  return <ul className={LIST}>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
}

/** A document line, in the explanation language the Mac wrote it in. */
function DocLine({ text }: { text: string }) {
  const lang = useAppState().data?.user?.explanationLocale ?? 'en'
  return (
    <span lang={lang} dir="auto" className="break-words">
      {text}
    </span>
  )
}

// Diary: what today's session holds (from the preview Today and the sidebar already load) and the plan document.
function Diary({ memory }: { memory: UseQueryResult<MemoryDTO> }) {
  const t = useTranslations('library.memory.diary')
  const preview = useSessionPreview()
  const today = preview.data
  const due = today?.steps.reduce((n, s) => n + (s.kind === 'reviews' ? s.cards.length : 0), 0) ?? 0
  const fresh = today?.steps.reduce((n, s) => n + (s.kind === 'new' ? s.nodes.length : 0), 0) ?? 0
  return (
    <Layer title={t('title')} body={t('body')}>
      <LayerItems
        query={memory}
        empty={t('empty')}
        items={(m) => [
          ...[due > 0 && t('due', { count: due }), fresh > 0 && t('new', { count: fresh })].filter((line) => line !== false),
          ...docLines(m.scope).map((line) => <DocLine key={line} text={line} />),
        ]}
      />
    </Layer>
  )
}

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>

// Recaps: the Recent document, the exact summary of this plan a Guru reads.
function Recaps({ memory, guru }: { memory: UseQueryResult<MemoryDTO>; guru?: string }) {
  const t = useTranslations('library.memory.recaps')
  return (
    <Layer title={t('title')} body={guru ? t.rich('bodyGuru', { guru, bdi }) : t('body')}>
      <LayerItems query={memory} empty={t('empty')} items={(m) => docLines(m.recent).map((line) => <DocLine key={line} text={line} />)} />
    </Layer>
  )
}

function AboutMe({ memory, guru }: { memory: UseQueryResult<MemoryDTO>; guru?: string }) {
  const t = useTranslations('library.memory.aboutMe')
  const { go } = useNav()
  const href = settingsHref('tutorMemory')

  function edit(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    history.replaceState(null, '', href)
    go('settings')
  }

  return (
    <Layer title={t('title')} body={guru ? t.rich('bodyGuru', { guru, bdi }) : t('body')}>
      <LayerItems
        query={memory}
        empty={t('empty')}
        items={(m) => [
          ...m.notes.map((note) => (
            <span key={note.id} dir="auto" className="break-words">
              {note.text}
            </span>
          )),
          ...docLines(m.preferences).map((line) => <DocLine key={line} text={line} />),
        ]}
      />
      <a href={href} onClick={edit} className="mt-auto self-start pt-2 text-sm font-medium text-accent hover:underline max-desk:py-3">
        {t('edit')}
      </a>
    </Layer>
  )
}
