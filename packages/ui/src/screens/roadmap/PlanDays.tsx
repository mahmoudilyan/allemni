import type { PlanDTO } from '@allemni/contract'
import { useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { Panel } from '../../primitives'
import { DayPicker } from '../learning/DayPicker'
import { usePlansChanged } from '../learning/PlanMenu'

/** The plan page's Days panel (prototype C, second `viewPlan`): the weekdays this plan is on Today. Changed on the Mac only. */
export function PlanDays({ plan }: { plan: PlanDTO }) {
  const t = useTranslations('roadmap.days')
  const api = useApi()
  const changed = usePlansChanged()
  const onMac = useSurface() === 'desktop'
  const headingId = useId()
  // Shown at once; put back if the save fails.
  const [days, setDays] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const value = days ?? plan.days

  async function save(next: number) {
    setDays(next)
    setFailed(false)
    try {
      await changed(await api.updatePlan({ id: plan.id, days: next }))
    } catch {
      setFailed(true)
    } finally {
      setDays(null)
    }
  }

  return (
    <Panel role="region" aria-labelledby={headingId} className="flex flex-col gap-2 px-4 py-3.5">
      <span id={headingId} className="text-sm text-muted">
        {t('title')}
      </span>
      <DayPicker value={value} onChange={(next) => void save(next)} label={t('label')} readOnly={!onMac} />
      <p className="m-0 text-sm text-muted text-pretty">{onMac ? t('hint') : t('phone')}</p>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('failed') : ''}
      </p>
    </Panel>
  )
}
