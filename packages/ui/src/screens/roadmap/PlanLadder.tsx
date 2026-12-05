import { useQueryClient } from '@tanstack/react-query'
import type { PlanDraftFailure, PlanDTO, RungDTO } from '@allemni/contract'
import { type ReactNode, useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { Button, Chip, cn, Panel } from '../../primitives'
import { EditPlanDialog } from '../learning/EditPlanDialog'
import { DraftSteps } from '../learning/newplan/PlanDraftPanel'
import { applyDraft, rungDraftsKey, useRungDraft } from '../learning/newplan/usePlanDrafts'
import { useRungText } from '../learning/newplan/rungs'
import { usePlansChanged } from '../learning/PlanMenu'

const LINK = 'text-sm font-medium text-accent hover:underline max-desk:min-h-11'
const REFUSALS = new Set(['not_configured', 'over_budget', 'busy', 'all_written'])
const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>

/**
 * The plan's ladder (prototype C `ladderHtml`): its levels (A1 → B1) or stages (Basics → Applied), "You are here" on
 * the current one. On the Mac, a plan the AI wrote can have its next rung written now, with its progress inline.
 */
export function PlanLadder({ plan }: { plan: PlanDTO }) {
  const t = useTranslations('roadmap.ladder')
  const failures = useTranslations('learning.newPlan.draft.failure')
  const api = useApi()
  const queryClient = useQueryClient()
  const changed = usePlansChanged()
  const rung = useRungText()
  const onMac = useSurface() === 'desktop'
  const headingId = useId()
  const [editing, setEditing] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const generated = plan.origin === 'generated'
  const draft = useRungDraft(plan.id, generated && onMac)
  const language = plan.kind === 'language'
  const title = t(language ? 'levels' : 'stages')
  const writing = draft?.status === 'writing' ? draft : null
  const stopped = draft && (draft.status === 'failed' || draft.status === 'cancelled') ? draft : null
  const firstUnwritten = plan.ladder.find((r) => r.state === 'unwritten')
  const canWrite = onMac && generated && firstUnwritten !== undefined && !writing

  async function write() {
    setPending(true)
    setRefusal(null)
    try {
      await api.writeNextRung({ id: plan.id })
      const drafts = await api.listPlanDrafts({ planId: plan.id })
      queryClient.setQueryData(rungDraftsKey(plan.id), drafts)
      for (const d of drafts) applyDraft(queryClient, d)
    } catch (error) {
      setRefusal(error instanceof Error && REFUSALS.has(error.message) ? error.message : 'other')
    } finally {
      setPending(false)
    }
  }

  const writingLevel = (writing ?? stopped)?.ladder.find((r) => r.state === 'unwritten')?.level ?? firstUnwritten?.level ?? ''

  return (
    <Panel role="region" aria-labelledby={headingId} className="flex flex-col gap-3 px-4 pt-3.5 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-base font-semibold">
          {title}
        </h2>
        {onMac && (
          <button type="button" onClick={() => setEditing(true)} className={LINK}>
            {t(language ? 'changeTarget' : 'changeDepth')}
          </button>
        )}
      </div>
      <ol aria-label={title} className="m-0 grid list-none auto-cols-fr gap-2 p-0 max-desk:grid-flow-row desk:grid-flow-col">
        {plan.ladder.map((r) => (
          <Rung key={r.level} rung={r} label={rung.label(r.level)} line={rung.line(r.level)} />
        ))}
      </ol>
      {writing && (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <p className="m-0 text-sm font-medium">{t.rich('writing', { guru: writing.guru.name, level: rung.label(writingLevel), bdi })}</p>
          <DraftSteps draft={writing} />
        </div>
      )}
      {stopped && !writing && (
        <p className="m-0 text-sm font-medium text-warn text-pretty">
          {t('stopped', { level: rung.label(writingLevel), reason: failures(stopped.failure ?? ('failed' satisfies PlanDraftFailure)) })}
        </p>
      )}
      {canWrite && firstUnwritten && (
        <Button variant="secondary" className="self-start" pending={pending} onClick={() => void write()}>
          {t('write', { level: rung.label(firstUnwritten.level) })}
        </Button>
      )}
      <p role="status" className="m-0 text-sm font-medium text-warn empty:hidden">
        {refusal ? t(`refused.${refusal}`) : null}
      </p>
      {editing && <EditPlanDialog plan={plan} onClose={() => setEditing(false)} onSaved={changed} />}
    </Panel>
  )
}

/** One rung (prototype `.rung`): the level in `<bdi>`, its name or stage line, and a chip for where the learner is. */
function Rung({ rung, label, line }: { rung: RungDTO; label: string; line: string }) {
  const t = useTranslations('roadmap.ladder')
  const chip =
    rung.state === 'now' ? <Chip tone="accent">{t('now')}</Chip> : rung.state === 'done' ? <Chip tone="ok">{t('done')}</Chip> : rung.state === 'unwritten' ? <Chip>{t('unwritten')}</Chip> : null
  return (
    <li
      aria-current={rung.state === 'now' ? 'step' : undefined}
      className={cn(
        'flex min-w-0 flex-col gap-0.75 rounded-md border border-border bg-card p-3',
        rung.state === 'done' && 'bg-sunken',
        rung.state === 'now' && 'border-accent ring-3 ring-accent-soft',
      )}
    >
      <bdi className="self-start text-lg font-bold tracking-heading">{label}</bdi>
      <span className="text-xs text-muted text-pretty">{line}</span>
      {chip && <span className="mt-1 self-start">{chip}</span>}
    </li>
  )
}
