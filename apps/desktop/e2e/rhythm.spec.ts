import AxeBuilder from '@axe-core/playwright'
import { chromium, devices, type Locator, type Page } from '@playwright/test'
import type { SessionDTO, StepDTO, TodayDTO, TodayStepDTO } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import {
  call,
  completeOnboarding,
  createPlan,
  dayName,
  everyDay,
  expect,
  goTo,
  makeTopicPlan,
  openSettings,
  planId,
  playSession,
  rereadToday,
  setPlanDays,
  startPlan,
  switchLanguage,
  t,
  test,
  todayWeekday,
  without,
} from './fixtures'

// Plan 14: Today shows every plan, its days, the learner's order and week. Days are set relative to the learner's
// weekday (todayWeekday), so the spec passes on any day of the week.

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']
const PHONE_URL = 'http://127.0.0.1:47821'
const GO = 'Backend engineering with Go'
/** The fake AI's Go topics (fixtures/fake-ai.json). */
const GO_TOPICS = ['Variables and types', 'Build and run a program', 'Keywords', 'A small command-line tool', 'I can write a small Go program']
const TURKISH = 'Turkish'
/** A second built-in Turkish plan, renamed so its name is its own. */
const WORK = 'Office talk'
const ARABIC_TURKISH = new Intl.DisplayNames(['ar'], { type: 'language' }).of('tr') ?? 'tr'

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

type Plans = { activePlanId: string | null; plans: { id: string; name: string; active: boolean; days: number; guru: { name: string } }[] }

function todayList(page: Page, locale: Locale): Locator {
  return page.getByRole('main').getByRole('region', { name: t(locale, 'today.list.title'), exact: true })
}

function planCard(page: Page, name: string): Locator {
  return page.getByRole('main').getByRole('article', { name, exact: true })
}

function notToday(page: Page, locale: Locale): Locator {
  return page.getByRole('main').getByRole('region', { name: t(locale, 'today.notToday.title'), exact: true })
}

function rhythm(page: Page, locale: Locale): Locator {
  return page.getByRole('main').getByRole('table', { name: t(locale, 'today.rhythm.title'), exact: true })
}

function nav(page: Page, locale: Locale): Locator {
  return page.getByRole('navigation', { name: t(locale, 'common.nav.label') })
}

function sidebarPlan(page: Page, locale: Locale, name: string): Locator {
  return nav(page, locale).getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) }).first()
}

/** The >90 min note: its text after the minutes ("min today is a lot. …"). */
function heavyNote(page: Page, locale: Locale): Locator {
  const tail = t(locale, 'today.heavy').split('</n>').at(-1)?.trim() ?? ''
  return page.getByRole('main').getByText(tail)
}

/** The plan page of `name`, from the sidebar (through the drawer on a phone). */
async function openPlanPage(page: Page, locale: Locale, name: string): Promise<void> {
  const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
  if (await menu.isVisible()) await menu.click()
  await sidebarPlan(page, locale, name).click()
}

function daysPanel(page: Page, locale: Locale): Locator {
  return page.getByRole('main').getByRole('group', { name: t(locale, 'roadmap.days.label'), exact: true })
}

/** The names of Today's cards, top to bottom. */
const cardNames = (page: Page, locale: Locale) => todayList(page, locale).getByRole('article').locator('h3').allInnerTexts()

/** The sidebar's plan names, top to bottom. */
async function sidebarOrder(page: Page, locale: Locale, names: string[]): Promise<string[]> {
  const tops = await Promise.all(names.map(async (name) => ({ name, top: (await sidebarPlan(page, locale, name).boundingBox())?.y ?? 0 })))
  return tops.sort((a, b) => a.top - b.top).map((p) => p.name)
}

/** What a Today chip says about a started session's step (Review Focus 2). */
function chipOf(step: StepDTO): TodayStepDTO {
  switch (step.kind) {
    case 'reviews':
      return { kind: 'reviews', minutes: step.minutes, count: step.cards.length, title: null }
    case 'new':
    case 'talk':
      return { kind: step.kind, minutes: step.minutes, count: step.nodes.length, title: step.nodes[0]?.title ?? null }
    case 'practice':
      return { kind: 'practice', minutes: step.minutes, count: step.nodes.length, title: null }
    case 'task':
      return { kind: 'task', minutes: step.minutes, count: 1, title: step.node.title }
  }
}

