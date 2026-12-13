import { screen, within } from '@testing-library/react'
import { ApiError, AVATAR_FACES, type AvatarSettingsDTO, DEFAULT_AVATAR_FACE } from '@allemni/contract'
import { describe, expect, test, vi } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const OFF: AvatarSettingsDTO = { keySaved: false, enabled: false, faceId: DEFAULT_AVATAR_FACE }

function openAvatar(start: AvatarSettingsDTO = OFF, saveKey?: (key: string) => Promise<AvatarSettingsDTO>) {
  let settings = start
  const spies = {
    saveSimliKey: vi.fn(async ({ key }: { key: string }) => (settings = saveKey ? await saveKey(key) : { ...settings, keySaved: true, enabled: true })),
    setAvatarSettings: vi.fn(async (i: { enabled?: boolean; faceId?: (typeof AVATAR_FACES)[number]['id'] }) => (settings = { ...settings, ...i })),
    clearSimliKey: vi.fn(async () => (settings = OFF)),
  }
  const api = createFakeApi({ getAvatarSettings: async () => settings, ...spies })
  const rendered = renderApp({ api })
  return {
    ...rendered,
    api: spies,
    async section() {
      const nav = await screen.findByRole('navigation')
      await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
      await rendered.user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Voice' }))
      const region = within(await screen.findByRole('region', { name: 'Voice' }))
      await region.findByRole('heading', { name: 'Video Guru' })
      return region
    },
  }
}

describe('Settings → Voice → Video Guru', () => {
  test('without a key it asks for one and links to Simli', async () => {
    const { section } = openAvatar()
    const region = await section()
    expect(region.getByLabelText('Simli API key')).toHaveAttribute('type', 'password')
    expect(region.getByRole('link', { name: 'Get a key from Simli' })).toHaveAttribute('href', 'https://app.simli.com')
  })

  test('saving a key turns the Video Guru on and shows the face choice', async () => {
    const { section, user, api } = openAvatar()
    const region = await section()
    await user.type(region.getByLabelText('Simli API key'), 'simli_key_0123')
    await user.click(region.getByRole('button', { name: 'Save Simli key' }))
    expect(api.saveSimliKey).toHaveBeenCalledWith({ key: 'simli_key_0123' })
    expect(await region.findByRole('switch', { name: 'Show the Video Guru' })).toBeChecked()
    expect(region.getByRole('combobox', { name: 'Face' })).toHaveValue(DEFAULT_AVATAR_FACE)
  })

  test('a refused key says so and keeps the field', async () => {
    const { section, user } = openAvatar(OFF, async () => {
      throw new ApiError('invalid_input', 'bad_key')
    })
    const region = await section()
    await user.type(region.getByLabelText('Simli API key'), 'simli_bad_0123')
    await user.click(region.getByRole('button', { name: 'Save Simli key' }))
    expect(await region.findByText('Simli did not accept this key.')).toBeInTheDocument()
    expect(region.getByLabelText('Simli API key')).toHaveValue('simli_bad_0123')
  })

  test('the switch, the face and Remove key save at once', async () => {
    const { section, user, api } = openAvatar({ keySaved: true, enabled: true, faceId: DEFAULT_AVATAR_FACE })
    const region = await section()
    await user.click(region.getByRole('switch', { name: 'Show the Video Guru' }))
    expect(api.setAvatarSettings).toHaveBeenCalledWith({ enabled: false })
    await user.selectOptions(region.getByRole('combobox', { name: 'Face' }), 'Mei')
    expect(api.setAvatarSettings).toHaveBeenCalledWith({ faceId: AVATAR_FACES[2].id })
    await user.click(region.getByRole('button', { name: 'Remove key' }))
    expect(await region.findByLabelText('Simli API key')).toBeInTheDocument()
  })
})
