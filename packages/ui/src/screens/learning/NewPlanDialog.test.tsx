import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'
import { targetDateRange } from '@allemni/contract'
import { createFakeApi, FAKE_MISSING_CORE, FAKE_USER, type FakeDraftOptions } from '../../test/fakeApi'
import { FAKE_DENIZ, FAKE_GURUS, FAKE_HANNA, FAKE_NERMIN } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'
import ar from '../../../messages/ar/learning.json'
import en from '../../../messages/en/learning.json'
import { Today } from '../today/Today'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const screens = { today: () => <p data-testid="today" /> }

function open(opts: FakeDraftOptions & { today?: boolean } = {}) {
  const api = createFakeApi({}, { gurus: FAKE_GURUS, ...opts })
  return renderApp({ api, screens: opts.today ? { today: Today } : screens })
}

async function openDialog(user: UserEvent) {
  const [newPlan] = await screen.findAllByRole('button', { name: 'New plan' })
  await user.click(newPlan as HTMLElement)
  return screen.findByRole('dialog')
}

async function continueTo(user: UserEvent, dialog: HTMLElement, title: string) {
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await within(dialog).findByRole('heading', { level: 2, name: title })
}

// Tabs forward until the named button has focus, as a keyboard-only learner would.
async function tabTo(user: UserEvent, dialog: HTMLElement, name: string | RegExp) {
  const target = within(dialog).getByRole('button', { name })
  for (let i = 0; i < 60 && document.activeElement !== target; i++) await user.tab()
  expect(target).toHaveFocus()
}

/** Type → What with a language picked, levels and start set. Ends on What. */
async function pickLanguage(user: UserEvent, dialog: HTMLElement, language: RegExp, levels: string[] = [], start?: RegExp) {
  await continueTo(user, dialog, 'What')
  await user.click(await within(dialog).findByRole('button', { name: language }))
  const group = within(dialog).getByRole('group', { name: 'Where are you now, and where do you want to get?' })
  for (const level of levels) await user.click(within(group).getByRole('button', { name: new RegExp(`^${level}`) }))
  if (start) await user.click(within(dialog).getByRole('radio', { name: start }))
}

/** From What through About and Goal to Draft. */
async function toDraft(user: UserEvent, dialog: HTMLElement) {
  for (const title of ['About you', 'Goal', 'Draft']) await continueTo(user, dialog, title)
}

describe('NewPlanDialog: type', () => {
  test('Learn a language and Master a topic can be picked; Read and Exam are for later', async () => {
    const { user } = open()
    const dialog = await openDialog(user)
    expect(within(dialog).getByRole('list', { name: 'Steps' })).toHaveTextContent(/Type.*What.*About you.*Goal.*Draft/)
    expect(within(dialog).getByRole('button', { name: /^Learn a language/ })).toHaveAttribute('aria-pressed', 'true')
    const topic = within(dialog).getByRole('button', { name: /^Master a topic/ })
    expect(topic).toBeEnabled()
    await user.click(topic)
    expect(topic).toHaveAttribute('aria-pressed', 'true')
    for (const name of [/^Read with a Guru/, /^Prepare for an exam/]) {
      const later = within(dialog).getByRole('button', { name })
      expect(later).toBeDisabled()
      expect(later).toHaveTextContent('Coming later')
    }
  })
})

describe('NewPlanDialog: why a step failed', () => {
  test('every failure reads differently, so an answer the AI could not shape is told apart from the AI being unreachable', () => {
    for (const messages of [en, ar]) {
      const failure = messages.newPlan.draft.failure
      expect(new Set(Object.values(failure)).size, JSON.stringify(failure)).toBe(Object.keys(failure).length)
    }
    expect(en.newPlan.draft.failure.unavailable).toMatch(/reach/)
    expect(en.newPlan.draft.failure.invalid_output).toMatch(/answer/)
  })
})

