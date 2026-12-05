import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { SuggestionDTO, WeeklyReviewDTO } from '@allemni/contract'
import { useId, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { APP_STATE_KEY } from '../../app/useAppState'
import { Button, Panel } from '../../primitives'

const WEEKLY_KEY = ['weeklyReview'] as const

// Pace numbers always show; the summary and suggestions exist only when AI ran this week.
export function WeeklyReview() {
  const t = useTranslations('progress.weekly')
  const common = useTranslations('common')
  const api = useApi()
  const headingId = useId()
  const review = useQuery({ queryKey: WEEKLY_KEY, queryFn: () => api.getWeeklyReview() })

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold">
        {t('heading')}
      </h2>
      <Panel className="flex flex-col gap-4 px-4 py-3.5">
        {review.data ? (
          <Review review={review.data} />
        ) : review.isError ? (
          <div className="flex flex-col items-start gap-3">
            <p className="m-0 text-muted text-pretty">{t('loadError')}</p>
            <Button variant="secondary" pending={review.isFetching} onClick={() => void review.refetch()}>
              {common('action.retry')}
            </Button>
          </div>
        ) : (
          <div aria-busy="true" className="min-h-24" />
        )}
      </Panel>
    </section>
  )
}

function Review({ review }: { review: WeeklyReviewDTO }) {
  const t = useTranslations('progress.weekly')
  const format = useFormatter()
  const { pace, summary } = review
  const number = (n: number) => format.number(n, { maximumFractionDigits: 1 })
  const stats: { label: string; value: number }[] = [
    { label: t('actual'), value: pace.actualPerWeek },
    ...(pace.requiredPerWeek === null ? [] : [{ label: t('required'), value: pace.requiredPerWeek }]),
    { label: t('remaining'), value: pace.remaining },
  ]

  return (
    <>
      <dl className="m-0 flex flex-wrap gap-x-12 gap-y-4">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col gap-1">
            <dt className="text-sm text-muted">{s.label}</dt>
            <dd className="m-0 text-2xl font-semibold tabular-nums">{number(s.value)}</dd>
          </div>
        ))}
      </dl>
      {summary && (
        <p lang={summary.lang} dir="auto" className="m-0 max-w-measure text-md text-pretty">
          {summary.text}
        </p>
      )}
      {review.suggestions.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {review.suggestions.map((s) => (
            <Suggestion key={s.id} week={review.week} suggestion={s} />
          ))}
        </ul>
      )}
    </>
  )
}

function Suggestion({ week, suggestion }: { week: string; suggestion: SuggestionDTO }) {
  const t = useTranslations('progress.weekly')
  const api = useApi()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)
  const titleId = useId()

  async function decide(accept: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setFailed(false)
    try {
      queryClient.setQueryData(WEEKLY_KEY, await api.decideSuggestion({ week, id: suggestion.id, accept }))
      // Accepting a minutes suggestion changes the goal the rest of the app reads.
      if (accept) void queryClient.invalidateQueries({ queryKey: APP_STATE_KEY })
    } catch {
      setFailed(true)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-md bg-sunken px-3.5 py-3">
      <p id={titleId} className="font-medium text-pretty">
        {t('suggestion', { minutes: suggestion.minutesPerDay })}
      </p>
      <p dir="auto" className="text-sm text-muted text-pretty">
        {suggestion.reason}
      </p>
      {suggestion.decision ? (
        <p className="text-sm font-medium">{t(suggestion.decision)}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" aria-describedby={titleId} pending={pending} onClick={() => void decide(true)}>
            {t('accept')}
          </Button>
          <Button variant="secondary" aria-describedby={titleId} pending={pending} onClick={() => void decide(false)}>
            {t('dismiss')}
          </Button>
        </div>
      )}
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('decideError') : ''}
      </p>
    </li>
  )
}
