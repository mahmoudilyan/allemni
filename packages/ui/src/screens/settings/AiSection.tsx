import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AiConnectionInput, type AiMode, type AiStatusDTO } from '@allemni/contract'
import { useId, useState, type FormEvent } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Button, Field, Stack } from '../../primitives'
import { SaveStatus, type SaveState } from './Settings'

export const AI_STATUS_KEY = ['aiStatus'] as const
// The API key first: it is the recommended way. Claude Code runs the learner's own `claude`.
const MODES: readonly AiMode[] = ['api_key', 'claude_code', 'none']
// Same bounds as AiConnectionInput.dailyBudgetUsd in the contract.
const BUDGET = { min: 0.1, max: 50, step: 0.1 } as const

const inputClass =
  'min-h-11 w-full rounded-md border border-input desk:min-h-9 bg-card px-3 text-base text-fg aria-invalid:border-warn'

/**
 * Settings → AI for Gurus, and the first run's AI step. `suggest` preselects a mode while AI is off (the first run
 * opens on the API key form); nothing is saved until the learner acts.
 */
export function AiSection({ suggest }: { suggest?: AiMode } = {}) {
  const api = useApi()
  const status = useQuery({ queryKey: AI_STATUS_KEY, queryFn: () => api.getAiStatus() })
  if (!status.data) return <div aria-busy="true" className="min-h-24" />
  return <AiSettings status={status.data} suggest={suggest} />
}

function useConfigure() {
  const queryClient = useQueryClient()
  const [state, setState] = useState<SaveState>('idle')

  async function run(call: () => Promise<AiStatusDTO>): Promise<boolean> {
    setState('saving')
    try {
      queryClient.setQueryData(AI_STATUS_KEY, await call())
      setState('saved')
      return true
    } catch {
      setState('failed')
      return false
    }
  }

  return { run, state }
}

function AiSettings({ status, suggest }: { status: AiStatusDTO; suggest: AiMode | undefined }) {
  const t = useTranslations('settings.ai')
  const format = useFormatter()
  const api = useApi()
  const { run, state } = useConfigure()
  // Choosing "API key" only reveals the key field; the mode is saved with the key.
  const [chosen, setChosen] = useState<AiMode>(status.mode === 'none' && suggest ? suggest : status.mode)
  const legendId = useId()
  const usd = (n: number) => format.number(n, { style: 'currency', currency: 'USD' })
  const keyStored = status.mode === 'api_key' && status.hasKey
  const budget = status.dailyBudgetUsd
  // An api_key budget can change once a key is stored; main keeps using that key.
  const budgetMode = status.mode === 'api_key' && !status.hasKey ? null : status.mode
  // Claude Code chosen but not found, or not signed in: Allemni never signs in for it, so it says how to.
  // An unreadable key is said once, above the key field, never as "AI is off".
  const keyUnreadable = chosen === 'api_key' && status.issue === 'key_unreadable'
  const claudeSteps = chosen === 'claude_code' && status.mode === 'claude_code' && (status.issue === 'claude_code_missing' || status.state === 'auth_failed')

  function statusText(): string {
    if (claudeSteps) return t(status.issue === 'claude_code_missing' ? 'claudeCode.missing' : 'claudeCode.signedOut')
    if (keyUnreadable) return ''
    return status.issue ? t(`issue.${status.issue}`) : t(`state.${status.state}`)
  }

  async function choose(mode: AiMode) {
    setChosen(mode)
    if (mode === 'api_key') return
    // Claude Code is checked right away: is it installed, and signed in?
    if ((await run(() => api.configureAi({ mode, dailyBudgetUsd: budget }))) && mode === 'claude_code') await run(() => api.testAi())
  }

  async function removeKey() {
    if (await run(() => api.configureAi({ mode: 'none', dailyBudgetUsd: budget }))) setChosen('none')
  }

  return (
    <Stack gap="md">
      <fieldset role="radiogroup" aria-labelledby={legendId} className="flex flex-col gap-2">
        <legend id={legendId} className="pb-1 text-sm font-medium">
          {t('connection')}
        </legend>
        {MODES.map((mode) => (
          <div key={mode} className="flex items-start gap-3 py-1">
            <input
              type="radio"
              id={`${legendId}-${mode}`}
              name="ai-mode"
              value={mode}
              checked={chosen === mode}
              aria-describedby={`${legendId}-${mode}-hint`}
              onChange={() => void choose(mode)}
              className="mt-1 size-4 shrink-0 cursor-pointer accent-accent"
            />
            <div className="flex flex-col">
              <label htmlFor={`${legendId}-${mode}`} className="cursor-pointer font-medium">
                {t(`mode.${mode}`)}
              </label>
              <p id={`${legendId}-${mode}-hint`} className="text-sm text-muted text-pretty">
                {t(`mode.${mode}Hint`)}
              </p>
            </div>
          </div>
        ))}
      </fieldset>

      {keyUnreadable && (
        <p role="alert" className="font-medium text-warn text-pretty">
          {t('issue.key_unreadable')}
        </p>
      )}

      {chosen === 'api_key' &&
        (keyStored ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="font-medium">{t('key.saved')}</p>
            <Button variant="quiet" onClick={() => void removeKey()}>
              {t('key.remove')}
            </Button>
          </div>
        ) : (
          <KeyForm onSave={(apiKey) => run(() => api.configureAi({ mode: 'api_key', apiKey, dailyBudgetUsd: budget }))} />
        ))}

      {claudeSteps && <ClaudeCodeSteps missing={status.issue === 'claude_code_missing'} />}

      <SaveStatus state={state} />

      <Stack gap="sm">
        <p role="status" className="font-medium text-pretty empty:hidden">
          {statusText()}
        </p>
        <p className="text-sm text-muted tabular-nums">
          {t('spend', { spent: usd(status.spentTodayUsd), budget: usd(budget) })}
        </p>
        {status.mode !== 'none' && !claudeSteps && <TestButton />}
      </Stack>

      <BudgetField
        key={budget}
        value={budget}
        onSave={budgetMode && ((dailyBudgetUsd) => run(() => api.configureAi({ mode: budgetMode, dailyBudgetUsd })))}
      />
    </Stack>
  )
}

