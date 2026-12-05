import { useQueryClient } from '@tanstack/react-query'
import type { AppStateDTO } from '@allemni/contract'
import { BLANK_DURATION_MS, BLANK_INTERVAL_MS } from '@allemni/core'
import { useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { APP_STATE_KEY } from '../../app/useAppState'
import { Switch } from '../../primitives'

/**
 * Shown above a session's first step: the learner chooses Blank breaks before they start.
 * The choice is saved on the learner, so the next session starts the same way.
 */
export function BlankToggle({ on }: { on: boolean }) {
  const t = useTranslations('session.blank')
  const api = useApi()
  const queryClient = useQueryClient()
  const hintId = useId()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function toggle(blankBreaks: boolean) {
    setPending(true)
    setFailed(false)
    try {
      const user = await api.updateSettings({ blankBreaks })
      // Only the user changes: the running session and every other query keep their content.
      queryClient.setQueryData<AppStateDTO>(APP_STATE_KEY, (s) => s && { ...s, user })
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-label={t('toggle')} className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-medium text-fg">{t('toggle')}</span>
          <span id={hintId} className="text-sm text-muted">
            {t('hint', { minutes: BLANK_INTERVAL_MS / 60_000, seconds: BLANK_DURATION_MS / 1000 })}
          </span>
        </div>
        <Switch checked={on} onChange={(next) => void toggle(next)} label={t('toggle')} disabled={pending} className="mt-0.5" />
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-accent">{t('why')}</summary>
        <p className="mt-1.5 text-muted">{t('science', { speed: 20 })}</p>
      </details>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('saveError') : ''}
      </p>
    </section>
  )
}
