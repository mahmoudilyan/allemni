import { fireEvent, screen, within } from '@testing-library/react'
import type { UserDTO } from '@allemni/contract'
import { afterEach, describe, expect, test } from 'vitest'
import { SETTINGS_SECTIONS } from '../../app/nav'
import { createFakeApi, FAKE_USER, type FakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

// Opens Settings from the sidebar, then the page named `page` from the settings list.
async function openSettings(api: FakeApi = createFakeApi(), opts: { navLabel?: string; page?: string } = {}) {
  const rendered = renderApp({ api })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: opts.navLabel ?? 'Settings' }))
  const main = within(screen.getByRole('main'))
  await main.findByRole('heading', { level: 1 })
  if (opts.page) await rendered.user.click(main.getByRole('button', { name: opts.page }))
  return { ...rendered, main }
}

function expectLabelledControls(main: ReturnType<typeof within>) {
  for (const control of [...main.queryAllByRole('combobox'), ...main.queryAllByRole('slider'), ...main.queryAllByRole('radio')]) {
    expect(control).toHaveAccessibleName()
  }
}

afterEach(() => {
  history.replaceState(null, '', location.pathname)
})

const arabicUser: UserDTO = { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' }

describe('Settings', () => {
  test('lists the settings pages, General first, and shows General until one is chosen', async () => {
    const { main } = await openSettings()
    expect(SETTINGS_SECTIONS.map((s) => s.id)).toEqual(['language', 'time', 'memory', 'voice', 'avatar', 'ai', 'tutorMemory', 'phone'])
    const pages = within(main.getByRole('list', { name: 'Settings pages' })).getAllByRole('button')
    expect(pages.map((b) => b.textContent)).toEqual(['General', 'Language', 'AI for Gurus', 'About me', 'Voice', 'Phone'])
    expect(main.getByRole('heading', { level: 2 })).toHaveTextContent('General')
    expect(main.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Time', 'Memory'])
  })

  test('every page is reachable from the keyboard', async () => {
    const { main, user } = await openSettings()
    const list = within(main.getByRole('list', { name: 'Settings pages' }))
    for (const name of ['Language', 'AI for Gurus', 'About me', 'Voice', 'Phone', 'General']) {
      const button = list.getByRole('button', { name })
      while (document.activeElement !== button) await user.tab()
      await user.keyboard('{Enter}')
      expect(main.getByRole('heading', { level: 2 })).toHaveTextContent(name)
      expect(button).toHaveAttribute('aria-current', 'page')
    }
  })

  // The AiSection budget test failed under load: the heading took focus a frame late, in the middle of typing.
  test('on the phone, choosing a page focuses its heading at once and Back focuses the list item, with no frame to wait for', async () => {
    const frame = window.requestAnimationFrame
    window.requestAnimationFrame = () => 0
    try {
      const { main, user } = await openSettings()
      await user.click(main.getByRole('button', { name: 'AI for Gurus' }))
      expect(main.getByRole('heading', { level: 2, name: 'AI for Gurus' })).toHaveFocus()
      await user.click(main.getByRole('button', { name: 'All settings' }))
      expect(main.getByRole('button', { name: 'AI for Gurus' })).toHaveFocus()
    } finally {
      window.requestAnimationFrame = frame
    }
  })

  test('the URL names the open page, and a URL opens that page', async () => {
    const first = await openSettings(createFakeApi(), { page: 'Voice' })
    expect(location.hash).toBe('#settings/voice')
    first.unmount()

    history.replaceState(null, '', '#settings/phone')
    const { main } = await openSettings()
    expect(main.getByRole('heading', { level: 2 })).toHaveTextContent('Phone')
    expect(main.getByRole('button', { name: 'Phone' })).toHaveAttribute('aria-current', 'page')
  })

  test('on the phone the list pushes into a page with a way back', async () => {
    const rendered = renderApp({ surface: 'phone' })
    const nav = await screen.findByRole('navigation')
    await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
    const main = within(screen.getByRole('main'))
    const list = await main.findByRole('list', { name: 'Settings pages' })
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['General', 'Language', 'About me', 'Voice'])

    await rendered.user.click(within(list).getByRole('button', { name: 'Voice' }))
    expect(main.getByRole('heading', { level: 2 })).toHaveTextContent('Voice')
    await rendered.user.click(main.getByRole('button', { name: 'All settings' }))
    expect(location.hash).toBe('')
    expect(main.getByRole('button', { name: 'Voice' })).not.toHaveAttribute('aria-current')
  })

  test('advanced explanation language sets scope explanation only', async () => {
    const { main, user, api } = await openSettings(createFakeApi(), { page: 'Language' })
    await user.click(main.getByText('Advanced: use a different language for explanations'))
    await user.selectOptions(main.getByRole('combobox', { name: 'Explanation language' }), 'ar')

    expect(api.calls.setLocale).toEqual([{ locale: 'ar', scope: 'explanation' }])
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(main.getByRole('combobox', { name: 'Interface language' })).toHaveValue('en')
    expect(await main.findByRole('combobox', { name: 'Explanation language' })).toHaveValue('ar')
  })

  test('advanced interface language sets scope ui only and flips the page to rtl', async () => {
    const { main, user, api } = await openSettings(createFakeApi(), { page: 'Language' })
    await user.click(main.getByText('Advanced: use a different language for explanations'))
    await user.selectOptions(main.getByRole('combobox', { name: 'Interface language' }), 'ar')

    expect(api.calls.setLocale).toEqual([{ locale: 'ar', scope: 'ui' }])
    expect(await screen.findByRole('heading', { level: 1, name: 'الإعدادات' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(main.getByRole('combobox', { name: 'لغة الشروح' })).toHaveValue('en')
  })

  test('time zone change calls updateSettings({timeZone})', async () => {
    const { main, user, api } = await openSettings()
    const select = main.getByRole('combobox', { name: 'Time zone' })
    expect(within(select).getAllByRole('option')[0]).toHaveValue('Europe/Istanbul')

    await user.selectOptions(select, 'Asia/Dubai')
    expect(api.calls.updateSettings).toEqual([{ timeZone: 'Asia/Dubai' }])
    expect(await main.findByText('Saved')).toHaveAttribute('role', 'status')
    expect(select).toHaveValue('Asia/Dubai')
  })

  test('Week starts on: follows the language by default; saves sat, then null to follow the language again', async () => {
    const { main, user, api } = await openSettings()
    const select = main.getByRole('combobox', { name: 'Week starts on' })
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Follow the language: Monday', 'Monday', 'Saturday', 'Sunday'])
    expect(select).toHaveValue('auto')

    await user.selectOptions(select, 'sat')
    expect(api.calls.updateSettings).toEqual([{ weekStart: 'sat' }])
    expect(await main.findByText('Saved')).toBeInTheDocument()
    expect(select).toHaveValue('sat')

    await user.selectOptions(select, 'auto')
    expect(api.calls.updateSettings).toEqual([{ weekStart: 'sat' }, { weekStart: null }])
    expect(select).toHaveValue('auto')
  })

  test('in Arabic, following the language means Saturday', async () => {
    const { main } = await openSettings(createFakeApi({}, { user: { ...arabicUser, weekStart: 'sat' } }), { navLabel: 'الإعدادات' })
    const select = main.getByRole('combobox', { name: 'يبدأ الأسبوع يوم' })
    expect(within(select).getAllByRole('option')[0]).toHaveTextContent('حسب اللغة: السبت')
  })

  test('failed time zone save keeps the old value and shows an error beside it', async () => {
    const api = createFakeApi({ updateSettings: () => Promise.reject(new Error('down')) })
    const { main, user } = await openSettings(api)
    const select = main.getByRole('combobox', { name: 'Time zone' })

    await user.selectOptions(select, 'Asia/Dubai')
    expect(await main.findByText('Couldn’t save this change. Try again.')).toBeInTheDocument()
    expect(select).toHaveValue('Europe/Istanbul')
  })

  test('retention slider bounds are 0.7 and 0.99 and saves 0.85', async () => {
    const { main, api } = await openSettings()
    const slider = main.getByRole('slider', { name: 'Recall target' })
    expect(slider).toHaveAttribute('min', '0.7')
    expect(slider).toHaveAttribute('max', '0.99')
    expect(slider).toHaveAttribute('step', '0.01')
    expect(slider).toHaveValue('0.9')

    fireEvent.change(slider, { target: { value: '0.85' } })
    expect(api.calls.updateSettings).toEqual([])
    fireEvent.pointerUp(slider)
    expect(api.calls.updateSettings).toEqual([{ desiredRetention: 0.85 }])

    fireEvent.pointerUp(slider)
    expect(api.calls.updateSettings).toHaveLength(1)
  })

  test('retention shown as 85% in en and ٪ sign placement correct in ar', async () => {
    const en = await openSettings()
    const enSlider = en.main.getByRole('slider', { name: 'Recall target' })
    fireEvent.change(enSlider, { target: { value: '0.85' } })
    expect(enSlider).toHaveAttribute('aria-valuetext', '85%')
    expect(en.main.getByText('85%')).toBeInTheDocument()
    en.unmount()

    const ar = await openSettings(createFakeApi({}, { user: arabicUser }), { navLabel: 'الإعدادات' })
    const arSlider = ar.main.getByRole('slider', { name: 'نسبة التذكّر المستهدفة' })
    fireEvent.change(arSlider, { target: { value: '0.85' } })
    const shown = arSlider.getAttribute('aria-valuetext') ?? ''
    expect(shown).toBe(new Intl.NumberFormat('ar-u-nu-latn', { style: 'percent' }).format(0.85))
    expect(shown).toMatch(/^85‎?[%٪]/)
    expect(shown).not.toMatch(/[٠-٩]/)
  })

  test('each control has a programmatic label', async () => {
    const { main, user } = await openSettings(createFakeApi(), { page: 'Language' })
    await user.click(main.getByText('Advanced: use a different language for explanations'))
    expect(main.getByRole('radiogroup', { name: 'Language' })).toBeInTheDocument()
    expect(main.getByRole('combobox', { name: 'Interface language' })).toBeInTheDocument()
    expect(main.getByRole('combobox', { name: 'Explanation language' })).toBeInTheDocument()
    expectLabelledControls(main)
    await user.click(main.getByRole('button', { name: 'General' }))

    expect(main.getByRole('combobox', { name: 'Time zone' })).toBeInTheDocument()
    expect(main.getByRole('slider', { name: 'Recall target' })).toBeInTheDocument()
    expectLabelledControls(main)
  })
})
