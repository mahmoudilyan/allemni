import { useQueryClient } from '@tanstack/react-query'
import type { GuruDTO } from '@allemni/contract'
import { useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useNav } from '../../app/useAppState'
import { Button, Dialog, Switch } from '../../primitives'
import { invalidateGuruVoice } from './useGurus'

/**
 * Copy on edit: a preset's character is changed in a copy of the learner's own, which presets never update.
 * The copy opens in Make a Guru on Calling, the first step a learner copies a preset to change.
 */
export function CopyGuruDialog({ guru, onClose }: { guru: GuruDTO; onClose(): void }) {
  const t = useTranslations('gurus.copy')
  const api = useApi()
  const queryClient = useQueryClient()
  const { openGuru, makeGuru } = useNav()
  const [movePlans, setMovePlans] = useState(guru.plans.some((p) => !p.archived))
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function copy() {
    setPending(true)
    setFailed(false)
    try {
      const made = await api.copyGuru({ id: guru.id, movePlans })
      await invalidateGuruVoice(queryClient)
      onClose()
      openGuru(made.id)
      makeGuru({ editId: made.id, step: 'calling' })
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
      <Button variant="primary" pending={pending} onClick={() => void copy()}>
        {t('confirm')}
      </Button>
    </>
  )
  return (
    <Dialog title={t('title', { name: guru.name })} onClose={onClose} footer={footer}>
      <p className="m-0 text-pretty">{t('body', { name: guru.name })}</p>
      <div className="flex items-start justify-between gap-3">
        <span className="font-medium text-pretty">{t('move', { name: guru.name })}</span>
        <Switch checked={movePlans} onChange={setMovePlans} label={t('move', { name: guru.name })} className="mt-0.5" />
      </div>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failed ? t('failed') : ''}
      </p>
    </Dialog>
  )
}
