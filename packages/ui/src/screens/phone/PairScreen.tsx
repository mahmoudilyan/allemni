import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'use-intl'
import { APP_STATE_KEY } from '../../app/useAppState'
import { Button, Field, Icon, PageHeader, Panel } from '../../primitives'

type PairError = 'invalid' | 'expired' | 'locked' | 'failed'
// `code` and `name` are caught before sending; the rest are the server's answers.
type Problem = 'code' | 'name' | PairError

const CODE = /^\d{6}$/
const inputClass =
  'min-h-11 w-full rounded-md border border-input bg-card px-3 text-base text-fg aria-invalid:border-warn'

// The phone server sets the device cookie on success; the code never goes anywhere else.
async function pairDevice(code: string, name: string): Promise<'ok' | PairError> {
  try {
    const res = await fetch('/pair', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Allemni': '1' },
      body: JSON.stringify({ code, name }),
    })
    if (res.ok) return 'ok'
    if (res.status === 429) return 'locked'
    if (res.status !== 400) return 'failed'
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    return body?.error === 'expired' ? 'expired' : 'invalid'
  } catch {
    return 'failed'
  }
}

function deviceName(userAgent: string, fallback: string): string {
  if (/iPhone/.test(userAgent)) return 'iPhone'
  if (/Android/.test(userAgent)) return 'Android'
  return fallback
}

export function PairScreen() {
  const t = useTranslations('phone.pair')
  const queryClient = useQueryClient()
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('pair') ?? '')
  const [name, setName] = useState(() => deviceName(navigator.userAgent, t('name.default')))
  const [problem, setProblem] = useState<Problem | null>(null)
  const [pending, setPending] = useState(false)
  const codeInput = useRef<HTMLInputElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const digits = code.replace(/\s/g, '')
    const trimmed = name.trim()
    const found: Problem | null = !CODE.test(digits) ? 'code' : trimmed === '' ? 'name' : null
    if (found) return fail(found)
    setProblem(null)
    setPending(true)
    const outcome = await pairDevice(digits, trimmed)
    if (outcome !== 'ok') {
      setPending(false)
      return fail(outcome)
    }
    window.history.replaceState(null, '', window.location.pathname)
    await queryClient.invalidateQueries({ queryKey: APP_STATE_KEY })
  }

  function fail(next: Problem) {
    setProblem(next)
    if (next === 'name') nameInput.current?.focus()
    else if (next !== 'failed') codeInput.current?.focus()
  }

  const codeError =
    problem === 'code'
      ? t('code.invalid')
      : problem === 'invalid' || problem === 'expired' || problem === 'locked'
        ? t(`error.${problem}`)
        : undefined

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-7 desk:pt-6">
      <PageHeader icon={<Icon name="phone" />} title={t('title')} subtitle={t('intro')} />
      <Panel>
        <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 p-5">
          <Field label={t('code.label')} description={t('code.hint')} error={codeError}>
            {(control) => (
              <input
                {...control}
                ref={codeInput}
                name="pairing-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="next"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.currentTarget.value)}
                className={`${inputClass} text-lg tracking-widest tabular-nums`}
              />
            )}
          </Field>
          <Field label={t('name.label')} description={t('name.hint')} error={problem === 'name' ? t('name.required') : undefined}>
            {(control) => (
              <input
                {...control}
                ref={nameInput}
                name="device-name"
                autoComplete="off"
                maxLength={60}
                enterKeyHint="go"
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
                className={inputClass}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" size="lg" pending={pending} className="w-full">
            {t('submit')}
          </Button>
          <p role="alert" className="text-sm font-medium text-warn empty:hidden">
            {problem === 'failed' ? t('error.failed') : ''}
          </p>
        </form>
      </Panel>
    </div>
  )
}
