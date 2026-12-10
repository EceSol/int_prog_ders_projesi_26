CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_provider_account_key" UNIQUE("provider_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "one_time_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "one_time_tokens_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "one_time_tokens_purpose_check" CHECK ("one_time_tokens"."purpose" in ('applicant_sign_in', 'account_activation', 'password_reset'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"scope" text DEFAULT 'full' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token"),
	CONSTRAINT "sessions_scope_check" CHECK ("sessions"."scope" in ('applicant', 'full'))
);
--> statement-breakpoint
CREATE TABLE "sign_in_failures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"name" text NOT NULL,
	"image" text,
	"bio" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_status_check" CHECK ("users"."status" in ('pending', 'active', 'disabled')),
	CONSTRAINT "users_email_lowercase" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_quotas" (
	"event_id" uuid NOT NULL,
	"category" text NOT NULL,
	"capacity" integer NOT NULL,
	"waitlist_capacity" integer DEFAULT 0 NOT NULL,
	"occupied" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_quotas_event_id_category_pk" PRIMARY KEY("event_id","category"),
	CONSTRAINT "category_quotas_category_check" CHECK ("category_quotas"."category" in ('programmer', 'designer')),
	CONSTRAINT "category_quotas_occupied_check" CHECK ("category_quotas"."occupied" >= 0 and "category_quotas"."occupied" <= "category_quotas"."capacity"),
	CONSTRAINT "category_quotas_capacity_check" CHECK ("category_quotas"."capacity" >= 0 and "category_quotas"."waitlist_capacity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "event_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_roles_user_event_role_key" UNIQUE("user_id","event_id","role"),
	CONSTRAINT "event_roles_role_check" CHECK ("event_roles"."role" in ('organizer', 'instructor', 'assistant', 'jury', 'participant'))
);
--> statement-breakpoint
CREATE TABLE "event_settings" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"active_theme_version_id" uuid,
	"allowed_email_domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"evaluators_per_application" smallint DEFAULT 2 NOT NULL,
	"score_threshold" smallint DEFAULT 0 NOT NULL,
	"score_gap_alert" smallint DEFAULT 30 NOT NULL,
	"priority_class_years" smallint[] DEFAULT '{2,3}'::smallint[] NOT NULL,
	"priority_class_points" smallint DEFAULT 5 NOT NULL,
	"previous_rejection_points" smallint DEFAULT 5 NOT NULL,
	"tie_breakers" text[] DEFAULT '{priority,gpa,submitted_at}'::text[] NOT NULL,
	"selection_results_at" timestamp with time zone,
	"show_waitlist_rank" boolean DEFAULT false NOT NULL,
	"invitation_hours" smallint DEFAULT 72 NOT NULL,
	"min_response_hours" smallint DEFAULT 24 NOT NULL,
	"auto_invite_waitlist" boolean DEFAULT true NOT NULL,
	"last_waitlist_invite_at" timestamp with time zone,
	"last_response_at" timestamp with time zone,
	"attendance_threshold" smallint DEFAULT 70 NOT NULL,
	"late_counts_as_percent" smallint DEFAULT 50 NOT NULL,
	"excused_leaves_denominator" boolean DEFAULT true NOT NULL,
	"creative_input_deadline" timestamp with time zone,
	"team_count" smallint DEFAULT 8 NOT NULL,
	"programmers_per_team" smallint DEFAULT 2 NOT NULL,
	"designers_per_team" smallint DEFAULT 1 NOT NULL,
	"jury_results_at" timestamp with time zone,
	"voting_starts_at" timestamp with time zone,
	"voting_ends_at" timestamp with time zone,
	"user_storage_limit_bytes" bigint DEFAULT 524288000 NOT NULL,
	"event_storage_limit_bytes" bigint DEFAULT 10737418240 NOT NULL,
	"max_game_build_bytes" bigint DEFAULT 209715200 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_settings_percent_check" CHECK ("event_settings"."attendance_threshold" between 0 and 100 and "event_settings"."late_counts_as_percent" between 0 and 100 and "event_settings"."score_threshold" between 0 and 100),
	CONSTRAINT "event_settings_positive_check" CHECK ("event_settings"."evaluators_per_application" >= 1 and "event_settings"."invitation_hours" >= 1 and "event_settings"."min_response_hours" >= 1 and "event_settings"."priority_class_points" >= 0 and "event_settings"."previous_rejection_points" >= 0),
	CONSTRAINT "event_settings_team_check" CHECK ("event_settings"."team_count" >= 1 and "event_settings"."programmers_per_team" >= 0 and "event_settings"."designers_per_team" >= 0 and "event_settings"."programmers_per_team" + "event_settings"."designers_per_team" >= 1),
	CONSTRAINT "event_settings_waitlist_dates_check" CHECK ("event_settings"."last_waitlist_invite_at" is null or "event_settings"."last_response_at" is null or "event_settings"."last_waitlist_invite_at" < "event_settings"."last_response_at"),
	CONSTRAINT "event_settings_voting_check" CHECK ("event_settings"."voting_starts_at" is null or "event_settings"."voting_ends_at" is null or "event_settings"."voting_starts_at" < "event_settings"."voting_ends_at")
);
--> statement-breakpoint
CREATE TABLE "event_stages" (
	"event_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_stages_event_id_stage_pk" PRIMARY KEY("event_id","stage"),
	CONSTRAINT "event_stages_stage_check" CHECK ("event_stages"."stage" in ('application', 'training', 'jam', 'results')),
	CONSTRAINT "event_stages_range_check" CHECK ("event_stages"."starts_at" < "event_stages"."ends_at")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"year" smallint NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"contact_email" text,
	"rules" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_slug_unique" UNIQUE("slug"),
	CONSTRAINT "events_status_check" CHECK ("events"."status" in ('draft', 'published', 'archived')),
	CONSTRAINT "events_year_check" CHECK ("events"."year" between 2020 and 2100)
);
--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"area" text NOT NULL,
	"status" text DEFAULT 'quarantined' NOT NULL,
	"original_name" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"scanned_at" timestamp with time zone,
	"scan_detail" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_storageKey_unique" UNIQUE("storage_key"),
	CONSTRAINT "files_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "files_purpose_check" CHECK ("files"."purpose" in ('transcript', 'theme_image', 'sponsor_logo', 'training_material', 'team_logo', 'game_image', 'game_build', 'certificate')),
	CONSTRAINT "files_area_check" CHECK ("files"."area" in ('private', 'public', 'games')),
	CONSTRAINT "files_status_check" CHECK ("files"."status" in ('quarantined', 'clean', 'rejected', 'scan_failed')),
	CONSTRAINT "files_size_check" CHECK ("files"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "sponsors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"tier" text DEFAULT '' NOT NULL,
	"website_url" text,
	"logo_file_id" uuid,
	"support_kind" text DEFAULT 'in_kind' NOT NULL,
	"amount_kurus" bigint,
	"support_note" text DEFAULT '' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sponsors_support_kind_check" CHECK ("sponsors"."support_kind" in ('cash', 'in_kind')),
	CONSTRAINT "sponsors_amount_check" CHECK ("sponsors"."amount_kurus" is null or "sponsors"."amount_kurus" >= 0)
);
--> statement-breakpoint
CREATE TABLE "storage_usage" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"used_bytes" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "storage_usage_event_id_user_id_pk" PRIMARY KEY("event_id","user_id"),
	CONSTRAINT "storage_usage_check" CHECK ("storage_usage"."used_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "theme_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"tokens" jsonb NOT NULL,
	"logo_file_id" uuid,
	"cover_file_id" uuid,
	"background_file_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "theme_versions_event_version_key" UNIQUE("event_id","version"),
	CONSTRAINT "theme_versions_event_id_key" UNIQUE("event_id","id")
);
--> statement-breakpoint
CREATE TABLE "application_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "applications_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"event_id" uuid NOT NULL,
	"applicant_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"category" text,
	"full_name" text,
	"student_no" text,
	"phone" text,
	"email" text NOT NULL,
	"faculty_id" uuid,
	"department_id" uuid,
	"class_year" smallint,
	"gpa" numeric(3, 2),
	"transcript_file_id" uuid,
	"github_username" text,
	"portfolio_url" text,
	"experience" text,
	"technologies" text[] DEFAULT '{}'::text[] NOT NULL,
	"motivation" text,
	"form_version_id" uuid,
	"extra_answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"consent_version" text,
	"consent_at" timestamp with time zone,
	"student_verified_at" timestamp with time zone,
	"student_verified_by" uuid,
	"verified_file_id" uuid,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applications_event_applicant_key" UNIQUE("event_id","applicant_id"),
	CONSTRAINT "applications_event_student_no_key" UNIQUE("event_id","student_no"),
	CONSTRAINT "applications_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "applications_status_check" CHECK ("applications"."status" in ('draft', 'submitted', 'ineligible', 'verified', 'in_review', 'selected', 'waitlisted', 'rejected', 'invited', 'confirmed', 'declined', 'expired', 'quota_filled', 'withdrawn', 'left', 'cancelled')),
	CONSTRAINT "applications_category_check" CHECK ("applications"."category" in ('programmer', 'designer')),
	CONSTRAINT "applications_gpa_check" CHECK ("applications"."gpa" between 0 and 4),
	CONSTRAINT "applications_class_year_check" CHECK ("applications"."class_year" between 0 and 6),
	CONSTRAINT "applications_complete_check" CHECK ("applications"."status" in ('draft', 'withdrawn') or num_nulls("applications"."category", "applications"."full_name", "applications"."student_no", "applications"."phone", "applications"."faculty_id", "applications"."department_id", "applications"."class_year", "applications"."gpa", "applications"."transcript_file_id", "applications"."consent_at", "applications"."submitted_at") = 0),
	CONSTRAINT "applications_verified_check" CHECK ("applications"."status" in ('draft', 'submitted', 'ineligible', 'withdrawn') or ("applications"."student_verified_at" is not null and "applications"."verified_file_id" is not null and "applications"."verified_file_id" = "applications"."transcript_file_id"))
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"faculty_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "departments_faculty_name_key" UNIQUE("faculty_id","name"),
	CONSTRAINT "departments_faculty_id_key" UNIQUE("faculty_id","id")
);
--> statement-breakpoint
CREATE TABLE "document_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"fulfilled_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faculties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "faculties_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "form_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"form_version_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"help_text" text DEFAULT '' NOT NULL,
	"type" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "form_fields_version_key_key" UNIQUE("form_version_id","key"),
	CONSTRAINT "form_fields_type_check" CHECK ("form_fields"."type" in ('short_text', 'long_text', 'number', 'select', 'multi_select', 'checkbox', 'url'))
);
--> statement-breakpoint
CREATE TABLE "form_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "form_versions_event_version_key" UNIQUE("event_id","version"),
	CONSTRAINT "form_versions_event_id_key" UNIQUE("event_id","id")
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"attempt" smallint DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"sent_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"deadline_version" smallint DEFAULT 1 NOT NULL,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_application_attempt_key" UNIQUE("application_id","attempt"),
	CONSTRAINT "invitations_status_check" CHECK ("invitations"."status" in ('pending', 'accepted', 'declined', 'expired', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"category" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "participants_applicationId_unique" UNIQUE("application_id"),
	CONSTRAINT "participants_event_user_key" UNIQUE("event_id","user_id"),
	CONSTRAINT "participants_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "participants_category_check" CHECK ("participants"."category" in ('programmer', 'designer')),
	CONSTRAINT "participants_status_check" CHECK ("participants"."status" in ('active', 'left', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"set_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"min_score" smallint DEFAULT 0 NOT NULL,
	"max_score" smallint DEFAULT 10 NOT NULL,
	"weight" smallint NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "criteria_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "criteria_set_name_key" UNIQUE("set_id","name"),
	CONSTRAINT "criteria_weight_check" CHECK ("criteria"."weight" between 1 and 100),
	CONSTRAINT "criteria_range_check" CHECK ("criteria"."min_score" >= 0 and "criteria"."min_score" < "criteria"."max_score")
);
--> statement-breakpoint
CREATE TABLE "criteria_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"locked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "criteria_sets_event_kind_version_key" UNIQUE("event_id","kind","version"),
	CONSTRAINT "criteria_sets_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "criteria_sets_kind_check" CHECK ("criteria_sets"."kind" in ('selection', 'jury')),
	CONSTRAINT "criteria_sets_status_check" CHECK ("criteria_sets"."status" in ('draft', 'active', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "evaluation_scores" (
	"event_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"criterion_id" uuid NOT NULL,
	"score" smallint NOT NULL,
	CONSTRAINT "evaluation_scores_assignment_id_criterion_id_pk" PRIMARY KEY("assignment_id","criterion_id")
);
--> statement-breakpoint
CREATE TABLE "evaluator_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"evaluator_id" uuid NOT NULL,
	"criteria_set_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"private_note" text DEFAULT '' NOT NULL,
	"recused_reason" text,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluator_assignments_unique_key" UNIQUE("application_id","evaluator_id","criteria_set_id"),
	CONSTRAINT "evaluator_assignments_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "evaluator_assignments_status_check" CHECK ("evaluator_assignments"."status" in ('pending', 'submitted', 'recused'))
);
--> statement-breakpoint
CREATE TABLE "selection_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"list_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"category" text NOT NULL,
	"outcome" text NOT NULL,
	"rank" integer NOT NULL,
	"score" numeric(6, 2) NOT NULL,
	"breakdown" jsonb NOT NULL,
	"is_manual" boolean DEFAULT false NOT NULL,
	"manual_reason" text,
	CONSTRAINT "selection_entries_list_application_key" UNIQUE("list_id","application_id"),
	CONSTRAINT "selection_entries_list_rank_key" UNIQUE("list_id","category","rank"),
	CONSTRAINT "selection_entries_category_check" CHECK ("selection_entries"."category" in ('programmer', 'designer')),
	CONSTRAINT "selection_entries_outcome_check" CHECK ("selection_entries"."outcome" in ('selected', 'waitlisted', 'rejected')),
	CONSTRAINT "selection_entries_manual_check" CHECK (not "selection_entries"."is_manual" or "selection_entries"."manual_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "selection_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"criteria_set_id" uuid NOT NULL,
	"reason" text,
	"created_by" uuid NOT NULL,
	"finalized_by" uuid,
	"finalized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "selection_lists_event_version_key" UNIQUE("event_id","version"),
	CONSTRAINT "selection_lists_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "selection_lists_status_check" CHECK ("selection_lists"."status" in ('draft', 'final', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "attendance_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"changed_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"status" text NOT NULL,
	"method" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_records_session_participant_key" UNIQUE("session_id","participant_id"),
	CONSTRAINT "attendance_records_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "attendance_records_status_check" CHECK ("attendance_records"."status" in ('present', 'late', 'excused', 'absent')),
	CONSTRAINT "attendance_records_method_check" CHECK ("attendance_records"."method" in ('qr', 'manual'))
);
--> statement-breakpoint
CREATE TABLE "attendance_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"training_id" uuid NOT NULL,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"late_after_minutes" smallint DEFAULT 10 NOT NULL,
	"qr_open_until" timestamp with time zone,
	"qr_rotation_seconds" smallint DEFAULT 30 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_sessions_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "attendance_sessions_range_check" CHECK ("attendance_sessions"."starts_at" < "attendance_sessions"."ends_at"),
	CONSTRAINT "attendance_sessions_rotation_check" CHECK ("attendance_sessions"."qr_rotation_seconds" between 10 and 120)
);
--> statement-breakpoint
CREATE TABLE "earning_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"earning_id" uuid NOT NULL,
	"previous_minutes" integer NOT NULL,
	"new_minutes" integer NOT NULL,
	"delta_kurus" bigint NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "earnings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"training_staff_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"planned_minutes" integer NOT NULL,
	"actual_minutes" integer,
	"approved_minutes" integer,
	"hourly_rate_kurus" bigint,
	"amount_kurus" bigint,
	"status" text DEFAULT 'pending' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"payment_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "earnings_trainingStaffId_unique" UNIQUE("training_staff_id"),
	CONSTRAINT "earnings_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "earnings_status_check" CHECK ("earnings"."status" in ('pending', 'approved', 'paid')),
	CONSTRAINT "earnings_approved_check" CHECK ("earnings"."status" = 'pending' or num_nulls("earnings"."approved_minutes", "earnings"."hourly_rate_kurus", "earnings"."amount_kurus", "earnings"."approved_by", "earnings"."approved_at") = 0),
	CONSTRAINT "earnings_paid_check" CHECK ("earnings"."status" <> 'paid' or "earnings"."paid_at" is not null),
	CONSTRAINT "earnings_minutes_check" CHECK ("earnings"."planned_minutes" >= 0 and coalesce("earnings"."actual_minutes", 0) >= 0 and coalesce("earnings"."approved_minutes", 0) >= 0)
);
--> statement-breakpoint
CREATE TABLE "rate_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"role" text NOT NULL,
	"user_id" uuid,
	"training_id" uuid,
	"hourly_rate_kurus" bigint NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "rate_cards_role_check" CHECK ("rate_cards"."role" in ('instructor', 'assistant')),
	CONSTRAINT "rate_cards_amount_check" CHECK ("rate_cards"."hourly_rate_kurus" >= 0)
);
--> statement-breakpoint
CREATE TABLE "training_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"training_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_feedback_unique_key" UNIQUE("training_id","participant_id"),
	CONSTRAINT "training_feedback_rating_check" CHECK ("training_feedback"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "training_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"training_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"url" text,
	"file_id" uuid,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_materials_kind_check" CHECK ("training_materials"."kind" in ('note', 'slides', 'pdf', 'source_code', 'video', 'link')),
	CONSTRAINT "training_materials_content_check" CHECK (num_nonnulls("training_materials"."body", "training_materials"."url", "training_materials"."file_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "training_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"training_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"answer" text,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "training_staff" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"training_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "training_staff_training_user_key" UNIQUE("training_id","user_id"),
	CONSTRAINT "training_staff_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "training_staff_role_check" CHECK ("training_staff"."role" in ('instructor', 'assistant'))
);
--> statement-breakpoint
CREATE TABLE "trainings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trainings_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "trainings_status_check" CHECK ("trainings"."status" in ('planned', 'completed', 'cancelled')),
	CONSTRAINT "trainings_range_check" CHECK ("trainings"."starts_at" < "trainings"."ends_at")
);
--> statement-breakpoint
CREATE TABLE "award_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'jury' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "award_categories_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "award_categories_event_name_key" UNIQUE("event_id","name"),
	CONSTRAINT "award_categories_kind_check" CHECK ("award_categories"."kind" in ('jury', 'public'))
);
--> statement-breakpoint
CREATE TABLE "awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"rank" smallint DEFAULT 1 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "awards_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "awards_category_rank_key" UNIQUE("category_id","rank"),
	CONSTRAINT "awards_category_game_key" UNIQUE("category_id","game_id")
);
--> statement-breakpoint
CREATE TABLE "creative_input_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"count" smallint DEFAULT 1 NOT NULL,
	"max_length" smallint DEFAULT 40 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "creative_input_types_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "creative_input_types_kind_check" CHECK ("creative_input_types"."kind" in ('concept', 'color', 'sentence')),
	CONSTRAINT "creative_input_types_count_check" CHECK ("creative_input_types"."count" between 1 and 10)
);
--> statement-breakpoint
CREATE TABLE "creative_inputs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"slot" smallint NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creative_inputs_slot_key" UNIQUE("participant_id","type_id","slot"),
	CONSTRAINT "creative_inputs_slot_check" CHECK ("creative_inputs"."slot" >= 1)
);
--> statement-breakpoint
CREATE TABLE "deadline_extensions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team_id" uuid,
	"new_deadline" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devlogs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_screenshots" (
	"event_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "game_screenshots_game_id_file_id_pk" PRIMARY KEY("game_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "game_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'processing' NOT NULL,
	"build_file_id" uuid,
	"download_url" text,
	"is_playable_in_browser" boolean DEFAULT false NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"is_final" boolean DEFAULT false NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"submitted_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "game_versions_game_version_key" UNIQUE("game_id","version"),
	CONSTRAINT "game_versions_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "game_versions_status_check" CHECK ("game_versions"."status" in ('processing', 'ready', 'invalid')),
	CONSTRAINT "game_versions_source_check" CHECK (num_nonnulls("game_versions"."build_file_id", "game_versions"."download_url") >= 1)
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"genre" text DEFAULT '' NOT NULL,
	"engine" text DEFAULT '' NOT NULL,
	"technologies" text[] DEFAULT '{}'::text[] NOT NULL,
	"cover_file_id" uuid,
	"video_url" text,
	"source_url" text,
	"instructions" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "games_teamId_unique" UNIQUE("team_id"),
	CONSTRAINT "games_slug_unique" UNIQUE("slug"),
	CONSTRAINT "games_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "games_status_check" CHECK ("games"."status" in ('draft', 'published', 'unpublished'))
);
--> statement-breakpoint
CREATE TABLE "jams" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"theme_title" text DEFAULT '' NOT NULL,
	"theme_description" text DEFAULT '' NOT NULL,
	"reveal_at" timestamp with time zone NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"submission_deadline" timestamp with time zone NOT NULL,
	"rules" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jams_range_check" CHECK ("jams"."starts_at" < "jams"."submission_deadline" and "jams"."reveal_at" < "jams"."submission_deadline")
);
--> statement-breakpoint
CREATE TABLE "jury_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"game_version_id" uuid NOT NULL,
	"juror_id" uuid NOT NULL,
	"criteria_set_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"feedback" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jury_evaluations_unique_key" UNIQUE("game_version_id","juror_id","criteria_set_id"),
	CONSTRAINT "jury_evaluations_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "jury_evaluations_status_check" CHECK ("jury_evaluations"."status" in ('draft', 'submitted'))
);
--> statement-breakpoint
CREATE TABLE "jury_scores" (
	"event_id" uuid NOT NULL,
	"evaluation_id" uuid NOT NULL,
	"criterion_id" uuid NOT NULL,
	"score" smallint NOT NULL,
	CONSTRAINT "jury_scores_evaluation_id_criterion_id_pk" PRIMARY KEY("evaluation_id","criterion_id")
);
--> statement-breakpoint
CREATE TABLE "public_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"voter_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_votes_category_voter_key" UNIQUE("category_id","voter_id")
);
--> statement-breakpoint
CREATE TABLE "support_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assignee_id" uuid,
	"resolution" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_tickets_status_check" CHECK ("support_tickets"."status" in ('open', 'in_progress', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "team_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"from_team_id" uuid,
	"to_team_id" uuid,
	"reason" text NOT NULL,
	"changed_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_generations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'preview' NOT NULL,
	"seed" text NOT NULL,
	"rules" jsonb NOT NULL,
	"roster_hash" text NOT NULL,
	"preview" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	CONSTRAINT "team_generations_event_version_key" UNIQUE("event_id","version"),
	CONSTRAINT "team_generations_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "team_generations_status_check" CHECK ("team_generations"."status" in ('preview', 'approved', 'discarded'))
);
--> statement-breakpoint
CREATE TABLE "team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"category" text NOT NULL,
	"duty" text DEFAULT '' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	CONSTRAINT "team_members_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "team_members_category_check" CHECK ("team_members"."category" in ('programmer', 'designer'))
);
--> statement-breakpoint
CREATE TABLE "team_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"assignee_id" uuid,
	"status" text DEFAULT 'todo' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_tasks_status_check" CHECK ("team_tasks"."status" in ('todo', 'doing', 'done'))
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"generation_id" uuid NOT NULL,
	"number" smallint NOT NULL,
	"name" text NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"logo_file_id" uuid,
	"repository_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teams_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "teams_event_number_key" UNIQUE("event_id","number"),
	CONSTRAINT "teams_event_name_key" UNIQUE("event_id","name")
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"target_roles" text[] NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"send_email" boolean DEFAULT false NOT NULL,
	"publish_at" timestamp with time zone NOT NULL,
	"dispatched_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificate_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"min_attendance" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificate_templates_event_kind_version_key" UNIQUE("event_id","kind","version"),
	CONSTRAINT "certificate_templates_event_id_key" UNIQUE("event_id","id"),
	CONSTRAINT "certificate_templates_kind_check" CHECK ("certificate_templates"."kind" in ('participant', 'instructor', 'assistant', 'jury', 'award'))
);
--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"serial_no" text NOT NULL,
	"event_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"award_id" uuid,
	"holder_name" text NOT NULL,
	"file_id" uuid,
	"status" text DEFAULT 'valid' NOT NULL,
	"revoked_reason" text,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificates_serialNo_unique" UNIQUE("serial_no"),
	CONSTRAINT "certificates_unique_key" UNIQUE NULLS NOT DISTINCT("event_id","user_id","kind","award_id"),
	CONSTRAINT "certificates_kind_check" CHECK ("certificates"."kind" in ('participant', 'instructor', 'assistant', 'jury', 'award')),
	CONSTRAINT "certificates_status_check" CHECK ("certificates"."status" in ('valid', 'revoked')),
	CONSTRAINT "certificates_revoked_check" CHECK ("certificates"."status" = 'valid' or ("certificates"."revoked_at" is not null and "certificates"."revoked_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "email_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"user_id" uuid,
	"dedupe_key" text NOT NULL,
	"template_key" text NOT NULL,
	"to_email" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"last_error" text,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_deliveries_dedupeKey_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "email_deliveries_status_check" CHECK ("email_deliveries"."status" in ('queued', 'sending', 'accepted', 'failed', 'uncertain'))
);
--> statement-breakpoint
CREATE TABLE "email_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"key" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_templates_event_key_key" UNIQUE NULLS NOT DISTINCT("event_id","key")
);
--> statement-breakpoint
CREATE TABLE "event_archives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_archives_event_version_key" UNIQUE("event_id","version")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_id" uuid,
	"dedupe_key" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"link" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_user_dedupe_key" UNIQUE("user_id","dedupe_key"),
	CONSTRAINT "notifications_link_check" CHECK ("notifications"."link" is null or "notifications"."link" ~ '^/[^/]')
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"actor_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"reason" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "one_time_tokens" ADD CONSTRAINT "one_time_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_quotas" ADD CONSTRAINT "category_quotas_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_roles" ADD CONSTRAINT "event_roles_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_roles" ADD CONSTRAINT "event_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_roles" ADD CONSTRAINT "event_roles_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_theme_fk" FOREIGN KEY ("event_id","active_theme_version_id") REFERENCES "public"."theme_versions"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_stages" ADD CONSTRAINT "event_stages_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faqs" ADD CONSTRAINT "faqs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_logo_fk" FOREIGN KEY ("event_id","logo_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_usage" ADD CONSTRAINT "storage_usage_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_usage" ADD CONSTRAINT "storage_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_logo_fk" FOREIGN KEY ("event_id","logo_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_cover_fk" FOREIGN KEY ("event_id","cover_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_background_fk" FOREIGN KEY ("event_id","background_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_history_application_fk" FOREIGN KEY ("event_id","application_id") REFERENCES "public"."applications"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_applicant_id_users_id_fk" FOREIGN KEY ("applicant_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_student_verified_by_users_id_fk" FOREIGN KEY ("student_verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_department_fk" FOREIGN KEY ("faculty_id","department_id") REFERENCES "public"."departments"("faculty_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_transcript_fk" FOREIGN KEY ("event_id","transcript_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_verified_file_fk" FOREIGN KEY ("event_id","verified_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_form_version_fk" FOREIGN KEY ("event_id","form_version_id") REFERENCES "public"."form_versions"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_faculty_id_faculties_id_fk" FOREIGN KEY ("faculty_id") REFERENCES "public"."faculties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_application_fk" FOREIGN KEY ("event_id","application_id") REFERENCES "public"."applications"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_fields" ADD CONSTRAINT "form_fields_version_fk" FOREIGN KEY ("event_id","form_version_id") REFERENCES "public"."form_versions"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_versions" ADD CONSTRAINT "form_versions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_versions" ADD CONSTRAINT "form_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_application_fk" FOREIGN KEY ("event_id","application_id") REFERENCES "public"."applications"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_application_fk" FOREIGN KEY ("event_id","application_id") REFERENCES "public"."applications"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criteria" ADD CONSTRAINT "criteria_set_fk" FOREIGN KEY ("event_id","set_id") REFERENCES "public"."criteria_sets"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criteria_sets" ADD CONSTRAINT "criteria_sets_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criteria_sets" ADD CONSTRAINT "criteria_sets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_scores" ADD CONSTRAINT "evaluation_scores_assignment_fk" FOREIGN KEY ("event_id","assignment_id") REFERENCES "public"."evaluator_assignments"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_scores" ADD CONSTRAINT "evaluation_scores_criterion_fk" FOREIGN KEY ("event_id","criterion_id") REFERENCES "public"."criteria"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluator_assignments" ADD CONSTRAINT "evaluator_assignments_evaluator_id_users_id_fk" FOREIGN KEY ("evaluator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluator_assignments" ADD CONSTRAINT "evaluator_assignments_application_fk" FOREIGN KEY ("event_id","application_id") REFERENCES "public"."applications"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluator_assignments" ADD CONSTRAINT "evaluator_assignments_set_fk" FOREIGN KEY ("event_id","criteria_set_id") REFERENCES "public"."criteria_sets"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selection_entries" ADD CONSTRAINT "selection_entries_list_fk" FOREIGN KEY ("event_id","list_id") REFERENCES "public"."selection_lists"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selection_entries" ADD CONSTRAINT "selection_entries_application_fk" FOREIGN KEY ("event_id","application_id") REFERENCES "public"."applications"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selection_lists" ADD CONSTRAINT "selection_lists_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selection_lists" ADD CONSTRAINT "selection_lists_finalized_by_users_id_fk" FOREIGN KEY ("finalized_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selection_lists" ADD CONSTRAINT "selection_lists_set_fk" FOREIGN KEY ("event_id","criteria_set_id") REFERENCES "public"."criteria_sets"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_changes" ADD CONSTRAINT "attendance_changes_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_changes" ADD CONSTRAINT "attendance_changes_record_fk" FOREIGN KEY ("event_id","record_id") REFERENCES "public"."attendance_records"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_session_fk" FOREIGN KEY ("event_id","session_id") REFERENCES "public"."attendance_sessions"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_participant_fk" FOREIGN KEY ("event_id","participant_id") REFERENCES "public"."participants"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_training_fk" FOREIGN KEY ("event_id","training_id") REFERENCES "public"."trainings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earning_adjustments" ADD CONSTRAINT "earning_adjustments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earning_adjustments" ADD CONSTRAINT "earning_adjustments_earning_fk" FOREIGN KEY ("event_id","earning_id") REFERENCES "public"."earnings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_training_staff_fk" FOREIGN KEY ("event_id","training_staff_id") REFERENCES "public"."training_staff"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_cards" ADD CONSTRAINT "rate_cards_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_cards" ADD CONSTRAINT "rate_cards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_cards" ADD CONSTRAINT "rate_cards_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_cards" ADD CONSTRAINT "rate_cards_training_fk" FOREIGN KEY ("event_id","training_id") REFERENCES "public"."trainings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedback" ADD CONSTRAINT "training_feedback_training_fk" FOREIGN KEY ("event_id","training_id") REFERENCES "public"."trainings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedback" ADD CONSTRAINT "training_feedback_participant_fk" FOREIGN KEY ("event_id","participant_id") REFERENCES "public"."participants"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_materials" ADD CONSTRAINT "training_materials_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_materials" ADD CONSTRAINT "training_materials_training_fk" FOREIGN KEY ("event_id","training_id") REFERENCES "public"."trainings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_materials" ADD CONSTRAINT "training_materials_file_fk" FOREIGN KEY ("event_id","file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_answered_by_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_training_fk" FOREIGN KEY ("event_id","training_id") REFERENCES "public"."trainings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_staff" ADD CONSTRAINT "training_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_staff" ADD CONSTRAINT "training_staff_training_fk" FOREIGN KEY ("event_id","training_id") REFERENCES "public"."trainings"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_categories" ADD CONSTRAINT "award_categories_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "awards" ADD CONSTRAINT "awards_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "awards" ADD CONSTRAINT "awards_category_fk" FOREIGN KEY ("event_id","category_id") REFERENCES "public"."award_categories"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "awards" ADD CONSTRAINT "awards_game_fk" FOREIGN KEY ("event_id","game_id") REFERENCES "public"."games"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creative_input_types" ADD CONSTRAINT "creative_input_types_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creative_inputs" ADD CONSTRAINT "creative_inputs_participant_fk" FOREIGN KEY ("event_id","participant_id") REFERENCES "public"."participants"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creative_inputs" ADD CONSTRAINT "creative_inputs_type_fk" FOREIGN KEY ("event_id","type_id") REFERENCES "public"."creative_input_types"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deadline_extensions" ADD CONSTRAINT "deadline_extensions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deadline_extensions" ADD CONSTRAINT "deadline_extensions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deadline_extensions" ADD CONSTRAINT "deadline_extensions_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devlogs" ADD CONSTRAINT "devlogs_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devlogs" ADD CONSTRAINT "devlogs_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_screenshots" ADD CONSTRAINT "game_screenshots_game_fk" FOREIGN KEY ("event_id","game_id") REFERENCES "public"."games"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_screenshots" ADD CONSTRAINT "game_screenshots_file_fk" FOREIGN KEY ("event_id","file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_game_fk" FOREIGN KEY ("event_id","game_id") REFERENCES "public"."games"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_build_fk" FOREIGN KEY ("event_id","build_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_cover_fk" FOREIGN KEY ("event_id","cover_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jams" ADD CONSTRAINT "jams_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jury_evaluations" ADD CONSTRAINT "jury_evaluations_juror_id_users_id_fk" FOREIGN KEY ("juror_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jury_evaluations" ADD CONSTRAINT "jury_evaluations_version_fk" FOREIGN KEY ("event_id","game_version_id") REFERENCES "public"."game_versions"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jury_evaluations" ADD CONSTRAINT "jury_evaluations_set_fk" FOREIGN KEY ("event_id","criteria_set_id") REFERENCES "public"."criteria_sets"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jury_scores" ADD CONSTRAINT "jury_scores_evaluation_fk" FOREIGN KEY ("event_id","evaluation_id") REFERENCES "public"."jury_evaluations"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jury_scores" ADD CONSTRAINT "jury_scores_criterion_fk" FOREIGN KEY ("event_id","criterion_id") REFERENCES "public"."criteria"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_votes" ADD CONSTRAINT "public_votes_voter_id_users_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_votes" ADD CONSTRAINT "public_votes_category_fk" FOREIGN KEY ("event_id","category_id") REFERENCES "public"."award_categories"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_votes" ADD CONSTRAINT "public_votes_game_fk" FOREIGN KEY ("event_id","game_id") REFERENCES "public"."games"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_changes" ADD CONSTRAINT "team_changes_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_changes" ADD CONSTRAINT "team_changes_participant_fk" FOREIGN KEY ("event_id","participant_id") REFERENCES "public"."participants"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_changes" ADD CONSTRAINT "team_changes_from_fk" FOREIGN KEY ("event_id","from_team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_changes" ADD CONSTRAINT "team_changes_to_fk" FOREIGN KEY ("event_id","to_team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_generations" ADD CONSTRAINT "team_generations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_generations" ADD CONSTRAINT "team_generations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_generations" ADD CONSTRAINT "team_generations_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_participant_fk" FOREIGN KEY ("event_id","participant_id") REFERENCES "public"."participants"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_team_fk" FOREIGN KEY ("event_id","team_id") REFERENCES "public"."teams"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_assignee_fk" FOREIGN KEY ("event_id","assignee_id") REFERENCES "public"."team_members"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_generation_fk" FOREIGN KEY ("event_id","generation_id") REFERENCES "public"."team_generations"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_logo_fk" FOREIGN KEY ("event_id","logo_file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificate_templates" ADD CONSTRAINT "certificate_templates_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_template_fk" FOREIGN KEY ("event_id","template_id") REFERENCES "public"."certificate_templates"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_award_fk" FOREIGN KEY ("event_id","award_id") REFERENCES "public"."awards"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_file_fk" FOREIGN KEY ("event_id","file_id") REFERENCES "public"."files"("event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_archives" ADD CONSTRAINT "event_archives_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_archives" ADD CONSTRAINT "event_archives_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "one_time_tokens_user_purpose_idx" ON "one_time_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sign_in_failures_email_idx" ON "sign_in_failures" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "event_roles_event_role_idx" ON "event_roles" USING btree ("event_id","role");--> statement-breakpoint
CREATE INDEX "events_status_year_idx" ON "events" USING btree ("status","year");--> statement-breakpoint
CREATE INDEX "faqs_event_idx" ON "faqs" USING btree ("event_id","position");--> statement-breakpoint
CREATE INDEX "files_owner_idx" ON "files" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "files_pending_idx" ON "files" USING btree ("created_at") WHERE status in ('quarantined', 'scan_failed');--> statement-breakpoint
CREATE INDEX "sponsors_event_idx" ON "sponsors" USING btree ("event_id","position");--> statement-breakpoint
CREATE INDEX "application_history_application_idx" ON "application_status_history" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "applications_event_status_idx" ON "applications" USING btree ("event_id","status","category");--> statement-breakpoint
CREATE INDEX "applications_student_no_idx" ON "applications" USING btree ("student_no");--> statement-breakpoint
CREATE INDEX "document_requests_application_idx" ON "document_requests" USING btree ("application_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "form_versions_one_active_key" ON "form_versions" USING btree ("event_id") WHERE is_active;--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_one_pending_key" ON "invitations" USING btree ("application_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "invitations_expiry_idx" ON "invitations" USING btree ("expires_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "participants_event_status_idx" ON "participants" USING btree ("event_id","status","category");--> statement-breakpoint
CREATE UNIQUE INDEX "criteria_sets_one_active_key" ON "criteria_sets" USING btree ("event_id","kind") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "evaluator_assignments_evaluator_idx" ON "evaluator_assignments" USING btree ("evaluator_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "selection_lists_one_final_key" ON "selection_lists" USING btree ("event_id") WHERE status = 'final';--> statement-breakpoint
CREATE INDEX "attendance_changes_record_idx" ON "attendance_changes" USING btree ("record_id","created_at");--> statement-breakpoint
CREATE INDEX "attendance_records_participant_idx" ON "attendance_records" USING btree ("participant_id");--> statement-breakpoint
CREATE INDEX "attendance_sessions_event_idx" ON "attendance_sessions" USING btree ("event_id","starts_at");--> statement-breakpoint
CREATE INDEX "earning_adjustments_earning_idx" ON "earning_adjustments" USING btree ("earning_id","created_at");--> statement-breakpoint
CREATE INDEX "earnings_user_idx" ON "earnings" USING btree ("user_id","event_id");--> statement-breakpoint
CREATE INDEX "rate_cards_lookup_idx" ON "rate_cards" USING btree ("event_id","role");--> statement-breakpoint
CREATE INDEX "training_materials_training_idx" ON "training_materials" USING btree ("training_id");--> statement-breakpoint
CREATE INDEX "training_questions_training_idx" ON "training_questions" USING btree ("training_id","created_at");--> statement-breakpoint
CREATE INDEX "training_staff_user_idx" ON "training_staff" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "trainings_event_start_idx" ON "trainings" USING btree ("event_id","starts_at");--> statement-breakpoint
CREATE INDEX "deadline_extensions_event_idx" ON "deadline_extensions" USING btree ("event_id","team_id");--> statement-breakpoint
CREATE INDEX "devlogs_team_idx" ON "devlogs" USING btree ("team_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "game_versions_one_final_key" ON "game_versions" USING btree ("game_id") WHERE is_final;--> statement-breakpoint
CREATE UNIQUE INDEX "game_versions_one_published_key" ON "game_versions" USING btree ("game_id") WHERE is_published;--> statement-breakpoint
CREATE INDEX "games_event_status_idx" ON "games" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "jury_evaluations_juror_idx" ON "jury_evaluations" USING btree ("juror_id","status");--> statement-breakpoint
CREATE INDEX "public_votes_count_idx" ON "public_votes" USING btree ("category_id","game_id");--> statement-breakpoint
CREATE INDEX "support_tickets_event_status_idx" ON "support_tickets" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "team_changes_event_idx" ON "team_changes" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "team_generations_one_approved_key" ON "team_generations" USING btree ("event_id") WHERE status = 'approved';--> statement-breakpoint
CREATE UNIQUE INDEX "team_members_one_active_key" ON "team_members" USING btree ("participant_id") WHERE left_at is null;--> statement-breakpoint
CREATE INDEX "team_members_team_idx" ON "team_members" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "team_tasks_team_idx" ON "team_tasks" USING btree ("team_id","status");--> statement-breakpoint
CREATE INDEX "announcements_event_publish_idx" ON "announcements" USING btree ("event_id","publish_at");--> statement-breakpoint
CREATE INDEX "certificates_user_idx" ON "certificates" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "email_deliveries_event_status_idx" ON "email_deliveries" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "email_deliveries_user_idx" ON "email_deliveries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notifications_user_unread_idx" ON "notifications" USING btree ("user_id","created_at") WHERE read_at is null;--> statement-breakpoint
CREATE INDEX "audit_logs_event_idx" ON "audit_logs" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id","created_at");