import { cn } from '../lib/cn'

export type ProgressTone = 'ink' | 'accent'

export type ProgressBarProps = {
  // 0 to 1.
  value: number
  label: string
  tone?: ProgressTone
  className?: string
}

export function ProgressBar({ value, label, tone = 'ink', className }: ProgressBarProps) {
  const percent = Math.round(Math.min(Math.max(value, 0), 1) * 100)
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn('h-1.5 overflow-hidden rounded-full bg-hover', className)}
    >
      <span
        className={cn('block h-full rounded-full', tone === 'accent' ? 'bg-accent' : 'bg-fg')}
        style={{ inlineSize: `${percent}%` }}
      />
    </div>
  )
}
