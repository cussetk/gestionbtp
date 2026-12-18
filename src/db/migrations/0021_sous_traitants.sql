CREATE TABLE "subcontractor_profiles" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"company_name" text NOT NULL,
	"contact_name" text,
	"siret" text,
	"specialty" text,
	"vigilance_on" date,
	"insurer" text,
	"insurance_policy" text,
	"insurance_until" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subcontractor_profiles_org_id_user_id_pk" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "kind" text DEFAULT 'salarie' NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "can_login" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subcontractor_profiles" ADD CONSTRAINT "subcontractor_profiles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subcontractor_profiles" ADD CONSTRAINT "subcontractor_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_kind_ck" CHECK ("memberships"."kind" in ('salarie', 'sous_traitant'));--> statement-breakpoint
-- Comme les adhésions : lue uniquement par la connexion principale, toujours filtrée par entreprise.
ALTER TABLE "subcontractor_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON subcontractor_profiles FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
