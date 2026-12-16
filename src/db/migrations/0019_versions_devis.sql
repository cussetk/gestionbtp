ALTER TYPE "public"."document_status" ADD VALUE 'annule';--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "variant_group_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "variant_label" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "closed_reason" text;--> statement-breakpoint
CREATE INDEX "documents_org_variant_idx" ON "documents" USING btree ("org_id","variant_group_id");