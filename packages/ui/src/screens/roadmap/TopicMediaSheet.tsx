import { useQuery } from '@tanstack/react-query'
import type { Locale, Localized } from '@allemni/core'
import { useId, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { LocalizedText } from '../../i18n/bidi'
import { Button, Dialog, Icon } from '../../primitives'
import { LIBRARY_KEY } from '../library/Sources'
import { ClipPlayer } from '../session/ClipPlayer'
import { SentencesPanel } from '../session/MoreExamples'
import { ShadowPanel } from '../session/RealClips'

export type TopicMediaSheetProps = {
  nodeId: string
  title: Localized
  /** The explanation locale the topic title is shown in. */
  locale: Locale
  /** The plan's language, which the clips and sentences speak. */
  lang: string
  onClose(): void
}

/** A roadmap topic's real speech: a side sheet on the Mac (from the left in Arabic), a bottom sheet on the phone. */
export function TopicMediaSheet({ nodeId, title, locale, lang, onClose }: TopicMediaSheetProps) {
  const t = useTranslations('roadmap.media')
  const clipsT = useTranslations('session.clips')
  const api = useApi()
  const surface = useSurface()
  const clipsId = useId()
  // The clip the learner played last is the one to repeat.
  const [current, setCurrent] = useState(0)
  const media = useQuery({ queryKey: [...LIBRARY_KEY, 'media', 'topic', nodeId], queryFn: () => api.getTopicMedia({ nodeId }) })
  const clips = media.data?.clips ?? []
  const sentences = media.data?.sentences ?? []
  const selected = clips[current] ?? clips[0]

  return (
    <Dialog
      placement={surface === 'phone' ? 'bottom' : 'side'}
      eyebrow={
        <>
          <Icon name="video" className="size-3.5" />
          {t('open')}
        </>
      }
      title={<LocalizedText value={title} locale={locale} />}
      onClose={onClose}
    >
      {media.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2.5">
          <p className="text-sm font-medium text-warn">{t('loadError')}</p>
          <Button variant="secondary" pending={media.isFetching} onClick={() => void media.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : !media.data ? (
        <div aria-busy="true" className="min-h-48" />
      ) : clips.length === 0 && sentences.length === 0 ? (
        <p className="text-sm text-muted text-pretty">{t('none')}</p>
      ) : (
        <>
          {clips.length > 0 && (
            <section aria-labelledby={clipsId} className="flex flex-col gap-3">
              <h3 id={clipsId} className="font-semibold">
                {clipsT('title')}
              </h3>
              <ul className="flex flex-col gap-4">
                {clips.map((clip, i) => (
                  <li key={`${clip.videoId}:${clip.startMs}`} className="min-w-0">
                    <ClipPlayer clip={clip} onPlay={() => setCurrent(i)} />
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted text-pretty">{clipsT('note')}</p>
            </section>
          )}
          {selected && <ShadowPanel key={`${selected.videoId}:${selected.startMs}`} expected={selected.text} lang={lang} />}
          <SentencesPanel sentences={sentences} lang={lang} locale={locale} />
        </>
      )}
    </Dialog>
  )
}
