CREATE TYPE "public"."cash_direction" AS ENUM('entree', 'sortie');--> statement-breakpoint
CREATE TABLE "cash_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"label" text NOT NULL,
	"direction" "cash_direction" DEFAULT 'sortie' NOT NULL,
	"amount_cents" integer NOT NULL,
	"next_on" date NOT NULL,
	"every_months" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "cash_items_amount_ck" CHECK ("cash_items"."amount_cents" > 0),
	CONSTRAINT "cash_items_every_ck" CHECK ("cash_items"."every_months" is null or "cash_items"."every_months" between 1 and 24)
);
--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "cash_balance_cents" integer;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "cash_balance_on" date;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "follow_up_on" date;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "follow_up_note" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "dashboard_tiles" text[];--> statement-breakpoint
ALTER TABLE "cash_items" ADD CONSTRAINT "cash_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_items" ADD CONSTRAINT "cash_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_items_org_idx" ON "cash_items" USING btree ("org_id","next_on");--> statement-breakpoint
SELECT enable_tenant_rls('cash_items');
