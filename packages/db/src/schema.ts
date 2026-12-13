import { sql } from 'drizzle-orm'
import { bigint, boolean, check, customType, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, unique, uniqueIndex, uuid, vector } from 'drizzle-orm/pg-core'
import { randomUUID } from 'node:crypto'
import { CORRECTION_STYLES, GURU_COLORS, type GraphMigrationMap, type GraphNode, PLAN_KINDS, type PlanKind, WEEK_STARTS } from '@allemni/core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

const id = () => uuid('id').primaryKey().defaultRandom()
const userId = () => uuid('user_id').notNull()
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const at = () => timestamp('at', { withTimezone: true }).notNull()

export const users = pgTable('users', {
  id: id(),
  displayName: text('display_name').notNull(),
  uiLocale: text('ui_locale').notNull(),
  explanationLocale: text('explanation_locale').notNull(),
  timeZone: text('time_zone').notNull(),
  desiredRetention: real('desired_retention').notNull().default(0.9),
  aiMode: text('ai_mode', { enum: ['none', 'api_key', 'claude_code'] }).notNull().default('none'),
  dailyBudgetUsd: real('daily_budget_usd').notNull().default(1),
  voiceAutoplay: boolean('voice_autoplay').notNull().default(true),
  voiceRate: real('voice_rate').$type<0.75 | 1>().notNull().default(1),
  ttsProvider: text('tts_provider', { enum: ['mac', 'elevenlabs', 'google'] }).notNull().default('mac'),
  /** The ElevenLabs voice; null until a key is saved. */
  ttsVoiceId: text('tts_voice_id'),
  /** The full Google Cloud voice name (`tr-TR-Wavenet-B`); null until a Google key is saved. */
  googleVoice: text('google_voice'),
  sttProvider: text('stt_provider', { enum: ['whisper', 'elevenlabs'] }).notNull().default('whisper'),
  handsFree: boolean('hands_free').notNull().default(true),
  speakReplies: boolean('speak_replies').notNull().default(true),
  endSilenceMs: integer('end_silence_ms').$type<800 | 1000 | 1500>().notNull().default(1000),
  /** The plan the learner is working on; null before the first plan or after archiving the last. */
  activeGoalId: uuid('active_goal_id').references((): AnyPgColumn => goals.id, { onDelete: 'set null' }),
  /** The week's first day in the rhythm; null follows the interface language. */
  weekStart: text('week_start', { enum: WEEK_STARTS }),
  /** Blank breaks: a short eyes-closed rest between session steps every few minutes. Off until the learner turns it on. */
  blankBreaks: boolean('blank_breaks').notNull().default(false),
  /** The video tutor's face shows in sessions and Talk. Off until the learner saves a Simli key. */
  avatarEnabled: boolean('avatar_enabled').notNull().default(false),
  /** The Simli face the tutor wears; null keeps the default. */
  avatarFaceId: text('avatar_face_id'),
  createdAt: createdAt(),
})

/** A source a generated plan was written from. `checked`: its URL was fetched during the run; otherwise only named. */
export interface PlanSource {
  id: string
  title: string
  publisher: string | null
  url: string | null
  kind: 'framework' | 'syllabus' | 'textbook' | 'docs' | 'course' | 'other'
  checked: boolean
}

/** What the critic did to one rung. `missingCore` lists the bundled course's core topics a Turkish rung lacks. */
export interface CriticReport {
  level: string
  dropped: number
  fixed: number
  unverified: number
  missingCore: { id: string; title: string }[]
  renamed: number
}

/** What a generated graph knows about itself: its plan kind, the rungs written so far, its sources and critic reports. */
export interface GraphMeta {
  kind: PlanKind
  topic: string | null
  code: string
  written: string[]
  sources: PlanSource[]
  critic: CriticReport[]
  reference: 'tr-cefr.v1' | null
}

export const GRAPH_ORIGINS = ['seed', 'generated'] as const
export type GraphOrigin = (typeof GRAPH_ORIGINS)[number]

