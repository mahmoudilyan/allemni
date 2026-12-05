import { useQueryClient } from '@tanstack/react-query'
import { ApiError, type AppStateDTO } from '@allemni/contract'
import { LOCALES, type Locale } from '@allemni/core'
import { useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { APP_STATE_KEY, useAppState, useLocaleControl, useNav } from '../../app/useAppState'
import { Button, Field, Icon, PageHeader, Select } from '../../primitives'
import { WelcomeAi } from './WelcomeAi'

const NAME_MAX = 60

// First run: who the learner is and which language explains. The interface language is the switch in
// the topbar. Then the AI step (skippable), then the plan, in the New plan window, so closing that window
// leaves a learner with no plan (Today then asks for one).
export function Welcome() {
  const t = useTranslations('welcome')
  const api = useApi()
  const queryClient = useQueryClient()
  const { go, newPlan } = useNav()
  const { locale } = useLocaleControl()
  const levels = useAppState().data?.subject.levels ?? []
  const intlLocale = useLocale()
  const languageName = new Intl.DisplayNames([intlLocale], { type: 'language' })

  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  // Explanations follow the interface language until the learner picks otherwise.
  const [explanation, setExplanation] = useState<Locale | null>(null)
  const [request, setRequest] = useState<'idle' | 'pending' | 'failed'>('idle')
  // The learner exists once Get started succeeds; the AI step needs them (AI settings are per learner).
  const [step, setStep] = useState<'about' | 'ai'>('about')
  const input = useRef<HTMLInputElement>(null)
  const explanationLocale = explanation ?? locale
  const missingName = name.trim() === ''

  // completeOnboarding also makes a first plan; it is archived so the learner makes their own.
  // A retry after a partial failure finds the learner already there and finishes the job.
  async function createLearner() {
    let state: AppStateDTO
    try {
      state = await api.completeOnboarding({
        displayName: name.trim(),
        locale,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        targetLevel: levels[0] ?? 'A1',
        deadline: null,
        minutesPerDay: 20,
      })
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'already_onboarded')) throw error
      state = await api.getAppState()
    }
    if (state.activePlanId) await api.archivePlan({ id: state.activePlanId })
    if (explanationLocale !== locale) await api.setLocale({ locale: explanationLocale, scope: 'explanation' })
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setTouched(true)
    if (missingName) return input.current?.focus()
    if (request === 'pending') return
    setRequest('pending')
    try {
      await createLearner()
      await queryClient.invalidateQueries({ queryKey: APP_STATE_KEY })
    } catch {
      setRequest('failed')
      return
    }
    setStep('ai')
  }

  function toNewPlan() {
    // Today must be on screen before the window opens, or moving focus to Today would take it from the window.
    flushSync(() => go('today'))
    newPlan()
  }

  if (step === 'ai') return <WelcomeAi onDone={toNewPlan} />

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="mx-auto flex w-full max-w-120 flex-col gap-7 desk:pt-6">
      <PageHeader icon={<Icon name="language" />} title={t('title')} subtitle={t('body')} />

      <div className="flex flex-col gap-5">
        <Field label={t('name.label')} description={t('name.hint')} error={touched && missingName ? t('name.required') : undefined}>
          {(control) => (
            <input
              ref={input}
              {...control}
              type="text"
              name="displayName"
              autoComplete="nickname"
              maxLength={NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setTouched(name !== '')}
              className="min-h-11 w-full rounded-md border border-input bg-card px-2.5 text-base text-fg aria-invalid:border-warn desk:min-h-9"
            />
          )}
        </Field>

        <div className="max-w-70">
          <Field label={t('explanations')}>
            {(control) => (
              <Select
                {...control}
                value={explanationLocale}
                onChange={(e) => setExplanation(LOCALES.find((l) => l === e.target.value) ?? null)}
              >
                {LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {languageName.of(l) ?? l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </div>

      {request === 'failed' && (
        <p role="alert" className="m-0 text-sm font-medium text-warn">
          {t('error')}
        </p>
      )}

      <Button type="submit" variant="primary" size="lg" pending={request === 'pending'} className="self-start">
        {t('start')}
      </Button>
    </form>
  )
}
