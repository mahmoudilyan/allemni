import { defineConfig } from '@playwright/test'

// Run through `pnpm shots`, which builds first and writes the contact sheet after.
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'shots.spec.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 15 * 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: 'list',
  // A control that never shows makes that one shot a skip, not a 15-minute hang.
  use: { actionTimeout: 10_000, navigationTimeout: 30_000 },
})