describe('NewPlanDialog: a language written by AI', () => {
  test('German A1 → B1 from zero: Gurus who speak German, the estimate, Draft my plan, live steps, Make the plan', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/, ['A1', 'B1'], /^Start from zero/)
    expect(within(dialog).getByRole('button', { name: /^German/ })).toHaveTextContent('Written by AI')
    expect(within(dialog).getByRole('button', { name: /^Turkish/ })).toHaveTextContent('Built-in course or written by AI')
    const levels = within(dialog).getByRole('group', { name: 'Where are you now, and where do you want to get?' })
    expect(within(levels).getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['A1Beginner', 'A2Elementary', 'B1Intermediate'])
    expect(within(dialog).getByText(/runs a 6-minute placement talk first/)).toHaveTextContent('Start A1 → target B1.')

    // Only Gurus who speak German: Lale (the default) and Hanna.
    await user.click(within(dialog).getByRole('button', { name: /with Lale/ }))
    const gurus = within(within(dialog).getByRole('radiogroup', { name: 'Who writes and teaches this plan?' }))
    expect(gurus.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      expect.stringContaining('Lale'), expect.stringContaining('Hanna'),
    ])
    expect(gurus.getByRole('radio', { name: /Lale/ })).toBeChecked()

    await toDraft(user, dialog)
    expect((await within(dialog).findByText(/^About/, { selector: 'p' }))).toHaveTextContent('About $0.15–$0.40 and 2–4 minutes to write.')
    expect(within(dialog).getByText(/^Today you have/).closest('p')).toHaveTextContent('Today you have $0.75 of $1.00 left for AI.')
    expect(within(dialog).getByRole('switch', { name: 'Look up sources on the web' })).toBeChecked()
    expect(api.calls.draftPlan).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Draft my plan' }))

    await waitFor(() => expect(api.calls.draftPlan).toEqual([
      {
        kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'B1', explanationLocale: 'en', nativeLanguage: 'en',
        interests: [], minutesPerDay: 20, days: 0b0011111, web: true,
      },
    ]))
    expect((await within(dialog).findByText(/is writing your plan…/)).parentElement).toHaveTextContent('Lale is writing your plan…')
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Reading sources' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Make the plan' })).not.toBeInTheDocument()

    await api.drafts.finish()
    expect(await within(dialog).findByText('3 sources (2 checked)')).toBeInTheDocument()
    expect(within(dialog).getByText('10 topics')).toBeInTheDocument()
    expect(within(dialog).getByText('2 unverified')).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Written by Lale just now' })).toBeInTheDocument()
    const rungs = within(within(dialog).getByRole('list', { name: 'Levels' })).getAllByRole('listitem')
    expect(rungs.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/A1.*Beginner.*5 topics/), expect.stringMatching(/A2.*Elementary.*5 topics/), expect.stringMatching(/B1.*Intermediate.*Written when you get close/),
    ])
    // Nothing marks a topic: the note counts them, as the plan page does.
    expect(within(dialog).getByText(/2 topics cite no source, so treat them as unverified\./)).toBeInTheDocument()
    expect(within(dialog).queryByText(/marked unverified|are marked/)).not.toBeInTheDocument()
    expect(within(dialog).getByText(/^Cost/)).toHaveTextContent('Cost $0.31')

    const name = within(dialog).getByRole('textbox', { name: 'Plan name' })
    expect(name).toHaveValue('German for daily life')
    await user.clear(name)
    await user.type(name, 'German for Berlin')
    await user.click(within(dialog).getByRole('button', { name: 'Make the plan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.calls.makePlanFromDraft).toEqual([{ draftId: expect.stringMatching(/^0{8}-/), name: 'German for Berlin' }])
    expect(await screen.findByTestId('today')).toBeInTheDocument()
  })

  test('in Arabic, every dollar amount is isolated left-to-right, so the range and the budget read in order', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS, ai: 'ready', user: { ...FAKE_USER, uiLocale: 'ar' } })
    const { user } = renderApp({ api, screens })
    const [newPlan] = await screen.findAllByRole('button', { name: 'خطة جديدة' })
    await user.click(newPlan as HTMLElement)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'متابعة' }))
    await user.click(await within(dialog).findByRole('button', { name: /^الألمانية/ }))
    for (let i = 0; i < 3; i++) await user.click(within(dialog).getByRole('button', { name: 'متابعة' }))
    const estimate = (await within(dialog).findByText(/^نحو/)).closest('p') as HTMLElement
    const budget = within(dialog).getByText(/^بقي لك اليوم/).closest('p') as HTMLElement
    for (const [line, count] of [[estimate, 2], [budget, 2]] as const) {
      const amounts = [...line.querySelectorAll('bdi[dir="ltr"]')]
      expect(amounts).toHaveLength(count)
      for (const amount of amounts) expect(amount.textContent).toMatch(/US\$|\$/)
    }
  })

  test('the sources show where they came from, and that nobody checked them against a topic', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    await api.drafts.finish()
    const sources = await within(dialog).findByText('Sources (3)')
    await user.click(sources)
    const list = sources.closest('details') as HTMLElement
    expect(within(list).getByRole('link', { name: 'Common European Framework of Reference' })).toHaveAttribute('href', expect.stringMatching(/^https:/))
    expect(within(list).getAllByText('Checked on the web')).toHaveLength(2)
    expect(within(list).getByText('Cited')).toBeInTheDocument()
    expect(within(list).getByText(/Neither means someone confirmed the page says what a topic says\./)).toBeInTheDocument()
  })

  test('the web switch is sent with the draft', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('switch', { name: 'Look up sources on the web' }))
    await user.click(within(dialog).getByRole('button', { name: 'Draft my plan' }))
    await waitFor(() => expect(api.calls.draftPlan).toEqual([expect.objectContaining({ web: false })]))
    expect(api.calls.estimatePlan).toContainEqual(expect.objectContaining({ web: false }))
  })

  test('a pick of Hanna is sent as the plan’s Guru', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await user.click(within(dialog).getByRole('button', { name: /with Lale/ }))
    await user.click(within(dialog).getByRole('radio', { name: /Hanna/ }))
    expect(within(dialog).getByRole('button', { name: /with Hanna/ })).toBeInTheDocument()
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    await waitFor(() => expect(api.calls.draftPlan).toEqual([expect.objectContaining({ guruId: FAKE_HANNA.id })]))
  })

  test('over today’s budget: Draft my plan is disabled and says where to raise it', async () => {
    const { user, api } = open({ ai: 'ready', remainingUsd: 0.1 })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    expect(await within(dialog).findByText(/That’s more than today’s AI budget\./)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Settings → AI for Gurus' })).toHaveAttribute('href', '#settings/ai')
    expect(within(dialog).getByRole('button', { name: 'Draft my plan' })).toBeDisabled()
    expect(api.calls.draftPlan).toEqual([])
  })

  test('Stop writing cancels; the stopped row says so, with Continue and Discard', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    await api.drafts.step()
    await user.click(await within(dialog).findByRole('button', { name: 'Stop writing' }))
    await waitFor(() => expect(api.calls.cancelPlanDraft).toHaveLength(1))
    expect(await within(dialog).findByText('Stopped.')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(api.calls.rewritePlanDraft).toHaveLength(1))
    expect(await within(dialog).findByRole('button', { name: 'Stop writing' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Stop writing' }))
    await user.click(await within(dialog).findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(api.calls.discardPlanDraft).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('Write it again rewrites a ready draft', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    await api.drafts.finish()
    await user.click(await within(dialog).findByRole('button', { name: 'Write it again' }))
    await waitFor(() => expect(api.calls.rewritePlanDraft).toHaveLength(1))
    expect((await within(dialog).findByText(/is writing your plan…/)).parentElement).toHaveTextContent('Lale is writing your plan…')
  })
})

describe('NewPlanDialog: Master a topic', () => {
  test('Backend engineering with Go to Applied with Deniz: the review lists Basics, Core and Applied for later', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await user.click(within(dialog).getByRole('button', { name: /^Master a topic/ }))
    await continueTo(user, dialog, 'What')
    expect(within(dialog).getByRole('heading', { level: 3, name: 'What do you want to master?' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeDisabled()
    const topic = within(dialog).getByRole('textbox', { name: 'What topic?' })
    expect(topic).toHaveAttribute('dir', 'auto')
    expect(topic).toHaveAttribute('maxlength', '120')
    expect(topic).toHaveAccessibleDescription('e.g. Backend engineering with Go, Calculus for YÖS, Building AI agents')
    await user.type(topic, 'Backend engineering with Go')
    const depth = within(dialog).getByRole('group', { name: 'How deep?' })
    expect(within(depth).getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Basics/), expect.stringMatching(/^Core/), expect.stringMatching(/^Applied/),
    ])
    expect(within(dialog).getByText(/goes through every stage up to/)).toHaveTextContent('The plan goes through every stage up to Applied. Deniz checks what you already know in the first session.')
    await user.click(within(dialog).getByRole('button', { name: /with Deniz/ }))
    const gurus = within(dialog).getByRole('radiogroup', { name: 'Who writes and teaches this plan?' })
    expect(within(gurus).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      expect.stringContaining('Deniz'), expect.stringContaining('Kerem'), expect.stringContaining('Selin'),
    ])

    await toDraft(user, dialog)
    expect(within(dialog).queryByRole('switch', { name: 'Clips from YouTube' })).not.toBeInTheDocument()
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    await waitFor(() => expect(api.calls.draftPlan).toEqual([
      { kind: 'topic', topic: 'Backend engineering with Go', depth: 'applied', explanationLocale: 'en', nativeLanguage: 'en', interests: [], minutesPerDay: 20, days: 0b0011111, web: true },
    ]))
    expect(await within(dialog).findByText('Topic plans have no clips')).toBeInTheDocument()
    await api.drafts.finish()
    const stages = within(await within(dialog).findByRole('list', { name: 'Stages' })).getAllByRole('listitem')
    expect(stages.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/Basics.*5 topics/), expect.stringMatching(/Core.*5 topics/), expect.stringMatching(/Applied.*Written when you get close/),
    ])
    expect(within(dialog).queryByText(/built-in Turkish course/)).not.toBeInTheDocument()
  })
})

