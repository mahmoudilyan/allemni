import AxeBuilder from '@axe-core/playwright'
import { chromium, devices, type Locator, type Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { answerReviewCard, expect, goTo, openSettings, reviewCard, skipGuess, t, test, type RendererWindow } from './fixtures'

// Plan 13: Gurus. The demo learner's Turkish plan starts with Ahmet; the fake AI answers the Meet greeting
// (or the fixed greeting stands in), and the fake Google voices (src/main/audio/fake.ts) leave
// "google:<voice>:<rate>:<text>" in each cached clip.

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']
const PHONE_URL = 'http://127.0.0.1:47821'
const NERMIN = 'Nermin Teyze'
const PRESETS = ['Ahmet', 'Lale', 'Deniz', 'Kerem', 'Selin']

/** An ICU message with its plain `{name}` arguments filled in. */
function msg(locale: Locale, key: string, args: Record<string, string> = {}): string {
  return Object.entries(args).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), t(locale, key))
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A gallery section by its heading: "Your Gurus" or "From Allemni". */
const gallery = (page: Page, locale: Locale, key: 'gurus.yours' | 'gurus.presets.title') =>
  page.getByRole('main').getByRole('region', { name: t(locale, key), exact: true })

/** The card that opens `name`'s profile: a button around the Guru's name as a heading. */
const card = (section: Locator, name: string) =>
  section.getByRole('button').filter({ has: section.page().getByRole('heading', { level: 3, name, exact: true }) })

/** The Guru panel on the plan page. */
async function planGuru(page: Page, locale: Locale = 'en'): Promise<Locator> {
  await goTo(page, locale, 'plan')
  const panel = page.getByRole('main').getByRole('region', { name: t(locale, 'gurus.plan.eyebrow'), exact: true })
  await expect(panel).toBeVisible()
  return panel
}

async function openGuru(page: Page, section: 'gurus.yours' | 'gurus.presets.title', name: string, locale: Locale = 'en'): Promise<void> {
  await goTo(page, locale, 'gurus')
  await card(gallery(page, locale, section), name).click()
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
}

async function profileTab(page: Page, key: string, locale: Locale = 'en'): Promise<Locator> {
  const main = page.getByRole('main')
  await main.getByRole('radio', { name: t(locale, `gurus.profile.tabs.${key}`), exact: true }).or(main.getByRole('tab', { name: t(locale, `gurus.profile.tabs.${key}`), exact: true })).first().click()
  return main.getByRole('region', { name: t(locale, `gurus.profile.tabs.${key}`), exact: true })
}