export const graphs = pgTable('graphs', {
  id: id(),
  subject: text('subject').notNull(),
  targetLanguage: text('target_language'),
  version: integer('version').notNull(),
  // Not in the plan's table, but Graph.levels must round-trip.
  levels: text('levels').array().notNull(),
  status: text('status', { enum: ['draft', 'approved'] }).notNull(),
  /** The bundled course, or a graph the AI wrote for one learner's plan. */
  origin: text('origin', { enum: GRAPH_ORIGINS }).notNull().default('seed'),
  /** The learner a generated graph was written for; null for the bundled seed. */
  ownerId: uuid('owner_id'),
  /** Null on the seed. */
  meta: jsonb('meta').$type<GraphMeta>(),
  createdAt: createdAt(),
}, (t) => [unique().on(t.subject, t.version)])

export const graphNodes = pgTable('graph_nodes', {
  graphId: uuid('graph_id').notNull().references(() => graphs.id, { onDelete: 'cascade' }),
  nodeId: text('node_id').notNull(),
  // Keeps node order stable across a round trip.
  position: integer('position').notNull(),
  data: jsonb('data').$type<GraphNode>().notNull(),
}, (t) => [primaryKey({ columns: [t.graphId, t.nodeId] })])

export const graphMigrations = pgTable('graph_migrations', {
  fromGraphId: uuid('from_graph_id').notNull().references(() => graphs.id),
  toGraphId: uuid('to_graph_id').notNull().references(() => graphs.id),
  map: jsonb('map').$type<GraphMigrationMap>().notNull(),
}, (t) => [primaryKey({ columns: [t.fromGraphId, t.toGraphId] })])

