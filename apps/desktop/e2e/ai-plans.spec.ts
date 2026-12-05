import AxeBuilder from '@axe-core/playwright'
import { chromium, devices, type Locator, type Page } from '@playwright/test'
import type { Locale } from '@allemni/core'
import { answerPractice, completeOnboarding, everyDay, expect, goTo, openNav, playSession, startPlan, t, test, type RendererWindow } from './fixtures'

// Plan 20: plans written by AI, on the e2e fake AI (fixtures/fake-ai.json). German is the success path; the fake
// Turkish draft is too small for the 31 core A1 topics, so it fails the critic by design (decision 15).

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']
const PHONE_URL = 'http://127.0.0.1:47821'
/** What the fixture writes: its German topic titles and its Go topic titles. */
const GERMAN_TOPICS = ['Articles: der, die, das', 'Present tense of regular verbs', 'The verb comes second', 'Greetings', 'Numbers 1 to 20', 'Introducing yourself', 'Umlauts ä, ö, ü', 'I can introduce myself']
const GERMAN = 'German for daily life'
const GO = 'Backend engineering with Go'

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A message with its ICU arguments filled in, for plain `{name}` and `{n, number}` arguments only. */
function fill(locale: Locale, key: string, values: Record<string, string | number>): string {
  return t(locale, key).replace(/\{(\w+)(?:, number)?\}/g, (_, name: string) => String(values[name] ?? ''))
}
const strip = (text: string) => text.replace(/<\/?\w+>/g, '')

/** Calls the preload API in the renderer and returns its data, or throws its error. */
async function call<T>(page: Page, method: keyof RendererWindow['allemni'], input?: unknown): Promise<T> {
  const r = await page.evaluate(
    ([m, i]) => (window as unknown as { allemni: Record<string, (input?: unknown) => Promise<{ ok: boolean; data?: unknown; error?: unknown }>> }).allemni[m]?.(i),
    [method, input] as const,
  )
  if (!r?.ok) throw new Error(`${method}: ${JSON.stringify(r?.error)}`)
  return r.data as T
}

function dialogOf(page: Page) {
  return page.getByRole('dialog')
}

async function openNewPlan(page: Page, locale: Locale): Promise<Locator> {
  const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('navigation', { name: t(locale, 'common.nav.label') }).getByRole('button', { name: t(locale, 'common.newPlan'), exact: true }).click()
  const dialog = dialogOf(page)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.type.question') })).toBeVisible()
  return dialog
}

function button(dialog: Locator, locale: Locale, key: string): Locator {
  return dialog.getByRole('button', { name: t(locale, key), exact: true })
}

async function next(dialog: Locator, locale: Locale): Promise<void> {
  await button(dialog, locale, 'learning.newPlan.next').click()
}

type Walk = { onStep?: (step: 'type' | 'what' | 'about' | 'goal' | 'draft') => Promise<void> }

/** Type → What (a language, `to` as the target) → About → Goal → Draft, with each step's defaults. */
async function walkLanguage(page: Page, locale: Locale, language: string, o: Walk & { to?: string } = {}): Promise<Locator> {
  const dialog = dialogOf(page)
  await o.onStep?.('type')
  await dialog.getByRole('button', { name: new RegExp(`^${escapeRegExp(t(locale, 'learning.newPlan.type.language.title'))}`) }).click()
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.what.languageQuestion') })).toBeVisible()
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(language) ?? language
  await dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.language') }).getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) }).click()
  if (o.to) {
    // The first click sets where you are now (A1 again), the second the target.
    const levels = dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.levels') })
    await levels.getByRole('button', { name: /^A1\b/ }).click()
    await levels.getByRole('button', { name: new RegExp(`^${o.to}\\b`) }).click()
  }
  await o.onStep?.('what')
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.about.question') })).toBeVisible()
  await o.onStep?.('about')
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.goal.question') })).toBeVisible()
  // On Today whatever the weekday.
  await everyDay(dialog, locale)
  for (const material of ['native', 'clips']) {
    const toggle = dialog.getByRole('switch', { name: t(locale, `learning.newPlan.materials.${material}.title`), exact: true })
    if ((await toggle.getAttribute('aria-checked')) === 'true') await toggle.click()
  }
  await o.onStep?.('goal')
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.draft.question') })).toBeVisible()
  await o.onStep?.('draft')
  return dialog
}

