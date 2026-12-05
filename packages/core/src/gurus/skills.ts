import type { Locale } from '../i18n/locales'

export type SkillKind = 'method' | 'helper'

/** A catalogue line: every locale is required, since the gallery shows it as is. */
export type SkillText = Record<Locale, string>

export interface SkillDef {
  id: string
  kind: SkillKind
  name: SkillText
  line: SkillText
  /** True when it changes what Allemni does today; the rest say when they come. */
  active: boolean
}

/**
 * The built-in skills a Guru can have. A method skill decides how a plan is written (a Guru has exactly one);
 * helpers add to it. The CEFR method writes language plans; the three topic methods write topic plans (sessions are
 * composed the same way for every topic plan). Only the language helpers do anything yet. Arabic needs native review.
 */
export const SKILLS = [
  {
    id: 'cefr-method', kind: 'method', active: true,
    name: { en: 'CEFR language method', ar: 'منهج اللغة حسب الإطار الأوروبي' },
    line: { en: 'Builds a roadmap and daily sessions', ar: 'يبني خريطة طريق وجلسات يومية' },
  },
  {
    id: 'project-method', kind: 'method', active: true,
    name: { en: 'Project-based plan', ar: 'خطة قائمة على المشاريع' },
    line: { en: 'Builds stages that end with something you make', ar: 'يبني مراحل تنتهي بشيء تصنعه بنفسك' },
  },
  {
    id: 'paper-method', kind: 'method', active: true,
    name: { en: 'Paper reading', ar: 'قراءة الأوراق البحثية' },
    line: { en: 'Builds stages around readings and explain-back', ar: 'يبني مراحل حول القراءات وإعادة الشرح بكلماتك' },
  },
  {
    id: 'worked-examples-method', kind: 'method', active: true,
    name: { en: 'Worked examples', ar: 'أمثلة محلولة' },
    line: { en: 'Builds stages of worked examples and timed practice', ar: 'يبني مراحل من الأمثلة المحلولة والتدريب بوقت محدد' },
  },
  {
    id: 'role-play', kind: 'helper', active: true,
    name: { en: 'Role-play partner', ar: 'شريك لعب الأدوار' },
    line: { en: 'Scenarios with corrections', ar: 'مواقف مع تصحيحات' },
  },
  {
    id: 'pronunciation', kind: 'helper', active: true,
    name: { en: 'Pronunciation coach', ar: 'مدرّب النطق' },
    line: { en: 'Shadowing and minimal pairs', ar: 'الترديد والأزواج الصغرى' },
  },
  {
    id: 'placement', kind: 'helper', active: true,
    name: { en: 'Placement check', ar: 'اختبار تحديد المستوى' },
    line: { en: 'Finds where you start', ar: 'يحدّد من أين تبدأ' },
  },
  {
    id: 'code-review', kind: 'helper', active: false,
    name: { en: 'Code review', ar: 'مراجعة الشيفرة' },
    line: { en: 'Comes with topic plans', ar: 'يأتي مع خطط المواضيع' },
  },
  {
    id: 'system-design', kind: 'helper', active: false,
    name: { en: 'System design drills', ar: 'تمارين تصميم الأنظمة' },
    line: { en: 'Comes with topic plans', ar: 'يأتي مع خطط المواضيع' },
  },
  {
    id: 'agent-labs', kind: 'helper', active: false,
    name: { en: 'Build-an-agent labs', ar: 'مختبرات بناء الوكلاء' },
    line: { en: 'Comes with topic plans', ar: 'يأتي مع خطط المواضيع' },
  },
  {
    id: 'eval-design', kind: 'helper', active: false,
    name: { en: 'Eval design', ar: 'تصميم التقييمات' },
    line: { en: 'Comes with topic plans', ar: 'يأتي مع خطط المواضيع' },
  },
  {
    id: 'timed-practice', kind: 'helper', active: false,
    name: { en: 'Timed practice', ar: 'تدريب بوقت محدد' },
    line: { en: 'Comes with topic plans', ar: 'يأتي مع خطط المواضيع' },
  },
  {
    id: 'exam-yos', kind: 'helper', active: false,
    name: { en: 'Exam coach: YÖS', ar: 'مدرّب امتحان YÖS' },
    line: { en: 'Comes with topic plans', ar: 'يأتي مع خطط المواضيع' },
  },
] as const satisfies readonly SkillDef[]

export type SkillId = (typeof SKILLS)[number]['id']

/** The method skills that can write a topic plan ("Master a topic"). */
export const TOPIC_METHODS = ['project-method', 'paper-method', 'worked-examples-method'] as const satisfies readonly SkillId[]

export const SKILL_IDS = SKILLS.map((s) => s.id) as [SkillId, ...SkillId[]]

const BY_ID: ReadonlyMap<string, SkillDef> = new Map(SKILLS.map((s) => [s.id, s]))

export function skillById(id: string): SkillDef | undefined {
  return BY_ID.get(id)
}

export function isSkillId(id: string): id is SkillId {
  return BY_ID.has(id)
}
