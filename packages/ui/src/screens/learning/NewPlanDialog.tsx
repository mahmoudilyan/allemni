import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  canTeach,
  type CreatePlanResultDTO,
  type GuruDTO,
  INTERESTS,
  MAX_INTERESTS,
  NATIVE_LANGUAGES,
  PLAN_LANGUAGES,
  type Purpose,
  PURPOSES,
  targetDateRange,
} from '@allemni/contract'
import { LOCALES, type PlanKind, TOPIC_METHODS } from '@allemni/core'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useFormatter, useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useAppState, useLocaleControl, useNav } from '../../app/useAppState'
import { Avatar, Button, Chip, Choice, cn, Dialog, Field, Icon, Select, Slider, Stepper, Switch, Tabs, type IconName, type TileTone } from '../../primitives'
import { invalidateGuruVoice, useGuru, useGurus } from '../gurus/useGurus'
import { Placement } from '../onboarding/Placement'
import { DayPicker } from './DayPicker'
import { initialState, MATERIALS, MINUTES, type NewPlanState, type PlanDetails, type Step, STEPS, stepValid, toCreateInput, toDraftInput } from './newplan/draft'
import { PlanDraftPanel } from './newplan/PlanDraftPanel'
import { TEXT_INPUT, WhatStep } from './newplan/WhatStep'

export { TEXT_INPUT, type PlanDetails }

const WEEK_MS = 7 * 86_400_000

// Rough weeks to reach each level from zero at 20 minutes a day (the prototype's table, extended).
const WEEKS_AT_20_MIN: Record<string, number> = { A1: 6, A2: 14, B1: 30, B2: 52, C1: 80, C2: 120 }

function estimateWeeks(from: string | null, to: string, minutesPerDay: number): number {
  const done = from ? (WEEKS_AT_20_MIN[from] ?? 0) : 0
  const left = Math.max((WEEKS_AT_20_MIN[to] ?? 0) - done, 1)
  return Math.max(1, Math.round((left * 20) / minutesPerDay))
}

const isTopicGuru = (guru: GuruDTO) => guru.skills.some((s) => s.kind === 'method' && TOPIC_METHODS.some((m) => m === s.id))
const isPlanLanguage = (code: string) => PLAN_LANGUAGES.some((l) => l === code)

type Phase = { kind: 'steps'; step: Step } | { kind: 'placement' }

// The learner's picks; a null kind or language follows the Guru the window was opened with.
type Picks = Omit<NewPlanState, 'kind' | 'language'> & { kind: PlanKind | null; language: string | null }

export type NewPlanDialogProps = { onClose(): void; guruId?: string; draftId?: string; kind?: PlanKind }

/**
 * New plan (prototype C `viewNew` + `newDraft`): Type · What · About · Goal · Draft. The plan's Guru writes it with AI;
 * Turkish can also be the built-in course, which is what it falls back to without AI. With `guruId` ("Plan with …" on a
 * Guru's profile) that Guru is picked first; with `draftId` (Today's card) the window opens on that draft.
 */