export const goals = pgTable('goals', {
  id: id(),
  userId: userId(),
  graphId: uuid('graph_id').notNull().references(() => graphs.id),
  /** The learner's own name for the plan; null means it is named by its language. */
  name: text('name'),
  targetLevel: text('target_level').notNull(),
  deadline: timestamp('deadline', { withTimezone: true }),
  minutesPerDay: integer('minutes_per_day').notNull().default(20),
  /** How the plan began: a level the learner said they know, the placement test, or from zero. */
  startMode: text('start_mode', { enum: ['known', 'test', 'new'] }).notNull().default('new'),
  startLevel: text('start_level'),
  /** The learner's own language, from the contract's fixed list; null on plans made before it was asked. */
  nativeLanguage: text('native_language'),
  purpose: text('purpose'),
  interests: text('interests').array().notNull().default(sql`'{}'::text[]`),
  /** The plan's Guru; null means Ahmet, the preset every plan falls back to (also after its Guru is deleted). */
  guruId: uuid('guru_id').references((): AnyPgColumn => gurus.id, { onDelete: 'set null' }),
  /** A language to learn, or a topic to master. */
  kind: text('kind', { enum: PLAN_KINDS }).notNull().default('language'),
  /** What a topic plan is about, as the learner wrote it; null for languages. */
  topic: text('topic'),
  /** The weekdays this plan is on Today: Mon = bit 0 … Sun = bit 6. */
  days: integer('days').notNull().default(127),
  /** The learner's order: Today, the rhythm and the sidebar. */
  position: integer('position').notNull().default(0),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [check('goals_days_range', sql`${t.days} BETWEEN 1 AND 127`)])

export const GURU_ORIGINS = ['preset', 'user', 'copy'] as const
export type GuruOrigin = (typeof GURU_ORIGINS)[number]

/** An AI teacher with a character. Presets ship with the app; the learner makes their own or copies a preset. */
export const gurus = pgTable('gurus', {
  id: id(),
  /** Null for presets: they belong to the app. */
  userId: uuid('user_id'),
  origin: text('origin', { enum: GURU_ORIGINS }).notNull(),
  /** The preset's stable id ('ahmet'); on a copy, the preset it came from; null on a learner's own Guru. */
  presetId: text('preset_id'),
  /** The preset version this row holds (presets) or was copied from (copies). */
  presetVersion: integer('preset_version'),
  name: text('name').notNull(),
  face: text('face').notNull(),
  color: text('color', { enum: GURU_COLORS }).notNull(),
  role: text('role').notNull(),
  blurb: text('blurb').notNull().default(''),
  personality: text('personality').notNull().default(''),
  speaks: text('speaks').array().notNull(),
  explainsIn: text('explains_in').array().notNull().default(sql`'{}'::text[]`),
  correctionStyle: text('correction_style', { enum: CORRECTION_STYLES }).notNull().default('gentle'),
  /** Null: the voice chosen in Settings. Never changed by a preset update. */
  voiceProvider: text('voice_provider', { enum: ['mac', 'elevenlabs', 'google'] }),
  /** ElevenLabs voice id or full Google voice name; null for 'mac' and for null provider. */
  voiceId: text('voice_id'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('gurus_preset_id').on(t.presetId).where(sql`${t.origin} = 'preset'`)])

/** A Guru's skills from the built-in catalogue, in the order the learner gave them. */
export const guruSkills = pgTable('guru_skills', {
  guruId: uuid('guru_id').notNull().references(() => gurus.id, { onDelete: 'cascade' }),
  skillId: text('skill_id').notNull(),
  kind: text('kind', { enum: ['method', 'helper'] }).notNull(),
  position: integer('position').notNull(),
}, (t) => [primaryKey({ columns: [t.guruId, t.skillId] })])

/** CardState as stored: dates are ISO strings. */
export interface StoredCardState {
  due: string
  stability: number
  difficulty: number
  reps: number
  lapses: number
  state: 'new' | 'learning' | 'review' | 'relearning'
  lastReview: string | null
}

export const cards = pgTable('cards', {
  id: id(),
  userId: userId(),
  nodeId: text('node_id').notNull(),
  front: jsonb('front').notNull(),
  back: jsonb('back').notNull(),
  fsrs: jsonb('fsrs').$type<StoredCardState>().notNull(),
  createdAt: createdAt(),
})

export const reviews = pgTable('reviews', {
  id: uuid('id').primaryKey(), // client submission id
  userId: userId(),
  cardId: uuid('card_id').notNull(),
  rating: text('rating', { enum: ['again', 'hard', 'good', 'easy'] }).notNull(),
  outcome: jsonb('outcome').notNull(),
  at: at(),
})

export const evidence = pgTable('evidence', {
  id: uuid('id').primaryKey(), // client submission id
  userId: userId(),
  nodeId: text('node_id').notNull(),
  source: text('source').notNull(),
  correct: boolean('correct').notNull(),
  checked: boolean('checked').notNull(),
  sessionDay: text('session_day').notNull(),
  at: at(),
})

export const mistakes = pgTable('mistakes', {
  id: uuid('id').primaryKey(),
  userId: userId(),
  nodeId: text('node_id').notNull(),
  kind: text('kind').notNull(),
  utterance: text('utterance').notNull(),
  correction: text('correction').notNull(),
  confusedWith: text('confused_with'),
  source: text('source').notNull(),
  at: at(),
})

export const profiles = pgTable('profiles', {
  userId: uuid('user_id').primaryKey(),
  knownLanguages: text('known_languages').array().notNull().default(sql`'{}'::text[]`),
  context: jsonb('context').notNull().default({}),
  languagePrefs: jsonb('language_prefs').notNull().default({}),
})

export const achievements = pgTable('achievements', {
  id: id(),
  userId: userId(),
  key: text('key').notNull(),
  unlockedAt: timestamp('unlocked_at', { withTimezone: true }).notNull(),
}, (t) => [unique().on(t.userId, t.key)])

export const assumedNodes = pgTable('assumed_nodes', {
  userId: userId(),
  nodeId: text('node_id').notNull(),
  source: text('source').notNull(),
  at: at(),
}, (t) => [primaryKey({ columns: [t.userId, t.nodeId] })])

export const learnerNotes = pgTable('learner_notes', {
  id: id(),
  userId: userId(),
  text: text('text').notNull(),
  status: text('status', { enum: ['active', 'archived'] }).notNull().default('active'),
  source: text('source').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (t) => [index().on(t.userId, t.status)])

export interface SessionSummary {
  practiced: string[]
  mistakes: string[]
  nextFocus: string
}

export const sessionSummaries = pgTable('session_summaries', {
  id: id(),
  userId: userId(),
  kind: text('kind', { enum: ['talk', 'session'] }).notNull(),
  /** The plan the summary belongs to; null for summaries written before plans had their own memory. */
  goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'set null' }),
  sessionDay: text('session_day').notNull(),
  summary: jsonb('summary').$type<SessionSummary>().notNull(),
  at: at(),
}, (t) => [index().on(t.userId, t.at)])

export const aiCalls = pgTable('ai_calls', {
  id: id(),
  userId: userId(),
  task: text('task').notNull(),
  model: text('model').notNull(),
  ok: boolean('ok').notNull(),
  error: text('error'),
  inputTokens: integer('input_tokens').notNull(),
  outputTokens: integer('output_tokens').notNull(),
  costUsd: real('cost_usd').notNull(),
  localDay: text('local_day').notNull(),
  at: at(),
}, (t) => [index().on(t.userId, t.localDay)])

/** Every stored payload carries its own id, which keys idempotent saves. */
export type ContentPayload = { id: string } & Record<string, unknown>

/** Validated AI content only: rejected output never lands here. Shared per graph, not per user. */
export const generatedContent = pgTable('generated_content', {
  id: id(),
  graphId: uuid('graph_id').notNull().references(() => graphs.id, { onDelete: 'cascade' }),
  nodeId: text('node_id').notNull(),
  locale: text('locale').notNull(),
  kind: text('kind', { enum: ['explanation', 'exercise'] }).notNull(),
  payload: jsonb('payload').$type<ContentPayload>().notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('generated_content_payload_id').on(t.graphId, t.nodeId, t.locale, t.kind, sql`(${t.payload}->>'id')`)])

export const talkTurns = pgTable('talk_turns', {
  id: id(), // client submission id for learner turns
  // Turns in one reply share a clock reading, so order by insertion instead of time.
  seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
  userId: userId(),
  threadId: uuid('thread_id').notNull(),
  role: text('role', { enum: ['learner', 'tutor'] }).notNull(),
  text: text('text').notNull(),
  at: at(),
}, (t) => [index().on(t.userId, t.threadId)])

export type WeeklyDecision = 'accepted' | 'dismissed'

export const weeklyReviews = pgTable('weekly_reviews', {
  userId: userId(),
  week: text('week').notNull(), // ISO week, 'YYYY-Www'
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  decided: jsonb('decided').$type<Record<string, WeeklyDecision>>().notNull().default({}),
}, (t) => [primaryKey({ columns: [t.userId, t.week] })])

/** A paired phone. Only sha256(token) is stored; the token itself lives in the phone's cookie. */
export const devices = pgTable('devices', {
  id: text('id').primaryKey().$defaultFn(() => randomUUID()),
  // Devices paired in the same millisecond share created_at, so order by insertion instead.
  seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
  userId: userId(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: createdAt(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
})

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })

export const LIBRARY_KINDS = ['file', 'web', 'youtube', 'tatoeba', 'frequency', 'wiktionary', 'common_voice'] as const
export type LibraryKind = (typeof LIBRARY_KINDS)[number]
export type SourceStatus = 'queued' | 'indexing' | 'ready' | 'failed'
/** YouTube only: how many listed videos had captions in the plan's language. */
export interface SourceNote {
  listed: number
  withCaptions: number
}

export const librarySources = pgTable('library_sources', {
  id: id(),
  userId: userId(),
  /** Null means shared by every plan of `language` (the free sources). */
  goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: LIBRARY_KINDS }).notNull(),
  title: text('title').notNull(),
  uri: text('uri'),
  language: text('language'),
  license: text('license'),
  status: text('status', { enum: ['queued', 'indexing', 'ready', 'failed'] }).$type<SourceStatus>().notNull().default('queued'),
  error: text('error'),
  items: integer('items').notNull().default(0),
  note: jsonb('note').$type<SourceNote>(),
  createdAt: createdAt(),
}, (t) => [index().on(t.userId, t.goalId), index().on(t.userId, t.language)])

