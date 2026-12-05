import { _electron, test as base, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import type { AllemniApi, AllemniBridge } from '@allemni/contract'
import type { Locale } from '@allemni/core'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export { expect }

export type Launched = { app: ElectronApplication; page: Page; dataDir: string }

/** The real renderer copy, so specs never drift from the messages files or their typography. */
export const ENDONYMS: Record<Locale, string> = { en: 'English', ar: 'العربية' }

const MAIN = join(import.meta.dirname, '../out/main/index.js')
const MESSAGES = join(import.meta.dirname, '../../../packages/ui/messages')

/** `t('ar', 'today.start')`: the first segment is the namespace file. Plain strings only, no ICU arguments. */
export function t(locale: Locale, key: string): string {
  const [namespace = '', ...path] = key.split('.')
  let node: unknown = JSON.parse(readFileSync(join(MESSAGES, locale, `${namespace}.json`), 'utf8'))
  for (const segment of path) node = typeof node === 'object' && node !== null ? Reflect.get(node, segment) : undefined
  if (typeof node !== 'string') throw new Error(`No message ${key} in ${locale}`)
  return node
}

export type LaunchOptions = {
  /** Relaunch on existing data; otherwise a temp dir is made and removed after the test. */
  dataDir?: string
  /** Answer every AI call from e2e/fixtures/fake-ai.json. Off, the app runs with AI not configured. */
  fakeAi?: boolean
  /** With fakeAi: every AI answer waits this long first (cancel and progress tests). */
  fakeAiDelayMs?: number
  /** Speak every text as e2e/fixtures/merhaba.m4a and hear every recording as "Merhaba", from a fake microphone. */
  fakeAudio?: boolean
  /** With fakeAudio: the fake microphone says a burst of speech-like sound after each pause (speechBurstsWav), not Chromium's beep. */
  speakingMic?: boolean
  /** Serve the phone app on http://127.0.0.1:47821 without Tailscale. */
  phoneLocal?: boolean
  /** Start on the demo learner from src/main/dev-seed.ts. */
  demoSeed?: boolean
  /** Free sources and Tatoeba audio from e2e/fixtures/library, and its fake yt-dlp in place of the real one. */
  fakeSources?: boolean
  /** Deterministic search vectors: no model download, no worker. */
  fakeEmbed?: boolean
  /** The file the Library's Files tile adds, picked without the open-file dialog. */
  fakeDialog?: string
  /**
   * A folder standing in for GitHub's yt-dlp release: plan setup downloads its `yt-dlp_macos` and checks it
   * against fixtures/yt-dlp-release.sh, which runs the fake yt-dlp. No yt-dlp is found before that download.
   */
  ytDlpRelease?: string
}

/** The dev-only switches main reads; each is set only when its option asks for it. */
const SWITCHES = {
  fakeAi: 'ALLEMNI_FAKE_AI',
  fakeAudio: 'ALLEMNI_FAKE_AUDIO',
  phoneLocal: 'ALLEMNI_PHONE_LOCAL',
  demoSeed: 'ALLEMNI_DEMO_SEED',
  fakeSources: 'ALLEMNI_FAKE_SOURCES',
  fakeEmbed: 'ALLEMNI_FAKE_EMBED',
} as const
const FAKE_DIALOG = 'ALLEMNI_FAKE_DIALOG'
const FAKE_AI_DELAY = 'ALLEMNI_FAKE_AI_DELAY_MS'
const YTDLP_RELEASE = 'ALLEMNI_FAKE_YTDLP_RELEASE'
/** Read by fixtures/yt-dlp-release.sh once the app has downloaded it. */
const FAKE_YT_DLP = 'ALLEMNI_FAKE_YT_DLP'
/** Chromium's stand-in microphone (a beep), granted without a prompt. */
const FAKE_MIC = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']

const MIC_RATE = 48_000
const BURST = { quietMs: 600, speechMs: 1_000, afterMs: 2_400 }

/**
 * A stand-in for someone talking, as 16-bit mono WAV: 600 ms of silence, a second of voice-like sound (a 140 Hz
 * buzz with vowel-like overtones, pulsing at a syllable rate), then 2.4 s of silence. Chromium loops it, so every
 * hands-free listen hears a turn that the VAD ends after its pause.
 */
export function speechBurstsWav(): Buffer {
  const at = (ms: number) => Math.round((ms / 1000) * MIC_RATE)
  const start = at(BURST.quietMs)
  const end = start + at(BURST.speechMs)
  const count = end + at(BURST.afterMs)
  const wav = Buffer.alloc(44 + count * 2)
  wav.write('RIFF', 0, 'latin1')
  wav.writeUInt32LE(36 + count * 2, 4)
  wav.write('WAVEfmt ', 8, 'latin1')
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(MIC_RATE, 24)
  wav.writeUInt32LE(MIC_RATE * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36, 'latin1')
  wav.writeUInt32LE(count * 2, 40)
  for (let n = start; n < end; n++) {
    const time = (n - start) / MIC_RATE
    const syllable = 0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 4 * time))
    let buzz = 0
    for (let harmonic = 1; harmonic <= 12; harmonic++) buzz += Math.sin(2 * Math.PI * 140 * harmonic * time) / harmonic
    wav.writeInt16LE(Math.round(0.15 * syllable * buzz * 32_767), 44 + n * 2)
  }
  return wav
}