/** Plan page → Change → `name` → Save. */
async function setPlanGuru(page: Page, name: string): Promise<void> {
  const panel = await planGuru(page)
  await panel.getByRole('button', { name: t('en', 'gurus.plan.change'), exact: true }).click()
  const dialog = page.getByRole('dialog')
  // The radio itself is visually hidden inside its card, so the card (its label) is what is clicked.
  const radio = dialog.getByRole('radio', { name: new RegExp(`^${escapeRegExp(name)}`) })
  await dialog.locator('label').filter({ hasText: name }).click()
  await expect(radio).toBeChecked()
  await dialog.getByRole('button', { name: t('en', 'gurus.plan.save'), exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(panel.getByText(name, { exact: true })).toBeVisible()
}

/** Gallery → Make a Guru → the six steps → Save. Ends on the new Guru's profile. */
async function makeGuru(page: Page, name: string, role = 'Turkish teacher'): Promise<void> {
  const main = page.getByRole('main')
  await goTo(page, 'en', 'gurus')
  await main.getByRole('button', { name: t('en', 'gurus.make.action'), exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  const next = dialog.getByRole('button', { name: t('en', 'gurus.make.continue'), exact: true })
  const question = (key: string) => dialog.getByRole('heading', { level: 3, name: t('en', `gurus.make.${key}.question`), exact: true })

  await expect(question('who')).toBeVisible()
  await dialog.getByRole('textbox', { name: t('en', 'gurus.make.who.name'), exact: true }).fill(name)
  await next.click()
  await expect(question('calling')).toBeVisible()
  await dialog.getByRole('textbox', { name: t('en', 'gurus.make.calling.role'), exact: true }).fill(role)
  await dialog.getByRole('textbox', { name: t('en', 'gurus.make.calling.personality'), exact: true }).fill('An aunt from Izmir who teaches with stories.')
  await next.click()
  for (const step of ['craft', 'sources', 'voice']) {
    await expect(question(step)).toBeVisible()
    await next.click()
  }
  // Meet: the fake AI's greeting, or the fixed one when it gives none; which text it is does not matter.
  await expect(dialog.getByRole('heading', { level: 3, name: msg('en', 'gurus.make.meet.question', { name: `<bdi>${name}</bdi>` }).replace(/<\/?bdi>/g, '') })).toBeVisible()
  await expect(dialog.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 })
  await dialog.getByRole('button', { name: t('en', 'gurus.make.save'), exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
}

/** The cached file behind a played clip url (see voice.spec.ts). */
const cachedClip = (dataDir: string, src: string) => readFile(join(`${dataDir}.userdata`, 'audio', new URL(src).pathname.slice(1)))

async function recordPlays(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const played: string[] = []
    Object.assign(window, { __played: played })
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      played.push(this.src)
      return play.call(this)
    }
  })
  return () => page.evaluate(() => (window as unknown as { __played: string[] }).__played.slice())
}

/** Today → Start, past the reviews, to the first lesson; plays its first example and returns the cached clip. */
async function playLessonClip(page: Page, dataDir: string, played: () => Promise<string[]>): Promise<Buffer> {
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
  const row = main.getByRole('listitem').filter({ has: play }).first()
  const before = (await played()).length
  await row.getByRole('button', { name: t('en', 'common.audio.play') }).click()
  await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBeGreaterThan(before)
  const clip = await cachedClip(dataDir, (await played()).at(-1) ?? '')
  await page.getByRole('banner').getByRole('button', { name: t('en', 'common.leaveSession'), exact: true }).click()
  return clip
}

async function audit(page: Page, what: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0, { timeout: 15_000 })
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)),
  )
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect.soft(width, `${what}: no horizontal scroll at 390 px`).toBeLessThanOrEqual(390)
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).setLegacyMode().analyze()
  expect.soft(violations, `${what} has axe violations`).toEqual([])
}

test('presets and backfill: four presets from Allemni, the demo plan has Ahmet, a second launch adds none', async ({ launchApp }) => {
  const { app, page, dataDir } = await launchApp({ demoSeed: true })
  const presets = gallery(page, 'en', 'gurus.presets.title')
  await goTo(page, 'en', 'gurus')
  for (const name of PRESETS) await expect(card(presets, name)).toBeVisible()
  await expect(presets.getByRole('button')).toHaveCount(PRESETS.length)
  await expect((await planGuru(page)).getByText('Ahmet', { exact: true })).toBeVisible()
  await app.close()

  const again = await launchApp({ dataDir, demoSeed: true })
  await goTo(again.page, 'en', 'gurus')
  await expect(card(gallery(again.page, 'en', 'gurus.presets.title'), 'Ahmet')).toBeVisible()
  await expect(gallery(again.page, 'en', 'gurus.presets.title').getByRole('button')).toHaveCount(PRESETS.length)
  const listed = await again.page.evaluate(() => (window as unknown as RendererWindow).allemni.listGurus())
  expect(listed.ok && (listed.data as { origin: string }[]).filter((g) => g.origin === 'preset').length).toBe(PRESETS.length)
})