/** `{ videoId, startMs, endMs, auto }` for YouTube, `{ tatoebaId, translations, audio }` for Tatoeba, `{ clip }` for Common Voice, `{ page? }` for files. */
export type ChunkMeta = Record<string, unknown>

export const EMBEDDING_DIMENSIONS = 384

export const libraryChunks = pgTable('library_chunks', {
  id: id(),
  sourceId: uuid('source_id').notNull().references(() => librarySources.id, { onDelete: 'cascade' }),
  userId: userId(),
  ord: integer('ord').notNull(),
  text: text('text').notNull(),
  /** normalizeTr(text): what full-text search matches against. */
  norm: text('norm').notNull(),
  tsv: tsvector('tsv').notNull().generatedAlwaysAs(sql`to_tsvector('simple', norm)`),
  meta: jsonb('meta').$type<ChunkMeta>().notNull().default({}),
  embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
}, (t) => [
  index('library_chunks_tsv').using('gin', t.tsv),
  index('library_chunks_embedding').using('hnsw', t.embedding.op('vector_cosine_ops')),
  index().on(t.sourceId, t.ord),
])

export const lexicon = pgTable('lexicon', {
  lang: text('lang').notNull(),
  word: text('word').notNull(),
  rank: integer('rank').notNull(),
}, (t) => [primaryKey({ columns: [t.lang, t.word] })])

