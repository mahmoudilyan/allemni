import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { answerReviewCard, expect, goTo, microphoneState, openSettings, reviewCard, skipGuess, t, test, type RendererWindow } from './fixtures'

// ElevenLabs and Google behind the fake fetches in src/main/audio/fake.ts: any key works, "bad…" is
// refused, and every clip under a "quota…" key answers like a used-up quota. The fake Google offers
// Wavenet A (female) and Wavenet B (male) and refuses a key sent in the url. Nothing here reaches the network.

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the audio fakes')

/**
 * The cached file behind a played clip url. The fake voices leave their input in it: the Mac's is
 * the text, ElevenLabs' is "elevenlabs:<voice>:<text>", Google's "google:<voice>:<rate>:<text>".
 */
const cachedClip = (dataDir: string, src: string) => readFile(join(`${dataDir}.userdata`, 'audio', new URL(src).pathname.slice(1)))

/** Settings → Voice → ElevenLabs: saves `key`, which picks the first voice. */
async function saveKey(page: Page, key: string): Promise<void> {
  const main = page.getByRole('main')
  await openSettings(page, 'en', 'voice')
  await main.getByRole('radiogroup', { name: t('en', 'settings.voice.provider.label') }).getByRole('radio', { name: 'ElevenLabs', exact: true }).click()
  await main.getByLabel(t('en', 'settings.voice.eleven.keyLabel')).fill(key)
  await main.getByRole('button', { name: t('en', 'settings.voice.eleven.save'), exact: true }).click()
  await expect(main.getByText(t('en', 'settings.voice.eleven.saved'), { exact: true })).toBeVisible()
  await expect(main.getByText('12,400 of 30,000 characters this month').first()).toBeVisible()
}

/** Settings → Voice → Google: fills `key` in and saves it. The caller checks what came of it. */
async function submitGoogleKey(page: Page, locale: Locale, key: string): Promise<void> {
  const main = page.getByRole('main')
  await main.getByRole('radiogroup', { name: t(locale, 'settings.voice.provider.label') }).getByRole('radio', { name: 'Google', exact: true }).click()
  await main.getByLabel(t(locale, 'settings.voice.google.keyLabel')).fill(key)
  await main.getByRole('button', { name: t(locale, 'settings.voice.google.save'), exact: true }).click()
}

/** Settings → Voice → Google: saves `key`, which picks the first voice. */
async function saveGoogleKey(page: Page, key: string): Promise<void> {
  await openSettings(page, 'en', 'voice')
  await submitGoogleKey(page, 'en', key)
  await expect(page.getByRole('main').getByText(t('en', 'settings.voice.google.saved'), { exact: true })).toBeVisible()
}

const googleVoices = (page: Page, locale: Locale = 'en') =>
  page.getByRole('main').getByRole('radiogroup', { name: t(locale, 'settings.voice.google.voices'), exact: true })

/** Records every src handed to the audio element, in order, and the speed it was played at. */
async function recordPlays(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const played: string[] = []
    const rates: number[] = []
    Object.assign(window, { __played: played, __rates: rates })
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      played.push(this.src)
      rates.push(this.playbackRate)
      return play.call(this)
    }
  })
  return () => page.evaluate(() => (window as unknown as { __played: string[] }).__played.slice())
}

/** The playbackRate of the last clip recordPlays saw. */
const lastRate = (page: Page) => page.evaluate(() => (window as unknown as { __rates: number[] }).__rates.at(-1))

/** Plays a lesson row's clip and returns the cached file behind it. */
async function playRow(page: Page, dataDir: string, row: Locator, played: () => Promise<string[]>): Promise<Buffer> {
  const before = (await played()).length
  await row.getByRole('button', { name: t('en', 'common.audio.play') }).click()
  await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBeGreaterThan(before)
  return cachedClip(dataDir, (await played()).at(-1) ?? '')
}

/** Today → Start, past the demo learner's reviews, to the first lesson. Returns its example rows. */
async function reachLesson(page: Page) {
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t('en', key), exact: true })
  await goTo(page, 'en', 'today')
  await button('today.start').click()
  const lesson = button('session.new.gotIt')
  for (let pass = 0; pass < 100; pass++) {
    await expect(reviewCard(page, 'en').or(lesson).first()).toBeVisible()
    if (await lesson.isVisible()) break
    await answerReviewCard(page, 'en')
  }
  await skipGuess(page, 'en')
  const play = page.getByRole('button', { name: t('en', 'common.audio.play') })
  const rows = main.getByRole('listitem').filter({ has: play })
  await expect(rows.first(), 'the demo lesson has examples with audio').toBeVisible()
  return rows
}

