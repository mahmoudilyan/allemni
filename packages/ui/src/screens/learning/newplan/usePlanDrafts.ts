import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PlanDraftDTO } from '@allemni/contract'
import { useEffect } from 'react'
import { useApi } from '../../../app/ApiProvider'
import { useSurface } from '../../../app/useAppState'
import { eventsOf } from '../../library/Sources'

/** Drafts of plans not yet made (Today's cards). */
export const DRAFTS_KEY = ['planDrafts'] as const
/** One draft, live (the New plan window's Draft step). */
export const draftKey = (id: string) => ['planDraft', id] as const
/** A made plan's later rung being written (the plan page's ladder). */
export const rungDraftsKey = (planId: string) => ['planDrafts', 'plan', planId] as const

/** Every `plan.draft` event lands in the caches that hold that draft, so the window, Today and the ladder follow it live. */
function apply(queryClient: QueryClient, draft: PlanDraftDTO) {
  queryClient.setQueryData(draftKey(draft.id), draft)
  const key = draft.planId ? rungDraftsKey(draft.planId) : DRAFTS_KEY
  queryClient.setQueryData<PlanDraftDTO[]>(key, (list) => {
    if (!list) return list
    const rest = list.filter((d) => d.id !== draft.id)
    return draft.status === 'cancelled' ? rest : list.some((d) => d.id === draft.id) ? list.map((d) => (d.id === draft.id ? draft : d)) : [...rest, draft]
  })
}

/** Follows `plan.draft` events while mounted. A rung that finished writing changes the plan, so the plan's screens refetch. */
export function usePlanDraftEvents(): void {
  const api = useApi()
  const queryClient = useQueryClient()
  useEffect(
    () =>
      eventsOf(api)?.((event) => {
        if (event.type !== 'plan.draft') return
        apply(queryClient, event.draft)
        if (event.draft.planId && event.draft.status === 'ready') {
          void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' || q.queryKey[1] === 'preview' })
        }
      }),
    [api, queryClient],
  )
}

/** Drafts being written, ready or failed, before they are plans. Desktop only: the phone never writes plans. */
export function usePlanDrafts() {
  const api = useApi()
  const onMac = useSurface() === 'desktop'
  usePlanDraftEvents()
  return useQuery({ queryKey: DRAFTS_KEY, queryFn: () => api.listPlanDrafts(), enabled: onMac })
}

/** One draft, live. */
export function usePlanDraft(id: string | null) {
  const api = useApi()
  usePlanDraftEvents()
  return useQuery({ queryKey: draftKey(id ?? ''), queryFn: () => api.getPlanDraft({ id: id ?? '' }), enabled: id !== null })
}

/** The later rung being written for a made plan, if any. */
export function useRungDraft(planId: string, enabled: boolean) {
  const api = useApi()
  usePlanDraftEvents()
  const drafts = useQuery({ queryKey: rungDraftsKey(planId), queryFn: () => api.listPlanDrafts({ planId }), enabled })
  return drafts.data?.at(-1) ?? null
}

export { apply as applyDraft }
