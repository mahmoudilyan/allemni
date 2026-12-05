import '@allemni/ui/styles.css'
import { apiFromHttp } from '@allemni/contract'
import { App } from '@allemni/ui'
import { createRoot } from 'react-dom/client'

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')

const api = apiFromHttp({ baseUrl: location.origin, fetch: window.fetch.bind(window), EventSource })
createRoot(root).render(<App api={api} surface="phone" />)

// The worker only makes the shell open offline; without it the app still works online.
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
