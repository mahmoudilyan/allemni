import type { PlacementItemDTO, PlacementStepDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useAppState, useLocaleControl } from '../../app/useAppState'
import { Button, Card, Field, Stack, cn } from '../../primitives'

type Answers = Record<string, string>
type LevelStep = Extract<PlacementStepDTO, { kind: 'level' }>
type DoneStep = Extract<PlacementStepDTO, { kind: 'done' }>

// `answers` is set once a level is fully answered, so a failed save retries the same answers.
type Phase = { kind: 'intro' } | { kind: 'level'; step: LevelStep; answers: Answers | null } | { kind: 'done'; step: DoneStep }

function phaseOf(step: PlacementStepDTO): Phase {
  return step.kind === 'done' ? { kind: 'done', step } : { kind: 'level', step, answers: null }
}

const ANSWER_MAX = 200

export function Placement({
  onSkip,
  onDone,
  beforeStart,
  pending = false,
}: {
  onSkip(): void
  onDone(): void
  beforeStart?(): Promise<void>
  pending?: boolean
}) {
  const t = useTranslations('onboarding')
  const common = useTranslations('common')
  const api = useApi()
  const [phase, setPhase] = useState<Phase>({ kind: 'intro' })
  const [request, setRequest] = useState<'idle' | 'pending' | 'loadError' | 'saveError'>('idle')
  const inFlight = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (phase.kind === 'done') heading.current?.focus()
  }, [phase.kind])

  async function run(call: () => Promise<PlacementStepDTO>, failure: 'loadError' | 'saveError') {
    if (inFlight.current) return
    inFlight.current = true
    setRequest('pending')
    try {
      setPhase(phaseOf(await call()))
      setRequest('idle')
    } catch {
      setRequest(failure)
    } finally {
      inFlight.current = false
    }
  }

  function start() {
    void run(async () => {
      await beforeStart?.()
      return api.startPlacement()
    }, 'loadError')
  }

  function submitLevel(step: LevelStep, answers: Answers) {
    setPhase({ kind: 'level', step, answers })
    void run(() => api.answerPlacement({ placementId: step.placementId, answers }), 'saveError')
  }

  function retry() {
    if (phase.kind === 'level' && phase.answers) submitLevel(phase.step, phase.answers)
    else start()
  }

  const busy = request === 'pending'
  const failed = request === 'loadError' || request === 'saveError'
  const title = phase.kind === 'intro' ? t('placement.title') : phase.kind === 'level' ? t('placement.checkTitle') : t('placement.result.title')

  return (
    <Stack gap="lg" className="items-start">
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold text-balance focus:outline-none">
        {title}
      </h1>

      {phase.kind === 'intro' && <p className="max-w-prose text-ink-muted text-pretty">{t('placement.body')}</p>}

      {phase.kind === 'level' && (
        <CheckItems
          key={`${phase.step.placementId}:${phase.step.level}`}
          items={phase.step.items}
          pending={busy}
          progress={(current, total) => t('placement.progress', { level: phase.step.level, current, total })}
          onComplete={(answers) => submitLevel(phase.step, answers)}
        />
      )}

      {phase.kind === 'done' && <PlacementResult step={phase.step} />}

      <div role="alert">
        {failed && <p className="text-sm font-medium text-warning text-pretty">{t(`placement.${request}`)}</p>}
      </div>

      <Stack direction="inline" gap="md">
        {failed && (
          <Button variant="primary" onClick={retry}>
            {common('action.retry')}
          </Button>
        )}
        {phase.kind === 'intro' && !failed && (
          <Button variant="primary" size="lg" pending={busy} disabled={pending} onClick={start}>
            {t('placement.take')}
          </Button>
        )}
        {phase.kind === 'done' ? (
          <Button variant="primary" size="lg" pending={pending} onClick={onDone}>
            {t('action.continue')}
          </Button>
        ) : (
          <Button variant="secondary" size={phase.kind === 'intro' ? 'lg' : 'md'} pending={pending} onClick={onSkip}>
            {t('placement.start')}
          </Button>
        )}
      </Stack>
    </Stack>
  )
}

// Worded as "to review": assumed topics are not proven, they come back in reviews.
function PlacementResult({ step }: { step: DoneStep }) {
  const t = useTranslations('onboarding')
  const where =
    step.assumedCount === 0
      ? t('placement.result.beginning')
      : step.stoppedAt
        ? t('placement.result.level', { level: step.stoppedAt })
        : t('placement.result.goalReached')
  return (
    <Stack gap="sm" className="max-w-prose">
      <p className="text-lg font-medium text-pretty">{where}</p>
      {step.assumedCount > 0 && <p className="text-ink-muted text-pretty">{t('placement.result.review', { count: step.assumedCount })}</p>}
    </Stack>
  )
}

export type CheckItemsProps = {
  items: PlacementItemDTO[]
  pending: boolean
  progress(current: number, total: number): string
  /** Called once, with every item answered; an empty string means "I don't know". */
  onComplete(answers: Answers): void
}