async function expectFits(page: Page, what: string): Promise<void> {
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect.soft(width, `${what} scrolls sideways at 390 px`).toBeLessThanOrEqual(390)
}

async function audit(page: Page, what: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0)
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)))
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).setLegacyMode().analyze()
  expect.soft(violations, `${what} has axe violations`).toEqual([])
}

test("a new plan keeps the one in progress; Start opens that plan's own session, and it is done today (Review Focus 1, 2)", async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true, fakeAudio: true, fakeSources: true })
  const main = page.getByRole('main')
  await completeOnboarding(page, 'en', 'Rhythm')
  const turkish = await planId(page, TURKISH)
  await makeTopicPlan(page, 'en', GO)

  // The owner's bug: making B leaves A in progress, and Talk's Guru is still A's.
  const state = await call<Plans>(page, 'getAppState')
  expect(state.activePlanId).toBe(turkish)
  expect(state.plans.find((p) => p.active)?.guru.name).toBe('Ahmet')

  await goTo(page, 'en', 'today')
  await expect(todayList(page, 'en').getByRole('article')).toHaveCount(2)
  expect(await cardNames(page, 'en')).toEqual([TURKISH, GO])
  // A is the first to do: raised, with the view's one primary.
  await expect(planCard(page, TURKISH).getByRole('button', { name: t('en', 'today.start'), exact: true })).toBeVisible()
  await expect(planCard(page, GO).getByRole('button', { name: t('en', 'today.card.start'), exact: true })).toBeVisible()
  await expect(main.getByRole('button', { name: t('en', 'today.start'), exact: true })).toHaveCount(1)

  // Each card's chips are its own plan's topics.
  const day = await call<TodayDTO>(page, 'getToday')
  const goNext = day.plans.find((p) => p.planId !== turkish)?.next?.en ?? ''
  const turkishNext = day.plans.find((p) => p.planId === turkish)?.next?.en ?? ''
  expect(GO_TOPICS).toContain(goNext)
  expect(GO_TOPICS).not.toContain(turkishNext)
  await expect(planCard(page, GO).getByRole('list', { name: t('en', 'today.card.steps') })).toContainText(goNext)
  await expect(planCard(page, TURKISH).getByRole('list', { name: t('en', 'today.card.steps') })).toContainText(turkishNext)
  await expect(planCard(page, TURKISH)).not.toContainText(goNext)

  // Start on B: its session teaches a Go topic, and B is now the plan in progress.
  await startPlan(page, 'en', GO)
  await expect(main.getByRole('button', { name: t('en', 'session.new.gotIt'), exact: true })).toBeVisible()
  expect(GO_TOPICS).toContain(await main.getByRole('heading', { level: 2 }).first().innerText())
  expect((await call<Plans>(page, 'getAppState')).activePlanId).toBe(await planId(page, GO))
  await playSession(page, 'en')
  await main.getByRole('button', { name: t('en', 'session.done.home') }).click()

  // A session of new topics alone still counts: B is done today, and A is raised again.
  await expect(planCard(page, GO).getByText(t('en', 'today.card.done'), { exact: true })).toBeVisible()
  await expect(planCard(page, TURKISH).getByRole('button', { name: t('en', 'today.start'), exact: true })).toBeVisible()
  await expect(planCard(page, TURKISH).getByText(t('en', 'today.card.done'), { exact: true })).toHaveCount(0)
})

