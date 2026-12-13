import type { NewNodeDTO } from '@allemni/contract'
import { quickChecks, type LearnText, type Locale, type QuickCheck } from '@allemni/core'
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { AudioButton } from '../../audio/AudioButton'
import { useVoiceStatus } from '../../audio/useAudio'
import { GlossText, LocalizedText, TargetText } from '../../i18n/bidi'
import { dirFor, isLocale } from '../../i18n/locale'
import { Button, cn, Panel } from '../../primitives'
import { useBlankBoundary } from './blankBoundary'
import { MoreExamples } from './MoreExamples'
import { RealClips } from './RealClips'
import { StepHeader } from './StepHeader'
import { WordLookup } from './WordLookup'
import { LessonGuide } from '../../avatar/LessonGuide'

/**
 * Whether new topics open with their quick guess and offer the recall check. Always on in the app;
 * component tests that are about something else turn it off (`renderApp`'s `quickChecks`).
 */
export const QuickChecksContext = createContext(true)

export type NewStepProps = {
  nodes: NewNodeDTO[]
  targetLanguage: string
  explanationLocale: Locale
  step: { n: number; total: number }
  onDone(): void
}

export function NewStep({ nodes, targetLanguage, explanationLocale, step, onDone }: NewStepProps) {
  const t = useTranslations('session')
  const uiLocale = useLocale()
  const api = useApi()
  const boundary = useBlankBoundary()
  const headingId = useId()
  const [index, setIndex] = useState(0)
  // Topics before this one are saved; going Back to one only rereads it.
  const [saved, setSaved] = useState(0)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (moved.current) heading.current?.focus()
  }, [index])

  const node = nodes[index]
  if (!node) return null

  function show(next: number) {
    moved.current = true
    setFailed(false)
    setIndex(next)
  }

  async function gotIt(position: number, nodeId: string) {
    if (busy.current) return
    if (position < saved) return show(position + 1)
    busy.current = true
    setPending(true)
    setFailed(false)
    try {
      await api.completeNewNode({ nodeId })
    } catch {
      setFailed(true)
      return
    } finally {
      busy.current = false
      setPending(false)
    }
    setSaved(position + 1)
    if (position + 1 < nodes.length) boundary(() => show(position + 1))
    else onDone()
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-7">
      <StepHeader
        id={headingId}
        headingRef={heading}
        size="lesson"
        eyebrow={t('new.eyebrow', step)}
        title={<LocalizedText value={node.title} locale={explanationLocale} />}
      />

      <Topic key={node.nodeId} node={node} targetLanguage={targetLanguage} explanationLocale={explanationLocale} uiLocale={uiLocale} />

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          {index > 0 && (
            <Button variant="ghost" onClick={() => show(index - 1)}>
              {t('new.back')}
            </Button>
          )}
          <Button variant="primary" size="lg" pending={pending} className="ms-auto" onClick={() => void gotIt(index, node.nodeId)}>
            {t('new.gotIt')}
          </Button>
        </div>
        <div role="alert">{failed && <p className="text-end text-sm font-medium text-warn">{t('new.saveError')}</p>}</div>
      </div>
    </section>
  )
}

type Phase = 'guess' | 'learn' | 'recall'

/**
 * One topic. When its words allow it, a quick guess comes before the explanation (an attempt first,
 * even a wrong one, helps the explanation stick), and a one-item recall check closes it. Both are
 * optional: Skip, or "Got it" at any time, and nothing is recorded.
 */
