CREATE TABLE "weekly_aims" (
	"week_start" date PRIMARY KEY NOT NULL,
	"category" text,
	"amount" numeric(14, 2) NOT NULL,
	"plan_if" text,
	"plan_then" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "login_attempts" ADD COLUMN "ip_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "note" text;