import type { PlanDTO } from '@allemni/contract'
import { useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Button, Dialog } from '../../primitives'

/** Nothing to type: the copy says what goes and what stays, and the one danger button does it. */
export function DeletePlanDialog(p: { plan: PlanDTO; name: string; onClose(): void; onDeleted(plans: PlanDTO[]): Promise<void> }) {
  const t = useTranslations('learning.manage.deleteDialog')
  const api = useApi()
  const names = new Intl.DisplayNames([useLocale()], { type: 'language' })
  const language = p.plan.language === null ? (p.plan.topic ?? p.name) : (names.of(p.plan.language) ?? p.plan.language)
  const [request, setRequest] = useState<'idle' | 'pending' | 'failed'>('idle')

  async function remove() {
    setRequest('pending')
    try {
      const plans = await api.deletePlan({ id: p.plan.id })
      p.onClose()
      await p.onDeleted(plans)
    } catch {
      setRequest('failed')
    }
  }

  return (
    <Dialog
      title={t('title', { plan: p.name })}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="ghost" onClick={p.onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            size="lg"
            pending={request === 'pending'}
            onClick={() => void remove()}
            className="bg-warn"
          >
            {t('confirm')}
          </Button>
        </>
      }
    >
      <p className="m-0 max-w-measure text-md text-pretty">{t('body', { language })}</p>
      {request === 'failed' && (
        <p role="alert" className="m-0 text-sm font-medium text-warn">
          {t('error')}
        </p>
      )}
    </Dialog>
  )
}
