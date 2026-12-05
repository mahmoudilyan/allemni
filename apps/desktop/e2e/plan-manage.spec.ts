import type { Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import { completeOnboarding, createPlan, expect, openNav, t, test, type RendererWindow } from './fixtures'

// Review Focus 4 at phone width, where the sidebar is a drawer and each plan's "⋯" always shows.

const NAMES: Record<Locale, { learner: string; plan: string }> = {
  en: { learner: 'Planner', plan: 'Café Turkish' },
  ar: { learner: 'مخطط', plan: 'تركية المقهى' },
}

function nav(page: Page, locale: Locale) {
  return page.getByRole('navigation', { name: t(locale, 'common.nav.label') })
}

/** The drawer, opened when it is closed. */
async function openDrawer(page: Page, locale: Locale): Promise<void> {
  const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
  await expect(nav(page, locale)).toBeVisible()
}

async function planAction(page: Page, locale: Locale, plan: string, action: 'rename' | 'delete'): Promise<void> {
  await openDrawer(page, locale)
  // Two plans may share a name; the first row is the older plan.
  await nav(page, locale).getByRole('button', { name: t(locale, 'learning.manage.actions').replace('{plan}', plan), exact: true }).first().click()
  await page.getByRole('menu').getByRole('menuitem', { name: t(locale, `learning.manage.${action}`), exact: true }).click()
}

async function deletePlan(page: Page, locale: Locale, plan: string): Promise<void> {
  await planAction(page, locale, plan, 'delete')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.manage.deleteDialog.title').replace('{plan}', plan) })).toBeVisible()
  await dialog.getByRole('button', { name: t(locale, 'learning.manage.deleteDialog.confirm'), exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function plans(page: Page): Promise<{ name: string; active: boolean }[]> {
  const r = await page.evaluate(() => (window as unknown as RendererWindow).allemni.getAppState())
  if (!r.ok) throw new Error(`getAppState failed: ${JSON.stringify(r.error)}`)
  return r.data.plans.map((p) => ({ name: p.name, active: p.active }))
}

for (const locale of ['en', 'ar'] as const) {
  test(`plans at 390 px in ${locale}: rename in the sidebar, delete the active plan, then the last`, async ({ launchApp }) => {
    const { page } = await launchApp()
    const main = page.getByRole('main')
    const turkish = new Intl.DisplayNames([locale], { type: 'language' }).of('tr') ?? 'tr'
    const { learner, plan } = NAMES[locale]
    await page.setViewportSize({ width: 390, height: 844 })
    await completeOnboarding(page, locale, learner)

    await planAction(page, locale, turkish, 'rename')
    const field = nav(page, locale).getByRole('textbox', { name: t(locale, 'learning.manage.nameLabel') })
    await field.fill(plan)
    await field.press('Enter')
    await expect(nav(page, locale).getByRole('button', { name: new RegExp(`^${plan}`) })).toBeVisible()
    expect(await plans(page)).toEqual([{ name: plan, active: true }])

    // A second plan keeps the one in progress (Plan 14); opening it from the sidebar makes it the active one.
    await nav(page, locale).getByRole('button', { name: t(locale, 'common.newPlan'), exact: true }).click()
    await createPlan(page, locale, { mode: 'known', level: 'A1' })
    expect((await plans(page)).find((p) => p.active)?.name).toBe(plan)
    await openDrawer(page, locale)
    await openNav(page, locale, 'plan')
    await expect.poll(async () => (await plans(page)).find((p) => p.active)?.name).toBe(turkish)

    // Deleting the active plan hands over to the one left.
    await deletePlan(page, locale, turkish)
    expect(await plans(page)).toEqual([{ name: plan, active: true }])
    await openDrawer(page, locale)
    await openNav(page, locale, 'today')
    await expect(main.getByRole('button', { name: t(locale, 'today.start') })).toBeVisible()

    // Deleting the last plan leaves "Create your first plan", never an empty Today.
    await deletePlan(page, locale, plan)
    expect(await plans(page)).toEqual([])
    await expect(main.getByRole('heading', { name: t(locale, 'today.empty.noPlan.title') })).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'the page scrolls sideways at 390 px').toBeLessThanOrEqual(0)
  })
}
