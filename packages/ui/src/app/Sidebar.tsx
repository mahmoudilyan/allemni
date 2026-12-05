import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { PlanDTO } from '@allemni/contract'
import { LOCALES } from '@allemni/core'
import { useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { LOCALE_ENDONYMS } from '../i18n/locale'
import { cn, Icon, Kbd, SegmentedControl, TILE } from '../primitives'
import { invalidateGuruVoice } from '../screens/gurus/useGurus'
import { PlanMenu, usePlansChanged } from '../screens/learning/PlanMenu'
import { planTone, useRungText } from '../screens/learning/newplan/rungs'
import { useToday } from '../screens/today/useToday'
import { useWeekdays } from '../screens/today/weekdays'
import { useApi } from './ApiProvider'
import { FOOT_NAV, MAIN_NAV, SCREEN_ICON, type Screen } from './nav'
import { UpdateNotice } from './UpdateNotice'
import { useAppState, useLocaleControl, useNav } from './useAppState'

// The logo mark is the same Latin letter in every language, as in the prototype.
const LOGO_MARK = 'A'

const LANGUAGE_OPTIONS = LOCALES.map((l) => ({ value: l, label: LOCALE_ENDONYMS[l], lang: l }))

export function LanguageSwitch() {
  const t = useTranslations('common')
  const { locale, setLocale } = useLocaleControl()
  return <SegmentedControl value={locale} options={LANGUAGE_OPTIONS} onChange={setLocale} label={t('languageSwitch.label')} />
}

// A plan is named by the learner, else by its target language in the interface language: "Turkish", "التركية"; a topic plan by its topic.
export function usePlanName(): (plan: Pick<PlanDTO, 'language'> & { customName?: string | null; topic?: string | null }) => string {
  const locale = useLocale()
  const names = new Intl.DisplayNames([locale], { type: 'language' })
  return (plan) => plan.customName ?? (plan.language === null ? (plan.topic ?? '') : (names.of(plan.language) ?? plan.language.toUpperCase()))
}

// The active plan's session estimate (the Notebook's count of cards due).
export function useSessionPreview() {
  const api = useApi()
  return useQuery({ queryKey: ['session', 'preview'], queryFn: () => api.startSession() })
}

// Every screen but Today reads the active plan, so switching refetches everything but a running session.
function useSwitchPlan(): (plan: Pick<PlanDTO, 'id' | 'active'>) => Promise<void> {
  const api = useApi()
  const queryClient = useQueryClient()
  return async (plan) => {
    if (plan.active) return
    await api.setActivePlan({ id: plan.id })
    // The next clip may be in the new plan's Guru's voice.
    await invalidateGuruVoice(queryClient)
    await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' || q.queryKey[1] === 'preview' })
  }
}

/** Makes `plan` the one in progress and opens its page. */
export function useOpenPlan(): (plan: Pick<PlanDTO, 'id' | 'active'>) => Promise<void> {
  const switchTo = useSwitchPlan()
  const { go } = useNav()
  return async (plan) => {
    await switchTo(plan)
    go('plan')
  }
}

/** Makes `plan` the one in progress when it is not (refetching every plan-scoped query), then opens its session. */
export function useStartPlan(): (plan: Pick<PlanDTO, 'id' | 'active'>) => Promise<void> {
  const switchTo = useSwitchPlan()
  const { go } = useNav()
  return async (plan) => {
    await switchTo(plan)
    go('session')
  }
}

export const SHORTCUT = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

const ROW = cn(
  'flex w-full items-center gap-2.25 rounded-sm px-2 py-1.25 text-start font-medium text-muted',
  'transition-[background-color,color] duration-150 ease-out hover:bg-hover hover:text-fg',
  'aria-[current=page]:bg-press aria-[current=page]:text-fg max-desk:min-h-11',
)

function Row(p: { lead: ReactNode; label: string; sub?: ReactNode; current?: boolean; trailing?: ReactNode; ariaLabel?: string; onClick(): void }) {
  return (
    <button type="button" className={ROW} aria-current={p.current ? 'page' : undefined} aria-label={p.ariaLabel} onClick={p.onClick}>
      {p.lead}
      {p.sub ? (
        // A second line under the label, so a long name keeps the row's whole width.
        <span className="flex min-w-0 flex-1 flex-col max-desk:pe-10">
          <span className="truncate">{p.label}</span>
          {p.sub}
        </span>
      ) : (
        <span className="min-w-0 truncate">{p.label}</span>
      )}
      {p.trailing}
    </button>
  )
}

function Trailing({ children }: { children: ReactNode }) {
  // Never wraps: the label beside it truncates instead.
  return <span className="ms-auto shrink-0 whitespace-nowrap text-xs text-muted tabular-nums">{children}</span>
}

const PLAN_TILE = 'grid size-4.5 shrink-0 place-items-center rounded-sm text-2xs leading-none font-bold'

// The "⋯" covers the progress figure while the pointer or focus is on the row; on a phone it always shows.
function PlanRow(p: { plan: PlanDTO; name: string; current: boolean; onOpen(): void }) {
  const t = useTranslations('common')
  const rung = useRungText()
  const [renaming, setRenaming] = useState(false)
  const week = useWeekdays()
  const percent = p.plan.progress.total ? Math.round((p.plan.progress.mastered / p.plan.progress.total) * 100) : 0
  const compact = week.compact(p.plan.days)
  const days =
    compact.kind === 'every' ? t('days.every') : compact.kind === 'range' ? t('days.range', { from: compact.from, to: compact.to }) : compact.text
  const lead = <span aria-hidden="true" className={cn(PLAN_TILE, TILE[planTone(p.plan)])}>{p.plan.code}</span>

  return (
    <PlanMenu
      plan={p.plan}
      name={p.name}
      onRename={() => setRenaming(true)}
      className="flex flex-col"
      triggerClassName={cn(
        'absolute end-1 top-1/2 -translate-y-1/2 bg-side desk:opacity-0',
        'desk:group-hover/plan:opacity-100 desk:group-focus-within/plan:opacity-100 desk:aria-expanded:opacity-100',
      )}
    >
      {renaming ? (
        <RenameField plan={p.plan} name={p.name} lead={lead} onDone={() => setRenaming(false)} />
      ) : (
        <Row
          lead={lead}
          label={p.name}
          current={p.current}
          sub={
            <span className="flex min-w-0 items-center gap-1.5 text-xs font-normal text-muted tabular-nums">
              <span aria-hidden="true" className="min-w-0 truncate">
                <bdi>{days}</bdi>
              </span>
              <span className="sr-only">{week.list(p.plan.days)}</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="shrink-0 whitespace-nowrap">
                {t('nav.planProgress', { level: rung.label(p.plan.progress.currentLevel), percent })}
              </span>
            </span>
          }
          onClick={p.onOpen}
        />
      )}
    </PlanMenu>
  )
}

// Enter (or leaving the field) saves, Escape puts the old name back. Empty goes back to the language's name.
function RenameField(p: { plan: PlanDTO; name: string; lead: ReactNode; onDone(): void }) {
  const t = useTranslations('learning.manage')
  const api = useApi()
  const changed = usePlansChanged()
  const [value, setValue] = useState(p.name)
  const [state, setState] = useState<'editing' | 'saving' | 'failed'>('editing')
  // Set once Escape or a save has ended the edit, so the blur that follows does not save again.
  const ended = useRef(false)

  async function save() {
    if (ended.current || state === 'saving') return
    const name = value.trim() || null
    if (name === p.name || (name === null && p.plan.customName === null)) {
      ended.current = true
      return p.onDone()
    }
    setState('saving')
    try {
      await changed(await api.updatePlan({ id: p.plan.id, name }))
      ended.current = true
      p.onDone()
    } catch {
      setState('failed')
    }
  }

  return (
    <div className="flex items-center gap-2.25 rounded-sm bg-press px-2 py-0.75 max-desk:min-h-11">
      {p.lead}
      <input
        type="text"
        aria-label={t('nameLabel')}
        aria-invalid={state === 'failed' || undefined}
        maxLength={60}
        autoFocus
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.currentTarget.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save()
          if (e.key === 'Escape') {
            e.stopPropagation()
            ended.current = true
            p.onDone()
          }
        }}
        className="min-w-0 flex-1 rounded-xs border border-input bg-card px-1.5 py-0.5 font-medium text-fg aria-invalid:border-warn"
      />
    </div>
  )
}

