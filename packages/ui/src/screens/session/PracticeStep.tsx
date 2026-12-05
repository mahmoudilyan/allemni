import { useQuery } from '@tanstack/react-query'
import type { ExerciseDTO, ExerciseResult, ExerciseResultDTO, NodeRefDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { LocalizedText, TargetText } from '../../i18n/bidi'
import { Button, cn, Field } from '../../primitives'
import { useBlankBoundary } from './blankBoundary'
import { StepHeader } from './StepHeader'

export type PracticeStepProps = {
  nodes: NodeRefDTO[]
  targetLanguage: string
  explanationLocale: Locale
  step: { n: number; total: number }
  onDone(): void
}

export function PracticeStep({ nodes, targetLanguage, explanationLocale, step, onDone }: PracticeStepProps) {
  const t = useTranslations('session.practice')
  const session = useTranslations('session')
  const headingId = useId()
  const api = useApi()
  const nodeIds = nodes.map((n) => n.nodeId)
  // Fetched once per step: a language switch mid-exercise must not swap the exercise under the learner.
  const practice = useQuery({
    queryKey: ['practice', nodeIds],
    queryFn: () => api.getPractice({ nodeIds }),
    staleTime: Infinity,
    gcTime: 0,
  })

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-7">
      <StepHeader id={headingId} eyebrow={session('stepOf', step)} title={t('title')}>
        <ul aria-label={t('topics')} className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
          {nodes.map((node) => (
            <li key={node.nodeId}>
              <LocalizedText value={node.title} locale={explanationLocale} />
            </li>
          ))}
        </ul>
      </StepHeader>

      {practice.isError ? (
        <LoadError pending={practice.isFetching} onRetry={() => void practice.refetch()} onSkip={onDone} />
      ) : !practice.data ? (
        <div aria-busy="true" className="min-h-48" />
      ) : practice.data.exercises.length === 0 ? (
        <div className="flex flex-col items-start gap-6">
          <p className="text-muted text-pretty">{t('none')}</p>
          <Button variant="primary" size="lg" onClick={onDone}>
            {t('finish')}
          </Button>
        </div>
      ) : (
        <Exercises exercises={practice.data.exercises} targetLanguage={targetLanguage} explanationLocale={explanationLocale} onDone={onDone} />
      )}
    </section>
  )
}

function LoadError(p: { pending: boolean; onRetry(): void; onSkip(): void }) {
  const t = useTranslations('session.practice')
  const common = useTranslations('common')
  return (
    <div role="alert" className="flex flex-col items-start gap-4">
      <p className="max-w-prose text-pretty">{t('loadError')}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" pending={p.pending} onClick={p.onRetry}>
          {common('action.retry')}
        </Button>
        <Button variant="secondary" onClick={p.onSkip}>
          {t('skip')}
        </Button>
      </div>
    </div>
  )
}

function Exercises(p: { exercises: ExerciseDTO[]; targetLanguage: string; explanationLocale: Locale; onDone(): void }) {
  const boundary = useBlankBoundary()
  const [index, setIndex] = useState(0)
  const exercise = p.exercises[index]
  if (!exercise) return null

  // Advances to a fixed position, so a doubled "Next" still moves one exercise. A due blank break runs first.
  function advanceFrom(position: number) {
    if (position + 1 < p.exercises.length) boundary(() => setIndex(position + 1))
    else p.onDone()
  }

  return (
    <ExerciseCard
      key={exercise.id}
      exercise={exercise}
      position={index}
      total={p.exercises.length}
      targetLanguage={p.targetLanguage}
      explanationLocale={p.explanationLocale}
      onNext={() => advanceFrom(index)}
    />
  )
}

type Phase = { name: 'answering'; failed: boolean } | { name: 'checking' } | { name: 'checked'; answer: string; outcome: ExerciseResultDTO }

type CardProps = {
  exercise: ExerciseDTO
  position: number
  total: number
  targetLanguage: string
  explanationLocale: Locale
  onNext(): void
}

