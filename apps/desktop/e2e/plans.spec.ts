import type { Page } from '@playwright/test'
import type { RoadmapDTO, SessionDTO } from '@allemni/contract'
import { createPlan, expect, t, test, welcome, type RendererWindow } from './fixtures'

async function roadmap(page: Page): Promise<RoadmapDTO> {
  const r = await page.evaluate(() => (window as unknown as RendererWindow).allemni.getRoadmap())
  if (!r.ok) throw new Error(`getRoadmap failed: ${JSON.stringify(r.error)}`)
  return r.data
}

/** Today's session as main composes it. Composing persists nothing, so the spec may peek. */
async function peekSession(page: Page): Promise<SessionDTO> {
  const r = await page.evaluate(() => (window as unknown as RendererWindow).allemni.startSession())
  if (!r.ok) throw new Error(`startSession failed: ${JSON.stringify(r.error)}`)
  return r.data
}

test('first run: closing the New plan window leaves "Create your first plan", never an empty Today', async ({ launchApp }) => {
  const { page } = await launchApp()
  const main = page.getByRole('main')

  await welcome(page, 'en', 'Later')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(main.getByRole('heading', { name: t('en', 'today.empty.noPlan.title') })).toBeVisible()

  await main.getByRole('button', { name: t('en', 'today.empty.noPlan.action') }).click()
  await createPlan(page, 'en', { mode: 'new' })
})

test('"I know my level" A1: Today reviews the assumed A1 cards; a second "Test me" plan reaches placement', async ({
  launchApp,
}) => {
  const { page } = await launchApp({ fakeAi: true })
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')

  await welcome(page, 'en', 'Known')
  await createPlan(page, 'en', { mode: 'known', level: 'A1' })

  // Every A1 topic is assumed known (learning, under review), nothing above it is.
  const { levels } = await roadmap(page)
  const a1 = levels.find((l) => l.level === 'A1')?.nodes ?? []
  expect(a1.length).toBeGreaterThan(0)
  expect(a1.filter((n) => n.status !== 'learning').map((n) => n.nodeId)).toEqual([])
  expect(levels.filter((l) => l.level !== 'A1').flatMap((l) => l.nodes.filter((n) => n.status === 'learning'))).toEqual([])

  // Today's session opens with light reviews of those assumed A1 topics.
  const session = await peekSession(page)
  const cards = session.steps.flatMap((s) => (s.kind === 'reviews' ? s.cards : []))
  expect(cards.length).toBeGreaterThan(0)
  const assumedIds = new Set(a1.map((n) => n.nodeId))
  expect(cards.filter((c) => !assumedIds.has(c.nodeId))).toEqual([])
  const today = main.getByRole('region', { name: t('en', 'today.list.title'), exact: true }).getByRole('article').first()
  await expect(today.getByText(`Review · ${cards.length} due`, { exact: true })).toBeVisible()

  // A second plan from the sidebar, "Test me", runs the placement check.
  await page.getByRole('navigation', { name: t('en', 'common.nav.label') }).getByRole('button', { name: t('en', 'common.newPlan'), exact: true }).click()
  await createPlan(page, 'en', { mode: 'test' })
  await dialog.getByRole('button', { name: t('en', 'onboarding.placement.take'), exact: true }).click()
  await expect(dialog.getByRole('heading', { name: t('en', 'onboarding.placement.checkTitle') })).toBeVisible()
  await expect(dialog.getByText(/^A1 · 1 of \d+$/)).toBeVisible()

  // Leaving the check keeps the new plan beside the first, and what A1 had is not taken back.
  await dialog.getByRole('button', { name: t('en', 'onboarding.placement.start'), exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('button', { name: t('en', 'today.start') })).toBeVisible()
  const state = await page.evaluate(() => (window as unknown as RendererWindow).allemni.getAppState())
  expect(state.ok && state.data.plans.map((p) => p.startMode).toSorted()).toEqual(['known', 'test'])
  const after = await roadmap(page)
  const a1After = after.levels.find((l) => l.level === 'A1')?.nodes ?? []
  expect(a1After.filter((n) => n.status !== 'learning' && n.status !== 'mastered').map((n) => n.nodeId)).toEqual([])
})
