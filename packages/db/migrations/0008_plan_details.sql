ALTER TABLE "goals" ADD COLUMN "native_language" text;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "purpose" text;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "interests" text[] DEFAULT '{}'::text[] NOT NULL;