function ExerciseCard(p: CardProps) {
  const t = useTranslations('session.practice')
  const api = useApi()
  const errorId = useId()
  const [phase, setPhase] = useState<Phase>({ name: 'answering', failed: false })
  const [emptyError, setEmptyError] = useState(false)
  // One submissionId per shown exercise, so a retry after a network error is idempotent in main.
  const [submissionId] = useState(() => crypto.randomUUID())
  const inFlight = useRef(false)
  const root = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const checked = phase.name === 'checked'

  useEffect(() => {
    if (p.position > 0) (field.current ?? root.current)?.focus()
  }, [p.position])

  async function check(answer: string) {
    if (inFlight.current || checked) return
    if (answer.trim() === '') {
      setEmptyError(true)
      field.current?.focus()
      return
    }
    inFlight.current = true
    setEmptyError(false)
    setPhase({ name: 'checking' })
    try {
      const outcome = await api.submitExercise({ submissionId, exerciseId: p.exercise.id, nodeId: p.exercise.nodeId, answer })
      setPhase({ name: 'checked', answer, outcome })
    } catch {
      setPhase({ name: 'answering', failed: true })
    } finally {
      inFlight.current = false
    }
  }

  const input: AnswerInputProps = {
    targetLanguage: p.targetLanguage,
    explanationLocale: p.explanationLocale,
    locked: phase.name !== 'answering',
    pending: phase.name === 'checking',
    chosen: checked ? phase.answer : null,
    errorId: emptyError ? errorId : undefined,
    field,
    onCheck: (answer) => void check(answer),
  }

  return (
    <article ref={root} tabIndex={-1} className="flex flex-col gap-6 focus:outline-none">
      <p className="text-sm text-muted tabular-nums">{t('exerciseOf', { n: p.position + 1, total: p.total })}</p>

      <AnswerInput exercise={p.exercise} {...input} />

      <div className="flex flex-col gap-2">
        {emptyError && (
          <p id={errorId} className="text-sm font-medium text-warn">
            {t('emptyAnswer')}
          </p>
        )}
        <div role="alert">
          {phase.name === 'answering' && phase.failed && <p className="text-sm font-medium text-warn">{t('saveError')}</p>}
        </div>
      </div>

      <div role="status">
        {checked && <Verdict exercise={p.exercise} outcome={phase.outcome} targetLanguage={p.targetLanguage} />}
      </div>

      {checked && (
        // Focus lands on Next, so Enter moves on while the status region reads the verdict.
        <Button autoFocus variant="primary" size="lg" className="self-start" onClick={p.onNext}>
          {p.position + 1 < p.total ? t('next') : t('finish')}
        </Button>
      )}
    </article>
  )
}

type AnswerInputProps = {
  targetLanguage: string
  explanationLocale: Locale
  /** True once the answer is sent; the input keeps showing it but no longer changes. */
  locked: boolean
  pending: boolean
  /** The submitted answer, once checked. */
  chosen: string | null
  errorId: string | undefined
  field: RefObject<(HTMLInputElement & HTMLTextAreaElement) | null>
  onCheck(answer: string): void
}

function AnswerInput({ exercise, ...p }: { exercise: ExerciseDTO } & AnswerInputProps) {
  switch (exercise.kind) {
    case 'choose':
      return <Choose exercise={exercise} {...p} />
    case 'cloze':
      return <Cloze exercise={exercise} {...p} />
    case 'translate':
      return <Translate exercise={exercise} {...p} />
    case 'reorder':
      return <Reorder exercise={exercise} {...p} />
  }
}

const BLANK = /_{4,}/u