async function speechFile(dataDir: string): Promise<string> {
  const file = `${dataDir}.speech.wav`
  await writeFile(file, speechBurstsWav())
  return file
}

/** Launches the built app (or ALLEMNI_PACKAGED_APP) on its own PGlite dir. */
export const test = base.extend<{ launchApp: (options?: LaunchOptions) => Promise<Launched> }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument.
  launchApp: async ({}, use) => {
    const apps: ElectronApplication[] = []
    const tempDirs: string[] = []

    await use(async ({ dataDir: existing, ...options } = {}) => {
      const dataDir = existing ?? (await mkdtemp(join(tmpdir(), 'allemni-e2e-')))
      // userData beside the database: its own single-instance lock (a Allemni already open does not
      // block the run), audio cache and phone.json. A relaunch on the same dataDir gets it back.
      const userData = `${dataDir}.userdata`
      if (!existing) tempDirs.push(dataDir, userData, `${dataDir}.speech.wav`)
      // Never the dev server, the built renderer is what ships; and each fake only when asked for.
      const unset = new Set<string>(['ELECTRON_RENDERER_URL', 'ALLEMNI_USER_DATA_DIR', FAKE_DIALOG, FAKE_AI_DELAY, YTDLP_RELEASE, FAKE_YT_DLP, ...Object.values(SWITCHES)])
      const inherited = Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined && !unset.has(entry[0]),
      )
      const switches = Object.entries(SWITCHES).filter(([option]) => options[option as keyof typeof SWITCHES])
      const env = {
        ...Object.fromEntries(inherited),
        ALLEMNI_DATA_DIR: dataDir,
        ALLEMNI_USER_DATA_DIR: userData,
        ...Object.fromEntries(switches.map(([, name]) => [name, '1'])),
        ...(options.fakeDialog ? { [FAKE_DIALOG]: options.fakeDialog } : {}),
        ...(options.fakeAiDelayMs ? { [FAKE_AI_DELAY]: String(options.fakeAiDelayMs) } : {}),
        ...(options.ytDlpRelease ? { [YTDLP_RELEASE]: options.ytDlpRelease, [FAKE_YT_DLP]: join(import.meta.dirname, 'fixtures/library/fake-yt-dlp.mjs') } : {}),
      }
      const packaged = process.env['ALLEMNI_PACKAGED_APP']
      // A fixed Chromium locale keeps first-run language detection deterministic.
      // Electron's sandboxed audio service on macOS cannot open the file (the mic stays silent), so this one launch runs unsandboxed.
      const mic = options.speakingMic ? [`--use-file-for-fake-audio-capture=${await speechFile(dataDir)}`, '--no-sandbox'] : []
      const args = ['--lang=en-US', ...(options.fakeAudio ? [...FAKE_MIC, ...mic] : [])]
      const app = await _electron.launch(packaged ? { executablePath: packaged, args, env } : { args: [MAIN, ...args], env })
      apps.push(app)
      const page = await app.firstWindow()
      await page.locator('main').waitFor()
      return { app, page, dataDir }
    })

    for (const app of apps) await app.close().catch(() => undefined)
    for (const dir of tempDirs) await rm(dir, { recursive: true, force: true })
  },
})

