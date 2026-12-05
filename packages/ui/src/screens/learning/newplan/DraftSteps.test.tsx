import type { PlanDraftDTO } from '@allemni/contract'
import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { renderApp } from '../../../test/renderApp'
import { DraftSteps } from './PlanDraftPanel'

// Only what the step rows read.
function draft(counts: PlanDraftDTO['counts']): PlanDraftDTO {
  return {
    kind: 'language',
    ladder: [],
    failure: null,
    missingCore: [],
    steps: (['sources', 'graph', 'critic', 'clips'] as const).map((id) => ({ id, status: 'done' })),
    counts,
  } as unknown as PlanDraftDTO
}

function rows(d: PlanDraftDTO) {
  renderApp({ screens: { today: () => <DraftSteps draft={d} /> } })
  return within(screen.getByRole('main')).findAllByRole('listitem')
}

describe('draft step chips', () => {
  test('what went well is green: sources checked, topics written, clips matched', async () => {
    const [sources, graph, critic, clips] = await rows(draft({ sources: 3, checked: 2, topics: 16, unverified: 0, clips: 5 }))
    expect(within(sources as HTMLElement).getByText('3 sources (2 checked)')).toHaveClass('text-ok')
    expect(within(graph as HTMLElement).getByText('16 topics')).toHaveClass('text-ok')
    expect(within(clips as HTMLElement).getByText('5 clips')).toHaveClass('text-ok')
    expect(critic).not.toHaveTextContent(/\d+ unverified/)
  })

  test('zeros and unchecked sources never look like success', async () => {
    const [sources, , critic, clips] = await rows(draft({ sources: 3, checked: 0, topics: 16, unverified: 2, clips: 0 }))
    const cited = within(sources as HTMLElement).getByText('3 sources')
    expect(cited).not.toHaveClass('text-ok')
    expect(sources).not.toHaveTextContent('checked')
    expect(within(critic as HTMLElement).getByText('2 unverified')).not.toHaveClass('text-ok')
    expect(clips).not.toHaveTextContent(/\d+ clips?/)
  })
})
