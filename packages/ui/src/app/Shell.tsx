import { useQueryClient } from '@tanstack/react-query'
import type { AllemniApi, AllemniEvents } from '@allemni/contract'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { LocaleProvider } from '../i18n/LocaleProvider'
import { VoiceNotice } from '../audio/VoiceNotice'
import { Button } from '../primitives'
import { PairScreen } from '../screens/phone/PairScreen'
import { Unreachable } from '../screens/phone/Unreachable'
import { useApi } from './ApiProvider'
import { CommandPalette } from './CommandPalette'
import { ErrorState } from './ErrorState'
import { DIALOG_REGISTRY, SCREEN_REGISTRY, type Screen } from './nav'
import { Sidebar } from './Sidebar'
import { Topbar, type ShellMode } from './Topbar'
import {
  isUnauthorized,
  LocaleControlContext,
  type MakeGuruOpts,
  type NewPlanOpts,
  NavContext,
  useAppState,
  useLocaleState,
  useSurface,
} from './useAppState'

// The other device (Mac or phone) changed something: refetch what is on screen. The running
// session keeps its content, as with a language switch; Today's preview of it is refetched.
function useRefreshOnDataChanged() {
  const api = useApi() as AllemniApi & Partial<AllemniEvents>
  const queryClient = useQueryClient()
  useEffect(
    () =>
      api.onEvent?.((event) => {
        if (event.type !== 'data.changed') return
        const running = (key: readonly unknown[]) => key[0] === 'session' && key[1] !== 'preview'
        void queryClient.invalidateQueries({ predicate: (q) => !running(q.queryKey) })
      }),
    [api, queryClient],
  )
}

// The sidebar docks at this width (the `desk` breakpoint); an open drawer closes when it does.
const DESK = '(min-width: 45rem)'

