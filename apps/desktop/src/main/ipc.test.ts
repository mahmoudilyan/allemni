import { ApiError, METHODS, type Envelope, type AllemniApi } from '@allemni/contract'
import { describe, expect, it, vi } from 'vitest'
import { fakeDialogPath, libraryFilePicker, registerIpc, type IpcMainLike } from './ipc'

type Handler = Parameters<IpcMainLike['handle']>[1]

const TRUSTED = 'file:///app/out/renderer/index.html'
const isTrustedUrl = (url: string) => url === TRUSTED

function setup(overrides: Partial<AllemniApi> = {}) {
  const handlers = new Map<string, Handler>()
  const ipc: IpcMainLike = { handle: (channel, fn) => void handlers.set(channel, fn) }
  const api = Object.fromEntries(METHODS.map((m) => [m, vi.fn(async () => ({ called: m }))])) as unknown as AllemniApi
  Object.assign(api, overrides)
  registerIpc(ipc, api, isTrustedUrl)
  const call = async (method: string, input?: unknown, url = TRUSTED): Promise<Envelope<unknown>> => {
    const handler = handlers.get(`allemni:${method}`)
    if (!handler) throw new Error(`no handler for ${method}`)
    return (await handler({ senderFrame: { url } }, input)) as Envelope<unknown>
  }
  return { handlers, api, call }
}

describe('registerIpc', () => {
  it('registers one handler per METHODS entry on allemni:<method>', () => {
    const { handlers } = setup()
    expect([...handlers.keys()].sort()).toEqual(METHODS.map((m) => `allemni:${m}`).sort())
  })

  it('invalid input returns invalid_input with issue paths and does not call api', async () => {
    const { api, call } = setup()
    const cases: [keyof AllemniApi, unknown, string][] = [
      ['updateSettings', { desiredRetention: 0.5 }, 'desiredRetention'],
      [
        'submitReview',
        {
          submissionId: 'x',
          cardId: '7d1c3a3e-5b7a-4f1e-9a51-2b0c6f3e1a10',
          outcome: { correct: true, hintsUsed: 0, attempts: 1 },
        },
        'submissionId',
      ],
      ['setLocale', { locale: 'fr' }, 'locale'],
      ['updateSettings', { timeZone: 'Mars/Base' }, 'timeZone'],
      [
        'completeOnboarding',
        { displayName: 'Test', locale: 'fr', timeZone: 'UTC', targetLevel: 'A2', deadline: null, minutesPerDay: 20 },
        'locale',
      ],
      ['completeNewNode', { nodeId: 'Tr.A1.x' }, 'nodeId'],
    ]
    for (const [method, input, path] of cases) {
      const result = await call(method, input)
      expect(result.ok).toBe(false)
      if (result.ok) continue
      expect(result.error.code).toBe('invalid_input')
      expect(result.error.issues).toContain(path)
      expect(api[method]).not.toHaveBeenCalled()
    }
  })

  it('untrusted sender url (https://evil.example) is rejected and api not called', async () => {
    const { api, call } = setup()
    const result = await call('getAppState', undefined, 'https://evil.example')
    expect(result).toEqual({ ok: false, error: { code: 'internal', message: 'untrusted sender' } })
    expect(api.getAppState).not.toHaveBeenCalled()
  })

  it('rejects a sender with no frame', async () => {
    const { handlers, api } = setup()
    const result = await handlers.get('allemni:getAppState')?.({ senderFrame: null }, undefined)
    expect(result).toEqual({ ok: false, error: { code: 'internal', message: 'untrusted sender' } })
    expect(api.getAppState).not.toHaveBeenCalled()
  })

  it('valid input reaches the api parsed and returns ok', async () => {
    const setLocale = vi.fn(async () => ({}) as Awaited<ReturnType<AllemniApi['setLocale']>>)
    const { call } = setup({ setLocale })
    const result = await call('setLocale', { locale: 'ar' })
    expect(result).toEqual({ ok: true, data: {} })
    expect(setLocale).toHaveBeenCalledWith({ locale: 'ar', scope: 'both' })
  })

  it('ApiError not_found passes its code through', async () => {
    const { call } = setup({
      completeNewNode: async () => {
        throw new ApiError('not_found', 'node tr.a1.x.y not found')
      },
    })
    const result = await call('completeNewNode', { nodeId: 'tr.a1.pronunciation.unknown-node' })
    expect(result).toEqual({ ok: false, error: { code: 'not_found', message: 'node tr.a1.x.y not found' } })
  })

  it('unexpected Error becomes internal without leaking the message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { call } = setup({
      getProgress: async () => {
        throw new Error('secret: /Users/me/pglite exploded')
      },
    })
    const result = await call('getProgress')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('internal')
      expect(result.error.message).not.toContain('secret')
    }
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

describe('libraryFilePicker', () => {
  it('offers only the formats the library reads, several at once', async () => {
    const show = vi.fn(async () => ({ canceled: false, filePaths: ['/Users/me/notes.md', '/Users/me/ders.pdf'] }))
    expect(await libraryFilePicker(show)()).toEqual(['/Users/me/notes.md', '/Users/me/ders.pdf'])
    expect(show).toHaveBeenCalledWith({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Text, captions and PDF', extensions: ['txt', 'md', 'srt', 'vtt', 'pdf'] }],
    })
  })

  it('adds nothing when the learner cancels', async () => {
    expect(await libraryFilePicker(async () => ({ canceled: true, filePaths: ['/ignored'] }))()).toEqual([])
  })

  it('a fake path stands in for the dialog, which never opens', async () => {
    const show = vi.fn(async () => ({ canceled: true, filePaths: [] }))
    expect(await libraryFilePicker(show, '/tmp/e2e/notes.md')()).toEqual(['/tmp/e2e/notes.md'])
    expect(show).not.toHaveBeenCalled()
  })
})

describe('fakeDialogPath', () => {
  it('a dev build answers the file dialog with ALLEMNI_FAKE_DIALOG', () => {
    expect(fakeDialogPath(false, { ALLEMNI_FAKE_DIALOG: '/tmp/e2e/notes.md' })).toBe('/tmp/e2e/notes.md')
    expect(fakeDialogPath(false, {})).toBeNull()
  })

  it('a packaged app always shows the dialog', () => {
    expect(fakeDialogPath(true, { ALLEMNI_FAKE_DIALOG: '/tmp/e2e/notes.md' })).toBeNull()
  })
})
