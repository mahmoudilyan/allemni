import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'use-intl'
import { cn } from '../lib/cn'
import { IconButton } from './Button'

/** `side` slides in at the inline end (left in Arabic) at full height; `bottom` rises from the bottom edge, full width. */
export type DialogPlacement = 'center' | 'side' | 'bottom'

const PLACEMENT: Record<DialogPlacement, { scrim: string; panel: string }> = {
  center: { scrim: 'grid place-items-center p-4', panel: 'max-h-full max-w-180 rounded-xl border border-transparent motion-safe:animate-rise' },
  side: { scrim: 'flex justify-end', panel: 'h-full max-w-120 border-s border-border motion-safe:animate-fade' },
  bottom: { scrim: 'flex items-end pt-12', panel: 'max-h-full rounded-t-xl border-t border-border motion-safe:animate-rise' },
}

export type DialogProps = {
  title: ReactNode
  onClose(): void
  eyebrow?: ReactNode
  // Sits under the title, above the scrolling body: a stepper or tabs.
  below?: ReactNode
  footer?: ReactNode
  placement?: DialogPlacement
  children: ReactNode
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Mounted means open: the parent renders it conditionally. Focus moves in on mount and back to the opener on unmount.
export function Dialog({ title, onClose, eyebrow, below, footer, placement = 'center', children }: DialogProps) {
  const t = useTranslations('common')
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const pressedScrim = useRef(false)

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panel.current?.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !panel.current) return
    const tabbable = [...panel.current.querySelectorAll<HTMLElement>(TABBABLE)]
    const first = tabbable[0]
    const last = tabbable.at(-1)
    if (!first || !last) {
      event.preventDefault()
      return
    }
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === panel.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className={cn('fixed inset-0 z-50 bg-scrim motion-safe:animate-fade', PLACEMENT[placement].scrim)}
      onMouseDown={(event) => {
        pressedScrim.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // A text selection that starts inside the panel and ends on the scrim is not a dismissal.
        if (pressedScrim.current && event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={cn('flex w-full flex-col overflow-hidden bg-card text-fg shadow-overlay outline-none', PLACEMENT[placement].panel)}
      >
        <div className="flex items-start justify-between gap-2.5 px-5.5 pt-4.5 pb-3.5">
          <div className="min-w-0">
            {eyebrow ? (
              <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold tracking-eyebrow text-accent uppercase">
                {eyebrow}
              </div>
            ) : null}
            <h2 id={titleId} className="text-xl font-semibold text-balance">
              {title}
            </h2>
          </div>
          <IconButton icon="close" label={t('action.close')} onClick={onClose} />
        </div>
        {below}
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-5.5">{children}</div>
        {footer ? (
          <div className="flex flex-wrap justify-between gap-2.5 border-t border-border px-5.5 py-3.5">{footer}</div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
