import { useQuery } from '@tanstack/react-query'
import type { NodeRefDTO, TaskCheckDTO, TaskReportResultDTO } from '@allemni/contract'
import type { Locale, Localized } from '@allemni/core'
import { useId, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { MicButton } from '../../audio/MicButton'
import { appendTranscript } from '../../audio/useSpeechInput'
import { LocalizedText } from '../../i18n/bidi'
import { Button, Field } from '../../primitives'
import { StepHeader } from './StepHeader'

export type TaskStepProps = {
  node: NodeRefDTO
  task: Localized | null
  targetLanguage: string
  explanationLocale: Locale
  step: { n: number; total: number }
  onDone(): void
}

export function TaskStep({ node, task, targetLanguage, explanationLocale, step, onDone }: TaskStepProps) {
  const t = useTranslations('session.task')
  const session = useTranslations('session')
  const common = useTranslations('common')
  const headingId = useId()
  const api = useApi()
  // One check per shown step: its questions must not change under the learner on a language switch.
  const [entry] = useState(() => crypto.randomUUID())
  const check = useQuery({
    queryKey: ['taskCheck', entry],
    queryFn: () => api.startTaskCheck({ nodeId: node.nodeId }),
    staleTime: Infinity,
    gcTime: 0,
  })

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-7">
      <StepHeader id={headingId} eyebrow={session('stepOf', step)} title={t('title')}>
        <p className="text-muted">
          <LocalizedText value={node.title} locale={explanationLocale} />
        </p>
      </StepHeader>

      {check.isError ? (
        <div role="alert" className="flex flex-col items-start gap-4">
          <p className="max-w-prose text-pretty">{t('loadError')}</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" pending={check.isFetching} onClick={() => void check.refetch()}>
              {common('action.retry')}
            </Button>
            <Button variant="secondary" onClick={onDone}>
              {t('skip')}
            </Button>
          </div>
        </div>
      ) : !check.data ? (
        <div aria-busy="true" className="min-h-48" />
      ) : (
        <Report check={check.data} task={check.data.task ?? task} targetLanguage={targetLanguage} explanationLocale={explanationLocale} onDone={onDone} />
      )}
    </section>
  )
}

type Phase = { name: 'editing'; failed: boolean } | { name: 'saving' } | { name: 'saved'; outcome: TaskReportResultDTO; answered: boolean }

function Report(p: { check: TaskCheckDTO; task: Localized | null; targetLanguage: string; explanationLocale: Locale; onDone(): void }) {
  const t = useTranslations('session.task')
  const api = useApi()
  const [report, setReport] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [phase, setPhase] = useState<Phase>({ name: 'editing', failed: false })
  // One submissionId per shown task, so a retry after a network error is idempotent in main.
  const [submissionId] = useState(() => crypto.randomUUID())
  const inFlight = useRef(false)
  const reportField = useRef<HTMLTextAreaElement>(null)
  const { questions } = p.check
  const locked = phase.name !== 'editing'

  async function submit() {
    if (inFlight.current || phase.name === 'saved') return
    inFlight.current = true
    setPhase({ name: 'saving' })
    const given = Object.fromEntries(
      questions.flatMap((q) => {
        const answer = answers[q.id]?.trim() ?? ''
        return answer === '' ? [] : [[q.id, answer]]
      }),
    )
    try {
      const outcome = await api.submitTaskReport({ submissionId, checkId: p.check.checkId, report, answers: given })
      setPhase({ name: 'saved', outcome, answered: Object.keys(given).length > 0 })
    } catch {
      setPhase({ name: 'editing', failed: true })
    } finally {
      inFlight.current = false
    }
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-3">
        <div className="max-w-prose text-xl font-medium text-pretty">
          {p.task ? <LocalizedText block value={p.task} locale={p.explanationLocale} /> : <p>{t('noTask')}</p>}
        </div>
        <p className="max-w-prose text-muted text-pretty">{questions.length > 0 ? t('proofWithQuestions') : t('proof')}</p>
      </div>

      <div className="flex flex-col gap-3">
        <Field label={t('report')} description={t('reportHint')}>
          {(control) => (
            <textarea
              {...control}
              ref={reportField}
              dir="auto"
              rows={3}
              maxLength={1000}
              readOnly={locked}
              value={report}
              onChange={(e) => setReport(e.target.value)}
              className="w-full max-w-prose rounded-md border border-input bg-card px-3 py-2 text-base text-fg"
            />
          )}
        </Field>
        {!locked && (
          <MicButton
            lang={p.targetLanguage}
            onText={(text) => {
              setReport((current) => appendTranscript(current, text).slice(0, 1000))
              reportField.current?.focus()
            }}
          />
        )}
      </div>

      {questions.length > 0 && (
        <fieldset className="flex flex-col gap-5">
          <legend className="mb-3 text-base font-semibold">{t('questions')}</legend>
          {questions.map((q) => (
            <Field
              key={q.id}
              label={
                <span lang={p.targetLanguage} dir="auto">
                  {q.question}
                </span>
              }
              description={
                <span lang={p.explanationLocale} dir="auto">
                  {q.gloss}
                </span>
              }
            >
              {(control) => (
                <input
                  {...control}
                  type="text"
                  lang={p.targetLanguage}
                  // The target language is Turkish so far; its answer field stays LTR inside an Arabic page.
                  dir="ltr"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  maxLength={200}
                  readOnly={locked}
                  value={answers[q.id] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  className="w-full max-w-prose rounded-md border border-input bg-card px-3 py-2 text-base text-fg"
                />
              )}
            </Field>
          ))}
        </fieldset>
      )}

      <div role="alert">
        {phase.name === 'editing' && phase.failed && <p className="text-sm font-medium text-warn">{t('saveError')}</p>}
      </div>

      <div role="status">
        {phase.name === 'saved' && (
          <div className="flex flex-col gap-3">
            <p className={phase.outcome.verified ? 'text-lg font-semibold text-ok' : 'text-lg font-semibold'}>
              {phase.outcome.verified ? t('verified') : phase.answered ? t('unproven') : t('done')}
            </p>
            {phase.outcome.feedback && (
              <p lang={phase.outcome.feedback.lang} dir="auto" className="max-w-prose text-pretty">
                {phase.outcome.feedback.text}
              </p>
            )}
          </div>
        )}
      </div>

      {phase.name === 'saved' ? (
        // A fresh node (by key) with focus, so a doubled click on "Mark as done" can't land on Continue.
        <Button key="continue" autoFocus variant="primary" size="lg" className="self-start" onClick={p.onDone}>
          {t('continue')}
        </Button>
      ) : (
        <Button key="submit" type="submit" variant="primary" size="lg" pending={phase.name === 'saving'} className="self-start">
          {t('submit')}
        </Button>
      )}
    </form>
  )
}
