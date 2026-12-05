import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { answerReviewCard, expect, reviewCard, skipGuess, t, test } from './fixtures'

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the audio fakes')

// Review Focus 3, "every clip sounds the same": three examples must ask for three texts and play three files.
// The fake voice gives each text its own bytes, so a mix-up anywhere from click to file shows here.

/** Mirrors audioKey in src/main/audio/tts.ts for the fake's one voice. */
const clipUrl = (text: string) =>
  `allemni-audio://clip/${createHash('sha256').update(`Yelda\n${text.normalize('NFC').trim()}`).digest('hex')}.m4a`

test('three examples play three different clips', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAudio: true })
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t('en', key), exact: true })

  // Every src handed to the audio element, in order; autoplay of review cards included.
  await page.evaluate(() => {
    const played: string[] = []
    Object.assign(window, { __played: played })
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      played.push(this.src)
      return play.call(this)
    }
  })
  const played = () => page.evaluate(() => (window as unknown as { __played: string[] }).__played.slice())

  await button('today.start').click()
  const lesson = button('session.new.gotIt')
  for (let pass = 0; pass < 100 && !(await lesson.isVisible()); pass++) {
    await expect(reviewCard(page, 'en').or(lesson).first()).toBeVisible()
    if (await lesson.isVisible()) break
    await answerReviewCard(page, 'en')
  }
  await expect(lesson).toBeVisible()
  await skipGuess(page, 'en')

  const play = page.getByRole('button', { name: t('en', 'common.audio.play') })
  const rows = main.getByRole('listitem').filter({ has: play })
  await expect(rows.nth(2), 'the demo lesson has three examples with audio').toBeVisible()
  const texts: string[] = []
  for (let i = 0; i < 3; i++) texts.push(await rows.nth(i).locator('[lang="tr"]').first().innerText())
  expect(new Set(texts).size, `three different example texts: ${texts.join(' | ')}`).toBe(3)

  const before = (await played()).length
  for (let i = 0; i < 3; i++) {
    await rows.nth(i).getByRole('button', { name: t('en', 'common.audio.play') }).click()
    await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBe(before + i + 1)
  }
  const srcs = (await played()).slice(before)
  expect(srcs).toEqual(texts.map(clipUrl))

  // The three files behind those urls differ, byte for byte.
  const audioDir = join(`${dataDir}.userdata`, 'audio')
  const files = await Promise.all(srcs.map((src) => readFile(join(audioDir, new URL(src).pathname.slice(1)))))
  expect(new Set(files.map((f) => f.toString('hex'))).size).toBe(3)
})
