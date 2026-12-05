import { useQuery, type QueryClient } from '@tanstack/react-query'
import type { GuruRefDTO } from '@allemni/contract'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { APP_STATE_KEY, useAppState } from '../../app/useAppState'
import { SPEAK_KEY, VOICE_STATUS_KEY } from '../../audio/useAudio'

export const GURUS_KEY = ['gurus'] as const
export const guruKey = (id: string) => ['guru', id] as const
/** A Guru's own notebook; without a Guru, Library's notebook reads the active plan's. */
export const memoryKey = (guruId?: string) => (guruId ? (['memory', 'guru', guruId] as const) : (['memory'] as const))

export function useGurus() {
  const api = useApi()
  return useQuery({ queryKey: GURUS_KEY, queryFn: () => api.listGurus() })
}

export function useGuru(id: string | null) {
  const api = useApi()
  return useQuery({ queryKey: guruKey(id ?? ''), queryFn: () => api.getGuru({ id: id ?? '' }), enabled: id !== null })
}

/** The active plan's Guru, or null without a plan. */
export function useActiveGuru(): GuruRefDTO | null {
  const state = useAppState().data
  return state?.plans.find((p) => p.active)?.guru ?? null
}

/** The active plan's Guru by name, for copy that names who is speaking; "your Guru" without a plan. */
export function useGuruName(): string {
  const t = useTranslations('gurus')
  return useActiveGuru()?.name ?? t('fallbackName')
}

/**
 * The voice of the next clip may have changed: main picks it per call from the active plan's Guru, so every
 * clip url the renderer keeps is dropped, and the Gurus and plans are read again. Called after switching the
 * active plan, changing a plan's Guru, copying a preset and changing a Guru's voice.
 */
export async function invalidateGuruVoice(queryClient: QueryClient): Promise<void> {
  queryClient.removeQueries({ queryKey: SPEAK_KEY })
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: VOICE_STATUS_KEY }),
    queryClient.invalidateQueries({ queryKey: GURUS_KEY }),
    queryClient.invalidateQueries({ queryKey: ['guru'] }),
    queryClient.invalidateQueries({ queryKey: ['plans'] }),
    queryClient.invalidateQueries({ queryKey: APP_STATE_KEY }),
  ])
}
