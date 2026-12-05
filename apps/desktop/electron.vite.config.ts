import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const bundledWorkspacePackages = ['@allemni/core', '@allemni/db', '@allemni/contract', '@allemni/ai']

/**
 * The dev server injects CSS as <style> tags, the React refresh preamble as an inline script and talks HMR over a
 * websocket; the shipped CSP (src/renderer/index.html) blocks all three. Loosen it for `dev` only; a build keeps it.
 */
function devCsp(): Plugin {
  return {
    name: 'allemni:dev-csp',
    apply: 'serve',
    transformIndexHtml: (html) =>
      html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws://localhost:*"),
  }
}

export default defineConfig({
  main: {
    build: {
      externalizeDeps: { exclude: bundledWorkspacePackages },
      // The embedding worker runs in its own utilityProcess, so it is a second entry next to index.js.
      rollupOptions: { input: { index: 'src/main/index.ts', 'embed-worker': 'src/main/embed/worker.ts' } },
    },
  },
  preload: {
    build: {
      // A sandboxed preload can require only electron, so the contract's zod must be bundled too.
      externalizeDeps: { exclude: [...bundledWorkspacePackages, 'zod'] },
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss(), devCsp()],
  },
})