function Topic(p: { node: NewNodeDTO; targetLanguage: string; explanationLocale: Locale; uiLocale: string }) {
  const t = useTranslations('session')
  const { node, targetLanguage, explanationLocale } = p
  const enabled = useContext(QuickChecksContext)
  const checks = useMemo(() => (enabled ? quickChecks(node, node.nodeId) : null), [enabled, node])
  const [phase, setPhase] = useState<Phase>(checks ? 'guess' : 'learn')
  const [guessed, setGuessed] = useState<boolean | null>(null)
  const [recalled, setRecalled] = useState<boolean | null>(null)
  // Back from a guess or a check, focus lands on the lesson rather than on the page.
  const lesson = useRef<HTMLDivElement>(null)
  const left = useRef(false)
  useEffect(() => {
    if (phase !== 'learn') left.current = true
    else if (left.current) lesson.current?.focus({ preventScroll: true })
  }, [phase])
  const { explanation } = node
  // Clips and Tatoeba sentences look up the topic's words; a topic with no items falls back to its examples.
  const phrases = [...new Set((node.items.length > 0 ? node.items : node.examples).map((entry) => entry.target))]

  if (checks && phase === 'guess') {
    const entry = checks.entries[checks.guess.prompt]
    return (
      <QuickChoice
        title={t('new.guess.title')}
        prompt={t('new.guess.prompt')}
        cue={entry && <TargetText block text={entry.target} lang={targetLanguage} />}
        check={checks.guess}
        option={(i) => {
          const option = checks.entries[i]
          return option && <GlossText text={option} locale={explanationLocale} />
        }}
        onChoose={(correct) => {
          setGuessed(correct)
          setPhase('learn')
        }}
        skip={{ label: t('new.guess.skip'), onSkip: () => setPhase('learn') }}
      />
    )
  }

  if (checks && phase === 'recall') {
    const entry = checks.entries[checks.recall.prompt]
    return (
      <QuickChoice
        title={t('new.check.title')}
        prompt={t('new.check.prompt')}
        cue={entry && <GlossText text={entry} locale={explanationLocale} />}
        check={checks.recall}
        option={(i) => {
          const option = checks.entries[i]
          return option && <TargetText text={option.target} lang={targetLanguage} />
        }}
        onChoose={(correct) => {
          setRecalled(correct)
          setPhase('learn')
        }}
        skip={{ label: t('new.check.skip'), onSkip: () => setPhase('learn') }}
      />
    )
  }

  const guessEntry = checks?.entries[checks.guess.prompt]
  const recallEntry = checks?.entries[checks.recall.prompt]
  return (
    <div ref={lesson} tabIndex={-1} className="flex flex-col gap-7 focus:outline-none">
      <LessonGuide node={node} explanationLocale={explanationLocale} targetLanguage={targetLanguage} />
      {guessed !== null && guessEntry && (
        <Feedback correct={guessed} right={t('new.guess.right')} wrong={t('new.guess.wrong')}>
          <TargetText text={guessEntry.target} lang={targetLanguage} /> · <GlossText text={guessEntry} locale={explanationLocale} />
        </Feedback>
      )}

      {explanation && (
        <div className="flex flex-col gap-2">
          <p lang={explanation.lang} dir="auto" className="max-w-measure text-md text-pretty">
            {explanation.text}
          </p>
          {explanation.fallback && (
            <p className="text-sm text-muted">{t('new.fallback', { language: languageName(p.uiLocale, explanation.lang) })}</p>
          )}
        </div>
      )}

      <LearnList title={t('new.examples')} entries={node.examples} targetLanguage={targetLanguage} locale={explanationLocale} />
      <RealClips key={`clips-${node.nodeId}`} nodeId={node.nodeId} phrases={phrases.slice(0, 2)} lang={targetLanguage} />
      {phrases[0] && <MoreExamples nodeId={node.nodeId} phrase={phrases[0]} lang={targetLanguage} locale={explanationLocale} />}
      <LearnList title={t('new.items')} entries={node.items} targetLanguage={targetLanguage} locale={explanationLocale} lookup />

      {checks &&
        (recalled === null ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-medium text-fg">{t('new.check.title')}</span>
              <span className="text-sm text-muted">{t('new.check.hint')}</span>
            </div>
            <Button variant="secondary" onClick={() => setPhase('recall')}>
              {t('new.check.start')}
            </Button>
          </div>
        ) : (
          recallEntry && (
            <Feedback correct={recalled} right={t('new.check.right')} wrong={t('new.check.wrong')}>
              <TargetText text={recallEntry.target} lang={targetLanguage} /> · <GlossText text={recallEntry} locale={explanationLocale} />
            </Feedback>
          )
        ))}
    </div>
  )
}

