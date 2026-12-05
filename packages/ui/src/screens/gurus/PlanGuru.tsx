import { useQueryClient } from '@tanstack/react-query'
import { canTeach, type GuruDTO, type PlanDTO } from '@allemni/contract'
import { useId, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { usePlanName } from '../../app/Sidebar'
import { useNav, useSurface } from '../../app/useAppState'
import { Avatar, Button, Dialog, Panel, cn } from '../../primitives'
import { invalidateGuruVoice, useGurus } from './useGurus'

/** The plan page's Guru panel (prototype C, second `viewPlan`): who teaches this plan, and the way to change it. */
export function PlanGuru({ plan }: { plan: PlanDTO }) {
  const t = useTranslations('gurus')
  const { openGuru } = useNav()
  const onMac = useSurface() === 'desktop'
  const [changing, setChanging] = useState(false)
  const headingId = useId()
  const { guru } = plan
  return (
    <Panel role="region" aria-labelledby={headingId} className="flex flex-col gap-2 px-4 py-3.5">
      <span id={headingId} className="text-sm text-muted">
        {t('plan.eyebrow')}
      </span>
      <div className="flex flex-wrap items-center gap-2.5">
        <Avatar face={guru.face} color={guru.color} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <b className="font-medium">
            <bdi>{guru.name}</bdi>
          </b>
          <span className="text-sm text-muted">{guru.role}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => openGuru(guru.id)}>
            {t('plan.open')}
          </Button>
          {onMac && (
            <Button variant="secondary" onClick={() => setChanging(true)}>
              {t('plan.change')}
            </Button>
          )}
        </div>
      </div>
      {!onMac && <p className="m-0 text-sm text-muted">{t('phoneOnly')}</p>}
      {changing && <ChangeGuruDialog plan={plan} onClose={() => setChanging(false)} />}
    </Panel>
  )
}

const CHOICE = cn(
  'flex w-full items-center gap-3 rounded-lg border border-input bg-card p-3 text-start',
  'has-checked:border-accent has-checked:ring-3 has-checked:ring-accent-soft',
  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
  'has-disabled:cursor-not-allowed has-disabled:opacity-60',
)

/** Gurus who can teach the plan (`canTeach`, as main checks it) are choosable; the others are listed, disabled. Progress is never touched. */
export function ChangeGuruDialog({ plan, onClose }: { plan: PlanDTO; onClose(): void }) {
  const t = useTranslations('gurus.plan')
  const api = useApi()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const planName = usePlanName()
  const gurus = useGurus()
  const [picked, setPicked] = useState(plan.guru.id)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const chooseId = useId()
  const cannotId = useId()
  // A topic plan has no language: it is named by its topic, and needs a Guru with a topic method who explains in its explanation language.
  const language = plan.language === null ? (plan.topic ?? plan.name) : (new Intl.DisplayNames([locale], { type: 'language' }).of(plan.language) ?? plan.language)
  const teaches = (g: GuruDTO) => canTeach(g, plan)
  const able = gurus.data?.filter(teaches) ?? []
  const unable = gurus.data?.filter((g) => !teaches(g)) ?? []

  async function save() {
    if (picked === plan.guru.id) return onClose()
    setPending(true)
    setFailed(false)
    try {
      await api.setPlanGuru({ planId: plan.id, guruId: picked })
      await invalidateGuruVoice(queryClient)
      onClose()
    } catch {
      setFailed(true)
      setPending(false)
    }
  }

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t('cancel')}
      </Button>
      <Button variant="primary" pending={pending} onClick={() => void save()}>
        {t('save')}
      </Button>
    </>
  )

  return (
    <Dialog title={t('dialogTitle', { plan: planName(plan) })} onClose={onClose} footer={footer}>
      {!gurus.data ? (
        <div aria-busy="true" className="min-h-24" />
      ) : (
        <>
          <fieldset role="radiogroup" aria-labelledby={chooseId} className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend id={chooseId} className="pb-1 text-sm font-medium">
              {t('choose', { language })}
            </legend>
            {able.map((g) => (
              <GuruChoice key={g.id} guru={g} name={chooseId} checked={picked === g.id} onPick={() => setPicked(g.id)} />
            ))}
          </fieldset>
          {unable.length > 0 && (
            <fieldset aria-labelledby={cannotId} disabled className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend id={cannotId} className="pb-1 text-sm font-medium text-muted">
                {plan.kind === 'topic' ? t('cannotPlan') : t('cannot', { language })}
              </legend>
              {unable.map((g) => (
                <GuruChoice key={g.id} guru={g} name={cannotId} checked={false} onPick={() => {}} />
              ))}
            </fieldset>
          )}
        </>
      )}
      <p className="m-0 text-sm text-muted text-pretty">{t('keeps')}</p>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('failed') : ''}
      </p>
    </Dialog>
  )
}

function GuruChoice(p: { guru: GuruDTO; name: string; checked: boolean; onPick(): void }) {
  const id = `${p.name}-${p.guru.id}`
  return (
    <label htmlFor={id} className={cn(CHOICE, 'cursor-pointer')}>
      <input type="radio" id={id} name={p.name} checked={p.checked} onChange={p.onPick} className="sr-only" />
      <Avatar face={p.guru.face} color={p.guru.color} size="md" />
      <span className="flex min-w-0 flex-col">
        <bdi className="font-medium">{p.guru.name}</bdi>
        <span className="text-sm text-muted">{p.guru.role}</span>
      </span>
    </label>
  )
}
