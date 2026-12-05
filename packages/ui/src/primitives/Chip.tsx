import type { HTMLAttributes } from 'react'
import { cn } from '../lib/cn'

export type ChipTone = 'neutral' | 'ok' | 'accent' | 'warn'

const TONE: Record<ChipTone, string> = {
  neutral: 'bg-hover text-muted',
  ok: 'bg-ok-soft text-ok',
  accent: 'bg-accent-soft text-accent',
  warn: 'bg-warn-soft text-warn',
}

export type ChipProps = { tone?: ChipTone } & HTMLAttributes<HTMLSpanElement>

export function Chip({ tone = 'neutral', className, ...rest }: ChipProps) {
  return (
    <span
      className={cn(
        'inline-flex h-5.5 items-center gap-1.25 whitespace-nowrap rounded-full px-2 text-xs font-medium',
        TONE[tone],
        className,
      )}
      {...rest}
    />
  )
}