/** Type → What (the topic, `depth`) → About → Goal → Draft. */
async function walkTopic(page: Page, locale: Locale, topic: string, depth: 'basics' | 'core' | 'applied' | 'mastery', o: Walk = {}): Promise<Locator> {
  const dialog = dialogOf(page)
  await dialog.getByRole('button', { name: new RegExp(`^${escapeRegExp(t(locale, 'learning.newPlan.type.topic.title'))}`) }).click()
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.what.topicQuestion') })).toBeVisible()
  await dialog.getByRole('textbox', { name: t(locale, 'learning.newPlan.what.topic') }).fill(topic)
  await dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.depth') }).getByRole('button', { name: new RegExp(`^${escapeRegExp(t(locale, `common.rung.stage.${depth}`))}`) }).click()
  await o.onStep?.('what')
  await next(dialog, locale)
  await o.onStep?.('about')
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.goal.question') })).toBeVisible()
  await everyDay(dialog, locale)
  await o.onStep?.('goal')
  await next(dialog, locale)
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.draft.question') })).toBeVisible()
  await o.onStep?.('draft')
  return dialog
}

/** A draft step's row, by its title ("Reading sources"). */
function stepRow(scope: Locator, locale: Locale, step: 'sources' | 'graph' | 'critic' | 'clips'): Locator {
  return scope.getByRole('listitem').filter({ hasText: t(locale, `learning.newPlan.draft.steps.${step}.title`) })
}

/** The ready review: "Written by {guru} just now". */
function written(dialog: Locator, locale: Locale, guru: string): Locator {
  return dialog.getByRole('heading', { name: strip(fill(locale, 'learning.newPlan.draft.written', { guru })) })
}

/** The plan page of the plan named `name`, from the sidebar. */
async function openPlan(page: Page, locale: Locale, name: string): Promise<void> {
  const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('navigation', { name: t(locale, 'common.nav.label') }).getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) }).first().click()
}

function ladder(page: Page, locale: Locale, kind: 'levels' | 'stages'): Locator {
  return page.getByRole('main').getByRole('region', { name: t(locale, `roadmap.ladder.${kind}`), exact: true })
}

function rung(scope: Locator, label: string): Locator {
  return scope.getByRole('listitem').filter({ has: scope.page().getByText(label, { exact: true }) })
}

/** A German A1 → B1 draft written and made a plan; the plan in progress stays active (Plan 14). Ends on Today. */
async function makeGerman(page: Page, locale: Locale): Promise<void> {
  await openNewPlan(page, locale)
  const dialog = await walkLanguage(page, locale, 'de', { to: 'B1' })
  await button(dialog, locale, 'learning.newPlan.draft.start').click()
  await expect(written(dialog, locale, 'Lale')).toBeVisible()
  await button(dialog, locale, 'learning.newPlan.draft.make').click()
  await expect(dialog).toBeHidden()
}

async function expectFits(page: Page, what: string): Promise<void> {
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect.soft(width, `${what} scrolls sideways at 390 px`).toBeLessThanOrEqual(390)
  const inner = await page.evaluate(() =>
    Math.max(0, ...[...document.querySelectorAll('[role="dialog"], [role="dialog"] *, main, main *')].map((el) => {
      const style = getComputedStyle(el)
      return style.overflowX === 'auto' || style.overflowX === 'scroll' ? el.scrollWidth - el.clientWidth : 0
    })),
  )
  expect.soft(inner, `${what}: a box scrolls sideways at 390 px`).toBeLessThanOrEqual(0)
}

async function audit(page: Page, what: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0)
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)))
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).setLegacyMode().analyze()
  expect.soft(violations, `${what} has axe violations`).toEqual([])
}

