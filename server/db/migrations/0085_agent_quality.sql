ALTER TABLE "canvases" ADD COLUMN "thumbnail_frame_id" text;--> statement-breakpoint
ALTER TABLE "webhooks" ADD COLUMN "canvas_id" text;--> statement-breakpoint
ALTER TABLE "webhooks" ADD COLUMN "created_by_agent" text;