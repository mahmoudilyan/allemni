import { GURU_COLORS, type GuruColor, type Locale } from '@allemni/core'
import type { GuruDTO } from '@allemni/contract'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { Avatar, Field, Select, cn } from '../../../primitives'
import { TEXT_INPUT } from '../../learning/NewPlanDialog'
import { faceOptions, MAX_NAME, type StepProps } from './draft'

const SWATCH: Record<GuruColor, string> = { a: 'bg-tile-a-ink', b: 'bg-tile-b-ink', c: 'bg-tile-c-ink', d: 'bg-tile-d-ink' }

const FOCUS_WITHIN = 'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent'

/** Step 1: a name and a face, and (when making one) a preset to start from. */
export function WhoStep(p: StepProps & { locale: Locale; presets: GuruDTO[] | null; startId: string; onStartFrom(id: string): void }) {
  const t = useTranslations('gurus.make.who')
  const { draft, dispatch } = p
  const name = useId()
  return (
    <>
      <div className="grid gap-4 desk:grid-cols-2">
        <Field label={t('name')} error={p.error('name')}>
          {(control) => (
            <input
              {...control}
              ref={p.fieldRef('name')}
              type="text"
              dir="auto"
              maxLength={MAX_NAME}
              autoComplete="off"
              value={draft.name}
              onChange={(e) => dispatch({ type: 'name', name: e.currentTarget.value })}
              className={cn(TEXT_INPUT, 'aria-invalid:border-warn')}
            />
          )}
        </Field>
        {p.presets && (
          <Field label={t('startFrom')}>
            {(control) => (
              <Select {...control} value={p.startId} onChange={(e) => p.onStartFrom(e.target.value)}>
                <option value="">{t('blank')}</option>
                {p.presets?.map((g) => (
                  <option key={g.id} value={g.id}>
                    {t('preset', { name: g.name, role: g.role })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </div>
      <div className="flex flex-col items-center gap-3.5">
        <Avatar face={draft.face} color={draft.color} size="xl" />
        <div role="radiogroup" aria-label={t('face')}>
          <div data-faces className="grid grid-cols-6 gap-2 desk:grid-cols-8">
            {faceOptions(draft.name, draft.face, p.locale).map((face) => (
              <label
                key={face}
                className={cn(
                  'grid size-11 cursor-pointer place-items-center rounded-avatar-md border border-border bg-card font-semibold text-fg desk:size-9',
                  'transition-[border-color,box-shadow] duration-150 ease-ui hover:bg-hover',
                  'has-checked:border-accent has-checked:ring-3 has-checked:ring-accent-soft',
                  FOCUS_WITHIN,
                )}
              >
                <input
                  type="radio"
                  name={`${name}-face`}
                  value={face}
                  checked={draft.face === face}
                  onChange={() => dispatch({ type: 'face', face })}
                  className="sr-only"
                />
                {face}
              </label>
            ))}
          </div>
        </div>
        <div role="radiogroup" aria-label={t('color')} className="flex justify-center gap-2">
          {GURU_COLORS.map((color) => (
            <label
              key={color}
              className={cn(
                'grid size-11 cursor-pointer place-items-center rounded-full desk:size-7',
                FOCUS_WITHIN,
              )}
            >
              <input
                type="radio"
                name={`${name}-color`}
                value={color}
                checked={draft.color === color}
                onChange={() => dispatch({ type: 'set', patch: { color } })}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  'size-6 rounded-full border-2 border-card ring-1 ring-input transition-[box-shadow] duration-150 ease-ui peer-checked:ring-2 peer-checked:ring-accent',
                  SWATCH[color],
                )}
              />
              <span className="sr-only">{t(`colors.${color}`)}</span>
            </label>
          ))}
        </div>
      </div>
    </>
  )
}