export type SidebarProps = {
  id: string
  // Under the desk breakpoint the sidebar is a drawer; on desk it is always shown.
  open: boolean
  navRef: RefObject<HTMLElement | null>
  onClose(): void
  onSearch(): void
}

export function Sidebar({ id, open, navRef, onClose, onSearch }: SidebarProps) {
  const t = useTranslations('common')
  const { screen, go, newPlan } = useNav()
  const { data: appState } = useAppState()
  const today = useToday()
  const planName = usePlanName()
  const openPlan = useOpenPlan()
  const due = today.data?.due ?? 0

  const item = (s: Screen, extra: { trailing?: ReactNode; ariaLabel?: string } = {}) => (
    <Row
      key={s}
      lead={<Icon name={SCREEN_ICON[s]} />}
      label={t(`nav.${s}`)}
      // A Guru's profile is a page of Gurus.
      current={screen === s || (s === 'gurus' && screen === 'guru')}
      onClick={() => go(s)}
      {...extra}
    />
  )

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (open && event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <nav
      id={id}
      ref={navRef}
      data-sidebar=""
      aria-label={t('nav.label')}
      onKeyDown={onKeyDown}
      className={cn(
        'flex w-63 shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain border-e border-border bg-side px-2 pt-2.5 pb-3',
        'max-desk:fixed max-desk:inset-y-0 max-desk:start-0 max-desk:z-40 max-desk:w-70 max-desk:max-w-6/7 max-desk:border-transparent max-desk:shadow-overlay',
        'max-desk:motion-safe:transition-[translate,visibility] max-desk:motion-safe:duration-200 max-desk:motion-safe:ease-ui',
        !open && 'max-desk:invisible max-desk:-translate-x-full max-desk:rtl:translate-x-full',
      )}
    >
      <div className="flex items-center gap-2 px-2 py-1.5 font-semibold">
        <span aria-hidden="true" className="grid size-5.5 place-items-center rounded-sm bg-fg font-display text-xs leading-none font-bold text-bg">
          {LOGO_MARK}
        </span>
        <span className="min-w-0 truncate">{t('appName')}</span>
      </div>
      <Row
        lead={<Icon name="search" />}
        label={t('nav.search')}
        trailing={
          <span className="ms-auto">
            <Kbd aria-hidden="true" dir="ltr">{SHORTCUT}</Kbd>
          </span>
        }
        onClick={onSearch}
      />
      {MAIN_NAV.map((s) =>
        s === 'today' && due > 0
          ? item(s, { trailing: <Trailing>{due}</Trailing>, ariaLabel: t('nav.todayDue', { count: due }) })
          : item(s),
      )}

      <div className="px-2 pt-3.5 pb-1 text-xs font-medium text-muted">{t('nav.yourPlans')}</div>
      {appState?.plans.map((plan) => (
        <PlanRow key={plan.id} plan={plan} name={planName(plan)} current={screen === 'plan' && plan.active} onOpen={() => void openPlan(plan)} />
      ))}
      <Row lead={<Icon name="plus" />} label={t('newPlan')} onClick={() => newPlan()} />

      <div className="mt-auto flex flex-col gap-2 pt-3">
        <UpdateNotice />
        <div className="flex flex-col gap-0.5">{FOOT_NAV.map((s) => item(s))}</div>
        <LanguageSwitch />
      </div>
    </nav>
  )
}
