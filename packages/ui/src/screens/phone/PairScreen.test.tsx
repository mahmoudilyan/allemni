import { screen } from '@testing-library/react'
import { ApiError } from '@allemni/contract'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// getAppState answers 401 until the server accepts a pairing code.
function unpairedApi() {
  const base = createFakeApi()
  let paired = false
  const api = createFakeApi({
    getAppState: () => (paired ? base.getAppState() : Promise.reject(new ApiError('unauthorized', 'not paired'))),
  })
  return { api, pair: () => (paired = true) }
}

function stubFetch(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => answer())
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function openPairScreen(api = unpairedApi().api) {
  const rendered = renderApp({ api, surface: 'phone' })
  await screen.findByRole('heading', { level: 1, name: 'Pair this phone' })
  return rendered
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('PairScreen', () => {
  test('an unpaired phone sees the pairing screen, not an error', async () => {
    await openPairScreen()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.queryByText('Couldn’t load your data')).not.toBeInTheDocument()
  })

  test('the code comes from ?pair= and the device name from the user agent', async () => {
    window.history.replaceState(null, '', '/?pair=123456')
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_UA)
    await openPairScreen()

    const code = screen.getByLabelText('Pairing code')
    expect(code).toHaveValue('123456')
    expect(code).toHaveAttribute('inputmode', 'numeric')
    expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    expect(screen.getByLabelText('Device name')).toHaveValue('iPhone')
  })

  test('posts the code and name, then opens the app', async () => {
    const { api, pair } = unpairedApi()
    const fetch = stubFetch(() => {
      pair()
      return reply(200, { ok: true, data: null })
    })
    const { user } = await openPairScreen(api)

    await user.type(screen.getByLabelText('Pairing code'), '482913')
    await user.clear(screen.getByLabelText('Device name'))
    await user.type(screen.getByLabelText('Device name'), 'Kitchen phone')
    await user.click(screen.getByRole('button', { name: 'Pair' }))

    expect(await screen.findByRole('navigation')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/pair')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('same-origin')
    expect(new Headers(init.headers).get('X-Allemni')).toBe('1')
    expect(JSON.parse(String(init.body))).toEqual({ code: '482913', name: 'Kitchen phone' })
  })

  test.each([
    [400, { ok: false, error: 'invalid' }, 'That code didn’t work. Check the code on your Mac and try again.'],
    [400, { ok: false, error: 'expired' }, 'That code has expired. Create a new one on your Mac.'],
    [429, { ok: false, error: 'locked' }, 'Too many wrong tries. Create a new code on your Mac.'],
  ])('a %i %j reply shows its own message', async (status, body, message) => {
    stubFetch(() => reply(status, body))
    const { user } = await openPairScreen()

    await user.type(screen.getByLabelText('Pairing code'), '111111')
    await user.click(screen.getByRole('button', { name: 'Pair' }))

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByLabelText('Pairing code')).toHaveAttribute('aria-invalid', 'true')
  })

  test('an unreachable Mac says so', async () => {
    stubFetch(() => Promise.reject(new TypeError('Load failed')))
    const { user } = await openPairScreen()

    await user.type(screen.getByLabelText('Pairing code'), '111111')
    await user.click(screen.getByRole('button', { name: 'Pair' }))

    expect(await screen.findByText(/^Couldn’t reach your Mac\./)).toHaveAttribute('role', 'alert')
  })

  test('a code that is not 6 digits is never sent', async () => {
    const fetch = stubFetch(() => reply(200, { ok: true, data: null }))
    const { user } = await openPairScreen()

    await user.type(screen.getByLabelText('Pairing code'), '12a45')
    await user.click(screen.getByRole('button', { name: 'Pair' }))

    expect(fetch).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Pairing code')).toHaveAccessibleDescription(/6-digit code/)
  })
})
