import type { PlanDTO, TodayPlanDTO } from '@allemni/contract'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { usePlanName, useStartPlan } from '../../app/Sidebar'
import { Chip, cn, IconButton, Panel, TILE } from '../../primitives'
import { planTone } from '../learning/newplan/rungs'
import { bdiNumber } from './PlanCard'
import { useWeekdays } from './weekdays'

const ROW = 'grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-t-0'

/** The plans not on today (prototype C `.later`): their days, the cards waiting, when they are next. Any of them can be started today. */
export function NotToday({ plans }: { plans: { plan: PlanDTO; today: TodayPlanDTO }[] }) {
  const t = useTranslations('today.notToday')
  const planName = usePlanName()
  const start = useStartPlan()
  const week = useWeekdays()
  const headingId = useId()

  return (
    <Panel role="region" aria-labelledby={headingId} className="flex flex-col">
      <h2 id={headingId} className="px-3.5 pt-3.5 pb-1.5 text-sm font-semibold">
        {t('title')}
      </h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {plans.map(({ plan, today }) => {
          const name = planName(plan)
          return (
            <li key={plan.id} className={ROW}>
              <span aria-hidden="true" className={cn('grid size-8 place-items-center rounded-md text-2xs font-bold', TILE[planTone(plan)])}>
                {plan.code}
              </span>
              <div className="min-w-0">
                <span className="block truncate font-medium">{name}</span>
                <span className="block text-sm text-muted">{t.rich('line', { days: week.list(plan.days), count: today.due, n: bdiNumber })}</span>
              </div>
              <Chip>{today.nextDay.inDays === 1 ? t('tomorrow') : week.name(today.nextDay.weekday, 'short')}</Chip>
              <IconButton icon="play" label={t('start', { plan: name })} onClick={() => void start(plan)} />
            </li>
          )
        })}
      </ul>
      <p className="m-0 border-t border-border px-3.5 py-2.5 text-sm text-muted text-pretty">{t('extra')}</p>
    </Panel>
  )
}
