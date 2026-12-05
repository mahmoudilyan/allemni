ALTER TABLE "users" ADD COLUMN "hands_free" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "speak_replies" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "end_silence_ms" integer DEFAULT 1000 NOT NULL;