test('German, written by AI: the estimate first, four steps, the review, then the plan with its ladder and a session', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAudio: true, fakeSources: true })
  const main = page.getByRole('main')
  await completeOnboarding(page, 'en', 'Writer')
  const turkish = await call<{ plans: { id: string; active: boolean }[] }>(page, 'getAppState')

  await openNewPlan(page, 'en')
  const dialog = await walkLanguage(page, 'en', 'de', { to: 'B1' })
  // Review Focus 4: the estimate is there before anything runs.
  await expect(dialog.getByText(/^About \$\d+\.\d\d–\$\d+\.\d\d and \d+–\d+ minutes to write\.$/)).toBeVisible()
  await expect(dialog.getByText(/^Today you have \$\d+\.\d\d of \$\d+\.\d\d left for AI\.$/)).toBeVisible()
  await button(dialog, 'en', 'learning.newPlan.draft.start').click()

  await expect(written(dialog, 'en', 'Lale')).toBeVisible()
  await expect(stepRow(dialog, 'en', 'sources').getByText('3 sources', { exact: true })).toBeVisible()
  await expect(stepRow(dialog, 'en', 'graph').getByText('16 topics', { exact: true })).toBeVisible()
  await expect(stepRow(dialog, 'en', 'critic').getByText('2 unverified', { exact: true })).toBeVisible()
  // No clips matched: a zero is not shown as a result.
  await expect(stepRow(dialog, 'en', 'clips').getByText(/^\d+ clips?$/)).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: t('en', 'learning.newPlan.draft.name') })).toHaveValue(GERMAN)
  await expect(dialog.getByText("Here's your plan: everyday German, from greetings to small talk.")).toBeVisible()
  const levels = dialog.getByRole('list', { name: t('en', 'learning.newPlan.draft.levels'), exact: true })
  await expect(levels.getByRole('listitem')).toHaveCount(3)
  await expect(levels.getByRole('listitem').nth(2)).toContainText(t('en', 'learning.newPlan.draft.later'))
  // The sources open outside the app, and each says only what is true of it.
  await dialog.getByText(fill('en', 'learning.newPlan.draft.sources', { count: 3 })).click()
  await expect(dialog.getByRole('link', { name: 'CEFR Companion Volume' })).toHaveAttribute('target', '_blank')
  await expect(dialog.getByText(t('en', 'learning.newPlan.draft.cited'), { exact: true })).toHaveCount(3)

  await button(dialog, 'en', 'learning.newPlan.draft.make').click()
  await expect(dialog).toBeHidden()
  const state = await call<{ plans: { id: string; name: string; active: boolean; kind: string; code: string }[] }>(page, 'getAppState')
  // A new plan keeps the one in progress (Plan 14); opening it makes it active.
  expect(state.plans.find((p) => p.name === GERMAN)).toMatchObject({ kind: 'language', code: 'DE', active: false })
  expect(state.plans.find((p) => p.active)?.id).toBe(turkish.plans.find((p) => p.active)?.id)
  expect(state.plans).toHaveLength(turkish.plans.length + 1)

  await openPlan(page, 'en', GERMAN)
  expect((await call<{ plans: { name: string; active: boolean }[] }>(page, 'getAppState')).plans.find((p) => p.active)?.name).toBe(GERMAN)
  const steps = ladder(page, 'en', 'levels')
  await expect(rung(steps, 'A1')).toContainText(t('en', 'roadmap.ladder.now'))
  await expect(rung(steps, 'A2')).not.toContainText(t('en', 'roadmap.ladder.unwritten'))
  await expect(rung(steps, 'B1')).toContainText(t('en', 'roadmap.ladder.unwritten'))
  await expect(main.getByText(GERMAN_TOPICS[0] ?? '', { exact: true }).first()).toBeVisible()

  // Today's German card: its session teaches one of the fixture's topics.
  await goTo(page, 'en', 'today')
  await startPlan(page, 'en', GERMAN)
  await expect(main.getByRole('button', { name: t('en', 'session.new.gotIt'), exact: true })).toBeVisible()
  const title = await main.getByRole('heading', { level: 2 }).first().innerText()
  expect(GERMAN_TOPICS).toContain(title)
})

test('Write B1 now: the next rung is written from the plan page and appended; A1 and A2 keep their topics', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true })
  await completeOnboarding(page, 'en', 'Writer')
  await makeGerman(page, 'en')
  await openPlan(page, 'en', GERMAN)
  const steps = ladder(page, 'en', 'levels')
  const nodes = async () =>
    Object.fromEntries((await call<{ levels: { level: string; nodes: { id: string }[] }[] }>(page, 'getRoadmap')).levels.map((l) => [l.level, l.nodes.map((n) => n.id)]))
  const before = await nodes()
  expect(before['B1'] ?? []).toEqual([])
  await steps.getByRole('button', { name: fill('en', 'roadmap.ladder.write', { level: 'B1' }), exact: true }).click()
  await expect(rung(steps, 'B1')).not.toContainText(t('en', 'roadmap.ladder.unwritten'))
  await expect(steps.getByRole('button', { name: fill('en', 'roadmap.ladder.write', { level: 'B1' }) })).toBeHidden()
  const after = await nodes()
  // B1 is appended; A1 and A2 keep their ids.
  expect(after['B1']?.length).toBeGreaterThan(0)
  expect(after['A1']).toEqual(before['A1'])
  expect(after['A2']).toEqual(before['A2'])
})

