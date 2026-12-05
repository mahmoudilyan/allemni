import { expect, test } from 'vitest'
import { CONTRACT_VERSION } from './index'

test('exports CONTRACT_VERSION', () => {
  expect(CONTRACT_VERSION).toBe(1)
})
