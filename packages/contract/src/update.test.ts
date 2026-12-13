import { describe, expect, test } from 'vitest'
import { DismissUpdateInput, INPUT_SCHEMAS, METHODS, OpenUpdateInput, PHONE_METHODS } from './index'

describe('update check', () => {
  test('the update methods are listed, with their schemas, and stay on the Mac', () => {
    for (const m of ['getUpdateStatus', 'openUpdate', 'dismissUpdate', 'installUpdate', 'restartToUpdate'] as const) {
      expect(METHODS).toContain(m)
      expect(PHONE_METHODS).not.toContain(m)
    }
    expect(INPUT_SCHEMAS.openUpdate).toBe(OpenUpdateInput)
    expect(INPUT_SCHEMAS.dismissUpdate).toBe(DismissUpdateInput)
  })

  test('openUpdate names a link kind, never a URL', () => {
    expect(OpenUpdateInput.safeParse({ link: 'download' }).success).toBe(true)
    expect(OpenUpdateInput.safeParse({ link: 'notes' }).success).toBe(true)
    expect(OpenUpdateInput.safeParse({ link: 'https://evil.example/x.dmg' }).success).toBe(false)
    expect(OpenUpdateInput.safeParse({ url: 'https://github.com/' }).success).toBe(false)
  })

  test('dismissUpdate takes a version', () => {
    expect(DismissUpdateInput.safeParse({ version: '1.2.0' }).success).toBe(true)
    expect(DismissUpdateInput.safeParse({ version: '1.2.0-beta.1' }).success).toBe(true)
    expect(DismissUpdateInput.safeParse({ version: 'v1.2.0' }).success).toBe(false)
    expect(DismissUpdateInput.safeParse({ version: '../1' }).success).toBe(false)
  })
})
