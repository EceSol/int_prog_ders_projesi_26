CREATE TABLE "media_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_comments_body_check" CHECK (char_length("media_comments"."body") between 1 and 1000)
);
--> statement-breakpoint
CREATE TABLE "media_likes" (
	"event_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "media_likes_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "media_photos" (
	"event_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"small_key" uuid DEFAULT gen_random_uuid() NOT NULL,
	"medium_key" uuid DEFAULT gen_random_uuid() NOT NULL,
	"small_width" integer,
	"small_height" integer,
	"width" integer,
	"height" integer,
	CONSTRAINT "media_photos_post_id_position_pk" PRIMARY KEY("post_id","position"),
	CONSTRAINT "media_photos_fileId_unique" UNIQUE("file_id"),
	CONSTRAINT "media_photos_smallKey_unique" UNIQUE("small_key"),
	CONSTRAINT "media_photos_mediumKey_unique" UNIQUE("medium_key"),
	CONSTRAINT "media_photos_position_check" CHECK ("media_photos"."position" >= 0 and "media_photos"."position" < 6),
	CONSTRAINT "media_photos_dimensions_check" CHECK (num_nonnulls("media_photos"."small_width", "media_photos"."small_height", "media_photos"."width", "media_photos"."height") = 0 or (
        num_nonnulls("media_photos"."small_width", "media_photos"."small_height", "media_photos"."width", "media_photos"."height") = 4 and
        "media_photos"."small_width" between 1 and 480 and "media_photos"."small_height" between 1 and 480 and
        "media_photos"."width" between "media_photos"."small_width" and 1200 and "media_photos"."height" between "media_photos"."small_height" and 1200))
);
--> statement-breakpoint
CREATE TABLE "media_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"description" text NOT NULL,
	"album" text,
	"team_id" uuid,
	"visibility" text NOT NULL,
	"video_url" text,
	"approved_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_posts_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "media_posts_visibility_check" CHECK ("media_posts"."visibility" in ('event', 'public')),
	CONSTRAINT "media_posts_description_check" CHECK (char_length("media_posts"."description") between 1 and 3000),
	CONSTRAINT "media_posts_album_check" CHECK (char_length("media_posts"."album") between 1 and 80),
	CONSTRAINT "media_posts_video_check" CHECK (char_length("media_posts"."video_url") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "media_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_reports_once_key" UNIQUE("post_id","reporter_id"),
	CONSTRAINT "media_reports_reason_check" CHECK (char_length("media_reports"."reason") between 5 and 500)
);
--> statement-breakpoint
CREATE TABLE "media_tags" (
	"event_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"event_role_id" uuid NOT NULL,
	CONSTRAINT "media_tags_post_id_event_role_id_pk" PRIMARY KEY("post_id","event_role_id")
);
--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_purpose_check";--> statement-breakpoint
ALTER TABLE "media_comments" ADD CONSTRAINT "media_comments_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_comments" ADD CONSTRAINT "media_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_comments" ADD CONSTRAINT "media_comments_post_fk" FOREIGN KEY ("event_id","post_id") REFERENCES "public"."media_posts"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_likes" ADD CONSTRAINT "media_likes_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_likes" ADD CONSTRAINT "media_likes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_likes" ADD CONSTRAINT "media_likes_post_fk" FOREIGN KEY ("event_id","post_id") REFERENCES "public"."media_posts"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_photos" ADD CONSTRAINT "media_photos_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_photos" ADD CONSTRAINT "media_photos_post_fk" FOREIGN KEY ("event_id","post_id") REFERENCES "public"."media_posts"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_photos" ADD CONSTRAINT "media_photos_file_fk" FOREIGN KEY ("event_id","file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_posts" ADD CONSTRAINT "media_posts_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_posts" ADD CONSTRAINT "media_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_posts" ADD CONSTRAINT "media_posts_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_reports" ADD CONSTRAINT "media_reports_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_reports" ADD CONSTRAINT "media_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_reports" ADD CONSTRAINT "media_reports_post_fk" FOREIGN KEY ("event_id","post_id") REFERENCES "public"."media_posts"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_tags" ADD CONSTRAINT "media_tags_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_tags" ADD CONSTRAINT "media_tags_post_fk" FOREIGN KEY ("event_id","post_id") REFERENCES "public"."media_posts"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_tags" ADD CONSTRAINT "media_tags_role_fk" FOREIGN KEY ("event_id","event_role_id") REFERENCES "public"."event_roles"("event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_comments_post_idx" ON "media_comments" USING btree ("post_id","created_at","id");--> statement-breakpoint
CREATE INDEX "media_posts_feed_idx" ON "media_posts" USING btree ("event_id","created_at","id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "media_posts_public_idx" ON "media_posts" USING btree ("created_at","id") WHERE visibility = 'public' and approved_at is not null and hidden_at is null and deleted_at is null;--> statement-breakpoint
CREATE INDEX "media_reports_event_idx" ON "media_reports" USING btree ("event_id","created_at","id");--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_purpose_check" CHECK ("files"."purpose" in ('transcript', 'theme_image', 'sponsor_logo', 'training_material', 'team_logo', 'game_image', 'media_photo', 'game_build', 'certificate'));