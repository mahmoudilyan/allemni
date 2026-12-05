import type { WatchItemDTO } from '@allemni/contract'
import { Fragment } from 'react'
import { useTranslations } from 'use-intl'
import { useAppState, useLocaleControl } from '../../app/useAppState'
import { useVoiceStatus } from '../../audio/useAudio'
import { Chip, cn, Panel, type PanelProps } from '../../primitives'
import { ClipPlayer, clipCue } from '../session/ClipPlayer'
import { Shadowing } from '../session/Shadowing'
import { WordLookup } from '../session/WordLookup'

export type ClipCardProps = { item: WatchItemDTO } & Omit<PanelProps, 'children'>

// Splits a caption into words and the punctuation around them; only the word part is looked up.
const TOKEN = /^([^\p{L}\p{N}]*)([\p{L}\p{N}'’-]*)(.*)$/u

function tokens(text: string): { lead: string; word: string; tail: string }[] {
  return text
    .split(/\s+/u)
    .filter(Boolean)
    .map((part) => {
      const [, lead = '', word = '', tail = ''] = TOKEN.exec(part) ?? []
      return { lead, word, tail }
    })
}

/** One matched clip: the player, its caption as lookup buttons, the topic it belongs to and a try at saying it. */
export function ClipCard({ item, className, ...rest }: ClipCardProps) {
  const t = useTranslations('watch')
  const { locale } = useLocaleControl()
  // Clips are matched for language plans only; a topic plan has none to show.
  const lang = useAppState().data?.plans.find((p) => p.active)?.language
  const stt = useVoiceStatus()?.stt
  const titleLang = item.nodeTitle[locale] ? locale : 'en'
  if (!lang) return null

  const caption = (
    <div role="group" aria-label={t('caption')} lang={lang} dir="ltr" className="flex flex-wrap items-start gap-x-1.5 gap-y-1">
      {tokens(item.clip.text).map(({ lead, word, tail }, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          {/* An open entry takes the whole row, so it is never squeezed under a short word. */}
          <span className="flex min-w-0 items-start has-aria-expanded:basis-full">
            {lead && <span className="text-lg font-semibold">{lead}</span>}
            {word ? <WordLookup word={word} lang={lang} /> : null}
            {tail && <span className="text-lg font-semibold">{tail}</span>}
          </span>
        </Fragment>
      ))}
    </div>
  )

  return (
    <Panel className={cn('flex min-w-0 flex-col gap-3 p-3.5', className)} {...rest}>
      <ClipPlayer clip={item.clip} caption={caption} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip>
          <bdi lang={titleLang}>{item.nodeTitle[titleLang]}</bdi>
        </Chip>
        <Chip dir="ltr">{item.level}</Chip>
      </div>
      {stt === 'ready' && <Shadowing expected={item.clip.text} lang={lang} cue={clipCue(item.clip)} />}
    </Panel>
  )
}
