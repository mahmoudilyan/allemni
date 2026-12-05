import { apiFromBridge, type AllemniApi } from '@allemni/contract'

export const api: AllemniApi = apiFromBridge(window.allemni)
