import { useQuery } from '@tanstack/react-query'
import type { PlanDTO, TodayDTO, TodayPlanDTO, UserDTO } from '@allemni/contract'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { useOpenPlan } from '../../app/Sidebar'
import { useAppState, useNav, useSurface } from '../../app/useAppState'
import { Button, EmptyState, Icon, PageHeader, Panel } from '../../primitives'
import { ClipCard } from '../watch/ClipCard'
import { useWatchRefresh } from '../watch/Watch'
import { DraftCards } from './DraftCard'
import { NotToday } from './NotToday'
import { bdiNumber, PlanCard, wholeMinutes } from './PlanCard'
import { Rhythm } from './Rhythm'
import { SetupCard } from './SetupCard'
import { useToday } from './useToday'
import { useWeekdays } from './weekdays'

/** Over this many minutes of today's plans, Today suggests moving one; nothing is blocked (spec §7). */
const HEAVY_MINUTES = 90

// What the learner sees first: every plan, matched to today (prototype C `viewToday`), or the one thing to do instead.
export function Today() {
  const { data: appState } = useAppState()
  if (!appState?.user) return null
  if (appState.plans.length === 0) return <NoPlan />
  return <Rhythmic user={appState.user} plans={appState.plans} />
}

function NoPlan() {
  const t = useTranslations('today')
  const { newPlan } = useNav()
  return (
    <div className="flex flex-col gap-4">
      <DraftCards />
      <EmptyState
        icon={<Icon name="sun" />}
        title={t('empty.noPlan.title')}
        body={t('empty.noPlan.body')}
        action={
          <Button variant="primary" size="lg" onClick={() => newPlan()}>
            <Icon name="plus" />
            {t('empty.noPlan.action')}
          </Button>
        }
      />
    </div>
  )
}

type Entry = { plan: PlanDTO; today: TodayPlanDTO }

// Each plan of the app state with its day; a plan made or removed since the last read waits for the next one.
function entriesOf(plans: PlanDTO[], day: TodayDTO): Entry[] {
  const byId = new Map(plans.map((p) => [p.id, p]))
  return day.plans.flatMap((today) => {
    const plan = byId.get(today.planId)
    return plan ? [{ plan, today }] : []
  })
}

function Rhythmic({ user, plans }: { user: UserDTO; plans: PlanDTO[] }) {
  const t = useTranslations('today')
  const day = useToday()
  const week = useWeekdays()
  const openPlan = useOpenPlan()
  const onMac = useSurface() === 'desktop'
  const listId = useId()
  const greeting = t('greeting', { part: dayPart(user.timeZone), name: user.displayName })

  if (day.isError) return <ErrorState onRetry={() => void day.refetch()} pending={day.isFetching} />
  if (!day.data) {
    return (
      <div className="flex flex-col gap-7">
        <PageHeader icon={<Icon name="sun" />} title={greeting} />
        <div aria-busy="true" className="min-h-72" />
      </div>
    )
  }

  const entries = entriesOf(plans, day.data)
  const on = entries.filter((e) => e.today.today)
  const off = entries.filter((e) => !e.today.today)
  // The plans still to do today: the header counts them, and the first is raised with the view's one primary.
  const open = on.filter((e) => !e.today.done && e.today.empty === null)
  const first = open[0]?.plan.id
  const weekday = week.name(day.data.weekday, 'long')
  const subtitle = open.length
    ? t.rich('header', { weekday, count: open.length, minutes: wholeMinutes(day.data.minutes), n: bdiNumber })
    : t(on.length ? 'headerDone' : 'headerNone', { weekday })
  const last = on.at(-1)?.plan
  const language = on.find((e) => e.plan.language !== null)?.plan ?? entries.find((e) => e.plan.language !== null)?.plan

  return (
    <div className="flex flex-col gap-7">
      <PageHeader icon={<Icon name="sun" />} title={greeting} subtitle={subtitle} />
      {day.data.minutes > HEAVY_MINUTES && (
        <div className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted">
          <p className="m-0 min-w-0 flex-1 text-pretty">{t.rich('heavy', { minutes: Math.round(day.data.minutes), n: bdiNumber })}</p>
          {onMac && last && (
            <button type="button" className="text-sm font-medium text-accent hover:underline max-desk:min-h-11" onClick={() => void openPlan(last)}>
              {t('heavyAction')}
            </button>
          )}
        </div>
      )}
      <Rhythm plans={entries.map((e) => e.plan)} weekday={day.data.weekday} />
      <section aria-labelledby={listId} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 id={listId} className="text-sm font-semibold">
            {t('list.title')}
          </h2>
          {on.length > 1 && <p className="m-0 text-sm text-muted">{t('list.sub')}</p>}
        </div>
        {on.length === 0 ? (
          <p className="m-0 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted text-pretty">{t('list.none')}</p>
        ) : (
          on.map((e) => <PlanCard key={e.plan.id} plan={e.plan} today={e.today} primary={e.plan.id === first} />)
        )}
      </section>
      <div className="grid items-start gap-4 wide:grid-cols-5">
        {off.length > 0 && (
          <div className="min-w-0 wide:col-span-3">
            <NotToday plans={off} />
          </div>
        )}
        <div className={off.length > 0 ? 'flex min-w-0 flex-col gap-3 wide:col-span-2' : 'flex min-w-0 flex-col gap-3 wide:col-span-5'}>
          <DraftCards />
          {entries.map((e) => (
            <SetupCard key={e.plan.id} planId={e.plan.id} />
          ))}
          {language && <PhraseOfTheDay planId={language.id} />}
          <WeeklyLink />
        </div>
      </div>
    </div>
  )
}

// One clip of a topic already met, the same all day; nothing when the plan has none yet.
function PhraseOfTheDay({ planId }: { planId: string }) {
  const t = useTranslations('today')
  const api = useApi()
  const headingId = useId()
  const phrase = useQuery({ queryKey: ['watch', planId, 'phrase'], queryFn: () => api.getPhraseOfTheDay({ planId }) })
  useWatchRefresh(planId)
  if (!phrase.data) return null
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-sm font-normal text-muted">
        {t('phrase.title')}
      </h2>
      <ClipCard item={phrase.data} />
    </section>
  )
}

// Shown only when this week's review has something to read or decide.
function WeeklyLink() {
  const t = useTranslations('today')
  const api = useApi()
  const { go } = useNav()
  const review = useQuery({ queryKey: ['weeklyReview'], queryFn: () => api.getWeeklyReview() })
  if (!review.data || (review.data.summary === null && review.data.suggestions.length === 0)) return null
  return (
    <Panel className="flex flex-col items-start gap-2 px-4 py-3.5">
      <p className="m-0 font-medium">{t('weekly.title')}</p>
      <p className="m-0 text-sm text-muted text-pretty">{t('weekly.body')}</p>
      <Button variant="secondary" onClick={() => go('progress')}>
        {t('weekly.open')}
      </Button>
    </Panel>
  )
}

type DayPart = 'morning' | 'afternoon' | 'evening'

function dayPart(timeZone: string, now: Date = new Date()): DayPart {
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now))
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'afternoon'
  return 'evening'
}
