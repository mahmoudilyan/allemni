import { useQuery } from '@tanstack/react-query'
import type { AiStatusDTO, AppEvent, MistakeDTO, NodeRefDTO, TalkReplyDTO, TalkStartDTO, AllemniApi, AllemniEvents } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useNav } from '../../app/useAppState'
import { AudioButton } from '../../audio/AudioButton'
import { HandsFreeBar } from '../../audio/HandsFreeBar'
import { MicButton } from '../../audio/MicButton'
import { useVoiceSettings, useVoiceStatus } from '../../audio/useAudio'
import { useHandsFree } from '../../audio/useHandsFree'
import { appendTranscript } from '../../audio/useSpeechInput'
import { LocalizedText } from '../../i18n/bidi'
import { Button, Chip, cn, Field } from '../../primitives'
import { useGuruName } from '../gurus/useGurus'
import { StepHeader } from './StepHeader'

export type TalkStepProps = {
  nodes: NodeRefDTO[]
  targetLanguage: string
  explanationLocale: Locale
  step: { n: number; total: number }
  onDone(): void
  /** The Talk page's choice: a transcript is sent as soon as the learner stops speaking. */
  sendOnSpeech?: boolean
  /** Push-to-talk options shown under the conversation while the composer is up, not while hands-free runs. */
  composerOptions?: ReactNode
}

// A free talk can cover everything learned; the header names a few, not a wall of twenty.
const SHOWN_TOPICS = 3

// Shared with the AI settings section, so a change saved there shows here.
const AI_STATUS_KEY = ['aiStatus'] as const

export function TalkStep({ nodes, targetLanguage, explanationLocale, step, onDone, sendOnSpeech = false, composerOptions }: TalkStepProps) {
  const t = useTranslations('session.talk')
  const session = useTranslations('session')
  const headingId = useId()
  const api = useApi()
  const status = useQuery({ queryKey: AI_STATUS_KEY, queryFn: () => api.getAiStatus() })
  const state: AiState | undefined = status.isError ? 'unavailable' : status.data?.state

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-7">
      <StepHeader id={headingId} eyebrow={session('stepOf', step)} title={t('title')}>
        <ul aria-label={t('topics')} className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
          {nodes.slice(0, SHOWN_TOPICS).map((node) => (
            <li key={node.nodeId}>
              <LocalizedText value={node.title} locale={explanationLocale} />
            </li>
          ))}
          {nodes.length > SHOWN_TOPICS && <li>{t('moreTopics', { count: nodes.length - SHOWN_TOPICS })}</li>}
        </ul>
      </StepHeader>

      {state === undefined ? (
        <div aria-busy="true" className="min-h-48" />
      ) : state === 'ready' ? (
        <Conversation
          nodeIds={nodes.map((n) => n.nodeId)}
          targetLanguage={targetLanguage}
          onDone={onDone}
          sendOnSpeech={sendOnSpeech}
          composerOptions={composerOptions}
        />
      ) : (
        <AiNotice state={state} onSkip={onDone} />
      )}
    </section>
  )
}

type AiState = AiStatusDTO['state']

function AiNotice({ state, onSkip }: { state: Exclude<AiState, 'ready'>; onSkip(): void }) {
  const t = useTranslations('session.talk')
  const { go } = useNav()
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="max-w-prose text-pretty">{t(`notice.${state}`)}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" size="lg" onClick={onSkip}>
          {t('skip')}
        </Button>
        <Button variant="secondary" size="lg" onClick={() => go('settings')}>
          {t('openSettings')}
        </Button>
      </div>
    </div>
  )
}

