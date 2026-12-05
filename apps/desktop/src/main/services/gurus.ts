import { ApiError, canTeach, type GuruDTO, type GuruRefDTO, type GuruVoiceDTO, type GuruVoiceInput, type TaughtPlan, type TeachingGuru, type AllemniApi } from '@allemni/contract'
import { cleanText, GURU_CAP, guruPersona, type GuruPersonaInput } from '@allemni/ai'
import { AHMET, type Locale, PRESET_GURUS, type PresetGuru, skillById } from '@allemni/core'
import {
  backfillGoalGurus, type Db, deleteGuruRow, findPreset, getFirstUser, getGuru, type GoalRow, type GuruPatch, type GuruSkillInput, type GuruWithSkills,
  insertGuru, listGoals, listGurus, moveGoals, setGoalGuru, updateGuruRow, type UserRow,
} from '@allemni/db'
import { z } from 'zod'
import type { ServiceContext } from './context'
import { listPlans } from './plans'
import { toLocale } from './practice'
import { requireUser } from './user'

type GurusApi = Pick<AllemniApi, 'listGurus' | 'getGuru' | 'createGuru' | 'updateGuru' | 'copyGuru' | 'deleteGuru' | 'setPlanGuru' | 'greetGuru'>

/** How many Gurus of their own a learner may have; presets and copies of them count only when copied. */
export const MAX_OWN_GURUS = 50

/** The greeting the Meet step shows without AI, by the Guru's first language; English for any other. */
const GREETINGS = {
  tr: (name: string) => `Merhaba! Ben ${name}. Hazırsan başlayalım.`,
  en: (name: string) => `Hi, I'm ${name}. Ready when you are.`,
  ar: (name: string) => `مرحبًا، أنا ${name}. لنبدأ متى شئت.`,
}
const greetingIn = (lang: string): ((name: string) => string) =>
  (GREETINGS as Record<string, ((name: string) => string) | undefined>)[lang] ?? GREETINGS.en

const GreetingSchema = z.object({ text: z.string().trim().min(1).max(200) })

const languageName = new Intl.DisplayNames(['en'], { type: 'language' })

function cappedName(name: string): string {
  const chars = [...cleanText(name)]
  return chars.length <= GURU_CAP.name ? chars.join('') : `${chars.slice(0, GURU_CAP.name - 1).join('')}…`
}

const PRESET_ORDER = (presets: readonly PresetGuru[]) => presets.map((p) => p.id)

/** A preset's character as stored: the English text, which is what the prompt reads. */
function presetFields(p: PresetGuru) {
  return {
    presetVersion: p.version, name: p.name, face: p.face, color: p.color,
    role: p.role.en, blurb: p.blurb.en, personality: p.personality.en,
    speaks: p.speaks, explainsIn: p.explainsIn, correctionStyle: p.correction,
  }
}

const presetSkills = (p: PresetGuru): GuruSkillInput[] => p.skills.map((s) => ({ skillId: s.id, kind: s.kind }))

/**
 * Puts the shipped presets in the database and returns their row ids by preset id. Safe on every launch:
 * a missing preset is added, one whose stored version is older gets the new character and skills (never the voice,
 * never a copy, never a plan's Guru), and every plan with no Guru gets Ahmet.
 */
export async function ensurePresetGurus(db: Db, presets: readonly PresetGuru[] = PRESET_GURUS): Promise<Record<string, string>> {
  const ids: Record<string, string> = {}
  for (const p of presets) {
    const stored = await findPreset(db, p.id)
    if (!stored) {
      ids[p.id] = (await insertGuru(db, { userId: null, origin: 'preset', presetId: p.id, ...presetFields(p) }, presetSkills(p))).id
      continue
    }
    ids[p.id] = stored.id
    if ((stored.presetVersion ?? 0) < p.version) await updateGuruRow(db, null, stored.id, presetFields(p), presetSkills(p))
  }
  const ahmet = ids[AHMET]
  if (!ahmet) throw new Error('The presets must include Ahmet')
  await backfillGoalGurus(db, ahmet)
  return ids
}

