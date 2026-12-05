import { useQueryClient } from '@tanstack/react-query'
import type { SessionDTO } from '@allemni/contract'
import { useEffect, useId, useRef } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useNav } from '../../app/useAppState'
import { Button, Icon, Panel } from '../../primitives'
import { TODAY_KEY } from '../today/useToday'

// Reaching this screen means every step was finished, so the counts come from the plan itself.
export function SessionDone({ session }: { session: SessionDTO }) {
  const t = useTranslations('session')
  const format = useFormatter()
  const { go } = useNav()
  const api = useApi()
  const queryClient = useQueryClient()
  const headingId = useId()
  const completed = useRef(false)

  // Main summarizes the session for the tutor's memory; the learner never waits on it, and a failure costs only the summary.
  // The summary is what marks the plan done today, so Today is read again once it is written.
  useEffect(() => {
    if (completed.current) return
    completed.current = true
    api
      .completeSession({ sessionId: session.id })
      .then(() => queryClient.invalidateQueries({ queryKey: TODAY_KEY }))
      .catch(() => undefined)
  }, [api, queryClient, session.id])

  let reviewed = 0
  let introduced = 0
  for (const step of session.steps) {
    if (step.kind === 'reviews') reviewed += step.cards.length
    if (step.kind === 'new') introduced += step.nodes.length
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col items-start gap-7">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ok-soft text-ok">
          <Icon name="check" />
        </span>
        <h2 id={headingId} className="text-3xl font-bold tracking-heading text-balance">
          {t('done.title')}
        </h2>
      </div>
      <dl className="grid w-full grid-cols-2 gap-2.5 desk:max-w-md">
        <Stat label={t('done.reviewed')} value={format.number(reviewed)} />
        <Stat label={t('done.introduced')} value={format.number(introduced)} />
      </dl>
      {session.totalMinutes < session.goalMinutes && (
        <p className="max-w-measure rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted text-pretty">{t('done.short')}</p>
      )}
      <Button variant="primary" size="lg" onClick={() => go('today')}>
        {t('done.home')}
      </Button>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Panel className="flex flex-col-reverse gap-0.5 px-4 py-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
    </Panel>
  )
}
