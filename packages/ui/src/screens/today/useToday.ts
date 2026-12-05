import { useQuery } from '@tanstack/react-query'
import { useApi } from '../../app/ApiProvider'

export const TODAY_KEY = ['today'] as const

/**
 * Every plan's day: on today or not, done, its steps and cards due. Today, the sidebar's badge and the phone share it.
 * A plan change, a settings change and a session's end refetch it with every other query but the running session.
 */
export function useToday() {
  const api = useApi()
  return useQuery({ queryKey: TODAY_KEY, queryFn: () => api.getToday() })
}
