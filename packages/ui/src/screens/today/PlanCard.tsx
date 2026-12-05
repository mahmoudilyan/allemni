import type { PlanDTO, TodayPlanDTO, TodayStepDTO } from '@allemni/contract'
import type { Locale, Localized } from '@allemni/core'
import { useId, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { usePlanName, useStartPlan } from '../../app/Sidebar'
import { useLocaleControl } from '../../app/useAppState'
import { Avatar, Button, Chip, cn, Icon, Panel, TILE, type IconName, type TileTone } from '../../primitives'
import { planTone } from '../learning/newplan/rungs'

// One look per kind of step, in the prototype's icons and tile colours.
export const STEP_LOOK: Record<TodayStepDTO['kind'], { icon: IconName; tone: TileTone }> = {
  reviews: { icon: 'cards', tone: 'c' },
  new: { icon: 'spark', tone: 'a' },
  practice: { icon: 'check', tone: 'b' },
  talk: { icon: 'chat', tone: 'd' },
  task: { icon: 'flag', tone: 'a' },
}

const INK: Record<TileTone, string> = { a: 'text-tile-a-ink', b: 'text-tile-b-ink', c: 'text-tile-c-ink', d: 'text-tile-d-ink' }

export const bdiNumber = (chunks: ReactNode) => <bdi className="tabular-nums">{chunks}</bdi>

/** Session estimates are fractional; Today shows whole minutes, at least one. */
export const wholeMinutes = (minutes: number) => Math.max(1, Math.round(minutes))

/** A title may fall back to English inside Arabic: its text, and a tag that keeps its own language and direction. */
export function useLocalizedTitle(): (value: Localized) => { text: string; tag(chunks: ReactNode): ReactNode } {
  const { locale } = useLocaleControl()
  return (value) => {
    const lang: Locale = value[locale] ? locale : 'en'
    return { text: value[lang] ?? '', tag: (chunks) => <bdi lang={lang}>{chunks}</bdi> }
  }
}

/**
 * One plan on Today (prototype C `.plan-card`): its code, name, Guru, minutes and next topic, Start, and its steps as chips.
 * `primary` is the first plan still to do: raised, with the view's one primary "Start session".
 */
export function PlanCard({ plan, today, primary }: { plan: PlanDTO; today: TodayPlanDTO; primary: boolean }) {
  const t = useTranslations('today')
  const planName = usePlanName()
  const start = useStartPlan()
  const title = useLocalizedTitle()
  const nameId = useId()
  const finished = today.empty === 'all_mastered' || today.empty === 'nothing_available' || today.empty === 'empty_graph'
  const g = (chunks: ReactNode) => <bdi>{chunks}</bdi>
  const next = today.next && title(today.next)
  const byline = next
    ? t.rich('card.byline', { guru: plan.guru.name, minutes: wholeMinutes(today.minutes), next: next.text, g, n: bdiNumber, t: next.tag })
    : t.rich('card.bylineShort', { guru: plan.guru.name, minutes: wholeMinutes(today.minutes), g, n: bdiNumber })

  return (
    <Panel role="article" aria-labelledby={nameId} raised={primary} className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-3 max-desk:flex-wrap">
        <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-md text-xs leading-none font-bold', TILE[planTone(plan)])}>
          {plan.code}
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={nameId} className="truncate text-base font-semibold">
            {planName(plan)}
          </h3>
          <div className="mt-0.5 flex items-start gap-1.5 text-sm text-muted desk:items-center">
            <Avatar face={plan.guru.face} color={plan.guru.color} size="sm" />
            <span className="min-w-0 text-pretty desk:truncate">{byline}</span>
          </div>
        </div>
        {!finished && (
          <Button
            variant={primary ? 'primary' : 'secondary'}
            size={primary ? 'lg' : 'md'}
            className="max-desk:w-full"
            onClick={() => void start(plan)}
          >
            {primary ? t('start') : t('card.start')}
          </Button>
        )}
      </div>
      {today.empty === 'empty_graph' ? (
        <p role="alert" className="m-0 text-sm font-medium text-warn">
          {t('card.empty')}
        </p>
      ) : today.empty === 'all_mastered' ? (
        <p className="m-0 text-sm text-muted">{t('card.finished')}</p>
      ) : today.empty === 'nothing_available' ? (
        <p className="m-0 text-sm text-muted">{t('card.nothing')}</p>
      ) : (
        <ul aria-label={t('card.steps')} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {today.done && (
            <li>
              <Chip tone="ok">
                <Icon name="check" className="size-3.5" />
                {t('card.done')}
              </Chip>
            </li>
          )}
          {today.steps.map((step, i) => (
            <li key={`${step.kind}-${i}`} className="min-w-0 max-w-full">
              <StepChip step={step} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function StepChip({ step }: { step: TodayStepDTO }) {
  const t = useTranslations('today.chip')
  const title = useLocalizedTitle()
  const look = STEP_LOOK[step.kind]
  const kind = t(`kind.${step.kind}`)
  const text =
    step.kind === 'reviews'
      ? t.rich('reviews', { count: step.count, n: bdiNumber })
      : step.kind === 'practice'
        ? t.rich('practice', { count: step.count, n: bdiNumber })
        : step.title
          ? t.rich('titled', { kind, title: title(step.title).text, t: title(step.title).tag })
          : kind
  return (
    <Chip className="max-w-full">
      <span aria-hidden="true" className={cn('inline-flex shrink-0 *:size-3.5', INK[look.tone])}>
        <Icon name={look.icon} />
      </span>
      <span className="min-w-0 truncate">{text}</span>
    </Chip>
  )
}
