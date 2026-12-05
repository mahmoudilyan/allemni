import { chromium, type Browser, type Locator, type Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LOCALES, MAKE_GURU, NEW_PLAN, REF_C_SCREENS, REF_SCREENS, SCREENS, SHOTS_DIR, SKIPPED_FILE, VIEWPORTS, refPrototype, shotFile } from '../../../scripts/shots.mjs'
import { answerPractice, answerReviewCard, call, completeOnboarding, ENDONYMS, expect, leaveTalk, makeTopicPlan, reportTask, rereadToday, reviewCard, t, test, todayWeekday, without, type RendererWindow } from './fixtures'

// Screenshots for `pnpm shots`, not a check: a screen the app cannot reach yet is skipped with its
// reason, never failed. When a task changes how a screen is reached, update its entry in REACH.

test.skip(process.env['ALLEMNI_SHOTS'] !== '1', 'Run through pnpm shots')

type Screen = (typeof SCREENS)[number]
type Viewport = keyof typeof VIEWPORTS
/** Why a screen could not be reached, or nothing when it is on screen. */
type Reach = (page: Page, locale: Locale) => Promise<string | undefined>

const WANTED = new Set<string>(process.env['SHOTS_ONLY']?.split(',') ?? SCREENS)
const COMBOS = (LOCALES as Locale[]).flatMap((locale) => (Object.keys(VIEWPORTS) as Viewport[]).map((viewport) => ({ locale, viewport })))
const PROTOTYPE = pathToFileURL(join(import.meta.dirname, '../../../docs/design/prototype-a.html')).href
const PROTOTYPE_C = pathToFileURL(join(import.meta.dirname, '../../../docs/design/prototype-c.html')).href
const PHONE_URL = 'http://127.0.0.1:47821'

/** The messages among `keys` that exist in `locale`, so one entry can name the old and the new copy. */
function messages(locale: Locale, keys: string[]): string[] {
  return keys.flatMap((key) => {
    try {
      return [t(locale, key)]
    } catch {
      return []
    }
  })
}

async function firstVisible(candidates: Locator[]): Promise<Locator | undefined> {
  for (const candidate of candidates) {
    const visible = candidate.filter({ visible: true }).first()
    if (await visible.count()) return visible
  }
  return undefined
}

function firstLine(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? 'failed'
}

function skip(screen: string, locale: Locale, viewport: Viewport, reason: string): void {
  console.log(`[shots] skipped ${shotFile(screen, locale, viewport)}: ${reason}`)
  mkdirSync(dirname(SKIPPED_FILE), { recursive: true })
  appendFileSync(SKIPPED_FILE, `${JSON.stringify({ screen, locale, viewport, reason })}\n`)
}

async function snap(page: Page, file: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(SHOTS_DIR, file), animations: 'disabled', caret: 'hide' })
}

/** Back to the screen the app opens on, with no route in the URL. */
async function reset(page: Page): Promise<void> {
  await page.evaluate(() => history.replaceState(null, '', location.pathname + location.search))
  await page.reload()
  await page.locator('main').waitFor()
}

async function openDrawer(page: Page, locale: Locale): Promise<void> {
  const names = messages(locale, ['common.nav.open', 'common.nav.menu', 'common.menu', 'common.openMenu'])
  const menu = await firstVisible(names.map((name) => page.getByRole('button', { name, exact: true })))
  await menu?.click()
}

/** Clicks the sidebar or tab bar item named by the first of `keys` the app has. */
async function openNav(page: Page, locale: Locale, keys: string[]): Promise<string | undefined> {
  const names = messages(locale, keys)
  if (names.length === 0) return `no ${keys.join(' / ')} message yet`
  const nav = page.locator('nav, aside, header')
  const items = names.flatMap((name) => [nav.getByRole('link', { name, exact: true }), nav.getByRole('button', { name, exact: true })])
  let item = await firstVisible(items)
  if (!item) {
    await openDrawer(page, locale)
    item = await firstVisible(items)
  }
  if (!item) return `no visible nav item "${names.join('" or "')}"`
  await item.click()
}

