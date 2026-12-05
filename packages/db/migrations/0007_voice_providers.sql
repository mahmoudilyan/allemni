ALTER TABLE "users" ADD COLUMN "tts_provider" text DEFAULT 'mac' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "tts_voice_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "stt_provider" text DEFAULT 'whisper' NOT NULL;