test('make Nermin, teach the plan with her, then delete her: the plan goes back to Ahmet', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAi: true, fakeAudio: true })
  const main = page.getByRole('main')

  await makeGuru(page, NERMIN)
  await expect(main.getByText(t('en', 'gurus.profile.chip.user'), { exact: true })).toBeVisible()
  await goTo(page, 'en', 'gurus')
  await expect(card(gallery(page, 'en', 'gurus.yours'), NERMIN)).toBeVisible()

  await setPlanGuru(page, NERMIN)

  // Talk speaks as the plan's Guru: the transcript names her for each of her lines.
  await goTo(page, 'en', 'talk')
  await main.getByRole('button', { name: new RegExp(`^${t('en', 'talk.free.title')}`) }).click()
  const log = main.getByRole('log', { name: t('en', 'session.talk.transcript') })
  await expect(log).toContainText(`${msg('en', 'session.talk.tutor', { guru: NERMIN })} Merhaba!`)
  await expect(log).not.toContainText('Ahmet:')

  // Delete her with the plan on her: the confirmation counts it, and the plan is Ahmet's again.
  await openGuru(page, 'gurus.yours', NERMIN)
  await main.getByRole('button', { name: msg('en', 'gurus.profile.more', { name: NERMIN }), exact: true }).click()
  await page.getByRole('menuitem', { name: t('en', 'gurus.profile.delete'), exact: true }).click()
  const confirm = page.getByRole('dialog', { name: msg('en', 'gurus.delete.title', { name: NERMIN }) })
  await expect(confirm).toContainText('1 plan goes back to Ahmet')
  await confirm.getByRole('button', { name: t('en', 'gurus.delete.confirm'), exact: true }).click()
  await expect(main.getByRole('heading', { level: 1, name: t('en', 'gurus.title'), exact: true })).toBeVisible()
  await expect(card(main, NERMIN)).toHaveCount(0)
  await expect((await planGuru(page)).getByText('Ahmet', { exact: true })).toBeVisible()
})

test('voice per Guru: Ahmet speaks in his Wavenet B, Nermin in the Settings voice', async ({ launchApp }) => {
  const { page, dataDir } = await launchApp({ demoSeed: true, fakeAi: true, fakeAudio: true })
  const main = page.getByRole('main')

  // Settings → Voice → Google: the fake key picks Wavenet A.
  await openSettings(page, 'en', 'voice')
  await main.getByRole('radiogroup', { name: t('en', 'settings.voice.provider.label') }).getByRole('radio', { name: 'Google', exact: true }).click()
  await main.getByLabel(t('en', 'settings.voice.google.keyLabel')).fill('AIza-e2e')
  await main.getByRole('button', { name: t('en', 'settings.voice.google.save'), exact: true }).click()
  const settingsVoices = main.getByRole('radiogroup', { name: t('en', 'settings.voice.google.voices'), exact: true })
  await expect(settingsVoices.getByRole('radio', { name: /^Wavenet A/ })).toBeChecked()

  // Ahmet's profile → Voice → Change → Wavenet B.
  await makeGuru(page, NERMIN)
  await openGuru(page, 'gurus.presets.title', 'Ahmet')
  const voiceTab = await profileTab(page, 'voice')
  await expect(voiceTab.getByText(t('en', 'gurus.voice.settings'), { exact: true })).toBeVisible()
  await voiceTab.getByRole('button', { name: t('en', 'gurus.voice.change'), exact: true }).click()
  const picker = voiceTab.getByRole('radiogroup', { name: msg('en', 'gurus.voice.pickLabel', { name: 'Ahmet' }) })
  await picker.getByRole('radio', { name: /^Wavenet B/ }).check()
  await expect(voiceTab.getByText(/Wavenet B/).first()).toBeVisible()
  await expect(voiceTab.locator('b').getByText(/^Google · Wavenet B/)).toBeVisible()

  const played = await recordPlays(page)
  const ahmet = await playLessonClip(page, dataDir, played)
  expect(ahmet.includes(Buffer.from('google:tr-TR-Wavenet-B:1:')), "Ahmet's clip is Wavenet B").toBe(true)

  // Nermin has no voice of her own: the next clip is the Settings voice.
  await setPlanGuru(page, NERMIN)
  const nermin = await playLessonClip(page, dataDir, played)
  expect(nermin.includes(Buffer.from('google:tr-TR-Wavenet-A:1:')), "Nermin's clip is the Settings voice, Wavenet A").toBe(true)
})