test('an existing learner, then days, the heavy note and order: off days wait, and the order survives a relaunch (Review Focus 2, 3, 4)', async ({ launchApp }) => {
  const { app, page, dataDir } = await launchApp({ demoSeed: true, fakeAi: true, fakeAudio: true, fakeSources: true })
  const main = page.getByRole('main')
  const weekday = await todayWeekday(page)

  // Review Focus 4: the demo plan is one card, on every day, first, and Start runs the steps it shows.
  await expect(todayList(page, 'en').getByRole('article')).toHaveCount(1)
  const demo = await call<Plans>(page, 'getAppState')
  expect(demo.plans.map((p) => [p.name, p.days])).toEqual([[TURKISH, 127]])
  const preview = (await call<TodayDTO>(page, 'getToday')).plans[0]
  const session = await call<SessionDTO>(page, 'startSession')
  expect(session.steps.map(chipOf)).toEqual(preview?.steps)
  expect(preview?.due).toBeGreaterThan(0)

  await makeTopicPlan(page, 'en', GO)
  await goTo(page, 'en', 'today')
  expect(await cardNames(page, 'en')).toEqual([TURKISH, GO])

  // The >90 min note: two Turkish plans of 120 min on today are over 90 together (a fresh Go plan has too little to do
  // to get there); it goes when one of them is off today, which stays so for the rest of the test.
  const demoId = demo.plans[0]?.id
  await nav(page, 'en').getByRole('button', { name: t('en', 'common.newPlan'), exact: true }).click()
  await createPlan(page, 'en', { mode: 'new' })
  const work = (await call<Plans>(page, 'getAppState')).plans.at(-1)
  if (!demoId || !work) throw new Error('no plans')
  await call(page, 'updatePlan', { id: work.id, name: WORK, minutesPerDay: 120 })
  await call(page, 'updatePlan', { id: demoId, minutesPerDay: 120 })
  await rereadToday(page, 'en')
  const heavy = heavyNote(page, 'en')
  expect((await call<TodayDTO>(page, 'getToday')).minutes).toBeGreaterThan(90)
  await expect(heavy).toBeVisible()
  await setPlanDays(page, WORK, without(weekday))
  await call(page, 'updatePlan', { id: demoId, minutesPerDay: 20 })
  await rereadToday(page, 'en')
  await expect(heavy).toBeHidden()
  await expect(notToday(page, 'en').getByText(WORK, { exact: true })).toBeVisible()
  expect(await cardNames(page, 'en')).toEqual([TURKISH, GO])

  // Order: B → Move up puts it first in the sidebar, the rhythm and Today.
  await nav(page, 'en').getByRole('button', { name: t('en', 'learning.manage.actions').replace('{plan}', GO), exact: true }).click()
  await page.getByRole('menuitem', { name: t('en', 'learning.manage.moveUp'), exact: true }).click()
  await expect.poll(() => cardNames(page, 'en')).toEqual([GO, TURKISH])
  expect(await sidebarOrder(page, 'en', [TURKISH, GO])).toEqual([GO, TURKISH])
  await expect(rhythm(page, 'en').locator('tbody th')).toContainText([GO, TURKISH])

  // Days: A's plan page, today off. A moves to Not today with its next day and the cards waiting.
  // The sidebar row's compact days: "Every day" while A runs all week, something narrower once today is off.
  const daysLabel = async () => (await sidebarPlan(page, 'en', TURKISH).locator('bdi').first().innerText()).trim()
  const before = { days: await daysLabel(), due: (await call<TodayDTO>(page, 'getToday')).due }
  expect(before.days).toBe(t('en', 'common.days.every'))
  // The badge counts A's cards while A is on today.
  await expect(nav(page, 'en').getByRole('button', { name: `Today, ${before.due} ${before.due === 1 ? 'card' : 'cards'} due`, exact: true })).toBeVisible()
  await openPlanPage(page, 'en', TURKISH)
  const todayChip = daysPanel(page, 'en').getByRole('button', { name: dayName('en', weekday, 'short'), exact: true })
  await expect(todayChip).toHaveAttribute('aria-pressed', 'true')
  await todayChip.click()
  await expect(todayChip).toHaveAttribute('aria-pressed', 'false')
  await goTo(page, 'en', 'today')
  const day = await call<TodayDTO>(page, 'getToday')
  const a = day.plans.find((p) => p.planId === demo.plans[0]?.id)
  if (!a) throw new Error('no Turkish card')
  expect(a).toMatchObject({ today: false, nextDay: { inDays: 1 } })
  const row = notToday(page, 'en').getByRole('listitem').filter({ has: page.getByText(TURKISH, { exact: true }) })
  await expect(row).toContainText(`${a.due} ${a.due === 1 ? 'card' : 'cards'} waiting`)
  await expect(row).toContainText(t('en', 'today.notToday.tomorrow'))
  expect(await cardNames(page, 'en')).toEqual([GO])
  // The header, the minutes and the badge leave A out.
  expect(day.due).toBe(before.due - a.due)
  expect(day.minutes).toBe(day.plans.find((p) => p.planId !== a.planId)?.minutes)
  await expect(main.getByText(new RegExp(`· 1 plan today · about ${Math.max(1, Math.round(day.minutes))} min$`))).toBeVisible()
  await expect(nav(page, 'en').getByRole('button', { name: t('en', 'common.nav.today'), exact: true })).toBeVisible()
  await expect.poll(daysLabel).not.toBe(before.days)

  // Start A from Not today still runs A's session.
  await row.getByRole('button', { name: t('en', 'today.notToday.start').replace('{plan}', TURKISH), exact: true }).click()
  await expect(main.getByRole('button', { name: t('en', 'session.review.show'), exact: true })).toBeVisible()
  expect((await call<Plans>(page, 'getAppState')).activePlanId).toBe(a.planId)

  // The order survives a relaunch on the same data.
  await app.close()
  const again = await launchApp({ dataDir, demoSeed: true })
  await expect(rhythm(again.page, 'en').locator('tbody th')).toContainText([GO, TURKISH])
  expect(await sidebarOrder(again.page, 'en', [TURKISH, GO])).toEqual([GO, TURKISH])
})

