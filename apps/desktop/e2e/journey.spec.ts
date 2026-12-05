import type { Page } from '@playwright/test'
import type { PlanSetupDTO, SourceDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createPlan, expect, finishFirstSession, goTo, LIBRARY_FAKES, openLesson, t, test, welcome, type RendererWindow } from './fixtures'

// A new plan sets itself up: the app downloads its own yt-dlp (a fake GitHub release), indexes the
// suggested channels with the fake yt-dlp, installs Tatoeba from fixtures and matches the journey.
// The suggested channels' captions say the first lesson's words (çay, cami).

test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app ignores the library fakes')

const RELEASE = join(import.meta.dirname, 'fixtures/yt-dlp-release.sh')

/** The folder the fake GitHub serves `yt-dlp_macos` from; a broken release fails its checksum. */
async function release(dir: string, ok: boolean): Promise<string> {
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'yt-dlp_macos')
  if (ok) await copyFile(RELEASE, file)
  else await writeFile(file, '#!/bin/sh\necho tampered\n')
  return dir
}

const NAMES: Record<Locale, { learner: string; plan: string }> = {
  en: { learner: 'Watcher', plan: 'Café Turkish' },
  ar: { learner: 'مشاهد', plan: 'تركية المقهى' },
}

async function call<T>(page: Page, method: 'getPlanSetup' | 'listSources'): Promise<T> {
  const r = await page.evaluate((m) => (window as unknown as RendererWindow).allemni[m](), method)
  if (!r.ok) throw new Error(`${method} failed: ${JSON.stringify(r.error)}`)
  return r.data as T
}

const statuses = async (page: Page) => (await call<PlanSetupDTO | null>(page, 'getPlanSetup'))?.steps.map((s) => `${s.id}:${s.status}`)
const ALL_DONE = ['ytdlp:done', 'channels:done', 'tatoeba:done', 'match:done']
const channels = async (page: Page) => (await call<SourceDTO[]>(page, 'listSources')).filter((s) => s.kind === 'youtube').map((s) => s.uri).sort()

/** The setup card on Today, while some step is unfinished. */
function setupCard(page: Page, locale: Locale) {
  return page.getByRole('main').getByRole('region', { name: t(locale, 'today.setup.title') })
}

/** Welcome, then every New plan step with the plan named, clips and sentences on. Ends on Today. */
async function newPlan(page: Page, locale: Locale): Promise<void> {
  const { learner, plan } = NAMES[locale]
  await welcome(page, locale, learner)
  await createPlan(page, locale, { mode: 'new', materials: true }, async (step) => {
    if (step === 'draft') await page.getByRole('dialog').getByRole('textbox', { name: t(locale, 'learning.newPlan.draft.name') }).fill(plan)
  })
}

