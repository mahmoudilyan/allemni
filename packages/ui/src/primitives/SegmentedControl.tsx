import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../lib/cn'

export type SegmentedOption<T extends string> = {
  value: T
  label: ReactNode
  lang?: string
}

export type SegmentedControlProps<T extends string> = {
  value: T
  options: SegmentedOption<NoInfer<T>>[]
  onChange(value: NoInfer<T>): void
  label: string
  // segmented: equal cells on a tray (language switch). pills: loose rounded choices (target level).
  look?: 'segmented' | 'pills'
}

const LOOK = {
  segmented: {
    group: 'flex rounded-md bg-hover p-0.5',
    option: 'min-h-7 flex-1 rounded-sm px-1.5 text-sm',
    on: 'bg-card text-fg shadow-raised',
  },
  pills: {
    group: 'flex flex-wrap gap-1',
    option: 'min-h-8 rounded-full px-2.5 text-base',
    on: 'bg-press text-fg',
  },
} as const

function stepFor(key: string, rtl: boolean): number | 'first' | 'last' | null {
  switch (key) {
    case 'ArrowDown':
      return 1
    case 'ArrowUp':
      return -1
    case 'ArrowRight':
      return rtl ? -1 : 1
    case 'ArrowLeft':
      return rtl ? 1 : -1
    case 'Home':
      return 'first'
    case 'End':
      return 'last'
    default:
      return null
  }
}

export function SegmentedControl<T extends string>({ value, options, onChange, label, look = 'segmented' }: SegmentedControlProps<T>) {
  const styles = LOOK[look]
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const current = options.findIndex((option) => option.value === value)

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const rtl = event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl'
    const step = stepFor(event.key, rtl)
    if (step === null || options.length === 0) return
    event.preventDefault()
    const last = options.length - 1
    const next =
      step === 'first' ? 0 : step === 'last' ? last : (Math.max(current, 0) + step + options.length) % options.length
    const option = options[next]
    if (!option) return
    buttons.current[next]?.focus()
    if (option.value !== value) onChange(option.value)
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={styles.group}
    >
      {options.map((option, index) => {
        const checked = option.value === value
        const focusable = checked || (current === -1 && index === 0)
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttons.current[index] = el
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={focusable ? 0 : -1}
            lang={option.lang}
            onClick={() => onChange(option.value)}
            className={cn(
              'whitespace-nowrap border border-transparent font-medium transition-[background-color,color] duration-150 ease-out',
              styles.option,
              checked ? styles.on : 'text-muted hover:bg-hover hover:text-fg',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Tabs<T extends string>(props: Omit<SegmentedControlProps<T>, 'look'>) {
  return <SegmentedControl {...props} look="pills" />
}
