/** The languages a plan can teach; mirrors the contract's `PLAN_LANGUAGES`. */
export const PLAN_LANGUAGE_CODES = ['tr', 'en', 'ar', 'de', 'es', 'fr'] as const
export type PlanLanguage = (typeof PLAN_LANGUAGE_CODES)[number]

const CEFR_CV = 'CEFR Companion Volume (Council of Europe, 2020)'

/** Names for the research call to look for. They are hints, not claims: nothing here says a source was read. */
export const SOURCE_HINTS: Record<PlanLanguage, string[]> = {
  tr: [CEFR_CV, 'Yunus Emre Enstitüsü Yedi İklim Türkçe', 'Ankara Üniversitesi TÖMER (Yeni Hitit)'],
  de: [CEFR_CV, 'Goethe-Institut exam specifications', 'Profile deutsch'],
  es: [CEFR_CV, 'Instituto Cervantes, Plan curricular'],
  fr: [CEFR_CV, 'Référentiels pour le français (Beacco et al.)', 'France Éducation international (DELF) specifications'],
  en: [CEFR_CV, 'English Profile', 'British Council / EAQUALS Core Inventory for General English'],
  ar: [CEFR_CV, 'ACTFL Proficiency Guidelines (Arabic)', 'CEFR-aligned Arabic curricula where published'],
}

export const TOPIC_HINTS: string[] = [
  'the official documentation of the tool or language',
  'standard university textbooks',
  'published curricula (e.g. ACM/IEEE CS2023 for computing)',
]

export function isPlanLanguage(code: string | null): code is PlanLanguage {
  return code !== null && (PLAN_LANGUAGE_CODES as readonly string[]).includes(code)
}
