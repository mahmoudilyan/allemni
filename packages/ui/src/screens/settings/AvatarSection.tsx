import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, AVATAR_FACES, type AvatarFaceId, type AvatarSettingsDTO } from '@allemni/contract'
import { useId, useState, type FormEvent } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { AVATAR_SETTINGS_KEY } from '../../avatar/TutorAvatar'
import { Button, Field, Stack, SWITCH_INPUT } from '../../primitives'

const KEYS_URL = 'https://app.simli.com'
const LINK = 'font-medium text-accent hover:underline'
const inputClass =
  'min-h-11 w-full rounded-md border border-input desk:min-h-9 bg-card px-3 text-base text-fg aria-invalid:border-warn'

type KeyProblem = 'bad_key' | 'offline' | 'saveFailed'

/** Settings → Voice → Video tutor: a Simli key the learner pays for, an on switch and the face. */
export function AvatarSection() {
  const api = useApi()
  const settings = useQuery({ queryKey: AVATAR_SETTINGS_KEY, queryFn: () => api.getAvatarSettings() })
  if (!settings.data) return <div aria-busy="true" className="min-h-24" />
  return settings.data.keySaved ? <Saved settings={settings.data} /> : <KeyForm />
}

function useApply() {
  const queryClient = useQueryClient()
  return async (run: () => Promise<AvatarSettingsDTO>) => {
    queryClient.setQueryData(AVATAR_SETTINGS_KEY, await run())
  }
}

function KeyForm() {
  const t = useTranslations('settings.avatar')
  const api = useApi()
  const apply = useApply()
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState<KeyProblem | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const key = draft.trim()
    if (key === '') return setProblem('bad_key')
    setProblem(null)
    setPending(true)
    try {
      await apply(() => api.saveSimliKey({ key }))
    } catch (error) {
      setProblem(error instanceof ApiError && (error.message === 'bad_key' || error.message === 'offline') ? error.message : 'saveFailed')
      setPending(false)
    }
  }

  return (
    <Stack gap="md">
      <p className="text-pretty text-muted">{t('intro')}</p>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <Field
          label={t('keyLabel')}
          description={
            <>
              {t('keyHint')}{' '}
              <a href={KEYS_URL} target="_blank" rel="noreferrer" className={LINK}>
                {t('getKey')}
              </a>
            </>
          }
          error={problem ? t(problem) : undefined}
        >
          {(control) => (
            <input
              {...control}
              aria-invalid={problem === 'bad_key' ? true : undefined}
              type="password"
              name="simli-key"
              autoComplete="off"
              spellCheck={false}
              dir="ltr"
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              className={inputClass}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" pending={pending} className="self-start">
          {t('save')}
        </Button>
      </form>
    </Stack>
  )
}

function Saved({ settings }: { settings: AvatarSettingsDTO }) {
  const t = useTranslations('settings.avatar')
  const api = useApi()
  const apply = useApply()
  const id = useId()
  const [removing, setRemoving] = useState(false)

  return (
    <Stack gap="md">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          role="switch"
          id={id}
          checked={settings.enabled}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            const enabled = e.currentTarget.checked
            void apply(() => api.setAvatarSettings({ enabled })).catch(() => undefined)
          }}
          className={SWITCH_INPUT}
        />
        <div className="flex flex-col">
          <label htmlFor={id} className="cursor-pointer font-medium">
            {t('enabled')}
          </label>
          <p id={`${id}-hint`} className="text-sm text-pretty text-muted">
            {t('enabledHint')}
          </p>
        </div>
      </div>
      <Field label={t('faceLabel')}>
        {(control) => (
          <select
            {...control}
            value={settings.faceId}
            onChange={(e) => {
              const faceId = e.currentTarget.value as AvatarFaceId
              void apply(() => api.setAvatarSettings({ faceId })).catch(() => undefined)
            }}
            className={inputClass}
          >
            {AVATAR_FACES.map((face) => (
              <option key={face.id} value={face.id}>
                {face.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <p className="text-sm text-pretty text-muted">{t('cost')}</p>
      <Button
        variant="secondary"
        pending={removing}
        className="self-start"
        onClick={() => {
          setRemoving(true)
          void apply(() => api.clearSimliKey()).finally(() => setRemoving(false))
        }}
      >
        {t('remove')}
      </Button>
    </Stack>
  )
}
