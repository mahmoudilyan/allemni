import { LOCALES } from '@allemni/core'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'use-intl'
import { LOCALE_ENDONYMS } from '../i18n/locale'
import { cn, Icon, type IconName } from '../primitives'
import { FOOT_NAV, MAIN_NAV, SCREEN_ICON } from './nav'
import { useGurus } from '../screens/gurus/useGurus'
import { usePlanName } from './Sidebar'
import { useAppState, useLocaleControl, useNav } from './useAppState'

type Command = { id: string; icon: IconName; label: string; keywords?: string; run(): void }

function useCommands(): Command[] {
  const t = useTranslations('common')
  const { go, newPlan, openGuru } = useNav()
  const gurus = useGurus().data ?? []
  const { locale, setLocale } = useLocaleControl()
  const { data: appState } = useAppState()
  const planName = usePlanName()
  const plan = appState?.plans.find((p) => p.active)

  return [
    { id: 'session', icon: 'cards', label: t('palette.startSession'), keywords: t('palette.sessionKeywords'), run: () => go('session') },
    { id: 'new-plan', icon: 'plus', label: t('newPlan'), run: () => newPlan() },
    ...MAIN_NAV.map((s) => ({ id: s, icon: SCREEN_ICON[s], label: t(`nav.${s}`), run: () => go(s) })),
    ...(plan ? [{ id: 'plan', icon: SCREEN_ICON.plan, label: planName(plan), keywords: t('nav.plan'), run: () => go('plan') }] : []),
    ...gurus.map((g) => ({ id: `guru-${g.id}`, icon: SCREEN_ICON.guru, label: g.name, keywords: `${t('nav.gurus')} ${g.role}`, run: () => openGuru(g.id) })),
    ...FOOT_NAV.map((s) => ({ id: s, icon: SCREEN_ICON[s], label: t(`nav.${s}`), run: () => go(s) })),
    ...LOCALES.filter((l) => l !== locale).map((l) => ({
      id: `locale-${l}`,
      icon: 'language' as const,
      label: t('palette.switchLanguage', { language: LOCALE_ENDONYMS[l] }),
      run: () => setLocale(l),
    })),
  ]
}

function matches(command: Command, query: string): boolean {
  const q = query.trim().toLocaleLowerCase()
  return !q || `${command.label} ${command.keywords ?? ''}`.toLocaleLowerCase().includes(q)
}

// Mounted means open. A combobox over a listbox: focus stays in the field, arrows move the active option.
export function CommandPalette({ onClose }: { onClose(): void }) {
  const t = useTranslations('common')
  const commands = useCommands()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  // Read while rendering, before this palette takes focus.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  const pressedScrim = useRef(false)
  const listId = useId()
  const optionId = (i: number) => `${listId}-${i}`

  const results = commands.filter((c) => matches(c, query))
  const current = Math.min(active, results.length - 1)

  // Back to the opener on close, unless the command already moved focus (navigation focuses <main>).
  useLayoutEffect(() => {
    const box = panel.current
    field.current?.focus()
    return () => {
      const focus = document.activeElement
      const stranded = !focus || focus === document.body || box?.contains(focus)
      if (stranded && opener?.isConnected) opener.focus()
    }
  }, [opener])

  function run(command: Command | undefined) {
    if (!command) return
    command.run()
    onClose()
  }

  function move(next: number) {
    if (results.length === 0) return
    const index = (next + results.length) % results.length
    setActive(index)
    document.getElementById(optionId(index))?.scrollIntoView?.({ block: 'nearest' })
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case 'Escape':
        event.stopPropagation()
        onClose()
        break
      case 'ArrowDown':
        event.preventDefault()
        move(current + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        move(current - 1)
        break
      case 'Enter':
        event.preventDefault()
        run(results[current])
        break
      // The field is the only stop; Tab would otherwise leave the modal.
      case 'Tab':
        event.preventDefault()
        break
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-scrim px-4 pt-24 motion-safe:animate-fade max-desk:pt-4"
      onMouseDown={(event) => {
        pressedScrim.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (pressedScrim.current && event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.title')}
        onKeyDown={onKeyDown}
        className="flex max-h-full w-full max-w-140 flex-col overflow-hidden rounded-xl border border-transparent bg-card text-fg shadow-overlay motion-safe:animate-rise"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Icon name="search" className="text-muted" />
          <input
            ref={field}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? optionId(current) : undefined}
            aria-label={t('palette.title')}
            placeholder={t('palette.placeholder')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            // The field holds focus for as long as the palette is open; the caret and the active row show it.
            style={{ outline: 'none' }}
            className="min-h-12 min-w-0 flex-1 bg-transparent text-md placeholder:text-muted"
          />
        </div>
        <ul id={listId} role="listbox" aria-label={t('palette.title')} className="overflow-y-auto overscroll-contain p-1.5 empty:hidden">
          {results.map((command, i) => (
            <li
              key={command.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === current}
              onMouseMove={() => setActive(i)}
              onClick={() => run(command)}
              className={cn(
                'flex cursor-pointer items-center gap-2.25 rounded-sm px-2 py-1.75 font-medium text-muted max-desk:min-h-11',
                'aria-selected:bg-press aria-selected:text-fg',
              )}
            >
              <Icon name={command.icon} />
              <span className="min-w-0 truncate">{command.label}</span>
            </li>
          ))}
        </ul>
        {results.length === 0 && <p className="m-0 px-4 py-6 text-center text-muted">{t('palette.empty')}</p>}
      </div>
    </div>,
    document.body,
  )
}
