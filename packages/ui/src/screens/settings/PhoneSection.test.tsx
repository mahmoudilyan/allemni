import { screen, within } from '@testing-library/react'
import type { PhoneStatusDTO, TailscaleState, AllemniApi } from '@allemni/contract'
import { beforeAll, describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

// jsdom has no modal dialog; this stands in for the browser's showModal/close.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})

const URL = 'https://mac.tail1234.ts.net'
const PIXEL = '00000000-0000-4000-8000-0000000000d1'
const OFF: PhoneStatusDTO = { enabled: false, tailscale: 'ok', url: null, devices: [] }
const PIXEL_DEVICE = { id: PIXEL, name: 'Pixel', createdAt: '2026-11-10T09:00:00.000Z', lastSeenAt: '2026-11-12T08:55:00.000Z' }
const ON: PhoneStatusDTO = { enabled: true, tailscale: 'ok', url: URL, devices: [PIXEL_DEVICE] }

async function openPhone(status: PhoneStatusDTO, overrides: Partial<AllemniApi> = {}) {
  let phone = status
  const api = createFakeApi({
    getPhoneStatus: async () => phone,
    setPhoneAccess: async ({ enabled }) => (phone = enabled ? { ...ON, devices: phone.devices } : { ...phone, enabled: false, url: null }),
    revokeDevice: async ({ id }) => (phone = { ...phone, devices: phone.devices.filter((d) => d.id !== id) }),
    createPairingCode: async () => ({
      code: '482913',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      url: `${URL}/?pair=482913`,
      qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    }),
    ...overrides,
  })
  const rendered = renderApp({ api })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
  await rendered.user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Phone' }))
  const region = within(await screen.findByRole('region', { name: 'Phone' }))
  await region.findByRole('switch', { name: 'Use Allemni on your phone' })
  return { ...rendered, api, region, set: (next: Partial<PhoneStatusDTO>) => (phone = { ...phone, ...next }) }
}

describe('Phone settings', () => {
  test.each<[TailscaleState, string]>([
    ['not_installed', 'Tailscale isn’t installed on this Mac. Install Tailscale here and on your phone, then sign in to the same account on both.'],
    ['not_running', 'Tailscale isn’t running. Open Tailscale on this Mac and sign in.'],
    ['https_off', 'Tailscale HTTPS is off. In the Tailscale admin console, open DNS and turn on HTTPS Certificates.'],
    ['serve_failed', 'Tailscale couldn’t share Allemni. Quit and reopen Tailscale, then turn phone access on again.'],
  ])('tailscale %s shows its fix', async (tailscale, text) => {
    const { region } = await openPhone({ ...OFF, tailscale })
    expect(region.getByText(text)).toBeInTheDocument()
    expect(region.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  test('tailscale ok and access off shows no problem text', async () => {
    const { region } = await openPhone(OFF)
    expect(region.queryByText(/Tailscale (isn’t|HTTPS|couldn’t)/)).toBeNull()
    expect(region.queryByRole('button', { name: 'Pair a phone' })).toBeNull()
  })

  test('turning phone access on calls setPhoneAccess and shows the address', async () => {
    const { region, user, api } = await openPhone(OFF)
    const toggle = region.getByRole('switch', { name: 'Use Allemni on your phone' })
    expect(toggle).not.toBeChecked()

    await user.click(toggle)
    expect(api.calls.setPhoneAccess).toEqual([{ enabled: true }])
    expect(toggle).toBeChecked()
    expect(await region.findByText(URL)).toHaveAttribute('dir', 'ltr')
  })

  test('turning it on without Tailscale leaves it off and shows the fix', async () => {
    const { region, user } = await openPhone(OFF, {
      setPhoneAccess: async () => ({ ...OFF, tailscale: 'not_installed' }),
    })
    const toggle = region.getByRole('switch', { name: 'Use Allemni on your phone' })
    await user.click(toggle)
    expect(await region.findByText(/Tailscale isn’t installed/)).toBeInTheDocument()
    expect(toggle).not.toBeChecked()
  })

  test('a failed toggle says so', async () => {
    const { region, user } = await openPhone(OFF, { setPhoneAccess: () => Promise.reject(new Error('down')) })
    await user.click(region.getByRole('switch', { name: 'Use Allemni on your phone' }))
    expect(await region.findByText('Couldn’t change phone access. Try again.')).toHaveAttribute('role', 'alert')
  })

  test('Pair a phone shows the QR, the code and a countdown', async () => {
    const { region, user, api } = await openPhone(ON)
    await user.click(region.getByRole('button', { name: 'Pair a phone' }))

    expect(api.calls.createPairingCode).toHaveLength(1)
    const qr = await region.findByRole('img', { name: 'Scan with your phone’s camera to pair' })
    expect(qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
    expect(region.getByText('482913')).toHaveAttribute('dir', 'ltr')
    expect(region.getByText(/^Code expires in [45]:\d\d$/)).toBeInTheDocument()
  })

  test('an expired code says so and offers a new one', async () => {
    const { region, user, api } = await openPhone(ON, {
      createPairingCode: async () => ({ code: '482913', expiresAt: new Date(Date.now() - 1000).toISOString(), url: URL, qrSvg: '<svg/>' }),
    })
    await user.click(region.getByRole('button', { name: 'Pair a phone' }))
    expect(await region.findByText('This code has expired.')).toBeInTheDocument()
    expect(region.queryByText('482913')).toBeNull()

    await user.click(region.getByRole('button', { name: 'Make a new code' }))
    expect(api.calls.createPairingCode).toHaveLength(2)
  })

  test('a newly paired phone closes the pairing panel and is announced', async () => {
    const { region, user, set } = await openPhone({ ...ON, devices: [] })
    await user.click(region.getByRole('button', { name: 'Pair a phone' }))
    await region.findByText('482913')

    set({ devices: [{ ...PIXEL_DEVICE, name: 'iPhone' }] })
    await user.click(region.getByRole('button', { name: 'Check again' }))
    expect(await region.findByText('iPhone is paired.')).toHaveAttribute('role', 'status')
    expect(region.queryByText('482913')).toBeNull()
  })

  test('lists paired phones with last use', async () => {
    const { region } = await openPhone(ON)
    const list = region.getByRole('list', { name: 'Paired phones' })
    const item = within(list).getByRole('listitem')
    expect(within(item).getByText('Pixel')).toBeInTheDocument()
    expect(within(item).getByText(/^Last used /)).toBeInTheDocument()
  })

  test('Remove asks for confirmation before revokeDevice', async () => {
    const { region, user, api } = await openPhone(ON)
    await user.click(region.getByRole('button', { name: 'Remove Pixel' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'Remove Pixel?' }))
    expect(dialog.getByText(/signed out of Allemni/)).toBeInTheDocument()
    expect(api.calls.revokeDevice).toEqual([])

    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.calls.revokeDevice).toEqual([])

    await user.click(region.getByRole('button', { name: 'Remove Pixel' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove phone' }))
    expect(api.calls.revokeDevice).toEqual([{ id: PIXEL }])
    expect(await region.findByText('No phones paired yet.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('a failed remove keeps the dialog open with an error', async () => {
    const { region, user } = await openPhone(ON, { revokeDevice: () => Promise.reject(new Error('down')) })
    await user.click(region.getByRole('button', { name: 'Remove Pixel' }))
    const dialog = within(await screen.findByRole('dialog'))
    await user.click(dialog.getByRole('button', { name: 'Remove phone' }))
    expect(await dialog.findByText('Couldn’t remove this phone. Try again.')).toHaveAttribute('role', 'alert')
  })
})

describe('Settings on the phone', () => {
  async function openSettingsOnPhone(api = createFakeApi()) {
    const rendered = renderApp({ api, surface: 'phone' })
    const nav = await screen.findByRole('navigation')
    await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
    await rendered.user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Voice' }))
    await screen.findByRole('region', { name: 'Voice' })
    return rendered
  }

  test('has no Phone section', async () => {
    const { api } = await openSettingsOnPhone()
    expect(screen.queryByRole('region', { name: 'Phone' })).toBeNull()
    expect(api.calls.getPhoneStatus).toEqual([])
  })

  test('Voice keeps playback settings but points speech setup to the Mac', async () => {
    await openSettingsOnPhone(
      createFakeApi({
        getVoiceStatus: async () => ({ tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'model_missing', sttReady: false, download: null, autoplay: true, rate: 1 }),
      }),
    )
    const region = within(screen.getByRole('region', { name: 'Voice' }))
    await region.findByRole('heading', { name: 'Speech input' })
    expect(region.getAllByText('Set this up in Allemni on your Mac.')).toHaveLength(2)
    expect(region.queryByRole('button', { name: /Download speech model/ })).toBeNull()
    expect(region.queryByRole('list', { name: 'Install a voice' })).toBeNull()
  })
})
