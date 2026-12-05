import type { GuruDTO, LanguageOptionDTO, PlanStartMode } from '@allemni/contract'
import { CEFR_LEVELS, STAGES } from '@allemni/core'
import { type ReactNode, useId, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { Avatar, Choice, CHOICE_RADIO, cn, Field, Icon, Tabs } from '../../../primitives'
import { inRange, type NewPlanState, pickLevel, stagesTo, TOPIC_MAX } from './draft'
import { useRungText } from './rungs'

export const TEXT_INPUT = 'min-h-11 w-full rounded-md border border-input bg-card px-2.5 text-base text-fg placeholder:text-muted desk:min-h-9'

// The prototype's `.lvl` buttons: a level and its name, pressed across the chosen range.
const LEVEL = cn(
  'flex min-w-0 flex-col items-center gap-0.5 rounded-md border border-input bg-card px-2 py-2.5 text-fg',
  'transition-[background-color,border-color] duration-150 ease-ui hover:bg-hover',
  'aria-pressed:border-accent aria-pressed:bg-accent-soft',
)

const MODES: PlanStartMode[] = ['known', 'new', 'test']

const b = (chunks: ReactNode) => <b className="font-semibold text-fg">{chunks}</b>
const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>

function useLanguageName(): (code: string) => string {
  const names = new Intl.DisplayNames([useLocale()], { type: 'language' })
  return (code) => names.of(code) ?? code
}

/**
 * The New plan window's What step (prototype C `viewNew`): for a language, the language and the CEFR range from
 * where the learner is to where they want to get; for a topic, the topic and how deep. Both end with the Guru pill.
 */
export function WhatStep(p: {
  state: NewPlanState
  languages: LanguageOptionDTO[] | undefined
  aiReady: boolean
  gurus: GuruDTO[]
  guru: GuruDTO | null
  onChange(patch: Partial<NewPlanState>): void
}) {
  return (
    <>
      {p.state.kind === 'language' ? <LanguageWhat {...p} /> : <TopicWhat {...p} />}
      <GuruPill gurus={p.gurus} guru={p.guru} onPick={(guruId) => p.onChange({ guruId })} />
    </>
  )
}

function LanguageWhat(p: { state: NewPlanState; languages: LanguageOptionDTO[] | undefined; aiReady: boolean; guru: GuruDTO | null; onChange(patch: Partial<NewPlanState>): void }) {
  const t = useTranslations('learning.newPlan.what')
  const name = useLanguageName()
  const rung = useRungText()
  const levelsId = useId()
  const { state } = p
  // Turkish has the bundled course; every other language is written by AI, so it needs AI.
  const body = (l: LanguageOptionDTO) => (l.offline ? (p.aiReady ? t('builtInOrAi') : t('builtIn')) : p.aiReady ? t('byAi') : t('needsAi'))
  return (
    <>
      <div role="group" aria-label={t('language')} className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('language')}</span>
        {p.languages ? (
          <div className="grid grid-cols-2 gap-2 desk:grid-cols-3">
            {p.languages.map((l) => (
              <Choice
                key={l.language}
                pressed={l.language === state.language}
                onClick={() => p.onChange({ language: l.language })}
                title={name(l.language)}
                body={body(l)}
                className="p-3"
              />
            ))}
          </div>
        ) : (
          <div aria-busy="true" className="min-h-36" />
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <span id={levelsId} className="text-sm font-medium">
          {t('levels')}
        </span>
        <div role="group" aria-labelledby={levelsId} className="grid grid-cols-3 gap-2 desk:grid-cols-6">
          {CEFR_LEVELS.map((level) => (
            <button key={level} type="button" aria-pressed={inRange(state, level)} onClick={() => p.onChange(pickLevel(state, level))} className={LEVEL}>
              <bdi className="text-md font-semibold">{level}</bdi>
              <span className="text-center text-xs text-muted">{rung.line(level)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('startLabel')}</span>
        <Tabs<PlanStartMode>
          label={t('startLabel')}
          value={state.mode}
          options={MODES.map((mode) => ({ value: mode, label: t(`start.${mode}`, { level: state.from }) }))}
          onChange={(mode) => p.onChange({ mode })}
        />
        <p className="m-0 text-sm text-muted text-pretty">
          {t.rich('range', { from: state.from, to: state.to, guru: p.guru?.name ?? '', b: (c) => b(<bdi>{c}</bdi>), bdi })}
        </p>
      </div>
    </>
  )
}

function TopicWhat(p: { state: NewPlanState; guru: GuruDTO | null; onChange(patch: Partial<NewPlanState>): void }) {
  const t = useTranslations('learning.newPlan.what')
  const rung = useRungText()
  const depthId = useId()
  const { state } = p
  const through = stagesTo(state.depth)
  return (
    <>
      <Field label={t('topic')} description={t('topicHint')}>
        {(control) => (
          <input
            {...control}
            type="text"
            dir="auto"
            maxLength={TOPIC_MAX}
            value={state.topic}
            onChange={(e) => p.onChange({ topic: e.currentTarget.value })}
            className={TEXT_INPUT}
          />
        )}
      </Field>
      <div className="flex flex-col gap-1.5">
        <span id={depthId} className="text-sm font-medium">
          {t('depth')}
        </span>
        <div role="group" aria-labelledby={depthId} className="grid grid-cols-2 gap-2 desk:grid-cols-4">
          {STAGES.map((stage) => (
            <button key={stage} type="button" aria-pressed={through.includes(stage)} onClick={() => p.onChange({ depth: stage })} className={LEVEL}>
              <b className="text-md font-semibold">{rung.label(stage)}</b>
              <span className="text-center text-xs text-muted text-pretty">{rung.line(stage)}</span>
            </button>
          ))}
        </div>
        <p className="m-0 text-sm text-muted text-pretty">{t.rich('depthLine', { depth: rung.label(state.depth), guru: p.guru?.name ?? '', b, bdi })}</p>
      </div>
    </>
  )
}

/** "with {guru}" (prototype `.pill`): opens the Gurus who can teach this plan, as main checks it with `canTeach`. */
function GuruPill(p: { gurus: GuruDTO[]; guru: GuruDTO | null; onPick(id: string): void }) {
  const t = useTranslations('learning.newPlan.what')
  const [open, setOpen] = useState(false)
  const listId = useId()
  const nameId = useId()
  return (
    <div className="flex flex-col items-start gap-2">
      {p.guru ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className={cn(
            'inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card ps-1.5 pe-2.5 text-sm font-medium text-muted desk:min-h-8',
            'transition-[background-color,color] duration-150 ease-ui hover:bg-hover hover:text-fg',
          )}
        >
          <Avatar face={p.guru.face} color={p.guru.color} size="sm" />
          <span>{t.rich('with', { name: p.guru.name, bdi })}</span>
          <Icon name="caret" className={cn('size-3.5 motion-safe:transition-[rotate] motion-safe:duration-150', open && 'rotate-90 rtl:-rotate-90')} />
        </button>
      ) : (
        <p className="m-0 text-sm text-muted text-pretty">{t('noGurus')}</p>
      )}
      {open && p.guru && (
        <fieldset id={listId} role="radiogroup" aria-labelledby={nameId} className="m-0 flex w-full flex-col gap-2 border-0 p-0">
          <legend id={nameId} className="pb-1 text-sm font-medium">
            {t('gurus')}
          </legend>
          <div className="grid gap-2 desk:grid-cols-2">
            {p.gurus.map((g) => (
              <label key={g.id} className={cn(CHOICE_RADIO, 'items-center p-3')}>
                <input type="radio" name={listId} checked={g.id === p.guru?.id} onChange={() => p.onPick(g.id)} className="sr-only" />
                <Avatar face={g.face} color={g.color} size="md" />
                <span className="flex min-w-0 flex-col">
                  <bdi className="font-medium">{g.name}</bdi>
                  <span className="text-sm text-muted">{g.role}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  )
}