/** What the preload exposes. page.evaluate callbacks run in the renderer, so they cast `window` to this. */
export type RendererWindow = { allemni: AllemniBridge; __marker?: number }

export async function expectLocale(page: Page, locale: Locale): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('lang', locale)
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr')
}

/** The switch in the top bar on first run, at the foot of the sidebar after it. */
export function switchLanguage(page: Page, locale: Locale): Promise<void> {
  return page.locator('header, nav').getByRole('radio', { name: ENDONYMS[locale], exact: true }).first().click()
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A sidebar item: a screen by its nav label, or a plan by its language ("Turkish", "التركية"). */
export async function openNav(page: Page, locale: Locale, item: NavItem): Promise<void> {
  const name =
    item === 'plan'
      ? new RegExp(`^${escapeRegExp(new Intl.DisplayNames([locale], { type: 'language' }).of('tr') ?? 'tr')}`)
      : new RegExp(`^${escapeRegExp(t(locale, `common.nav.${item}`))}`)
  await page.getByRole('navigation', { name: t(locale, 'common.nav.label') }).getByRole('button', { name }).first().click()
}

export type NavItem = 'today' | 'learning' | 'watch' | 'gurus' | 'library' | 'talk' | 'plan' | 'progress' | 'settings'

export type SettingsPage = 'general' | 'language' | 'ai' | 'tutorMemory' | 'voice' | 'phone'

/** Settings, opened on one of its pages from the list beside it. */
export async function openSettings(page: Page, locale: Locale, settingsPage: SettingsPage): Promise<void> {
  await openNav(page, locale, 'settings')
  const main = page.getByRole('main')
  await main.getByRole('list', { name: t(locale, 'settings.pages') }).getByRole('button', { name: t(locale, `settings.section.${settingsPage}`), exact: true }).click()
  await expect(main.getByRole('heading', { level: 2, name: t(locale, `settings.section.${settingsPage}`), exact: true })).toBeVisible()
}

/**
 * First run: Welcome in `locale` with `name`, then Get started, then "Not now" on the AI step (`onAiStep` runs while
 * it shows). Ends with the New plan window open.
 */
export async function welcome(page: Page, locale: Locale, name: string, onAiStep?: () => Promise<void>): Promise<void> {
  const main = page.getByRole('main')
  await switchLanguage(page, locale)
  await expectLocale(page, locale)
  await expect(main.getByRole('heading', { name: t(locale, 'welcome.title') })).toBeVisible()
  await main.getByRole('textbox', { name: t(locale, 'welcome.name.label') }).fill(name)
  await main.getByRole('button', { name: t(locale, 'welcome.start'), exact: true }).click()
  await expect(main.getByRole('heading', { level: 1, name: t(locale, 'welcome.ai.title') })).toBeVisible()
  await onAiStep?.()
  await main.getByRole('button', { name: t(locale, 'welcome.ai.notNow'), exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

/**
 * `materials` keeps the Goal step's Tatoeba and YouTube switches on. Off by default: they
 * download from the network unless the app runs on LIBRARY_FAKES.
 */
export type PlanStart = ({ mode: 'new' } | { mode: 'test' } | { mode: 'known'; level: string }) & {
  materials?: boolean
  /** Keep the window's preselected days (Mon–Fri). Off by default: every day is turned on, so the plan is on Today whatever the weekday. */
  presetDays?: boolean
}
export type PlanStep = 'type' | 'what' | 'about' | 'goal' | 'draft'

/**
 * Walks the open New plan window with its defaults (Turkish, A1 → A2, the interface language as native, 20 min)
 * and the given start, then makes the built-in Turkish plan (with AI set up, through "Use the built-in course instead"). `onStep` runs as each step shows.
 * Ends on Today, or on the placement intro inside the window for "Test me".
 */
export async function createPlan(page: Page, locale: Locale, start: PlanStart, onStep?: (step: PlanStep) => Promise<void>): Promise<void> {
  const dialog = page.getByRole('dialog')
  const button = (key: string) => dialog.getByRole('button', { name: t(locale, key), exact: true })
  const show = async (step: PlanStep, question: string) => {
    await expect(dialog.getByRole('heading', { name: t(locale, `learning.newPlan.${question}`) })).toBeVisible()
    await onStep?.(step)
  }
  await show('type', 'type.question')
  await button('learning.newPlan.next').click()
  await show('what', 'what.languageQuestion')
  if (start.mode === 'known') {
    const levels = dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.levels') })
    // The first level click sets where you are now; A1 already is.
    if (start.level !== 'A1') await levels.getByRole('button', { name: new RegExp(`^${escapeRegExp(start.level)}\\b`) }).click()
  }
  const mode = t(locale, `learning.newPlan.what.start.${start.mode}`).replace('{level}', start.mode === 'known' ? start.level : '')
  await dialog.getByRole('radio', { name: new RegExp(`^${escapeRegExp(mode)}`) }).click()
  await button('learning.newPlan.next').click()
  await show('about', 'about.question')
  await button('learning.newPlan.next').click()
  await show('goal', 'goal.question')
  if (!start.presetDays) await everyDay(dialog, locale)
  if (!start.materials) {
    for (const material of ['native', 'clips']) {
      const toggle = dialog.getByRole('switch', { name: t(locale, `learning.newPlan.materials.${material}.title`), exact: true })
      if ((await toggle.getAttribute('aria-checked')) === 'true') await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
    }
  }
  await button('learning.newPlan.next').click()
  await show('draft', 'draft.question')
  // With AI set up (fakeAi), Turkish would be written by AI; these flows want the built-in course, a link away.
  const builtIn = dialog.getByRole('button', { name: t(locale, 'learning.newPlan.draft.useBuiltIn'), exact: true })
  await expect(builtIn.or(button('learning.newPlan.draft.make'))).toBeVisible()
  await ((await builtIn.isVisible()) ? builtIn : button('learning.newPlan.draft.make')).click()
  if (start.mode === 'test') {
    await expect(dialog.getByRole('heading', { name: t(locale, 'onboarding.placement.title') })).toBeVisible()
  } else {
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('main').getByRole('button', { name: t(locale, 'today.start') })).toBeVisible()
  }
}

/** Turns on every day in the New plan window's Goal step, so the plan is on Today on any weekday. */
export async function everyDay(dialog: Locator, locale: Locale): Promise<void> {
  const days = dialog.getByRole('group', { name: t(locale, 'learning.newPlan.goal.days'), exact: true })
  const off = days.getByRole('button', { pressed: false })
  while ((await off.count()) > 0) await off.first().click()
  await expect(days.getByRole('button', { pressed: true })).toHaveCount(7)
}

/**
 * The first Today card's Start: "Start session" while the plan is still to do today, "Start" once its session is done
 * (Plan 14: a plan done today keeps a plain Start for extra practice, and the view's primary moves on).
 */
export function todayStart(page: Page, locale: Locale): Locator {
  const start = new RegExp(`^(${escapeRegExp(t(locale, 'today.start'))}|${escapeRegExp(t(locale, 'today.card.start'))})$`)
  return page.getByRole('main').getByRole('region', { name: t(locale, 'today.list.title'), exact: true }).getByRole('article').first().getByRole('button', { name: start })
}

/** Today → the named plan's card → its Start ("Start session" on the first card to do, "Start" on the others). Ends as the session opens. */
export async function startPlan(page: Page, locale: Locale, name: string): Promise<void> {
  const card = page.getByRole('main').getByRole('article', { name, exact: true })
  const start = new RegExp(`^(${escapeRegExp(t(locale, 'today.start'))}|${escapeRegExp(t(locale, 'today.card.start'))})$`)
  await card.getByRole('button', { name: start }).click()
}

/** First run up to the placement intro of a "Test me" plan, shown inside the New plan window. */
export async function onboardToPlacement(page: Page, locale: Locale, name: string): Promise<void> {
  await welcome(page, locale, name)
  await createPlan(page, locale, { mode: 'test' })
}

/** First run with a new learner's plan (Turkish to A2, 20 min, from the alphabet). Ends on Today. */
export async function completeOnboarding(page: Page, locale: Locale, name: string, { materials = false } = {}): Promise<void> {
  await welcome(page, locale, name)
  await createPlan(page, locale, { mode: 'new', materials })
}

/** A fresh learner's first session is a chain of new topics; finishing it makes their cards due. Ends on Today. */
export async function finishFirstSession(page: Page, locale: Locale): Promise<void> {
  const main = page.getByRole('main')
  await main.getByRole('button', { name: t(locale, 'today.start') }).click()
  await playSession(page, locale)
  await main.getByRole('button', { name: t(locale, 'session.done.home') }).click()
  // A completed session is recorded even when it was new topics alone, so its plan is done today.
  await expect(main.getByRole('region', { name: t(locale, 'today.list.title'), exact: true }).getByText(t(locale, 'today.card.done'), { exact: true }).first()).toBeVisible()
  await expect(todayStart(page, locale)).toBeVisible()
}

export type StepHandlers = {
  /** Plays the whole practice step. The default answers every exercise with its second option or a placeholder. */
  practice?(): Promise<void>
  /** Plays the whole talk step. The default skips it or finishes it without a message. */
  talk?(): Promise<void>
  /** Plays the whole task step. The default reports it done without text or answers. */
  task?(): Promise<void>
}

/**
 * Plays the running session to its done screen: every review rated "I knew it" (a production card
 * "I don't know", see `answerReviewCard`), every new topic
 * "Got it", the task skipped, practice and talk through the handlers. Ends on the done screen.
 */
export async function playSession(page: Page, locale: Locale, on: StepHandlers = {}): Promise<void> {
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t(locale, key), exact: true })
  const heading = (key: string) => main.getByRole('heading', { name: t(locale, key), exact: true })
  const done = heading('session.done.title')
  const steps = {
    review: reviewCard(page, locale),
    new: button('session.new.gotIt'),
    practice: heading('session.practice.title'),
    talk: heading('session.talk.title'),
    task: heading('session.task.title'),
  }

  // Each pass finishes one card, one topic or one whole step; a session is far shorter than this.
  for (let pass = 0; pass < 300; pass++) {
    const any = [steps.review, steps.new, steps.practice, steps.talk, steps.task].reduce((a, b) => a.or(b), done)
    await expect(any.first()).toBeVisible()
    if (await done.isVisible()) return
    // Each action waits for its card or topic to go, so the next pass never sees it again.
    if (await steps.review.first().isVisible()) {
      await answerReviewCard(page, locale)
    } else if (await steps.new.isVisible()) {
      const title = await main.getByRole('heading', { level: 2 }).first().innerText()
      await steps.new.click()
      await expect(main.getByRole('heading', { level: 2, name: title, exact: true })).toBeHidden()
    } else if (await steps.practice.isVisible()) {
      await (on.practice ?? (() => answerPractice(page, locale)))()
      await expect(steps.practice).toBeHidden()
    } else if (await steps.talk.isVisible()) {
      await (on.talk ?? (() => leaveTalk(page, locale)))()
      await expect(steps.talk).toBeHidden()
    } else if (await steps.task.isVisible()) {
      await (on.task ?? (() => reportTask(page, locale)))()
      await expect(steps.task).toBeHidden()
    }
  }
  throw new Error('The session did not reach its done screen')
}

/** The review card on screen: a recognition card ("Show answer") or a production card ("I don't know"). */
export function reviewCard(page: Page, locale: Locale): Locator {
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t(locale, key), exact: true })
  return button('session.review.show').or(button('session.review.dontKnow'))
}

