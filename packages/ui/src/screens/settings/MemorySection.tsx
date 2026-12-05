import { useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Field, Slider } from '../../primitives'
import { SaveStatus, useSaveUser, useUser } from './Settings'

// Same bounds as SettingsInput.desiredRetention in the contract.
const RETENTION = { min: 0.7, max: 0.99, step: 0.01 } as const

export function MemorySection() {
  const t = useTranslations('settings')
  const format = useFormatter()
  const api = useApi()
  const user = useUser()
  const { save, state } = useSaveUser()
  const [retention, setRetention] = useState(user.desiredRetention)
  const committed = useRef(user.desiredRetention)
  const percent = format.number(retention, { style: 'percent' })

  // Dragging only moves the value; it is saved once the pointer or key is released.
  async function commit() {
    const previous = committed.current
    if (retention === previous) return
    committed.current = retention
    const ok = await save(() => api.updateSettings({ desiredRetention: retention }))
    if (!ok) {
      committed.current = previous
      setRetention(previous)
    }
  }

  return (
    <>
      <Field label={t('memory.retention')} description={t('memory.retentionHint')}>
        {(control) => (
          <div className="flex items-center gap-4">
            <Slider
              {...control}
              min={RETENTION.min}
              max={RETENTION.max}
              step={RETENTION.step}
              value={retention}
              aria-valuetext={percent}
              onChange={(e) => setRetention(Number(e.currentTarget.value))}
              onPointerUp={() => void commit()}
              onKeyUp={() => void commit()}
              onBlur={() => void commit()}
            />
            <span aria-hidden="true" className="min-w-12 text-end text-base font-medium tabular-nums">
              {percent}
            </span>
          </div>
        )}
      </Field>
      <SaveStatus state={state} />
    </>
  )
}