export function NewPlanDialog({ onClose, guruId, draftId: opened, kind }: NewPlanDialogProps) {
  const t = useTranslations('learning.newPlan')
  const api = useApi()
  const queryClient = useQueryClient()
  const { go } = useNav()
  const { locale } = useLocaleControl()
  const languageName = useLanguageName()
  const appState = useAppState().data
  const languages = useQuery({ queryKey: ['languages'], queryFn: () => api.listLanguages() })
  const gurus = useGurus().data ?? []
  const asked = useGuru(guruId ?? null).data ?? null

  const [phase, setPhase] = useState<Phase>({ kind: 'steps', step: opened ? 'draft' : 'type' })
  const [draftId, setDraftId] = useState<string | null>(opened ?? null)
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null)
  const [picks, setPicks] = useState<Picks>(() => ({
    ...initialState({ locale, explanationLocale: appState?.user?.explanationLocale ?? locale, ...(guruId && { guruId }) }),
    kind: kind ?? null,
    language: null,
  }))

  // A Guru from a profile decides the first type and language: a topic Guru opens Master a topic.
  const state: NewPlanState = {
    ...picks,
    kind: picks.kind ?? (asked && isTopicGuru(asked) ? 'topic' : 'language'),
    language: picks.language ?? asked?.speaks.find(isPlanLanguage) ?? 'tr',
  }
  // The Gurus who can write and teach this plan, as main checks it; the default is the server's, the first preset who can.
  const able = gurus.filter((g) => canTeach(g, { kind: state.kind, language: state.kind === 'language' ? state.language : null, explanationLocale: state.explanationLocale }))
  const picked = able.find((g) => g.id === state.guruId) ?? null
  const guru = picked ?? able.find((g) => g.origin === 'preset') ?? able[0] ?? null
  const plan: NewPlanState = { ...state, guruId: picked?.id ?? null }
  const aiReady = languages.data?.some((l) => !l.offline && l.available) ?? false

  // A new step's question takes focus, so it is announced; opening leaves focus on the window.
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(phase)
  useEffect(() => {
    if (shown.current === phase) return
    shown.current = phase
    heading.current?.focus()
  }, [phase])

  function update(patch: Partial<NewPlanState>) {
    setPicks((d) => ({ ...d, ...patch }))
  }

  // Every screen reads the active plan, and the new plan's Guru may speak in another voice; a running session keeps its content.
  async function refresh() {
    await invalidateGuruVoice(queryClient)
    await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' || q.queryKey[1] === 'preview' })
  }

  const ownMaterials = !opened && plan.kind === 'language' && plan.materials.own
  function finish() {
    onClose()
    go(ownMaterials ? 'library' : 'today')
  }

  async function made(result: CreatePlanResultDTO) {
    // A new plan keeps the one in progress active, but the Library reads the active plan: adding own materials opens the new one.
    if (ownMaterials && result.next !== 'placement') await api.setActivePlan({ id: result.plan.id })
    await refresh()
    if (result.next === 'placement') setPhase({ kind: 'placement' })
    else finish()
  }

  const eyebrow = asked ? (
    <>
      <Avatar face={asked.face} color={asked.color} size="sm" />
      <span>{t.rich('eyebrowWith', { name: asked.name, bdi: (chunks) => <bdi>{chunks}</bdi> })}</span>
    </>
  ) : (
    <>
      <Icon name="spark" className="size-3.5" />
      {t('eyebrow')}
    </>
  )

  if (phase.kind === 'placement') {
    const done = () => void refresh().then(finish)
    return (
      <Dialog title={t('steps.draft')} eyebrow={eyebrow} onClose={finish}>
        <Placement onSkip={done} onDone={done} />
      </Dialog>
    )
  }

  const { step } = phase
  const index = STEPS.indexOf(step)
  const previous = STEPS[index - 1]
  const next = STEPS[index + 1]
  const names = STEPS.map((s) => t(`steps.${s}`))
  const show = (s: Step) => setPhase({ kind: 'steps', step: s })
  const question = step === 'what' ? t(plan.kind === 'language' ? 'what.languageQuestion' : 'what.topicQuestion') : t(`${step}.question`)

  // One window for every step, so focus and the stepper stay put; the Draft step puts its own buttons in the footer.
  const body =
    step === 'draft' ? (
      <PlanDraftPanel
        input={opened === undefined ? toDraftInput(plan) : null}
        builtIn={builtInFor(plan, opened !== undefined)}
        builtInName={languageName(plan.language ?? 'tr')}
        draftId={draftId}
        onDraft={setDraftId}
        onWeb={(web) => update({ web })}
        onBack={() => show('goal')}
        onClose={onClose}
        onMade={made}
        frame={(content, footer) => (
          <>
            {content}
            {footerSlot && createPortal(footer, footerSlot)}
          </>
        )}
      />
    ) : (
      <>
        {step === 'type' && <TypeStep kind={plan.kind} onPick={(k) => update({ kind: k, guruId: null })} />}
        {step === 'what' && <WhatStep state={plan} languages={languages.data} aiReady={aiReady} gurus={able} guru={guru} onChange={update} />}
        {step === 'about' && <PlanDetailsFields value={plan} language={plan.kind === 'language' ? plan.language : null} onChange={update} />}
        {step === 'goal' && <GoalStep state={plan} onChange={update} />}
      </>
    )

  return (
    <Dialog
      title={t(`steps.${step}`)}
      eyebrow={eyebrow}
      onClose={onClose}
      below={
        <Stepper
          steps={names}
          current={index}
          label={t('stepper')}
          onPick={draftId ? undefined : (i) => show(STEPS[i] ?? step)}
          compact={t('compact', { n: index + 1, total: STEPS.length, step: names[index] ?? '' })}
        />
      }
      footer={
        step === 'draft' ? (
          <div ref={setFooterSlot} className="contents" />
        ) : (
          <>
            <Button variant="ghost" onClick={previous ? () => show(previous) : onClose}>
              {previous ? t('back') : t('cancel')}
            </Button>
            {next && (
              <Button variant="primary" size="lg" disabled={!stepValid(plan, step)} onClick={() => show(next)}>
                {t('next')}
              </Button>
            )}
          </>
        )
      }
    >
      <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold text-balance focus:outline-none">
        {question}
      </h3>
      {body}
    </Dialog>
  )
}

