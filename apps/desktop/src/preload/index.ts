import { channel, EVENT_CHANNEL, METHODS, type AppEvent, type AllemniBridge } from '@allemni/contract'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

const methods = Object.fromEntries(
  METHODS.map((m) => [m, (input?: unknown) => ipcRenderer.invoke(channel(m), input)]),
)

const bridge = {
  ...methods,
  onEvent(listener: (event: AppEvent) => void) {
    const handler = (_e: IpcRendererEvent, event: AppEvent) => listener(event)
    ipcRenderer.on(EVENT_CHANNEL, handler)
    return () => {
      ipcRenderer.removeListener(EVENT_CHANNEL, handler)
    }
  },
} as unknown as AllemniBridge

contextBridge.exposeInMainWorld('allemni', bridge)
