import { useQuery } from '@tanstack/react-query'
import type { AchievementDTO, ProgressDTO, RoadmapDTO } from '@allemni/contract'
import { useId, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { useAppState, useLocaleControl } from '../../app/useAppState'
import { Button, Icon, PageHeader, Panel, ProgressBar, TILE, cn, type IconName, type TileTone } from '../../primitives'
import { achievementMessage } from './achievementLabel'
import { WeeklyReview } from './WeeklyReview'

export function Progress() {
  const api = useApi()
  const query = useQuery({ queryKey: ['progress'], queryFn: () => api.getProgress() })
  const common = useTranslations('common')

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} pending={query.isFetching} />
  if (!query.data) return <div aria-busy="true" className="min-h-48" />

  return (
    <div className="flex flex-col gap-7">
      <PageHeader icon={<Icon name="chart" />} title={common('nav.progress')} />
      <div className="grid items-start gap-4 wide:grid-cols-5">
        <Levels progress={query.data} />
        <PacePanel progress={query.data} />
      </div>
      <WeeklyReview />
      <Achievements achievements={query.data.achievements} />
    </div>
  )
}

// One row per level of the plan, from the roadmap the Roadmap screen also reads.
function Levels({ progress }: { progress: ProgressDTO }) {
  const t = useTranslations('progress')
  const common = useTranslations('common')
  const api = useApi()
  const headingId = useId()
  const roadmap = useQuery({ queryKey: ['roadmap'], queryFn: () => api.getRoadmap() })
  const mastered = t('mastered', { mastered: progress.mastered, inGoal: progress.inGoal })

  return (
    <Panel role="region" aria-labelledby={headingId} className="wide:col-span-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b border-border px-3.5 py-3">
        <h2 id={headingId} className="text-base font-semibold">
          {t('levels')}
        </h2>
        <p className="m-0 text-sm text-muted tabular-nums">{mastered}</p>
      </div>
      {roadmap.data ? (
        <ul className="m-0 list-none p-0">
          {levelCounts(roadmap.data).map((level) => (
            <LevelRow key={level.level} {...level} />
          ))}
        </ul>
      ) : roadmap.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-4 py-3.5">
          <p className="m-0 text-sm text-muted">{common('loadError.title')}</p>
          <Button variant="secondary" pending={roadmap.isFetching} onClick={() => void roadmap.refetch()}>
            {common('action.retry')}
          </Button>
        </div>
      ) : (
        <div aria-busy="true" className="min-h-24" />
      )}
    </Panel>
  )
}

type LevelCount = { level: string; mastered: number; total: number }

function levelCounts(roadmap: RoadmapDTO): LevelCount[] {
  return roadmap.levels.map(({ level, nodes }) => ({
    level,
    mastered: nodes.filter((n) => n.status === 'mastered').length,
    total: nodes.length,
  }))
}

function LevelRow({ level, mastered, total }: LevelCount) {
  const t = useTranslations('progress')
  const format = useFormatter()
  return (
    <li className="flex items-center gap-3 border-t border-border px-4 py-3.5 first:border-t-0">
      <h3 className="w-8 shrink-0 text-md font-semibold" dir="ltr">
        {level}
      </h3>
      <ProgressBar value={total ? mastered / total : 0} label={t('levelProgress', { level, mastered, total })} className="flex-1" />
      <span className="shrink-0 text-sm text-muted tabular-nums" dir="ltr">
        {format.number(mastered)} / {format.number(total)}
      </span>
    </li>
  )
}

function PacePanel({ progress }: { progress: ProgressDTO }) {
  const t = useTranslations('progress')
  const format = useFormatter()
  const { pace } = progress
  const perWeek = (n: number) => format.number(n, { maximumFractionDigits: 1 })

  const status =
    pace.status === 'behind'
      ? t('pace.behind', { required: perWeek(pace.requiredPerWeek ?? 0), actual: perWeek(pace.actualPerWeek) })
      : t(`pace.${pace.status}`)

  return (
    <Panel className="flex flex-col gap-2 px-4 py-3.5 wide:col-span-2">
      <h2 className="text-sm font-normal text-muted">{t('paceHeading')}</h2>
      <p className="m-0 text-lg font-semibold text-pretty">{status}</p>
      {pace.projectedFinish && (
        <p className="m-0 text-sm text-muted text-pretty">
          {t('projectedFinish', { date: format.dateTime(new Date(pace.projectedFinish), { dateStyle: 'long' }) })}
        </p>
      )}
    </Panel>
  )
}

const KIND: Record<AchievementDTO['kind'], { icon: IconName; tone: TileTone }> = {
  level_complete: { icon: 'flag', tone: 'b' },
  can_do: { icon: 'chat', tone: 'd' },
  task_done: { icon: 'check', tone: 'a' },
}

function Achievements({ achievements }: { achievements: AchievementDTO[] }) {
  const t = useTranslations('progress')
  const format = useFormatter()
  const { locale } = useLocaleControl()
  const headingId = useId()
  const contentLocale = useAppState().data?.user?.explanationLocale ?? locale
  const newestFirst = [...achievements].sort((a, b) => Date.parse(b.unlockedAt) - Date.parse(a.unlockedAt))

  function label(a: AchievementDTO): ReactNode {
    const { key, values, titleLang } = achievementMessage(a, contentLocale)
    return t.rich(key, {
      ...values,
      name: (chunks) => (
        <span lang={titleLang} dir="auto">
          {chunks}
        </span>
      ),
    })
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold">
        {t('achievementsHeading')}
      </h2>
      {newestFirst.length === 0 ? (
        <p className="m-0 max-w-prose text-muted text-pretty">{t('achievementsEmpty')}</p>
      ) : (
        <ul aria-labelledby={headingId} className="m-0 grid list-none gap-3 p-0 wide:grid-cols-2">
          {newestFirst.map((a) => (
            <li key={a.key} className="flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-3.5">
              <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md', TILE[KIND[a.kind].tone])}>
                <Icon name={KIND[a.kind].icon} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium text-pretty">{label(a)}</span>
                <time dateTime={a.unlockedAt} className="text-sm text-muted tabular-nums">
                  {format.dateTime(new Date(a.unlockedAt), { dateStyle: 'medium' })}
                </time>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
