CREATE TABLE "guru_skills" (
	"guru_id" uuid NOT NULL,
	"skill_id" text NOT NULL,
	"kind" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "guru_skills_guru_id_skill_id_pk" PRIMARY KEY("guru_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "gurus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"origin" text NOT NULL,
	"preset_id" text,
	"preset_version" integer,
	"name" text NOT NULL,
	"face" text NOT NULL,
	"color" text NOT NULL,
	"role" text NOT NULL,
	"blurb" text DEFAULT '' NOT NULL,
	"personality" text DEFAULT '' NOT NULL,
	"speaks" text[] NOT NULL,
	"explains_in" text[] DEFAULT '{}'::text[] NOT NULL,
	"correction_style" text DEFAULT 'gentle' NOT NULL,
	"voice_provider" text,
	"voice_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "guru_id" uuid;--> statement-breakpoint
ALTER TABLE "guru_skills" ADD CONSTRAINT "guru_skills_guru_id_gurus_id_fk" FOREIGN KEY ("guru_id") REFERENCES "public"."gurus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gurus_preset_id" ON "gurus" USING btree ("preset_id") WHERE "gurus"."origin" = 'preset';--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_guru_id_gurus_id_fk" FOREIGN KEY ("guru_id") REFERENCES "public"."gurus"("id") ON DELETE set null ON UPDATE no action;