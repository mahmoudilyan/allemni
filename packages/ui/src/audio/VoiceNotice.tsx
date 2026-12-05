import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { VoiceFallback } from '@allemni/contract'
import { useTranslations } from 'use-intl'
import { IconButton } from '../primitives'

/** Lives as long as the app's query client: one notice per app session. */
const VOICE_FALLBACK_KEY = ['voiceFallback'] as const
type FallbackFrom = 'elevenlabs' | 'google'
type FallbackNotice = { reason: VoiceFallback; from: FallbackFrom; dismissed: boolean }

/** The notice text for a clip that stood in for `from`; ElevenLabs keeps the original keys. */
export function voiceFallbackKey(reason: VoiceFallback, from: FallbackFrom = 'elevenlabs'): string {
  return from === 'google' ? `google.${reason}` : reason
}

/** Records the first fallback of the session; later ones stay quiet. */
export function noteVoiceFallback(queryClient: QueryClient, reason: VoiceFallback, from: FallbackFrom = 'elevenlabs'): void {
  if (queryClient.getQueryData(VOICE_FALLBACK_KEY)) return
  queryClient.setQueryData<FallbackNotice>(VOICE_FALLBACK_KEY, { reason, from, dismissed: false })
}

// The clip still plays in the Mac voice; this says once why it does not sound like the chosen one.
export function VoiceNotice() {
  const t = useTranslations('common.voiceFallback')
  const queryClient = useQueryClient()
  const notice = useQuery<FallbackNotice | null>({ queryKey: VOICE_FALLBACK_KEY, queryFn: () => null, enabled: false }).data

  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-end empty:hidden">
      {notice && !notice.dismissed && (
        <div className="pointer-events-auto flex max-w-md items-center gap-2 rounded-lg border border-transparent bg-card py-1.5 ps-4 pe-1.5 text-sm text-fg shadow-overlay">
          <p className="text-pretty">{t(voiceFallbackKey(notice.reason, notice.from))}</p>
          <IconButton
            icon="close"
            label={t('dismiss')}
            onClick={() => queryClient.setQueryData<FallbackNotice>(VOICE_FALLBACK_KEY, { ...notice, dismissed: true })}
          />
        </div>
      )}
    </div>
  )
}