describe('NewPlanDialog: without AI, and Turkish', () => {
  test('AI off: Turkish says it uses the built-in course, and Make the plan creates it', async () => {
    const { user, api } = open()
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^Turkish/, ['A1', 'B1'], /^I know A1/)
    expect(within(dialog).getByRole('button', { name: /^Turkish/ })).toHaveTextContent('Built-in course')
    expect(within(dialog).getByRole('button', { name: /^German/ })).toHaveTextContent('Needs AI')
    await toDraft(user, dialog)
    expect(await within(dialog).findByText('No AI is set up, so this plan uses Allemni’s built-in Turkish course.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Draft my plan' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Make the plan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.calls.createPlan).toEqual([
      {
        language: 'tr', explanationLocale: 'en', nativeLanguage: 'en', interests: [], targetLevel: 'B1', minutesPerDay: 20, days: 0b0011111,
        start: { mode: 'known', level: 'A1' }, materials: { native: true, clips: true },
      },
    ])
    expect(api.calls.draftPlan).toEqual([])
  })

  test('AI off: German needs AI, links to Settings and has no primary', async () => {
    const { user } = open()
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    expect(await within(dialog).findByText(/Writing this plan needs AI\./)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Settings → AI for Gurus' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Draft my plan' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Make the plan' })).not.toBeInTheDocument()
  })

  test('AI on: Turkish is written by AI, and the built-in course is still a link away', async () => {
    const { user, api } = open({ ai: 'ready' })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^Turkish/)
    await toDraft(user, dialog)
    expect(await within(dialog).findByRole('button', { name: 'Draft my plan' })).toBeEnabled()
    await user.click(within(dialog).getByRole('button', { name: 'Use the built-in course instead' }))
    await waitFor(() => expect(api.calls.createPlan).toEqual([expect.objectContaining({ language: 'tr', targetLevel: 'A2' })]))
    expect(api.calls.draftPlan).toEqual([])
  })

  test('a Turkish draft that misses core topics names them and offers the built-in course', async () => {
    const { user, api } = open({ ai: 'ready', missingCore: true })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^Turkish/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    await api.drafts.finish()
    expect(await within(dialog).findByText(`The draft missed 2 core A1 topics: ${FAKE_MISSING_CORE.join(', ')}.`)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Use the built-in course' }))
    await waitFor(() => expect(api.calls.createPlan).toEqual([expect.objectContaining({ language: 'tr' })]))
  })

  test('closing while writing keeps the job; Today shows it, and Open reopens the window at Draft', async () => {
    const { user, api } = open({ ai: 'ready', today: true })
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^German/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Draft my plan' }))
    expect(await within(dialog).findByText(/You can close this window\./)).toBeInTheDocument()
    // The window's own close and the footer's Close, which keeps the job running.
    const closes = within(dialog).getAllByRole('button', { name: 'Close' })
    expect(closes).toHaveLength(2)
    await user.click(closes[1] as HTMLElement)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.calls.cancelPlanDraft).toEqual([])

    const card = within(await screen.findByRole('region', { name: 'Lale is writing your German plan' }))
    await api.drafts.step()
    expect(await card.findByText('3 sources (2 checked)')).toBeInTheDocument()
    await user.click(card.getByRole('button', { name: 'Open' }))
    const again = await screen.findByRole('dialog')
    expect(within(again).getByRole('heading', { level: 2, name: 'Draft' })).toBeInTheDocument()
    expect(within(again).getByText('3 sources (2 checked)')).toBeInTheDocument()
    await api.drafts.finish()
    expect(await within(again).findByRole('button', { name: 'Make the plan' })).toBeInTheDocument()
  })
})

