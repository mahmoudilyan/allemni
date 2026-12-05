import type { ReviewCardDTO } from '@allemni/contract'
import { answersMatch, productionMatches, type AttemptOutcome, type Locale, type Rating } from '@allemni/core'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { useTranslations } from 'use-intl'
import { AudioButton } from '../../audio/AudioButton'
import { MicButton } from '../../audio/MicButton'
import { PracticeMic } from '../../audio/PracticeMic'
import { useAudio } from '../../audio/useAudio'
import { GlossText, TargetText } from '../../i18n/bidi'
import { Button, cn, Kbd, Panel } from '../../primitives'
import { useBlankBoundary } from './blankBoundary'
import { StepHeader } from './StepHeader'
import { useReviewSubmit } from './useReviewSubmit'

// The four FSRS ratings, keys 1–4 in order. The contract carries an attempt outcome, not a rating, so each
// rating is sent as the outcome core's ratingFromOutcome reads back as that rating.
const RATINGS: { rating: Rating; key: 'didntKnow' | 'hard' | 'knew' | 'easy'; outcome: AttemptOutcome }[] = [
  { rating: 'again', key: 'didntKnow', outcome: { correct: false, hintsUsed: 0, attempts: 1 } },
  { rating: 'hard', key: 'hard', outcome: { correct: true, hintsUsed: 0, attempts: 2 } },
  { rating: 'good', key: 'knew', outcome: { correct: true, hintsUsed: 0, attempts: 1 } },
  { rating: 'easy', key: 'easy', outcome: { correct: true, hintsUsed: 0, attempts: 1, responseMs: 0 } },
]
const AGAIN = RATINGS[0]

/** A missed card comes back at the end of the step until it is recalled, at most this many more times. */
export const MAX_RESHOWS = 3

/** One showing of a card. Only the first (`repeat` 0) is an FSRS review; later ones are practice, never recorded. */
type Show = { card: ReviewCardDTO; repeat: number }

export type ReviewStepProps = {
  cards: ReviewCardDTO[]
  targetLanguage: string
  explanationLocale: Locale
  step: { n: number; total: number }
  onDone(): void
}

export function ReviewStep({ cards, targetLanguage, explanationLocale, step, onDone }: ReviewStepProps) {
  const boundary = useBlankBoundary()
  const queue = useRef<Show[]>(cards.map((card) => ({ card, repeat: 0 })))
  // Positions already answered, so a result reported twice still moves (and re-queues) once.
  const answered = useRef(new Set<number>())
  const [index, setIndex] = useState(0)
  const show = queue.current[index]
  if (!show) return null

  function advanceFrom(position: number, missed: boolean) {
    if (answered.current.has(position)) return
    answered.current.add(position)
    const current = queue.current[position]
    if (missed && current && current.repeat < MAX_RESHOWS) queue.current.push({ card: current.card, repeat: current.repeat + 1 })
    if (position + 1 < queue.current.length) boundary(() => setIndex(position + 1))
    else onDone()
  }

  return (
    <ReviewCard
      key={`${show.card.cardId}:${show.repeat}`}
      card={show.card}
      repeat={show.repeat}
      position={index}
      total={queue.current.length}
      targetLanguage={targetLanguage}
      explanationLocale={explanationLocale}
      step={step}
      onReviewed={(missed) => advanceFrom(index, missed)}
    />
  )
}

type CardProps = {
  card: ReviewCardDTO
  repeat: number
  position: number
  total: number
  targetLanguage: string
  explanationLocale: Locale
  step: { n: number; total: number }
  onReviewed(missed: boolean): void
}

// The learner's typed or spoken answer to a production card, once checked.
type Produced = { answer: string; correct: boolean }