test('copy on edit: a copy of Ahmet takes his plan, the preset keeps his personality', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAi: true })
  const main = page.getByRole('main')
  const original = (await readPreset('Ahmet')).personality.en
  const changed = 'Strict but kind. Only Turkish, every mistake corrected.'

  await openGuru(page, 'gurus.presets.title', 'Ahmet')
  await main.getByRole('button', { name: t('en', 'gurus.copy.action'), exact: true }).click()
  const copy = page.getByRole('dialog', { name: msg('en', 'gurus.copy.title', { name: 'Ahmet' }) })
  await expect(copy.getByRole('switch', { name: msg('en', 'gurus.copy.move', { name: 'Ahmet' }) })).toBeChecked()
  await copy.getByRole('button', { name: t('en', 'gurus.copy.confirm'), exact: true }).click()

  // The copy opens in Make a Guru on Calling.
  const builder = page.getByRole('dialog')
  await expect(builder.getByRole('heading', { level: 3, name: t('en', 'gurus.make.calling.question'), exact: true })).toBeVisible()
  await builder.getByRole('textbox', { name: t('en', 'gurus.make.calling.personality'), exact: true }).fill(changed)
  for (let i = 0; i < 4; i++) await builder.getByRole('button', { name: t('en', 'gurus.make.continue'), exact: true }).click()
  await builder.getByRole('button', { name: t('en', 'gurus.make.save'), exact: true }).click()
  await expect(builder).toBeHidden()
  await expect(main.getByText(msg('en', 'gurus.profile.chip.copy', { preset: 'Ahmet' }), { exact: true })).toBeVisible()
  await expect(await profileTab(page, 'about')).toContainText(changed)

  // The plan moved to the copy: its panel opens the copy's profile.
  const panel = await planGuru(page)
  await panel.getByRole('button', { name: t('en', 'gurus.plan.open'), exact: true }).click()
  await expect(main.getByText(msg('en', 'gurus.profile.chip.copy', { preset: 'Ahmet' }), { exact: true })).toBeVisible()

  // The preset is unchanged.
  await openGuru(page, 'gurus.presets.title', 'Ahmet')
  await expect(main.getByText(t('en', 'gurus.profile.chip.preset'), { exact: true })).toBeVisible()
  const about = await profileTab(page, 'about')
  await expect(about).toContainText(original)
  await expect(about).not.toContainText(changed)
})

test('the Notebook words: Diary, Recaps, About me in Library and on Ahmet, no "L1"', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true })
  const main = page.getByRole('main')
  const layers = ['diary', 'recaps', 'aboutMe'].map((key) => t('en', `library.memory.${key}.title`))

  await goTo(page, 'en', 'library')
  for (const title of layers) await expect(main.getByRole('heading', { level: 3, name: title, exact: true })).toBeVisible()
  await expect(main).not.toContainText(/\bL[123]\b/)

  await openGuru(page, 'gurus.presets.title', 'Ahmet')
  const knows = await profileTab(page, 'knows')
  for (const title of layers) await expect(knows.getByRole('heading', { level: 3, name: title, exact: true })).toBeVisible()
  await expect(main).not.toContainText(/\bL[123]\b/)
})

test('phone: Gurus and Ahmet are read-only, and a Guru write is not served', async ({ launchApp }) => {
  test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app always goes through Tailscale')
  const { page: mac } = await launchApp({ demoSeed: true, phoneLocal: true })
  const desk = mac.getByRole('main')
  await openSettings(mac, 'en', 'phone')
  await desk.getByRole('switch', { name: t('en', 'settings.phone.toggle') }).check()
  await desk.getByRole('button', { name: t('en', 'settings.phone.pair'), exact: true }).click()
  const code = (await desk.getByText(/^\d{6}$/).innerText()).trim()

  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' })
    const phone = await context.newPage()
    const main = phone.getByRole('main')
    await phone.goto(`${PHONE_URL}/?pair=${code}`)
    await main.getByRole('button', { name: t('en', 'phone.pair.submit'), exact: true }).click()
    await expect(main.getByRole('button', { name: t('en', 'today.start') })).toBeVisible()

    await goTo(phone, 'en', 'gurus')
    await expect(card(gallery(phone, 'en', 'gurus.presets.title'), 'Ahmet')).toBeVisible()
    await expect(main.getByText(t('en', 'gurus.phoneOnly'), { exact: true })).toBeVisible()
    await expect(main.getByRole('button', { name: t('en', 'gurus.make.action') })).toHaveCount(0)

    await card(gallery(phone, 'en', 'gurus.presets.title'), 'Ahmet').click()
    await expect(main.getByRole('heading', { level: 1, name: 'Ahmet', exact: true })).toBeVisible()
    await expect(main.getByRole('button', { name: t('en', 'gurus.copy.action'), exact: true })).toHaveCount(0)
    const voiceTab = await profileTab(phone, 'voice')
    await expect(voiceTab.getByText(t('en', 'gurus.phoneOnly'), { exact: true })).toBeVisible()
    await expect(voiceTab.getByRole('button', { name: t('en', 'gurus.voice.change'), exact: true })).toHaveCount(0)

    const panel = await planGuru(phone)
    await expect(panel.getByText('Ahmet', { exact: true })).toBeVisible()
    await expect(panel.getByRole('button', { name: t('en', 'gurus.plan.change'), exact: true })).toHaveCount(0)

    // The paired phone's cookie is good for reads, and every Guru write is still not there.
    const headers = { 'x-allemni': '1', 'content-type': 'application/json' }
    const read = await context.request.post(`${PHONE_URL}/api/listGurus`, { headers, data: {} })
    expect(read.status()).toBe(200)
    for (const method of ['createGuru', 'updateGuru', 'copyGuru', 'deleteGuru', 'setPlanGuru']) {
      const write = await context.request.post(`${PHONE_URL}/api/${method}`, { headers, data: {} })
      expect(write.status(), `POST /api/${method}`).toBe(404)
    }
    await context.close()
  } finally {
    await browser.close()
  }
})

