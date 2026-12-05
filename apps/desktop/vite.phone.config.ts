import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const root = resolve(import.meta.dirname, 'src/phone')

// The phone web app: the same UI over HTTP, served by the phone server from out/phone.
export default defineConfig({
  root,
  base: '/',
  plugins: [react(), tailwindcss()],
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  build: {
    outDir: resolve(import.meta.dirname, 'out/phone'),
    emptyOutDir: true,
    rolldownOptions: {
      input: { index: resolve(root, 'index.html'), sw: resolve(root, 'sw.ts') },
      // The worker keeps a fixed name at the root so its scope is the whole app.
      output: { entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
})
