CREATE TYPE "public"."document_status" AS ENUM('brouillon', 'finalise', 'accepte', 'refuse');--> statement-breakpoint
CREATE TYPE "public"."line_kind" AS ENUM('article', 'section', 'deduction');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('virement', 'cheque', 'especes', 'carte', 'prelevement');--> statement-breakpoint
CREATE TYPE "public"."signature_via" AS ENUM('sur_place', 'lien', 'papier');--> statement-breakpoint
CREATE TABLE "document_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" "line_kind" DEFAULT 'article' NOT NULL,
	"item_id" uuid,
	"item_kind" "item_kind",
	"designation" text NOT NULL,
	"description" text,
	"quantity_x1000" integer DEFAULT 1000 NOT NULL,
	"unit" text DEFAULT 'u' NOT NULL,
	"unit_price_cents" integer DEFAULT 0 NOT NULL,
	"discount_bp" integer DEFAULT 0 NOT NULL,
	"tax_rate_id" uuid,
	"tax_rate_bp" integer DEFAULT 0 NOT NULL,
	"unit_cost_cents" integer,
	"total_ht_cents" integer DEFAULT 0 NOT NULL,
	"deducted_document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "document_lines_discount_ck" CHECK ("document_lines"."discount_bp" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "document_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"paid_on" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "document_payments_amount_ck" CHECK ("document_payments"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "document_signatures" (
	"document_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"signer_name" text NOT NULL,
	"via" "signature_via" NOT NULL,
	"image" "bytea",
	"attestation_signed" boolean DEFAULT false NOT NULL,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"type" "doc_type" NOT NULL,
	"status" "document_status" DEFAULT 'brouillon' NOT NULL,
	"number" text,
	"client_id" uuid NOT NULL,
	"site_id" uuid,
	"source_id" uuid,
	"subject" text,
	"issue_date" date,
	"valid_until" date,
	"work_start_date" date,
	"work_duration" text,
	"service_date" date,
	"due_date" date,
	"purchase_order_ref" text,
	"deposit_percent" integer,
	"public_notes" text,
	"internal_notes" text,
	"total_ht_cents" integer DEFAULT 0 NOT NULL,
	"total_tax_cents" integer DEFAULT 0 NOT NULL,
	"total_ttc_cents" integer DEFAULT 0 NOT NULL,
	"total_cost_cents" integer DEFAULT 0 NOT NULL,
	"paid_cents" integer DEFAULT 0 NOT NULL,
	"credited_cents" integer DEFAULT 0 NOT NULL,
	"snapshot" jsonb,
	"snapshot_sha256" text,
	"finalized_at" timestamp with time zone,
	"finalized_by" uuid,
	"responded_at" timestamp with time zone,
	"share_token_hash" text,
	"share_expires_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "documents_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "documents_number_ck" CHECK (("documents"."status" = 'brouillon') = ("documents"."number" is null))
);
--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_item_fk" FOREIGN KEY ("org_id","item_id") REFERENCES "public"."catalog_items"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_tax_fk" FOREIGN KEY ("org_id","tax_rate_id") REFERENCES "public"."tax_rates"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_payments" ADD CONSTRAINT "document_payments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_payments" ADD CONSTRAINT "document_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_payments" ADD CONSTRAINT "document_payments_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_signatures" ADD CONSTRAINT "document_signatures_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_signatures" ADD CONSTRAINT "document_signatures_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_finalized_by_users_id_fk" FOREIGN KEY ("finalized_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_client_fk" FOREIGN KEY ("org_id","client_id") REFERENCES "public"."clients"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_site_fk" FOREIGN KEY ("org_id","site_id") REFERENCES "public"."sites"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_source_fk" FOREIGN KEY ("org_id","source_id") REFERENCES "public"."documents"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_lines_doc_idx" ON "document_lines" USING btree ("org_id","document_id","position");--> statement-breakpoint
CREATE INDEX "document_lines_item_idx" ON "document_lines" USING btree ("org_id","item_id");--> statement-breakpoint
CREATE INDEX "document_payments_doc_idx" ON "document_payments" USING btree ("org_id","document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_number_uq" ON "documents" USING btree ("org_id","type","number");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_share_uq" ON "documents" USING btree ("share_token_hash");--> statement-breakpoint
CREATE INDEX "documents_org_type_idx" ON "documents" USING btree ("org_id","type","created_at");--> statement-breakpoint
CREATE INDEX "documents_org_client_idx" ON "documents" USING btree ("org_id","client_id");--> statement-breakpoint
CREATE INDEX "documents_org_source_idx" ON "documents" USING btree ("org_id","source_id");--> statement-breakpoint
SELECT enable_tenant_rls('documents');--> statement-breakpoint
SELECT enable_tenant_rls('document_lines');--> statement-breakpoint
SELECT enable_tenant_rls('document_payments');--> statement-breakpoint
SELECT enable_tenant_rls('document_signatures');