async function ahmetRow(ctx: Pick<ServiceContext, 'db'>): Promise<GuruWithSkills> {
  const row = await findPreset(ctx.db, AHMET)
  if (!row) throw new ApiError('internal', 'Ahmet is missing')
  return row
}

/** The plan's Guru; Ahmet when it has none, or when its Guru is gone. */
export async function resolveGuru(ctx: Pick<ServiceContext, 'db'>, goal: Pick<GoalRow, 'guruId'> | null): Promise<GuruWithSkills> {
  if (goal?.guruId) {
    const user = await getFirstUser(ctx.db)
    const row = user ? await getGuru(ctx.db, user.id, goal.guruId) : null
    if (row) return row
  }
  return ahmetRow(ctx)
}

/** The Guru's character in English, as the prompt reads it: presets store their `en` text, the learner's own as typed. */
export function personaOf(row: GuruWithSkills): GuruPersonaInput {
  return {
    name: row.name, role: row.role, personality: row.personality, speaks: row.speaks, explainsIn: row.explainsIn,
    correction: row.correctionStyle, skills: row.skills.flatMap((s) => skillById(s.skillId)?.name.en ?? []),
  }
}

/** The shipped preset a preset or a copy comes from; a learner's own Guru has none. */
function presetOf(row: GuruWithSkills, presets: readonly PresetGuru[]): PresetGuru | undefined {
  return row.origin === 'user' ? undefined : presets.find((p) => p.id === row.presetId)
}

/** A preset's text in the interface language, when the shipped file is the version stored; otherwise the stored English. */
function presetText(row: GuruWithSkills, locale: Locale, presets: readonly PresetGuru[], field: 'role' | 'blurb' | 'personality'): string {
  const p = row.origin === 'preset' ? presetOf(row, presets) : undefined
  return p && p.version === row.presetVersion ? p[field][locale] : row[field]
}

export function toGuruRef(row: GuruWithSkills, locale: Locale, presets: readonly PresetGuru[] = PRESET_GURUS): GuruRefDTO {
  return { id: row.id, name: row.name, face: row.face, color: row.color, role: presetText(row, locale, presets, 'role') }
}

function toVoiceDTO(row: Pick<GuruWithSkills, 'voiceProvider' | 'voiceId'>): GuruVoiceDTO {
  if (row.voiceProvider === 'mac') return { provider: 'mac' }
  if (row.voiceProvider === 'elevenlabs' && row.voiceId) return { provider: 'elevenlabs', voiceId: row.voiceId }
  if (row.voiceProvider === 'google' && row.voiceId) return { provider: 'google', voiceName: row.voiceId }
  return null
}

function voiceFields(voice: GuruVoiceInput): Pick<GuruPatch, 'voiceProvider' | 'voiceId'> {
  if (voice === null) return { voiceProvider: null, voiceId: null }
  if (voice.provider === 'mac') return { voiceProvider: 'mac', voiceId: null }
  if (voice.provider === 'elevenlabs') return { voiceProvider: 'elevenlabs', voiceId: voice.voiceId }
  return { voiceProvider: 'google', voiceId: voice.voiceName }
}

const asLocales = (list: string[]): Locale[] => list.flatMap((l) => (l === 'en' || l === 'ar' ? [l] : []))

export function toGuruDTO(
  row: GuruWithSkills, locale: Locale, plans: GuruDTO['plans'], presets: readonly PresetGuru[] = PRESET_GURUS,
): GuruDTO {
  const preset = presetOf(row, presets)
  return {
    ...toGuruRef(row, locale, presets),
    origin: row.origin,
    copyOf: row.origin === 'copy' ? (preset?.name ?? row.name) : null,
    blurb: presetText(row, locale, presets, 'blurb'),
    personality: presetText(row, locale, presets, 'personality'),
    speaks: row.speaks,
    explainsIn: asLocales(row.explainsIn),
    correction: row.correctionStyle,
    skills: row.skills.flatMap((s) => {
      const def = skillById(s.skillId)
      return def ? [{ id: def.id, kind: s.kind, name: def.name[locale], line: def.line[locale], active: def.active }] : []
    }),
    sources: preset?.sources.map((s) => ({ ...s })) ?? [],
    voice: toVoiceDTO(row),
    plans,
    editable: row.origin !== 'preset',
  }
}

