import { SKILLS, type Locale, type SkillId } from '@allemni/core'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { Chip, Choice, CHOICE_RADIO, ChoiceTile, Icon, cn, type IconName, type TileTone } from '../../../primitives'
import { MAX_HELPERS, type StepProps } from './draft'

// Each skill's tile, as prototype C draws the CEFR method, role-play and pronunciation.
const LOOK: Partial<Record<SkillId, { icon: IconName; tone: TileTone }>> = {
  'cefr-method': { icon: 'spark', tone: 'a' },
  'project-method': { icon: 'target', tone: 'b' },
  'paper-method': { icon: 'read', tone: 'c' },
  'worked-examples-method': { icon: 'check', tone: 'd' },
  'role-play': { icon: 'chat', tone: 'd' },
  pronunciation: { icon: 'mic', tone: 'c' },
  placement: { icon: 'flag', tone: 'b' },
}
const look = (id: SkillId) => LOOK[id] ?? { icon: 'spark' as const, tone: 'a' as const }

const METHODS = SKILLS.filter((s) => s.kind === 'method')
const HELPERS = SKILLS.filter((s) => s.kind === 'helper')

/** Step 3: one method skill (how sessions are built), then helpers, from the built-in catalogue. */
export function CraftStep({ draft, dispatch, error, fieldRef, locale }: StepProps & { locale: Locale }) {
  const t = useTranslations('gurus.make.craft')
  const ids = useId()
  const skillName = (id: SkillId) => SKILLS.find((s) => s.id === id)?.name[locale] ?? id
  const method = draft.skills.find((s) => s.kind === 'method')?.id
  const helpers = draft.skills.filter((s) => s.kind === 'helper').map((s) => s.id)
  const full = helpers.length >= MAX_HELPERS
  const methodError = error('skills')

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span id={`${ids}-skills`} className="text-sm font-medium">
          {t('skills')}
        </span>
        <div
          role="group"
          aria-labelledby={`${ids}-skills`}
          className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input p-2"
        >
          {draft.skills.length === 0 && <span className="text-sm text-muted">{t('noSkills')}</span>}
          {draft.skills.map((s) => (
            <Chip key={s.id} tone="accent">
              {skillName(s.id)}
              <button
                type="button"
                aria-label={t('remove', { name: skillName(s.id) })}
                onClick={() => dispatch({ type: 'removeSkill', id: s.id })}
                className="-me-1 grid size-4 place-items-center rounded-full hover:bg-accent-soft"
              >
                <Icon name="close" className="size-3" />
              </button>
            </Chip>
          ))}
        </div>
      </div>

      <fieldset role="radiogroup" aria-labelledby={`${ids}-method`} aria-describedby={methodError ? `${ids}-error` : undefined} className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend id={`${ids}-method`} className="pb-2 text-sm font-medium">
          {t('method')}
        </legend>
        <div className="grid gap-2.5 desk:grid-cols-2">
          {METHODS.map((skill, i) => {
            return (
              <label key={skill.id} className={CHOICE_RADIO}>
                <input
                  ref={i === 0 ? fieldRef('skills') : undefined}
                  type="radio"
                  name={`${ids}-method`}
                  value={skill.id}
                  checked={method === skill.id}
                  onChange={() => dispatch({ type: 'method', id: skill.id })}
                  className="sr-only"
                />
                <ChoiceTile {...look(skill.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{skill.name[locale]}</span>
                  <span className="block text-sm text-muted">{skill.line[locale]}</span>
                </span>
              </label>
            )
          })}
        </div>
        {methodError && (
          <p id={`${ids}-error`} className="m-0 text-sm font-medium text-warn">
            {methodError}
          </p>
        )}
      </fieldset>

      <div role="group" aria-labelledby={`${ids}-helpers`} className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <span id={`${ids}-helpers`} className="text-sm font-medium">
            {t('helpers')}
          </span>
          <span className="text-sm text-muted">{t('helpersHint', { max: MAX_HELPERS })}</span>
        </div>
        <div className="grid gap-2.5 desk:grid-cols-2">
          {HELPERS.map((skill) => {
            const on = helpers.includes(skill.id)
            return (
              <Choice
                key={skill.id}
                pressed={on}
                disabled={!skill.active || (full && !on)}
                onClick={() => dispatch({ type: 'helper', id: skill.id })}
                {...look(skill.id)}
                title={skill.name[locale]}
                body={skill.line[locale]}
              />
            )
          })}
          <Choice pressed={false} disabled icon="plus" tone="b" title={t('custom')} body={t('customLine')} className={cn('border-dashed')} />
        </div>
      </div>
    </>
  )
}
