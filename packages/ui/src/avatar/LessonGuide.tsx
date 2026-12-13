import { useQuery } from '@tanstack/react-query'
import { ApiError, type NewNodeDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../app/ApiProvider'
import { MicButton } from '../audio/MicButton'
import { useAudio, useAudioSinkActive } from '../audio/useAudio'
import { appendTranscript } from '../audio/useSpeechInput'
import { Button } from '../primitives'
import { lessonScript } from './lessonScript'
import { AVATAR_SETTINGS_KEY } from './TutorAvatar'

type Turn = { question: string; answer: string }
type AskProblem = 'ai_off' | 'budget' | 'failed'
/** The questions and answers sent back with the next question, so follow-ups make sense. */
const HISTORY = 6

const inputClass =
  'min-h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-base text-fg desk:min-h-9 aria-invalid:border-warn'

function problemOf(error: unknown): AskProblem {
  return error instanceof ApiError && (error.message === 'ai_off' || error.message === 'budget') ? error.message : 'failed'
}

/**
 * The Video Guru's part in a lesson: it explains the topic aloud as soon as the face is live, and answers
 * questions the learner types or says. Shows only while the Video Guru is turned on.
 */
export function LessonGuide(p: { node: NewNodeDTO; explanationLocale: Locale; targetLanguage: string }) {
  const api = useApi()
  const settings = useQuery({ queryKey: AVATAR_SETTINGS_KEY, queryFn: () => api.getAvatarSettings() })
  if (!settings.data?.enabled) return null
  return <Guide {...p} />
}

function Guide({ node, explanationLocale, targetLanguage }: { node: NewNodeDTO; explanationLocale: Locale; targetLanguage: string }) {
  const t = useTranslations('session.new.guide')
  const api = useApi()
  const audio = useAudio()
  const live = useAudioSinkActive()
  const fieldId = useId()
  const [explaining, setExplaining] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<AskProblem | null>(null)
  // Bumped by every explanation, stop and question: an older explanation stops at its next line.
  const run = useRef(0)
  const explained = useRef(false)

  const explain = useEffectEvent(async () => {
    const mine = ++run.current
    setExplaining(true)
    for (const line of lessonScript(node, explanationLocale, targetLanguage)) {
      if (mine !== run.current) return
      await audio.play(line.text, line.lang)
      await audio.idle()
    }
    if (mine === run.current) setExplaining(false)
  })

  function stopExplaining() {
    run.current++
    audio.stop()
    setExplaining(false)
  }

  // The face explains each topic once, as soon as it is live; "Explain again" repeats it.
  useEffect(() => {
    if (live && !explained.current) {
      explained.current = true
      void explain()
    }
  }, [live])

  // Leaving the topic ("Got it", Back) ends what it was saying.
  useEffect(
    () => () => {
      run.current++
    },
    [],
  )

  async function ask(e?: FormEvent) {
    e?.preventDefault()
    const question = draft.trim()
    if (question === '' || asking) return
    stopExplaining()
    setAsking(true)
    setProblem(null)
    try {
      const { answer } = await api.askLesson({ nodeId: node.nodeId, question, history: turns.slice(-HISTORY) })
      setTurns((current) => [...current, { question, answer }])
      setDraft('')
      void audio.play(answer, explanationLocale)
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setAsking(false)
    }
  }

  return (
    <section aria-label={t('label')} className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        {explaining ? (
          <Button variant="secondary" onClick={stopExplaining}>
            {t('stop')}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => void explain()}>
            {t('explain')}
          </Button>
        )}
        {!live && <p className="text-sm text-muted">{t('voiceOnly')}</p>}
      </div>

      {turns.length > 0 && (
        <ol aria-label={t('answers')} className="flex flex-col gap-3">
          {turns.map((turn, i) => (
            <li key={i} className="flex flex-col gap-1">
              <p dir="auto" className="text-sm text-muted">
                {turn.question}
              </p>
              <p lang={explanationLocale} dir="auto" className="text-pretty">
                {turn.answer}
              </p>
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={(e) => void ask(e)} className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="font-medium">
          {t('askLabel')}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={fieldId}
            dir="auto"
            value={draft}
            maxLength={1000}
            placeholder={t('askPlaceholder')}
            aria-invalid={problem ? true : undefined}
            onChange={(e) => setDraft(e.currentTarget.value)}
            className={inputClass}
          />
          <MicButton lang={explanationLocale} label={t('speak')} onText={(text) => setDraft((d) => appendTranscript(d, text).slice(0, 1000))} />
          <Button type="submit" variant="primary" pending={asking}>
            {t('send')}
          </Button>
        </div>
        <div role="alert">{problem && <p className="text-sm font-medium text-warn">{t(`error.${problem}`)}</p>}</div>
      </form>
    </section>
  )
}