function KeyForm({ onSave }: { onSave(apiKey: string): Promise<boolean> }) {
  const t = useTranslations('settings.ai')
  const [draft, setDraft] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = AiConnectionInput.safeParse({ mode: 'api_key', apiKey: draft })
    if (!parsed.success || parsed.data.mode !== 'api_key' || !parsed.data.apiKey) return setInvalid(true)
    setInvalid(false)
    setPending(true)
    const saved = await onSave(parsed.data.apiKey)
    setPending(false)
    if (saved) setDraft('')
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
      <Field label={t('key.label')} description={t('key.hint')} error={invalid ? t('key.invalid') : undefined}>
        {(control) => (
          <input
            {...control}
            type="password"
            name="anthropic-api-key"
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
        {t('key.save')}
      </Button>
    </form>
  )
}

/** What to do in Terminal when Claude Code is missing or signed out; "Check again" looks for it and tests it. */
function ClaudeCodeSteps({ missing }: { missing: boolean }) {
  const t = useTranslations('settings.ai.claudeCode')
  const step = 'ps-1 marker:text-muted text-pretty'
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-sunken p-4">
      <ol aria-label={t('steps')} className="flex list-decimal flex-col gap-2 ps-5">
        {missing && (
          <li className={step}>
            {t('install')}
            <code dir="ltr" className="mt-1 block w-fit max-w-full overflow-x-auto rounded-sm bg-card px-2 py-1 font-mono text-sm select-all">
              {t('installCommand')}
            </code>
          </li>
        )}
        <li className={step}>
          {t.rich('signIn', { cmd: (chunks) => <code className="font-mono" dir="ltr">{chunks}</code> })}
        </li>
        <li className={step}>{t('again')}</li>
      </ol>
      <TestButton label={t('checkAgain')} />
    </div>
  )
}

function TestButton({ label }: { label?: string }) {
  const t = useTranslations('settings.ai')
  const api = useApi()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)

  async function test() {
    setPending(true)
    try {
      queryClient.setQueryData(AI_STATUS_KEY, await api.testAi())
    } catch {
      await queryClient.invalidateQueries({ queryKey: AI_STATUS_KEY })
    } finally {
      setPending(false)
    }
  }

  return (
    <Button variant="secondary" pending={pending} onClick={() => void test()} className="self-start">
      {label ?? t('test')}
    </Button>
  )
}

// Without onSave (API key chosen, none saved yet) the budget is saved together with the key.
function BudgetField(p: { value: number; onSave: ((budget: number) => Promise<boolean>) | null }) {
  const t = useTranslations('settings.ai')
  const format = useFormatter()
  const [draft, setDraft] = useState(String(p.value))
  const [invalid, setInvalid] = useState(false)
  const usd = (n: number) => format.number(n, { style: 'currency', currency: 'USD' })

  function commit() {
    const next = Number(draft)
    const inRange = draft.trim() !== '' && next >= BUDGET.min && next <= BUDGET.max
    setInvalid(!inRange)
    if (inRange && next !== p.value) void p.onSave?.(next)
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        commit()
      }}
    >
      <Field
        label={t('budget.label')}
        description={p.onSave ? t('budget.hint') : t('budget.lockedHint')}
        error={invalid ? t('budget.invalid', { min: usd(BUDGET.min), max: usd(BUDGET.max) }) : undefined}
      >
        {(control) => (
          <input
            {...control}
            type="number"
            inputMode="decimal"
            min={BUDGET.min}
            max={BUDGET.max}
            step={BUDGET.step}
            disabled={!p.onSave}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={commit}
            className={`${inputClass} max-w-32 tabular-nums disabled:opacity-60`}
          />
        )}
      </Field>
    </form>
  )
}
