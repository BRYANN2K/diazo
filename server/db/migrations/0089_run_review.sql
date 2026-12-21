CREATE TABLE "run_frames" (
	"run_id" text NOT NULL,
	"frame_id" text NOT NULL,
	"canvas_id" text NOT NULL,
	"name" text NOT NULL,
	"created" boolean DEFAULT false NOT NULL,
	"before_version_id" text,
	"after_version_id" text,
	"executions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decision" text DEFAULT 'pending' NOT NULL,
	"decided_by" text,
	"decided_by_name" text,
	"decided_at" bigint,
	"removed" jsonb,
	"touched_at" bigint NOT NULL,
	CONSTRAINT "run_frames_run_id_frame_id_pk" PRIMARY KEY("run_id","frame_id")
);
--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "outcome" text;--> statement-breakpoint
CREATE INDEX "run_frames_frame_idx" ON "run_frames" USING btree ("frame_id");--> statement-breakpoint
CREATE INDEX "run_frames_canvas_idx" ON "run_frames" USING btree ("canvas_id");