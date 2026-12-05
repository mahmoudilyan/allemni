import { useQuery } from '@tanstack/react-query'
import type { WordDTO } from '@allemni/contract'
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Chip } from '../../primitives'

export type WordLookupProps = {
  word: string
  lang: string
  /** Shown between the word and its panel, such as the word's gloss. */
  children?: ReactNode
}

// Frequency ranks read as "Top 100 word" and so on; past the last band no chip is shown.
const RANK_BANDS = [100, 500, 1_000, 2_000, 5_000, 10_000]

/** The word is a disclosure button; its dictionary entry opens inline under it. */
export function WordLookup({ word, lang, children }: WordLookupProps) {
  const t = useTranslations('session.lookup')
  const api = useApi()
  const panelId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const entry = useQuery({ queryKey: ['word', word], queryFn: () => api.lookupWord({ word }), enabled: open })

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div className="flex min-w-0 flex-col" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        lang={lang}
        dir="ltr"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="max-w-full self-start rounded-xs text-start text-lg font-semibold break-words underline decoration-border decoration-dotted decoration-2 underline-offset-5 hover:decoration-accent aria-expanded:decoration-accent"
      >
        {word}
      </button>
      {children}
      <div id={panelId} hidden={!open} className="mt-2 rounded-md bg-sunken px-3 py-2.5 text-sm">
        {open && (entry.data ? <Entry word={entry.data} /> : <p className="text-muted">{entry.isError ? t('failed') : t('loading')}</p>)}
      </div>
    </div>
  )
}

function Entry({ word }: { word: WordDTO }) {
  const t = useTranslations('session.lookup')
  const { rank } = word
  const band = rank === null ? undefined : RANK_BANDS.find((b) => rank <= b)
  return (
    <div className="flex flex-col gap-1.5">
      {band !== undefined && (
        <Chip tone="accent" className="self-start">
          {t('rank', { rank: band })}
        </Chip>
      )}
      {word.entries.length === 0 ? (
        <p className="text-muted">{t('empty')}</p>
      ) : (
        <dl className="flex flex-col gap-1">
          {word.entries.map((entry, i) => (
            // Kaikki's English Wiktionary: parts of speech and glosses are English.
            <div key={i} lang="en" dir="ltr" className="flex flex-wrap self-start items-baseline gap-x-2">
              <dt className="text-xs text-muted italic">{entry.pos}</dt>
              <dd className="min-w-0 break-words">{entry.glosses.join('; ')}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