function Conversation(p: { nodeIds: string[]; targetLanguage: string; onDone(): void; sendOnSpeech: boolean; composerOptions: ReactNode }) {
  const t = useTranslations('session.talk')
  const common = useTranslations('common')
  const api = useApi()
  // One thread per shown step; a language switch or refocus must not open a second one.
  const [entry] = useState(() => crypto.randomUUID())
  const talk = useQuery({
    queryKey: ['talk', entry],
    queryFn: () => api.startTalk({ nodeIds: p.nodeIds }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })

  if (talk.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4">
        <p className="max-w-prose text-pretty">{t('loadError')}</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" pending={talk.isFetching} onClick={() => void talk.refetch()}>
            {common('action.retry')}
          </Button>
          <Button variant="secondary" onClick={p.onDone}>
            {t('skip')}
          </Button>
        </div>
      </div>
    )
  }
  if (!talk.data) return <div aria-busy="true" className="min-h-48" />
  return (
    <Thread start={talk.data} targetLanguage={p.targetLanguage} onDone={p.onDone} sendOnSpeech={p.sendOnSpeech} composerOptions={p.composerOptions} />
  )
}

type Line = { id: string; speaker: 'tutor'; text: string } | { id: string; speaker: 'learner'; text: string; mistakes: MistakeDTO[] }

