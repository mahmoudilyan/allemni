import { channel, METHODS, type Envelope, type AllemniApi } from '@allemni/contract'
import { FILE_EXTENSIONS } from './library/files'
import { dispatch } from './phone/dispatch'

export interface IpcMainLike {
  handle(channel: string, fn: (event: { senderFrame: { url: string } | null }, input: unknown) => Promise<unknown>): void
}

/** One channel per method. Every call is sender-checked, then dispatched (zod-parsed before the api runs). */
export function registerIpc(ipc: IpcMainLike, api: AllemniApi, isTrustedUrl: (url: string) => boolean): void {
  for (const method of METHODS) {
    ipc.handle(channel(method), async (event, input): Promise<Envelope<unknown>> => {
      const url = event.senderFrame?.url
      if (url === undefined || !isTrustedUrl(url)) return { ok: false, error: { code: 'internal', message: 'untrusted sender' } }
      return dispatch(api, method, input)
    })
  }
}

/** Electron's `dialog.showOpenDialog`, narrowed to what the library picker passes. */
export type OpenDialog = (opts: {
  properties: ('openFile' | 'multiSelections')[]
  filters: { name: string; extensions: string[] }[]
}) => Promise<{ canceled: boolean; filePaths: string[] }>

/** The dialog behind `addFiles`: main picks the paths, so the renderer never names a file on disk. `fake` answers without one. */
export function libraryFilePicker(show: OpenDialog, fake: string | null = null): () => Promise<string[]> {
  return async () => {
    if (fake) return [fake]
    const picked = await show({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Text, captions and PDF', extensions: [...FILE_EXTENSIONS] }],
    })
    return picked.canceled ? [] : picked.filePaths
  }
}

/** Development and e2e only: `ALLEMNI_FAKE_DIALOG=<path>` is picked in place of the open-file dialog. */
export function fakeDialogPath(isPackaged: boolean, env: NodeJS.ProcessEnv): string | null {
  return (!isPackaged && env['ALLEMNI_FAKE_DIALOG']) || null
}
