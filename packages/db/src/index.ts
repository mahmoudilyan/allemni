export { closeDb, openDb, type Db } from './client'
export { appendNodes, deleteGraphIfUnused, findGraph, graphMeta, importGraph, isPlanSourceUrl, loadGraph, type GraphProvenance } from './repos/graphs'
export { boostCards, countDue, createCard, createCardsForNode, getCards, listDue, nodeIdsWithCards, recordReview } from './repos/cards'
export { listEvidence, recordEvidence } from './repos/evidence'
export { recentMistakeNodeIds, recordMistake } from './repos/mistakes'
export { listMistakes, type MistakeRow } from './repos/mistakes'
export { createGoal, listGoals, type GoalInput, type GoalRow } from './repos/goals'
export { updateGoalMinutes } from './repos/goals'
export { activeGraphId, archiveGoal, deleteGoal, getActiveGoal, moveGoal, setActiveGoal, unarchiveGoal, updateGoal, type GoalPatch } from './repos/goals'
export { getProfile, upsertProfile, type Profile } from './repos/profile'
export { createUser, getFirstUser, updateUser, type UserRow } from './repos/users'
export { listAchievements, saveAchievements } from './repos/achievements'
export { migrateUserToGraph, saveGraphMigration } from './repos/migrate-graph'
export type { ContentPayload, SessionSummary, WeeklyDecision } from './schema'
export { assumeNodes, listAssumed } from './repos/assumed'
export { addNote, archiveNote, listNotes, updateNote, type NoteRow, type NoteStatus } from './repos/notes'
export { addSummary, recentSummaries, type SummaryRow } from './repos/summaries'
export { logAiCall, spentOnDay } from './repos/ai-calls'
export { getContent, saveContent, type ContentKind, type ContentRow } from './repos/content'
export { addTalkTurn, listTalk, recentTalkTurns, type TalkTurnRow } from './repos/talk'
export { decideWeekly, getWeekly, saveWeekly, type WeeklyRow } from './repos/weekly'
export { createDevice, findActiveDeviceByHash, listDevices, revokeDevice, touchDevice, type Device } from './repos/devices'
export { EMBEDDING_DIMENSIONS, LIBRARY_KINDS, type ChunkMeta, type LibraryKind, type MemoryDocKind, type SourceNote, type SourceStatus } from './schema'
export { chunksMissingEmbedding, createSource, deleteSource, insertChunks, listSources, setEmbeddings, setSourceStatus, textSearch, vectorSearch } from './repos/library'
export type { ChunkHit, ChunkInput, LibraryScope, SourceRow } from './repos/library'
export { clearDictionary, insertDictionary, lookup, rankOf, upsertLexicon, type DictionaryInput, type DictionaryRow } from './repos/lexicon'
export { getDocs, putDoc, type MemoryDocRow } from './repos/memory-docs'
export { getPlanSetup, savePlanSetup, type PlanSetupRow } from './repos/plan-setup'
export type { SetupStep, SetupStepId, SetupStepStatus } from './schema'
export { journeyClipCounts, listJourneyMedia, replaceJourneyMedia, type JourneyMediaInput, type JourneyMediaRow } from './repos/journey'
export type { JourneyMediaKind } from './schema'
export {
  backfillGoalGurus, countGoalsByGuru, deleteGuruRow, findPreset, getGuru, insertGuru, listGurus, moveGoals, setGoalGuru, updateGuruRow,
  type GuruInput, type GuruPatch, type GuruRow, type GuruSkillInput, type GuruSkillRow, type GuruWithSkills,
} from './repos/gurus'
export { GURU_ORIGINS, type GuruOrigin } from './schema'
export {
  addDraftSpend, createDraft, deleteDraft, getDraft, listDrafts, saveDraftSteps, updateDraft,
  type PlanDraftInput, type PlanDraftPatch, type PlanDraftRow,
} from './repos/plan-drafts'
export {
  DRAFT_STATUSES, GRAPH_ORIGINS,
  type CriticReport, type DraftPlanInputStored, type DraftStatus, type DraftStep, type DraftStepId, type GraphMeta, type GraphOrigin, type PlanSource,
} from './schema'
