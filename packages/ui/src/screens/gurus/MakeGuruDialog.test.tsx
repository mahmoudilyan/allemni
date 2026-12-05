import type { GoogleVoiceDTO, AllemniApi, VoiceSettingsDTO } from '@allemni/contract'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'
import arGurus from '../../../messages/ar/gurus.json'
import enGurus from '../../../messages/en/gurus.json'
import { createFakeApi, FAKE_AHMET, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS, FAKE_NERMIN } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const WAVENETS: GoogleVoiceDTO[] = [
  { id: 'tr-TR-Wavenet-A', tier: 'wavenet', variant: 'A', gender: 'female' },
  { id: 'tr-TR-Wavenet-B', tier: 'wavenet', variant: 'B', gender: 'male' },
]

const PERSONALITY = 'Chatty auntie from Kadıköy. Never switches to English. Asks about your day, the market prices, your family.'

function setup(opts: { arabic?: boolean; overrides?: Partial<AllemniApi> } = {}) {
  const user = opts.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi(opts.overrides, { user, gurus: FAKE_GURUS })
  return renderApp({ api })
}

async function toGurus(user: UserEvent, name = 'Gurus') {
  const nav = await screen.findByRole('navigation')
  await user.click(within(nav).getByRole('button', { name }))
}

/** Opens Make a Guru from the gallery's header button; returns the dialog and the button that opened it. */
async function openBuilder(user: UserEvent, opts: { arabic?: boolean } = {}) {
  await toGurus(user, opts.arabic ? 'المرشدون' : 'Gurus')
  const [opener] = await screen.findAllByRole('button', { name: opts.arabic ? /أنشئ مرشدًا/ : /Make a Guru/ })
  await user.click(opener as HTMLElement)
  return { dialog: await screen.findByRole('dialog'), opener: opener as HTMLElement }
}

async function next(user: UserEvent, dialog: HTMLElement, title: string) {
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await within(dialog).findByRole('heading', { level: 2, name: title })
}

async function fillWho(user: UserEvent, dialog: HTMLElement, name = 'Nermin Teyze') {
  await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), name)
}

async function toVoice(user: UserEvent, dialog: HTMLElement) {
  await fillWho(user, dialog)
  await next(user, dialog, 'Calling')
  await user.type(within(dialog).getByRole('textbox', { name: 'Role' }), 'Neighbour for everyday chat')
  await next(user, dialog, 'Craft')
  await next(user, dialog, 'Sources')
  await next(user, dialog, 'Voice')
}

/** The line above the dialog's title. */
const eyebrow = (dialog: HTMLElement) => dialog.querySelector('h2')?.previousElementSibling

const voiceSettings = (more: Partial<VoiceSettingsDTO>) => async (): Promise<VoiceSettingsDTO> => ({
  ...(await createFakeApi().getVoiceSettings()),
  ...more,
})