// One stable tree for every locale: switching language re-renders, never remounts, the screen.
export function Shell() {
  const appState = useAppState()
  const surface = useSurface()
  useRefreshOnDataChanged()
  const user = appState.data?.user ?? null
  const { locale, setLocale, failed, dismissError } = useLocaleState(user)
  const [screen, setScreen] = useState<Screen>('today')
  const [drawer, setDrawer] = useState(false)
  const [palette, setPalette] = useState(false)
  const [newPlanOpen, setNewPlanOpen] = useState<NewPlanOpts | null>(null)
  const [makeGuruOpen, setMakeGuruOpen] = useState<MakeGuruOpts | null>(null)
  const [guruId, setGuruId] = useState<string | null>(null)
  const main = useRef<HTMLElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const menuId = useId()
  const sidebarId = useId()
  // Focus moves after the commit that closes the drawer: until then the page behind it is inert.
  const pendingFocus = useRef<(() => HTMLElement | null) | null>(null)
  // First run stays on onboarding until it navigates away, even after the placement check has
  // created the learner (a refetched app state then has a user while onboarding is still open).
  const [firstRun, setFirstRun] = useState<'unknown' | 'open' | 'closed'>('unknown')
  if (firstRun === 'unknown' && appState.isSuccess) setFirstRun(user ? 'closed' : 'open')
  const onboarding = !user || firstRun === 'open'

  function go(next: Screen) {
    setFirstRun('closed')
    setScreen(next)
    setDrawer(false)
    if (scroller.current) scroller.current.scrollTop = 0
    main.current?.focus()
    pendingFocus.current = () => main.current
  }

  function newPlan(opts: NewPlanOpts = {}) {
    setDrawer(false)
    if (DIALOG_REGISTRY.newPlan) setNewPlanOpen(opts)
    else go('learning')
  }

  function openGuru(id: string) {
    setGuruId(id)
    go('guru')
  }

  function makeGuru(opts: MakeGuruOpts = {}) {
    setDrawer(false)
    if (DIALOG_REGISTRY.makeGuru) setMakeGuruOpen(opts)
  }

  function closeDrawer() {
    setDrawer(false)
    pendingFocus.current = () => document.getElementById(menuId)
  }

  // A failed background refetch keeps the current screen; only a revoked or unpaired phone leaves it.
  let mode: ShellMode = 'bare'
  let content: ReactNode = <div aria-busy="true" className="min-h-48" />
  const retry = () => void appState.refetch()
  if (isUnauthorized(appState.error)) {
    content = <PairScreen />
  } else if (appState.data) {
    const Current = SCREEN_REGISTRY[onboarding ? 'onboarding' : screen]
    content = <Current />
    if (!onboarding) mode = screen === 'session' ? 'session' : 'nav'
  } else if (appState.isError) {
    content =
      surface === 'phone' ? (
        <Unreachable onRetry={retry} pending={appState.isFetching} />
      ) : (
        <ErrorState onRetry={retry} pending={appState.isFetching} />
      )
  }

  useEffect(() => {
    if (mode !== 'nav') return
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setDrawer(false)
        setPalette(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode])

  useLayoutEffect(() => {
    if (drawer) sidebar.current?.querySelector('button')?.focus()
  }, [drawer])

  useLayoutEffect(() => {
    pendingFocus.current?.()?.focus()
    pendingFocus.current = null
  })

  useEffect(() => {
    const desk = drawer ? window.matchMedia?.(DESK) : undefined
    if (!desk) return
    const close = () => desk.matches && setDrawer(false)
    desk.addEventListener('change', close)
    return () => desk.removeEventListener('change', close)
  }, [drawer])

  const NewPlan = DIALOG_REGISTRY.newPlan
  const MakeGuru = DIALOG_REGISTRY.makeGuru

  return (
    <LocaleControlContext.Provider value={{ locale, setLocale }}>
      <LocaleProvider locale={locale} timeZone={user?.timeZone}>
        <NavContext.Provider value={{ screen, go, newPlan, guruId, openGuru, makeGuru }}>
          <DocumentTitle screen={mode === 'bare' ? null : screen} />
          <div className="flex h-dvh bg-bg text-fg">
            <SkipLink />
            {mode === 'nav' && (
              <>
                <Sidebar
                  id={sidebarId}
                  open={drawer}
                  navRef={sidebar}
                  onClose={closeDrawer}
                  onSearch={() => {
                    setDrawer(false)
                    setPalette(true)
                  }}
                />
                {drawer && (
                  <div aria-hidden="true" onClick={closeDrawer} className="fixed inset-0 z-30 bg-scrim motion-safe:animate-fade desk:hidden" />
                )}
              </>
            )}
            <div ref={scroller} inert={drawer} className="flex min-w-0 flex-1 flex-col overflow-y-auto">
              <Topbar
                mode={mode}
                menu={{ id: menuId, open: drawer, controls: sidebarId, onToggle: () => setDrawer((open) => !open) }}
              />
              <main
                id="main"
                ref={main}
                tabIndex={-1}
                className="mx-auto w-full max-w-page flex-1 pt-4.5 pb-20 focus:outline-none max-desk:px-safe desk:px-6"
              >
                <LanguageError failed={failed} onDismiss={dismissError} />
                {content}
              </main>
            </div>
          </div>
          {palette && mode === 'nav' && <CommandPalette onClose={() => setPalette(false)} />}
          {newPlanOpen && NewPlan && <NewPlan key={newPlanOpen.draftId ?? 'new'} {...newPlanOpen} onClose={() => setNewPlanOpen(null)} />}
          {makeGuruOpen && MakeGuru && <MakeGuru editId={makeGuruOpen.editId} step={makeGuruOpen.step} onClose={() => setMakeGuruOpen(null)} />}
          <VoiceNotice />
        </NavContext.Provider>
      </LocaleProvider>
    </LocaleControlContext.Provider>
  )
}

function DocumentTitle({ screen }: { screen: Screen | null }) {
  const t = useTranslations('common')
  const appName = t('appName')
  const title = screen ? t('documentTitle', { screen: t(`nav.${screen}`), appName }) : appName
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}

function SkipLink() {
  const t = useTranslations('common')
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-16 focus:z-50 focus:rounded-sm focus:bg-card focus:px-3 focus:py-2"
    >
      {t('skipToContent')}
    </a>
  )
}

// Rendered empty first so the alert is announced when its text arrives.
function LanguageError({ failed, onDismiss }: { failed: boolean; onDismiss(): void }) {
  const t = useTranslations('common')
  return (
    <div role="alert">
      {failed && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-md border border-warn bg-card px-4 py-3">
          <p className="text-sm">{t('languageSwitch.error')}</p>
          <Button variant="ghost" onClick={onDismiss} className="ms-auto">
            {t('action.dismiss')}
          </Button>
        </div>
      )}
    </div>
  )
}