test('Master a topic: Go to Applied with Deniz; GO in the sidebar, three stages, a session with no audio', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAudio: true })
  const main = page.getByRole('main')
  await completeOnboarding(page, 'en', 'Gopher')
  await openNewPlan(page, 'en')
  const dialog = await walkTopic(page, 'en', GO, 'applied', {
    async onStep(step) {
      if (step === 'what') await expect(dialogOf(page).getByRole('button', { name: /with Deniz/ })).toBeVisible()
    },
  })
  await button(dialog, 'en', 'learning.newPlan.draft.start').click()
  await expect(written(dialog, 'en', 'Deniz')).toBeVisible()
  await expect(stepRow(dialog, 'en', 'clips')).toContainText(t('en', 'learning.newPlan.draft.steps.clips.skipped'))
  await expect(dialog.getByRole('textbox', { name: t('en', 'learning.newPlan.draft.name') })).toHaveValue(GO)
  await button(dialog, 'en', 'learning.newPlan.draft.make').click()
  await expect(dialog).toBeHidden()

  const nav = page.getByRole('navigation', { name: t('en', 'common.nav.label') })
  await expect(nav.getByRole('button', { name: new RegExp(`^${escapeRegExp(GO)}`) }).locator('span[aria-hidden="true"]').first()).toHaveText('GO')
  await openPlan(page, 'en', GO)
  const stages = ladder(page, 'en', 'stages')
  await expect(stages.getByRole('listitem')).toHaveCount(3)
  for (const [i, stage] of ['basics', 'core', 'applied'].entries()) await expect(stages.getByRole('listitem').nth(i)).toContainText(t('en', `common.rung.stage.${stage}`))

  // The plan's Guru: Deniz; Kerem and Selin can take over, Ahmet (a Turkish teacher) cannot.
  const guru = main.getByRole('region', { name: t('en', 'gurus.plan.eyebrow'), exact: true })
  await expect(guru.getByText('Deniz', { exact: true }).first()).toBeVisible()
  await guru.getByRole('button', { name: t('en', 'gurus.plan.change'), exact: true }).click()
  const change = dialogOf(page)
  const able = change.getByRole('radiogroup')
  for (const name of ['Deniz', 'Kerem', 'Selin']) await expect(able.getByRole('radio', { name: new RegExp(`^${name}`) })).toBeEnabled()
  await expect(change.getByRole('radio', { name: /^Ahmet/ })).toBeDisabled()
  await change.getByRole('button', { name: t('en', 'gurus.plan.cancel'), exact: true }).click()
  await expect(change).toBeHidden()

  await goTo(page, 'en', 'today')
  await startPlan(page, 'en', GO)
  let sawPlay = false
  await playSession(page, 'en', {
    async practice() {
      sawPlay ||= await main.getByRole('button', { name: t('en', 'common.audio.play') }).first().isVisible().catch(() => false)
      await answerPractice(page, 'en')
    },
  })
  expect(sawPlay).toBe(false)
  await expect(main.getByRole('button', { name: t('en', 'common.audio.play') })).toHaveCount(0)
})

test('Turkish with AI: the fake draft misses the core A1 topics, the critic fails it, and the built-in course is offered (Review Focus 3)', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true })
  await completeOnboarding(page, 'en', 'Reference')
  await openNewPlan(page, 'en')
  const dialog = await walkLanguage(page, 'en', 'tr')
  await button(dialog, 'en', 'learning.newPlan.draft.start').click()
  const critic = stepRow(dialog, 'en', 'critic')
  await expect(critic).toContainText(/The draft missed \d+ core A1 topics: /)
  await button(dialog, 'en', 'learning.newPlan.draft.useBuiltInButton').click()
  await expect(dialog).toBeHidden()
  const state = await call<{ plans: { origin: string; language: string; active: boolean }[] }>(page, 'getAppState')
  expect(state.plans.filter((p) => p.active)).toEqual([expect.objectContaining({ origin: 'seed', language: 'tr' })])
  await openNav(page, 'en', 'plan')
  await expect(page.getByRole('main').getByText(t('en', 'roadmap.draftNote'))).toBeVisible()
})