function Cloze({ exercise, ...p }: { exercise: Extract<ExerciseDTO, { kind: 'cloze' }> } & AnswerInputProps) {
  const t = useTranslations('session.practice')
  const [draft, setDraft] = useState('')
  const [before = '', after = ''] = exercise.prompt.split(BLANK)
  return (
    <AnswerForm instruction={t('cloze.instruction')} {...p} onSubmit={() => p.onCheck(draft)}>
      <p lang={p.targetLanguage} dir="auto" className="text-2xl leading-loose text-pretty break-words">
        {before}
        <input
          ref={p.field}
          type="text"
          lang={p.targetLanguage}
          // The target language is Turkish so far; its answer field stays LTR inside an Arabic page.
          dir="ltr"
          aria-label={t('cloze.label')}
          aria-describedby={p.errorId}
          aria-invalid={p.errorId ? true : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={200}
          readOnly={p.locked}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="mx-1 min-w-24 rounded-md border border-input bg-card px-2 text-2xl text-fg field-sizing-content aria-invalid:border-warn"
        />
        {after}
      </p>
      <p className="text-muted">
        <LocalizedText value={exercise.hint} locale={p.explanationLocale} />
      </p>
    </AnswerForm>
  )
}

function Translate({ exercise, ...p }: { exercise: Extract<ExerciseDTO, { kind: 'translate' }> } & AnswerInputProps) {
  const t = useTranslations('session.practice')
  const uiLocale = useLocale()
  const [draft, setDraft] = useState('')
  return (
    <AnswerForm instruction={t('translate.instruction', { language: languageName(uiLocale, p.targetLanguage) })} {...p} onSubmit={() => p.onCheck(draft)}>
      <div className="text-2xl font-medium text-pretty break-words">
        <LocalizedText block value={exercise.prompt} locale={p.explanationLocale} />
      </div>
      <Field label={t('translate.label')}>
        {(control) => (
          <textarea
            {...control}
            aria-describedby={p.errorId}
            aria-invalid={p.errorId ? true : undefined}
            ref={p.field}
            lang={p.targetLanguage}
            dir="ltr"
            rows={3}
            autoCapitalize="off"
            spellCheck={false}
            maxLength={200}
            readOnly={p.locked}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter checks, Shift+Enter breaks the line; an IME composition keeps its own Enter.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                p.onCheck(draft)
              }
            }}
            className="w-full max-w-prose rounded-md border border-input bg-card px-3 py-2 text-base text-fg aria-invalid:border-warn"
          />
        )}
      </Field>
    </AnswerForm>
  )
}

function Reorder({ exercise, ...p }: { exercise: Extract<ExerciseDTO, { kind: 'reorder' }> } & AnswerInputProps) {
  const t = useTranslations('session.practice')
  // Indices into tokens, so a repeated word stays two separate tiles.
  const [picked, setPicked] = useState<number[]>([])
  const answer = picked.map((i) => exercise.tokens[i]).join(' ')
  const tile = 'min-h-11 px-3 text-lg'

  return (
    <AnswerForm instruction={t('reorder.instruction')} {...p} onSubmit={() => p.onCheck(answer)}>
      <div
        role="group"
        aria-label={t('reorder.answer')}
        aria-describedby={p.errorId}
        className="flex min-h-16 flex-wrap items-center gap-2 border-b border-border pb-3"
      >
        {picked.length === 0 && <p className="text-muted">{t('reorder.hint')}</p>}
        {picked.length > 0 && (
          // The built sentence is target-language text, so it reads left to right inside an Arabic page.
          <div dir="ltr" className="flex flex-wrap gap-2">
            {picked.map((i) => (
              <Button
                key={i}
                variant="secondary"
                lang={p.targetLanguage}
                disabled={p.locked}
                className={cn(tile, 'disabled:opacity-100')}
                onClick={() => setPicked(picked.filter((j) => j !== i))}
              >
                {exercise.tokens[i]}
              </Button>
            ))}
          </div>
        )}
      </div>
      <div role="group" aria-label={t('reorder.words')} className="flex flex-wrap gap-2">
        {exercise.tokens.map((token, i) =>
          picked.includes(i) ? (
            // Holds the tile's place so the remaining words don't shift under the pointer.
            <span key={i} aria-hidden="true" className={cn(tile, 'inline-flex items-center rounded-md border border-dashed border-border')}>
              <span className="invisible">{token}</span>
            </span>
          ) : (
            <Button key={i} variant="secondary" lang={p.targetLanguage} disabled={p.locked} className={tile} onClick={() => setPicked([...picked, i])}>
              {token}
            </Button>
          ),
        )}
      </div>
      {picked.length > 0 && !p.locked && (
        <Button variant="ghost" className="self-start" onClick={() => setPicked([])}>
          {t('reorder.clear')}
        </Button>
      )}
    </AnswerForm>
  )
}

