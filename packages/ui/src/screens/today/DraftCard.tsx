import type { PlanDraftDTO } from '@allemni/contract'
import type { ReactNode } from 'react'
import { useId } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useNav, useSurface } from '../../app/useAppState'
import { Avatar, Button, Panel } from '../../primitives'
import { DraftSteps } from '../learning/newplan/PlanDraftPanel'
import { usePlanDrafts } from '../learning/newplan/usePlanDrafts'

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>

/** Every plan being written, ready or stopped, before it is made: a card each on Today. The Mac only. */
export function DraftCards() {
  const onMac = useSurface() === 'desktop'
  const drafts = usePlanDrafts()
  if (!onMac || !drafts.data?.length) return null
  return (
    <>
      {drafts.data.map((draft) => (
        <DraftCard key={draft.id} draft={draft} />
      ))}
    </>
  )
}

/** "{guru} is writing your {plan} plan": the four steps, live, and Open, which reopens the New plan window on it. */
export function DraftCard({ draft }: { draft: PlanDraftDTO }) {
  const t = useTranslations('today.draft')
  const { newPlan } = useNav()
  const headingId = useId()
  const names = new Intl.DisplayNames([useLocale()], { type: 'language' })
  const plan = draft.topic ?? (draft.language ? (names.of(draft.language) ?? draft.language) : '')
  const title = draft.status === 'ready' ? t.rich('ready', { plan, bdi }) : draft.status === 'writing' ? t.rich('title', { guru: draft.guru.name, plan, bdi }) : t.rich('failed', { plan, bdi })
  return (
    <Panel role="region" aria-labelledby={headingId} className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex items-start gap-2.5">
        <Avatar face={draft.guru.face} color={draft.guru.color} size="sm" className="mt-0.5" />
        <h2 id={headingId} className="min-w-0 flex-1 text-base font-semibold text-balance">
          {title}
        </h2>
      </div>
      <DraftSteps draft={draft} />
      <Button variant="secondary" className="self-start" onClick={() => newPlan({ draftId: draft.id })}>
        {t('open')}
      </Button>
    </Panel>
  )
}
