import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { LocaleProvider } from '../../i18n/LocaleProvider'
import { JobSteps } from './JobSteps'

afterEach(cleanup)

const steps = [
  { id: 'sources', status: 'done' as const, done: 3, total: 3 },
  { id: 'graph', status: 'running' as const, done: 2, total: 8 },
  { id: 'critic', status: 'pending' as const },
  { id: 'clips', status: 'failed' as const, error: 'budget' },
  { id: 'match', status: 'skipped' as const },
]

function renderSteps() {
  return render(
    <LocaleProvider locale="en">
      <JobSteps
        steps={steps}
        label={(s) => `Title ${s.id}`}
        detail={(s) => `Detail ${s.id}`}
        aside={(s) => (s.status === 'done' ? <span>3 sources</span> : null)}
      />
    </LocaleProvider>,
  )
}

describe('JobSteps', () => {
  test('one row per step: title, the status in words, the detail and what the caller puts aside', () => {
    renderSteps()
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect(within(rows[0] as HTMLElement).getByRole('heading', { level: 3, name: 'Title sources' })).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent('Done')
    expect(rows[0]).toHaveTextContent('3 sources')
    expect(rows[1]).toHaveTextContent('In progress')
    expect(rows[2]).toHaveTextContent('Waiting')
    expect(rows[3]).toHaveTextContent('Failed')
    expect(rows[3]).toHaveTextContent('Detail clips')
    expect(rows[4]).toHaveTextContent('Skipped')
  })

  test('a running counted step shows its progress; a failed one says why in the warning colour', () => {
    renderSteps()
    expect(screen.getByRole('progressbar', { name: 'Title graph' })).toHaveAttribute('aria-valuenow', '25')
    expect(screen.getAllByRole('progressbar')).toHaveLength(1)
    expect(screen.getByText('Detail clips')).toHaveClass('text-warn')
  })
})
