CREATE TABLE "agent_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"favorites" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_pick" jsonb,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "route" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "route_agent" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "route" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "route_agent" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "held_task" text;