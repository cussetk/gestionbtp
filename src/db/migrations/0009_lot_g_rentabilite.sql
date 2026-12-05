CREATE TYPE "public"."job_cost_kind" AS ENUM('main_oeuvre', 'materiel', 'sous_traitance', 'deplacement', 'location', 'autre');--> statement-breakpoint
CREATE TABLE "job_costs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"kind" "job_cost_kind" NOT NULL,
	"label" text NOT NULL,
	"on" date NOT NULL,
	"quantity_x1000" integer DEFAULT 1000 NOT NULL,
	"unit_cost_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"user_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "job_costs_amounts_ck" CHECK ("job_costs"."quantity_x1000" > 0 and "job_costs"."unit_cost_cents" >= 0 and "job_costs"."total_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "member_costs" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"hourly_cost_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "member_costs_org_id_user_id_pk" PRIMARY KEY("org_id","user_id"),
	CONSTRAINT "member_costs_positive_ck" CHECK ("member_costs"."hourly_cost_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "labour_hour_cost_cents" integer;--> statement-breakpoint
ALTER TABLE "job_costs" ADD CONSTRAINT "job_costs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_costs" ADD CONSTRAINT "job_costs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_costs" ADD CONSTRAINT "job_costs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_costs" ADD CONSTRAINT "job_costs_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_costs" ADD CONSTRAINT "member_costs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_costs" ADD CONSTRAINT "member_costs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_costs_document_idx" ON "job_costs" USING btree ("org_id","document_id");--> statement-breakpoint
SELECT enable_tenant_rls('member_costs');--> statement-breakpoint
SELECT enable_tenant_rls('job_costs');
