import type { PlanDTO } from '@allemni/contract'
import { levelsFor } from '@allemni/core'
import { useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useAppState } from '../../app/useAppState'
import { Button, Dialog, Field, Slider, Tabs } from '../../primitives'
import { useRungText } from './newplan/rungs'
import { type PlanDetails, PlanDetailsFields, TargetDateField, TEXT_INPUT } from './NewPlanDialog'

// The New plan window's range, widened to hold a plan set elsewhere (onboarding allows 5–120).
const MINUTES = { min: 10, max: 60, step: 5 } as const

export function EditPlanDialog(p: { plan: PlanDTO; onClose(): void; onSaved(plans: PlanDTO[]): Promise<void> }) {
  const t = useTranslations('learning')
  const api = useApi()
  const names = new Intl.DisplayNames([useLocale()], { type: 'language' })
  const rung = useRungText()
  const subjectLevels = useAppState().data?.subject.levels ?? [p.plan.targetLevel]
  // A plan the AI writes can aim past what is written: later rungs are written when the learner gets close.
  const levels = p.plan.origin === 'generated' ? levelsFor(p.plan.kind) : subjectLevels
  const [name, setName] = useState(p.plan.customName ?? '')
  const [targetLevel, setTargetLevel] = useState(p.plan.targetLevel)
  const [minutesPerDay, setMinutes] = useState(p.plan.minutesPerDay)
  const [details, setDetails] = useState<PlanDetails>({
    nativeLanguage: p.plan.nativeLanguage,
    explanationLocale: p.plan.explanationLocale,
    purpose: p.plan.purpose,
    interests: p.plan.interests,
  })
  const [targetDate, setTargetDate] = useState(p.plan.targetDate ?? '')
  const [request, setRequest] = useState<'idle' | 'pending' | 'failed'>('idle')
  // Your own language can't be the one you learn; a topic plan has no language to clash with.
  const valid = p.plan.language === null || details.nativeLanguage !== p.plan.language

  async function save() {
    if (!valid) return
    setRequest('pending')
    const { nativeLanguage, explanationLocale, purpose, interests } = details
    try {
      const plans = await api.updatePlan({
        id: p.plan.id,
        name: name.trim() || null,
        targetLevel,
        minutesPerDay,
        explanationLocale,
        // Only what changed: an older plan's date may sit outside the range a new date must fall in.
        ...(nativeLanguage !== null && nativeLanguage !== p.plan.nativeLanguage && { nativeLanguage }),
        ...(purpose !== p.plan.purpose && { purpose }),
        ...(interests !== p.plan.interests && { interests }),
        ...(targetDate !== (p.plan.targetDate ?? '') && { targetDate: targetDate || null }),
      })
      p.onClose()
      await p.onSaved(plans)
    } catch {
      setRequest('failed')
    }
  }

  return (
    <Dialog
      title={t('manage.editDialog.title')}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="ghost" onClick={p.onClose}>
            {t('manage.editDialog.cancel')}
          </Button>
          <Button variant="primary" size="lg" disabled={!valid} pending={request === 'pending'} onClick={() => void save()}>
            {t('manage.editDialog.save')}
          </Button>
        </>
      }
    >
      <Field label={t('manage.editDialog.name')} description={t('manage.editDialog.nameHint')}>
        {(control) => (
          <input
            {...control}
            type="text"
            maxLength={60}
            value={name}
            placeholder={p.plan.language === null ? (p.plan.topic ?? undefined) : (names.of(p.plan.language) ?? p.plan.language)}
            onChange={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save()
            }}
            className={TEXT_INPUT}
          />
        )}
      </Field>
      <PlanDetailsFields value={details} language={p.plan.language} onChange={(patch) => setDetails((d) => ({ ...d, ...patch }))} />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('newPlan.goal.target')}</span>
        <Tabs
          label={t('newPlan.goal.target')}
          value={targetLevel}
          options={levels.map((level) => ({ value: level, label: rung.label(level) }))}
          onChange={setTargetLevel}
        />
      </div>
      <Field label={t('newPlan.goal.minutes', { minutes: minutesPerDay })}>
        {(control) => (
          <Slider
            {...control}
            min={Math.min(MINUTES.min, minutesPerDay)}
            max={Math.max(MINUTES.max, minutesPerDay)}
            step={MINUTES.step}
            value={minutesPerDay}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        )}
      </Field>
      <TargetDateField value={targetDate} onChange={setTargetDate} />
      {request === 'failed' && (
        <p role="alert" className="m-0 text-sm font-medium text-warn">
          {t('manage.editDialog.error')}
        </p>
      )}
    </Dialog>
  )
}
