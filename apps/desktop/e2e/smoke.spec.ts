import { PGlite } from '@electric-sql/pglite'
import { completeOnboarding, expect, expectLocale, playSession, switchLanguage, t, test, todayStart, type RendererWindow } from './fixtures'

test('first run → session → review → switch to Arabic', async ({ launchApp }) => {
  const first = await launchApp()
  const { page, dataDir } = first
  const main = page.getByRole('main')

  // 1. First run, left to right: Welcome.
  await expect(main.getByRole('heading', { name: t('en', 'welcome.title') })).toBeVisible()
  await expectLocale(page, 'en')

  // 2. English, "Test", a new learner's plan: Turkish to A2, 20 min.
  await completeOnboarding(page, 'en', 'Test')

  // 3. The alphabet first, then the topics it unlocks, then the honest short-session line.
  await main.getByRole('button', { name: t('en', 'today.start') }).click()
  await expect(main.getByRole('heading', { name: 'Turkish alphabet and letter-sound mapping' })).toBeVisible()
  await playSession(page, 'en')
  await expect(main.getByText(t('en', 'session.done.short'))).toBeVisible()
  await main.getByRole('button', { name: t('en', 'session.done.home') }).click()

  // 4. Switch from the sidebar: no reload, and the sidebar moves to the right.
  await page.evaluate(() => {
    ;(window as unknown as RendererWindow).__marker = 1
  })
  await switchLanguage(page, 'ar')
  await expectLocale(page, 'ar')
  expect(await page.evaluate(() => (window as unknown as RendererWindow).__marker)).toBe(1)
  const sidebarBox = await page.getByRole('navigation', { name: t('ar', 'common.nav.label') }).boundingBox()
  const mainBox = await main.boundingBox()
  expect(sidebarBox).not.toBeNull()
  expect(mainBox).not.toBeNull()
  expect(sidebarBox?.x ?? -Infinity).toBeGreaterThan(mainBox?.x ?? Infinity)

  // 5. The learned topics' cards are now due, mixed across topics (interleaved, so no fixed order);
  // an English gloss keeps its language inside Arabic.
  await todayStart(page, 'ar').click()
  const review = main.getByRole('region', { name: t('ar', 'session.review.title') })
  await main.getByRole('button', { name: t('ar', 'session.review.show') }).click()
  await main.getByRole('button', { name: t('ar', 'session.review.knew') }).click()
  await main.getByRole('button', { name: t('ar', 'session.review.show') }).click()
  await expect(review.locator('[lang="en"]').first()).toBeVisible()
  await expect(main.getByRole('button', { name: t('ar', 'session.review.knew') })).toBeVisible()

  // 6. Relaunch on the same data: no first run, still Arabic, the seed imported once.
  await first.app.close()
  const second = await launchApp({ dataDir })
  await expect(todayStart(second.page, 'ar')).toBeVisible()
  await expectLocale(second.page, 'ar')
  const state = await second.page.evaluate(() => (window as unknown as RendererWindow).allemni.getAppState())
  expect(state).toMatchObject({ ok: true, data: { user: { displayName: 'Test', uiLocale: 'ar', explanationLocale: 'ar' } } })
  await second.app.close()

  const db = new PGlite(dataDir)
  try {
    const { rows } = await db.query<{ count: number }>('select count(*)::int as count from graphs')
    expect(rows[0]?.count).toBe(1)
  } finally {
    await db.close()
  }
})
