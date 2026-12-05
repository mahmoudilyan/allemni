import { useQuery } from '@tanstack/react-query'
import type { SentenceDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { AudioButton } from '../../audio/AudioButton'
import { Panel } from '../../primitives'
import { useLessonMedia } from './RealClips'
import { Shadowing } from './Shadowing'

export type MoreExamplesProps = {
  nodeId: string
  /** The node's first item; Tatoeba sentences containing it are searched when the plan matched none yet. */
  phrase: string
  lang: string
  locale: Locale
}

export function MoreExamples({ nodeId, phrase, lang, locale }: MoreExamplesProps) {
  const api = useApi()
  const media = useLessonMedia(nodeId)
  const stored = media.data?.sentences ?? []
  const live = useQuery({
    queryKey: ['sentences', phrase],
    queryFn: () => api.findSentences({ phrase, limit: 5 }),
    enabled: (!!media.data || media.isError) && stored.length === 0,
  }).data
  return <SentencesPanel sentences={stored.length > 0 ? stored : live ?? []} lang={lang} locale={locale} />
}

/** Tatoeba sentences with their translation, recording and source link; nothing when there are none. */
export function SentencesPanel({ sentences, lang, locale }: { sentences: SentenceDTO[]; lang: string; locale: Locale }) {
  const t = useTranslations('session.more')
  const titleId = useId()
  if (sentences.length === 0) return null

  return (
    <Panel role="region" aria-labelledby={titleId}>
      <h3 id={titleId} className="border-b border-border px-3.5 py-3 font-semibold">
        {t('title')}
      </h3>
      <ul>
        {sentences.map((sentence) => (
          <SentenceRow key={sentence.id} sentence={sentence} lang={lang} locale={locale} />
        ))}
      </ul>
    </Panel>
  )
}

function SentenceRow({ sentence, lang, locale }: { sentence: SentenceDTO; lang: string; locale: Locale }) {
  const t = useTranslations('session.more')
  const surface = useSurface()
  const translation = pickTranslation(sentence, locale)
  // The phone has no custom scheme; the Mac serves the same recording under /audio/.
  const src = surface === 'phone' ? `/audio/tatoeba/${sentence.id}.mp3` : `allemni-audio://tatoeba/${sentence.id}.mp3`
  return (
    <li className="flex flex-col gap-2 border-t border-border px-3.5 py-2.5 first:border-t-0">
      <div className="flex items-center gap-3">
        {sentence.audio && <AudioButton src={src} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span lang={lang} dir="ltr" className="max-w-full self-start text-md font-medium break-words">
            {sentence.text}
          </span>
          {translation && (
            <span lang={translation.lang} dir="auto" className="text-sm text-muted break-words">
              {translation.text}
            </span>
          )}
        </div>
        <a
          href={sentence.url}
          target="_blank"
          rel="noreferrer"
          aria-label={t('sourceLabel', { id: sentence.id })}
          className="shrink-0 self-start text-xs text-muted hover:text-accent hover:underline max-desk:py-3"
        >
          {t('source')}
        </a>
      </div>
      {sentence.audio && <Shadowing expected={sentence.text} lang={lang} cue={src} className="ps-12 max-desk:ps-14" />}
    </li>
  )
}

function pickTranslation(sentence: SentenceDTO, locale: Locale): { lang: string; text: string } | null {
  for (const lang of [locale, 'en'] as const) {
    const text = sentence.translations[lang]
    if (text) return { lang, text }
  }
  return null
}