function ReviewCard(p: CardProps) {
  const t = useTranslations('session')
  const headingId = useId()
  const { submit, pending } = useReviewSubmit()
  const produce = p.card.mode === 'produce'
  const [revealed, setRevealed] = useState(false)
  const [produced, setProduced] = useState<Produced | null>(null)
  const [failed, setFailed] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const audio = useAudio()
  const root = useRef<HTMLElement>(null)
  const answer = useRef<HTMLDivElement>(null)
  // Set once this card's result is in: a key pressed behind a blank break must not grade it again.
  const finished = useRef(false)

  useEffect(() => {
    root.current?.focus()
  }, [])

  useEffect(() => {
    if (revealed) answer.current?.focus()
  }, [revealed])

  function reveal() {
    setRevealed(true)
  }

  function check(given: string) {
    if (revealed) return
    setProduced({ answer: given, correct: productionMatches(given, p.card.target, p.targetLanguage) })
    setRevealed(true)
  }

  // Which ratings this card may take now: a wrong production is Again and nothing else, a right one is never Again.
  function allowed(rating: Rating): boolean {
    if (!produced) return true
    return produced.correct ? rating !== 'again' : rating === 'again'
  }

  async function grade(outcome: AttemptOutcome) {
    if (!revealed || finished.current) return
    setFailed(false)
    const missed = !outcome.correct
    // A repeat showing is practice only: the card's FSRS review was recorded on its first showing.
    if (p.repeat === 0) {
      try {
        await submit(p.card.cardId, outcome)
      } catch {
        setFailed(true)
        return
      }
    }
    finished.current = true
    p.onReviewed(missed)
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (finished.current || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    // By physical key, so R replays on an Arabic layout too. A production card hides its sound until it is answered.
    if (event.code === 'KeyR' && p.card.audio && (!produce || revealed)) {
      event.preventDefault()
      void audio.play(p.card.target)
    } else if (!revealed) {
      // On a focused button, Space and Enter keep their native meaning. A production card is answered in its field.
      if (!produce && (event.key === ' ' || event.key === 'Enter') && !target?.closest('button, a')) {
        event.preventDefault()
        reveal()
      }
    } else if (produced && !produced.correct && event.key === 'Enter' && !target?.closest('button, a')) {
      event.preventDefault()
      if (AGAIN) void grade(AGAIN.outcome)
    } else {
      // By physical key too: an Arabic layout types ١–٤ on the same keys.
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code)?.[1] ?? /^[1-4]$/.exec(event.key)?.[0]
      const choice = digit ? RATINGS[Number(digit) - 1] : undefined
      if (!choice || !allowed(choice.rating)) return
      event.preventDefault()
      void grade(choice.outcome)
    }
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  return (
    <section ref={root} tabIndex={-1} aria-labelledby={headingId} className="flex flex-col gap-6 focus:outline-none">
      <StepHeader
        id={headingId}
        eyebrow={t('stepOf', p.step)}
        title={t('review.title')}
        aside={<p className="text-sm text-muted tabular-nums">{t('review.cardOf', { n: p.position + 1, total: p.total })}</p>}
      />

      {p.repeat > 0 && <p className="-mb-3 text-sm font-medium text-accent">{t('review.repeat')}</p>}

      {produce ? (
        <ProduceFace {...p} revealed={revealed} produced={produced} answerRef={answer} onCheck={check} />
      ) : (
        <RecallFace {...p} revealed={revealed} answerRef={answer} said={said} onSaid={setSaid} />
      )}

      {revealed ? (
        produced && !produced.correct ? (
          <Button variant="primary" size="lg" disabled={pending} aria-keyshortcuts="1" onClick={() => AGAIN && void grade(AGAIN.outcome)} className="self-center">
            {t('review.continue')}
          </Button>
        ) : (
          <div role="group" aria-label={t('review.ratings')} className={cn('grid grid-cols-2 gap-1 rounded-lg bg-hover p-1', produced ? 'desk:grid-cols-3' : 'desk:grid-cols-4')}>
            {RATINGS.map(({ key, rating, outcome }, i) =>
              allowed(rating) ? (
                <button
                  key={key}
                  type="button"
                  disabled={pending}
                  aria-keyshortcuts={String(i + 1)}
                  onClick={() => void grade(outcome)}
                  className={cn(
                    'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-control font-medium desk:min-h-10',
                    'border border-transparent bg-card text-fg shadow-raised transition-[scale,background-color] duration-150 ease-out',
                    'enabled:hover:bg-hover motion-safe:enabled:active:scale-96 disabled:opacity-45',
                    produced && i === 1 && 'col-span-2 desk:col-span-1',
                  )}
                >
                  {t(`review.${key}`)}
                  <Kbd aria-hidden="true" className="tabular-nums">
                    {i + 1}
                  </Kbd>
                </button>
              ) : null,
            )}
          </div>
        )
      ) : (
        !produce && (
          <Button variant="primary" size="lg" aria-keyshortcuts="Space" onClick={reveal} className="self-center">
            {t('review.show')}
            {/* Kbd's muted ink would vanish on the accent fill; this hint takes the button's own color. */}
            <kbd aria-hidden="true" className="rounded-xs border border-current/40 px-1.25 py-0.75 font-sans text-2xs font-medium">
              {t('review.spaceKey')}
            </kbd>
          </Button>
        )
      )}

      <div role="alert" className="text-center">
        {failed && <p className="text-sm font-medium text-warn">{t('review.saveError')}</p>}
      </div>
    </section>
  )
}

type FaceProps = CardProps & { revealed: boolean; answerRef: RefObject<HTMLDivElement | null> }

/** Recognition: the target is shown (and played), the meaning revealed. */
function RecallFace(p: FaceProps & { said: string | null; onSaid(text: string): void }) {
  const t = useTranslations('session')
  return (
    <Panel raised className="flex min-h-56 flex-col items-center justify-center gap-6 px-5 py-8 text-center">
      <div className="text-3xl font-semibold text-balance break-words">
        <TargetText block text={p.card.target} lang={p.targetLanguage} />
      </div>
      {p.card.audio && (
        <div className="flex flex-col items-center gap-3">
          <div className="flex flex-wrap items-start justify-center gap-3">
            <AudioButton text={p.card.target} autoPlay shortcut="R" />
            <PracticeMic label={t('review.sayIt')} lang={p.targetLanguage} cue={p.card.target} onText={p.onSaid} className="items-center" />
          </div>
          <p role="status" className="text-sm text-pretty break-words">
            {p.said !== null &&
              (answersMatch(p.said, p.card.target, p.targetLanguage) ? (
                <span className="font-medium text-ok">{t('review.sayMatch')}</span>
              ) : (
                t.rich('review.sayMiss', { transcript: p.said, said: (chunks) => <bdi lang={p.targetLanguage}>{chunks}</bdi> })
              ))}
          </p>
        </div>
      )}
      {p.revealed && (
        <div ref={p.answerRef} tabIndex={-1} className="w-full border-t border-border pt-6 text-lg text-pretty break-words focus:outline-none">
          <GlossText text={p.card} locale={p.explanationLocale} />
        </div>
      )}
    </Panel>
  )
}

/**
 * Production: the meaning is shown and the learner types (or, with speech input, says) the target.
 * The answer is checked like a practice answer; a wrong or skipped one is an Again.
 */
function ProduceFace(p: FaceProps & { produced: Produced | null; onCheck(given: string): void }) {
  const t = useTranslations('session')
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (draft.trim() === '') {
      field.current?.focus()
      return
    }
    p.onCheck(draft)
  }

  return (
    <Panel raised className="flex min-h-56 flex-col items-center justify-center gap-6 px-5 py-8 text-center">
      <div className="flex flex-col items-center gap-2">
        <p className="text-sm font-medium text-accent">{t('review.produceHint')}</p>
        <div className="text-3xl font-semibold text-balance break-words">
          <GlossText text={p.card} locale={p.explanationLocale} />
        </div>
      </div>

      {p.revealed ? (
        <div ref={p.answerRef} tabIndex={-1} className="flex w-full flex-col items-center gap-3 border-t border-border pt-6 focus:outline-none">
          <p role="status" className={cn('text-sm font-medium', p.produced?.correct ? 'text-ok' : 'text-warn')}>
            {p.produced?.correct ? t('review.correct') : t('review.incorrect')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 text-2xl font-semibold break-words">
            <TargetText block text={p.card.target} lang={p.targetLanguage} />
            {p.card.audio && <AudioButton text={p.card.target} shortcut="R" />}
          </div>
          {p.produced && !p.produced.correct && p.produced.answer.trim() !== '' && (
            <p className="text-sm text-muted break-words">
              {t.rich('review.typed', { answer: p.produced.answer, said: (chunks) => <bdi lang={p.targetLanguage}>{chunks}</bdi> })}
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="flex w-full max-w-sm flex-col items-center gap-3">
          <input
            ref={field}
            type="text"
            lang={p.targetLanguage}
            // The target language is Turkish so far; its answer field stays LTR inside an Arabic page.
            dir="ltr"
            aria-label={t('review.answerLabel')}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={200}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full rounded-md border border-input bg-card px-3 py-2 text-center text-xl text-fg"
          />
          <div className="flex flex-wrap items-start justify-center gap-3">
            <Button type="submit" variant="primary">
              {t('review.check')}
            </Button>
            <Button variant="ghost" onClick={() => p.onCheck('')}>
              {t('review.dontKnow')}
            </Button>
            {/* Spoken answers land in the field, so the learner sees what was heard before checking. */}
            {p.card.audio && <MicButton label={t('review.sayIt')} lang={p.targetLanguage} onText={(text) => setDraft(text)} className="items-center" />}
          </div>
        </form>
      )}
    </Panel>
  )
}
