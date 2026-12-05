import type { ReactNode, Ref } from 'react'

export type StepHeaderProps = {
  id: string
  /** "Step 2 of 5", or "New topic · step 2 of 5" on a lesson. */
  eyebrow: string
  title: ReactNode
  /** A lesson title is the page's main text; other steps name the activity in a smaller heading. */
  size?: 'lesson' | 'step'
  headingRef?: Ref<HTMLHeadingElement>
  /** Beside the title on wide screens, under it on phones: a counter chip. */
  aside?: ReactNode
  children?: ReactNode
}

// h2 under the runner's h1, so the session reads as one page with one title per step.
export function StepHeader({ id, eyebrow, title, size = 'step', headingRef, aside, children }: StepHeaderProps) {
  return (
    <header className="flex flex-col gap-1.5">
      <p className="text-xs font-semibold tracking-eyebrow text-accent uppercase tabular-nums">{eyebrow}</p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2
          id={id}
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className={
            size === 'lesson'
              ? 'text-3xl font-bold tracking-heading text-balance break-words focus:outline-none'
              : 'text-2xl font-bold tracking-heading text-balance break-words focus:outline-none'
          }
        >
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </header>
  )
}