test('ElevenLabs: a saved key and a chosen voice make the lesson clips, kept in the clip cache', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAudio: true })
  const main = page.getByRole('main')
  await saveKey(page, 'sk_e2e')

  const voices = main.getByRole('radiogroup', { name: t('en', 'settings.voice.eleven.voices') })
  await expect(voices.getByRole('radio', { name: /^Ayşe/ })).toBeChecked()
  await voices.getByRole('radio', { name: /^Mehmet/ }).click()
  await expect(voices.getByRole('radio', { name: /^Mehmet/ })).toBeChecked()

  const played = await recordPlays(page)
  const rows = await reachLesson(page)
  const text = await rows.first().locator('[lang="tr"]').first().innerText()
  const before = (await played()).length
  await rows.first().getByRole('button', { name: t('en', 'common.audio.play') }).click()
  await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBeGreaterThan(before)

  const clip = await cachedClip(dataDir, (await played()).at(-1) ?? '')
  expect(clip.includes(Buffer.from(`elevenlabs:mehmet:${text}`)), `Mehmet's clip of "${text}"`).toBe(true)
  await expect(page.getByText(t('en', 'common.voiceFallback.quota'))).toHaveCount(0)
})

test('ElevenLabs over quota: the clip plays in the Mac voice and the notice says why, once', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAudio: true })
  await saveKey(page, 'quota_e2e')

  const played = await recordPlays(page)
  const rows = await reachLesson(page)
  const texts = [await rows.nth(0).locator('[lang="tr"]').first().innerText(), await rows.nth(1).locator('[lang="tr"]').first().innerText()]
  const notice = page.getByRole('status').filter({ hasText: t('en', 'common.voiceFallback.quota') })
  for (const [i, text] of texts.entries()) {
    const before = (await played()).length
    await rows.nth(i).getByRole('button', { name: t('en', 'common.audio.play') }).click()
    await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBeGreaterThan(before)
    const clip = await cachedClip(dataDir, (await played()).at(-1) ?? '')
    expect(clip.includes(Buffer.from(text)) && !clip.includes(Buffer.from('elevenlabs:')), `the Mac's clip of "${text}"`).toBe(true)
    await expect(notice).toHaveCount(1)
  }

  await notice.getByRole('button', { name: t('en', 'common.voiceFallback.dismiss') }).click()
  await expect(notice).toHaveCount(0)
  await rows.nth(0).getByRole('button', { name: t('en', 'common.audio.play') }).click()
  await expect(notice).toHaveCount(0)
})

test('Google: a saved key and a chosen voice make the lesson clips at the learner\'s speed', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAudio: true })
  const main = page.getByRole('main')
  await saveGoogleKey(page, 'AIza-e2e')

  const voices = googleVoices(page)
  await expect(voices.getByRole('radio', { name: /^Wavenet A/ })).toBeChecked()
  await expect(voices.getByRole('radio', { name: 'Wavenet A (female)' })).toBeVisible()
  await voices.getByRole('radio', { name: /^Wavenet B/ }).click()
  await expect(voices.getByRole('radio', { name: 'Wavenet B (male)' })).toBeChecked()

  const played = await recordPlays(page)
  // The sample in the picker plays Wavenet B itself.
  const before = (await played()).length
  await main.getByRole('button', { name: t('en', 'settings.voice.google.previewNamed').replace('{name}', 'Wavenet B'), exact: true }).click()
  await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBeGreaterThan(before)
  const sample = await cachedClip(dataDir, (await played()).at(-1) ?? '')
  expect(sample.includes(Buffer.from('google:tr-TR-Wavenet-B:1:')), 'the preview is Wavenet B').toBe(true)

  let rows = await reachLesson(page)
  const text = await rows.first().locator('[lang="tr"]').first().innerText()
  const clip = await playRow(page, dataDir, rows.first(), played)
  expect(clip.includes(Buffer.from(`google:tr-TR-Wavenet-B:1:${text}`)), `Wavenet B's clip of "${text}"`).toBe(true)
  expect(await lastRate(page)).toBe(1)
  await expect(page.getByRole('status').filter({ hasText: t('en', 'common.voiceFallback.google.quota') })).toHaveCount(0)

  // Slower: Google makes the clip at 0.75 and the player does not slow it again.
  await page.getByRole('banner').getByRole('button', { name: t('en', 'common.leaveSession'), exact: true }).click()
  await openSettings(page, 'en', 'voice')
  await main.getByRole('radio', { name: t('en', 'settings.voice.rate.slower'), exact: true }).click()
  await expect(main.getByRole('radio', { name: t('en', 'settings.voice.rate.slower'), exact: true })).toBeChecked()
  rows = await reachLesson(page)
  await expect(rows.first().locator('[lang="tr"]').first()).toHaveText(text)
  const slower = await playRow(page, dataDir, rows.first(), played)
  expect(slower.includes(Buffer.from(`google:tr-TR-Wavenet-B:0.75:${text}`)), `the slower clip of "${text}"`).toBe(true)
  expect(await lastRate(page)).toBe(1)
})

