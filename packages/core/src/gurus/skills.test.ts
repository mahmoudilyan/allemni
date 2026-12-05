import { describe, expect, it } from 'vitest'
import { LOCALES } from '../i18n/locales'
import { isSkillId, skillById, SKILL_IDS, SKILLS, TOPIC_METHODS } from './skills'

describe('skill catalogue', () => {
  it('has unique ids, each in every locale', () => {
    expect(new Set(SKILL_IDS).size).toBe(SKILLS.length)
    for (const s of SKILLS) {
      for (const l of LOCALES) {
        expect(s.name[l].trim()).not.toBe('')
        expect(s.line[l].trim()).not.toBe('')
      }
    }
  })

  it('has the four method skills, all active: the CEFR one and the three topic methods', () => {
    expect(SKILLS.filter((s) => s.kind === 'method').map((s) => [s.id, s.active])).toEqual([
      ['cefr-method', true], ['project-method', true], ['paper-method', true], ['worked-examples-method', true],
    ])
    expect(TOPIC_METHODS).toEqual(['project-method', 'paper-method', 'worked-examples-method'])
  })

  it('the topic methods say how they shape the plan, in English and Arabic', () => {
    expect(Object.fromEntries(TOPIC_METHODS.map((id) => [id, skillById(id)?.line.en]))).toEqual({
      'project-method': 'Builds stages that end with something you make',
      'paper-method': 'Builds stages around readings and explain-back',
      'worked-examples-method': 'Builds stages of worked examples and timed practice',
    })
    for (const id of TOPIC_METHODS) {
      const ar = skillById(id)?.line.ar ?? ''
      expect(ar).toMatch(/\p{Script=Arabic}/u)
      expect(ar).not.toBe('يأتي مع خطط المواضيع')
    }
  })

  it('has the helpers, only the language ones active', () => {
    const helpers = SKILLS.filter((s) => s.kind === 'helper')
    expect(helpers.filter((s) => s.active).map((s) => s.id)).toEqual(['role-play', 'pronunciation', 'placement'])
    expect(helpers.filter((s) => !s.active).map((s) => s.id))
      .toEqual(['code-review', 'system-design', 'agent-labs', 'eval-design', 'timed-practice', 'exam-yos'])
  })

  it('skillById finds a skill, and nothing for an unknown id', () => {
    expect(skillById('cefr-method')).toMatchObject({ kind: 'method', name: { en: 'CEFR language method' } })
    expect(skillById('nope')).toBeUndefined()
    expect(isSkillId('role-play')).toBe(true)
    expect(isSkillId('SKILL.md')).toBe(false)
  })
})