describe('NewPlanDialog: details, goal and the built-in course', () => {
  test('walks every step with the keyboard only and makes the built-in Turkish plan', async () => {
    const { user, api } = open()
    const [newPlan] = await screen.findAllByRole('button', { name: 'New plan' })
    ;(newPlan as HTMLElement).focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog')
    for (const title of ['Type', 'What', 'About you', 'Goal']) {
      expect(within(dialog).getByRole('heading', { level: 2, name: title })).toBeInTheDocument()
      await tabTo(user, dialog, 'Continue')
      await user.keyboard('{Enter}')
    }
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Draft' })).toBeInTheDocument()
    expect(within(dialog).getByRole('listitem', { current: 'step' })).toHaveTextContent('Draft')
    await within(dialog).findByText(/built-in Turkish course/)
    await tabTo(user, dialog, 'Make the plan')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.calls.createPlan).toEqual([
      {
        language: 'tr', explanationLocale: 'en', nativeLanguage: 'en', interests: [], targetLevel: 'A2', minutesPerDay: 20, days: 0b0011111,
        start: { mode: 'new' }, materials: { native: true, clips: true },
      },
    ])
    expect(await screen.findByTestId('today')).toBeInTheDocument()
  })

  test('the built-in course sends the details, explanations, minutes, materials and the name', async () => {
    const { user, api } = open()
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^Turkish/, ['A1', 'B1'], /^Start from zero/)
    await continueTo(user, dialog, 'About you')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Your native language' }), 'fa')
    await user.selectOptions(within(dialog).getByLabelText('Explanations in'), 'ar')
    await user.click(within(dialog).getByRole('radio', { name: 'Travel' }))
    await user.click(within(dialog).getByRole('button', { name: 'Food' }))
    await continueTo(user, dialog, 'Goal')
    fireEvent.change(within(dialog).getByRole('slider'), { target: { value: '30' } })
    const days = within(dialog).getByRole('group', { name: 'Days' })
    expect(within(days).getAllByRole('button', { pressed: true }).map((d) => d.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
    await user.click(within(days).getByRole('button', { name: 'Sat' }))
    await user.click(within(days).getByRole('button', { name: 'Mon' }))
    expect(within(dialog).getByText(/At 30 min a day you’d reach B1 in about/)).toHaveTextContent(/20 weeks, around \w+ \d{4}\./)
    expect(within(dialog).getByRole('switch', { name: 'Native audio from Tatoeba' })).toBeChecked()
    await user.click(within(dialog).getByRole('switch', { name: 'Clips from YouTube' }))
    await continueTo(user, dialog, 'Draft')
    const name = await within(dialog).findByRole('textbox', { name: 'Plan name' })
    expect(name).toHaveValue('Turkish')
    await user.clear(name)
    await user.type(name, 'Trip to Izmir')
    await user.click(within(dialog).getByRole('button', { name: 'Make the plan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.calls.createPlan).toEqual([
      {
        language: 'tr', explanationLocale: 'ar', name: 'Trip to Izmir', nativeLanguage: 'fa', purpose: 'travel', interests: ['food'],
        targetLevel: 'B1', minutesPerDay: 30, days: 0b0111110, start: { mode: 'new' }, materials: { native: true, clips: false },
      },
    ])
    // A new plan keeps the one in progress: no switch, and Today shows the new plan's card.
    expect(api.calls.setActivePlan).toEqual([])
    expect(await screen.findByTestId('today')).toBeInTheDocument()
    expect((await api.getAppState()).plans.map((p) => p.active)).toEqual([true, false])
  })

  test('"Your own files and links" opens the Library once the plan exists', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS })
    const { user } = renderApp({ api, screens: { ...screens, library: () => <p data-testid="library" /> } })
    const dialog = await openDialog(user)
    for (const title of ['What', 'About you', 'Goal']) await continueTo(user, dialog, title)
    await user.click(within(dialog).getByRole('switch', { name: 'Your own files and links' }))
    await continueTo(user, dialog, 'Draft')
    await user.click(await within(dialog).findByRole('button', { name: 'Make the plan' }))
    expect(await screen.findByTestId('library')).toBeInTheDocument()
    expect(api.calls.createPlan).toHaveLength(1)
    // The Library reads the active plan, so the new plan is opened first.
    expect(api.calls.setActivePlan).toEqual([{ id: (await api.getAppState()).plans.find((p) => p.active)?.id }])
  })

  test('"Not sure: test me" makes the plan, then runs the placement check inside the window', async () => {
    const { user, api } = open()
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^Turkish/, [], /^Not sure: test me/)
    await toDraft(user, dialog)
    await user.click(await within(dialog).findByRole('button', { name: 'Make the plan' }))
    expect(await within(dialog).findByRole('heading', { name: 'Where to start' })).toBeInTheDocument()
    expect(api.calls.createPlan).toEqual([expect.objectContaining({ start: { mode: 'test' } })])
    await user.click(within(dialog).getByRole('button', { name: 'Start from the beginning' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByTestId('today')).toBeInTheDocument()
  })

  test('a failed make keeps the window open and says so; a double click makes one plan', async () => {
    let fail = true
    const api = createFakeApi({ createPlan: () => (fail ? Promise.reject(new Error('offline')) : new Promise(() => {})) }, { gurus: FAKE_GURUS })
    const { user } = renderApp({ api, screens })
    const dialog = await openDialog(user)
    for (const title of ['What', 'About you', 'Goal', 'Draft']) await continueTo(user, dialog, title)
    await user.click(await within(dialog).findByRole('button', { name: 'Make the plan' }))
    const error = await within(dialog).findByText('Couldn’t create the plan. Try again.')
    expect(error.closest('[role="alert"]')).not.toBeNull()
    fail = false
    const make = within(dialog).getByRole('button', { name: 'Make the plan' })
    await user.dblClick(make)
    expect(api.calls.createPlan).toHaveLength(2)
    expect(make).toHaveAttribute('aria-busy', 'true')
  })

  test('Back keeps the chosen values', async () => {
    const { user } = open()
    const dialog = await openDialog(user)
    await pickLanguage(user, dialog, /^Turkish/, ['A2', 'C1'], /^I know A2/)
    await continueTo(user, dialog, 'About you')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Your native language' }), 'ru')
    await user.click(within(dialog).getByRole('button', { name: 'Back' }))
    await within(dialog).findByRole('heading', { level: 2, name: 'What' })
    const levels = within(dialog).getByRole('group', { name: 'Where are you now, and where do you want to get?' })
    expect(within(levels).getAllByRole('button', { pressed: true }).map((b) => b.textContent?.slice(0, 2))).toEqual(['A2', 'B1', 'B2', 'C1'])
    expect(within(dialog).getByRole('radio', { name: 'I know A2' })).toHaveAttribute('aria-checked', 'true')
    await continueTo(user, dialog, 'About you')
    expect(within(dialog).getByRole('combobox', { name: 'Your native language' })).toHaveValue('ru')
  })

  test('About you needs a native language that is not the language to learn', async () => {
    const { user } = open()
    const dialog = await openDialog(user)
    for (const title of ['What', 'About you']) await continueTo(user, dialog, title)
    const native = within(dialog).getByRole('combobox', { name: 'Your native language' })
    expect(native).toHaveValue('en')
    const next = within(dialog).getByRole('button', { name: 'Continue' })
    await user.selectOptions(native, 'tr')
    expect(next).toBeDisabled()
    expect(native).toHaveAccessibleDescription('Pick a language other than the one you’re learning.')
    await user.selectOptions(native, 'ar')
    expect(next).toBeEnabled()
  })

  test('interests stop at 5, with a counter', async () => {
    const { user } = open()
    const dialog = await openDialog(user)
    for (const title of ['What', 'About you']) await continueTo(user, dialog, title)
    const interests = within(dialog).getByRole('group', { name: 'Interests' })
    for (const name of ['Food', 'Travel', 'Music', 'Football', 'Tech']) await user.click(within(interests).getByRole('button', { name }))
    expect(interests).toHaveTextContent('5 of 5')
    expect(within(interests).getByRole('button', { name: 'Culture' })).toBeDisabled()
  })

  test('Goal: a target date is optional; the estimate says whether it is realistic', async () => {
    const { user, api } = open()
    const dialog = await openDialog(user)
    for (const title of ['What', 'About you', 'Goal']) await continueTo(user, dialog, title)
    const date = within(dialog).getByLabelText('Target date (optional)')
    const { min, max } = targetDateRange(new Date())
    expect(date).toHaveAttribute('min', min)
    fireEvent.change(date, { target: { value: min } })
    expect(within(dialog).getByText('That’s after your target date. Add minutes or pick a later date.')).toBeInTheDocument()
    fireEvent.change(date, { target: { value: max } })
    expect(within(dialog).getByText('That fits your target date.')).toBeInTheDocument()
    await continueTo(user, dialog, 'Draft')
    await user.click(await within(dialog).findByRole('button', { name: 'Make the plan' }))
    await waitFor(() => expect(api.calls.createPlan).toEqual([expect.objectContaining({ targetDate: max })]))
  })

  test('Escape closes the window without making a plan', async () => {
    const { user, api } = open()
    await openDialog(user)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.calls.createPlan).toEqual([])
  })

  test('Plan with Nermin: the header names her and the plan gets her id', async () => {
    const { user, api } = open()
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Gurus' }))
    await user.click(await screen.findByRole('button', { name: /Nermin Teyze/ }))
    await user.click(await screen.findByRole('button', { name: 'Plan with Nermin Teyze' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('h2')?.previousElementSibling).toHaveTextContent('with Nermin Teyze')
    await continueTo(user, dialog, 'What')
    expect(within(dialog).getByRole('button', { name: /with Nermin Teyze/ })).toBeInTheDocument()
    for (const title of ['About you', 'Goal', 'Draft']) await continueTo(user, dialog, title)
    await user.click(await within(dialog).findByRole('button', { name: 'Make the plan' }))
    await waitFor(() => expect(api.calls.createPlan).toHaveLength(1))
    expect(api.calls.createPlan[0]).toMatchObject({ language: 'tr', guruId: FAKE_NERMIN.id })
  })

  test('Plan with Deniz opens Master a topic', async () => {
    const { user } = open()
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Gurus' }))
    await user.click(await screen.findByRole('button', { name: /Deniz/ }))
    await user.click(await screen.findByRole('button', { name: `Plan with ${FAKE_DENIZ.name}` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /^Master a topic/ })).toHaveAttribute('aria-pressed', 'true')
  })

  test('without a Guru the header is unchanged and createPlan names none', async () => {
    const { user, api } = open()
    const dialog = await openDialog(user)
    expect(dialog.querySelector('h2')?.previousElementSibling).toHaveTextContent(/^New plan$/)
    for (const title of ['What', 'About you', 'Goal', 'Draft']) await continueTo(user, dialog, title)
    await user.click(await within(dialog).findByRole('button', { name: 'Make the plan' }))
    await waitFor(() => expect(api.calls.createPlan).toHaveLength(1))
    expect(api.calls.createPlan[0]).not.toHaveProperty('guruId')
  })
})

