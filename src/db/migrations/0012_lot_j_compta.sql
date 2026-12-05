ALTER TABLE "clients" ADD COLUMN "account_code" text;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "accounting" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "document_payments" ADD COLUMN "bank_checked_on" date;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD COLUMN "bank_checked_on" date;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "account_code" text;--> statement-breakpoint
CREATE UNIQUE INDEX "clients_account_code_uq" ON "clients" USING btree ("org_id","account_code");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_account_code_uq" ON "suppliers" USING btree ("org_id","account_code");