CREATE TABLE "asset_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"document_id" uuid,
	"label" text,
	"start_on" date NOT NULL,
	"end_on" date NOT NULL,
	"returned_on" date,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "asset_bookings_dates_ck" CHECK ("asset_bookings"."end_on" >= "asset_bookings"."start_on" and ("asset_bookings"."returned_on" is null or "asset_bookings"."returned_on" >= "asset_bookings"."start_on")),
	CONSTRAINT "asset_bookings_target_ck" CHECK ("asset_bookings"."document_id" is not null or "asset_bookings"."label" is not null)
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'outillage' NOT NULL,
	"identifier" text,
	"brand" text,
	"model" text,
	"acquired_on" date,
	"purchase_cents" integer,
	"daily_cost_cents" integer,
	"status" text DEFAULT 'actif' NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "assets_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "assets_status_ck" CHECK ("assets"."status" in ('actif', 'en_panne', 'sorti')),
	CONSTRAINT "assets_amounts_ck" CHECK (coalesce("assets"."purchase_cents", 0) >= 0 and coalesce("assets"."daily_cost_cents", 0) >= 0)
);
--> statement-breakpoint
CREATE TABLE "compliance_document_files" (
	"document_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"mime" text NOT NULL,
	"data" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "compliance_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"user_id" uuid,
	"asset_id" uuid,
	"type" text NOT NULL,
	"label" text,
	"number" text,
	"issuer" text,
	"category" text,
	"issued_on" date,
	"expires_on" date,
	"checked_on" date,
	"not_applicable" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "compliance_documents_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "compliance_documents_scope_ck" CHECK (("compliance_documents"."scope" = 'entreprise' and "compliance_documents"."user_id" is null and "compliance_documents"."asset_id" is null) or ("compliance_documents"."scope" = 'membre' and "compliance_documents"."user_id" is not null and "compliance_documents"."asset_id" is null) or ("compliance_documents"."scope" = 'materiel' and "compliance_documents"."asset_id" is not null and "compliance_documents"."user_id" is null))
);
--> statement-breakpoint
CREATE TABLE "employee_profiles" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"contract_type" text,
	"hired_on" date,
	"left_on" date,
	"position" text,
	"qualification" text,
	"birth_date" date,
	"nationality" text,
	"sex" text,
	"weekly_minutes" integer,
	"annual_leave_x10" integer DEFAULT 300 NOT NULL,
	"drives_company_vehicle" boolean DEFAULT false NOT NULL,
	"needs_work_permit" boolean DEFAULT false NOT NULL,
	"emergency_name" text,
	"emergency_phone" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "employee_profiles_org_id_user_id_pk" PRIMARY KEY("org_id","user_id"),
	CONSTRAINT "employee_profiles_sex_ck" CHECK ("employee_profiles"."sex" is null or "employee_profiles"."sex" in ('F', 'M')),
	CONSTRAINT "employee_profiles_dates_ck" CHECK ("employee_profiles"."left_on" is null or "employee_profiles"."hired_on" is null or "employee_profiles"."left_on" >= "employee_profiles"."hired_on")
);
--> statement-breakpoint
CREATE TABLE "leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"start_on" date NOT NULL,
	"end_on" date NOT NULL,
	"start_half" boolean DEFAULT false NOT NULL,
	"end_half" boolean DEFAULT false NOT NULL,
	"days_x10" integer NOT NULL,
	"status" text DEFAULT 'demande' NOT NULL,
	"comment" text,
	"decision_note" text,
	"requested_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "leave_requests_dates_ck" CHECK ("leave_requests"."end_on" >= "leave_requests"."start_on"),
	CONSTRAINT "leave_requests_status_ck" CHECK ("leave_requests"."status" in ('demande', 'acceptee', 'refusee', 'annulee'))
);
--> statement-breakpoint
CREATE TABLE "member_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"gross_hourly_cents" integer,
	"charges_rate_bp" integer,
	"leave_fund_rate_bp" integer,
	"hourly_cost_cents" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "member_rates_positive_ck" CHECK ("member_rates"."hourly_cost_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "subcontractor_profiles" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"company_name" text NOT NULL,
	"contact_name" text,
	"siret" text,
	"specialty" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subcontractor_profiles_org_id_user_id_pk" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "kind" text DEFAULT 'salarie' NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "can_login" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD COLUMN "asset_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD COLUMN "member_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD COLUMN "expense_kind" text;--> statement-breakpoint
ALTER TABLE "asset_bookings" ADD CONSTRAINT "asset_bookings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_bookings" ADD CONSTRAINT "asset_bookings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_bookings" ADD CONSTRAINT "asset_bookings_asset_fk" FOREIGN KEY ("org_id","asset_id") REFERENCES "public"."assets"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_bookings" ADD CONSTRAINT "asset_bookings_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_document_files" ADD CONSTRAINT "compliance_document_files_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_document_files" ADD CONSTRAINT "compliance_document_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_document_files" ADD CONSTRAINT "compliance_document_files_doc_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."compliance_documents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_asset_fk" FOREIGN KEY ("org_id","asset_id") REFERENCES "public"."assets"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_rates" ADD CONSTRAINT "member_rates_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_rates" ADD CONSTRAINT "member_rates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_rates" ADD CONSTRAINT "member_rates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subcontractor_profiles" ADD CONSTRAINT "subcontractor_profiles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subcontractor_profiles" ADD CONSTRAINT "subcontractor_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_bookings_asset_idx" ON "asset_bookings" USING btree ("org_id","asset_id","start_on");--> statement-breakpoint
CREATE INDEX "asset_bookings_document_idx" ON "asset_bookings" USING btree ("org_id","document_id");--> statement-breakpoint
CREATE INDEX "assets_org_idx" ON "assets" USING btree ("org_id","name");--> statement-breakpoint
CREATE INDEX "compliance_documents_owner_idx" ON "compliance_documents" USING btree ("org_id","scope","user_id","asset_id");--> statement-breakpoint
CREATE INDEX "compliance_documents_expiry_idx" ON "compliance_documents" USING btree ("org_id","expires_on");--> statement-breakpoint
CREATE INDEX "leave_requests_user_idx" ON "leave_requests" USING btree ("org_id","user_id","start_on");--> statement-breakpoint
CREATE INDEX "leave_requests_period_idx" ON "leave_requests" USING btree ("org_id","start_on","end_on");--> statement-breakpoint
CREATE INDEX "member_rates_user_idx" ON "member_rates" USING btree ("org_id","user_id","effective_from");--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_member_id_users_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_asset_fk" FOREIGN KEY ("org_id","asset_id") REFERENCES "public"."assets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_invoices_asset_idx" ON "purchase_invoices" USING btree ("org_id","asset_id");--> statement-breakpoint
CREATE INDEX "purchase_invoices_member_idx" ON "purchase_invoices" USING btree ("org_id","member_id");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_kind_ck" CHECK ("memberships"."kind" in ('salarie', 'sous_traitant'));--> statement-breakpoint
ALTER TABLE "subcontractor_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON subcontractor_profiles FOR EACH ROW EXECUTE FUNCTION touch_updated_at();--> statement-breakpoint
SELECT enable_tenant_rls('assets');--> statement-breakpoint
SELECT enable_tenant_rls('asset_bookings');--> statement-breakpoint
SELECT enable_tenant_rls('compliance_documents');--> statement-breakpoint
SELECT enable_tenant_rls('compliance_document_files');--> statement-breakpoint
SELECT enable_tenant_rls('employee_profiles');--> statement-breakpoint
SELECT enable_tenant_rls('member_rates');--> statement-breakpoint
SELECT enable_tenant_rls('leave_requests');--> statement-breakpoint
-- Coûts horaires déjà réglés : point de départ de l'historique.
INSERT INTO "member_rates" ("org_id", "user_id", "effective_from", "hourly_cost_cents")
SELECT "org_id", "user_id", DATE '2000-01-01', "hourly_cost_cents" FROM "member_costs" WHERE "deleted_at" IS NULL;
