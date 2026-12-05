ALTER TABLE "goals" ADD COLUMN "start_mode" text DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "start_level" text;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "active_goal_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_active_goal_id_goals_id_fk" FOREIGN KEY ("active_goal_id") REFERENCES "public"."goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Each learner's latest goal becomes the active plan.
UPDATE "users" SET "active_goal_id" = (
	SELECT "id" FROM "goals" WHERE "goals"."user_id" = "users"."id" ORDER BY "created_at" DESC LIMIT 1
);
