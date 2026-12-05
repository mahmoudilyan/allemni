import { useQuery } from '@tanstack/react-query'
import type { MouseEvent } from 'react'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../../app/ApiProvider'
import { useVoiceSettings } from '../../../audio/useAudio'
import { CHOICE_RADIO, cn } from '../../../primitives'
import { ELEVENLABS_VOICES_KEY, GOOGLE_VOICES_KEY } from '../../settings/VoiceSection'
import { settingsHref } from '../../settings/Settings'
import { googleLang, PreviewButton, sameVoice, useVoiceOptions } from '../GuruVoiceTab'
import type { StepProps } from './draft'

/** Step 5: the voice the Guru speaks in. The Settings voice first; Google and ElevenLabs voices when their keys are saved. */
export function VoiceStep({ draft, dispatch, onSettings }: Pick<StepProps, 'draft' | 'dispatch'> & { onSettings(): void }) {
  const t = useTranslations('gurus.make.voice')
  const api = useApi()
  const settings = useVoiceSettings()
  const legendId = useId()
  const lang = draft.speaks[0] ?? 'tr'
  const google = useQuery({ queryKey: GOOGLE_VOICES_KEY, queryFn: () => api.listGoogleVoices(), enabled: Boolean(settings?.googleKeySet) })
  const eleven = useQuery({ queryKey: ELEVENLABS_VOICES_KEY, queryFn: () => api.listElevenLabsVoices(), enabled: Boolean(settings?.keySaved) })
  const options = useVoiceOptions(
    settings?.googleKeySet ? (google.data ?? []).filter((v) => googleLang(v.id) === lang.split('-')[0]) : [],
    settings?.keySaved ? (eleven.data ?? []) : [],
  )

  function openSettings(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    onSettings()
  }

  return (
    <>
      <fieldset role="radiogroup" aria-labelledby={legendId} className="m-0 border-0 p-0">
        <legend id={legendId} className="sr-only">
          {t('group')}
        </legend>
        <div className="grid gap-2.5 desk:grid-cols-2">
          {options.map((o) => (
            <div key={o.key} className={cn(CHOICE_RADIO, 'items-center py-2.5')}>
              <label className="flex min-w-0 flex-1 cursor-pointer flex-col">
                <input
                  type="radio"
                  name={legendId}
                  checked={sameVoice(draft.voice, o.voice)}
                  onChange={() => dispatch({ type: 'set', patch: { voice: o.voice } })}
                  className="sr-only"
                />
                <bdi className="font-semibold">{o.label}</bdi>
                {o.detail && <span className="text-sm text-muted">{o.detail}</span>}
              </label>
              {o.voice && o.preview && <PreviewButton voice={o.voice} lang={lang} name={o.preview} round />}
            </div>
          ))}
        </div>
      </fieldset>
      {settings && !settings.googleKeySet && !settings.keySaved && (
        <p className="m-0 text-sm text-muted text-pretty">
          {t.rich('noKeys', {
            link: (chunks) => (
              <a href={settingsHref('voice')} onClick={openSettings} className="font-medium text-accent hover:underline">
                {chunks}
              </a>
            ),
          })}
        </p>
      )}
    </>
  )
}
