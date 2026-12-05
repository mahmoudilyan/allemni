import { completeOnboarding, expect, LIBRARY_FAKES, openLesson, t, test } from './fixtures'

// The fake yt-dlp answers the suggested channels with captions of the first lesson's words, so the
// one-click add ends in a clip without reaching YouTube.

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the library fakes')

test('a lesson with no YouTube source offers the suggested channels, and one click brings a clip', async ({ launchApp }) => {
  const { page } = await launchApp(LIBRARY_FAKES)
  const main = page.getByRole('main')
  // The clip frame is mounted, never loaded.
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.abort())
  await completeOnboarding(page, 'en', 'Watcher')

  await openLesson(page, 'en')
  await expect(main.getByRole('heading', { name: new RegExp(`^${t('en', 'session.clips.title')}`) })).toBeVisible()
  await expect(main.getByText(t('en', 'session.clips.empty.body'))).toBeVisible()
  await main.getByRole('button', { name: t('en', 'session.clips.empty.add'), exact: true }).click()

  const play = main.getByRole('button', { name: t('en', 'session.clips.play'), exact: true }).first()
  await expect(play).toBeVisible({ timeout: 30_000 })
  await expect(main.getByRole('heading', { name: new RegExp(`^${t('en', 'session.clips.title')} · cami`) })).toBeVisible()
  await play.click()
  await expect(main.locator('iframe').first()).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/cayCami0005/)
})
