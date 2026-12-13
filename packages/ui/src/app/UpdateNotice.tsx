import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AllemniApi, AllemniEvents, UpdateStatusDTO } from '@allemni/contract'
import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import { Button, IconButton, ProgressBar } from '../primitives'
import { useApi } from './ApiProvider'
import { useSurface } from './useAppState'

const UPDATE_KEY = ['update'] as const

/**
 * "Allemni 1.2.0 is ready" at the foot of the sidebar, on the Mac only. Main finds the release. When the app can
 * replace itself, Update downloads it in the background and Restart to update swaps it in; otherwise, or when that
 * fails, Download opens the DMG in the browser.
 */
export function UpdateNotice() {
  return useSurface() === 'desktop' ? <DesktopUpdateNotice /> : null
}

function DesktopUpdateNotice() {
  const t = useTranslations('common')
  const api = useApi() as AllemniApi & Partial<AllemniEvents>
  const queryClient = useQueryClient()
  const [failed, setFailed] = useState<'open' | 'restart' | null>(null)
  const status = useQuery({ queryKey: UPDATE_KEY, queryFn: () => api.getUpdateStatus(), staleTime: Infinity }).data

  // Main pushes the status when its daily check finds a newer release.
  useEffect(
    () =>
      api.onEvent?.((event) => {
        if (event.type === 'update.status') queryClient.setQueryData<UpdateStatusDTO>(UPDATE_KEY, event.status)
      }),
    [api, queryClient],
  )

  if (!status?.available || !status.version) return null
  const version = status.version
  const install = status.install

  async function open(link: 'download' | 'notes') {
    setFailed(null)
    try {
      await api.openUpdate({ link })
    } catch {
      setFailed('open')
    }
  }

  async function update() {
    setFailed(null)
    try {
      queryClient.setQueryData(UPDATE_KEY, await api.installUpdate())
    } catch {
      queryClient.setQueryData<UpdateStatusDTO>(UPDATE_KEY, { available: true, version, install: { state: 'failed' } })
    }
  }

  async function restart() {
    setFailed(null)
    try {
      await api.restartToUpdate()
    } catch {
      setFailed('restart')
    }
  }

  async function dismiss() {
    queryClient.setQueryData<UpdateStatusDTO>(UPDATE_KEY, { available: false, version: null, install: { state: 'manual' } })
    try {
      queryClient.setQueryData(UPDATE_KEY, await api.dismissUpdate({ version }))
    } catch {
      // Not saved: it shows again on the next launch.
    }
  }

  return (
    <section aria-label={t('update.label')} className="flex flex-col gap-1.5 rounded-md border border-border bg-card ps-3 pe-1 pt-1 pb-2 text-sm">
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 font-medium text-pretty">
          {t.rich('update.ready', {
            appName: t('appName'),
            version,
            v: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
          })}
        </p>
        <IconButton icon="close" label={t('update.dismiss')} onClick={() => void dismiss()} className="shrink-0" />
      </div>
      {install.state === 'downloading' && (
        <ProgressBar value={install.progress ?? 0} label={t('update.downloading')} tone="accent" className="me-2" />
      )}
      <div className="flex flex-wrap items-center gap-1.5 pe-2">
        {install.state === 'idle' && (
          <Button variant="secondary" onClick={() => void update()}>
            {t('update.install')}
          </Button>
        )}
        {install.state === 'downloading' && (
          <Button variant="secondary" pending disabled>
            {t('update.install')}
          </Button>
        )}
        {install.state === 'ready' && (
          <Button variant="primary" onClick={() => void restart()}>
            {t('update.restart')}
          </Button>
        )}
        {(install.state === 'manual' || install.state === 'failed') && (
          <Button variant="secondary" onClick={() => void open('download')}>
            {t('update.download')}
          </Button>
        )}
        <Button variant="quiet" onClick={() => void open('notes')}>
          {t('update.notes')}
        </Button>
      </div>
      {install.state === 'failed' && <p className="pe-2 text-xs text-muted">{t('update.installFailed')}</p>}
      {failed && (
        <p role="alert" className="pe-2 text-xs text-warn">
          {t(failed === 'open' ? 'update.failed' : 'update.restartFailed')}
        </p>
      )}
    </section>
  )
}
