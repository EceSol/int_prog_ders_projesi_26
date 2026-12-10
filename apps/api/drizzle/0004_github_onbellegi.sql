CREATE TABLE "github_profiles" (
	"username" text PRIMARY KEY NOT NULL,
	"summary" jsonb,
	"fetched_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone NOT NULL,
	"last_error" text
);