/** The built-in course is offered for Turkish only; a window opened on a draft from Today does not know the learner's answers. */
function builtInFor(plan: NewPlanState, fromToday: boolean) {
  const input = fromToday ? null : toCreateInput(plan)
  return input && plan.language === 'tr' ? input : null
}

// Prototype C `TYPES`: a language or a topic now; reading with a Guru and exams come later.
const TYPES: { id: PlanKind | 'read' | 'exam'; icon: IconName; tone: TileTone }[] = [
  { id: 'language', icon: 'language', tone: 'a' },
  { id: 'topic', icon: 'target', tone: 'b' },
  { id: 'read', icon: 'read', tone: 'c' },
  { id: 'exam', icon: 'flag', tone: 'd' },
]

function TypeStep({ kind, onPick }: { kind: PlanKind; onPick(kind: PlanKind): void }) {
  const t = useTranslations('learning.newPlan.type')
  return (
    <div className="grid gap-2.5 desk:grid-cols-2">
      {TYPES.map(({ id, icon, tone }) => {
        const ready = id === 'language' || id === 'topic'
        return (
          <Choice
            key={id}
            pressed={id === kind}
            disabled={!ready}
            onClick={ready ? () => onPick(id) : undefined}
            icon={icon}
            tone={tone}
            title={
              ready ? (
                t(`${id}.title`)
              ) : (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {t(`${id}.title`)}
                  <Chip>{t('later')}</Chip>
                </span>
              )
            }
            body={t(`${id}.body`)}
          />
        )
      })}
    </div>
  )
}

function useLanguageName(): (code: string) => string {
  const names = new Intl.DisplayNames([useLocale()], { type: 'language' })
  return (code) => names.of(code) ?? code
}

