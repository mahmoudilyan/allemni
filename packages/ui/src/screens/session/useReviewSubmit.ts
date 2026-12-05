import type { AttemptOutcome } from '@allemni/core'
import { useRef, useState } from 'react'
import { useApi } from '../../app/ApiProvider'

// One submissionId per shown card, so a retry after a network error is idempotent on the server.
// A press while a request is in flight joins that request instead of sending another, so callers
// must make their success path idempotent (advance to a fixed index, never "index + 1" of state).
export function useReviewSubmit(): { submit(cardId: string, outcome: AttemptOutcome): Promise<void>; pending: boolean } {
  const api = useApi()
  const [pending, setPending] = useState(false)
  const inFlight = useRef<Promise<void> | null>(null)
  const submission = useRef<{ cardId: string; id: string } | null>(null)

  function submit(cardId: string, outcome: AttemptOutcome): Promise<void> {
    if (inFlight.current) return inFlight.current
    if (submission.current?.cardId !== cardId) submission.current = { cardId, id: crypto.randomUUID() }
    // `duplicate: true` means the server already applied this answer, which is success here.
    const request = api
      .submitReview({ submissionId: submission.current.id, cardId, outcome })
      .then(() => undefined)
      .finally(() => {
        inFlight.current = null
        setPending(false)
      })
    inFlight.current = request
    setPending(true)
    return request
  }

  return { submit, pending }
}
