CREATE TYPE "public"."ai_usage_kind" AS ENUM('grade', 'generate_more');--> statement-breakpoint
CREATE TYPE "public"."question_type" AS ENUM('multiple_choice', 'short_answer');--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"kind" "ai_usage_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attempts" ALTER COLUMN "selected_index" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "answer_index" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "answer_text" text;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "score" integer;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "feedback" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "type" "question_type" DEFAULT 'multiple_choice' NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "model_answer" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "key_points" jsonb;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_user_kind_idx" ON "ai_usage" USING btree ("user_id","kind","created_at");