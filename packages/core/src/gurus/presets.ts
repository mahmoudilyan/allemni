import { z } from 'zod'
import seed from '../../seed/gurus.json' with { type: 'json' }
import { LOCALES, type Locale } from '../i18n/locales'
import { skillById, SKILL_IDS, type SkillId, type SkillKind } from './skills'

export const GURU_COLORS = ['a', 'b', 'c', 'd'] as const
export type GuruColor = (typeof GURU_COLORS)[number]

export const CORRECTION_STYLES = ['gentle', 'every', 'not_in_role_play'] as const
export type CorrectionStyle = (typeof CORRECTION_STYLES)[number]

export const GURU_SOURCE_KINDS = ['book', 'youtube_library', 'mcp'] as const
export type GuruSourceKind = (typeof GURU_SOURCE_KINDS)[number]

/** The preset Allemni puts on every plan without a Guru of its own. */
export const AHMET = 'ahmet'

/** The preset language teacher for every plan language; the default for a language plan Ahmet does not speak. */
export const LALE = 'lale'

/** Text a preset ships in every interface locale. English is what the prompt uses; the rest are for display. */
export type PresetText = Record<Locale, string>

export interface PresetGuru {
  /** Stable across versions: 'ahmet', 'deniz', … */
  id: string
  version: number
  name: string
  /** One letter, any script, shown on the Guru's tile. */
  face: string
  color: GuruColor
  role: PresetText
  blurb: PresetText
  personality: PresetText
  /** Language codes the Guru teaches in. */
  speaks: string[]
  explainsIn: Locale[]
  correction: CorrectionStyle
  skills: { id: SkillId; kind: SkillKind }[]
  sources: { kind: GuruSourceKind; title: string }[]
}

const Text = z.object(Object.fromEntries(LOCALES.map((l) => [l, z.string().trim().min(1)])) as Record<Locale, z.ZodString>).strict()

/** One letter of any script: what a Guru's tile shows. */
export const GURU_FACE = /^\p{L}$/u

/** A preset's skills: exactly one method skill, each skill once, each of the kind the catalogue gives it. */
export const PresetSkills = z
  .array(z.object({ id: z.enum(SKILL_IDS), kind: z.enum(['method', 'helper']) }).strict())
  .min(1)
  .max(6)
  .superRefine((skills, c) => {
    if (skills.filter((s) => s.kind === 'method').length !== 1) c.addIssue({ code: 'custom', message: 'Exactly one method skill' })
    if (new Set(skills.map((s) => s.id)).size !== skills.length) c.addIssue({ code: 'custom', message: 'A skill repeats' })
    for (const s of skills) {
      if (skillById(s.id)?.kind !== s.kind) c.addIssue({ code: 'custom', message: `${s.id} is not a ${s.kind} skill` })
    }
  })

export const PresetGuruSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  version: z.int().min(1),
  name: z.string().trim().min(1).max(40),
  face: z.string().regex(GURU_FACE),
  color: z.enum(GURU_COLORS),
  role: Text,
  blurb: Text,
  personality: Text,
  speaks: z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1).max(6),
  explainsIn: z.array(z.enum(LOCALES)).max(LOCALES.length),
  correction: z.enum(CORRECTION_STYLES),
  skills: PresetSkills,
  sources: z.array(z.object({ kind: z.enum(GURU_SOURCE_KINDS), title: z.string().trim().min(1).max(80) }).strict()),
}).strict()

export const PresetGurusSchema = z
  .array(PresetGuruSchema)
  .min(1)
  .refine((list) => new Set(list.map((g) => g.id)).size === list.length, { message: 'Preset ids repeat' })
  .refine((list) => list[0]?.id === AHMET, { message: 'Ahmet must come first' })

/** Parses a presets file; throws on anything that is not a valid list of presets. */
export function parsePresetGurus(data: unknown): readonly PresetGuru[] {
  return PresetGurusSchema.parse(data)
}

/** The presets this build of the app ships, in gallery order. Parsed at import, so a bad file fails loudly. */
export const PRESET_GURUS: readonly PresetGuru[] = parsePresetGurus(seed)
