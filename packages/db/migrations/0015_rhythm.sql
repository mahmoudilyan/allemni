ALTER TABLE "goals" ADD COLUMN "days" integer DEFAULT 127 NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "week_start" text;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_days_range" CHECK ("goals"."days" BETWEEN 1 AND 127);--> statement-breakpoint
UPDATE "goals" SET "position" = "ordered"."rn"
FROM (SELECT "id", row_number() OVER (PARTITION BY "user_id" ORDER BY "created_at", "id") - 1 AS "rn" FROM "goals") AS "ordered"
WHERE "goals"."id" = "ordered"."id";