/**
 * Finishes the shown review card. A recognition card is rated "I knew it". A production card (the meaning
 * shown, the word to type) is answered "I don't know" and continued: an Again, so it comes back once more
 * later in the step. Returns once the card has gone.
 */
export async function answerReviewCard(page: Page, locale: Locale): Promise<void> {
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t(locale, key), exact: true })
  const show = button('session.review.show')
  await expect(reviewCard(page, locale).first()).toBeVisible()
  if (await show.isVisible()) {
    await show.click()
    await button('session.review.knew').click()
    await expect(button('session.review.knew')).toBeHidden()
  } else {
    await button('session.review.dontKnow').click()
    await button('session.review.continue').click()
    await expect(main.getByText(t(locale, 'session.review.incorrect'), { exact: true })).toBeHidden()
  }
}

/**
 * Answers the shown exercise with its second option, else a placeholder, and moves on.
 * Returns whether that was right and whether more exercises follow.
 */
export async function answerExercise(page: Page, locale: Locale): Promise<{ incorrect: boolean; more: boolean }> {
  const main = page.getByRole('main')
  const { option, field, words } = exerciseInputs(page, locale)
  const check = main.getByRole('button', { name: t(locale, 'session.practice.check'), exact: true })
  await expect(option.or(field).or(words).first()).toBeVisible()
  if (await option.isVisible()) {
    await option.click()
  } else if (await field.isVisible()) {
    await field.fill('xyz')
    await check.click()
  } else {
    await words.first().click()
    await check.click()
  }
  const next = main.getByRole('button', { name: t(locale, 'session.practice.next'), exact: true })
  const finish = main.getByRole('button', { name: t(locale, 'session.practice.finish'), exact: true })
  await expect(next.or(finish)).toBeVisible()
  const incorrect = (await main.getByRole('status').innerText()).includes(t(locale, 'session.practice.result.incorrect'))
  const more = await next.isVisible()
  await (more ? next : finish).click()
  return { incorrect, more }
}

