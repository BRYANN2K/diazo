ALTER TABLE "chat_messages" ADD COLUMN "context" jsonb;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "design" jsonb;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "thread_id" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "progress" jsonb;