/** A guess or a recall: a cue, two or three choices, and a way past it. Choosing ends it; the result shows after. */
function QuickChoice(p: {
  title: string
  prompt: string
  cue: ReactNode
  check: QuickCheck
  option(index: number): ReactNode
  onChoose(correct: boolean): void
  skip: { label: string; onSkip(): void }
}) {
  const titleId = useId()
  const root = useRef<HTMLElement>(null)

  useEffect(() => {
    root.current?.focus()
  }, [])

  return (
    <section ref={root} aria-labelledby={titleId} tabIndex={-1} className="flex flex-col gap-5 rounded-lg border border-border bg-card px-5 py-6 text-fg focus:outline-none">
      <div className="flex flex-col gap-1">
        <h3 id={titleId} className="text-sm font-medium text-accent">
          {p.title}
        </h3>
        <p className="text-muted text-pretty">{p.prompt}</p>
      </div>
      <div className="text-2xl font-semibold text-balance break-words">{p.cue}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        {p.check.options.map((index, i) => (
          <Button key={index} variant="secondary" size="lg" className="justify-start text-start whitespace-normal" onClick={() => p.onChoose(i === p.check.answer)}>
            {p.option(index)}
          </Button>
        ))}
      </div>
      <Button variant="ghost" className="self-start" onClick={p.skip.onSkip}>
        {p.skip.label}
      </Button>
    </section>
  )
}

function Feedback(p: { correct: boolean; right: string; wrong: string; children: ReactNode }) {
  return (
    <div role="status" className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
      <p className={cn('text-sm font-medium', p.correct ? 'text-ok' : 'text-warn')}>{p.correct ? p.right : p.wrong}</p>
      <p className="text-pretty break-words">{p.children}</p>
    </div>
  )
}

function LearnList(p: { title: string; entries: LearnText[]; targetLanguage: string; locale: Locale; lookup?: boolean }) {
  const t = useTranslations('session.new')
  const titleId = useId()
  const voice = useVoiceStatus()?.tts.voice
  if (p.entries.length === 0) return null
  return (
    <Panel role="region" aria-labelledby={titleId}>
      <h3 id={titleId} className="border-b border-border px-3.5 py-3 font-semibold">
        {p.title}
      </h3>
      <ul>
        {p.entries.map((entry, i) => (
          <li key={i} className="flex items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-t-0">
            {entry.audio && <AudioButton text={entry.target} />}
            <div className="flex min-w-0 flex-1 flex-col">
              {p.lookup ? (
                <WordLookup word={entry.target} lang={p.targetLanguage}>
                  <Gloss entry={entry} locale={p.locale} />
                </WordLookup>
              ) : (
                <>
                  {/* Turkish stays left-to-right inside the Arabic UI, but sits on the row's start edge like its gloss. */}
                  <span lang={p.targetLanguage} dir={isLocale(p.targetLanguage) ? dirFor(p.targetLanguage) : 'ltr'} className="max-w-full self-start text-lg font-semibold break-words">
                    {entry.target}
                  </span>
                  <Gloss entry={entry} locale={p.locale} />
                </>
              )}
            </div>
            {/* Every clip is the Mac's voice until native recordings arrive with Plan 8. */}
            {entry.audio && voice && <span className="shrink-0 text-xs text-muted">{t('voiceSource', { voice })}</span>}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Gloss({ entry, locale }: { entry: LearnText; locale: Locale }) {
  return (
    <span className="text-sm text-muted break-words">
      <GlossText text={entry} locale={locale} />
    </span>
  )
}

function languageName(uiLocale: string, code: string): string {
  return new Intl.DisplayNames([uiLocale], { type: 'language' }).of(code) ?? code
}
