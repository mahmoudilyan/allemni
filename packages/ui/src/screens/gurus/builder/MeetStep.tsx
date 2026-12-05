import { useQuery } from '@tanstack/react-query'
import type { GreetGuruInput, GuruGreetingDTO } from '@allemni/contract'
import { SKILLS, type Locale } from '@allemni/core'
import { useTranslations } from 'use-intl'
import { useApi } from '../../../app/ApiProvider'
import { AudioButton } from '../../../audio/AudioButton'
import { Avatar } from '../../../primitives'
import { PreviewButton } from '../GuruVoiceTab'
import { useSpeaksLabel } from './CallingStep'
import { toInput, type Draft } from './draft'

const RTL = new Set(['ar', 'fa', 'he', 'ur'])

/** Step 6: who the learner made, and how they greet. One greeting, no try-out chat (Plan 16 makes Talk a chat). */
export function MeetStep({ draft, sources, locale }: { draft: Draft; sources: number; locale: Locale }) {
  const t = useTranslations('gurus.make.meet')
  const api = useApi()
  const speaksLabel = useSpeaksLabel()
  const { name, role, personality, speaks, explainsIn, correction } = toInput(draft)
  const input: GreetGuruInput = { name, role, personality, speaks, explainsIn, correction }
  const greeting = useQuery({
    queryKey: ['greetGuru', input],
    queryFn: () => api.greetGuru(input),
    retry: false,
    staleTime: Infinity,
  })
  // Without an answer the greeting is the template, in the interface language.
  const shown: GuruGreetingDTO | undefined = greeting.isError ? { text: t('fallback', { name }), lang: locale, generated: false } : greeting.data
  const method = draft.skills.find((s) => s.kind === 'method')
  const methodName = method ? (SKILLS.find((s) => s.id === method.id)?.name[locale] ?? method.id) : t('noMethod')
  const lang = speaks[0] ?? 'tr'

  return (
    <>
      <div className="flex items-center gap-3.5">
        <Avatar face={draft.face} color={draft.color} size="lg" />
        <div className="flex min-w-0 flex-col">
          <b className="font-semibold">
            <bdi>{role}</bdi>
          </b>
          <span className="text-sm text-muted text-pretty">
            {t('summary', {
              speaks: speaksLabel(lang, explainsIn),
              method: methodName,
              sources,
              voice: t(`voice.${draft.voice?.provider ?? 'settings'}`),
            })}
          </span>
        </div>
      </div>
      <div className="flex items-start gap-2.5">
        <Avatar face={draft.face} color={draft.color} size="sm" className="mt-0.5" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            <bdi>{name}</bdi>
          </span>
          {shown ? (
            <div className="flex items-start gap-2">
              <p
                dir={RTL.has(shown.lang) ? 'rtl' : 'ltr'}
                lang={shown.lang}
                className="m-0 min-w-0 rounded-xl rounded-ss-sm bg-sunken px-3.5 py-2.5 text-md text-pretty"
              >
                {shown.text}
              </p>
              {draft.voice ? (
                <PreviewButton voice={draft.voice} lang={lang} name={name} round />
              ) : (
                <AudioButton text={shown.text} />
              )}
            </div>
          ) : (
            <div aria-busy="true" aria-label={t('greeting', { name })} className="h-11 max-w-80 rounded-xl rounded-ss-sm bg-sunken motion-safe:animate-pulse" />
          )}
        </div>
      </div>
    </>
  )
}
