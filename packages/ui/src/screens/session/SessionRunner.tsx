import { useQuery } from '@tanstack/react-query'
import type { SessionDTO, StepDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { useAppState } from '../../app/useAppState'
import { cn } from '../../primitives'
import { BlankBreak } from './BlankBreak'
import { BlankBoundaryProvider, useBlankBreaks } from './blankBoundary'
import { BlankToggle } from './BlankToggle'
import { NewStep } from './NewStep'
import { PracticeStep } from './PracticeStep'
import { ReviewStep } from './ReviewStep'
import { SessionDone } from './SessionDone'
import { TalkStep } from './TalkStep'
import { TaskStep } from './TaskStep'
import { TutorAvatar } from '../../avatar/TutorAvatar'

// Each entry composes a fresh plan (startSession persists nothing), then keeps it for the whole run:
// staleTime Infinity, and the language switch never invalidates ['session', …].
export function SessionRunner() {
  const api = useApi()
  const [entry] = useState(() => crypto.randomUUID())
  const session = useQuery({ queryKey: ['session', entry], queryFn: () => api.startSession(), staleTime: Infinity })

  if (session.isError) return <ErrorState onRetry={() => void session.refetch()} pending={session.isFetching} />
  if (!session.data) return <div aria-busy="true" className="min-h-48" />
  return <Run session={session.data} />
}

function Run({ session }: { session: SessionDTO }) {
  const t = useTranslations('session')
  const appState = useAppState()
  const explanationLocale = appState.data?.user?.explanationLocale ?? 'en'
  const targetLanguage = appState.data?.subject.targetLanguage ?? 'und'
  const blankBreaks = appState.data?.user?.blankBreaks ?? false
  const [index, setIndex] = useState(0)
  // With Blank breaks on, a due break runs at a boundary: between two steps, or between two cards,
  // exercises or topics inside one (the steps call the same boundary). Never mid-card, never before Done.
  const { boundary, resting, endRest } = useBlankBreaks(blankBreaks)
  const stepRoot = useRef<HTMLDivElement>(null)
  const total = session.steps.length
  const step = session.steps[index]

  useEffect(() => {
    stepRoot.current?.focus()
  }, [index])

  // Advancing to a fixed index keeps a doubled "done" from skipping a step.
  const finish = (from: number) => () => {
    const next = from + 1
    if (next < total) boundary(() => setIndex(next))
    else setIndex(next)
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-7">
      <h1 className="sr-only">{t('title')}</h1>
      {total > 0 && <StepRail index={index} total={total} />}
      {step && <TutorAvatar />}
      {total > 0 && index === 0 && !resting && <BlankToggle on={blankBreaks} />}
      {resting && <BlankBreak onEnd={endRest} />}
      {/* Inert while resting: the card or exercise behind the break takes no input. */}
      <div key={index} ref={stepRoot} tabIndex={-1} inert={resting} className="focus:outline-none">
        <BlankBoundaryProvider value={boundary}>
          {step ? (
            <Step
              step={step}
              position={{ n: index + 1, total }}
              targetLanguage={targetLanguage}
              explanationLocale={explanationLocale}
              onDone={finish(index)}
            />
          ) : (
            <SessionDone session={session} />
          )}
        </BlankBoundaryProvider>
      </div>
    </div>
  )
}

// One segment per step: done in ink, the current one in accent.
function StepRail({ index, total }: { index: number; total: number }) {
  const t = useTranslations('session')
  return (
    <div
      role="progressbar"
      aria-label={t('progressLabel')}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={index}
      aria-valuetext={index < total ? t('stepOf', { n: index + 1, total }) : t('done.title')}
      className="flex gap-1"
    >
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn('h-1 flex-1 rounded-full', i < index ? 'bg-fg' : i === index ? 'bg-accent' : 'bg-hover')} />
      ))}
    </div>
  )
}

type Position = { n: number; total: number }

function Step(p: { step: StepDTO; position: Position; targetLanguage: string; explanationLocale: Locale; onDone(): void }) {
  const { step } = p
  const shared = { step: p.position, targetLanguage: p.targetLanguage, explanationLocale: p.explanationLocale, onDone: p.onDone }
  switch (step.kind) {
    case 'reviews':
      return <ReviewStep cards={step.cards} {...shared} />
    case 'new':
      return <NewStep nodes={step.nodes} {...shared} />
    case 'practice':
      return <PracticeStep nodes={step.nodes} {...shared} />
    case 'talk':
      return <TalkStep nodes={step.nodes} {...shared} />
    case 'task':
      return <TaskStep node={step.node} task={step.task} {...shared} />
  }
}
