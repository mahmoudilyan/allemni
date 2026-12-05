import type { SessionDTO } from '@allemni/contract'
import { completeOnboarding, expect, finishFirstSession, openSettings, playSession, t, test, todayStart, type RendererWindow } from './fixtures'

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the audio fakes')

test('an audio card plays, and Settings → Voice names the voice', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAudio: true })
  const main = page.getByRole('main')
  await completeOnboarding(page, 'en', 'Listener')
  await finishFirstSession(page, 'en')

  // The review step shows its cards in session order; rate the ones before the first audio card.
  const session = await page.evaluate(() => (window as unknown as RendererWindow).allemni.startSession())
  if (!session.ok) throw new Error(`startSession failed: ${JSON.stringify(session.error)}`)
  const reviews = (session.data as SessionDTO).steps.find((s) => s.kind === 'reviews')
  const cards = reviews?.kind === 'reviews' ? reviews.cards : []
  const firstAudio = cards.findIndex((c) => c.audio)
  expect(firstAudio, 'no audio card is due').toBeGreaterThanOrEqual(0)

  await todayStart(page, 'en').click()
  for (let i = 0; i < firstAudio; i++) {
    await main.getByRole('button', { name: t('en', 'session.review.show'), exact: true }).click()
    await main.getByRole('button', { name: t('en', 'session.review.knew'), exact: true }).click()
  }
  await expect(main.getByText(t('en', 'session.review.title'))).toBeVisible()
  await expect(main.getByText(cards[firstAudio]?.target ?? '', { exact: true })).toBeVisible()

  const play = main.getByRole('button', { name: t('en', 'common.audio.play') })
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  await play.click()
  await expect(play).toHaveAttribute('aria-pressed', 'true')
  // The two-second fixture clip plays to its end.
  await expect(play).toHaveAttribute('aria-pressed', 'false', { timeout: 15_000 })

  await page.getByRole('banner').getByRole('button', { name: t('en', 'common.leaveSession') }).click()
  await openSettings(page, 'en', 'voice')
  await expect(main.getByText(t('en', 'settings.voice.voiceLabel'))).toBeVisible()
  await expect(main.getByText('Yelda', { exact: true })).toBeVisible()
  await expect(main.getByText(t('en', 'settings.voice.stt.ready'))).toBeVisible()
})

test('talk: the microphone puts "Merhaba" in the message field without sending it', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAudio: true })
  const main = page.getByRole('main')
  // Chromium's fake microphone still goes through the system audio service. Where that is blocked
  // (seen in a sandboxed agent shell) getUserMedia never settles, even in a bare Electron app: skip there.
  const microphone = await page.evaluate(() =>
    Promise.race([
      navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => (s.getTracks().forEach((t) => t.stop()), 'ok'), () => 'denied'),
      new Promise<string>((r) => setTimeout(() => r('unavailable'), 5_000)),
    ]),
  )
  test.skip(microphone === 'unavailable', 'getUserMedia never settles here: no system audio service')
  expect(microphone).toBe('ok')
  await completeOnboarding(page, 'en', 'Speaker')
  await finishFirstSession(page, 'en')

  let talked = false
  await todayStart(page, 'en').click()
  await playSession(page, 'en', {
    async talk() {
      const log = main.getByRole('log', { name: t('en', 'session.talk.transcript') })
      await expect(log).toContainText('Merhaba!')
      const message = main.getByRole('textbox', { name: t('en', 'session.talk.message') })
      // Hands-free starts by itself once speech input is ready; push-to-talk is one click away.
      await main.getByRole('button', { name: t('en', 'common.audio.handsFree.pushToTalk'), exact: true }).click()
      const mic = main.getByRole('button', { name: t('en', 'common.audio.speak'), exact: true })
      // A tap starts recording and the next tap stops it.
      await mic.click()
      await expect(mic).toHaveAttribute('aria-pressed', 'true')
      // Let the fake microphone deliver a second of sound; stopping at once would record nothing.
      await expect(main.getByRole('status').filter({ hasText: /Recording… 1 s/ })).toBeVisible()
      await mic.click()
      await expect(message).toHaveValue('Merhaba')
      await expect(mic).toHaveAttribute('aria-pressed', 'false')
      await expect(log).not.toContainText(t('en', 'session.talk.you'))
      talked = true
      await main.getByRole('button', { name: t('en', 'session.talk.finish'), exact: true }).click()
    },
  })
  expect(talked, 'the session had no talk step').toBe(true)
})