function Thread({
  start,
  targetLanguage,
  onDone,
  sendOnSpeech,
  composerOptions,
}: {
  start: TalkStartDTO
  targetLanguage: string
  onDone(): void
  sendOnSpeech: boolean
  composerOptions: ReactNode
}) {
  const t = useTranslations('session.talk')
  const handsFreeText = useTranslations('common.audio.handsFree')
  const micError = useTranslations('common.audio.error')
  const api = useApi()
  const uiLocale = useLocale()
  const voice = useVoiceStatus()
  const settings = useVoiceSettings()
  const { threadId } = start
  const [lines, setLines] = useState<Line[]>(() => (start.opening ? [{ id: 'opening', speaker: 'tutor', text: start.opening }] : []))
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState<string | null>(null)
  const [streamed, setStreamed] = useState('')
  const [failed, setFailed] = useState(false)
  const [emptyError, setEmptyError] = useState(false)
  const [ended, setEnded] = useState(false)
  // Known from the first reply on: main counts the turns.
  const [turnsLeft, setTurnsLeft] = useState<number | null>(null)
  const inFlight = useRef(false)
  // A retry of the same text keeps its submissionId, so main never stores the turn twice.
  const attempt = useRef<{ submissionId: string; text: string } | null>(null)
  const finished = useRef(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  // Where focus goes once hands-free hands over to the composer.
  const focusNext = useRef<'field' | 'mic' | null>(null)

  const handsFree = useHandsFree({
    lang: targetLanguage,
    endSilenceMs: settings?.endSilenceMs ?? 1000,
    speakReplies: settings?.speakReplies ?? true,
    bargeIn: true,
    async onUtterance(text) {
      const reply = await send(text.slice(0, 1000))
      return reply && { text: reply.reply, last: reply.turnsLeft <= 0 }
    },
  })
  const canHandsFree = Boolean(voice?.sttReady && settings)
  const handsFreeOn = handsFree.state !== 'off'

  // The tutor says its opening line, then the microphone opens; push-to-talk when the learner chose it in Settings.
  const startOnShow = useEffectEvent(() => {
    if (ended) return
    const learnerSpoke = lines.some((line) => line.speaker === 'learner')
    handsFree.start(learnerSpoke ? undefined : (start.opening ?? undefined))
  })
  const autoStart = canHandsFree && settings?.handsFree === true
  useEffect(() => {
    if (autoStart) startOnShow()
  }, [autoStart])

  useEffect(() => {
    if (handsFreeOn || focusNext.current === null) return
    // The composer's only toggle button is the mic.
    if (focusNext.current === 'mic') form.current?.querySelector<HTMLButtonElement>('button[aria-pressed]')?.focus()
    else field.current?.focus()
    focusNext.current = null
  }, [handsFreeOn])

  function handOver(to: 'field' | 'mic') {
    focusNext.current = to
    handsFree.stop()
  }

  const onEvent = useEffectEvent((event: AppEvent) => {
    if (event.type === 'talk.delta' && event.threadId === threadId && inFlight.current) setStreamed((s) => s + event.text)
  })

  useEffect(() => {
    const listen = eventsOf(api)
    return listen?.((event) => onEvent(event))
  }, [api])

  async function send(message = draft): Promise<TalkReplyDTO | null> {
    if (inFlight.current || ended) return null
    const text = message.trim()
    if (text === '') {
      setEmptyError(true)
      field.current?.focus()
      return null
    }
    const submissionId = attempt.current?.text === text ? attempt.current.submissionId : crypto.randomUUID()
    attempt.current = { submissionId, text }
    inFlight.current = true
    setEmptyError(false)
    setFailed(false)
    setStreamed('')
    setSending(text)
    try {
      const reply = await api.sendTalk({ threadId, submissionId, text })
      setLines((current) => [
        ...current,
        { id: submissionId, speaker: 'learner', text, mistakes: reply.mistakes },
        { id: `${submissionId}:reply`, speaker: 'tutor', text: reply.reply },
      ])
      attempt.current = null
      setDraft('')
      setTurnsLeft(reply.turnsLeft)
      if (reply.turnsLeft <= 0) setEnded(true)
      return reply
    } catch {
      setFailed(true)
      return null
    } finally {
      inFlight.current = false
      setSending(null)
      setStreamed('')
    }
  }

  // The summary is main's job; the learner never waits on it, and a failure costs only the summary.
  function end() {
    if (finished.current) return
    finished.current = true
    api.endTalk({ threadId }).catch(() => undefined)
    onDone()
  }

  const turns = lines.filter((line) => line.speaker === 'learner').length

  return (
    <div className="flex flex-col gap-6">
      <div role="log" aria-label={t('transcript')} aria-busy={sending !== null || undefined} className="flex flex-col gap-3.5">
        {lines.map((line) =>
          line.speaker === 'tutor' ? (
            <Bubble
              key={line.id}
              speaker="tutor"
              text={line.text}
              lang={lineLang(line.text, targetLanguage)}
              // The voice speaks the target language only; an Arabic answer gets no play button.
              playable={line.text !== '' && lineLang(line.text, targetLanguage) === targetLanguage}
              // Hands-free says the replies itself.
              autoPlay={!handsFreeOn && !autoStart}
            />
          ) : (
            <Bubble key={line.id} speaker="learner" text={line.text} lang={lineLang(line.text, targetLanguage)}>
              {line.mistakes.length > 0 && <Mistakes mistakes={line.mistakes} targetLanguage={targetLanguage} />}
            </Bubble>
          ),
        )}
        {sending !== null && (
          <>
            <Bubble speaker="learner" text={sending} lang={lineLang(sending, targetLanguage)} />
            <Bubble speaker="tutor" text={streamed} lang={lineLang(streamed, targetLanguage)} />
          </>
        )}
      </div>

      {ended ? (
        <p className="text-muted text-pretty">{t('ended')}</p>
      ) : handsFreeOn ? (
        <div className="flex flex-col gap-2">
          <div role="alert" className="empty:hidden">
            {failed && <p className="text-sm font-medium text-warn">{t('sendError')}</p>}
          </div>
          <HandsFreeBar handsFree={handsFree} lang={targetLanguage} onTypeInstead={() => handOver('field')} onPushToTalk={() => handOver('mic')} />
        </div>
      ) : (
        <form
          ref={form}
          noValidate
          className="flex flex-col gap-2 rounded-xl border border-input bg-card px-3.5 pt-2.5 pb-2 shadow-raised"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <Field
            label={t('message')}
            description={t('hint', { language: languageName(uiLocale, targetLanguage) })}
            error={emptyError ? t('emptyMessage') : undefined}
          >
            {(control) => (
              <textarea
                {...control}
                ref={field}
                dir="auto"
                rows={2}
                maxLength={1000}
                readOnly={sending !== null}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends, Shift+Enter breaks the line; an IME composition keeps its own Enter.
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
                className="min-h-11 w-full resize-none rounded-sm bg-transparent text-base text-fg"
              />
            )}
          </Field>
          <div role="alert">
            {failed && <p className="text-sm font-medium text-warn">{t('sendError')}</p>}
            {handsFree.error === 'denied' && <p className="text-sm font-medium text-warn text-pretty">{micError('denied')}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {turnsLeft !== null && <TurnCount n={turns} total={turns + turnsLeft} />}
            <span className="flex-1" />
            {canHandsFree && (
              <Button variant="ghost" onClick={() => handsFree.start()}>
                {handsFreeText('start')}
              </Button>
            )}
            {/* The transcript lands in the field for the learner to fix; only Send sends, unless the learner chose to send on speech. */}
            <MicButton
              lang={targetLanguage}
              onText={(text) => {
                const message = appendTranscript(draft, text).slice(0, 1000)
                setDraft(message)
                if (sendOnSpeech) void send(message)
                else field.current?.focus()
              }}
            />
            <Button type="submit" variant="primary" pending={sending !== null}>
              {t('send')}
            </Button>
          </div>
        </form>
      )}

      {/* Remounted when the conversation ends, so focus lands on the one action left. */}
      <Button key={String(ended)} autoFocus={ended} variant={ended ? 'primary' : 'secondary'} size="lg" className="self-start" onClick={end}>
        {t('finish')}
      </Button>
      {!ended && !handsFreeOn && composerOptions}
    </div>
  )
}

function Bubble(p: { speaker: Line['speaker']; text: string; lang: string; playable?: boolean; autoPlay?: boolean; children?: ReactNode }) {
  const t = useTranslations('session.talk')
  const guru = useGuruName()
  const learner = p.speaker === 'learner'
  return (
    <div className={cn('flex max-w-4/5 items-center gap-2', learner ? 'self-end' : 'self-start')}>
      <div
        className={cn(
          'flex min-w-0 flex-col gap-1.5 rounded-xl px-3.5 py-2.5 text-md text-pretty break-words',
          learner ? 'rounded-se-xs bg-accent-soft' : 'rounded-ss-xs bg-sunken',
        )}
      >
        <p>
          <span className="sr-only">{learner ? t('you') : t('tutor', { guru })} </span>
          {p.text === '' ? (
            // The tutor is replying and no text has streamed in yet.
            <span aria-hidden="true" className="text-muted motion-safe:animate-pulse">
              …
            </span>
          ) : (
            <span lang={p.lang} dir="auto">
              {p.text}
            </span>
          )}
        </p>
        {p.children}
      </div>
      {p.playable && <AudioButton text={p.text} autoPlay={p.autoPlay} />}
    </div>
  )
}

function TurnCount({ n, total }: { n: number; total: number }) {
  const t = useTranslations('session.talk')
  return (
    <Chip className="tabular-nums">
      <span aria-hidden="true" dir="ltr">
        {n} / {total}
      </span>
      <span className="sr-only">{t('turns', { n, total })}</span>
    </Chip>
  )
}

// Inside the learner's bubble and so inside the log: a screen reader hears each correction as it arrives.
function Mistakes({ mistakes, targetLanguage }: { mistakes: MistakeDTO[]; targetLanguage: string }) {
  const t = useTranslations('session.talk')
  const part = (chunks: ReactNode) => <bdi lang={targetLanguage}>{chunks}</bdi>
  return (
    <ul className="flex flex-col gap-1 text-sm text-warn">
      {mistakes.map((m) => (
        <li key={m.id}>{t.rich('saved', { utterance: m.utterance, correction: m.correction, from: part, to: part })}</li>
      ))}
    </ul>
  )
}

const ARABIC_SCRIPT = /\p{Script=Arabic}/u

// TalkReplyDTO carries no language. Role-play lines are in the target language; the one switch
// a script can show is the tutor answering an Arabic question in Arabic.
function lineLang(text: string, targetLanguage: string): string {
  return ARABIC_SCRIPT.test(text) ? 'ar' : targetLanguage
}

// The desktop client carries the event stream beside the methods; a bare AllemniApi has none and simply doesn't stream.
function eventsOf(api: AllemniApi): AllemniEvents['onEvent'] | null {
  const client = api as AllemniApi & Partial<AllemniEvents>
  return typeof client.onEvent === 'function' ? client.onEvent.bind(client) : null
}

function languageName(uiLocale: string, code: string): string {
  return new Intl.DisplayNames([uiLocale], { type: 'language' }).of(code) ?? code
}
