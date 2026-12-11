ALTER TABLE "organizations" ADD COLUMN "onboarding_hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "onboarding_emails" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "onboarding_emails_stopped_at" timestamp with time zone;--> statement-breakpoint
GRANT UPDATE ("onboarding_hidden_at") ON "organizations" TO app_tenant;