CREATE TABLE "plan_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid,
	"guru_id" uuid,
	"input" jsonb NOT NULL,
	"levels" text[] NOT NULL,
	"status" text NOT NULL,
	"steps" jsonb NOT NULL,
	"graph_id" uuid,
	"name" text,
	"intro" text,
	"spent_usd" real DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "kind" text DEFAULT 'language' NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "graphs" ADD COLUMN "origin" text DEFAULT 'seed' NOT NULL;--> statement-breakpoint
ALTER TABLE "graphs" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "graphs" ADD COLUMN "meta" jsonb;--> statement-breakpoint
ALTER TABLE "plan_drafts" ADD CONSTRAINT "plan_drafts_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_drafts" ADD CONSTRAINT "plan_drafts_guru_id_gurus_id_fk" FOREIGN KEY ("guru_id") REFERENCES "public"."gurus"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_drafts" ADD CONSTRAINT "plan_drafts_graph_id_graphs_id_fk" FOREIGN KEY ("graph_id") REFERENCES "public"."graphs"("id") ON DELETE set null ON UPDATE no action;