function Choose({ exercise, ...p }: { exercise: Extract<ExerciseDTO, { kind: 'choose' }> } & AnswerInputProps) {
  const t = useTranslations('session.practice')

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (p.locked || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const option = exercise.options[shortcutDigit(event) - 1]
    if (option === undefined) return
    event.preventDefault()
    p.onCheck(option)
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-accent">{t('choose.instruction')}</p>
        <div className="text-2xl font-semibold text-balance break-words">
          <TargetText block text={exercise.prompt} lang={p.targetLanguage} />
        </div>
      </div>
      {/* Options carry no lang: fallback options are glosses, generated ones may be target text. */}
      <div className="grid gap-3 sm:grid-cols-2">
        {exercise.options.map((option, i) => (
          <Button
            key={i}
            variant="secondary"
            size="lg"
            dir="auto"
            aria-keyshortcuts={String(i + 1)}
            disabled={p.locked}
            aria-busy={p.pending || undefined}
            className={cn('justify-start text-start whitespace-normal', p.chosen === option && 'border-accent disabled:opacity-100')}
            onClick={() => p.onCheck(option)}
          >
            <Key>{i + 1}</Key>
            <span className="min-w-0 break-words">{option}</span>
          </Button>
        ))}
      </div>
    </div>
  )
}

/** Shared frame for the typed kinds: instruction, the input, and one Check button. */
function AnswerForm(p: { instruction: string; pending: boolean; locked: boolean; onSubmit(): void; children: ReactNode }) {
  const t = useTranslations('session.practice')
  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        p.onSubmit()
      }}
    >
      <p className="text-sm font-medium text-accent">{p.instruction}</p>
      {p.children}
      {(!p.locked || p.pending) && (
        <Button type="submit" variant="primary" size="lg" pending={p.pending} className="self-start">
          {t('check')}
        </Button>
      )}
    </form>
  )
}

// Incorrect is amber like every "not yet" in the app; red stays reserved for destructive actions.
const TONE: Record<ExerciseResult, string> = {
  correct: 'text-lg font-semibold text-ok',
  partial: 'text-lg font-semibold text-warn',
  incorrect: 'text-lg font-semibold text-warn',
  ungraded: 'font-medium text-muted text-pretty',
}

function Verdict(p: { exercise: ExerciseDTO; outcome: ExerciseResultDTO; targetLanguage: string }) {
  const t = useTranslations('session.practice')
  const { result, feedback, correctAnswer } = p.outcome
  return (
    <div className="flex flex-col gap-3">
      <p className={TONE[result]}>{t(`result.${result}`)}</p>
      {feedback && (
        <p lang={feedback.lang} dir="auto" className="max-w-prose text-pretty">
          {feedback.text}
        </p>
      )}
      {result !== 'correct' && correctAnswer !== '' && (
        <dl className="flex flex-col gap-1">
          <dt className="text-sm text-muted">{t('correctAnswer')}</dt>
          <dd lang={p.exercise.kind === 'choose' ? undefined : p.targetLanguage} dir="auto" className="text-lg font-medium break-words">
            {correctAnswer}
          </dd>
        </dl>
      )}
    </div>
  )
}

// A visible shortcut hint; aria-keyshortcuts on the button carries it to assistive technology.
function Key({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden="true" className="rounded-sm border border-current/40 px-1.5 font-sans text-sm font-medium tabular-nums">
      {children}
    </kbd>
  )
}

function languageName(uiLocale: string, code: string): string {
  return new Intl.DisplayNames([uiLocale], { type: 'language' }).of(code) ?? code
}

// The physical key, so 1–4 still work on a layout that types other digits, such as Arabic's ١–٤.
function shortcutDigit(event: KeyboardEvent): number {
  const physical = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
  return Number(physical ?? event.key)
}
