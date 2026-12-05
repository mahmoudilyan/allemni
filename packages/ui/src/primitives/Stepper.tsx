import { useEffect, useRef } from 'react'
import { cn } from '../lib/cn'

export type StepperProps = {
  /** Each step's name, in order. */
  steps: string[]
  current: number
  /** The list's accessible name ("Steps"). */
  label: string
  /** Given, done steps are buttons that go back to them, and show a check. */
  onPick?(index: number): void
  /** Given, phones show this one line ("Step 2 of 6 · Calling") in place of the list. */
  compact?: string
}

/** A dialog's steps, under its title (the Dialog's `below`): done, current, to come. */
export function Stepper({ steps, current, label, onPick, compact }: StepperProps) {
  // Six steps overflow a phone's width; the current one scrolls into view.
  const on = useRef<HTMLLIElement>(null)
  useEffect(() => {
    on.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [current])
  return (
    <>
      <ol
        aria-label={label}
        className={cn(
          'm-0 flex list-none gap-1 overflow-x-auto overscroll-x-contain border-b border-border px-5.5 pb-3.5 [scrollbar-width:none]',
          compact && 'max-desk:hidden',
        )}
      >
        {steps.map((name, i) => {
          const done = i < current
          const mark = (
            <span
              aria-hidden="true"
              className={cn(
                'grid size-5 place-items-center rounded-full text-2xs font-semibold tabular-nums',
                i === current ? 'bg-accent text-accent-ink' : done ? 'bg-fg text-bg' : 'bg-hover text-fg',
              )}
            >
              {done && onPick ? '✓' : i + 1}
            </span>
          )
          return (
            <li
              key={name}
              ref={i === current ? on : undefined}
              aria-current={i === current ? 'step' : undefined}
              className={cn('flex shrink-0 items-center pe-3 text-sm whitespace-nowrap', i === current ? 'font-medium text-fg' : 'text-muted')}
            >
              {done && onPick ? (
                <button
                  type="button"
                  onClick={() => onPick(i)}
                  className="flex items-center gap-1.75 rounded-sm transition-[color] duration-150 ease-ui hover:text-fg"
                >
                  {mark}
                  {name}
                </button>
              ) : (
                <span className="flex items-center gap-1.75">
                  {mark}
                  {name}
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {compact && (
        <p className="m-0 border-b border-border px-5.5 pb-3.5 text-sm font-medium text-fg desk:hidden">{compact}</p>
      )}
    </>
  )
}
