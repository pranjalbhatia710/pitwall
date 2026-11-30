ALTER TABLE "transactions" ADD COLUMN "reviewed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Start the review queue fresh: older charges count as already looked at.
UPDATE "transactions" SET "reviewed" = true WHERE "date" < CURRENT_DATE - INTERVAL '3 days';
