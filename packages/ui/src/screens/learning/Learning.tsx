import { useQuery } from '@tanstack/react-query'
import type { PlanDTO } from '@allemni/contract'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useOpenPlan, usePlanName } from '../../app/Sidebar'
import { useAppState, useNav } from '../../app/useAppState'
import { Chip, cn, Icon, PageHeader, Panel, ProgressBar, TILE, type IconName, type TileTone } from '../../primitives'
import { PlanMenu } from './PlanMenu'
import { planTone, useRungText } from './newplan/rungs'

type HubId = 'language' | 'read' | 'topic' | 'practice'

// The prototype's order. Languages and topics can start today; the rest arrive with Plan Studio.
const HUB: { id: HubId; icon: IconName; tone: TileTone; ready: boolean }[] = [
  { id: 'language', icon: 'language', tone: 'a', ready: true },
  { id: 'read', icon: 'read', tone: 'c', ready: false },
  { id: 'topic', icon: 'target', tone: 'b', ready: true },
  { id: 'practice', icon: 'check', tone: 'd', ready: false },
]

const CARD = 'relative flex min-h-43 flex-col gap-1.5 rounded-lg border border-border bg-card p-5 text-start text-fg'

export function Learning() {
  const t = useTranslations('learning')
  const common = useTranslations('common')
  const api = useApi()
  const { data: appState } = useAppState()
  const plans = appState?.plans ?? []
  const all = useQuery({ queryKey: ['plans', 'all'], queryFn: () => api.listPlans({ includeArchived: true }) })
  const archived = all.data?.filter((p) => p.archived) ?? []

  return (
    <div className="flex flex-col gap-7">
      <PageHeader icon={<Icon name="book" />} title={common('nav.learning')} subtitle={t('subtitle')} />
      <div className="grid gap-3 wide:grid-cols-2">
        {HUB.map((card) => (
          <HubCard key={card.id} {...card} />
        ))}
      </div>
      {plans.length > 0 && <PlansInProgress plans={plans} />}
      {archived.length > 0 && <ArchivedPlans plans={archived} />}
    </div>
  )
}

function HubCard({ id, icon, tone, ready }: (typeof HUB)[number]) {
  const t = useTranslations('learning')
  const { newPlan } = useNav()
  const title = t(`hub.${id}.title`)
  // The ready card is one big target: its title is a button stretched over the card, so the
  // heading stays a heading and the card keeps one tab stop. Cards for later are not controls.
  return (
    <div
      className={cn(
        CARD,
        ready &&
          'transition-[box-shadow,border-color] duration-150 ease-ui hover:border-transparent hover:shadow-raised has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
      )}
    >
      <span aria-hidden="true" className={cn('mb-4.5 grid size-9.5 place-items-center rounded-lg *:size-5', TILE[tone])}>
        <Icon name={icon} />
      </span>
      {ready && <Icon name="arrow" aria-hidden="true" className="absolute end-4 top-4.5 text-faint" />}
      <h3 className="font-display text-title font-semibold text-balance rtl:font-sans">
        {ready ? (
          <button type="button" onClick={() => newPlan(id === 'topic' ? { kind: 'topic' } : undefined)} className="text-start before:absolute before:inset-0 before:rounded-lg focus-visible:outline-none">
            {title}
          </button>
        ) : (
          title
        )}
      </h3>
      <p className="m-0 pb-6 text-sm text-muted text-pretty">{t(`hub.${id}.body`)}</p>
      <Chip tone={ready ? 'ok' : 'neutral'} className="absolute end-3.5 bottom-4">
        {t(ready ? 'hub.ready' : 'hub.later')}
      </Chip>
    </div>
  )
}

function PlansInProgress({ plans }: { plans: PlanDTO[] }) {
  const t = useTranslations('learning')
  const headingId = useId()

  return (
    <Panel role="region" aria-labelledby={headingId}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-3">
        <h2 id={headingId} className="text-base font-semibold">
          {t('plans.title')}
        </h2>
        <span className="text-sm text-muted">{t('plans.count', { count: plans.length })}</span>
      </div>
      <PlanList plans={plans} />
    </Panel>
  )
}

// Collapsed by default: archived plans are rarely needed, and the menu on each brings one back.
function ArchivedPlans({ plans }: { plans: PlanDTO[] }) {
  const t = useTranslations('learning.manage')
  const labelId = useId()
  return (
    <details role="group" aria-labelledby={labelId} className="group/archived">
      <summary
        id={labelId}
        className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm px-1 py-0.5 text-sm font-medium text-muted hover:text-fg [&::-webkit-details-marker]:hidden"
      >
        <Icon name="caret" aria-hidden="true" className="size-3.5 transition-[rotate] duration-150 ease-ui group-open/archived:rotate-90 rtl:group-open/archived:-rotate-90" />
        {t('archived', { count: plans.length })}
      </summary>
      <Panel className="mt-2">
        <PlanList plans={plans} />
      </Panel>
    </details>
  )
}

function PlanList({ plans }: { plans: PlanDTO[] }) {
  const t = useTranslations('learning')
  const rung = useRungText()
  const planName = usePlanName()
  const openPlan = useOpenPlan()

  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {plans.map((plan) => {
        const percent = plan.progress.total ? Math.round((plan.progress.mastered / plan.progress.total) * 100) : 0
        const name = planName(plan)
        return (
          <li key={plan.id} className="border-t border-border first:border-t-0">
            <PlanMenu plan={plan} name={name} className="flex items-center pe-2.5" triggerClassName="size-8 max-desk:size-11">
              <button
                type="button"
                disabled={plan.archived}
                onClick={() => void openPlan(plan)}
                className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-3 text-start transition-[background-color] duration-150 ease-out enabled:hover:bg-hover"
              >
                <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md text-xs font-bold', TILE[planTone(plan)])}>
                  {plan.code}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{name}</span>
                  <span className="block text-sm text-muted">
                    {t.rich('plans.line', {
                      from: rung.label(plan.progress.currentLevel),
                      to: rung.label(plan.targetLevel),
                      minutes: plan.minutesPerDay,
                      l: (chunks) => <bdi>{chunks}</bdi>,
                    })}
                  </span>
                </span>
                <ProgressBar value={percent / 100} tone="accent" label={t('plans.progress', { plan: name })} className="w-35 shrink-0 max-desk:hidden" />
                <Chip tone="accent" className="tabular-nums">
                  <bdi>{percent}%</bdi>
                </Chip>
              </button>
            </PlanMenu>
          </li>
        )
      })}
    </ul>
  )
}
