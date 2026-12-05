import type { AchievementDTO, ProgressDTO, RoadmapDTO } from '@allemni/contract'
import { renderHook, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { IntlProvider, useTranslations } from 'use-intl'
import { afterEach, describe, expect, test } from 'vitest'
import { loadMessages } from '../../i18n/messages'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { achievementLabel } from './achievementLabel'
import { Progress } from './Progress'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const LEVEL: AchievementDTO = { key: 'level_complete:A1', kind: 'level_complete', ref: 'A1', title: null, unlockedAt: '2026-11-01T10:00:00.000Z' }
const CAN_DO: AchievementDTO = {
  key: 'can_do:tr.a1.can-do.greet',
  kind: 'can_do',
  ref: 'tr.a1.can-do.greet',
  title: { en: 'Greet someone' },
  unlockedAt: '2026-11-05T10:00:00.000Z',
}
const TASK: AchievementDTO = {
  key: 'task_done:tr.a1.task.order-tea',
  kind: 'task_done',
  ref: 'tr.a1.task.order-tea',
  title: { en: 'Order tea at a café' },
  unlockedAt: '2026-11-03T10:00:00.000Z',
}

const BASE: ProgressDTO = {
  pace: { status: 'on_track', requiredPerWeek: 2, actualPerWeek: 2, remaining: 10, projectedFinish: '2027-03-04T12:00:00.000Z' },
  mastered: 4,
  inGoal: 14,
  achievements: [],
  newlyUnlocked: [],
}

const node = (id: string, level: string, status: RoadmapDTO['levels'][number]['nodes'][number]['status']) => ({
  nodeId: id,
  title: { en: id },
  type: 'grammar' as const,
  level,
  verified: true,
  status,
})

const ROADMAP: RoadmapDTO = {
  targetLevel: 'A2',
  levels: [
    { level: 'A1', nodes: [node('a', 'A1', 'mastered'), node('b', 'A1', 'mastered'), node('c', 'A1', 'learning')] },
    { level: 'A2', nodes: [node('d', 'A2', 'locked'), node('e', 'A2', 'locked')] },
  ],
}

function renderProgress(
  progress: Omit<Partial<ProgressDTO>, 'pace'> & { pace?: Partial<ProgressDTO['pace']> } = {},
  opts: { arabic?: boolean; roadmap?: RoadmapDTO } = {},
) {
  const data: ProgressDTO = { ...BASE, ...progress, pace: { ...BASE.pace, ...progress.pace } }
  const user = opts.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, explanationLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({ getProgress: async () => data, getRoadmap: async () => opts.roadmap ?? ROADMAP }, { user })
  return renderApp({ api, screens: { today: Progress } })
}

describe('Progress', () => {
  test('shows mastered of in-goal count', async () => {
    renderProgress()
    expect(await screen.findByText('4 of 14 topics mastered')).toBeInTheDocument()
  })

  test('behind status sentence includes required and actual per week formatted with Western digits in ar', async () => {
    renderProgress({ pace: { status: 'behind', requiredPerWeek: 3.25, actualPerWeek: 1.5 } }, { arabic: true })
    const sentence = await screen.findByText((text) => text.includes('3.3') && text.includes('1.5'))
    expect(sentence.textContent).not.toMatch(/[٠-٩]/)
    expect(sentence.textContent).toMatch(/[؀-ۿ]/)
  })

  test('each level of the plan shows its own mastered count and bar', async () => {
    renderProgress()
    const levels = within(await screen.findByRole('region', { name: 'Levels' }))
    expect(await levels.findByRole('progressbar', { name: 'A1: 2 of 3 mastered' })).toHaveAttribute('aria-valuenow', '67')
    expect(levels.getByRole('progressbar', { name: 'A2: 0 of 2 mastered' })).toHaveAttribute('aria-valuenow', '0')
    expect(levels.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['A1', 'A2'])
  })

  test('behind status sentence in English', async () => {
    renderProgress({ pace: { status: 'behind', requiredPerWeek: 3, actualPerWeek: 1.5 } })
    expect(await screen.findByText('Behind: about 3 topics a week needed, you’re doing 1.5')).toBeInTheDocument()
  })

  test('projectedFinish shows a formatted date line', async () => {
    renderProgress()
    expect(await screen.findByText('At this pace, you’ll finish around March 4, 2027')).toBeInTheDocument()
  })

  test('projectedFinish null hides the date line', async () => {
    renderProgress({ pace: { status: 'no_deadline', requiredPerWeek: null, projectedFinish: null } })
    expect(await screen.findByText('No deadline set')).toBeInTheDocument()
    expect(screen.queryByText(/At this pace/)).not.toBeInTheDocument()
  })

  test('achievement labels for all three kinds', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <IntlProvider locale="en" messages={loadMessages('en')}>
        {children}
      </IntlProvider>
    )
    const t = renderHook(() => useTranslations('progress'), { wrapper }).result.current
    expect(achievementLabel(LEVEL, t, 'en')).toBe('A1 complete')
    expect(achievementLabel(CAN_DO, t, 'en')).toBe('Proved: Greet someone')
    expect(achievementLabel(TASK, t, 'en')).toBe('Done in real life: Order tea at a café')
  })

  test('achievements are listed newest first, English titles marked lang=en in Arabic', async () => {
    renderProgress({ achievements: [LEVEL, CAN_DO, TASK] }, { arabic: true })
    const list = await screen.findByRole('list', { name: 'الإنجازات' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((li) => li.querySelector('[lang="en"]')?.textContent ?? 'level')).toEqual([
      'Greet someone',
      'Order tea at a café',
      'level',
    ])
  })

  test('empty achievements explain how they are earned', async () => {
    renderProgress()
    expect(await screen.findByText('Achievements appear when you prove a skill, not for opening the app.')).toBeInTheDocument()
  })

  test('no element text matches /streak|سلسلة/i', async () => {
    for (const arabic of [false, true]) {
      const { unmount } = renderProgress({ achievements: [LEVEL, CAN_DO, TASK] }, { arabic })
      await screen.findByRole('heading', { level: 1 })
      await screen.findAllByRole('listitem')
      expect(document.body.textContent).not.toMatch(/streak|سلسلة/i)
      unmount()
    }
  })
})
