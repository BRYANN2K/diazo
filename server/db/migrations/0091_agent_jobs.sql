CREATE TABLE "agent_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"owner" text NOT NULL,
	"token_hash" text NOT NULL,
	"state" jsonb,
	"last_call" jsonb,
	"progress" integer DEFAULT 0 NOT NULL,
	"created_at" bigint NOT NULL,
	"ended_at" bigint
);
--> statement-breakpoint
CREATE INDEX "agent_jobs_run_idx" ON "agent_jobs" USING btree ("run_id");