/** Opens a section of the current page: its tab or link when it has one, else scrolls to its heading. */
async function openSection(page: Page, locale: Locale, key: string): Promise<string | undefined> {
  const [name] = messages(locale, [key])
  if (!name) return `no ${key} message yet`
  const main = page.getByRole('main')
  const control = await firstVisible(['tab', 'link', 'button'].map((role) => main.getByRole(role as 'tab', { name, exact: true })))
  if (control) return void (await control.click())
  const heading = main.getByRole('heading', { name, exact: true }).first()
  // Sections may load after the page itself.
  if (!(await heading.waitFor({ timeout: 5000 }).then(() => true, () => false))) return `no "${name}" section`
  await heading.scrollIntoViewIfNeeded()
}

const then = (...steps: Reach[]): Reach => async (page, locale) => {
  for (const step of steps) {
    const reason = await step(page, locale)
    if (reason) return reason
  }
}
const nav = (...keys: string[]): Reach => (page, locale) => openNav(page, locale, keys)
const section = (key: string): Reach => (page, locale) => openSection(page, locale, key)

/** Opens the demo learner's plan from the sidebar, where it is named by its language ("Turkish"). */
const planNav: Reach = async (page, locale) => {
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of('tr') ?? 'tr'
  const items = [page.locator('nav, aside').getByRole('button', { name: new RegExp(`^${name}`) }).first()]
  let item = await firstVisible(items)
  if (!item) {
    await openDrawer(page, locale)
    item = await firstVisible(items)
  }
  if (!item) return `no visible plan item "${name}"`
  await item.click()
}

/** Gurus → Ahmet's card (the preset the demo plan has), then the pointer off the cards. */
const openAhmet: Reach = async (page) => {
  const main = page.getByRole('main')
  const ahmet = main.getByRole('button').filter({ has: page.getByRole('heading', { level: 3, name: 'Ahmet', exact: true }) })
  if (!(await ahmet.waitFor({ timeout: 10_000 }).then(() => true, () => false))) return 'no Ahmet card in the gallery'
  await ahmet.click()
  await main.getByRole('heading', { level: 1, name: 'Ahmet', exact: true }).waitFor()
  await page.mouse.move(1, 1)
}

/** How each demo-learner screen is reached from the screen the app opens on. */
const REACH: Partial<Record<Screen, Reach>> = {
  learning: nav('common.nav.learning'),
  // The pointer would rest where the drawer's plan item was, over a topic row, showing its hover actions.
  // The page scrolls to the next topic by itself; the shot starts at the top, where the Guru panel is.
  roadmap: then(planNav, async (page, locale) => {
    await page.mouse.move(1, 1)
    const guru = page.getByRole('main').getByRole('region', { name: t(locale, 'gurus.plan.eyebrow'), exact: true })
    if (!(await guru.waitFor({ timeout: 10_000 }).then(() => true, () => false))) return 'no Guru panel on the plan page'
    await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined)
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0
    })
  }),
  'roadmap-media': then(planNav, async (page, locale) => {
    const see = page.getByRole('main').getByRole('button', { name: t(locale, 'roadmap.media.open'), exact: true }).first()
    if (!(await see.isVisible())) return 'no topic with matched clips'
    await see.click()
    await expect(page.getByRole('dialog').getByRole('button', { name: t(locale, 'session.clips.play') }).first()).toBeVisible()
  }),
  talk: nav('common.nav.talk'),
  // A free talk with hands-free on: the tutor says its opening line, then the bar listens in place of the composer.
  'talk-handsfree': then(nav('common.nav.talk'), async (page, locale) => {
    const main = page.getByRole('main')
    await main.getByRole('button', { name: new RegExp(`^${t(locale, 'talk.free.title')}`) }).click()
    const bar = main.getByRole('region', { name: t(locale, 'common.audio.handsFree.label'), exact: true })
    if (!(await bar.waitFor({ timeout: 10_000 }).then(() => true, () => false))) return 'hands-free did not start (speech input not ready?)'
    await expect(bar.getByRole('status')).toHaveText(t(locale, 'common.audio.handsFree.state.listening'), { timeout: 15_000 })
  }),
  watch: nav('common.nav.watch'),
  gurus: nav('common.nav.gurus'),
  guru: then(nav('common.nav.gurus'), openAhmet),
  'guru-knows': then(nav('common.nav.gurus'), openAhmet, async (page, locale) => {
    await page.getByRole('main').getByRole('radio', { name: t(locale, 'gurus.profile.tabs.knows'), exact: true }).click()
  }),
  library: nav('common.nav.library'),
  progress: nav('common.nav.progress'),
  weekly: then(nav('common.nav.progress'), section('progress.weekly.heading')),
  settings: nav('common.nav.settings'),
  'settings-voice': then(nav('common.nav.settings'), section('settings.section.voice')),
  // The Google tab with the fake key saved: the quota line and the voice picker, scrolled into view.
  'settings-voice-google': then(nav('common.nav.settings'), section('settings.section.voice'), async (page, locale) => {
    const main = page.getByRole('main')
    await main.getByRole('radiogroup', { name: t(locale, 'settings.voice.provider.label') }).getByRole('radio', { name: 'Google', exact: true }).click()
    const saved = main.getByText(t(locale, 'settings.voice.google.saved'), { exact: true })
    if (!(await saved.isVisible())) {
      await main.getByLabel(t(locale, 'settings.voice.google.keyLabel')).fill('AIza-shots')
      await main.getByRole('button', { name: t(locale, 'settings.voice.google.save'), exact: true }).click()
    }
    const voices = main.getByRole('radiogroup', { name: t(locale, 'settings.voice.google.voices'), exact: true })
    if (!(await voices.waitFor({ timeout: 10_000 }).then(() => true, () => false))) return 'no Google voice picker after saving the key'
    await saved.scrollIntoViewIfNeeded()
  }),
  'settings-phone': then(nav('common.nav.settings'), section('settings.section.phone')),
}

