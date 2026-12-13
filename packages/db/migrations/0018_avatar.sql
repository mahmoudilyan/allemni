ALTER TABLE "users" ADD COLUMN "avatar_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_face_id" text;