import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import {
  answerExercise,
  completeOnboarding,
  createPlan,
  expect,
  fillLibrary,
  finishFirstSession,
  LIBRARY_FAKES,
  onboardToPlacement,
  openLesson,
  openNav,
  openSettings,
  playSession,
  reportTask,
  switchLanguage,
  t,
  test,
  todayStart,
  welcome,
  type NavItem,
} from './fixtures'

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']

/**
 * Each screen is audited once fully rendered; soft so one report lists every failing screen.
 * Only shown placeholders count: a closed disclosure may hold one that never loads until opened.
 */
async function audit(page: Page, screen: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0)
  // A dialog fading in has not reached its colors yet; contrast is judged on where it lands.
  // A cancelled animation rejects and a looping one never ends, so neither is waited for.
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)),
  )
  // Legacy mode runs axe in the page itself; the default opens a blank page, which Electron cannot create.
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).setLegacyMode().analyze()
  expect.soft(violations, `${screen} has axe violations`).toEqual([])
}

/** The page title each sidebar item opens on; a plan is titled by its language. */
function pageTitle(locale: Locale, item: Exclude<NavItem, 'today'>): string {
  if (item === 'plan') return new Intl.DisplayNames([locale], { type: 'language' }).of('tr') ?? 'tr'
  return t(locale, item === 'settings' ? 'settings.title' : `common.nav.${item}`)
}

async function open(page: Page, locale: Locale, item: Exclude<NavItem, 'today'>): Promise<void> {
  await openNav(page, locale, item)
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: pageTitle(locale, item) })).toBeVisible()
}

for (const locale of ['en', 'ar'] as const) {
  test(`axe: every screen passes WCAG 2.2 AA in ${locale}`, async ({ launchApp }) => {
    const { page } = await launchApp()
    const main = page.getByRole('main')

    await switchLanguage(page, locale)
    await expect(main.getByRole('heading', { name: t(locale, 'welcome.title') })).toBeVisible()
    await audit(page, 'welcome')
    await welcome(page, locale, 'Test', () => audit(page, 'welcome: ai'))
    await createPlan(page, locale, { mode: 'known', level: 'A1' }, (step) => audit(page, `new plan: ${step}`))
    await audit(page, 'today')

    await finishFirstSession(page, locale)
    await todayStart(page, locale).click()
    await main.getByRole('button', { name: t(locale, 'session.review.show') }).click()
    await expect(main.getByRole('button', { name: t(locale, 'session.review.knew') })).toBeVisible()
    await audit(page, 'session (review)')
    await page.getByRole('banner').getByRole('button', { name: t(locale, 'common.leaveSession') }).click()

    for (const item of ['learning', 'library', 'talk', 'plan', 'progress', 'settings'] as const) {
      await open(page, locale, item)
      await audit(page, item)
    }
    for (const settingsPage of ['language', 'voice', 'phone'] as const) {
      await openSettings(page, locale, settingsPage)
      await audit(page, `settings: ${settingsPage}`)
    }
  })
}

for (const locale of ['en', 'ar'] as const) {
  test(`axe: the AI screens pass WCAG 2.2 AA in ${locale}`, async ({ launchApp }) => {
    const { page } = await launchApp({ fakeAi: true })
    const main = page.getByRole('main')
    const button = (key: string) => main.getByRole('button', { name: t(locale, key), exact: true })
    const dialog = page.getByRole('dialog')

    await onboardToPlacement(page, locale, 'Test')
    await audit(page, 'placement intro')
    await dialog.getByRole('button', { name: t(locale, 'onboarding.placement.take'), exact: true }).click()
    await expect(dialog.getByRole('heading', { name: t(locale, 'onboarding.placement.checkTitle') })).toBeVisible()
    await audit(page, 'placement item')
    await dialog.getByRole('button', { name: t(locale, 'onboarding.placement.start'), exact: true }).click()
    await expect(button('today.start')).toBeVisible()

    await finishFirstSession(page, locale)
    await todayStart(page, locale).click()
    await playSession(page, locale, {
      async practice() {
        await audit(page, 'practice')
        let answered = await answerExercise(page, locale)
        while (answered.more) answered = await answerExercise(page, locale)
      },
      async talk() {
        await audit(page, 'talk')
        await main.getByRole('textbox', { name: t(locale, 'session.talk.message') }).fill('Bir cay lütfen.')
        await button('session.talk.send').click()
        await expect(main.getByRole('log').getByRole('listitem')).toBeVisible()
        await audit(page, 'talk with a saved mistake')
        await button('session.talk.finish').click()
      },
      async task() {
        await audit(page, 'task')
        await reportTask(page, locale)
      },
    })
    await audit(page, 'session done')
    await button('session.done.home').click()

    await open(page, locale, 'plan')
    await button('roadmap.quickCheck.open').first().click()
    await expect(dialog.getByRole('heading', { name: t(locale, 'roadmap.quickCheck.title') })).toBeVisible()
    await audit(page, 'quick check')
    await dialog.getByRole('button', { name: t(locale, 'roadmap.quickCheck.close'), exact: true }).first().click()
    await expect(dialog).toBeHidden()
    await open(page, locale, 'progress')
    await expect(main.getByRole('heading', { name: t(locale, 'progress.weekly.heading') })).toBeVisible()
    await audit(page, 'progress with weekly review')
    await openSettings(page, locale, 'ai')
    await audit(page, 'settings: AI')
    await openSettings(page, locale, 'tutorMemory')
    await main.getByText(t(locale, 'settings.tutorMemory.preview')).click()
    await audit(page, 'settings: tutor memory')
  })
}

for (const locale of ['en', 'ar'] as const) {
  test(`axe: the Library with materials, its dialogs and a lesson with clips pass WCAG 2.2 AA in ${locale}`, async ({ launchApp }) => {
    test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the library fakes')
    const { page } = await launchApp(LIBRARY_FAKES)
    const main = page.getByRole('main')
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.abort())

    await completeOnboarding(page, locale, 'Test')
    await fillLibrary(page, locale, (name) => audit(page, `library: ${name} window`))
    // The pointer is left where the YouTube window's Add button was, over a table row; audit the rows at rest.
    await page.mouse.move(0, 0)
    await audit(page, 'library with materials and search results')
    await openLesson(page, locale, () => audit(page, 'lesson: quick guess'))
    await expect(main.getByRole('button', { name: t(locale, 'session.clips.play'), exact: true }).first()).toBeVisible()
    await audit(page, 'lesson with clips')
  })
}
