CREATE TABLE "run_events" (
	"run_id" text NOT NULL,
	"seq" integer NOT NULL,
	"at" bigint NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "run_events_run_id_seq_pk" PRIMARY KEY("run_id","seq")
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" text PRIMARY KEY NOT NULL,
	"canvas_id" text NOT NULL,
	"page_id" text,
	"kind" text NOT NULL,
	"agent" text NOT NULL,
	"owner_id" text,
	"owner_name" text NOT NULL,
	"state" text NOT NULL,
	"title" text NOT NULL,
	"frame_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text,
	"effort" text,
	"provider" text,
	"attempt" integer DEFAULT 1 NOT NULL,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"cost_usd" double precision,
	"error" text,
	"created_at" bigint NOT NULL,
	"started_at" bigint,
	"ended_at" bigint,
	"task_id" text,
	"chat_message_id" text,
	"agent_run_id" text
);
--> statement-breakpoint
CREATE INDEX "runs_canvas_idx" ON "runs" USING btree ("canvas_id","created_at");--> statement-breakpoint
CREATE INDEX "runs_state_idx" ON "runs" USING btree ("state");--> statement-breakpoint
CREATE INDEX "runs_task_idx" ON "runs" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "runs_chat_message_idx" ON "runs" USING btree ("chat_message_id");