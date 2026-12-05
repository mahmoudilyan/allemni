import { describe, expect, test } from 'vitest'
import { INPUT_SCHEMAS, METHODS, PHONE_METHODS } from './index'

describe('plan setup methods', () => {
  test('both take no input; the phone may read the setup but not retry it', () => {
    expect(METHODS).toContain('getPlanSetup')
    expect(METHODS).toContain('retryPlanSetup')
    expect(INPUT_SCHEMAS.getPlanSetup.safeParse(undefined).success).toBe(true)
    expect(INPUT_SCHEMAS.retryPlanSetup.safeParse(undefined).success).toBe(true)
    expect(PHONE_METHODS).toContain('getPlanSetup')
    expect(PHONE_METHODS).not.toContain('retryPlanSetup')
  })
})
