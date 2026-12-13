import { useQueryClient } from '@tanstack/react-query'
import type { AppStateDTO, UserDTO } from '@allemni/contract'
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'use-intl'
import { SETTINGS_SECTIONS, type SettingsSectionId } from '../../app/nav'
import { APP_STATE_KEY, useAppState, useSurface } from '../../app/useAppState'
import { cn, Icon, PageHeader, type IconName } from '../../primitives'

type PageId = 'general' | SettingsSectionId

// The Settings list, in order. General gathers the small learning preferences; a section no
// page names (Plan 6's extensions) becomes a page of its own at the end.
const PAGES: { id: PageId; icon: IconName; sections: SettingsSectionId[] }[] = [
  { id: 'general', icon: 'gear', sections: ['time', 'memory'] },
  { id: 'language', icon: 'language', sections: ['language'] },
  { id: 'ai', icon: 'spark', sections: ['ai'] },
  { id: 'tutorMemory', icon: 'brain', sections: ['tutorMemory'] },
  { id: 'voice', icon: 'speaker', sections: ['voice', 'avatar'] },
  { id: 'phone', icon: 'phone', sections: ['phone'] },
]

type Page = { id: PageId; icon: IconName; sections: (typeof SETTINGS_SECTIONS)[number][] }

function pagesFor(surface: 'desktop' | 'phone'): Page[] {
  const shown = SETTINGS_SECTIONS.filter((s) => surface === 'desktop' || !s.desktopOnly)
  const named = new Set(PAGES.flatMap((p) => p.sections))
  const own = shown.filter((s) => !named.has(s.id)).map((s) => ({ id: s.id, icon: 'gear' as const, sections: [s.id] }))
  return [...PAGES, ...own]
    .map((p) => ({ ...p, sections: shown.filter((s) => p.sections.includes(s.id)) }))
    .filter((p) => p.sections.length > 0)
}

// The open page lives in the URL (#settings/voice), so a link can open a page directly.
const HASH = '#settings/'

function pageInUrl(pages: Page[]): PageId | null {
  const id = location.hash.startsWith(HASH) ? location.hash.slice(HASH.length) : null
  return pages.find((p) => p.id === id)?.id ?? null
}

export function settingsHref(page: PageId): string {
  return `${HASH}${page}`
}

// The list and the open page sit side by side from this width (the `desk` breakpoint).
const DESK = '(min-width: 45rem)'

function useDesk(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(DESK)
      query?.addEventListener('change', onChange)
      return () => query?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(DESK).matches ?? false,
  )
}

const ROW = cn(
  'flex items-center gap-2.25 rounded-sm px-2 py-1.25 text-start font-medium text-muted',
  'transition-[background-color,color] duration-150 ease-out hover:bg-hover hover:text-fg',
  'aria-[current=page]:bg-press aria-[current=page]:text-fg max-desk:min-h-11',
)