describe('MakeGuruDialog', () => {
  test('makes Nermin Teyze in six steps and opens her profile', async () => {
    const { user, api } = setup()
    const { dialog } = await openBuilder(user)
    const d = within(dialog)
    expect(eyebrow(dialog)).toHaveTextContent('Make a Guru')
    expect(d.getByRole('heading', { level: 2, name: 'Who' })).toBeInTheDocument()
    expect(d.getByRole('listitem', { current: 'step' })).toHaveTextContent('Who')

    await fillWho(user, dialog)
    await user.click(within(d.getByRole('radiogroup', { name: 'Face' })).getByRole('radio', { name: 'N' }))
    await user.click(within(d.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'Orange' }))
    await next(user, dialog, 'Calling')

    await user.type(d.getByRole('textbox', { name: 'Role' }), 'Neighbour for everyday chat')
    // Pasted: typing 110 characters one by one is slow under a loaded suite.
    await user.click(d.getByRole('textbox', { name: 'Personality' }))
    await user.paste(PERSONALITY)
    await user.selectOptions(d.getByRole('combobox', { name: 'Teaches in' }), 'tr')
    await user.selectOptions(d.getByRole('combobox', { name: 'Speaks' }), 'Turkish only')
    await user.selectOptions(d.getByRole('combobox', { name: 'Corrections' }), 'Gently, one at a time')
    await next(user, dialog, 'Craft')

    expect(within(d.getByRole('radiogroup', { name: 'Teaches by' })).getByRole('radio', { name: /CEFR language method/ })).toBeChecked()
    expect(d.getByRole('button', { name: /^Role-play partner/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(d.getByRole('group', { name: 'Skills' })).getByRole('button', { name: 'Remove Role-play partner' })).toBeInTheDocument()
    await next(user, dialog, 'Sources')
    expect(d.getByText('Every Guru uses your Library for now')).toBeInTheDocument()
    await next(user, dialog, 'Voice')
    expect(d.getByRole('radio', { name: 'Use my voice from Settings' })).toBeChecked()
    await next(user, dialog, 'Meet')

    expect(d.getByRole('heading', { level: 3, name: 'Meet Nermin Teyze' })).toBeInTheDocument()
    const greeting = await d.findByText('Merhaba, ben Nermin Teyze.')
    expect(greeting).toHaveAttribute('lang', 'tr')
    expect(greeting).toHaveAttribute('dir', 'ltr')
    expect(api.calls.greetGuru).toEqual([
      { name: 'Nermin Teyze', role: 'Neighbour for everyday chat', personality: PERSONALITY, speaks: ['tr'], explainsIn: [], correction: 'gentle' },
    ])

    await user.click(d.getByRole('button', { name: 'Save Guru' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.calls.createGuru).toEqual([
      {
        name: 'Nermin Teyze',
        face: 'N',
        color: 'a',
        role: 'Neighbour for everyday chat',
        personality: PERSONALITY,
        speaks: ['tr'],
        explainsIn: [],
        correction: 'gentle',
        skills: [
          { id: 'cefr-method', kind: 'method' },
          { id: 'role-play', kind: 'helper' },
        ],
        voice: null,
      },
    ])
    expect(await screen.findByRole('heading', { level: 1, name: 'Nermin Teyze' })).toBeInTheDocument()
  })

  test('an empty name keeps Continue from going on, says why and focuses the field', async () => {
    const { user } = setup()
    const { dialog } = await openBuilder(user)
    const d = within(dialog)
    await user.click(d.getByRole('button', { name: 'Continue' }))
    expect(d.getByRole('heading', { level: 2, name: 'Who' })).toBeInTheDocument()
    expect(d.getByText('Give your Guru a name')).toBeInTheDocument()
    expect(d.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    expect(d.getByRole('textbox', { name: 'Name' })).toHaveAttribute('aria-invalid', 'true')
  })

  test('one method skill only; a personality over 600 characters turns the counter warn and blocks Continue', async () => {
    const { user } = setup()
    const { dialog } = await openBuilder(user)
    const d = within(dialog)
    await fillWho(user, dialog)
    await next(user, dialog, 'Calling')
    await user.type(d.getByRole('textbox', { name: 'Role' }), 'Neighbour')
    const personality = d.getByRole('textbox', { name: 'Personality' })
    fireEvent.change(personality, { target: { value: 'a'.repeat(601) } })
    expect(d.getByText('601 / 600')).toHaveClass('text-warn')
    await user.click(d.getByRole('button', { name: 'Continue' }))
    expect(d.getByRole('heading', { level: 2, name: 'Calling' })).toBeInTheDocument()
    expect(d.getByText('Keep the personality to 600 characters')).toBeInTheDocument()
    expect(personality).toHaveFocus()

    fireEvent.change(personality, { target: { value: 'Kind.' } })
    await next(user, dialog, 'Craft')
    const methods = within(d.getByRole('radiogroup', { name: 'Teaches by' })).getAllByRole('radio')
    expect(methods.length).toBeGreaterThan(1)
    expect(methods.filter((m) => (m as HTMLInputElement).checked)).toHaveLength(1)
    // Every method can be picked: the CEFR method for languages, the topic methods for Master a topic.
    expect(methods.filter((m) => (m as HTMLInputElement).disabled)).toHaveLength(0)
    const project = within(d.getByRole('radiogroup', { name: 'Teaches by' })).getByRole('radio', { name: /Project-based plan/ })
    await user.click(project)
    expect(project).toBeChecked()
    expect(methods.filter((m) => (m as HTMLInputElement).checked)).toEqual([project])
  })

  test('Start from Ahmet fills the character and skills, keeps the name, and saves a Guru of your own', async () => {
    const { user, api } = setup()
    const { dialog } = await openBuilder(user)
    const d = within(dialog)
    await fillWho(user, dialog)
    await user.selectOptions(d.getByRole('combobox', { name: 'Start from' }), 'Ahmet · Turkish language teacher (copy)')
    expect(d.getByRole('textbox', { name: 'Name' })).toHaveValue('Nermin Teyze')
    await next(user, dialog, 'Calling')
    expect(d.getByRole('textbox', { name: 'Role' })).toHaveValue(FAKE_AHMET.role)
    expect(d.getByRole('textbox', { name: 'Personality' })).toHaveValue(FAKE_AHMET.personality)
    expect(d.getByRole('combobox', { name: 'Speaks' })).toHaveDisplayValue('Turkish, explains in English or Arabic')
    await next(user, dialog, 'Craft')
    expect(d.getByRole('button', { name: /^Pronunciation coach/ })).toHaveAttribute('aria-pressed', 'true')
    await next(user, dialog, 'Sources')
    expect(d.getByText('Yedi İklim Türkçe A1–B1')).toBeInTheDocument()
    await next(user, dialog, 'Voice')
    await next(user, dialog, 'Meet')
    await user.click(d.getByRole('button', { name: 'Save Guru' }))
    await waitFor(() => expect(api.calls.createGuru).toHaveLength(1))
    expect(api.calls.createGuru[0]).toMatchObject({
      name: 'Nermin Teyze',
      role: FAKE_AHMET.role,
      skills: FAKE_AHMET.skills.map(({ id, kind }) => ({ id, kind })),
    })
    expect(api.calls.copyGuru).toEqual([])
  })

  test('Back keeps what was typed; Escape asks before discarding a changed draft', async () => {
    const { user } = setup()
    const { dialog, opener } = await openBuilder(user)
    const d = within(dialog)
    await fillWho(user, dialog)
    await next(user, dialog, 'Calling')
    await user.type(d.getByRole('textbox', { name: 'Role' }), 'Neighbour')
    await user.click(d.getByRole('button', { name: 'Back' }))
    expect(d.getByRole('textbox', { name: 'Name' })).toHaveValue('Nermin Teyze')
    // A done step in the stepper goes back to it too.
    await next(user, dialog, 'Calling')
    expect(d.getByRole('textbox', { name: 'Role' })).toHaveValue('Neighbour')
    await user.click(d.getByRole('button', { name: /Who/ }))
    expect(d.getByRole('heading', { level: 2, name: 'Who' })).toBeInTheDocument()

    const name = d.getByRole('textbox', { name: 'Name' })
    name.focus()
    await user.keyboard('{Escape}')
    const confirm = within(await screen.findByRole('dialog', { name: 'Discard this Guru?' }))
    await user.click(confirm.getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('dialog', { name: 'Discard this Guru?' })).not.toBeInTheDocument()
    expect(name).toHaveFocus()

    await user.keyboard('{Escape}')
    await user.click(within(await screen.findByRole('dialog', { name: 'Discard this Guru?' })).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
  })

  test('an untouched draft closes on Escape without asking', async () => {
    const { user } = setup()
    const { opener } = await openBuilder(user)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
  })

  test('Edit opens your Guru prefilled and saves with updateGuru', async () => {
    const { user, api } = setup()
    await toGurus(user)
    await user.click(await screen.findByRole('button', { name: /Nermin Teyze/ }))
    await user.click(await screen.findByRole('button', { name: 'More for Nermin Teyze' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    const d = within(dialog)
    expect(eyebrow(dialog)).toHaveTextContent('Edit Nermin Teyze')
    expect(await d.findByRole('textbox', { name: 'Name' })).toHaveValue('Nermin Teyze')
    expect(d.queryByRole('combobox', { name: 'Start from' })).not.toBeInTheDocument()
    await next(user, dialog, 'Calling')
    const role = d.getByRole('textbox', { name: 'Role' })
    await user.clear(role)
    await user.type(role, 'Auntie next door')
    for (const step of ['Craft', 'Sources', 'Voice', 'Meet']) await next(user, dialog, step)
    await user.click(d.getByRole('button', { name: 'Save Guru' }))
    await waitFor(() => expect(api.calls.updateGuru).toHaveLength(1))
    expect(api.calls.updateGuru[0]).toMatchObject({ id: FAKE_NERMIN.id, name: 'Nermin Teyze', role: 'Auntie next door' })
    expect(api.calls.createGuru).toEqual([])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('a server refusal says so on the Meet step', async () => {
    const { ApiError } = await import('@allemni/contract')
    const { user } = setup({
      overrides: {
        createGuru: async () => {
          throw new ApiError('invalid_input', 'too_many')
        },
      },
    })
    const { dialog } = await openBuilder(user)
    await toVoice(user, dialog)
    await next(user, dialog, 'Meet')
    await user.click(within(dialog).getByRole('button', { name: 'Save Guru' }))
    expect(await within(dialog).findByText('Couldn’t save this Guru. Check the steps and try again.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('Voice: with a Google key the Wavenets are listed and previewed, with no line about keys', async () => {
    const { user, api } = setup({ overrides: { getVoiceSettings: voiceSettings({ googleKeySet: true }), listGoogleVoices: async () => WAVENETS } })
    const { dialog } = await openBuilder(user)
    await toVoice(user, dialog)
    const group = within(within(dialog).getByRole('radiogroup', { name: 'Voice' }))
    expect(await group.findByRole('radio', { name: /Wavenet A/ })).toBeInTheDocument()
    expect(group.getByRole('radio', { name: /Wavenet B/ })).toBeInTheDocument()
    await user.click(group.getByRole('button', { name: 'Preview Wavenet A' }))
    await waitFor(() => expect(api.calls.previewGuruVoice).toEqual([{ voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-A' }, lang: 'tr' }]))
    expect(within(dialog).queryByText(/Add a Google or ElevenLabs key/)).not.toBeInTheDocument()
  })

  test('Voice without keys: Settings and Mac only, and the Settings line', async () => {
    const { user } = setup()
    const { dialog } = await openBuilder(user)
    await toVoice(user, dialog)
    const group = within(within(dialog).getByRole('radiogroup', { name: 'Voice' }))
    expect(group.getAllByRole('radio')).toHaveLength(2)
    expect(group.getByRole('radio', { name: 'Mac voice' })).toBeInTheDocument()
    expect(within(dialog).getByText(/Add a Google or ElevenLabs key in/)).toHaveTextContent(
      'Add a Google or ElevenLabs key in Settings → Voice for more voices.',
    )
  })

  test('Make my own copy on Ahmet moves the plans by default and opens the copy on Calling', async () => {
    const { user, api } = setup()
    await toGurus(user)
    await user.click(await within(await screen.findByRole('region', { name: 'From Allemni' })).findByRole('button', { name: /Ahmet/ }))
    await user.click(await screen.findByRole('button', { name: 'Make my own copy' }))
    const confirm = within(await screen.findByRole('dialog', { name: 'Make your own copy of Ahmet?' }))
    expect(confirm.getByRole('switch', { name: 'Move my plans with Ahmet to the copy' })).toHaveAttribute('aria-checked', 'true')
    await user.click(confirm.getByRole('button', { name: 'Make a copy' }))
    await waitFor(() => expect(api.calls.copyGuru).toEqual([{ id: FAKE_AHMET.id, movePlans: true }]))
    const builder = await screen.findByRole('dialog', { name: 'Calling' })
    expect(eyebrow(builder)).toHaveTextContent('Edit Ahmet')
    expect(await within(builder).findByRole('textbox', { name: 'Role' })).toHaveValue(FAKE_AHMET.role)
  })

  test('Make my own copy with the switch off moves no plans', async () => {
    const { user, api } = setup()
    await toGurus(user)
    await user.click(await within(await screen.findByRole('region', { name: 'From Allemni' })).findByRole('button', { name: /Ahmet/ }))
    await user.click(await screen.findByRole('button', { name: 'Make my own copy' }))
    const confirm = within(await screen.findByRole('dialog', { name: 'Make your own copy of Ahmet?' }))
    await user.click(confirm.getByRole('switch', { name: 'Move my plans with Ahmet to the copy' }))
    await user.click(confirm.getByRole('button', { name: 'Make a copy' }))
    await waitFor(() => expect(api.calls.copyGuru).toEqual([{ id: FAKE_AHMET.id, movePlans: false }]))
  })

  test('a preset’s About links “copy it” to the same copy dialog', async () => {
    const { user } = setup()
    await toGurus(user)
    await user.click(await within(await screen.findByRole('region', { name: 'From Allemni' })).findByRole('button', { name: /Ahmet/ }))
    await user.click(await screen.findByRole('button', { name: 'copy it' }))
    expect(await screen.findByRole('dialog', { name: 'Make your own copy of Ahmet?' })).toBeInTheDocument()
  })

  test('in Arabic at phone width the stepper reads “Step 1 of 6”, the faces sit six to a row, and every new string is translated', async () => {
    const { user } = setup({ arabic: true })
    const { dialog } = await openBuilder(user, { arabic: true })
    const d = within(dialog)
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    // The full stepper hides under the desk breakpoint; the compact line shows instead.
    expect(d.getByText('الخطوة 1 من 6 · الهوية')).toHaveClass('desk:hidden')
    expect(d.getByRole('list', { name: 'الخطوات' })).toHaveClass('max-desk:hidden')
    expect(d.getByRole('radiogroup', { name: 'الوجه' }).querySelector('[data-faces]')).toHaveClass('grid-cols-6')

    const flat = (value: unknown, prefix = ''): [string, string][] =>
      value !== null && typeof value === 'object'
        ? Object.entries(value).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k))
        : [[prefix, String(value)]]
    const ar = new Map(flat(arGurus))
    // Values with no words to translate.
    const same = new Set(['make.calling.counter'])
    const untranslated = flat(enGurus)
      .filter(([key]) => key.startsWith('make.') || key.startsWith('copy.'))
      .filter(([key, value]) => !same.has(key) && ar.get(key) === value)
    expect(untranslated).toEqual([])
    expect([...ar].filter(([key, value]) => (key.startsWith('make.') || key.startsWith('copy.')) && /معل[ّ]?م/u.test(value))).toEqual([])
  })
})
