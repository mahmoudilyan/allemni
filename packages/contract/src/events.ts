import type { PlanDraftDTO, SetupStepDTO, UpdateStatusDTO } from './dto'

/** Pushed from main to the renderer on one channel. A `talk.delta` carries only the new text. */
export type AppEvent =
  | { type: 'talk.delta'; threadId: string; text: string }
  | { type: 'pregen.progress'; done: number; total: number }
  | { type: 'stt.download'; done: number; total: number; status: 'running' | 'ok' | 'failed' }
  | {
      type: 'library.progress'
      sourceId: string
      phase: 'download' | 'parse' | 'embed'
      done: number
      total: number
      status: 'running' | 'ok' | 'failed'
    }
  | { type: 'embed.download'; done: number; total: number; status: 'running' | 'ok' | 'failed' }
  /** Every change to a plan's background setup, with all its steps. */
  | { type: 'plan.setup'; goalId: string; steps: SetupStepDTO[] }
  /** Every change to a plan being written, whole. */
  | { type: 'plan.draft'; draft: PlanDraftDTO }
  /** Data changed on another surface (Mac or phone); refetch what this scope covers. */
  | { type: 'data.changed'; scope: 'session' | 'progress' | 'settings' | 'library' }
  /** The update check found a newer release, or it was dismissed. Mac only. */
  | { type: 'update.status'; status: UpdateStatusDTO }

export const EVENT_CHANNEL = 'allemni:event'

export interface AllemniEvents {
  /** Returns the unsubscribe function. */
  onEvent(listener: (event: AppEvent) => void): () => void
}
