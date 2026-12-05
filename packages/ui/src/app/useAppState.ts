import type { PlanKind } from '@allemni/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type AppStateDTO, type UserDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { createContext, useContext, useRef, useState } from 'react'
import { detectInitialLocale } from '../i18n/locale'
import { useApi } from './ApiProvider'
import type { Step } from '../screens/gurus/builder/draft'
import type { Screen } from './nav'

export const APP_STATE_KEY = ['appState'] as const

export function useAppState() {
  const api = useApi()
  return useQuery({
    queryKey: APP_STATE_KEY,
    queryFn: () => api.getAppState(),
    // An unpaired phone gets 401 every time; it goes straight to pairing.
    retry: (failures, error) => !isUnauthorized(error) && failures < 1,
  })
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'unauthorized'
}

// `newPlan` opens the New plan window from anywhere (sidebar, topbar, palette, Learning hub), with a Guru from its profile,
// on a type (the Learning hub's cards), or on a draft being written (Today's card).
// `guruId` is the Guru the 'guru' screen shows; `openGuru` sets it and goes there.
// `makeGuru` opens the Make a Guru window (or edits one, from `step`); it does nothing until that window is registered.
export type MakeGuruOpts = { editId?: string; step?: Step }
export type NewPlanOpts = { guruId?: string; draftId?: string; kind?: PlanKind }
export type Nav = {
  screen: Screen
  go(s: Screen): void
  newPlan(opts?: NewPlanOpts): void
  guruId: string | null
  openGuru(id: string): void
  makeGuru(opts?: MakeGuruOpts): void
}
export const NavContext = createContext<Nav | null>(null)

export function useNav(): Nav {
  const nav = useContext(NavContext)
  if (!nav) throw new Error('useNav must be used inside <App>')
  return nav
}

export type LocaleControl = { locale: Locale; setLocale(l: Locale): void }
export const LocaleControlContext = createContext<LocaleControl | null>(null)

export function useLocaleControl(): LocaleControl {
  const control = useContext(LocaleControlContext)
  if (!control) throw new Error('useLocaleControl must be used inside <App>')
  return control
}

// Which shell renders the app. The phone hides settings that only work on the Mac.
export type Surface = 'desktop' | 'phone'
export const SurfaceContext = createContext<Surface>('desktop')

export function useSurface(): Surface {
  return useContext(SurfaceContext)
}

// Owned by App. First run keeps the choice locally; a signed-in switch is optimistic and
// reverts on failure. The running session keeps its content, so ['session'] is not invalidated.
export function useLocaleState(user: UserDTO | null) {
  const api = useApi()
  const queryClient = useQueryClient()
  const [firstRun, setFirstRun] = useState<Locale>(() => detectInitialLocale(navigator.languages))
  const [pending, setPending] = useState<Locale | null>(null)
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)

  const locale = user ? (pending ?? user.uiLocale) : firstRun

  async function setLocale(next: Locale) {
    setFailed(false)
    if (!user) return setFirstRun(next)
    if (next === locale) return
    const request = ++latest.current
    setPending(next)
    try {
      const updated = await api.setLocale({ locale: next, scope: 'both' })
      queryClient.setQueryData<AppStateDTO>(APP_STATE_KEY, (state) => state && { ...state, user: updated })
      void queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== 'session' && q.queryKey[0] !== APP_STATE_KEY[0],
      })
    } catch {
      if (request === latest.current) setFailed(true)
    } finally {
      if (request === latest.current) setPending(null)
    }
  }

  return { locale, setLocale, failed, dismissError: () => setFailed(false) }
}
