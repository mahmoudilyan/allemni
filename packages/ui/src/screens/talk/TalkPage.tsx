import { useQuery } from '@tanstack/react-query'
import type { NodeRefDTO, RoadmapDTO } from '@allemni/contract'
import { MAX_TALK_NODES, type Locale } from '@allemni/core'
import { useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { useAppState, useNav } from '../../app/useAppState'
import { LocalizedText } from '../../i18n/bidi'
import { Button, EmptyState, Icon, PageHeader, SWITCH_INPUT, TILE, cn } from '../../primitives'
import { TutorAvatar } from '../../avatar/TutorAvatar'
import { TalkStep } from '../session/TalkStep'

const learned = (n: { status: string }) => n.status === 'mastered' || n.status === 'learning'

// A situation is a "can do" topic the learner has started or mastered.
function situations(roadmap: RoadmapDTO): NodeRefDTO[] {
  return roadmap.levels.flatMap((l) => l.nodes).filter((n) => n.type === 'can_do' && learned(n))
}

// startTalk takes at most MAX_TALK_NODES topics.
const MAX_TOPICS = MAX_TALK_NODES

// A free talk mixes what the session's talk would: the learned topics of the current level.
function freeTalk(roadmap: RoadmapDTO): NodeRefDTO[] {
  const level = roadmap.levels.find((l) => l.nodes.some((n) => n.status !== 'mastered')) ?? roadmap.levels.at(-1)
  return (level?.nodes.filter(learned) ?? []).slice(-MAX_TOPICS)
}

// TalkStep counts session steps; a free talk is a session of one.
const ONE_STEP = { n: 1, total: 1 }

const SEND_ON_SPEECH_KEY = 'allemni.talk.sendOnSpeech'

// A per-device convenience: private windows and blocked storage throw, and then it is simply off.
function useSendOnSpeech(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(SEND_ON_SPEECH_KEY) === '1'
    } catch {
      return false
    }
  })
  function set(next: boolean) {
    setOn(next)
    try {
      if (next) localStorage.setItem(SEND_ON_SPEECH_KEY, '1')
      else localStorage.removeItem(SEND_ON_SPEECH_KEY)
    } catch {
      // Kept for this visit only.
    }
  }
  return [on, set]
}

// Free role-play outside the daily session, with the session's own conversation.
export function TalkPage() {
  const t = useTranslations('talk')
  const common = useTranslations('common')
  const api = useApi()
  const appState = useAppState()
  const roadmap = useQuery({ queryKey: ['roadmap'], queryFn: () => api.getRoadmap() })
  const [topics, setTopics] = useState<NodeRefDTO[] | null>(null)
  const [sendOnSpeech, setSendOnSpeech] = useSendOnSpeech()
  const explanationLocale = appState.data?.user?.explanationLocale ?? 'en'
  const targetLanguage = appState.data?.subject.targetLanguage ?? 'und'

  let body
  if (topics) {
    body = (
      <>
        <TutorAvatar />
        <TalkStep
          nodes={topics}
          targetLanguage={targetLanguage}
          explanationLocale={explanationLocale}
          step={ONE_STEP}
          onDone={() => setTopics(null)}
          sendOnSpeech={sendOnSpeech}
          composerOptions={<SendOnSpeechSwitch checked={sendOnSpeech} onChange={setSendOnSpeech} />}
        />
      </>
    )
  } else if (roadmap.isError) {
    body = <ErrorState onRetry={() => void roadmap.refetch()} pending={roadmap.isFetching} />
  } else if (!roadmap.data) {
    body = <div aria-busy="true" className="min-h-48" />
  } else {
    body = <Picker free={freeTalk(roadmap.data)} situations={situations(roadmap.data)} explanationLocale={explanationLocale} onPick={setTopics} />
  }

  return (
    <div className="mx-auto flex w-full max-w-180 flex-col gap-7">
      <PageHeader icon={<Icon name="chat" />} tone="d" title={common('nav.talk')} subtitle={t('subtitle')} />
      {body}
    </div>
  )
}

function SendOnSpeechSwitch(p: { checked: boolean; onChange(on: boolean): void }) {
  const t = useTranslations('talk.sendOnSpeech')
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input
        type="checkbox"
        role="switch"
        id={id}
        checked={p.checked}
        aria-describedby={`${id}-hint`}
        onChange={(e) => p.onChange(e.currentTarget.checked)}
        className={SWITCH_INPUT}
      />
      <div className="flex flex-col">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {t('label')}
        </label>
        <p id={`${id}-hint`} className="text-sm text-muted text-pretty">
          {t('hint')}
        </p>
      </div>
    </div>
  )
}

const CHOICE = cn(
  'flex w-full items-center gap-3 rounded-lg border border-input bg-card p-3.5 text-start',
  'transition-[background-color] duration-150 ease-out hover:bg-hover',
)

function Picker(p: { free: NodeRefDTO[]; situations: NodeRefDTO[]; explanationLocale: Locale; onPick(topics: NodeRefDTO[]): void }) {
  const t = useTranslations('talk')
  const { go } = useNav()
  const headingId = useId()

  if (p.free.length === 0 && p.situations.length === 0) {
    return (
      <EmptyState
        icon={<Icon name="chat" />}
        title={t('empty.title')}
        body={t('empty.body')}
        action={
          <Button variant="primary" onClick={() => go('today')}>
            {t('empty.action')}
          </Button>
        }
      />
    )
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold">
        {t('pick')}
      </h2>
      <ul aria-labelledby={headingId} className="m-0 grid list-none gap-2.5 p-0 desk:grid-cols-2">
        {p.free.length > 0 && (
          <li className="flex desk:col-span-2">
            <button type="button" onClick={() => p.onPick(p.free)} className={CHOICE}>
              <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md', TILE.c)}>
                <Icon name="spark" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span data-title="" className="font-semibold">
                  {t('free.title')}
                </span>
                <span className="text-sm text-muted">{t('free.body')}</span>
              </span>
            </button>
          </li>
        )}
        {p.situations.map((node) => (
          <li key={node.nodeId} className="flex">
            <button type="button" onClick={() => p.onPick([node])} className={CHOICE}>
              <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md', TILE.d)}>
                <Icon name="chat" />
              </span>
              <span data-title="" className="min-w-0 font-semibold">
                <LocalizedText value={node.title} locale={p.explanationLocale} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
