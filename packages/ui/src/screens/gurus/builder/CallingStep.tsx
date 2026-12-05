import { CORRECTION_STYLES, type Locale } from '@allemni/core'
import { useLocale, useTranslations } from 'use-intl'
import { Field, Select, cn } from '../../../primitives'
import { TEXT_INPUT } from '../../learning/NewPlanDialog'
import { MAX_PERSONALITY, MAX_ROLE, PERSONALITY_COUNTER_FROM, speaksKey, speaksOptions, TEACHES, type StepProps } from './draft'

export function useLanguageName(): (code: string) => string {
  const names = new Intl.DisplayNames([useLocale()], { type: 'language' })
  return (code) => names.of(code) ?? code
}

/** "Turkish only", "Turkish, explains in English or Arabic". */
export function useSpeaksLabel(): (language: string, explainsIn: readonly Locale[]) => string {
  const t = useTranslations('gurus.make.calling')
  const or = new Intl.ListFormat(useLocale(), { type: 'disjunction' })
  const name = useLanguageName()
  return (language, explainsIn) =>
    explainsIn.length
      ? t('speaksExplains', { language: name(language), explains: or.format(explainsIn.map(name)) })
      : t('speaksOnly', { language: name(language) })
}

/** Step 2: the Guru's character: role, personality, languages and how it corrects. */
export function CallingStep({ draft, dispatch, error, fieldRef }: StepProps) {
  const t = useTranslations('gurus.make.calling')
  const tc = useTranslations('gurus.correction')
  const name = useLanguageName()
  const speaksLabel = useSpeaksLabel()
  const language = draft.speaks[0] ?? 'tr'
  const languages = TEACHES.includes(language as (typeof TEACHES)[number]) ? [...TEACHES] : [language, ...TEACHES]
  const length = draft.personality.trim().length

  return (
    <>
      <Field label={t('role')} description={t('roleHint')} error={error('role')}>
        {(control) => (
          <input
            {...control}
            ref={fieldRef('role')}
            type="text"
            dir="auto"
            maxLength={MAX_ROLE}
            value={draft.role}
            onChange={(e) => dispatch({ type: 'set', patch: { role: e.currentTarget.value } })}
            className={cn(TEXT_INPUT, 'aria-invalid:border-warn')}
          />
        )}
      </Field>
      <Field label={t('personality')} error={error('personality')}>
        {(control) => (
          <>
            <textarea
              {...control}
              ref={fieldRef('personality')}
              rows={3}
              dir="auto"
              value={draft.personality}
              onChange={(e) => dispatch({ type: 'set', patch: { personality: e.currentTarget.value } })}
              className="min-h-21 w-full resize-y rounded-md border border-input bg-card px-2.5 py-2 text-base text-fg aria-invalid:border-warn"
            />
            {length >= PERSONALITY_COUNTER_FROM && (
              <p aria-live="polite" className={cn('m-0 self-end text-xs tabular-nums', length > MAX_PERSONALITY ? 'font-medium text-warn' : 'text-muted')}>
                {t('counter', { count: length, max: MAX_PERSONALITY })}
              </p>
            )}
          </>
        )}
      </Field>
      <div className="grid gap-4 desk:grid-cols-2">
        <Field label={t('teaches')}>
          {(control) => (
            <Select {...control} value={language} onChange={(e) => dispatch({ type: 'teaches', language: e.target.value })}>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {name(l)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('speaks')}>
          {(control) => (
            <Select
              {...control}
              value={speaksKey(draft)}
              onChange={(e) => {
                const picked = speaksOptions(language).find((o) => o.key === e.target.value)
                if (picked) dispatch({ type: 'set', patch: { explainsIn: picked.explainsIn } })
              }}
            >
              {speaksOptions(language).map((o) => (
                <option key={o.key} value={o.key}>
                  {speaksLabel(language, o.explainsIn)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('corrections')}>
          {(control) => (
            <Select
              {...control}
              value={draft.correction}
              onChange={(e) => {
                const correction = CORRECTION_STYLES.find((c) => c === e.target.value)
                if (correction) dispatch({ type: 'set', patch: { correction } })
              }}
            >
              {CORRECTION_STYLES.map((c) => (
                <option key={c} value={c}>
                  {tc(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </>
  )
}
