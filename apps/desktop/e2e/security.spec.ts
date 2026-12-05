import { METHODS } from '@allemni/contract'
import { expect, test, type RendererWindow } from './fixtures'

test('renderer has no node', async ({ launchApp }) => {
  const { page } = await launchApp()
  expect(await page.evaluate(() => [typeof require, typeof process])).toEqual(['undefined', 'undefined'])
})

test('window.allemni keys equal METHODS plus the event subscription', async ({ launchApp }) => {
  const { page } = await launchApp()
  const keys = await page.evaluate(() => Object.keys((window as unknown as RendererWindow).allemni))
  expect(keys.toSorted()).toEqual([...METHODS, 'onEvent'].toSorted())
})

test('window.open returns null', async ({ launchApp }) => {
  const { page } = await launchApp()
  expect(await page.evaluate(() => window.open('https://example.com') === null)).toBe(true)
})

test("fetch('https://example.com') rejects", async ({ launchApp }) => {
  const { page } = await launchApp()
  const outcome = await page.evaluate(() =>
    fetch('https://example.com').then(
      () => 'resolved',
      () => 'rejected',
    ),
  )
  expect(outcome).toBe('rejected')
})

test('invalid IPC input returns invalid_input', async ({ launchApp }) => {
  const { page } = await launchApp()
  const result = await page.evaluate(() => (window as unknown as RendererWindow).allemni.updateSettings({ desiredRetention: 0.5 }))
  expect(result).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
})
