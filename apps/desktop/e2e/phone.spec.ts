import AxeBuilder from '@axe-core/playwright'
import { chromium, devices, type Browser, type BrowserContext, type Page } from '@playwright/test'
import type { SessionDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import {
  completeOnboarding,
  expect,
  expectLocale,
  finishFirstSession,
  openNav,
  openSettings,
  switchLanguage,
  t,
  test,
  todayStart,
  type RendererWindow,
} from './fixtures'

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app always goes through Tailscale')

const PHONE_URL = 'http://127.0.0.1:47821'
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']

let browser: Browser
test.beforeAll(async () => {
  browser = await chromium.launch()
})
test.afterAll(async () => {
  await browser?.close()
})

/** A fresh iPhone 14 with no cookies: unpaired until it redeems a code. */
async function newPhone(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' })
  return { context, page: await context.newPage() }
}

async function audit(page: Page, screen: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0)
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
  expect.soft(violations, `${screen} has axe violations`).toEqual([])
}

async function expectNoHorizontalScroll(page: Page, screen: string): Promise<void> {
  const size = page.viewportSize()
  await page.setViewportSize({ width: 360, height: size?.height ?? 800 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect.soft(overflow, `${screen} scrolls sideways at 360 px`).toBeLessThanOrEqual(0)
  if (size) await page.setViewportSize(size)
}

/** The reviews chip Today's card shows for a session plan ("Review · 12 due"), or null without reviews. */
function estimate(plan: SessionDTO): string | null {
  const reviews = plan.steps.find((s) => s.kind === 'reviews')
  return reviews?.kind === 'reviews' ? `Review · ${reviews.cards.length} due` : null
}

async function plan(page: Page): Promise<SessionDTO> {
  const r = await page.evaluate(() => (window as unknown as RendererWindow).allemni.startSession())
  if (!r.ok) throw new Error(`startSession failed: ${JSON.stringify(r.error)}`)
  return r.data as SessionDTO
}

test('phone: pair with a code, review on the phone, the Mac follows', async ({ launchApp }) => {
  const { page: mac } = await launchApp({ phoneLocal: true })
  const desk = mac.getByRole('main')
  await completeOnboarding(mac, 'en', 'Pocket')
  await finishFirstSession(mac, 'en')

  await openSettings(mac, 'en', 'phone')
  await desk.getByRole('switch', { name: t('en', 'settings.phone.toggle') }).check()
  await expect(desk.getByText(PHONE_URL, { exact: true })).toBeVisible()
  await desk.getByRole('button', { name: t('en', 'settings.phone.pair'), exact: true }).click()
  const code = (await desk.getByText(/^\d{6}$/).innerText()).trim()

  const phone = await newPhone()
  const main = phone.page.getByRole('main')
  await phone.page.goto(`${PHONE_URL}/?pair=${code}`)
  await expect(main.getByRole('heading', { name: t('en', 'phone.pair.title') })).toBeVisible()
  await main.getByRole('button', { name: t('en', 'phone.pair.submit'), exact: true }).click()
  await expect(todayStart(phone.page, 'en')).toBeVisible()
  await expect(desk.getByText(t('en', 'settings.phone.devices'))).toBeVisible()
  await expect(desk.getByText('iPhone', { exact: true })).toBeVisible()

  await openNav(mac, 'en', 'today')
  const before = estimate(await plan(mac))
  if (!before) throw new Error('no reviews are due after the first session')
  await expect(desk.getByText(before, { exact: true })).toBeVisible()

  // The whole review step on the phone, so today's plan visibly shrinks on the Mac.
  await todayStart(phone.page, 'en').click()
  const show = main.getByRole('button', { name: t('en', 'session.review.show'), exact: true })
  const knew = main.getByRole('button', { name: t('en', 'session.review.knew'), exact: true })
  await expect(show).toBeVisible()
  while (await show.isVisible()) {
    await show.click()
    await knew.click()
    await expect(knew).toBeHidden()
  }

  const after = estimate(await plan(mac))
  expect(after, 'the reviews done on the phone did not change the plan').not.toBe(before)
  await expect(desk.getByText(before, { exact: true })).toBeHidden()
  if (after) await expect(desk.getByText(after, { exact: true })).toBeVisible()
  await phone.context.close()
})

for (const locale of ['en', 'ar'] as const satisfies Locale[]) {
  test(`phone: an unpaired phone gets the pair screen; axe and 360 px in ${locale}`, async ({ launchApp }) => {
    const { page: mac } = await launchApp({ phoneLocal: true })
    const desk = mac.getByRole('main')
    await completeOnboarding(mac, locale, 'Pocket')
    await openSettings(mac, locale, 'phone')
    await desk.getByRole('switch', { name: t(locale, 'settings.phone.toggle') }).check()
    await desk.getByRole('button', { name: t(locale, 'settings.phone.pair'), exact: true }).click()
    const code = (await desk.getByText(/^\d{6}$/).innerText()).trim()

    const stranger = await newPhone()
    await stranger.page.goto(PHONE_URL)
    await switchLanguage(stranger.page, locale)
    await expectLocale(stranger.page, locale)
    await expect(stranger.page.getByRole('heading', { name: t(locale, 'phone.pair.title') })).toBeVisible()
    await audit(stranger.page, `pair screen (${locale})`)
    await expectNoHorizontalScroll(stranger.page, `pair screen (${locale})`)
    await stranger.context.close()

    const paired = await newPhone()
    await paired.page.goto(`${PHONE_URL}/?pair=${code}`)
    await paired.page.getByRole('main').getByRole('button', { name: t('en', 'phone.pair.submit'), exact: true }).click()
    // Pairing reads the learner's language, which onboarding set to this locale.
    await expectLocale(paired.page, locale)
    await expect(paired.page.getByRole('main').getByRole('button', { name: t(locale, 'today.start') })).toBeVisible()
    await audit(paired.page, `phone home (${locale})`)
    await expectNoHorizontalScroll(paired.page, `phone home (${locale})`)
    await paired.context.close()
  })
}