test('Arabic at 390 px: the gallery, every profile tab and every builder step fit and pass axe', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAi: true })
  const main = page.getByRole('main')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => (window as unknown as RendererWindow).allemni.setLocale({ locale: 'ar', scope: 'ui' }))
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')

  await goTo(page, 'ar', 'gurus')
  await expect(card(gallery(page, 'ar', 'gurus.presets.title'), 'Ahmet')).toBeVisible()
  await audit(page, 'gallery')

  await card(gallery(page, 'ar', 'gurus.presets.title'), 'Ahmet').click()
  await expect(main.getByRole('heading', { level: 1, name: 'Ahmet', exact: true })).toBeVisible()
  for (const tab of ['about', 'skills', 'sources', 'voice', 'knows']) {
    await profileTab(page, tab, 'ar')
    await audit(page, `profile: ${tab}`)
  }

  await goTo(page, 'ar', 'gurus')
  const opener = main.getByRole('button', { name: t('ar', 'gurus.make.action'), exact: true }).first()
  await opener.click()
  const dialog = page.getByRole('dialog')
  const next = dialog.getByRole('button', { name: t('ar', 'gurus.make.continue'), exact: true })
  // The six labels do not fit 390 px: the stepper says "Step 1 of 6 · Who" instead.
  await expect(dialog.getByText(msg('ar', 'gurus.make.compact', { n: '1', total: '6', step: t('ar', 'gurus.make.steps.who') }))).toBeVisible()
  await dialog.getByRole('textbox', { name: t('ar', 'gurus.make.who.name'), exact: true }).fill('نرمين')
  const faces = await dialog.locator('[data-faces]').evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length)
  expect(faces, 'the face grid has 6 columns').toBe(6)
  await audit(page, 'builder: who')
  await next.click()
  await dialog.getByRole('textbox', { name: t('ar', 'gurus.make.calling.role'), exact: true }).fill('معلّمة اللغة التركية')
  await audit(page, 'builder: calling')
  for (const step of ['craft', 'sources', 'voice', 'meet']) {
    await next.click()
    await expect(dialog.getByRole('heading', { level: 3 }).first()).toBeFocused()
    await audit(page, `builder: ${step}`)
  }

  // A filled draft asks before it is discarded; then focus is back on the opener.
  await page.keyboard.press('Escape')
  const discard = page.getByRole('dialog', { name: t('ar', 'gurus.make.discard.title') })
  await expect(discard).toBeVisible()
  await discard.getByRole('button', { name: t('ar', 'gurus.make.discard.confirm'), exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

type Preset = { name: string; personality: { en: string } }
async function readPreset(name: string): Promise<Preset> {
  const file = join(import.meta.dirname, '../../../packages/core/seed/gurus.json')
  const presets = JSON.parse(await readFile(file, 'utf8')) as { presets?: Preset[] } | Preset[]
  const list = Array.isArray(presets) ? presets : (presets.presets ?? [])
  const preset = list.find((p) => p.name === name)
  if (!preset) throw new Error(`No preset ${name}`)
  return preset
}
