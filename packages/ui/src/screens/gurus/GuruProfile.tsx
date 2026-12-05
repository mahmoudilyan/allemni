import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { GuruDTO, GuruSkillDTO, GuruSourceDTO } from '@allemni/contract'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { TOPIC_METHODS } from '@allemni/core'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { useOpenPlan } from '../../app/Sidebar'
import { useAppState, useNav, useSurface } from '../../app/useAppState'
import { Avatar, Button, Chip, Dialog, Icon, IconButton, Panel, Tabs, TILE, cn, type IconName, type TileTone } from '../../primitives'
import { Notebook } from '../library/Notebook'
import { CopyGuruDialog } from './CopyGuruDialog'
import { OriginChip } from './GuruCard'
import { GuruVoiceTab } from './GuruVoiceTab'
import { GURUS_KEY, invalidateGuruVoice, useGuru } from './useGurus'

type Tab = 'about' | 'skills' | 'sources' | 'voice' | 'knows'
const TABS: Tab[] = ['about', 'skills', 'sources', 'voice', 'knows']

/** A Guru's page (prototype C `viewGuru`): who it is, and five tabs about it. */
export function GuruProfile() {
  const { guruId } = useNav()
  const guru = useGuru(guruId)
  if (guru.isError) return <ErrorState onRetry={() => void guru.refetch()} pending={guru.isFetching} />
  if (!guru.data) return <div aria-busy="true" className="min-h-48" />
  // Keyed so another Guru starts on About.
  return <Profile key={guru.data.id} guru={guru.data} />
}

function Profile({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus.profile')
  const [tab, setTab] = useState<Tab>('about')
  const panelId = useId()
  return (
    <div className="flex flex-col gap-7">
      <Head guru={guru} />
      <div className="flex flex-col gap-4">
        <Tabs
          value={tab}
          onChange={setTab}
          label={t('tabs.label', { name: guru.name })}
          options={TABS.map((value) => ({ value, label: t(`tabs.${value}`) }))}
        />
        <section id={panelId} aria-label={t(`tabs.${tab}`)}>
          {tab === 'about' && <About guru={guru} />}
          {tab === 'skills' && <Skills skills={guru.skills} />}
          {tab === 'sources' && <Sources sources={guru.sources} />}
          {tab === 'voice' && <GuruVoiceTab guru={guru} />}
          {tab === 'knows' && <Knows guru={guru} />}
        </section>
      </div>
    </div>
  )
}

function useLanguageName(): (code: string) => string {
  const locale = useLocale()
  const names = new Intl.DisplayNames([locale], { type: 'language' })
  return (code) => names.of(code) ?? code
}

function Head({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus.profile')
  const api = useApi()
  const { go, newPlan } = useNav()
  const onMac = useSurface() === 'desktop'
  const languageName = useLanguageName()
  const languages = useQuery({ queryKey: ['languages'], queryFn: () => api.listLanguages() })
  // A topic Guru plans topics; a language Guru any plan language it speaks. Without AI, the New plan window says what it needs.
  const plannable = new Set(languages.data?.map((l) => l.language))
  const canPlan = guru.skills.some((s) => s.kind === 'method' && TOPIC_METHODS.some((m) => m === s.id)) || guru.speaks.some((l) => plannable.has(l))
  const first = guru.speaks[0] ?? 'en'

  return (
    <div className="flex flex-wrap items-center gap-4.5">
      <Avatar face={guru.face} color={guru.color} size="xl" />
      <div className="flex min-w-55 flex-1 flex-col items-start gap-1">
        <OriginChip guru={guru} kind="profile" />
        <h1 className="text-3xl font-bold tracking-title text-balance desk:text-4xl">
          <bdi>{guru.name}</bdi>
        </h1>
        <p className="m-0 text-muted">{guru.role}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="secondary" onClick={() => go('talk')}>
          <Icon name="chat" />
          {t('talk')}
        </Button>
        {canPlan ? (
          <Button variant="primary" onClick={() => newPlan({ guruId: guru.id })}>
            {t('planWith', { name: guru.name })}
          </Button>
        ) : (
          languages.data && <p className="m-0 max-w-60 text-sm text-muted text-pretty">{t('laterLanguage', { language: languageName(first) })}</p>
        )}
        {onMac && guru.origin === 'preset' && <CopyButton guru={guru} />}
        {onMac && guru.editable && <MoreMenu guru={guru} />}
      </div>
    </div>
  )
}

/** A preset's character is changed in a copy of the learner's own. */
function CopyButton({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus.copy')
  const [copying, setCopying] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setCopying(true)}>
        {t('action')}
      </Button>
      {copying && <CopyGuruDialog guru={guru} onClose={() => setCopying(false)} />}
    </>
  )
}

const MENU_ITEM = cn(
  'flex w-full items-center rounded-sm px-2 py-1.5 text-start font-medium text-fg max-desk:min-h-11',
  'transition-[background-color] duration-150 ease-out hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
)

/** Edit and Delete for the learner's own Guru; a preset has Make my own copy instead. */
function MoreMenu({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus.profile')
  const { makeGuru } = useNav()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open])

  function close(refocus = true) {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'Escape') {
      event.stopPropagation()
      close()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      items[(index + step + items.length) % items.length]?.focus()
    } else if (event.key === 'Tab') {
      close(false)
    }
  }

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <IconButton
        ref={trigger}
        icon="more"
        label={t('more', { name: guru.name })}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={t('more', { name: guru.name })}
          onKeyDown={onKeyDown}
          className="absolute end-0 top-full z-20 mt-1 flex min-w-40 flex-col gap-0.5 rounded-lg border border-transparent bg-card p-1 shadow-overlay"
        >
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={MENU_ITEM}
            onClick={() => {
              close(false)
              makeGuru({ editId: guru.id })
            }}
          >
            {t('edit')}
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={MENU_ITEM}
            onClick={() => {
              close()
              setDeleting(true)
            }}
          >
            {t('delete')}
          </button>
        </div>
      )}
      {deleting && <DeleteGuruDialog guru={guru} onClose={() => setDeleting(false)} />}
    </div>
  )
}

