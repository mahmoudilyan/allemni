import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'

const screens = { today: () => <h1>Today</h1> }

async function sidebar() {
  return within(await screen.findByRole('navigation', { name: 'Main' }))
}

describe('update notice', () => {
  test('a newer release shows a quiet notice: Download and What’s new go through main', async () => {
    const api = createFakeApi({}, { update: '1.2.0' })
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    const notice = within(await nav.findByRole('region', { name: 'New version' }))
    expect(notice.getByText(/is ready/)).toHaveTextContent('Allemni 1.2.0 is ready')

    await user.click(notice.getByRole('button', { name: 'Download' }))
    await user.click(notice.getByRole('button', { name: 'What’s new' }))
    expect(api.calls.openUpdate).toEqual([{ link: 'download' }, { link: 'notes' }])
  })

  test('dismissing hides it and remembers the version', async () => {
    const api = createFakeApi({}, { update: '1.2.0' })
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    await nav.findByRole('region', { name: 'New version' })
    await user.click(nav.getByRole('button', { name: 'Hide until the next version' }))
    expect(nav.queryByRole('region', { name: 'New version' })).not.toBeInTheDocument()
    expect(api.calls.dismissUpdate).toEqual([{ version: '1.2.0' }])
  })

  test('nothing shows without a newer release', async () => {
    const api = createFakeApi()
    renderApp({ api, screens })
    const nav = await sidebar()
    await waitFor(() => expect(api.calls.getUpdateStatus.length).toBeGreaterThan(0))
    expect(nav.queryByRole('region', { name: 'New version' })).not.toBeInTheDocument()
  })

  test('main’s update.status event shows it without a refetch', async () => {
    const api = createFakeApi()
    renderApp({ api, screens })
    const nav = await sidebar()
    await waitFor(() => expect(api.calls.getUpdateStatus.length).toBeGreaterThan(0))
    api.emit({ type: 'update.status', status: { available: true, version: '2.0.0', install: { state: 'manual' } } })
    expect(await nav.findByRole('region', { name: 'New version' })).toHaveTextContent('Allemni 2.0.0 is ready')
  })

  test('a failed open says so', async () => {
    const api = createFakeApi(
      {
        async openUpdate() {
          throw new Error('blocked')
        },
      },
      { update: '1.2.0' },
    )
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    await user.click(await nav.findByRole('button', { name: 'Download' }))
    expect(await nav.findByRole('alert')).toHaveTextContent('Couldn’t open the page. Try again.')
  })

  test('when the app can replace itself, Update downloads in the background and shows progress', async () => {
    const api = createFakeApi({}, { update: '1.2.0', updateInstall: { state: 'idle' } })
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    const notice = within(await nav.findByRole('region', { name: 'New version' }))
    expect(notice.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument()
    await user.click(notice.getByRole('button', { name: 'Update' }))
    expect(api.calls.installUpdate).toEqual([undefined])
    expect(await notice.findByRole('progressbar', { name: 'Downloading the update' })).toBeInTheDocument()
    expect(notice.getByRole('button', { name: 'Update' })).toBeDisabled()

    api.emit({ type: 'update.status', status: { available: true, version: '1.2.0', install: { state: 'downloading', progress: 0.42 } } })
    await waitFor(() => expect(notice.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42'))
  })

  test('a downloaded update restarts into the new version', async () => {
    const api = createFakeApi({}, { update: '1.2.0', updateInstall: { state: 'ready' } })
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    await user.click(await nav.findByRole('button', { name: 'Restart to update' }))
    expect(api.calls.restartToUpdate).toEqual([undefined])
  })

  test('a failed update offers the DMG instead', async () => {
    const api = createFakeApi({}, { update: '1.2.0', updateInstall: { state: 'failed' } })
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    const notice = within(await nav.findByRole('region', { name: 'New version' }))
    expect(notice.getByText('Couldn’t update here. Download it instead.')).toBeInTheDocument()
    await user.click(notice.getByRole('button', { name: 'Download' }))
    expect(api.calls.openUpdate).toEqual([{ link: 'download' }])
  })

  test('in Arabic the version stays left to right', async () => {
    const api = createFakeApi({}, { update: '1.2.0' })
    const { user } = renderApp({ api, screens })
    const nav = await sidebar()
    await user.click(nav.getByRole('radio', { name: 'العربية' }))
    const notice = await nav.findByRole('region', { name: 'إصدار جديد' })
    expect(notice).toHaveTextContent('الإصدار 1.2.0 من علّمني جاهز')
    expect(notice.querySelector('bdi')).toHaveAttribute('dir', 'ltr')
  })

  test('the phone never shows it nor asks for it', async () => {
    const api = createFakeApi({}, { update: '1.2.0' })
    renderApp({ api, screens, surface: 'phone' })
    await screen.findByRole('heading', { name: 'Today' })
    expect(screen.queryByRole('region', { name: 'New version' })).not.toBeInTheDocument()
    expect(api.calls.getUpdateStatus).toEqual([])
  })
})
