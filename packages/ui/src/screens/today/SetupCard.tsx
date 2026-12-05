import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PlanSetupDTO, SetupStepDTO } from '@allemni/contract'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { Button, Panel } from '../../primitives'
import { eventsOf } from '../library/Sources'
import { JobSteps } from './JobSteps'

const planSetupKey = (planId: string) => ['planSetup', planId] as const
/** How long the "done" note stays after the card goes. */
const NOTE_MS = 6000

const SKIP_REASONS = new Set(['off', 'no_channels_for_language', 'no_sentences_for_language'])
const FAIL_REASONS = new Set(['network', 'checksum', 'cancelled', 'yt_dlp_missing', 'no_captions', 'interrupted'])

const finished = (steps: SetupStepDTO[]) => steps.every((s) => s.status === 'done' || s.status === 'skipped')

/**
 * A plan's background setup on Today (any plan, not only the active one): one row per step, live from the Mac's `plan.setup` events.
 * Gone once every step is done or skipped, with a short note when that happens while it is on screen.
 */
export function SetupCard({ planId }: { planId: string }) {
  const t = useTranslations('today.setup')
  const api = useApi()
  const queryClient = useQueryClient()
  const onMac = useSurface() === 'desktop'
  const headingId = useId()
  const setup = useQuery({ queryKey: planSetupKey(planId), queryFn: () => api.getPlanSetup({ planId }) })
  const retry = useMutation({
    mutationFn: () => api.retryPlanSetup({ planId }),
    onSuccess: (data) => queryClient.setQueryData(planSetupKey(planId), data),
  })
  const [note, setNote] = useState<string | null>(null)
  const wasRunning = useRef(false)

  useEffect(
    () =>
      eventsOf(api)?.((event) => {
        if (event.type !== 'plan.setup' || event.goalId !== planId) return
        queryClient.setQueryData<PlanSetupDTO>(planSetupKey(planId), { planId, steps: event.steps })
      }),
    [api, queryClient, planId],
  )

  const steps = setup.data?.planId === planId ? setup.data.steps : null
  const visible = steps !== null && !finished(steps)

  useEffect(() => {
    if (visible) {
      wasRunning.current = true
      return
    }
    if (!steps || !wasRunning.current) return
    wasRunning.current = false
    setNote(t(steps.some((s) => s.id === 'channels' && s.status === 'done') ? 'finished' : 'finishedPlain'))
    const timer = setTimeout(() => setNote(null), NOTE_MS)
    return () => clearTimeout(timer)
  }, [visible, steps, t])

  return (
    <>
      {visible && (
        <Panel role="region" aria-labelledby={headingId} className="flex flex-col gap-3 px-4 py-3.5">
          <div className="flex flex-col gap-0.5">
            <h2 id={headingId} className="text-base font-semibold text-balance">
              {t('title')}
            </h2>
            <p className="m-0 text-sm text-muted text-pretty">{t('intro')}</p>
          </div>
          <JobSteps steps={steps} label={(step) => t(`${step.id}.title`)} detail={(step) => <StepDetail step={step} />} />
          {onMac && steps.some((s) => s.status === 'failed') && (
            <Button variant="secondary" className="self-start" pending={retry.isPending} onClick={() => retry.mutate()}>
              {t('retry')}
            </Button>
          )}
        </Panel>
      )}
      {/* Placed like the voice notice, the app's other passing note. */}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-end empty:hidden">
        {note && (
          <p className="m-0 max-w-md rounded-lg border border-transparent bg-card px-4 py-2.5 text-sm text-fg text-pretty shadow-overlay motion-safe:animate-rise">
            {note}
          </p>
        )}
      </div>
    </>
  )
}

function StepDetail({ step }: { step: SetupStepDTO }): string {
  const t = useTranslations('today.setup')
  const { id, done = 0, total } = step
  const counted = id === 'channels' || id === 'match'
  switch (step.status) {
    case 'pending':
      return t('waiting')
    case 'skipped':
      return t(`skipped.${step.error && SKIP_REASONS.has(step.error) ? step.error : 'other'}`)
    case 'failed':
      return t(`${id}.failed`, { reason: t(`reason.${step.error && FAIL_REASONS.has(step.error) ? step.error : 'other'}`) })
    case 'running':
      if (!counted) return t(`${id}.running`)
      return total ? t(`${id}.running`, { done, total }) : t(`${id}.runningStart`)
    case 'done':
      return counted ? t(`${id}.done`, { done }) : t(`${id}.done`)
  }
}