test('a plan with "Test me" becomes active and opens the placement test on its graph; week start orders the rhythm', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true })
  const main = page.getByRole('main')
  await completeOnboarding(page, 'en', 'Placer')
  const first = await planId(page, TURKISH)

  await nav(page, 'en').getByRole('button', { name: t('en', 'common.newPlan'), exact: true }).click()
  await createPlan(page, 'en', { mode: 'test' })
  const state = await call<Plans>(page, 'getAppState')
  const tested = state.plans.find((p) => p.id !== first)
  expect(state.activePlanId).toBe(tested?.id)
  await page.getByRole('dialog').getByRole('button', { name: t('en', 'learning.newPlan.close'), exact: true }).last().click()
  await expect(page.getByRole('dialog')).toBeHidden()

  // Week start: Saturday, then Follow the language (Arabic → Saturday, English → Monday).
  const firstColumn = () => rhythm(page, 'en').locator('thead abbr').first()
  await openSettings(page, 'en', 'general')
  const select = main.getByRole('combobox', { name: t('en', 'settings.time.weekStart') })
  await select.selectOption('sat')
  await goTo(page, 'en', 'today')
  await expect(firstColumn()).toHaveAttribute('title', dayName('en', 5, 'long'))
  await openSettings(page, 'en', 'general')
  await select.selectOption('auto')
  await switchLanguage(page, 'ar')
  await goTo(page, 'ar', 'today')
  await expect(rhythm(page, 'ar').locator('thead abbr').first()).toHaveAttribute('title', dayName('ar', 5, 'long'))
  await switchLanguage(page, 'en')
  await goTo(page, 'en', 'today')
  await expect(firstColumn()).toHaveAttribute('title', dayName('en', 0, 'long'))
})

test('phone: the same Today and rhythm, Start runs that plan on the phone, days read-only, no Move up, movePlan 404 (Review Focus 5)', async ({ launchApp }) => {
  test.skip(Boolean(process.env['ALLEMNI_PACKAGED_APP']), 'A packaged app always goes through Tailscale')
  const { page: mac } = await launchApp({ fakeAi: true, phoneLocal: true })
  await completeOnboarding(mac, 'en', 'Pocket')
  await makeTopicPlan(mac, 'en', GO)
  await call(mac, 'setPhoneAccess', { enabled: true })
  const { code } = await call<{ code: string }>(mac, 'createPairingCode')

  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' })
    const phone = await context.newPage()
    const main = phone.getByRole('main')
    await phone.goto(`${PHONE_URL}/?pair=${code}`)
    await main.getByRole('button', { name: t('en', 'phone.pair.submit'), exact: true }).click()
    await expect(todayList(phone, 'en').getByRole('article')).toHaveCount(2)
    expect(await cardNames(phone, 'en')).toEqual([TURKISH, GO])
    await expect(rhythm(phone, 'en').locator('tbody th')).toContainText([TURKISH, GO])

    await startPlan(phone, 'en', GO)
    await expect(main.getByRole('button', { name: t('en', 'session.new.gotIt'), exact: true })).toBeVisible()
    expect(GO_TOPICS).toContain(await main.getByRole('heading', { level: 2 }).first().innerText())

    // Out of the session, back to the phone's Today.
    await phone.goto(PHONE_URL)
    await expect(todayList(phone, 'en')).toBeVisible()
    await openPlanPage(phone, 'en', GO)
    await expect(daysPanel(phone, 'en')).toBeVisible()
    await expect(daysPanel(phone, 'en').getByRole('button')).toHaveCount(0)
    await expect(main.getByText(t('en', 'roadmap.days.phone'), { exact: true })).toBeVisible()
    await phone.getByRole('button', { name: t('en', 'common.nav.menu'), exact: true }).click()
    await nav(phone, 'en').getByRole('button', { name: t('en', 'learning.manage.actions').replace('{plan}', TURKISH), exact: true }).click()
    await expect(phone.getByRole('menuitem', { name: t('en', 'learning.manage.rename'), exact: true })).toBeVisible()
    await expect(phone.getByRole('menuitem', { name: t('en', 'learning.manage.moveDown'), exact: true })).toHaveCount(0)
    await expect(phone.getByRole('menuitem', { name: t('en', 'learning.manage.moveUp'), exact: true })).toHaveCount(0)

    const headers = { 'X-Allemni': '1', 'Content-Type': 'application/json' }
    const move = await context.request.post(`${PHONE_URL}/api/movePlan`, { headers, data: { id: await planId(mac, GO), direction: 'up' } })
    expect(move.status()).toBe(404)
    const today = await context.request.post(`${PHONE_URL}/api/getToday`, { headers, data: {} })
    expect(today.status()).toBe(200)
    await context.close()
  } finally {
    await browser.close()
  }
})

