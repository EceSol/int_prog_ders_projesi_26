CREATE TABLE "budget_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "budget_categories_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "budget_categories_event_name_key" UNIQUE("event_id","name"),
	CONSTRAINT "budget_categories_name_check" CHECK (char_length(trim("budget_categories"."name")) between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "budget_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"planned_kurus" bigint NOT NULL,
	"actual_kurus" bigint NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "budget_items_kind_check" CHECK ("budget_items"."kind" in ('income', 'expense')),
	CONSTRAINT "budget_items_amount_check" CHECK ("budget_items"."planned_kurus" between 0 and 1000000000000 and "budget_items"."actual_kurus" between 0 and 1000000000000),
	CONSTRAINT "budget_items_date_check" CHECK ("budget_items"."date" between '2020-01-01' and '2100-12-31')
);
--> statement-breakpoint
CREATE TABLE "inventory_resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"quantity" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "inventory_resources_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "inventory_resources_kind_check" CHECK ("inventory_resources"."kind" in ('equipment', 'computer', 'workspace')),
	CONSTRAINT "inventory_resources_quantity_check" CHECK ("inventory_resources"."quantity" between 0 and 1000000)
);
--> statement-breakpoint
CREATE TABLE "meals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"headcount" integer NOT NULL,
	"menu" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "meals_headcount_check" CHECK ("meals"."headcount" between 0 and 1000000)
);
--> statement-breakpoint
CREATE TABLE "organizer_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"assignee_role_id" uuid,
	"due_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'todo' NOT NULL,
	CONSTRAINT "organizer_tasks_status_check" CHECK ("organizer_tasks"."status" in ('todo', 'doing', 'done'))
);
--> statement-breakpoint
CREATE TABLE "resource_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"returned_at" timestamp with time zone,
	CONSTRAINT "resource_allocations_quantity_check" CHECK ("resource_allocations"."quantity" between 1 and 1000000)
);
--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_items" ADD CONSTRAINT "budget_items_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_items" ADD CONSTRAINT "budget_items_category_fk" FOREIGN KEY ("event_id","category_id") REFERENCES "public"."budget_categories"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_resources" ADD CONSTRAINT "inventory_resources_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meals" ADD CONSTRAINT "meals_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizer_tasks" ADD CONSTRAINT "organizer_tasks_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_roles" ADD CONSTRAINT "event_roles_event_id_key" UNIQUE("event_id","id");--> statement-breakpoint
ALTER TABLE "organizer_tasks" ADD CONSTRAINT "organizer_tasks_assignee_fk" FOREIGN KEY ("event_id","assignee_role_id") REFERENCES "public"."event_roles"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_resource_fk" FOREIGN KEY ("event_id","resource_id") REFERENCES "public"."inventory_resources"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budget_items_event_category_idx" ON "budget_items" USING btree ("event_id","category_id");--> statement-breakpoint
CREATE INDEX "meals_event_starts_idx" ON "meals" USING btree ("event_id","starts_at");--> statement-breakpoint
CREATE INDEX "organizer_tasks_event_assignee_idx" ON "organizer_tasks" USING btree ("event_id","assignee_role_id");--> statement-breakpoint
CREATE INDEX "resource_allocations_event_resource_idx" ON "resource_allocations" USING btree ("event_id","resource_id");--> statement-breakpoint
CREATE INDEX "resource_allocations_event_team_idx" ON "resource_allocations" USING btree ("event_id","team_id");
