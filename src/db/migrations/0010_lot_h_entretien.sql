CREATE TYPE "public"."contract_billing" AS ENUM('periodique', 'aucune');--> statement-breakpoint
CREATE TYPE "public"."contract_status" AS ENUM('actif', 'termine');--> statement-breakpoint
CREATE TABLE "contract_equipments" (
	"contract_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "contract_equipments_contract_id_equipment_id_pk" PRIMARY KEY("contract_id","equipment_id")
);
--> statement-breakpoint
CREATE TABLE "maintenance_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"site_id" uuid,
	"title" text NOT NULL,
	"status" "contract_status" DEFAULT 'actif' NOT NULL,
	"start_on" date NOT NULL,
	"end_on" date,
	"tacit_renewal" boolean DEFAULT true NOT NULL,
	"visit_every_months" integer DEFAULT 12 NOT NULL,
	"next_visit_on" date,
	"last_visit_on" date,
	"billing" "contract_billing" DEFAULT 'periodique' NOT NULL,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"bill_every_months" integer DEFAULT 12 NOT NULL,
	"tax_rate_id" uuid,
	"next_invoice_on" date,
	"last_invoice_id" uuid,
	"terminated_on" date,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "maintenance_contracts_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "maintenance_contracts_periods_ck" CHECK ("maintenance_contracts"."visit_every_months" between 1 and 60 and "maintenance_contracts"."bill_every_months" between 1 and 60 and "maintenance_contracts"."price_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "opportunity_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"action" text NOT NULL,
	"channel" text,
	"until" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "maintenance_reminder_months" integer DEFAULT 11 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "quote_follow_up_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "unpaid_reminder_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "message_templates" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "contract_id" uuid;--> statement-breakpoint
ALTER TABLE "interventions" ADD COLUMN "contract_id" uuid;--> statement-breakpoint
ALTER TABLE "contract_equipments" ADD CONSTRAINT "contract_equipments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_equipments" ADD CONSTRAINT "contract_equipments_contract_fk" FOREIGN KEY ("org_id","contract_id") REFERENCES "public"."maintenance_contracts"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_equipments" ADD CONSTRAINT "contract_equipments_equipment_fk" FOREIGN KEY ("org_id","equipment_id") REFERENCES "public"."equipments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_contracts" ADD CONSTRAINT "maintenance_contracts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_contracts" ADD CONSTRAINT "maintenance_contracts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_contracts" ADD CONSTRAINT "maintenance_contracts_client_fk" FOREIGN KEY ("org_id","client_id") REFERENCES "public"."clients"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_contracts" ADD CONSTRAINT "maintenance_contracts_site_fk" FOREIGN KEY ("org_id","site_id") REFERENCES "public"."sites"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_actions" ADD CONSTRAINT "opportunity_actions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_actions" ADD CONSTRAINT "opportunity_actions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "maintenance_contracts_client_idx" ON "maintenance_contracts" USING btree ("org_id","client_id");--> statement-breakpoint
CREATE INDEX "maintenance_contracts_visit_idx" ON "maintenance_contracts" USING btree ("org_id","next_visit_on");--> statement-breakpoint
CREATE INDEX "opportunity_actions_ref_idx" ON "opportunity_actions" USING btree ("org_id","kind","ref_id");--> statement-breakpoint
SELECT enable_tenant_rls('maintenance_contracts');--> statement-breakpoint
SELECT enable_tenant_rls('contract_equipments');--> statement-breakpoint
SELECT enable_tenant_rls('opportunity_actions');