/** One item per screen. Shared by the placement check and the roadmap's quick check. */
export function CheckItems({ items, pending, progress, onComplete }: CheckItemsProps) {
  const appState = useAppState().data
  const { locale } = useLocaleControl()
  const targetLanguage = appState?.subject.targetLanguage ?? 'und'
  const glossLocale = appState?.user?.explanationLocale ?? locale
  const languageName = new Intl.DisplayNames([locale], { type: 'language' }).of(targetLanguage) ?? appState?.subject.subject ?? ''

  const [position, setPosition] = useState(0)
  const answers = useRef<Answers>({})
  const completed = useRef(false)
  const item = items[position]
  if (!item) return null

  // Answers a fixed position, so a second press on the same item never answers the next one.
  function answer(at: number, value: string) {
    const current = items[at]
    if (!current || at !== position || completed.current) return
    answers.current = { ...answers.current, [current.id]: value }
    if (at + 1 < items.length) return setPosition(at + 1)
    completed.current = true
    onComplete(answers.current)
  }

  const shared = { pending, targetLanguage, glossLocale, onAnswer: (value: string) => answer(position, value) }
  return (
    <Stack gap="md" className="w-full max-w-xl">
      <p className="text-sm text-ink-muted tabular-nums">{progress(position + 1, items.length)}</p>
      {item.mode === 'recognize' ? (
        <RecognizeItem key={item.id} item={item} {...shared} />
      ) : (
        <ProduceItem key={item.id} item={item} languageName={languageName} {...shared} />
      )}
    </Stack>
  )
}

type ItemProps = {
  item: PlacementItemDTO
  pending: boolean
  targetLanguage: string
  glossLocale: Locale
  onAnswer(value: string): void
}

function RecognizeItem({ item, pending, targetLanguage, glossLocale, onAnswer }: ItemProps) {
  const t = useTranslations('onboarding')
  const instructionId = useId()
  const root = useRef<HTMLElement>(null)
  const options = item.options ?? []

  useEffect(() => {
    root.current?.focus()
  }, [])

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (pending || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const option = options[shortcutDigit(event) - 1]
    if (option === undefined) return
    event.preventDefault()
    onAnswer(option)
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  return (
    <section ref={root} tabIndex={-1} aria-labelledby={instructionId} className="flex flex-col gap-4 focus:outline-none">
      <p id={instructionId} className="font-medium">
        {t('placement.item.recognize')}
      </p>
      <Card className="flex min-h-32 items-center justify-center text-center">
        <p lang={targetLanguage} dir="ltr" className="text-2xl font-semibold text-balance break-words">
          {item.prompt}
        </p>
      </Card>
      <div role="group" aria-label={t('placement.item.options')} className="grid gap-3 sm:grid-cols-2">
        {options.map((option, index) => (
          <button
            key={option}
            type="button"
            disabled={pending}
            aria-keyshortcuts={String(index + 1)}
            onClick={() => onAnswer(option)}
            className={cn(
              'flex min-h-12 items-center justify-between gap-3 rounded-md border border-border bg-surface-raised px-4 py-2 text-start text-ink',
              'transition-[scale,background-color] duration-150 ease-out hover:bg-surface-sunken motion-safe:enabled:active:scale-96',
              'disabled:cursor-not-allowed disabled:opacity-60',
            )}
          >
            <span lang={glossLocale} dir="auto" className="min-w-0 text-pretty break-words">
              {option}
            </span>
            <Key>{index + 1}</Key>
          </button>
        ))}
      </div>
      <Button variant="quiet" disabled={pending} onClick={() => onAnswer('')} className="self-start">
        {t('placement.item.dontKnow')}
      </Button>
    </section>
  )
}

function ProduceItem({ item, pending, targetLanguage, glossLocale, languageName, onAnswer }: ItemProps & { languageName: string }) {
  const t = useTranslations('onboarding')
  const instructionId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [empty, setEmpty] = useState(false)

  useEffect(() => {
    input.current?.focus()
  }, [])

  function submit() {
    if (pending) return
    const value = text.trim().slice(0, ANSWER_MAX)
    if (!value) return setEmpty(true)
    onAnswer(value)
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    // Enter answers here; it must not also submit an enclosing form.
    event.preventDefault()
    if (!event.repeat) submit()
  }

  return (
    <section aria-labelledby={instructionId} className="flex flex-col gap-4">
      <p id={instructionId} className="font-medium">
        {t('placement.item.produce', { language: languageName })}
      </p>
      <Card className="flex min-h-32 items-center justify-center text-center">
        <p lang={glossLocale} dir="auto" className="text-2xl font-semibold text-balance break-words">
          {item.prompt}
        </p>
      </Card>
      <Field label={t('placement.item.answer', { language: languageName })} error={empty ? t('placement.item.empty') : undefined}>
        {(control) => (
          <input
            ref={input}
            {...control}
            type="text"
            lang={targetLanguage}
            dir="ltr"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={ANSWER_MAX}
            readOnly={pending}
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setEmpty(false)
            }}
            onKeyDown={onKeyDown}
            name="answer"
            className="min-h-12 w-full rounded-md border border-border bg-surface-raised px-3 text-lg text-ink aria-invalid:border-warning"
          />
        )}
      </Field>
      <Stack direction="inline" gap="md">
        <Button variant="primary" pending={pending} onClick={submit}>
          {t('action.continue')}
        </Button>
        <Button variant="quiet" disabled={pending} onClick={() => onAnswer('')}>
          {t('placement.item.dontKnow')}
        </Button>
      </Stack>
    </section>
  )
}

// A visible shortcut hint; aria-keyshortcuts on the button carries it to assistive technology.
function Key({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden="true" className="shrink-0 rounded-sm border border-current/40 px-1.5 font-sans text-sm font-medium tabular-nums">
      {children}
    </kbd>
  )
}

// The physical key, so 1–4 still work on a layout that types other digits, such as Arabic's ١–٤.
function shortcutDigit(event: KeyboardEvent): number {
  const physical = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
  return Number(physical ?? event.key)
}