test('AI off: Turkish is the built-in course and makes a plan; German needs AI, with no primary button (Review Focus 5)', async ({ launchApp }) => {
  const { page } = await launchApp()
  await completeOnboarding(page, 'en', 'Offline')
  await openNewPlan(page, 'en')
  let dialog = await walkLanguage(page, 'en', 'de')
  await expect(dialog.getByText(strip(t('en', 'learning.newPlan.draft.needsAi')))).toBeVisible()
  await expect(button(dialog, 'en', 'learning.newPlan.draft.start')).toHaveCount(0)
  await expect(button(dialog, 'en', 'learning.newPlan.draft.make')).toHaveCount(0)
  const refused = await page.evaluate(() => (window as unknown as RendererWindow).allemni.draftPlan({ kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'A2', explanationLocale: 'en', nativeLanguage: 'ar', minutesPerDay: 20 }))
  expect(refused).toMatchObject({ ok: false, error: { code: 'invalid_input', message: 'not_configured' } })
  await dialog.getByRole('button', { name: t('en', 'common.action.close'), exact: true }).first().click()

  await openNewPlan(page, 'en')
  dialog = await walkLanguage(page, 'en', 'tr')
  await expect(dialog.getByText(t('en', 'learning.newPlan.draft.builtInNote'))).toBeVisible()
  await button(dialog, 'en', 'learning.newPlan.draft.make').click()
  await expect(dialog).toBeHidden()
  const state = await call<{ plans: unknown[] }>(page, 'getAppState')
  expect(state.plans).toHaveLength(2)
})

test('a budget smaller than the estimate: Draft my plan is disabled and says why', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true })
  await completeOnboarding(page, 'en', 'Thrifty')
  await page.evaluate(() => (window as unknown as RendererWindow).allemni.configureAi({ mode: 'claude_code', dailyBudgetUsd: 0.1 }))
  await openNewPlan(page, 'en')
  const dialog = await walkLanguage(page, 'en', 'de')
  await expect(button(dialog, 'en', 'learning.newPlan.draft.start')).toBeDisabled()
  await expect(dialog.getByText(strip(t('en', 'learning.newPlan.draft.overBudget')))).toBeVisible()
  await expect(dialog.getByText('Today you have $0.10 of $0.10 left for AI.')).toBeVisible()
})

test('stop and continue: Stop during Building the graph, then Continue finishes without reading sources again (Review Focus 4)', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAiDelayMs: 600 })
  await completeOnboarding(page, 'en', 'Stopper')
  await openNewPlan(page, 'en')
  const dialog = await walkLanguage(page, 'en', 'de')
  await button(dialog, 'en', 'learning.newPlan.draft.start').click()
  const sources = stepRow(dialog, 'en', 'sources')
  await expect(sources.getByText('3 sources', { exact: true })).toBeVisible()
  await button(dialog, 'en', 'learning.newPlan.draft.stop').click()
  await expect(stepRow(dialog, 'en', 'graph')).toContainText(t('en', 'learning.newPlan.draft.failure.cancelled'))
  await expect(sources.getByText('3 sources', { exact: true })).toBeVisible()

  await button(dialog, 'en', 'learning.newPlan.draft.continue').click()
  // Sources stays done the whole time: never back to working.
  const watch = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const end = Date.now() + 8_000
        const tick = () => {
          const row = [...document.querySelectorAll('[role="dialog"] li')].find((li) => li.textContent?.includes('Reading sources'))
          if (!row?.textContent?.includes('3 sources')) return resolve(false)
          if (document.querySelector('[role="dialog"] input[type="text"]')) return resolve(true)
          if (Date.now() > end) return resolve(true)
          requestAnimationFrame(tick)
        }
        tick()
      }),
  )
  expect(await watch, 'Reading sources ran again').toBe(true)
  await expect(written(dialog, 'en', 'Lale')).toBeVisible({ timeout: 15_000 })
  const drafts = await call<{ steps: { id: string; status: string }[] }[]>(page, 'listPlanDrafts', {})
  expect(drafts[0]?.steps.map((s) => s.status)).toEqual(['done', 'done', 'done', 'done'])
})

