import type { PlanDTO } from '@allemni/contract'
import { onDay, type Weekday } from '@allemni/core'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { useOpenPlan, usePlanName } from '../../app/Sidebar'
import { useSurface } from '../../app/useAppState'
import { cn, Panel, TILE, type TileTone } from '../../primitives'
import { planTone } from '../learning/newplan/rungs'
import { useWeekdays } from './weekdays'

const ON: Record<TileTone, string> = { a: 'bg-tile-a-ink', b: 'bg-tile-b-ink', c: 'bg-tile-c-ink', d: 'bg-tile-d-ink' }
const LINK = 'text-sm font-medium text-accent hover:underline max-desk:min-h-11'

/**
 * This week's rhythm (prototype C `.rhythm`): every plan by weekday, in the learner's order and week. Today's column is
 * outlined. A real table, so each cell reads "on" or "off". A row opens its plan; Change days (the Mac) opens the first.
 */
/** Longest short day name that fits a phone column (Mon, Sat). */
const SHORT_FITS = 3

export function Rhythm({ plans, weekday }: { plans: PlanDTO[]; weekday: Weekday }) {
  const t = useTranslations('today.rhythm')
  const week = useWeekdays()
  const planName = usePlanName()
  const openPlan = useOpenPlan()
  const onMac = useSurface() === 'desktop'
  const titleId = useId()
  const first = plans[0]

  return (
    <Panel className="flex flex-col gap-1 px-4 pt-3.5 pb-3 max-desk:px-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-sm font-semibold">
          {t('title')}
        </h2>
        {onMac && first && (
          <button type="button" className={LINK} onClick={() => void openPlan(first)}>
            {t('change')}
          </button>
        )}
      </div>
      <table aria-labelledby={titleId} className="w-full table-fixed border-separate border-spacing-x-1.5 border-spacing-y-1 max-desk:border-spacing-x-1">
        <colgroup>
          <col className="w-34 max-desk:w-22.5" />
        </colgroup>
        <thead>
          <tr>
            <th />
            {week.order.map((d) => (
              <th
                key={d}
                scope="col"
                aria-current={d === weekday ? 'date' : undefined}
                className={cn('truncate text-center text-xs font-medium', d === weekday ? 'text-accent' : 'text-muted')}
              >
                <abbr title={week.name(d, 'long')} className="no-underline">
                  <DayLabel short={week.name(d, 'short')} narrow={week.name(d, 'narrow')} />
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {plans.map((plan) => (
            <tr key={plan.id}>
              <th scope="row" className="p-0 text-start font-medium">
                <button type="button" onClick={() => void openPlan(plan)} className="flex w-full min-w-0 items-center gap-2 rounded-sm text-sm hover:text-accent max-desk:min-h-11">
                  <span aria-hidden="true" className={cn('grid size-4.5 shrink-0 place-items-center rounded-sm text-2xs leading-none font-bold', TILE[planTone(plan)])}>
                    {plan.code}
                  </span>
                  <span className="min-w-0 truncate">{planName(plan)}</span>
                </button>
              </th>
              {week.order.map((d) => {
                const on = onDay(plan.days, d)
                return (
                  <td key={d} className="p-0">
                    <span
                      className={cn(
                        'block h-5.5 rounded-sm',
                        on ? cn(ON[planTone(plan)], 'opacity-85') : 'bg-hover',
                        d === weekday && 'ring-2 ring-accent ring-inset',
                      )}
                    >
                      <span className="sr-only">{on ? t('on') : t('off')}</span>
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  )
}

/**
 * A column's day. Where the short name is a whole word (Arabic: الاثنين), a phone shows the narrow one,
 * so seven columns fit; the full name stays for screen readers.
 */
function DayLabel({ short, narrow }: { short: string; narrow: string }) {
  if (short.length <= SHORT_FITS) return short
  return (
    <>
      <span className="max-desk:sr-only">{short}</span>
      <span aria-hidden className="desk:hidden">
        {narrow}
      </span>
    </>
  )
}
