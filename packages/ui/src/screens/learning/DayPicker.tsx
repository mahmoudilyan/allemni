import { onDay, toggleDay } from '@allemni/core'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { cn } from '../../primitives'
import { useWeekdays } from '../today/weekdays'

export type DayPickerProps = {
  /** The plan's days: Mon = bit 0 … Sun = bit 6. */
  value: number
  onChange(days: number): void
  /** The group's accessible name. */
  label: string
  /** Plain chips (the phone): the days show, nothing can be pressed. */
  readOnly?: boolean
  className?: string
}

const DAY = 'grid h-11 min-w-10.5 place-items-center rounded-md border px-1.5 text-control font-medium desk:h-8.5 desk:min-w-9.5'
const ON = 'border-accent bg-accent-soft text-accent'
const OFF = 'border-input bg-card text-fg'

/** The days a plan is on Today (prototype C `.days`): seven toggles in the learner's week order. The last day cannot be turned off. */
export function DayPicker({ value, onChange, label, readOnly = false, className }: DayPickerProps) {
  const t = useTranslations('common.days')
  const week = useWeekdays()
  const lastId = useId()
  const only = (on: boolean) => on && (value & (value - 1)) === 0

  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-1.5', className)}>
      {week.order.map((d) => {
        const on = onDay(value, d)
        const name = week.name(d, 'short')
        if (readOnly) {
          return (
            <span key={d} aria-hidden="true" data-on={on} className={cn(DAY, on ? ON : 'border-border bg-transparent text-muted')}>
              {name}
            </span>
          )
        }
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-describedby={only(on) ? lastId : undefined}
            onClick={() => {
              const next = toggleDay(value, d)
              if (next !== value) onChange(next)
            }}
            className={cn(DAY, 'transition-[background-color,border-color,color] duration-150 ease-out', on ? ON : cn(OFF, 'hover:bg-hover'))}
          >
            {name}
          </button>
        )
      })}
      {readOnly ? <span className="sr-only">{week.list(value)}</span> : <span id={lastId} hidden>{t('last')}</span>}
    </div>
  )
}
