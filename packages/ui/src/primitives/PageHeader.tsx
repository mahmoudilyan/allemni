import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

export type TileTone = 'a' | 'b' | 'c' | 'd'

export const TILE: Record<TileTone, string> = {
  a: 'bg-tile-a text-tile-a-ink',
  b: 'bg-tile-b text-tile-b-ink',
  c: 'bg-tile-c text-tile-c-ink',
  d: 'bg-tile-d text-tile-d-ink',
}

export type PageHeaderProps = {
  title: ReactNode
  // An <Icon> or a short plan code such as "TR".
  icon?: ReactNode
  // Without a tone the icon sits on the sunken neutral tile.
  tone?: TileTone
  subtitle?: ReactNode
  eyebrow?: ReactNode
}

export function PageHeader({ title, icon, tone, subtitle, eyebrow }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-1.5">
      {icon ? (
        <div
          className={cn(
            'mb-1 grid size-13 place-items-center rounded-xl text-title font-bold *:size-6.5',
            tone ? TILE[tone] : 'bg-sunken text-muted ring-1 ring-border ring-inset',
          )}
        >
          {icon}
        </div>
      ) : null}
      {eyebrow ? <div className="text-xs font-semibold tracking-eyebrow text-accent uppercase">{eyebrow}</div> : null}
      <h1 className="text-3xl font-bold tracking-title text-balance desk:text-4xl">{title}</h1>
      {subtitle ? <p className="m-0 text-muted text-pretty">{subtitle}</p> : null}
    </header>
  )
}
