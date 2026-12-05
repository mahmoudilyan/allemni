import type { z } from 'zod'

export interface ToolDef {
  name: string
  description: string
  input: z.ZodRawShape
  run(input: unknown): Promise<string>
}