/** The session step each session screen photographs. */
const SESSION = { lesson: 'new', review: 'review', practice: 'practice', 'talk-step': 'talk', task: 'task', done: 'done' } as const
type SessionScreen = keyof typeof SESSION

/** Plays the demo session from Today, photographing each wanted step the first time it shows. */
async function shootSession(page: Page, locale: Locale, viewport: Viewport, wanted: SessionScreen[]): Promise<void> {
  const pending = new Set(wanted)
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t(locale, key), exact: true })
  const heading = (key: string) => main.getByRole('heading', { name: t(locale, key), exact: true })
  const steps = {
    review: reviewCard(page, locale),
    new: button('session.new.gotIt'),
    practice: heading('session.practice.title'),
    talk: heading('session.talk.title'),
    task: heading('session.task.title'),
    done: heading('session.done.title'),
  }
  const shoot = async (step: keyof typeof steps) => {
    for (const screen of pending) {
      if (SESSION[screen] !== step) continue
      await snap(page, shotFile(screen, locale, viewport))
      pending.delete(screen)
    }
  }

  const start = await firstVisible([button('today.start')])
  try {
    if (!start) throw new Error('no start-session button on Today')
    await start.click()
    // Each pass finishes one card, one topic or one whole step.
    for (let pass = 0; pass < 300 && pending.size > 0; pass++) {
      await expect(Object.values(steps).reduce((a, b) => a.or(b)).first()).toBeVisible()
      if (await steps.done.isVisible()) {
        await shoot('done')
        break
      }
      if (await steps.review.first().isVisible()) {
        await shoot('review')
        await answerReviewCard(page, locale)
      } else if (await steps.new.isVisible()) {
        await shoot('new')
        const title = await main.getByRole('heading', { level: 2 }).first().innerText()
        await steps.new.click()
        await expect(main.getByRole('heading', { level: 2, name: title, exact: true })).toBeHidden()
      } else if (await steps.practice.isVisible()) {
        await shoot('practice')
        await answerPractice(page, locale)
        await expect(steps.practice).toBeHidden()
      } else if (await steps.talk.isVisible()) {
        await shoot('talk')
        await leaveTalk(page, locale)
        await expect(steps.talk).toBeHidden()
      } else if (await steps.task.isVisible()) {
        await shoot('task')
        await reportTask(page, locale)
        await expect(steps.task).toBeHidden()
      }
    }
    for (const screen of pending) skip(screen, locale, viewport, `the demo session had no ${SESSION[screen]} step`)
  } catch (error) {
    for (const screen of pending) skip(screen, locale, viewport, `session: ${firstLine(error)}`)
  }
}

/** Switches the first-run screens' language with the app's own switch. */
async function chooseLocale(page: Page, locale: Locale): Promise<string | undefined> {
  if ((await page.locator('html').getAttribute('lang')) === locale) return
  const name = ENDONYMS[locale]
  const control = await firstVisible([
    page.locator(`[data-lang="${locale}"]`),
    page.getByRole('radio', { name, exact: true }),
    page.getByRole('button', { name, exact: true }),
    page.getByRole('main').getByText(name, { exact: true }),
  ])
  if (!control) return `no visible ${name} language switch`
  await control.click()
  await expect(page.locator('html')).toHaveAttribute('lang', locale)
}