function DeleteGuruDialog({ guru, onClose }: { guru: GuruDTO; onClose(): void }) {
  const t = useTranslations('gurus.delete')
  const api = useApi()
  const queryClient = useQueryClient()
  const { go } = useNav()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    setPending(true)
    setFailed(false)
    try {
      const left = await api.deleteGuru({ id: guru.id })
      queryClient.setQueryData(GURUS_KEY, left)
      // The gallery already has the new list; the rest refreshes behind it.
      go('gurus')
      void invalidateGuruVoice(queryClient)
    } catch {
      setFailed(true)
      setPending(false)
    }
  }

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t('cancel', { name: guru.name })}
      </Button>
      <Button variant="primary" pending={pending} onClick={() => void remove()}>
        {t('confirm')}
      </Button>
    </>
  )
  return (
    <Dialog title={t('title', { name: guru.name })} onClose={onClose} footer={footer}>
      <p className="m-0 text-pretty">{t('body', { count: guru.plans.length })}</p>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('failed') : ''}
      </p>
    </Dialog>
  )
}

function About({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus')
  const locale = useLocale()
  const languageName = useLanguageName()
  const { data: appState } = useAppState()
  const onMac = useSurface() === 'desktop'
  const [copying, setCopying] = useState(false)
  const openPlan = useOpenPlan()
  const and = new Intl.ListFormat(locale, { type: 'conjunction' })
  const or = new Intl.ListFormat(locale, { type: 'disjunction' })
  const languages = and.format(guru.speaks.map(languageName))
  const speaks = guru.explainsIn.length
    ? t('about.speaksValue', { languages, explains: or.format(guru.explainsIn.map(languageName)) })
    : languages
  const method = guru.skills.find((s) => s.kind === 'method')
  const madeBy =
    guru.origin === 'preset'
      ? t.rich('about.madeByPreset', {
          copy: (chunks) =>
            onMac ? (
              <button type="button" onClick={() => setCopying(true)} className="font-medium text-accent hover:underline">
                {chunks}
              </button>
            ) : (
              chunks
            ),
        })
      : guru.origin === 'copy' && guru.copyOf
        ? t('about.madeByCopy', { preset: guru.copyOf })
        : t('about.madeByYou')

  const rows: [string, ReactNode, string?][] = [
    [t('about.who'), guru.role],
    [t('about.personality'), guru.personality, 'auto'],
    [t('about.speaks'), speaks],
    [t('about.corrections'), t(`correction.${guru.correction}`)],
    ...(method ? [[t('about.teachesBy'), method.name] as [string, ReactNode]] : []),
    [t('about.madeBy'), madeBy],
    [
      t('about.plans'),
      guru.plans.length === 0 ? (
        t('about.noPlans')
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0">
          {guru.plans.map((p) => {
            const plan = p.archived ? undefined : appState?.plans.find((x) => x.id === p.id)
            return (
              <li key={p.id}>
                {plan ? (
                  <button type="button" onClick={() => void openPlan(plan)} className="font-medium text-accent hover:underline">
                    <bdi>{p.name}</bdi>
                  </button>
                ) : (
                  <span className="text-muted">{t('about.archived', { name: p.name })}</span>
                )}
              </li>
            )
          })}
        </ul>
      ),
    ],
  ]

  return (
    <Panel>
      <dl className="m-0 flex flex-col gap-2.5 px-4 py-3.5 text-control">
        {rows.map(([term, value, dir]) => (
          <div key={term} className="flex flex-col gap-0.5 desk:flex-row desk:gap-4">
            <dt className="shrink-0 text-muted desk:w-37.5">{term}</dt>
            <dd dir={dir} className="m-0 min-w-0 flex-1 text-pretty">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {copying && <CopyGuruDialog guru={guru} onClose={() => setCopying(false)} />}
    </Panel>
  )
}

const TONES: TileTone[] = ['a', 'b', 'c', 'd']

/** A row of a list panel (prototype C `.conn`): a tile, two lines and a chip at the end. */
export function Row(p: { icon?: IconName; tone?: TileTone; title: ReactNode; line: ReactNode; end?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-t border-border px-3.5 py-2.75 first:border-t-0">
      <span className="flex w-8 shrink-0">
        {p.icon && p.tone && (
          <span aria-hidden="true" className={cn('grid size-7 place-items-center rounded-md *:size-4', TILE[p.tone])}>
            <Icon name={p.icon} />
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium break-words">{p.title}</span>
        <span className="text-sm text-muted">{p.line}</span>
      </span>
      {p.end}
    </li>
  )
}

/** A disabled "+ …" row that says when it comes. */
function LaterRow(p: { label: string; later: string }) {
  const id = useId()
  return (
    <li className="flex items-center gap-3 border-t border-border px-3.5 py-2.75">
      <span className="w-8 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <button type="button" disabled aria-describedby={id} className="font-medium text-muted disabled:cursor-not-allowed">
          {p.label}
        </button>
        <span id={id} className="text-sm text-muted">
          {p.later}
        </span>
      </span>
    </li>
  )
}

function Skills({ skills }: { skills: GuruSkillDTO[] }) {
  const t = useTranslations('gurus.skills')
  return (
    <Panel>
      <ul className="m-0 list-none p-0">
        {skills.map((skill, i) => (
          <Row
            key={skill.id}
            icon="spark"
            tone={TONES[i % TONES.length]}
            title={skill.name}
            line={t(skill.kind)}
            end={skill.active ? <Chip tone="ok">{t('ready')}</Chip> : <Chip>{t('later')}</Chip>}
          />
        ))}
        <LaterRow label={t('addFolder')} later={t('addFolderLater')} />
      </ul>
    </Panel>
  )
}

export const SOURCE_ROW: Record<GuruSourceDTO['kind'], { icon: IconName; tone: TileTone }> = {
  book: { icon: 'book', tone: 'c' },
  youtube_library: { icon: 'video', tone: 'd' },
  mcp: { icon: 'plug', tone: 'b' },
}

// Books, then YouTube libraries, then MCP connections, as the prototype lists them.
export const SOURCE_ORDER: GuruSourceDTO['kind'][] = ['book', 'youtube_library', 'mcp']

function Sources({ sources }: { sources: GuruSourceDTO[] }) {
  const t = useTranslations('gurus.sources')
  const { go } = useNav()
  const sorted = SOURCE_ORDER.flatMap((kind) => sources.filter((s) => s.kind === kind))

  function openLibrary(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    go('library')
  }

  return (
    <Panel>
      <ul className="m-0 list-none p-0">
        {sorted.map((source) => (
          <Row
            key={`${source.kind}:${source.title}`}
            {...SOURCE_ROW[source.kind]}
            title={<bdi>{source.title}</bdi>}
            line={t(source.kind)}
            end={<Chip>{t('later')}</Chip>}
          />
        ))}
        <Row
          icon="library"
          tone="a"
          title={t('library')}
          line={t('libraryLine')}
          end={
            <a href="#library" onClick={openLibrary} className="text-sm font-medium text-accent hover:underline max-desk:py-3">
              {t('openLibrary')}
            </a>
          }
        />
        <LaterRow label={t('connect')} later={t('later')} />
      </ul>
    </Panel>
  )
}

function Knows({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus.knows')
  return (
    <div className="flex flex-col gap-3">
      <Notebook guruId={guru.id} guruName={guru.name} />
      <p className="m-0 text-sm text-muted text-pretty">{t('note')}</p>
    </div>
  )
}
