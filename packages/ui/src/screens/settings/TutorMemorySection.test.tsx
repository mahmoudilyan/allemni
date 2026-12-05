import { screen, within } from '@testing-library/react'
import { ApiError, type NoteDTO, type AllemniApi } from '@allemni/contract'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const NOTE: NoteDTO = {
  id: '00000000-0000-4000-8000-0000000000a1',
  text: 'Often mixes up the dative and locative endings',
  source: 'talk',
  createdAt: '2026-11-10T09:00:00.000Z',
}

async function openTutorMemory(overrides: Partial<AllemniApi> = {}) {
  const api = createFakeApi({ listNotes: async () => [NOTE], ...overrides })
  const rendered = renderApp({ api })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: 'Settings' }))
  await rendered.user.click(await within(screen.getByRole('main')).findByRole('button', { name: 'About me' }))
  const region = within(await screen.findByRole('region', { name: 'About me' }))
  return { ...rendered, api, region }
}

describe('About me (tutorMemory)', () => {
  test('an over-long note shows an error and does not call the API', async () => {
    const { region, user, api } = await openTutorMemory()
    await user.click(await region.findByRole('button', { name: 'Edit' }))
    const field = region.getByRole('textbox', { name: 'Note' })
    await user.clear(field)
    await user.click(field)
    await user.paste('a'.repeat(241))
    await user.click(region.getByRole('button', { name: 'Save note' }))

    expect(api.calls.updateNote).toEqual([])
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription(/240 characters or fewer/)
  })

  test('saving an edit calls updateNote and shows the new text', async () => {
    const { region, user, api } = await openTutorMemory()
    await user.click(await region.findByRole('button', { name: 'Edit' }))
    const field = region.getByRole('textbox', { name: 'Note' })
    await user.clear(field)
    await user.type(field, 'Usually drops the question particle')
    await user.click(region.getByRole('button', { name: 'Save note' }))

    expect(api.calls.updateNote).toEqual([{ id: NOTE.id, text: 'Usually drops the question particle' }])
    expect(await region.findByText('Usually drops the question particle')).toBeInTheDocument()
  })

  test('a note the tutor rules reject shows the absolute-claim error inline', async () => {
    const { region, user } = await openTutorMemory({
      updateNote: () => Promise.reject(new ApiError('invalid_input', 'Invalid input', ['absolute_claim'])),
    })
    await user.click(await region.findByRole('button', { name: 'Edit' }))
    const field = region.getByRole('textbox', { name: 'Note' })
    await user.clear(field)
    await user.type(field, 'Has fully mastered vowel harmony')
    await user.click(region.getByRole('button', { name: 'Save note' }))

    expect(await region.findByText(/rather than an absolute/)).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveValue('Has fully mastered vowel harmony')
  })

  test('Remove archives the note', async () => {
    let notes = [NOTE]
    const { region, user, api } = await openTutorMemory({
      listNotes: async () => notes,
      archiveNote: async () => {
        notes = []
        return { archived: true }
      },
    })
    await user.click(await region.findByRole('button', { name: 'Remove' }))

    expect(api.calls.archiveNote).toEqual([{ id: NOTE.id }])
    expect(await region.findByText(/No notes yet/)).toBeInTheDocument()
  })

  test('"What your Gurus see" renders the exact preview string', async () => {
    const preview = '<learner_profile>\n  notes:\n  - Often mixes up the dative\n</learner_profile>\nلا تغيّر اللغة'
    const { region, user } = await openTutorMemory({ getTutorContextPreview: async () => preview })
    await user.click(region.getByText('What your Gurus see'))

    const block = await region.findByTestId('tutor-context-preview')
    await within(block).findByText(/learner_profile/)
    expect(block.textContent).toBe(preview)
    expect(block).toHaveAttribute('dir', 'auto')
  })
})