test('Google: a refused key says so and is not kept', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAudio: true })
  const main = page.getByRole('main')
  await openSettings(page, 'en', 'voice')
  await submitGoogleKey(page, 'en', 'bad-e2e')
  await expect(main.getByText(t('en', 'settings.voice.google.bad_key'))).toBeVisible()
  await expect(main.getByText(t('en', 'settings.voice.google.saved'), { exact: true })).toHaveCount(0)
  expect(existsSync(join(`${dataDir}.userdata`, 'secrets', 'google.key'))).toBe(false)
})

test('Google over quota: the clip plays in the Mac voice and the notice says why, once', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAudio: true })
  await saveGoogleKey(page, 'quota-e2e')

  const played = await recordPlays(page)
  const rows = await reachLesson(page)
  const texts = [await rows.nth(0).locator('[lang="tr"]').first().innerText(), await rows.nth(1).locator('[lang="tr"]').first().innerText()]
  const notice = page.getByRole('status').filter({ hasText: t('en', 'common.voiceFallback.google.quota') })
  for (const [i, text] of texts.entries()) {
    const clip = await playRow(page, dataDir, rows.nth(i), played)
    expect(clip.includes(Buffer.from(text)) && !clip.includes(Buffer.from('google:')), `the Mac's clip of "${text}"`).toBe(true)
    await expect(notice).toHaveCount(1)
  }

  await notice.getByRole('button', { name: t('en', 'common.voiceFallback.dismiss') }).click()
  await expect(notice).toHaveCount(0)
  await rows.nth(0).getByRole('button', { name: t('en', 'common.audio.play') }).click()
  await expect(notice).toHaveCount(0)
})

test('Google in Arabic at 390 px: the tabs, the key form and the voices fit and pass axe', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAudio: true })
  const main = page.getByRole('main')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => (window as unknown as RendererWindow).allemni.setLocale({ locale: 'ar', scope: 'ui' }))
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await goTo(page, 'ar', 'settings')
  await main.getByRole('list', { name: t('ar', 'settings.pages') }).getByRole('button', { name: t('ar', 'settings.section.voice'), exact: true }).click()
  await expect(main.getByRole('heading', { level: 2, name: t('ar', 'settings.section.voice'), exact: true })).toBeVisible()

  const fits = async (what: string) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(width, `${what}: no horizontal scroll`).toBeLessThanOrEqual(390)
    const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).setLegacyMode().analyze()
    expect(violations, `${what} has axe violations`).toEqual([])
  }

  const tabs = main.getByRole('radiogroup', { name: t('ar', 'settings.voice.provider.label') })
  for (const name of [t('ar', 'settings.voice.provider.mac'), 'ElevenLabs', 'Google']) await expect(tabs.getByRole('radio', { name, exact: true })).toBeVisible()
  await tabs.getByRole('radio', { name: 'Google', exact: true }).click()
  await expect(main.getByLabel(t('ar', 'settings.voice.google.keyLabel'))).toBeVisible()
  await fits('the Google key form')

  await submitGoogleKey(page, 'ar', 'AIza-e2e')
  await expect(main.getByText(t('ar', 'settings.voice.google.saved'), { exact: true })).toBeVisible()
  const voices = googleVoices(page, 'ar')
  const wavenetB = voices.getByRole('radio', { name: /^Wavenet B/ })
  await expect(wavenetB).toBeVisible()
  await expect(voices.locator('bdi', { hasText: 'Wavenet B' })).toHaveAttribute('dir', 'ltr')
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0)
  await fits('the Google voice picker')
})

test('Talk page: the microphone sends what was said when "Send as soon as I stop speaking" is on', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAi: true, fakeAudio: true })
  const main = page.getByRole('main')
  const microphone = await microphoneState(page)
  test.skip(microphone === 'unavailable', 'getUserMedia never settles here: no system audio service')
  expect(microphone).toBe('ok')

  await goTo(page, 'en', 'talk')
  await main.getByRole('button', { name: new RegExp(`^${t('en', 'talk.free.title')}`) }).click()
  const log = main.getByRole('log', { name: t('en', 'session.talk.transcript') })
  await expect(log).toContainText('Merhaba!')
  // Hands-free starts by itself once speech input is ready; push-to-talk is one click away.
  await main.getByRole('button', { name: t('en', 'common.audio.handsFree.pushToTalk'), exact: true }).click()
  await main.getByRole('switch', { name: t('en', 'talk.sendOnSpeech.label') }).check()

  const mic = main.getByRole('button', { name: t('en', 'common.audio.speak'), exact: true })
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed', 'true')
  // Let the fake microphone deliver a second of sound; stopping at once would record nothing.
  await expect(main.getByRole('status').filter({ hasText: /Recording… 1 s/ })).toBeVisible()
  await mic.click()
  // The learner's line went out as said, without Send.
  await expect(log).toContainText(`${t('en', 'session.talk.you')} Merhaba`)
  await expect(main.getByRole('textbox', { name: t('en', 'session.talk.message') })).toHaveValue('')
})
