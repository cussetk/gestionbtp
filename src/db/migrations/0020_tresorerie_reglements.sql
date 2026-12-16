CREATE TABLE "cash_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"category" text NOT NULL,
	"label" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"received_on" date NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "cash_entries_amount_ck" CHECK ("cash_entries"."amount_cents" > 0),
	CONSTRAINT "cash_entries_category_ck" CHECK ("cash_entries"."category" in ('apport', 'pret', 'subvention', 'remboursement', 'autre'))
);
--> statement-breakpoint
ALTER TABLE "purchase_invoice_files" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "purchase_invoice_files" ADD COLUMN "uploaded_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "purchase_invoice_files" ADD COLUMN "uploaded_by" uuid;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD COLUMN "receipt_kind" text DEFAULT 'facture' NOT NULL;--> statement-breakpoint
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_entries_org_idx" ON "cash_entries" USING btree ("org_id","received_on");--> statement-breakpoint
ALTER TABLE "purchase_invoice_files" ADD CONSTRAINT "purchase_invoice_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_receipt_ck" CHECK ("purchase_invoices"."receipt_kind" in ('facture', 'ticket', 'aucun') and ("purchase_invoices"."receipt_kind" = 'facture' or "purchase_invoices"."total_tax_cents" = 0));--> statement-breakpoint
SELECT enable_tenant_rls('cash_entries');--> statement-breakpoint
-- Justificatifs déjà déposés : empreinte calculée sur le fichier tel qu'il est conservé.
UPDATE "purchase_invoice_files" SET "sha256" = encode(sha256("data"), 'hex') WHERE "sha256" IS NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_cash_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM organizations WHERE id = OLD.org_id) THEN
      RAISE EXCEPTION 'Une entrée d''argent enregistrée ne peut pas être supprimée : annulez-la.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.category IS DISTINCT FROM OLD.category OR NEW.label IS DISTINCT FROM OLD.label
     OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents OR NEW.received_on IS DISTINCT FROM OLD.received_on
     OR NEW.method IS DISTINCT FROM OLD.method OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     OR (OLD.cancelled_at IS NOT NULL AND (NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at OR NEW.cancel_reason IS DISTINCT FROM OLD.cancel_reason
         OR (NEW.cancelled_by IS DISTINCT FROM OLD.cancelled_by AND NEW.cancelled_by IS NOT NULL))) THEN
    RAISE EXCEPTION 'Une entrée d''argent enregistrée ne peut pas être modifiée : annulez-la et saisissez-en une nouvelle.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER cash_entries_protect BEFORE UPDATE OR DELETE ON cash_entries FOR EACH ROW EXECUTE FUNCTION protect_cash_entry();
