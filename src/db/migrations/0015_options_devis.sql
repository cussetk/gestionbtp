CREATE TYPE "public"."doc_option_effect" AS ENUM('avant_tva', 'net_a_payer', 'mention');--> statement-breakpoint
CREATE TYPE "public"."doc_option_kind" AS ENUM('remise', 'prorata', 'acompte', 'prime', 'autre');--> statement-breakpoint
CREATE TYPE "public"."prime_treatment" AS ENUM('avancee', 'informative');--> statement-breakpoint
ALTER TYPE "public"."line_kind" ADD VALUE 'remise';--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'prime';--> statement-breakpoint
CREATE TABLE "document_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" "doc_option_kind" NOT NULL,
	"effect" "doc_option_effect" NOT NULL,
	"label" text NOT NULL,
	"percent_bp" integer,
	"amount_cents" integer,
	"prime_type_id" uuid,
	"payer" text,
	"treatment" "prime_treatment",
	"delay_days" integer,
	"mentions" text,
	"computed_cents" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "document_options_value_ck" CHECK (("document_options"."percent_bp" is null or "document_options"."percent_bp" between 0 and 10000) and ("document_options"."amount_cents" is null or "document_options"."amount_cents" >= 0))
);
--> statement-breakpoint
CREATE TABLE "prime_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"label" text NOT NULL,
	"payer" text,
	"default_amount_cents" integer,
	"default_percent_bp" integer,
	"treatment" "prime_treatment" DEFAULT 'avancee' NOT NULL,
	"payment_delay_days" integer DEFAULT 60 NOT NULL,
	"mentions" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "prime_types_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "prime_types_delay_ck" CHECK ("prime_types"."payment_delay_days" between 0 and 730)
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "discount_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "deduction_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "prime_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "prime_paid_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "document_options" ADD CONSTRAINT "document_options_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_options" ADD CONSTRAINT "document_options_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_options" ADD CONSTRAINT "document_options_prime_fk" FOREIGN KEY ("org_id","prime_type_id") REFERENCES "public"."prime_types"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prime_types" ADD CONSTRAINT "prime_types_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_options_doc_idx" ON "document_options" USING btree ("org_id","document_id","position");--> statement-breakpoint
CREATE INDEX "prime_types_org_idx" ON "prime_types" USING btree ("org_id");--> statement-breakpoint
SELECT enable_tenant_rls('prime_types');--> statement-breakpoint
SELECT enable_tenant_rls('document_options');
