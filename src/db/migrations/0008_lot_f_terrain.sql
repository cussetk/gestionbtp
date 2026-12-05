CREATE TYPE "public"."cylinder_kind" AS ENUM('neuve', 'recuperation');--> statement-breakpoint
CREATE TYPE "public"."cylinder_status" AS ENUM('en_service', 'vide', 'rendue');--> statement-breakpoint
CREATE TYPE "public"."equipment_kind" AS ENUM('split_mural', 'console', 'cassette', 'gainable', 'groupe_exterieur', 'pac_air_eau', 'vrv', 'chauffe_eau_thermo', 'froid_commercial', 'autre');--> statement-breakpoint
CREATE TYPE "public"."equipment_status" AS ENUM('en_service', 'hors_service');--> statement-breakpoint
CREATE TYPE "public"."fluid_move_kind" AS ENUM('achat', 'charge', 'recuperation', 'retour', 'cession', 'pesee');--> statement-breakpoint
CREATE TYPE "public"."fluid_quality" AS ENUM('vierge', 'recycle', 'regenere', 'dechet');--> statement-breakpoint
CREATE TYPE "public"."intervention_status" AS ENUM('planifiee', 'en_cours', 'terminee', 'annulee');--> statement-breakpoint
CREATE TYPE "public"."intervention_type" AS ENUM('installation', 'mise_en_service', 'entretien', 'depannage', 'controle_etancheite', 'demontage', 'visite', 'autre');--> statement-breakpoint
ALTER TYPE "public"."doc_type" ADD VALUE 'intervention';--> statement-breakpoint
CREATE TABLE "equipments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"site_id" uuid,
	"kind" "equipment_kind" DEFAULT 'split_mural' NOT NULL,
	"status" "equipment_status" DEFAULT 'en_service' NOT NULL,
	"brand" text,
	"model" text,
	"serial" text,
	"serial_number_id" uuid,
	"item_id" uuid,
	"location" text,
	"power_kw" text,
	"refrigerant" text,
	"custom_gwp" double precision,
	"charge_grams" integer,
	"hermetically_sealed" boolean DEFAULT false NOT NULL,
	"leak_detection" boolean DEFAULT false NOT NULL,
	"installed_on" date,
	"warranty_until" date,
	"last_leak_check_on" date,
	"next_leak_check_on" date,
	"leak_open" boolean DEFAULT false NOT NULL,
	"last_service_on" date,
	"qr_token" text NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "equipments_org_id_uq" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "fluid_cylinders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"identifier" text NOT NULL,
	"refrigerant" text NOT NULL,
	"kind" "cylinder_kind" NOT NULL,
	"status" "cylinder_status" DEFAULT 'en_service' NOT NULL,
	"supplier_id" uuid,
	"capacity_grams" integer,
	"received_on" date NOT NULL,
	"returned_on" date,
	"return_reference" text,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "fluid_cylinders_org_id_uq" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "fluid_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"on" date NOT NULL,
	"kind" "fluid_move_kind" NOT NULL,
	"quality" "fluid_quality" NOT NULL,
	"refrigerant" text NOT NULL,
	"grams" integer NOT NULL,
	"cylinder_id" uuid,
	"intervention_id" uuid,
	"fluid_record_id" uuid,
	"equipment_id" uuid,
	"reference" text,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "fluid_movements_grams_ck" CHECK ("fluid_movements"."grams" <> 0 and ("fluid_movements"."kind" = 'pesee' or "fluid_movements"."grams" > 0))
);
--> statement-breakpoint
CREATE TABLE "fluid_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"intervention_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"natures" text[] DEFAULT '{}'::text[] NOT NULL,
	"nature_other" text,
	"leak_found" boolean DEFAULT false NOT NULL,
	"leak_location" text,
	"leak_repaired" boolean DEFAULT false NOT NULL,
	"charged_virgin_grams" integer DEFAULT 0 NOT NULL,
	"charged_recycled_grams" integer DEFAULT 0 NOT NULL,
	"charged_regenerated_grams" integer DEFAULT 0 NOT NULL,
	"new_refrigerant" text,
	"recovered_treatment_grams" integer DEFAULT 0 NOT NULL,
	"recovered_reuse_grams" integer DEFAULT 0 NOT NULL,
	"bsff_number" text,
	"charge_cylinder_id" uuid,
	"recovery_cylinder_id" uuid,
	"container_ids" text,
	"waste_un_code" text,
	"waste_destination" text,
	"observations" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "fluid_records_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "fluid_records_qty_ck" CHECK ("fluid_records"."charged_virgin_grams" >= 0 and "fluid_records"."charged_recycled_grams" >= 0 and "fluid_records"."charged_regenerated_grams" >= 0 and "fluid_records"."recovered_treatment_grams" >= 0 and "fluid_records"."recovered_reuse_grams" >= 0)
);
--> statement-breakpoint
CREATE TABLE "intervention_equipments" (
	"intervention_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "intervention_equipments_intervention_id_equipment_id_pk" PRIMARY KEY("intervention_id","equipment_id")
);
--> statement-breakpoint
CREATE TABLE "intervention_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"intervention_id" uuid NOT NULL,
	"caption" text,
	"mime" text NOT NULL,
	"data" "bytea" NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"sha256" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "intervention_technicians" (
	"intervention_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "intervention_technicians_intervention_id_user_id_pk" PRIMARY KEY("intervention_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "interventions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text,
	"type" "intervention_type" DEFAULT 'entretien' NOT NULL,
	"status" "intervention_status" DEFAULT 'planifiee' NOT NULL,
	"client_id" uuid NOT NULL,
	"site_id" uuid,
	"document_id" uuid,
	"title" text NOT NULL,
	"instructions" text,
	"scheduled_start" timestamp with time zone,
	"scheduled_end" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"report" text,
	"recommendations" text,
	"signer_name" text,
	"signature" "bytea",
	"signed_at" timestamp with time zone,
	"client_absent" boolean DEFAULT false NOT NULL,
	"snapshot" jsonb,
	"snapshot_sha256" text,
	"share_token_hash" text,
	"share_expires_at" timestamp with time zone,
	"created_by" uuid,
	"finished_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "interventions_org_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "interventions_finished_ck" CHECK (("interventions"."status" = 'terminee') = ("interventions"."number" is not null))
);
--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "fluid_certificate_body" text;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "fluid_certificate_expiry" date;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "leak_detector_id" text;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "leak_detector_checked_on" date;--> statement-breakpoint
ALTER TABLE "equipments" ADD CONSTRAINT "equipments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipments" ADD CONSTRAINT "equipments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipments" ADD CONSTRAINT "equipments_client_fk" FOREIGN KEY ("org_id","client_id") REFERENCES "public"."clients"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipments" ADD CONSTRAINT "equipments_site_fk" FOREIGN KEY ("org_id","site_id") REFERENCES "public"."sites"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipments" ADD CONSTRAINT "equipments_serial_fk" FOREIGN KEY ("org_id","serial_number_id") REFERENCES "public"."serial_numbers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "equipments" ADD CONSTRAINT "equipments_item_fk" FOREIGN KEY ("org_id","item_id") REFERENCES "public"."catalog_items"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_cylinders" ADD CONSTRAINT "fluid_cylinders_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_cylinders" ADD CONSTRAINT "fluid_cylinders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_cylinders" ADD CONSTRAINT "fluid_cylinders_supplier_fk" FOREIGN KEY ("org_id","supplier_id") REFERENCES "public"."suppliers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_movements" ADD CONSTRAINT "fluid_movements_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_movements" ADD CONSTRAINT "fluid_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_movements" ADD CONSTRAINT "fluid_movements_cylinder_fk" FOREIGN KEY ("org_id","cylinder_id") REFERENCES "public"."fluid_cylinders"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_movements" ADD CONSTRAINT "fluid_movements_intervention_fk" FOREIGN KEY ("org_id","intervention_id") REFERENCES "public"."interventions"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_movements" ADD CONSTRAINT "fluid_movements_record_fk" FOREIGN KEY ("org_id","fluid_record_id") REFERENCES "public"."fluid_records"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_movements" ADD CONSTRAINT "fluid_movements_equipment_fk" FOREIGN KEY ("org_id","equipment_id") REFERENCES "public"."equipments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_records" ADD CONSTRAINT "fluid_records_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_records" ADD CONSTRAINT "fluid_records_intervention_fk" FOREIGN KEY ("org_id","intervention_id") REFERENCES "public"."interventions"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fluid_records" ADD CONSTRAINT "fluid_records_equipment_fk" FOREIGN KEY ("org_id","equipment_id") REFERENCES "public"."equipments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_equipments" ADD CONSTRAINT "intervention_equipments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_equipments" ADD CONSTRAINT "intervention_equipments_intervention_fk" FOREIGN KEY ("org_id","intervention_id") REFERENCES "public"."interventions"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_equipments" ADD CONSTRAINT "intervention_equipments_equipment_fk" FOREIGN KEY ("org_id","equipment_id") REFERENCES "public"."equipments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_photos" ADD CONSTRAINT "intervention_photos_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_photos" ADD CONSTRAINT "intervention_photos_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_photos" ADD CONSTRAINT "intervention_photos_intervention_fk" FOREIGN KEY ("org_id","intervention_id") REFERENCES "public"."interventions"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_technicians" ADD CONSTRAINT "intervention_technicians_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_technicians" ADD CONSTRAINT "intervention_technicians_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention_technicians" ADD CONSTRAINT "intervention_technicians_intervention_fk" FOREIGN KEY ("org_id","intervention_id") REFERENCES "public"."interventions"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_finished_by_users_id_fk" FOREIGN KEY ("finished_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_client_fk" FOREIGN KEY ("org_id","client_id") REFERENCES "public"."clients"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_site_fk" FOREIGN KEY ("org_id","site_id") REFERENCES "public"."sites"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_document_fk" FOREIGN KEY ("org_id","document_id") REFERENCES "public"."documents"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "equipments_qr_uq" ON "equipments" USING btree ("qr_token");--> statement-breakpoint
CREATE UNIQUE INDEX "equipments_serial_number_uq" ON "equipments" USING btree ("org_id","serial_number_id");--> statement-breakpoint
CREATE INDEX "equipments_client_idx" ON "equipments" USING btree ("org_id","client_id");--> statement-breakpoint
CREATE INDEX "equipments_site_idx" ON "equipments" USING btree ("org_id","site_id");--> statement-breakpoint
CREATE INDEX "equipments_leak_idx" ON "equipments" USING btree ("org_id","next_leak_check_on");--> statement-breakpoint
CREATE UNIQUE INDEX "fluid_cylinders_identifier_uq" ON "fluid_cylinders" USING btree ("org_id","identifier");--> statement-breakpoint
CREATE INDEX "fluid_movements_org_on_idx" ON "fluid_movements" USING btree ("org_id","on");--> statement-breakpoint
CREATE INDEX "fluid_movements_cylinder_idx" ON "fluid_movements" USING btree ("org_id","cylinder_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fluid_records_intervention_equipment_uq" ON "fluid_records" USING btree ("org_id","intervention_id","equipment_id");--> statement-breakpoint
CREATE INDEX "intervention_equipments_equipment_idx" ON "intervention_equipments" USING btree ("org_id","equipment_id");--> statement-breakpoint
CREATE INDEX "intervention_photos_intervention_idx" ON "intervention_photos" USING btree ("org_id","intervention_id");--> statement-breakpoint
CREATE INDEX "intervention_technicians_user_idx" ON "intervention_technicians" USING btree ("org_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "interventions_number_uq" ON "interventions" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "interventions_share_uq" ON "interventions" USING btree ("share_token_hash");--> statement-breakpoint
CREATE INDEX "interventions_schedule_idx" ON "interventions" USING btree ("org_id","scheduled_start");--> statement-breakpoint
CREATE INDEX "interventions_client_idx" ON "interventions" USING btree ("org_id","client_id");--> statement-breakpoint
SELECT enable_tenant_rls('equipments');--> statement-breakpoint
SELECT enable_tenant_rls('interventions');--> statement-breakpoint
SELECT enable_tenant_rls('intervention_technicians');--> statement-breakpoint
SELECT enable_tenant_rls('intervention_equipments');--> statement-breakpoint
SELECT enable_tenant_rls('intervention_photos');--> statement-breakpoint
SELECT enable_tenant_rls('fluid_records');--> statement-breakpoint
SELECT enable_tenant_rls('fluid_cylinders');--> statement-breakpoint
SELECT enable_tenant_rls('fluid_movements');
