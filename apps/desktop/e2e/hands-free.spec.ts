import type { Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import { expect, goTo, microphoneState, switchLanguage, t, test } from './fixtures'

// Hands-free speaking on the speaking fake microphone: every listen hears one burst of speech-like sound, the
// voice activity detection ends it on the pause, and the fake speech-to-text hears "Merhaba". No click opens the mic.

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the audio fakes')

const LAUNCH = { demoSeed: true, fakeAi: true, fakeAudio: true, speakingMic: true } as const

/** Fails the test early where the fake microphone cannot run, as voice.spec does. */
async function needMicrophone(page: Page): Promise<void> {
  const microphone = await microphoneState(page)
  test.skip(microphone === 'unavailable', 'getUserMedia never settles here: no system audio service')
  expect(microphone).toBe('ok')
}

/** Counts every microphone track the app opens from here on; the returned probe says how many are still live. */
async function watchMicrophone(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const tracks: MediaStreamTrack[] = []
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await open(constraints)
      tracks.push(...stream.getAudioTracks())
      return stream
    }
    Object.assign(window, { __liveTracks: () => tracks.filter((track) => track.readyState === 'live').length })
  })
  return () => page.evaluate(() => (window as unknown as { __liveTracks(): number }).__liveTracks())
}

/** Talk → Free talk: hands-free starts by itself and its bar takes the composer's place. */
async function openFreeTalk(page: Page, locale: Locale) {
  const main = page.getByRole('main')
  await goTo(page, locale, 'talk')
  await main.getByRole('button', { name: new RegExp(`^${t(locale, 'talk.free.title')}`) }).click()
  const bar = main.getByRole('region', { name: t(locale, 'common.audio.handsFree.label'), exact: true })
  await expect(bar).toBeVisible()
  return { log: main.getByRole('log', { name: t(locale, 'session.talk.transcript') }), bar, status: bar.getByRole('status') }
}

/** Space belongs to a focused button; the bar takes it from the page. */
async function pressSpace(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Space')
}

test('Talk page: two turns with no clicks, Space pauses, leaving closes the microphone', async ({ launchApp }) => {
  const { page } = await launchApp(LAUNCH)
  await needMicrophone(page)
  const liveTracks = await watchMicrophone(page)
  const state = (key: string) => t('en', `common.audio.handsFree.state.${key}`)

  const { log, bar, status } = await openFreeTalk(page, 'en')
  await expect(log).toContainText('Merhaba!')
  const turns = log.locator('p', { hasText: `${t('en', 'session.talk.you')} Merhaba` })
  // Each turn: the burst is heard, sent as said, the reply is spoken, and the mic opens again.
  await expect(turns).toHaveCount(2, { timeout: 45_000 })
  await expect(bar.getByText('Merhaba', { exact: true })).toHaveAttribute('lang', 'tr')

  await expect(status).toHaveText(state('listening'), { timeout: 15_000 })
  await pressSpace(page)
  await expect(status).toHaveText(state('paused'))
  await expect.poll(liveTracks, { message: 'pausing closes the microphone' }).toBe(0)
  const paused = await turns.count()

  await pressSpace(page)
  await expect(status).not.toHaveText(state('paused'))
  await expect.poll(liveTracks, { message: 'resuming opens it again' }).toBe(1)

  await goTo(page, 'en', 'today')
  await expect(bar).toBeHidden()
  await expect.poll(liveTracks, { message: 'leaving the page closes the microphone' }).toBe(0)
  expect(await turns.count(), 'no turn was sent while paused').toBeLessThanOrEqual(paused + 1)
})

test('A review card listens by itself once its audio ends', async ({ launchApp }) => {
  const { page } = await launchApp(LAUNCH)
  await needMicrophone(page)
  const main = page.getByRole('main')

  await goTo(page, 'en', 'today')
  await main.getByRole('button', { name: t('en', 'today.start'), exact: true }).click()
  await expect(main.getByRole('button', { name: t('en', 'session.review.show'), exact: true })).toBeVisible()
  // The card says its word, then the mic opens with no click, hears the learner and grades what it heard.
  await expect(main.getByText(t('en', 'common.audio.autoListen.listening'))).toBeVisible({ timeout: 15_000 })
  const said = new RegExp(`${t('en', 'session.review.sayMatch')}|Merhaba`)
  await expect(main.getByRole('status').filter({ hasText: said })).toBeVisible({ timeout: 15_000 })
  await expect(main.getByText(t('en', 'common.audio.autoListen.listening'))).toBeHidden()
})

test('Arabic at 390 px: the hands-free bar fits, and the heard Turkish stays left-to-right', async ({ launchApp }) => {
  const { page } = await launchApp(LAUNCH)
  await needMicrophone(page)
  await switchLanguage(page, 'ar')
  await page.setViewportSize({ width: 390, height: 844 })

  const { bar } = await openFreeTalk(page, 'ar')
  const heard = bar.getByText('Merhaba', { exact: true })
  await expect(heard).toBeVisible({ timeout: 30_000 })
  await expect(heard).toHaveAttribute('lang', 'tr')
  expect(await heard.evaluate((el) => getComputedStyle(el).direction)).toBe('ltr')
  await expect(bar.getByRole('button', { name: t('ar', 'common.audio.handsFree.pushToTalk'), exact: true })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
  const box = await bar.boundingBox()
  expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 390, 'the bar sits inside the window').toBe(true)
})