test('Arabic at 390 px: Today with two cards, Not today and the heavy note, the Days panel and the Goal step fit and pass axe (Review Focus 6)', async ({ launchApp }) => {
  const { page } = await launchApp({ demoSeed: true, fakeAi: true })
  await page.setViewportSize({ width: 390, height: 844 })
  const weekday = await todayWeekday(page)
  // The sidebar's language switch is in the drawer at this width.
  await call(page, 'setLocale', { locale: 'ar', scope: 'ui' })
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  await makeTopicPlan(page, 'ar', GO)
  const menu = page.getByRole('button', { name: t('ar', 'common.nav.menu'), exact: true })
  await menu.click()
  await nav(page, 'ar').getByRole('button', { name: t('ar', 'common.newPlan'), exact: true }).click()
  await createPlan(page, 'ar', { mode: 'new' })
  // Two Turkish plans of 120 min on today (the heavy note), and Go not today.
  const state = await call<Plans>(page, 'getAppState')
  const third = state.plans.at(-1)
  if (!third) throw new Error('no third plan')
  await call(page, 'updatePlan', { id: third.id, minutesPerDay: 120 })
  await call(page, 'updatePlan', { id: await planId(page, ARABIC_TURKISH), minutesPerDay: 120 })
  await setPlanDays(page, GO, without(weekday))
  await rereadToday(page, 'ar')

  await expect(todayList(page, 'ar').getByRole('article')).toHaveCount(2)
  await expect(notToday(page, 'ar')).toBeVisible()
  await expect(heavyNote(page, 'ar')).toBeVisible()
  expect((await call<TodayDTO>(page, 'getToday')).minutes).toBeGreaterThan(90)
  await expectFits(page, 'Today')
  await audit(page, 'Today')
  await expect(notToday(page, 'ar').getByText(GO, { exact: true })).toBeVisible()
  // The card's Start goes full width, as the prototype's 720 px rule does.
  const card = todayList(page, 'ar').getByRole('article').first()
  const [cardBox, startBox] = [await card.boundingBox(), await card.getByRole('button', { name: t('ar', 'today.start'), exact: true }).boundingBox()]
  expect(startBox?.width ?? 0).toBeGreaterThan((cardBox?.width ?? 0) - 40)

  await openPlanPage(page, 'ar', GO)
  await expect(daysPanel(page, 'ar')).toBeVisible()
  // The plan page scrolls to the next topic by itself; the panel is audited in view, not under the sticky top bar.
  await daysPanel(page, 'ar').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await expectFits(page, 'the plan page Days panel')
  await audit(page, 'the plan page Days panel')

  await menu.click()
  await nav(page, 'ar').getByRole('button', { name: t('ar', 'common.newPlan'), exact: true }).click()
  await createPlan(page, 'ar', { mode: 'new' }, async (step) => {
    if (step !== 'goal') return
    await everyDay(page.getByRole('dialog'), 'ar')
    await page.getByRole('dialog').getByRole('group', { name: t('ar', 'learning.newPlan.goal.days'), exact: true }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expectFits(page, 'the New plan Goal step')
    await audit(page, 'the New plan Goal step')
  })
})
