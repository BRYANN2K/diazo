CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"canvas_id" text NOT NULL,
	"page_id" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"author_name" text NOT NULL,
	"author_user_id" text,
	"created_at" bigint NOT NULL,
	"sent_at" bigint,
	"done_at" bigint
);
--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "ink" jsonb;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "intent" text;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "targets" jsonb;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "refs" jsonb;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "review_id" text;--> statement-breakpoint
CREATE INDEX "reviews_canvas_idx" ON "reviews" USING btree ("canvas_id");