CREATE TABLE "game_version_files" (
	"event_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"path" text NOT NULL,
	"storage_key" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	CONSTRAINT "game_version_files_version_id_path_pk" PRIMARY KEY("version_id","path"),
	CONSTRAINT "game_version_files_storageKey_unique" UNIQUE("storage_key"),
	CONSTRAINT "game_version_files_size_check" CHECK ("game_version_files"."size_bytes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "status_detail" text;--> statement-breakpoint
ALTER TABLE "game_version_files" ADD CONSTRAINT "game_version_files_version_fk" FOREIGN KEY ("event_id","version_id") REFERENCES "public"."game_versions"("event_id","id") ON DELETE no action ON UPDATE no action;