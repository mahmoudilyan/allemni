export const VERSION = '0.0.0'

export { LOCALES, RTL_LOCALES, type Locale } from './i18n/locales'

export {
  GraphSchema,
  GraphNodeSchema,
  KNOWLEDGE_TYPES,
  NODE_SUPPORT,
  NODE_TYPES,
  type Graph,
  type GraphNode,
  type KnowledgeType,
  type LearnText,
  type Localized,
  type NodeSupport,
  type NodeType,
} from './graph/schema'
export { validateGraph, type GraphIssue, type GraphValidation } from './graph/validate'
export { GraphImportError, importResearchGraph, type ImportOptions } from './graph/import-research'
export { languagePrefix, NODE_ID_PATTERN, nodeIdOf, slugify, topicPrefix } from './plans/ids'
export {
  CEFR_LEVELS, firstRungs, ladderOf, levelsFor, PLAN_KINDS, RUNG_STATES, STAGES,
  type CefrLevel, type PlanKind, type Rung, type RungState, type Stage,
} from './plans/ladder'
export {
  assembleRung, cleanCap, LANGUAGE_NODE_TYPES, nodeTypesFor, pruneEdges, safeUrl, SOURCE_KINDS, sourceLine, TEXT_CAP, TOPIC_NODE_TYPES,
  type AssembleInput, type AssembleIssue, type Bilingual, type PlanSource, type RungDraft, type SourceKind,
} from './plans/assemble'
export { coreReference, referenceCoverage, type ReferenceTopic } from './plans/reference'
export { diffGraphs, type GraphMigrationMap, type NodeMapping } from './graph/migrate'

export { buildRoadmap, nextNewNodes, type LearnerState, type NodeStatus, type RoadmapEntry } from './roadmap/roadmap'
export { introducibleNodes } from './roadmap/roadmap'
export { deriveLearnerState } from './learner/derive'

export {
  DEFAULT_RETENTION,
  dueCards,
  newCard,
  ratingFromOutcome,
  reviewCard,
  type AttemptOutcome,
  type CardState,
  type Rating,
} from './scheduler/fsrs'
export { localDayKey } from './time/local-day'
export {
  daysOf, defaultWeekStart, EVERY_DAY, isDays, maskOf, nextOnDay, onDay, toggleDay, WEEK_STARTS, weekdayOf, WEEKDAYS, weekOrder, WORKDAYS,
  type Weekday, type WeekStart,
} from './time/days'

export { answersMatch, normalizeAnswer, normalizeTr, prefixQuery } from './text/normalize'
export { chunkText } from './text/chunk'
export { mergeCues, parseVtt, type Cue } from './text/vtt'
export { rrf } from './text/rrf'
export { compareSpoken } from './text/spoken'
export { canSpeak, speakableText } from './text/speakable'
export { isMastered, masteryScore, type Evidence, type EvidenceSource } from './mastery/mastery'
export { actionsForMistake, type Mistake, type MistakeAction, type MistakeKind } from './mistakes/mistakes'

export {
  composeSession,
  DEFAULT_SESSION_MINUTES,
  MAX_TALK_NODES,
  type EmptyReason,
  type SessionInput,
  type SessionPlan,
  type SessionStep,
} from './session/compose'
export { BLANK_DURATION_MS, BLANK_INTERVAL_MS, blankDue, IDLE_RESET_MS, noteActivity, startClock, type PracticeClock } from './session/blank'
export { canProduce, interleaveByTopic, PRODUCE_SHARE, productionMatches, reviewMode, seededRandom, type ReviewMode } from './session/interleave'
export { quickChecks, type QuickCheck, type QuickChecks } from './session/quick-check'
export { pace, type Goal, type PaceReport } from './goals/pace'
export { evaluateAchievements, type AchievementKey } from './achievements/achievements'

export {
  assumeThroughLevel,
  placementItems,
  placementOutcome,
  scorePlacementLevel,
  type PlacementItem,
  type PlacementLevelResult,
} from './placement/placement'

export { ExerciseSchema, type Exercise } from './exercise/schema'
export { checkExercise, type ExerciseIssue } from './exercise/check'
export { exercisesFromItems } from './exercise/from-items'
export { gradeDeterministic, type Verdict } from './exercise/grade'

export { isSkillId, SKILL_IDS, SKILLS, skillById, TOPIC_METHODS, type SkillDef, type SkillId, type SkillKind, type SkillText } from './gurus/skills'
export {
  AHMET,
  LALE,
  CORRECTION_STYLES,
  GURU_COLORS,
  GURU_FACE,
  GURU_SOURCE_KINDS,
  parsePresetGurus,
  PRESET_GURUS,
  PresetSkills,
  type CorrectionStyle,
  type GuruColor,
  type GuruSourceKind,
  type PresetGuru,
  type PresetText,
} from './gurus/presets'
