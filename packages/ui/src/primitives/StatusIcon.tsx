import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { cn } from '../lib/cn'

export type Status = 'mastered' | 'learning' | 'next' | 'assumed' | 'locked'

// Shapes differ per status, so color is never the only cue.
const GLYPH: Record<Status, ReactNode> = {
  mastered: (
    <>
      <circle cx="8" cy="8" r="7" fill="var(--ok)" />
      <path d="m5 8.2 2 2 4-4.2" stroke="var(--bg)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  learning: (
    <>
      <circle cx="8" cy="8" r="6.3" fill="none" stroke="var(--accent)" strokeWidth="1.5" />
      <path d="M8 1.7a6.3 6.3 0 0 1 0 12.6z" fill="var(--accent)" />
    </>
  ),
  next: <circle cx="8" cy="8" r="6.3" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="2.4 2" />,
  assumed: (
    <>
      <circle cx="8" cy="8" r="6.3" fill="var(--hover)" stroke="var(--faint)" strokeWidth="1.3" />
      <path d="M5.2 8h5.6" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  locked: <circle cx="8" cy="8" r="6.3" fill="none" stroke="var(--faint)" strokeWidth="1.3" />,
}

export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const t = useTranslations('common')
  return (
    <svg viewBox="0 0 16 16" role="img" aria-label={t(`statusIcon.${status}`)} className={cn('size-4 shrink-0', className)}>
      {GLYPH[status]}
    </svg>
  )
}
