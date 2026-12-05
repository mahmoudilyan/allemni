CREATE TABLE "journey_media" (
	"goal_id" uuid NOT NULL,
	"node_id" text NOT NULL,
	"kind" text NOT NULL,
	"chunk_id" uuid NOT NULL,
	"phrase" text NOT NULL,
	"rank" integer NOT NULL,
	CONSTRAINT "journey_media_goal_id_node_id_kind_chunk_id_pk" PRIMARY KEY("goal_id","node_id","kind","chunk_id")
);
--> statement-breakpoint
ALTER TABLE "journey_media" ADD CONSTRAINT "journey_media_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journey_media" ADD CONSTRAINT "journey_media_chunk_id_library_chunks_id_fk" FOREIGN KEY ("chunk_id") REFERENCES "public"."library_chunks"("id") ON DELETE cascade ON UPDATE no action;