export const dictionaryEntries = pgTable('dictionary_entries', {
  id: id(),
  lang: text('lang').notNull(),
  word: text('word').notNull(),
  norm: text('norm').notNull(),
  pos: text('pos').notNull(),
  glosses: text('glosses').array().notNull(),
  forms: text('forms').array().notNull().default(sql`'{}'::text[]`),
}, (t) => [index().on(t.lang, t.norm)])

export type MemoryDocKind = 'recent' | 'scope' | 'preferences'

export const memoryDocs = pgTable('memory_docs', {
  userId: userId(),
  /** 'global' or a goal id. */
  scope: text('scope').notNull(),
  kind: text('kind', { enum: ['recent', 'scope', 'preferences'] }).$type<MemoryDocKind>().notNull(),
  body: text('body').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.scope, t.kind] })])

export type SetupStepId = 'ytdlp' | 'channels' | 'tatoeba' | 'match'
export type SetupStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

/** One background step of a plan's setup; `error` says why it failed or was skipped. */
export interface SetupStep {
  id: SetupStepId
  status: SetupStepStatus
  done?: number
  total?: number
  error?: string
}

/** What a plan sets up by itself once created: yt-dlp, the suggested channels, Tatoeba, the clip matching. */
export const planSetup = pgTable('plan_setup', {
  goalId: uuid('goal_id').primaryKey().references(() => goals.id, { onDelete: 'cascade' }),
  steps: jsonb('steps').$type<SetupStep[]>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

export type DraftStepId = 'sources' | 'graph' | 'critic' | 'clips'

/** One step of writing a plan: read sources, build the graph, the critic check, match clips and sentences. */
export interface DraftStep {
  id: DraftStepId
  status: SetupStepStatus
  done?: number
  total?: number
  error?: string
  /** Why a failed call failed, as the AI layer said (capped); kept for diagnosis, never shown or sent to the phone. */
  detail?: string
}

/** The draft's input as parsed at the contract's boundary; the db only needs its kind. */
export type DraftPlanInputStored = { kind: PlanKind } & Record<string, unknown>

export const DRAFT_STATUSES = ['writing', 'ready', 'failed', 'cancelled'] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

/** A plan being written by the AI before the learner makes it, or the next rung of a made plan being written. */
export const planDrafts = pgTable('plan_drafts', {
  id: id(),
  userId: userId(),
  /** The plan a later rung is written for; null while the draft is not yet a plan. */
  goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'cascade' }),
  guruId: uuid('guru_id').references(() => gurus.id, { onDelete: 'set null' }),
  /** The DraftPlanInput as parsed at the boundary. */
  input: jsonb('input').$type<DraftPlanInputStored>().notNull(),
  /** The rungs this draft writes. */
  levels: text('levels').array().notNull(),
  status: text('status', { enum: DRAFT_STATUSES }).notNull(),
  steps: jsonb('steps').$type<DraftStep[]>().notNull(),
  graphId: uuid('graph_id').references(() => graphs.id, { onDelete: 'set null' }),
  name: text('name'),
  intro: text('intro'),
  /** What the AI calls of this draft really cost. */
  spentUsd: real('spent_usd').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

export type JourneyMediaKind = 'clip' | 'sentence'

/** Each plan topic's ranked real-speech picks: clips from YouTube captions, sentences from Tatoeba. Rebuilt whole by the matcher. */
export const journeyMedia = pgTable('journey_media', {
  goalId: uuid('goal_id').notNull().references(() => goals.id, { onDelete: 'cascade' }),
  nodeId: text('node_id').notNull(),
  kind: text('kind', { enum: ['clip', 'sentence'] }).$type<JourneyMediaKind>().notNull(),
  chunkId: uuid('chunk_id').notNull().references(() => libraryChunks.id, { onDelete: 'cascade' }),
  /** The topic phrase the pick contains. */
  phrase: text('phrase').notNull(),
  /** 0 is the best pick of its topic and kind. */
  rank: integer('rank').notNull(),
}, (t) => [primaryKey({ columns: [t.goalId, t.nodeId, t.kind, t.chunkId] })])
