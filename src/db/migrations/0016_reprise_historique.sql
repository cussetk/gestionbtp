CREATE TABLE "history_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"label" text NOT NULL,
	"file_name" text,
	"status" "import_status" DEFAULT 'brouillon' NOT NULL,
	"draft" jsonb NOT NULL,
	"summary" jsonb,
	"created_by" uuid,
	"applied_at" timestamp with time zone,
	"applied_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "history_imports_org_id_uq" UNIQUE("org_id","id")
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "external_ref" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "imported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "import_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "import_source" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "imported_paid_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "imported_invoiced" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "history_imports" ADD CONSTRAINT "history_imports_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history_imports" ADD CONSTRAINT "history_imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history_imports" ADD CONSTRAINT "history_imports_applied_by_users_id_fk" FOREIGN KEY ("applied_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "history_imports_org_idx" ON "history_imports" USING btree ("org_id","created_at");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_import_fk" FOREIGN KEY ("org_id","import_id") REFERENCES "public"."history_imports"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clients_external_ref_idx" ON "clients" USING btree ("org_id","external_ref");--> statement-breakpoint
CREATE INDEX "documents_import_idx" ON "documents" USING btree ("org_id","import_id");--> statement-breakpoint
SELECT enable_tenant_rls('history_imports');