import type { Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import {
  completeOnboarding,
  expect,
  expectSourceReady,
  fillLibrary,
  goTo,
  LESSON_CHANNEL_TITLE,
  LIBRARY_FAKES,
  microphoneState,
  openLesson,
  sourceRow,
  t,
  test,
  type RendererWindow,
} from './fixtures'

// The Library end to end, on fixtures only: the file dialog, free-source downloads, yt-dlp and
// the search model are all fakes, so nothing here reaches the network.

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the library fakes')

/** The fixture Tatoeba sentence with "cami", the first lesson's first example. */
const CAMI_SENTENCE = 1020

/** Review Focus 5: the channel leaves at once, and the other sources stay. */
async function removeChannel(page: Page, locale: Locale): Promise<void> {
  const dialog = page.getByRole('dialog')
  await goTo(page, locale, 'library')
  await sourceRow(page, locale, LESSON_CHANNEL_TITLE).getByRole('button', { name: LESSON_CHANNEL_TITLE }).click()
  await dialog.getByRole('button', { name: t(locale, 'library.remove.confirm'), exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(sourceRow(page, locale, LESSON_CHANNEL_TITLE)).toHaveCount(0)
  await expectSourceReady(page, locale, 'notes')
  await expectSourceReady(page, locale, 'Tatoeba')
}

async function leaveSession(page: Page, locale: Locale): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: t(locale, 'common.leaveSession') }).click()
}

test('Library: a file, Tatoeba and a channel feed search and the lesson; removing the channel takes its clips away', async ({ launchApp }) => {
  const { page } = await launchApp({ ...LIBRARY_FAKES, fakeAudio: true })
  const main = page.getByRole('main')
  // The clip frame is mounted, never loaded: YouTube is not reached from a test.
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.abort())
  const microphone = await microphoneState(page)
  await completeOnboarding(page, 'en', 'Reader')
  // Shadowing below is push-to-talk; hands-free (on by default) is covered by hands-free.spec.
  await page.evaluate(() => (window as unknown as RendererWindow).allemni.setVoiceSettings({ handsFree: false }))
  await page.reload()
  await fillLibrary(page, 'en')

  await openLesson(page, 'en')
  const more = main.getByRole('region', { name: t('en', 'session.more.title') })
  await expect(more.getByText('Bu cami çok eski.')).toBeVisible()
  await expect(more.getByRole('link', { name: `Tatoeba sentence ${CAMI_SENTENCE}, CC BY 2.0 FR` })).toHaveAttribute(
    'href',
    `https://tatoeba.org/sentences/show/${CAMI_SENTENCE}`,
  )

  const clips = main.getByRole('heading', { name: new RegExp(`^${t('en', 'session.clips.title')}`) })
  await expect(clips).toBeVisible()
  await expect(main.locator('iframe')).toHaveCount(0)
  await main.getByRole('button', { name: t('en', 'session.clips.play'), exact: true }).first().click()
  await expect(main.locator('iframe').first()).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\//)

  // Shadowing: the fake microphone is heard as "Merhaba", which the clip's line is compared with.
  if (microphone === 'ok') {
    const sayIt = main.getByRole('button', { name: t('en', 'session.shadow.sayIt'), exact: true })
    await sayIt.click()
    await expect(sayIt).toHaveAttribute('aria-pressed', 'true')
    await expect(main.getByRole('status').filter({ hasText: /Recording… 1 s/ })).toBeVisible()
    await sayIt.click()
    const feedback = (['match', 'close', 'retry'] as const).map((v) => main.getByText(t('en', `session.shadow.${v}`), { exact: true }))
    await expect(feedback.reduce((a, b) => a.or(b)).first()).toBeVisible()
  } else {
    test.info().annotations.push({ type: 'skipped step', description: `shadowing: microphone ${microphone}` })
  }

  await leaveSession(page, 'en')
  await removeChannel(page, 'en')
  await openLesson(page, 'en')
  await expect(more.getByText('Bu cami çok eski.')).toBeVisible()
  // The section stays, offering the suggested channels in place of the removed one.
  await expect(main.getByRole('button', { name: t('en', 'session.clips.empty.add'), exact: true })).toBeVisible()
  await expect(main.getByRole('button', { name: t('en', 'session.clips.play'), exact: true })).toHaveCount(0)
})

test('Library in Arabic at 390 px: add, search, install and remove', async ({ launchApp }) => {
  const { page } = await launchApp(LIBRARY_FAKES)
  await completeOnboarding(page, 'ar', 'قارئ')
  await page.setViewportSize({ width: 390, height: 844 })
  await fillLibrary(page, 'ar')
  await removeChannel(page, 'ar')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'the Library scrolls sideways at 390 px').toBeLessThanOrEqual(0)
})