describe('NewPlanDialog: Arabic at phone width', () => {
  test('a compact stepper, levels in 3 columns, stages in 2, and the Arabic copy', async () => {
    const { user } = open({ ai: 'ready' })
    await screen.findByTestId('today')
    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    const [newPlan] = await screen.findAllByRole('button', { name: 'خطة جديدة' })
    await user.click(newPlan as HTMLElement)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { level: 2, name: 'النوع' })).toBeInTheDocument()
    expect(within(dialog).getByText('الخطوة 1 من 5 · النوع')).toHaveClass('desk:hidden')
    expect(within(dialog).getByRole('button', { name: /^أتقن موضوعًا/ })).toBeEnabled()
    await user.click(within(dialog).getByRole('button', { name: 'متابعة' }))
    expect(within(dialog).getByText('الخطوة 2 من 5 · ماذا')).toBeInTheDocument()
    expect(await within(dialog).findByRole('button', { name: /^التركية/ })).toHaveTextContent('الدورة المدمجة أو خطة يكتبها الذكاء الاصطناعي')
    const levels = within(dialog).getByRole('group', { name: 'أين أنت الآن، وإلى أين تريد أن تصل؟' })
    expect(levels).toHaveClass('grid-cols-3')
    expect(within(levels).getByRole('button', { name: /^A1/ })).toHaveTextContent('مبتدئ')
    expect(within(levels).getByRole('button', { name: /^A1/ }).querySelector('bdi')).toHaveTextContent('A1')

    await user.click(within(dialog).getByRole('button', { name: 'رجوع' }))
    await user.click(within(dialog).getByRole('button', { name: /^أتقن موضوعًا/ }))
    await user.click(within(dialog).getByRole('button', { name: 'متابعة' }))
    const stages = within(dialog).getByRole('group', { name: 'إلى أي عمق؟' })
    expect(stages).toHaveClass('grid-cols-2')
    expect(within(stages).getAllByRole('button').map((b) => b.querySelector('b')?.textContent)).toEqual(['الأساسيات', 'الجوهر', 'التطبيق', 'الإتقان'])
  })
})