/** Native language, explanation language, purpose and interests. */
export function PlanDetailsFields(p: { value: PlanDetails; language: string | null; onChange(patch: Partial<PlanDetails>): void }) {
  const t = useTranslations('learning.newPlan')
  const name = useLanguageName()
  const { nativeLanguage, interests } = p.value
  const full = interests.length >= MAX_INTERESTS
  const countId = useId()
  return (
    <>
      <div className="grid gap-4 desk:grid-cols-2">
        <Field label={t('about.native')} error={nativeLanguage === p.language ? t('about.nativeSame') : undefined}>
          {(control) => (
            <Select
              {...control}
              value={nativeLanguage ?? ''}
              onChange={(e) => p.onChange({ nativeLanguage: NATIVE_LANGUAGES.find((l) => l === e.target.value) ?? null })}
            >
              <option value="">{t('about.nativePick')}</option>
              {NATIVE_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {name(l)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('about.explanations')}>
          {(control) => (
            <Select
              {...control}
              value={p.value.explanationLocale}
              onChange={(e) => p.onChange({ explanationLocale: LOCALES.find((l) => l === e.target.value) ?? p.value.explanationLocale })}
            >
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {name(l)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('about.purpose')}</span>
        <Tabs<Purpose | ''>
          label={t('about.purpose')}
          value={p.value.purpose ?? ''}
          options={PURPOSES.map((purpose) => ({ value: purpose, label: t(`about.purposes.${purpose}`) }))}
          onChange={(purpose) => p.onChange({ purpose: purpose || null })}
        />
      </div>
      <div role="group" aria-label={t('about.interests')} aria-describedby={countId} className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">{t('about.interests')}</span>
          <Chip tone={full ? 'accent' : 'neutral'} className="tabular-nums">
            {t('about.interestsCount', { count: interests.length, max: MAX_INTERESTS })}
          </Chip>
        </div>
        <p id={countId} className="m-0 text-sm text-muted text-pretty">
          {t('about.interestsHint')}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {INTERESTS.map((interest) => {
            const on = interests.includes(interest)
            return (
              <button
                key={interest}
                type="button"
                aria-pressed={on}
                disabled={full && !on}
                onClick={() => p.onChange({ interests: on ? interests.filter((i) => i !== interest) : [...interests, interest] })}
                className={cn(
                  'min-h-11 rounded-full border border-input bg-card px-3 text-sm font-medium text-fg desk:min-h-8',
                  'transition-[background-color,border-color] duration-150 ease-ui enabled:hover:bg-hover',
                  'aria-pressed:border-accent aria-pressed:bg-accent-soft',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                )}
              >
                {t(`about.interestNames.${interest}`)}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

/** An optional day the learner aims to reach their level by. */
export function TargetDateField(p: { value: string; onChange(day: string): void }) {
  const t = useTranslations('learning.newPlan.goal')
  const { min, max } = targetDateRange(new Date())
  return (
    <div className="max-w-70">
      <Field label={t('date')}>
        {(control) => (
          <input
            {...control}
            type="date"
            min={min}
            max={max}
            value={p.value}
            onChange={(e) => p.onChange(e.currentTarget.value)}
            className={TEXT_INPUT}
          />
        )}
      </Field>
    </div>
  )
}

function GoalStep({ state, onChange }: { state: NewPlanState; onChange(patch: Partial<NewPlanState>): void }) {
  const t = useTranslations('learning.newPlan.goal')
  const materials = useTranslations('learning.newPlan.materials')
  const format = useFormatter()
  const language = state.kind === 'language'
  const weeks = estimateWeeks(state.mode === 'known' ? state.from : null, state.to, state.minutesPerDay)
  const reach = new Date(Date.now() + weeks * WEEK_MS)
  const fits = state.targetDate === '' ? null : reach.toISOString().slice(0, 10) <= state.targetDate
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span aria-hidden="true" className="text-sm font-medium text-fg">
          {t('days')}
        </span>
        <p className="m-0 text-sm text-muted text-pretty">{t('daysHint')}</p>
        <DayPicker value={state.days} onChange={(days) => onChange({ days })} label={t('days')} />
      </div>
      <Field label={t('minutes', { minutes: state.minutesPerDay })}>
        {(control) => (
          <Slider
            {...control}
            min={MINUTES.min}
            max={MINUTES.max}
            step={MINUTES.step}
            value={state.minutesPerDay}
            onChange={(e) => onChange({ minutesPerDay: Number(e.target.value) })}
          />
        )}
      </Field>
      <TargetDateField value={state.targetDate} onChange={(targetDate) => onChange({ targetDate })} />
      {language && (
        <div className="m-0 flex items-start gap-2.5 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted">
          <Icon name="target" aria-hidden="true" className="mt-0.5" />
          <div className="flex flex-col gap-1">
            <p className="m-0">
              {t.rich('estimate', {
                level: state.to,
                minutes: state.minutesPerDay,
                weeks,
                date: format.dateTime(reach, { month: 'long', year: 'numeric' }),
                b: (chunks) => <b className="font-semibold text-fg tabular-nums">{chunks}</b>,
              })}
            </p>
            {fits !== null && <p className={cn('m-0 font-medium', fits ? 'text-ok' : 'text-warn')}>{fits ? t('onTrack') : t('late')}</p>}
          </div>
        </div>
      )}
      {/* Clips and native audio are a language's: a topic plan has neither. */}
      {language && (
        <div className="flex flex-col gap-1">
          <h4 className="text-base font-semibold">{t('materials')}</h4>
          <p className="m-0 text-sm text-muted text-pretty">{materials('hint')}</p>
          <div>
            {MATERIALS.map((m) => (
              <div key={m} className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <span className="block font-semibold">{materials(`${m}.title`)}</span>
                  <span className="block text-sm text-muted text-pretty">{materials(`${m}.body`)}</span>
                </div>
                <Switch
                  checked={state.materials[m]}
                  label={materials(`${m}.title`)}
                  onChange={(on) => onChange({ materials: { ...state.materials, [m]: on } })}
                  className="mt-0.5"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