/** What an exercise can be answered with: a choice's second option, a text field, or reorder tiles. */
function exerciseInputs(page: Page, locale: Locale): Record<'option' | 'field' | 'words', Locator> {
  const main = page.getByRole('main')
  return {
    option: main.locator('button[aria-keyshortcuts="2"]'),
    field: main.getByRole('textbox').first(),
    words: main.getByRole('group', { name: t(locale, 'session.practice.reorder.words') }).getByRole('button'),
  }
}

/** Answers every exercise of the practice step, or leaves it when there is nothing to practice. */
export async function answerPractice(page: Page, locale: Locale): Promise<void> {
  const main = page.getByRole('main')
  const none = main.getByText(t(locale, 'session.practice.none'))
  const { option, field, words } = exerciseInputs(page, locale)
  await expect(none.or(option).or(field).or(words).first()).toBeVisible()
  if (await none.isVisible()) {
    await main.getByRole('button', { name: t(locale, 'session.practice.finish'), exact: true }).click()
    return
  }
  while ((await answerExercise(page, locale)).more);
}

/** Reports the task done without text or answers; a task that failed to load is skipped. */
export async function reportTask(page: Page, locale: Locale): Promise<void> {
  const main = page.getByRole('main')
  const submit = main.getByRole('button', { name: t(locale, 'session.task.submit'), exact: true })
  const skip = main.getByRole('button', { name: t(locale, 'session.task.skip'), exact: true })
  await expect(submit.or(skip).first()).toBeVisible()
  if (await skip.isVisible()) return skip.click()
  await submit.click()
  await main.getByRole('button', { name: t(locale, 'session.task.continue'), exact: true }).click()
}