for (const locale of ['en', 'ar'] as const) {
  test(`a new plan sets itself up in ${locale}: its lessons, roadmap, Watch and Today have clips`, async ({ launchApp }, info) => {
    const { page } = await launchApp({ ...LIBRARY_FAKES, ytDlpRelease: await release(info.outputPath('release'), true) })
    const main = page.getByRole('main')
    // The clip frame is mounted, never loaded.
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.abort())
    if (locale === 'ar') await page.setViewportSize({ width: 390, height: 844 })
    await newPlan(page, locale)

    await expect.poll(() => statuses(page), { timeout: 60_000 }).toEqual(ALL_DONE)
    await expect(setupCard(page, locale)).toBeHidden()

    // The lesson's clips were matched before it opened: no "Add suggested channels".
    await openLesson(page, locale)
    const play = (scope = main) => scope.getByRole('button', { name: t(locale, 'session.clips.play'), exact: true }).first()
    await expect(main.getByRole('heading', { name: new RegExp(`^${t(locale, 'session.clips.title')} · cami`) })).toBeVisible()
    await expect(play()).toBeVisible()
    await expect(main.getByRole('button', { name: t(locale, 'session.clips.empty.add'), exact: true })).toHaveCount(0)

    // The roadmap topic's "See it in real videos" opens its clips.
    await page.getByRole('banner').getByRole('button', { name: t(locale, 'common.leaveSession') }).click()
    const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
    if (await menu.isVisible()) await menu.click()
    await page.getByRole('navigation', { name: t(locale, 'common.nav.label') }).getByRole('button', { name: new RegExp(`^${NAMES[locale].plan}`) }).click()
    await main.getByRole('button', { name: t(locale, 'roadmap.media.open'), exact: true }).first().click()
    const sheet = page.getByRole('dialog')
    await expect(play(sheet)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()

    // Watch lists the clip, its caption Turkish and left to right even in Arabic.
    await goTo(page, locale, 'watch')
    await expect(play()).toBeVisible()
    const caption = main.getByRole('group', { name: t(locale, 'watch.caption') }).first()
    await expect(caption).toHaveAttribute('lang', 'tr')
    await expect(caption).toHaveAttribute('dir', 'ltr')
    await play().click()
    await expect(main.locator('iframe').first()).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/cayCami0005/)

    // Today's phrase of the day is a clip of a topic met, so it comes after the first session.
    await goTo(page, locale, 'today')
    await expect(main.getByRole('region', { name: t(locale, 'today.phrase.title') })).toHaveCount(0)
    await finishFirstSession(page, locale)
    const phrase = main.getByRole('region', { name: t(locale, 'today.phrase.title') })
    await expect(phrase).toBeVisible()
    await expect(play(phrase)).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
  })
}

test('a second plan for the same language reuses the channels and Tatoeba, and is matched from them', async ({ launchApp }, info) => {
  const { page } = await launchApp({ ...LIBRARY_FAKES, ytDlpRelease: await release(info.outputPath('release'), true) })
  await newPlan(page, 'en')
  await expect.poll(() => statuses(page), { timeout: 60_000 }).toEqual(ALL_DONE)
  const before = await channels(page)
  expect(before.length).toBeGreaterThan(0)

  await page.getByRole('navigation', { name: t('en', 'common.nav.label') }).getByRole('button', { name: t('en', 'common.newPlan'), exact: true }).click()
  await createPlan(page, 'en', { mode: 'known', level: 'A1', materials: true })
  await expect.poll(() => statuses(page), { timeout: 60_000 }).toEqual(ALL_DONE)
  expect(await channels(page)).toEqual(before)

  await goTo(page, 'en', 'watch')
  await expect(page.getByRole('main').getByRole('button', { name: t('en', 'session.clips.play'), exact: true }).first()).toBeVisible()
})

test('a yt-dlp download that fails its checksum shows on the card, the rest finishes, and Try again recovers', async ({ launchApp }, info) => {
  const dir = await release(info.outputPath('release'), false)
  const { page } = await launchApp({ ...LIBRARY_FAKES, ytDlpRelease: dir })
  const card = setupCard(page, 'en')
  await newPlan(page, 'en')

  await expect(card.getByText(t('en', 'today.setup.ytdlp.failed').replace('{reason}', t('en', 'today.setup.reason.checksum')))).toBeVisible({
    timeout: 60_000,
  })
  // Sentences and matching do not wait for the YouTube tool.
  await expect.poll(() => statuses(page), { timeout: 60_000 }).toEqual(['ytdlp:failed', 'channels:failed', 'tatoeba:done', 'match:done'])
  for (const step of ['ytdlp', 'channels', 'tatoeba', 'match']) {
    await expect(card.getByRole('heading', { name: t('en', `today.setup.${step}.title`), exact: true })).toBeVisible()
  }

  await release(dir, true)
  await card.getByRole('button', { name: t('en', 'today.setup.retry'), exact: true }).click()
  await expect.poll(() => statuses(page), { timeout: 60_000 }).toEqual(ALL_DONE)
  await expect(card).toBeHidden()
  await expect(page.getByRole('status').getByText(t('en', 'today.setup.finished'))).toBeVisible()
})
