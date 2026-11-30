CREATE TABLE "set_asides" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text DEFAULT 'set_aside' NOT NULL,
	"name" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