/** Leaves the talk step: skips the "needs AI" notice, or finishes the conversation. */
export async function leaveTalk(page: Page, locale: Locale): Promise<void> {
  const main = page.getByRole('main')
  const skip = main.getByRole('button', { name: t(locale, 'session.talk.skip'), exact: true })
  const finish = main.getByRole('button', { name: t(locale, 'session.talk.finish'), exact: true })
  await skip.or(finish).first().click()
}

/**
 * Chromium's fake microphone still goes through the system audio service. Where that is blocked
 * (seen in a sandboxed agent shell) getUserMedia never settles, even in a bare Electron app.
 */
export function microphoneState(page: Page): Promise<'ok' | 'denied' | 'unavailable'> {
  return page.evaluate(() =>
    Promise.race([
      navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => (s.getTracks().forEach((t) => t.stop()), 'ok' as const), () => 'denied' as const),
      new Promise<'unavailable'>((r) => setTimeout(() => r('unavailable'), 5_000)),
    ]),
  )
}

/** fake-yt-dlp.mjs answers this channel with captions that say the first lesson's words (çay, cami). */
export const LESSON_CHANNEL = 'https://www.youtube.com/@lesson'
export const LESSON_CHANNEL_TITLE = 'youtube.com/@lesson'
/** Free sources, yt-dlp and search vectors from fixtures, and the Files tile adds the fixture notes.md. */
export const LIBRARY_FAKES = { fakeSources: true, fakeEmbed: true, fakeDialog: join(import.meta.dirname, 'fixtures/library/notes.md') } as const

