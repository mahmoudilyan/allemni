import type { SetupStepStatus } from '@allemni/contract'
import type { ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { cn, ProgressBar } from '../../primitives'

/** What a background job's row reads: a plan's setup step or a draft's step. */
export type JobStep = { id: string; status: SetupStepStatus; done?: number; total?: number; error?: string }

// Shapes differ per status, so color is never the only cue; the word is there for screen readers.
const GLYPH: Record<SetupStepStatus, ReactNode> = {
  done: (
    <>
      <circle cx="8" cy="8" r="7" fill="var(--ok)" />
      <path d="m5 8.2 2 2 4-4.2" stroke="var(--bg)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  running: (
    <>
      <circle cx="8" cy="8" r="6.3" fill="none" stroke="var(--accent)" strokeWidth="1.5" />
      <path d="M8 1.7a6.3 6.3 0 0 1 0 12.6z" fill="var(--accent)" />
    </>
  ),
  pending: <circle cx="8" cy="8" r="6.3" fill="none" stroke="var(--faint)" strokeWidth="1.3" strokeDasharray="2.4 2" />,
  failed: (
    <>
      <circle cx="8" cy="8" r="7" fill="var(--warn)" />
      <path d="M8 4.6v4.2" stroke="var(--bg)" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="8" cy="11.2" r="1" fill="var(--bg)" />
    </>
  ),
  skipped: (
    <>
      <circle cx="8" cy="8" r="6.3" fill="var(--hover)" stroke="var(--faint)" strokeWidth="1.3" />
      <path d="M5.2 8h5.6" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
}

/**
 * A background job's steps, one row each: a glyph whose shape says the status, the title, the status in words for
 * screen readers, a line from `detail`, and a progress bar while a counted step runs. `aside` puts a chip at the end.
 * Plan setup (`SetupCard`) and plans being written (`PlanDraftPanel`, `DraftCard`, the ladder) share it.
 */
export function JobSteps<S extends JobStep>(p: {
  steps: readonly S[]
  label(step: S): string
  detail(step: S): ReactNode
  aside?(step: S): ReactNode
  className?: string
}) {
  const t = useTranslations('today.setup')
  return (
    <ul className={cn('m-0 flex list-none flex-col p-0', p.className)}>
      {p.steps.map((step) => {
        const title = p.label(step)
        const progress = step.status === 'running' && step.total ? (step.done ?? 0) / step.total : null
        const aside = p.aside?.(step)
        return (
          <li key={step.id} className="flex gap-2.5 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0">
            <svg viewBox="0 0 16 16" aria-hidden="true" className="mt-0.5 size-4 shrink-0">
              {GLYPH[step.status]}
            </svg>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-sm font-medium">{title}</h3>
                <span className="sr-only">{t(`status.${step.status}`)}</span>
                <p className={step.status === 'failed' ? 'm-0 text-sm font-medium text-warn text-pretty' : 'm-0 text-sm text-muted text-pretty'}>
                  {p.detail(step)}
                </p>
              </div>
              {progress !== null && <ProgressBar value={progress} label={title} tone="accent" />}
            </div>
            {aside && <div className="shrink-0 self-start">{aside}</div>}
          </li>
        )
      })}
    </ul>
  )
}
