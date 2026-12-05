import type { Page } from '@playwright/test'
import { expect, expectLocale, openNav, switchLanguage, t, test, type NavItem } from './fixtures'

// Review Focus 1, Arabic + phone width together: at 360 px in Arabic the sidebar is a drawer that
// slides in from the right, no screen scrolls sideways, and Turkish text stays left-to-right.

const WIDTH = 360
const SCREENS: NavItem[] = ['today', 'learning', 'plan', 'watch', 'library', 'talk', 'progress', 'settings']

async function expectNoSidewaysScroll(page: Page, screen: string): Promise<void> {
  const overflow = await page.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ...[...document.querySelectorAll('main, main *')].map((el) => {
        const style = getComputedStyle(el)
        // Only boxes that scroll sideways on their own count; a clipped box hides, it does not scroll.
        return style.overflowX === 'auto' || style.overflowX === 'scroll' || el.tagName === 'MAIN' ? el.scrollWidth - el.clientWidth : 0
      }),
    ),
  )
  expect.soft(overflow, `${screen} scrolls sideways at ${WIDTH} px`).toBeLessThanOrEqual(0)
}

async function expectTurkishLtr(page: Page, screen: string): Promise<void> {
  const wrong = await page.evaluate(() =>
    [...document.querySelectorAll('main [lang="tr"]')].filter((el) => getComputedStyle(el).direction !== 'ltr').map((el) => el.textContent),
  )
  expect.soft(wrong, `${screen}: Turkish shown right-to-left`).toEqual([])
}

test('Arabic at 360 px: drawer from the right, no sideways scroll, Turkish left-to-right', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true })
  await switchLanguage(page, 'ar')
  await expectLocale(page, 'ar')
  await page.setViewportSize({ width: WIDTH, height: 800 })

  const menu = page.getByRole('button', { name: t('ar', 'common.nav.menu'), exact: true })
  const sidebar = page.getByRole('navigation', { name: t('ar', 'common.nav.label') })

  for (const screen of SCREENS) {
    await menu.click()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    // Wait for the slide to finish, then the drawer hugs the right edge: the window's, or the page
    // scrollbar's when a taller Today (setup card, phrase of the day) shows one.
    const edge = await page.evaluate(() => document.documentElement.clientWidth)
    await expect
      .poll(async () => {
        const box = await sidebar.boundingBox()
        return box ? Math.round(box.x + box.width) : -1
      }, { message: 'the drawer sits on the right edge' })
      .toBe(edge)
    expect((await sidebar.boundingBox())?.x ?? 0, 'the drawer leaves a strip of page on the left').toBeGreaterThan(0)

    await openNav(page, 'ar', screen)
    await expect(menu, `navigating to ${screen} closes the drawer`).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0)
    await expectNoSidewaysScroll(page, screen)
    await expectTurkishLtr(page, screen)
  }

  // The session screens too: focus mode, no drawer, Turkish cards.
  await menu.click()
  await openNav(page, 'ar', 'today')
  await page.getByRole('main').getByRole('button', { name: t('ar', 'today.start'), exact: true }).click()
  await expect(page.getByRole('main').locator('[lang="tr"]').first()).toBeVisible()
  await expect(menu).toBeHidden()
  await expectNoSidewaysScroll(page, 'session')
  await expectTurkishLtr(page, 'session')
})