const toSkillInputs = (skills: { id: string; kind: 'method' | 'helper' }[]): GuruSkillInput[] => skills.map((s) => ({ skillId: s.id, kind: s.kind }))

export function gurusApi(ctx: ServiceContext): GurusApi {
  /** Every plan of the learner (archived too), by the id of the Guru it resolves to. */
  async function plansByGuru(user: UserRow): Promise<Map<string, GuruDTO['plans']>> {
    const byGuru = new Map<string, GuruDTO['plans']>()
    for (const p of await listPlans(ctx, user, { includeArchived: true })) {
      byGuru.set(p.guru.id, [...(byGuru.get(p.guru.id) ?? []), { id: p.id, name: p.name, archived: p.archived }])
    }
    return byGuru
  }

  async function dto(user: UserRow, row: GuruWithSkills): Promise<GuruDTO> {
    return toGuruDTO(row, toLocale(user.uiLocale), (await plansByGuru(user)).get(row.id) ?? [])
  }

  async function all(user: UserRow): Promise<GuruDTO[]> {
    const byGuru = await plansByGuru(user)
    const rows = await listGurus(ctx.db, user.id, PRESET_ORDER(PRESET_GURUS))
    return rows.map((row) => toGuruDTO(row, toLocale(user.uiLocale), byGuru.get(row.id) ?? []))
  }

  async function mustGet(user: UserRow, id: string): Promise<GuruWithSkills> {
    const row = await getGuru(ctx.db, user.id, id)
    if (!row) throw new ApiError('not_found', `Guru ${id} not found`)
    return row
  }

  return {
    async listGurus() {
      return all(await requireUser(ctx))
    },

    async getGuru(i) {
      const user = await requireUser(ctx)
      return dto(user, await mustGet(user, i.id))
    },

    async createGuru(i) {
      const user = await requireUser(ctx)
      const own = (await listGurus(ctx.db, user.id)).filter((g) => g.origin !== 'preset')
      if (own.length >= MAX_OWN_GURUS) throw new ApiError('invalid_input', 'too_many', [`At most ${MAX_OWN_GURUS} Gurus of your own`])
      const row = await insertGuru(ctx.db, {
        userId: user.id, origin: 'user', presetId: null, presetVersion: null,
        name: i.name.trim(), face: i.face, color: i.color, role: i.role.trim(), blurb: '', personality: i.personality.trim(),
        speaks: i.speaks, explainsIn: i.explainsIn, correctionStyle: i.correction, ...voiceFields(i.voice), createdAt: ctx.clock(),
      }, toSkillInputs(i.skills))
      return dto(user, row)
    },

    async updateGuru({ id, voice, skills, correction, name, role, personality, ...rest }) {
      const user = await requireUser(ctx)
      const row = await mustGet(user, id)
      const character = { skills, correction, name, role, personality, ...rest }
      if (row.origin === 'preset' && Object.values(character).some((v) => v !== undefined)) {
        throw new ApiError('invalid_input', 'preset', ['Copy this Guru to change it'])
      }
      const patch: GuruPatch = {
        ...rest,
        ...(name !== undefined && { name: name.trim() }),
        ...(role !== undefined && { role: role.trim() }),
        ...(personality !== undefined && { personality: personality.trim() }),
        ...(correction !== undefined && { correctionStyle: correction }),
        ...(voice !== undefined && voiceFields(voice)),
      }
      const updated = await updateGuruRow(ctx.db, user.id, id, patch, skills && toSkillInputs(skills))
      if (!updated) throw new ApiError('not_found', `Guru ${id} not found`)
      return dto(user, updated)
    },

    async copyGuru({ id, movePlans }) {
      const user = await requireUser(ctx)
      const row = await mustGet(user, id)
      if (row.origin !== 'preset') throw new ApiError('invalid_input', 'not_preset', ['Only a preset can be copied'])
      const copy = await insertGuru(ctx.db, {
        userId: user.id, origin: 'copy', presetId: row.presetId, presetVersion: row.presetVersion,
        name: row.name, face: row.face, color: row.color, role: row.role, blurb: row.blurb, personality: row.personality,
        speaks: row.speaks, explainsIn: row.explainsIn, correctionStyle: row.correctionStyle,
        voiceProvider: row.voiceProvider, voiceId: row.voiceId, createdAt: ctx.clock(),
      }, row.skills.map((s) => ({ skillId: s.skillId, kind: s.kind })))
      if (movePlans) {
        // A plan with no Guru is Ahmet's, so moving Ahmet's plans moves those too.
        if (row.presetId === AHMET) await backfillGoalGurus(ctx.db, row.id)
        await moveGoals(ctx.db, user.id, row.id, copy.id)
      }
      return dto(user, copy)
    },

    async deleteGuru(i) {
      const user = await requireUser(ctx)
      const row = await mustGet(user, i.id)
      if (row.origin === 'preset') throw new ApiError('invalid_input', 'preset', ['A preset cannot be deleted'])
      if (!(await deleteGuruRow(ctx.db, user.id, row.id))) throw new ApiError('not_found', `Guru ${i.id} not found`)
      return all(user)
    },

    async greetGuru(draft) {
      await requireUser(ctx)
      const name = cappedName(draft.name)
      const lang = draft.speaks[0] ?? 'en'
      const fixed = { text: greetingIn(lang)(name), lang, generated: false }
      const llm = ctx.ai.llm()
      if (!llm) return fixed
      const system = [
        ...guruPersona({ ...draft, name, skills: [] }),
        `Greet the learner in one or two short sentences, in character, in ${languageName.of(lang) ?? lang}. Do not use the learner's name.`,
        'Return JSON: { "text": string }, at most 200 characters.',
      ].join('\n')
      try {
        const r = await llm.json({ task: 'tutor', schema: GreetingSchema, system, prompt: 'Greet the learner.' })
        const text = r.ok ? cleanText(r.value.text) : ''
        return text === '' ? fixed : { text, lang, generated: true }
      } catch {
        return fixed
      }
    },

    async setPlanGuru(i) {
      const user = await requireUser(ctx)
      const goal = (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === i.planId)
      if (!goal) throw new ApiError('not_found', `Plan ${i.planId} not found`)
      const guru = await mustGet(user, i.guruId)
      checkTeaches(guru, await taughtPlan(ctx, goal, user))
      await setGoalGuru(ctx.db, user.id, goal.id, guru.id)
      return listPlans(ctx, user)
    },
  }
}

