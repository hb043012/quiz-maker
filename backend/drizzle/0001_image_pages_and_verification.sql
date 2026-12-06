ALTER TABLE "document_pages" ADD COLUMN "image" "bytea";--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "dropped_question_count" integer DEFAULT 0 NOT NULL;