test('resume after quit: close the window, quit while writing the graph, relaunch, and the Today card finishes it', async ({ launchApp }) => {
  const first = await launchApp({ fakeAi: true, fakeAiDelayMs: 600 })
  await completeOnboarding(first.page, 'en', 'Quitter')
  await openNewPlan(first.page, 'en')
  const dialog = await walkLanguage(first.page, 'en', 'de')
  await button(dialog, 'en', 'learning.newPlan.draft.start').click()
  await expect(stepRow(dialog, 'en', 'sources').getByText('3 sources', { exact: true })).toBeVisible()
  // The footer's Close (the window's own is first): the job keeps running.
  await dialog.getByRole('button', { name: t('en', 'learning.newPlan.close'), exact: true }).last().click()
  await expect(dialog).toBeHidden()
  const card = first.page.getByRole('main').getByRole('region', { name: 'Lale is writing your German plan' })
  await expect(card).toBeVisible()
  await first.app.close()

  const { page } = await launchApp({ fakeAi: true, fakeAiDelayMs: 600, dataDir: first.dataDir })
  const main = page.getByRole('main')
  const ready = main.getByRole('region', { name: 'Your German plan is ready to review' })
  await expect(ready).toBeVisible({ timeout: 20_000 })
  await ready.getByRole('button', { name: t('en', 'today.draft.open'), exact: true }).click()
  const again = dialogOf(page)
  await button(again, 'en', 'learning.newPlan.draft.make').click()
  await expect(again).toBeHidden()
  const state = await call<{ plans: { name: string; active: boolean; origin: string }[] }>(page, 'getAppState')
  // The German plan is made; the Turkish plan stays in progress (Plan 14).
  expect(state.plans.find((p) => p.name === GERMAN)?.active).toBe(false)
  expect(state.plans.find((p) => p.active)?.origin).toBe('seed')
})

test('seed plans untouched: the demo plan reads the same after a German plan is made and the demo plan is active again (Review Focus 1)', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAi: true })
  const snapshot = async () => {
    const roadmap = await call<{ levels: { level: string; nodes: { id: string; status: string }[] }[] }>(page, 'getRoadmap')
    const progress = await call<{ pace: { projectedFinish: string | null } }>(page, 'getProgress')
    // The projected finish is computed from now; its day is what the learner sees.
    progress.pace.projectedFinish = progress.pace.projectedFinish?.slice(0, 10) ?? null
    const session = await call<{ steps: unknown[] }>(page, 'startSession')
    return { roadmap: roadmap.levels.map((l) => [l.level, l.nodes.map((n) => `${n.id}:${n.status}`)]), progress, session: JSON.stringify(session.steps) }
  }
  const before = await snapshot()
  const demo = (await call<{ plans: { id: string; active: boolean; ladder: { level: string; state: string }[] }[] }>(page, 'getAppState')).plans.find((p) => p.active)
  if (!demo) throw new Error('no demo plan')

  await makeGerman(page, 'en')
  const id = demo.id
  await page.evaluate((planId) => (window as unknown as RendererWindow).allemni.setActivePlan({ id: planId }), id)
  const after = await snapshot()
  expect(after).toEqual(before)
  const ladderNow = (await call<{ plans: { id: string; ladder: { level: string; state: string }[] }[] }>(page, 'getAppState')).plans.find((p) => p.id === id)?.ladder
  expect(ladderNow?.find((r) => r.state === 'now')?.level).toBe('A1')
})