/** A sidebar item, through the drawer when the window is phone-narrow. */
export async function goTo(page: Page, locale: Locale, item: NavItem): Promise<void> {
  const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
  if (await menu.isVisible()) await menu.click()
  await openNav(page, locale, item)
}

export function sourceRow(page: Page, locale: Locale, title: string) {
  return page.getByRole('main').getByRole('table', { name: t(locale, 'library.table.label') }).getByRole('row').filter({ hasText: title })
}

export async function expectSourceReady(page: Page, locale: Locale, title: string): Promise<void> {
  await expect(sourceRow(page, locale, title).getByText(t(locale, 'library.status.ready'), { exact: true })).toBeVisible()
}

function tile(page: Page, locale: Locale, id: 'files' | 'web' | 'youtube' | 'free') {
  return page
    .getByRole('main')
    .getByRole('list', { name: t(locale, 'library.sources') })
    .getByRole('button', { name: new RegExp(`^${t(locale, `library.source.${id}.title`)}`) })
}

/**
 * Library: the notes file, a search for `ev`, Tatoeba installed and the lesson channel added.
 * `onDialog` runs while the Free sources and YouTube windows are open.
 */
export async function fillLibrary(page: Page, locale: Locale, onDialog?: (name: 'free' | 'youtube') => Promise<void>): Promise<void> {
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  await goTo(page, locale, 'library')
  await expect(main.getByRole('heading', { name: t(locale, 'library.empty.title') })).toBeVisible()

  await tile(page, locale, 'files').click()
  await expectSourceReady(page, locale, 'notes')
  // Review Focus 1: the bare stem finds its inflected forms.
  await main.getByRole('searchbox', { name: t(locale, 'library.search.label') }).fill('ev')
  const hits = main.getByRole('list', { name: t(locale, 'library.search.title') })
  await expect(hits.getByText(/Evde kimse yok\. Evler büyük\./)).toBeVisible()
  await expect(hits.locator('p[lang="tr"]').first()).toHaveAttribute('dir', 'ltr')

  await tile(page, locale, 'free').click()
  const tatoeba = dialog.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Tatoeba', exact: true }) })
  await expect(tatoeba.getByRole('link', { name: 'CC BY 2.0 FR' })).toBeVisible()
  await tatoeba.getByRole('button', { name: t(locale, 'library.free.install'), exact: true }).click()
  await expect(tatoeba.getByText(t(locale, 'library.free.installed'), { exact: true })).toBeVisible()
  await onDialog?.('free')
  await dialog.getByRole('button', { name: t(locale, 'common.action.close'), exact: true }).click()
  await expect(dialog).toBeHidden()
  await expectSourceReady(page, locale, 'Tatoeba')

  await tile(page, locale, 'youtube').click()
  await expect(dialog.getByText(t(locale, 'library.add.youtube.personal'))).toBeVisible()
  await dialog.getByRole('textbox', { name: t(locale, 'library.add.youtube.label') }).fill(LESSON_CHANNEL)
  await onDialog?.('youtube')
  await dialog.getByRole('button', { name: t(locale, 'library.add.submit'), exact: true }).click()
  await expect(dialog).toBeHidden()
  await expectSourceReady(page, locale, LESSON_CHANNEL_TITLE)
}

/**
 * Today → Start: the first session opens on its first lesson, the Turkish alphabet. The lesson opens
 * on its quick guess; `onGuess` runs while it shows, then the guess is skipped so the lesson is in view.
 */
export async function openLesson(page: Page, locale: Locale, onGuess?: () => Promise<void>): Promise<void> {
  const main = page.getByRole('main')
  await goTo(page, locale, 'today')
  await main.getByRole('button', { name: t(locale, 'today.start'), exact: true }).click()
  await expect(main.getByRole('button', { name: t(locale, 'session.new.gotIt'), exact: true })).toBeVisible()
  await skipGuess(page, locale, onGuess)
}

/** On a new topic that opens with its quick guess, runs `onGuess` and skips the guess, so the lesson is in view. */
export async function skipGuess(page: Page, locale: Locale, onGuess?: () => Promise<void>): Promise<void> {
  const skip = page.getByRole('main').getByRole('button', { name: t(locale, 'session.new.guess.skip'), exact: true })
  if (!(await skip.isVisible())) return
  await onGuess?.()
  await skip.click()
  await expect(skip).toBeHidden()
}

