import type { Page } from '@playwright/test'
import { type Graph, placementItems } from '@allemni/core'
import type { RoadmapDTO, SessionDTO } from '@allemni/contract'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onboardToPlacement, openNav, t, test, type RendererWindow } from './fixtures'

const SEED: Graph = JSON.parse(readFileSync(join(import.meta.dirname, '../../../packages/core/seed/tr-cefr.v1.json'), 'utf8'))

/** The answer to each item of a level, by its prompt. Placement items are deterministic, so the spec can know them. */
function answerKey(level: string): Map<string, string> {
  return new Map(placementItems(SEED, level, 'en').map((item) => [item.prompt, item.answer]))
}

/** Answers every item of the shown level: right from the key, or "I don't know" without one. */
async function answerLevel(page: Page, key: Map<string, string> | null): Promise<void> {
  const dialog = page.getByRole('dialog')
  const level = dialog.getByText(/ · 1 of /)
  await expect(level).toBeVisible()
  const total = Number((await level.innerText()).split(' of ').at(-1))
  for (let n = 1; n <= total; n++) {
    await expect(dialog.getByText(new RegExp(` · ${n} of ${total}$`))).toBeVisible()
    if (!key) {
      await dialog.getByRole('button', { name: t('en', 'onboarding.placement.item.dontKnow') }).click()
      continue
    }
    const options = dialog.getByRole('group', { name: t('en', 'onboarding.placement.item.options') })
    const prompt = await dialog.locator('section p.text-2xl').innerText()
    const answer = key.get(prompt)
    if (answer === undefined) throw new Error(`No answer for placement prompt ${prompt}`)
    if (await options.isVisible()) {
      await options.getByRole('button').filter({ has: page.getByText(answer, { exact: true }) }).click()
    } else {
      await dialog.getByRole('textbox').fill(answer)
      await dialog.getByRole('button', { name: t('en', 'onboarding.action.continue') }).click()
    }
  }
}

test('placement: pass A1 → A1 is learning, the first session has reviews and new topics', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true })
  const main = page.getByRole('main')

  // A "Test me" plan runs the placement check inside the New plan window.
  await onboardToPlacement(page, 'en', 'Placed')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: t('en', 'onboarding.placement.take') }).click()

  // A1 all right, then nothing known at A2: placement stops at A2.
  await answerLevel(page, answerKey('A1'))
  await answerLevel(page, null)
  await expect(dialog.getByRole('heading', { name: t('en', 'onboarding.placement.result.title') })).toBeVisible()
  await expect(dialog.getByText(t('en', 'onboarding.placement.result.level').replace('{level}', 'A2'))).toBeVisible()
  await dialog.getByRole('button', { name: t('en', 'onboarding.action.continue') }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('button', { name: t('en', 'today.start') })).toBeVisible()

  // Every A1 topic shows as learning on the roadmap.
  const roadmap = await page.evaluate(() => (window as unknown as RendererWindow).allemni.getRoadmap())
  expect(roadmap.ok).toBe(true)
  const levels = roadmap.ok ? (roadmap.data as RoadmapDTO).levels : []
  const a1 = levels.find((l) => l.level === 'A1')?.nodes ?? []
  expect(a1.length).toBe(SEED.nodes.filter((n) => n.level === 'A1').length)
  expect(a1.filter((n) => n.status !== 'learning').map((n) => n.nodeId)).toEqual([])
  await openNav(page, 'en', 'plan')
  await expect(main.getByRole('heading', { level: 1, name: 'Turkish' })).toBeVisible()

  // The first session reviews what placement assumed and introduces at least two new topics.
  const session = await page.evaluate(() => (window as unknown as RendererWindow).allemni.startSession())
  expect(session.ok).toBe(true)
  const steps = session.ok ? (session.data as SessionDTO).steps : []
  const reviews = steps.find((s) => s.kind === 'reviews')
  const fresh = steps.find((s) => s.kind === 'new')
  expect(reviews?.kind === 'reviews' ? reviews.cards.length : 0).toBeGreaterThan(0)
  expect(fresh?.kind === 'new' ? fresh.nodes.length : 0).toBeGreaterThanOrEqual(2)
  expect(fresh?.kind === 'new' ? fresh.nodes.every((n) => n.level !== 'A1') : false).toBe(true)
})