// Desk: the list beside the open page. Phone: the list alone, and a chosen page pushes in over it.
export function Settings() {
  const t = useTranslations('settings')
  const headingId = useId()
  const pages = pagesFor(useSurface())
  const [chosen, setChosen] = useState<PageId | null>(() => pageInUrl(pages))
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const desk = useDesk()
  // Where focus goes once the page or the list is shown. It moves in the same commit, never a frame later:
  // a late move would land wherever the learner is already typing.
  const focusNext = useRef<{ to: 'heading' } | { to: 'list'; page: PageId } | null>(null)
  useLayoutEffect(() => {
    const next = focusNext.current
    focusNext.current = null
    if (next?.to === 'heading') heading.current?.focus()
    else if (next?.to === 'list') list.current?.querySelector<HTMLElement>(`[data-page="${next.page}"]`)?.focus()
  }, [chosen])

  const open = pages.find((p) => p.id === chosen) ?? pages[0]
  if (!open) return null
  // On desk a page is always open beside the list; on the phone only a chosen one is.
  const current = chosen ?? (desk ? open.id : null)

  function choose(id: PageId) {
    // On the phone the list hides; focus follows the page that replaced it.
    if (!desk && id !== chosen) focusNext.current = { to: 'heading' }
    setChosen(id)
    history.replaceState(null, '', settingsHref(id))
  }

  function back() {
    if (chosen) focusNext.current = { to: 'list', page: chosen }
    setChosen(null)
    history.replaceState(null, '', location.pathname + location.search)
  }

  return (
    <div className="flex flex-col gap-7">
      <div className={cn(chosen && 'max-desk:hidden')}>
        <PageHeader icon={<Icon name="gear" />} title={t('title')} />
      </div>
      <div className="flex flex-col gap-6 desk:flex-row desk:items-start">
        <ul
          ref={list}
          aria-label={t('pages')}
          className={cn(
            'm-0 flex list-none flex-col gap-0.5 p-0 desk:w-48 desk:shrink-0',
            'max-desk:gap-0 max-desk:rounded-lg max-desk:border max-desk:border-border max-desk:bg-card',
            chosen && 'max-desk:hidden',
          )}
        >
          {pages.map((page) => (
            <li key={page.id} className="max-desk:border-t max-desk:border-border max-desk:first:border-t-0">
              <button
                type="button"
                data-page={page.id}
                aria-current={page.id === current ? 'page' : undefined}
                className={cn(ROW, 'w-full max-desk:rounded-none max-desk:px-3.5 max-desk:text-fg')}
                onClick={() => choose(page.id)}
              >
                <Icon name={page.icon} />
                <span className="min-w-0 flex-1">{t(`section.${page.id}`)}</span>
                <Icon name="caret" className="text-faint desk:hidden" />
              </button>
            </li>
          ))}
        </ul>

        <section aria-labelledby={headingId} className={cn('flex min-w-0 flex-1 flex-col gap-5', !chosen && 'max-desk:hidden')}>
          {chosen && (
            <button type="button" className={cn(ROW, '-ms-2 self-start desk:hidden')} onClick={back}>
              <Icon name="caret" className="rotate-180" />
              {t('back')}
            </button>
          )}
          <h2
            id={headingId}
            ref={heading}
            tabIndex={-1}
            className="border-b border-border pb-3 text-xl font-semibold text-balance focus:outline-none"
          >
            {t(`section.${open.id}`)}
          </h2>
          {open.sections.map(({ id, component: Section }) =>
            open.sections.length > 1 ? (
              <div key={id} className="flex max-w-xl flex-col gap-3">
                <h3 className="text-lg font-semibold">{t(`section.${id}`)}</h3>
                <Section />
              </div>
            ) : (
              <div key={id} className="flex max-w-xl flex-col gap-4">
                <Section />
              </div>
            ),
          )}
        </section>
      </div>
    </div>
  )
}

// Settings renders only behind the first-run gate, so a user always exists here.
export function useUser(): UserDTO {
  const user = useAppState().data?.user
  if (!user) throw new Error('Settings needs a signed-in user')
  return user
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

// Every settings call returns the updated user. Writing it into appState re-renders the
// whole app (html dir, formatters, time zone) without a refetch. Queries whose content
// depends on the user's settings refetch; the running session keeps its content.
export function useSaveUser() {
  const queryClient = useQueryClient()
  const [state, setState] = useState<SaveState>('idle')

  async function save(call: () => Promise<UserDTO>): Promise<boolean> {
    setState('saving')
    try {
      const user = await call()
      queryClient.setQueryData<AppStateDTO>(APP_STATE_KEY, (s) => s && { ...s, user })
      void queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== 'session' && q.queryKey[0] !== APP_STATE_KEY[0],
      })
      setState('saved')
      return true
    } catch {
      setState('failed')
      return false
    }
  }

  return { save, state }
}

// Both regions render empty first so their text is announced when it arrives.
export function SaveStatus({ state }: { state: SaveState }) {
  const t = useTranslations('settings')
  return (
    <>
      <p role="status" className="text-sm text-muted empty:hidden">
        {state === 'saved' ? t('save.done') : ''}
      </p>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {state === 'failed' ? t('save.error') : ''}
      </p>
    </>
  )
}