/** Calls the preload API in the renderer and returns its data, or throws its error. */
export async function call<T>(page: Page, method: keyof AllemniApi, input?: unknown): Promise<T> {
  const r = await page.evaluate(
    ([m, i]) => (window as unknown as { allemni: Record<string, (input?: unknown) => Promise<{ ok: boolean; data?: unknown; error?: unknown }>> }).allemni[m]?.(i),
    [method, input] as const,
  )
  if (!r?.ok) throw new Error(`${String(method)}: ${JSON.stringify(r?.error)}`)
  return r.data as T
}

/** Today's weekday in the learner's time zone (Mon = 0), as Today reads it. */
export async function todayWeekday(page: Page): Promise<number> {
  return (await call<{ weekday: number }>(page, 'getToday')).weekday
}

/** The id of the unarchived plan shown as `name`. */
export async function planId(page: Page, name: string): Promise<string> {
  const { plans } = await call<{ plans: { id: string; name: string }[] }>(page, 'getAppState')
  const plan = plans.find((p) => p.name === name)
  if (!plan) throw new Error(`No plan named ${name}: ${plans.map((p) => p.name).join(', ')}`)
  return plan.id
}

/** Sets the named plan's days (Mon = bit 0) through the bridge; the screens show it once they read again. */
export async function setPlanDays(page: Page, name: string, days: number): Promise<void> {
  await call(page, 'updatePlan', { id: await planId(page, name), days })
}

/** Every day but `weekday` (Mon = 0), as a days bitmask. */
export const without = (weekday: number) => 127 & ~(1 << weekday)

/** A weekday's name in `locale` (Mon = 0), the way the app's `weekdayName` reads it. */
export function dayName(locale: Locale, weekday: number, width: 'long' | 'short' | 'narrow'): string {
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 16) + weekday * 86_400_000))
}

/**
 * New plan → a topic plan on `topic` at Core depth, on every day, written by the fake AI and made. The plan in progress stays
 * active (Plan 14). Ends on the screen the window was opened from.
 */
export async function makeTopicPlan(page: Page, locale: Locale, topic: string): Promise<void> {
  const menu = page.getByRole('button', { name: t(locale, 'common.nav.menu'), exact: true })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('navigation', { name: t(locale, 'common.nav.label') }).getByRole('button', { name: t(locale, 'common.newPlan'), exact: true }).click()
  const dialog = page.getByRole('dialog')
  const next = () => dialog.getByRole('button', { name: t(locale, 'learning.newPlan.next'), exact: true }).click()
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.type.question') })).toBeVisible()
  await dialog.getByRole('button', { name: new RegExp(`^${escapeRegExp(t(locale, 'learning.newPlan.type.topic.title'))}`) }).click()
  await next()
  await dialog.getByRole('textbox', { name: t(locale, 'learning.newPlan.what.topic') }).fill(topic)
  await dialog.getByRole('group', { name: t(locale, 'learning.newPlan.what.depth') }).getByRole('button', { name: new RegExp(`^${escapeRegExp(t(locale, 'common.rung.stage.core'))}`) }).click()
  await next()
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.about.question') })).toBeVisible()
  await next()
  await expect(dialog.getByRole('heading', { name: t(locale, 'learning.newPlan.goal.question') })).toBeVisible()
  await everyDay(dialog, locale)
  await next()
  await dialog.getByRole('button', { name: t(locale, 'learning.newPlan.draft.start'), exact: true }).click()
  await dialog.getByRole('button', { name: t(locale, 'learning.newPlan.draft.make'), exact: true }).click({ timeout: 30_000 })
  await expect(dialog).toBeHidden()
}

/** Leaves Today and comes back, so it reads every plan again after a change made through the bridge. */
export async function rereadToday(page: Page, locale: Locale): Promise<void> {
  const list = page.getByRole('main').getByRole('region', { name: t(locale, 'today.list.title'), exact: true })
  await goTo(page, locale, 'progress')
  await expect(list).toBeHidden()
  await goTo(page, locale, 'today')
  await expect(list).toBeVisible()
}