test('Arabic at 390 px: every New plan step, the draft states, the Today card and the plan ladder fit and pass axe (Review Focus 7)', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAiDelayMs: 400 })
  await page.setViewportSize({ width: 390, height: 844 })
  await completeOnboarding(page, 'ar', 'كاتب')
  await openNewPlan(page, 'ar')
  const dialog = await walkLanguage(page, 'ar', 'de', {
    to: 'B1',
    async onStep(step) {
      await expectFits(page, `the ${step} step`)
      await audit(page, `the ${step} step`)
      if (step === 'what') {
        // The six levels wrap to three columns.
        const tops = await dialogOf(page).getByRole('group', { name: t('ar', 'learning.newPlan.what.levels') }).getByRole('button').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
        expect(new Set(tops).size).toBe(2)
      }
    },
  })
  // The stepper's five labels fit, or it says "Step 5 of 5 · …".
  await expectFits(page, 'the stepper')

  await button(dialog, 'ar', 'learning.newPlan.draft.start').click()
  await expect(button(dialog, 'ar', 'learning.newPlan.draft.stop')).toBeVisible()
  await expectFits(page, 'the draft while writing')
  await audit(page, 'the draft while writing')
  await expect(written(dialog, 'ar', 'Lale')).toBeVisible({ timeout: 20_000 })
  await expectFits(page, 'the ready draft')
  await audit(page, 'the ready draft')
  await button(dialog, 'ar', 'learning.newPlan.draft.make').click()
  await expect(dialog).toBeHidden()

  await openPlan(page, 'ar', GERMAN)
  await expect(ladder(page, 'ar', 'levels')).toBeVisible()
  await expectFits(page, 'the plan ladder')
  await audit(page, 'the plan ladder')

  // A topic plan's stages wrap to two columns, and a draft left writing shows on Today.
  await openNewPlan(page, 'ar')
  await walkTopic(page, 'ar', GO, 'applied', {
    async onStep(step) {
      if (step !== 'what') return
      const tops = await dialog.getByRole('group', { name: t('ar', 'learning.newPlan.what.depth') }).getByRole('button').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
      expect(new Set(tops).size).toBe(2)
      await expectFits(page, 'the topic What step')
      await audit(page, 'the topic What step')
    },
  })
  await button(dialog, 'ar', 'learning.newPlan.draft.start').click()
  await button(dialog, 'ar', 'learning.newPlan.close').last().click()
  await expect(dialog).toBeHidden()
  await goTo(page, 'ar', 'today')
  const card = page.getByRole('main').getByRole('region').filter({ has: page.getByRole('button', { name: t('ar', 'today.draft.open'), exact: true }) })
  await expect(card).toBeVisible()
  await expectFits(page, 'the Today draft card')
  await audit(page, 'the Today draft card')
})

test('a stopped draft fits at 390 px in Arabic and passes axe', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAiDelayMs: 600 })
  await page.setViewportSize({ width: 390, height: 844 })
  await completeOnboarding(page, 'ar', 'كاتب')
  await openNewPlan(page, 'ar')
  const dialog = await walkLanguage(page, 'ar', 'de')
  await button(dialog, 'ar', 'learning.newPlan.draft.start').click()
  await button(dialog, 'ar', 'learning.newPlan.draft.stop').click()
  await expect(button(dialog, 'ar', 'learning.newPlan.draft.continue')).toBeVisible()
  await expectFits(page, 'the stopped draft')
  await audit(page, 'the stopped draft')
})

test('phone: the plan page shows the ladder read-only, and the draft methods are not served', async ({ launchApp }) => {
  test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app always goes through Tailscale')
  const { page: mac } = await launchApp({ fakeAi: true, phoneLocal: true })
  await completeOnboarding(mac, 'en', 'Pocket')
  await makeGerman(mac, 'en')
  const access = await mac.evaluate(() => (window as unknown as RendererWindow).allemni.setPhoneAccess({ enabled: true }))
  expect(access.ok).toBe(true)
  const code = await call<{ code: string }>(mac, 'createPairingCode')

  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' })
    const phone = await context.newPage()
    await phone.goto(`${PHONE_URL}/?pair=${code.code}`)
    await phone.getByRole('main').getByRole('button', { name: t('en', 'phone.pair.submit'), exact: true }).click()
    await expect(phone.getByRole('main').getByRole('button', { name: t('en', 'today.start') })).toBeVisible()
    await openPlan(phone, 'en', GERMAN)
    const steps = ladder(phone, 'en', 'levels')
    await expect(rung(steps, 'B1')).toContainText(t('en', 'roadmap.ladder.unwritten'))
    await expect(steps.getByRole('button')).toHaveCount(0)
    await expect(steps.getByRole('button', { name: t('en', 'roadmap.ladder.changeTarget') })).toHaveCount(0)

    const headers = { 'X-Allemni': '1', 'Content-Type': 'application/json' }
    for (const method of ['draftPlan', 'makePlanFromDraft', 'writeNextRung', 'estimatePlan']) {
      const res = await context.request.post(`${PHONE_URL}/api/${method}`, { headers, data: {} })
      expect(res.status(), method).toBe(404)
    }
    const ok = await context.request.post(`${PHONE_URL}/api/getAppState`, { headers, data: {} })
    expect(ok.status()).toBe(200)
    await context.close()
  } finally {
    await browser.close()
  }
})
