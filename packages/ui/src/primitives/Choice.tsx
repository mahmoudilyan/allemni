import type { ReactNode } from 'react'
import { cn } from '../lib/cn'
import { Icon, type IconName } from './icons'
import { TILE, type TileTone } from './PageHeader'

/** A choice tile's frame (prototype `.choice`); a tile wrapping a native radio uses the `has-checked` look. */
export const CHOICE = cn(
  'flex items-start gap-3 rounded-lg border border-input bg-card p-3.5 text-start text-fg',
  'transition-[background-color,border-color,box-shadow] duration-150 ease-ui',
)
const PRESSED = 'enabled:hover:bg-hover aria-pressed:border-accent aria-pressed:ring-3 aria-pressed:ring-accent-soft disabled:cursor-not-allowed disabled:opacity-50'
export const CHOICE_RADIO = cn(
  CHOICE,
  'cursor-pointer hover:bg-hover has-checked:border-accent has-checked:ring-3 has-checked:ring-accent-soft',
  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
  'has-disabled:cursor-not-allowed has-disabled:opacity-50 has-disabled:hover:bg-card',
)

export type ChoiceProps = {
  pressed: boolean
  disabled?: boolean
  onClick?(): void
  icon?: IconName
  tone?: TileTone
  title: ReactNode
  body: ReactNode
  className?: string
}

/** A toggle tile with a title and a line under it: New plan's kinds and modes, a Guru's helper skills. */
export function Choice(p: ChoiceProps) {
  return (
    <button type="button" aria-pressed={p.pressed} disabled={p.disabled} onClick={p.onClick} className={cn(CHOICE, PRESSED, p.className)}>
      {p.icon && p.tone && <ChoiceTile icon={p.icon} tone={p.tone} />}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{p.title}</span>
        <span className="block text-sm text-muted">{p.body}</span>
      </span>
    </button>
  )
}

export function ChoiceTile({ icon, tone }: { icon: IconName; tone: TileTone }) {
  return (
    <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md', TILE[tone])}>
      <Icon name={icon} />
    </span>
  )
}
