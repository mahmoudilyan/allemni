CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "dictionary_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lang" text NOT NULL,
	"word" text NOT NULL,
	"norm" text NOT NULL,
	"pos" text NOT NULL,
	"glosses" text[] NOT NULL,
	"forms" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lexicon" (
	"lang" text NOT NULL,
	"word" text NOT NULL,
	"rank" integer NOT NULL,
	CONSTRAINT "lexicon_lang_word_pk" PRIMARY KEY("lang","word")
);
--> statement-breakpoint
CREATE TABLE "library_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"ord" integer NOT NULL,
	"text" text NOT NULL,
	"norm" text NOT NULL,
	"tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', norm)) STORED NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"embedding" vector(384)
);
--> statement-breakpoint
CREATE TABLE "library_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"uri" text,
	"language" text,
	"license" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"items" integer DEFAULT 0 NOT NULL,
	"note" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_docs" (
	"user_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "memory_docs_user_id_scope_kind_pk" PRIMARY KEY("user_id","scope","kind")
);
--> statement-breakpoint
ALTER TABLE "session_summaries" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
ALTER TABLE "library_chunks" ADD CONSTRAINT "library_chunks_source_id_library_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."library_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_sources" ADD CONSTRAINT "library_sources_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dictionary_entries_lang_norm_index" ON "dictionary_entries" USING btree ("lang","norm");--> statement-breakpoint
CREATE INDEX "library_chunks_tsv" ON "library_chunks" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "library_chunks_embedding" ON "library_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "library_chunks_source_id_ord_index" ON "library_chunks" USING btree ("source_id","ord");--> statement-breakpoint
CREATE INDEX "library_sources_user_id_goal_id_index" ON "library_sources" USING btree ("user_id","goal_id");--> statement-breakpoint
CREATE INDEX "library_sources_user_id_language_index" ON "library_sources" USING btree ("user_id","language");--> statement-breakpoint
ALTER TABLE "session_summaries" ADD CONSTRAINT "session_summaries_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Summaries written before plans had their own memory belong to the active plan.
UPDATE "session_summaries" SET "goal_id" = (
	SELECT "active_goal_id" FROM "users" WHERE "users"."id" = "session_summaries"."user_id"
);