test('prototype reference shots', async () => {
  const screens = REF_SCREENS.filter((s) => WANTED.has(s) && refPrototype(s) === 'a')
  test.skip(screens.length === 0, 'No prototype screen selected')
  mkdirSync(join(SHOTS_DIR, 'ref'), { recursive: true })
  const browser: Browser = await chromium.launch()
  try {
    for (const { locale, viewport } of COMBOS) {
      const context = await browser.newContext({ viewport: VIEWPORTS[viewport], colorScheme: 'light', reducedMotion: 'reduce' })
      for (const screen of screens) {
        const page = await context.newPage()
        try {
          await page.goto(`${PROTOTYPE}#${screen}`)
          // The switch sits in a closed drawer at phone width, so click from script.
          await page.locator(`[data-lang="${locale}"]`).dispatchEvent('click')
          await snap(page, join('ref', shotFile(screen, locale, viewport)))
        } catch (error) {
          console.log(`[shots] no reference ${shotFile(screen, locale, viewport)}: ${firstLine(error)}`)
        }
        await page.close()
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
})

/** Prototype C (Plan 13): the Gurus pages, the builder's six steps and the plan page with its Guru panel. */
test('prototype C reference shots', async () => {
  const screens = REF_C_SCREENS.filter((s) => WANTED.has(s))
  test.skip(screens.length === 0, 'No prototype C screen selected')
  mkdirSync(join(SHOTS_DIR, 'ref'), { recursive: true })
  const browser: Browser = await chromium.launch()
  try {
    for (const { locale, viewport } of COMBOS) {
      const context = await browser.newContext({ viewport: VIEWPORTS[viewport], colorScheme: 'light', reducedMotion: 'reduce' })
      for (const screen of screens) {
        const page = await context.newPage()
        const step = MAKE_GURU.indexOf(screen)
        const newPlan = NEW_PLAN.includes(screen)
        const hash = screen === 'today' ? 'today' : screen === 'roadmap' ? 'plan/tr' : screen === 'plan-ladder' ? 'plan/go' : newPlan ? 'new' : screen === 'gurus' || step >= 0 ? 'gurus' : 'guru/ahmet'
        try {
          await page.goto(`${PROTOTYPE_C}#${hash}`)
          await page.locator(`[data-lang="${locale}"]`).dispatchEvent('click')
          if (screen === 'guru-knows') await page.locator('[data-tab="knows"]').dispatchEvent('click')
          if (step >= 0) {
            await page.locator('[data-modal="builder"]').first().dispatchEvent('click')
            for (let i = 0; i < step; i++) await page.locator('[data-bnext]').dispatchEvent('click')
          }
          // New plan: the type picked shows its details (a language's levels, a topic's stages); Draft my plan writes it.
          if (newPlan && screen !== 'new-plan-1') await page.locator(`[data-ntype="${screen === 'new-plan-topic' ? 'topic' : 'lang'}"]`).dispatchEvent('click')
          if (screen === 'new-plan-3') await page.locator('[data-dday]').first().scrollIntoViewIfNeeded()
          if (screen === 'new-plan-draft-writing' || screen === 'new-plan-draft') {
            await page.locator('[data-nnext]').dispatchEvent('click')
            // Writing: the first step is working. Ready: all four done after 4 × 700 ms.
            if (screen === 'new-plan-draft') await page.waitForTimeout(3500)
          }
          await snap(page, join('ref', shotFile(screen, locale, viewport)))
        } catch (error) {
          console.log(`[shots] no reference ${shotFile(screen, locale, viewport)}: ${firstLine(error)}`)
        }
        await page.close()
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
})

/** Gallery → Make a Guru, filled in like the prototype's Nermin Teyze, photographing each wanted step. */
async function shootMakeGuru(page: Page, locale: Locale, viewport: Viewport, wanted: string[]): Promise<void> {
  const pending = new Set(wanted)
  try {
    const reason = await openNav(page, locale, ['common.nav.gurus'])
    if (reason) throw new Error(reason)
    const main = page.getByRole('main')
    await main.getByRole('button', { name: t(locale, 'gurus.make.action'), exact: true }).first().click()
    const dialog = page.getByRole('dialog')
    for (const [i, screen] of MAKE_GURU.entries()) {
      if (pending.size === 0) break
      if (i === 0) await dialog.getByRole('textbox', { name: t(locale, 'gurus.make.who.name'), exact: true }).fill('Nermin Teyze')
      if (i === 1) {
        await dialog.getByRole('textbox', { name: t(locale, 'gurus.make.calling.role'), exact: true }).fill('Neighbour for everyday chat')
        await dialog
          .getByRole('textbox', { name: t(locale, 'gurus.make.calling.personality'), exact: true })
          .fill('Chatty auntie from Kadıköy. Never switches to English. Asks about your day, the market prices, your family.')
      }
      // Meet waits for its greeting (the fake AI's, or the fixed one).
      if (i === 5) await expect(dialog.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 })
      await page.mouse.move(1, 1)
      if (pending.has(screen)) {
        await snap(page, shotFile(screen, locale, viewport))
        pending.delete(screen)
      }
      if (i < MAKE_GURU.length - 1) await dialog.getByRole('button', { name: t(locale, 'gurus.make.continue'), exact: true }).click()
    }
  } catch (error) {
    for (const screen of pending) skip(screen, locale, viewport, `make a Guru: ${firstLine(error)}`)
  }
}

test('first run: welcome', async ({ launchApp }) => {
  const screens = ['welcome'].filter((s) => WANTED.has(s))
  test.skip(screens.length === 0, 'No first-run screen selected')
  for (const { locale, viewport } of COMBOS) {
    const { app, page } = await launchApp({ fakeAi: true })
    await page.setViewportSize(VIEWPORTS[viewport])
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await shootFirstRun(page, locale, viewport, screens)
    await app.close()
  }
})

async function shootFirstRun(page: Page, locale: Locale, viewport: Viewport, screens: string[]): Promise<void> {
  const unreachable = await chooseLocale(page, locale)
  if (unreachable) {
    for (const screen of screens) skip(screen, locale, viewport, unreachable)
    return
  }
  if (WANTED.has('welcome')) await snap(page, shotFile('welcome', locale, viewport))
}

const AI_PLAN_SCREENS = [...NEW_PLAN, 'today-draft', 'plan-ladder']
const GO_TOPIC = 'Backend engineering with Go'

/**
 * Plans written by AI (Plan 20), on a fresh learner with the fake AI slowed down so a draft can be caught writing:
 * the New plan window for German (and a topic's What step), the draft writing and ready, a Go draft left writing on
 * Today, and the Go plan's ladder with "Write Applied now".
 */
async function shootAiPlans(page: Page, locale: Locale, viewport: Viewport, wanted: string[]): Promise<void> {
  const pending = new Set(wanted)
  const shoot = async (screen: string) => {
    if (!pending.has(screen)) return
    await page.mouse.move(1, 1)
    await snap(page, shotFile(screen, locale, viewport))
    pending.delete(screen)
  }
  const dialog = page.getByRole('dialog')
  const named = (key: string) => dialog.getByRole('button', { name: t(locale, key), exact: true })
  const startsWith = (key: string) => dialog.getByRole('button', { name: new RegExp(`^${t(locale, key)}`) })
  const open = async () => {
    const reason = await openNav(page, locale, ['common.newPlan'])
    if (reason) throw new Error(reason)
    await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.type.question') })).toBeVisible()
  }
  const toDraft = async (onStep: (step: 'about' | 'goal') => Promise<void> = async () => undefined) => {
    await named('learning.newPlan.next').click()
    await onStep('about')
    await named('learning.newPlan.next').click()
    for (const material of ['native', 'clips']) {
      const toggle = dialog.getByRole('switch', { name: t(locale, `learning.newPlan.materials.${material}.title`), exact: true })
      // A topic plan has no materials.
      if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-checked')) === 'true') await toggle.click()
    }
    // The Goal step opens on its days (Plan 14), whatever toggling the materials scrolled to.
    await dialog.getByRole('group', { name: t(locale, 'learning.newPlan.goal.days'), exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await onStep('goal')
    await named('learning.newPlan.next').click()
    await expect(named('learning.newPlan.draft.start')).toBeEnabled()
  }
  const german = new Intl.DisplayNames([locale], { type: 'language' }).of('de') ?? 'de'
  try {
    await completeOnboarding(page, locale, 'Mahmoud')
    await open()
    await shoot('new-plan-1')
    await named('learning.newPlan.next').click()
    await dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.language') }).getByRole('button', { name: new RegExp(`^${german}`) }).click()
    await shoot('new-plan-2')
    if (pending.has('new-plan-topic')) {
      await named('learning.newPlan.back').click()
      await startsWith('learning.newPlan.type.topic.title').click()
      await named('learning.newPlan.next').click()
      await dialog.getByRole('textbox', { name: t(locale, 'learning.newPlan.what.topic') }).fill(GO_TOPIC)
      await shoot('new-plan-topic')
      await named('learning.newPlan.back').click()
      await startsWith('learning.newPlan.type.language.title').click()
      await named('learning.newPlan.next').click()
      await dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.language') }).getByRole('button', { name: new RegExp(`^${german}`) }).click()
    }
    await toDraft(async (step) => shoot(step === 'about' ? 'new-plan-about' : 'new-plan-3'))
    await named('learning.newPlan.draft.start').click()
    await expect(named('learning.newPlan.draft.stop')).toBeVisible()
    await expect(dialog.getByText(t(locale, 'today.setup.status.running')).first()).toBeAttached()
    await shoot('new-plan-draft-writing')
    await expect(named('learning.newPlan.draft.make')).toBeVisible({ timeout: 30_000 })
    await shoot('new-plan-draft')
    await named('learning.newPlan.draft.make').click()
    await expect(dialog).toBeHidden()
    if (!pending.has('today-draft') && !pending.has('plan-ladder')) return

    // A Go plan, left writing: Today shows its card. Then it is made, and its plan page shows the ladder.
    await open()
    await startsWith('learning.newPlan.type.topic.title').click()
    await named('learning.newPlan.next').click()
    await dialog.getByRole('textbox', { name: t(locale, 'learning.newPlan.what.topic') }).fill(GO_TOPIC)
    await toDraft()
    await named('learning.newPlan.draft.start').click()
    await named('learning.newPlan.close').last().click()
    await expect(dialog).toBeHidden()
    const reason = await openNav(page, locale, ['common.nav.today'])
    if (reason) throw new Error(reason)
    const card = page.getByRole('main').getByRole('region').filter({ has: page.getByRole('button', { name: t(locale, 'today.draft.open'), exact: true }) })
    await expect(card.first()).toBeVisible()
    await shoot('today-draft')
    const ready = card.filter({ hasText: GO_TOPIC })
    await expect(ready.getByText(t(locale, 'today.setup.status.running'))).toHaveCount(0, { timeout: 30_000 })
    await ready.getByRole('button', { name: t(locale, 'today.draft.open'), exact: true }).click()
    await named('learning.newPlan.draft.make').click()
    await expect(dialog).toBeHidden()
    const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
    if (await menu.isVisible()) await menu.click()
    await page.locator('nav, aside').getByRole('button', { name: new RegExp(`^${GO_TOPIC}`) }).first().click()
    const ladder = page.getByRole('main').getByRole('region', { name: t(locale, 'roadmap.ladder.stages'), exact: true })
    await expect(ladder).toBeVisible()
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0
    })
    await shoot('plan-ladder')
  } catch (error) {
    for (const screen of pending) skip(screen, locale, viewport, `plans written by AI: ${firstLine(error)}`)
  }
}

test('plans written by AI: the New plan window, a draft writing and ready, the Today card and the ladder', async ({ launchApp }) => {
  const screens = AI_PLAN_SCREENS.filter((s) => WANTED.has(s))
  test.skip(screens.length === 0, 'No New plan screen selected')
  test.setTimeout(600_000)
  for (const { locale, viewport } of COMBOS) {
    const { app, page } = await launchApp({ fakeAi: true, fakeAiDelayMs: 1200 })
    await page.setViewportSize(VIEWPORTS[viewport])
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await shootAiPlans(page, locale, viewport, screens)
    await app.close()
  }
})

test('demo learner: every screen', async ({ launchApp }) => {
  const pages = (Object.keys(REACH) as Screen[]).filter((s) => WANTED.has(s))
  const session = (Object.keys(SESSION) as SessionScreen[]).filter((s) => WANTED.has(s))
  const builder = MAKE_GURU.filter((s) => WANTED.has(s))
  test.skip(pages.length + session.length + builder.length === 0, 'No demo-learner screen selected')
  // A fresh demo learner per language and size: the session uses up the due cards.
  for (const { locale, viewport } of COMBOS) {
    const { app, page } = await launchApp({ demoSeed: true, fakeAi: true, fakeAudio: true })
    await page.setViewportSize(VIEWPORTS[viewport])
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await page.evaluate((l) => (window as unknown as RendererWindow).allemni.setLocale({ locale: l, scope: 'ui' }), locale)
    for (const screen of pages) {
      try {
        await reset(page)
        const reason = await REACH[screen]?.(page, locale)
        if (reason) skip(screen, locale, viewport, reason)
        else await snap(page, shotFile(screen, locale, viewport))
      } catch (error) {
        skip(screen, locale, viewport, firstLine(error))
      }
    }
    if (builder.length > 0) {
      await reset(page)
      await shootMakeGuru(page, locale, viewport, builder)
    }
    if (session.length > 0) {
      await reset(page)
      await shootSession(page, locale, viewport, session)
    }
    // One Electron app at a time; the fixture's own close at the end then finds it closed.
    await app.close()
  }
})

/** Every scrolled box back to its top. */
async function scrollTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0
  })
}

/** Plan 14's Today screens, on their own demo learner: they add plans and change days, which no other screen should see. */
const TODAY_SCREENS = ['today', 'today-none']
const WORK_NAME: Record<Locale, string> = { en: 'Turkish for work', ar: 'التركية للعمل' }
const GO_SHORT = 'Backend with Go'

test('Today: three plans, two of them on today; then none on today', async ({ launchApp }) => {
  const screens = TODAY_SCREENS.filter((s) => WANTED.has(s))
  test.skip(screens.length === 0, 'No Today screen selected')
  test.setTimeout(600_000)
  for (const { locale, viewport } of COMBOS) {
    const { app, page } = await launchApp({ demoSeed: true, fakeAi: true })
    try {
      await page.setViewportSize(VIEWPORTS[viewport])
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
      await call(page, 'setLocale', { locale, scope: 'ui' })
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
      const weekday = await todayWeekday(page)
      // The demo plan (every day), a second Turkish plan not on today, and the fake topic plan on every day.
      await call(page, 'createPlan', {
        language: 'tr', explanationLocale: locale, nativeLanguage: locale === 'ar' ? 'ar' : 'en', name: WORK_NAME[locale], targetLevel: 'B1', minutesPerDay: 15,
        start: { mode: 'new' }, days: without(weekday), materials: { native: false, clips: false },
      })
      await makeTopicPlan(page, locale, GO_SHORT)
      await rereadToday(page, locale)
      await page.mouse.move(1, 1)
      await scrollTop(page)
      if (WANTED.has('today')) await snap(page, shotFile('today', locale, viewport))
      if (WANTED.has('today-none')) {
        const { plans } = await call<{ plans: { id: string }[] }>(page, 'getAppState')
        for (const plan of plans) await call(page, 'updatePlan', { id: plan.id, days: without(weekday) })
        await rereadToday(page, locale)
        await page.mouse.move(1, 1)
        await scrollTop(page)
        await snap(page, shotFile('today-none', locale, viewport))
      }
    } catch (error) {
      for (const screen of screens) skip(screen, locale, viewport, `today: ${firstLine(error)}`)
    }
    await app.close()
  }
})

test('phone: pairing screen', async ({ launchApp }) => {
  test.skip(!WANTED.has('pair'), 'Pair screen not selected')
  const { page: mac } = await launchApp({ demoSeed: true, phoneLocal: true })
  const r = await mac.evaluate(() => (window as unknown as RendererWindow).allemni.setPhoneAccess({ enabled: true }))
  if (!r.ok) {
    for (const { locale, viewport } of COMBOS) skip('pair', locale, viewport, `phone access failed: ${JSON.stringify(r.error)}`)
    return
  }
  const browser = await chromium.launch()
  try {
    for (const { locale, viewport } of COMBOS) {
      const context = await browser.newContext({
        viewport: VIEWPORTS[viewport],
        locale: locale === 'ar' ? 'ar' : 'en-US',
        colorScheme: 'light',
        reducedMotion: 'reduce',
        ...(viewport === 'phone' ? { isMobile: true, hasTouch: true } : {}),
      })
      const phone = await context.newPage()
      await phone.goto(PHONE_URL)
      await phone.locator('main').waitFor()
      const unreachable = await chooseLocale(phone, locale)
      if (unreachable) skip('pair', locale, viewport, unreachable)
      else await snap(phone, shotFile('pair', locale, viewport))
      await context.close()
    }
  } finally {
    await browser.close()
  }
})
