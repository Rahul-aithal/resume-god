CREATE TABLE "profile_cards" (
	"user_id" text PRIMARY KEY NOT NULL,
	"handle" text,
	"is_public" boolean DEFAULT false NOT NULL,
	"headline" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"traits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"generated_by" text,
	"generated_at" timestamp,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "profile_cards_handle_unique" UNIQUE("handle")
);
--> statement-breakpoint
CREATE TABLE "profile_evidence" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source_id" integer NOT NULL,
	"external_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"url" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"occurred_at" text DEFAULT '' NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"handle" text NOT NULL,
	"status" text DEFAULT 'idle' NOT NULL,
	"error" text,
	"warning" text,
	"last_synced_at" timestamp,
	"created_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_suggestions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source_id" integer,
	"type" text NOT NULL,
	"key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"evidence_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"origin" text DEFAULT 'connector' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"node_id" text,
	"created_at" timestamp NOT NULL,
	"decided_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "profile_cards" ADD CONSTRAINT "profile_cards_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_evidence" ADD CONSTRAINT "profile_evidence_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_evidence" ADD CONSTRAINT "profile_evidence_source_id_profile_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."profile_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_sources" ADD CONSTRAINT "profile_sources_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_suggestions" ADD CONSTRAINT "profile_suggestions_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_suggestions" ADD CONSTRAINT "profile_suggestions_source_id_profile_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."profile_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "profile_evidence_source_external_uq" ON "profile_evidence" USING btree ("source_id","external_id");--> statement-breakpoint
CREATE INDEX "profile_evidence_user_idx" ON "profile_evidence" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "profile_sources_user_kind_handle_uq" ON "profile_sources" USING btree ("user_id","kind","handle");--> statement-breakpoint
CREATE UNIQUE INDEX "profile_suggestions_user_key_uq" ON "profile_suggestions" USING btree ("user_id","key");--> statement-breakpoint
CREATE INDEX "profile_suggestions_user_status_idx" ON "profile_suggestions" USING btree ("user_id","status");