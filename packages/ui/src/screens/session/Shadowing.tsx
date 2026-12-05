import { compareSpoken } from '@allemni/core'
import { useState } from 'react'
import { useTranslations } from 'use-intl'
import { PracticeMic } from '../../audio/PracticeMic'
import { cn } from '../../lib/cn'

export type ShadowingProps = {
  /** The line the learner repeats, in the target language. */
  expected: string
  lang: string
  /** With hands-free on, the mic opens by itself once this cue ends (see PracticeMic). */
  cue?: string
  className?: string
}

type Verdict = 'match' | 'close' | 'retry'

function verdict(score: number): Verdict {
  if (score >= 0.8) return 'match'
  return score >= 0.5 ? 'close' : 'retry'
}

/** Practice only: an attempt is compared and shown, never saved as evidence. */
export function Shadowing({ expected, lang, cue, className }: ShadowingProps) {
  const t = useTranslations('session.shadow')
  const [result, setResult] = useState<ReturnType<typeof compareSpoken> | null>(null)

  const said = result && verdict(result.score)
  return (
    <div className={cn('flex flex-col', className)}>
      <PracticeMic label={t('sayIt')} lang={lang} cue={cue} onText={(heard) => setResult(compareSpoken(expected, heard))} />
      <div role="status" className="flex flex-col gap-1 not-empty:mt-1">
        {result && said && (
          <>
            <p className={cn('text-sm font-medium text-pretty', said === 'match' ? 'text-ok' : 'text-warn')}>{t(said)}</p>
            <p lang={lang} dir="ltr" className="self-start text-md font-medium break-words">
              {result.words.map((word, i) => (
                <span key={i}>
                  {i > 0 && ' '}
                  {word.ok ? (
                    word.text
                  ) : (
                    <mark aria-label={t('missed', { word: word.text })} className="rounded-xs bg-warn-soft px-0.5 text-inherit underline decoration-warn decoration-2 underline-offset-3">
                      {word.text}
                    </mark>
                  )}
                </span>
              ))}
            </p>
          </>
        )}
      </div>
    </div>
  )
}
