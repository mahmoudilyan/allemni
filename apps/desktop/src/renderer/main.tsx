import '@allemni/ui/styles.css'
import { App } from '@allemni/ui'
import { createRoot } from 'react-dom/client'
import { api } from './api'

if (navigator.userAgent.includes('Macintosh')) document.documentElement.dataset.titlebar = 'inset'

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')
createRoot(root).render(<App api={api} />)