/** A stored Guru as `canTeach` reads it. */
export function teachingOf(guru: Pick<GuruWithSkills, 'speaks' | 'explainsIn' | 'skills'>): TeachingGuru {
  return { speaks: guru.speaks, explainsIn: guru.explainsIn, skills: guru.skills.map((s) => ({ id: s.skillId, kind: s.kind })) }
}

/**
 * The one rule for who may write and teach a plan (the contract's `canTeach`): a language plan's Guru speaks its
 * language; a topic plan's Guru has a topic method and speaks or explains in the plan's explanation language.
 */
export function checkTeaches(guru: Pick<GuruWithSkills, 'name' | 'speaks' | 'explainsIn' | 'skills'>, plan: TaughtPlan): void {
  if (canTeach(teachingOf(guru), plan)) return
  const why = plan.kind === 'language'
    ? `${guru.name} does not speak ${plan.language ?? 'the plan language'}`
    : `${guru.name} has no topic method or does not explain in ${plan.explanationLocale}`
  throw new ApiError('invalid_input', 'cannot_teach', [`guruId: ${why}`])
}

/** What `checkTeaches` reads of a stored plan: its kind, its graph's language, and the learner's explanation language. */
export async function taughtPlan(
  ctx: Pick<ServiceContext, 'graphOf'>, goal: Pick<GoalRow, 'graphId' | 'kind'>, user: Pick<UserRow, 'explanationLocale'>,
): Promise<TaughtPlan> {
  const { graph } = await ctx.graphOf(goal)
  return { kind: goal.kind, language: goal.kind === 'topic' ? null : (graph.targetLanguage ?? graph.subject), explanationLocale: user.explanationLocale }
}
