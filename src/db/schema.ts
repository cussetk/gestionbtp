/**
 * Schéma de la base — socle + module 1 (clients et sites).
 *
 * Conventions appliquées à TOUTES les tables métier (voir docs/ARCHITECTURE.md) :
 *  - `id` uuid : peut être généré côté téléphone (hors-ligne) → pas de collision à la synchro.
 *  - `org_id` : l'entreprise propriétaire. Isolation garantie par Postgres (RLS), pas seulement par le code.
 *  - `created_at`, `updated_at`, `row_version` : tenus à jour par un trigger, servent à la synchro hors-ligne.
 *  - `deleted_at` : suppression "douce" (archivage) pour que la suppression se propage aux téléphones.
 *  - Les liens entre tables passent par une clé (org_id, id) : impossible de rattacher
 *    un site au client d'une autre entreprise, même par erreur de code.
 */
import { sql } from "drizzle-orm";
import type { NotificationPrefs } from "@/lib/notifications";
import type { SegmentCriteria } from "@/lib/segments";
import {
  bigint,
  boolean,
  customType,
  date,
  jsonb,
  integer,
  check,
  doublePrecision,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ─── Colonnes communes ──────────────────────────────────────────────────────

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Colonnes de toute table métier synchronisable. */
const syncColumns = {
  ...timestamps,
  rowVersion: bigint("row_version", { mode: "number" })
    .notNull()
    .default(sql`nextval('sync_seq')`),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
};

// ─── Socle : entreprises, utilisateurs, sessions ───────────────────────────

/** proprietaire : tous les droits, ne peut pas être modifié par un membre. membre : droits accordés un à un. */
export const memberRole = pgEnum("member_role", ["proprietaire", "membre"]);

/** Cycle de vie d'un espace : validé par le gestionnaire de la plateforme avant utilisation. */
export const orgStatus = pgEnum("org_status", ["en_attente", "active", "suspendue"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  siret: text("siret"),
  email: text("email"),
  phone: text("phone"),
  addressLine1: text("address_line1"),
  addressLine2: text("address_line2"),
  postalCode: text("postal_code"),
  city: text("city"),
  country: text("country").notNull().default("FR"),
  /** Fuseau de l'entreprise : métropole et DOM n'ont pas la même heure (planning, horodatages PDF). */
  timezone: text("timezone").notNull().default("Europe/Paris"),
  /** N° d'attestation de capacité (manipulation des fluides) — requis sur le CERFA 15497. */
  fluidCapacityCertificate: text("fluid_capacity_certificate"),
  status: orgStatus("status").notNull().default("en_attente"),
  statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
  /** Motif de suspension, visible par le client. */
  statusReason: text("status_reason"),
  /** Conditions de la bêta (et contrat de sous-traitance) acceptées à l'inscription. */
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  termsVersion: text("terms_version"),
  /** Formule commerciale (pilote, essai, payant…), gérée par le gestionnaire. */
  plan: text("plan").notNull().default("pilote"),
  /** Essai gratuit : dernier jour d'accès (fuseau de l'entreprise), fixé à la validation. */
  trialEndsOn: date("trial_ends_on", { mode: "string" }),
  /** Le client a demandé à continuer après l'essai (« Je veux m'abonner »). */
  subscribeRequestedAt: timestamp("subscribe_requested_at", { withTimezone: true }),
  /** Carte « Premiers pas » masquée par l'entreprise. */
  onboardingHiddenAt: timestamp("onboarding_hidden_at", { withTimezone: true }),
  /** E-mails d'accompagnement de l'essai déjà traités : { j1: "2026-12-11T…", … } (envoyés ou sautés). */
  onboardingEmails: jsonb("onboarding_emails").$type<Record<string, string>>().notNull().default({}),
  /** L'entreprise ne veut plus recevoir les conseils par e-mail. */
  onboardingEmailsStoppedAt: timestamp("onboarding_emails_stopped_at", { withTimezone: true }),
  ...timestamps,
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Toujours stocké en minuscules. */
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    /** Gestionnaire de la plateforme (accès à l'espace de validation des comptes). */
    isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** Connexions ratées d'affilée ; au-delà du seuil, le compte est bloqué un moment. */
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /** Rôle dans l'espace gestionnaire : proprietaire (tout), support, finances. Vide = proprietaire. */
    adminRole: text("admin_role"),
    /** Double authentification (application d'authentification) : secret chiffré, activée le … */
    totpSecret: text("totp_secret"),
    totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
    /** Empreintes des codes de secours à usage unique. */
    recoveryCodes: jsonb("recovery_codes").$type<string[]>().notNull().default([]),
    /** Notifications : canaux choisis par type ({ type: { push, email } }) et heures calmes. */
    notificationPrefs: jsonb("notification_prefs").$type<NotificationPrefs>().notNull().default({}),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

/**
 * Lien de réinitialisation du mot de passe (pas de service d'e-mail) : créé par le responsable
 * de l'entreprise ou le gestionnaire de la plateforme, transmis à la personne, valable 24 h, une fois.
 */
export const passwordResets = pgTable(
  "password_resets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("password_resets_token_uq").on(t.tokenHash), index("password_resets_user_idx").on(t.userId)],
);

export const memberships = pgTable(
  "memberships",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("membre"),
    /** Fonction affichée : « Technicien », « Secrétaire »… */
    title: text("title"),
    /** Autorisations accordées (voir src/lib/permissions.ts). Ignoré pour le propriétaire. */
    permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
    /** Un membre désactivé ne peut plus se connecter ; son historique est conservé. */
    active: boolean("active").notNull().default(true),
    /** Tableau de bord : tuiles affichées, dans l'ordre choisi (null = disposition par défaut). */
    dashboardTiles: text("dashboard_tiles").array(),
    /** « salarie » ou « sous_traitant » (entreprise extérieure, avec sa fiche et ses attestations). */
    kind: text("kind").notNull().default("salarie"),
    /**
     * Accès au logiciel. Un sous-traitant sans accès figure dans l'équipe et le planning
     * (interventions affectées), mais ne peut pas se connecter.
     */
    canLogin: boolean("can_login").notNull().default(true),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] }), check("memberships_kind_ck", sql`${t.kind} in ('salarie', 'sous_traitant')`)],
);

/**
 * Fiche d'un sous-traitant : identité de son entreprise. Ses pièces (attestation URSSAF,
 * Kbis, assurances, attestation de capacité…) sont dans `compliance_documents`.
 */
export const subcontractorProfiles = pgTable(
  "subcontractor_profiles",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull(),
    contactName: text("contact_name"),
    siret: text("siret"),
    specialty: text("specialty"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] })],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    title: text("title"),
    permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
    /** Empreinte SHA-256 du jeton du lien : le lien lui-même n'est jamais stocké. */
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("invitations_token_uq").on(t.tokenHash), index("invitations_org_idx").on(t.orgId)],
);

/** Journal et notes du gestionnaire de la plateforme (traçabilité ; jamais visible par les clients). */
export const adminEvents = pgTable(
  "admin_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
    adminUserId: uuid("admin_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_events_org_idx").on(t.orgId, t.createdAt)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** Empreinte SHA-256 du jeton : le jeton lui-même n'est jamais stocké. */
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Code de double authentification du gestionnaire validé pour cette session. */
    adminVerifiedAt: timestamp("admin_verified_at", { withTimezone: true }),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

// ─── Module 1 : clients et sites d'intervention ────────────────────────────

export const clientType = pgEnum("client_type", ["particulier", "professionnel"]);

export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    type: clientType("type").notNull().default("particulier"),
    /** Raison sociale (professionnel). */
    companyName: text("company_name"),
    /** Particulier : le client. Professionnel : l'interlocuteur. */
    firstName: text("first_name"),
    lastName: text("last_name"),
    siret: text("siret"),
    email: text("email"),
    phone: text("phone"),
    phone2: text("phone2"),
    // Adresse de facturation
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    postalCode: text("postal_code"),
    city: text("city"),
    country: text("country").notNull().default("FR"),
    notes: text("notes"),
    /** Nom affiché et clé de tri (calculé par l'application). */
    displayName: text("display_name").notNull(),
    /** Compte auxiliaire en comptabilité (C0001…), attribué au premier export. */
    accountCode: text("account_code"),
    /** Code du client dans l'ancien logiciel (EBP…) : rapproche les reprises d'historique successives. */
    externalRef: text("external_ref"),
    /** Texte de recherche normalisé (minuscules, sans accents), calculé par l'application. */
    searchText: text("search_text").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("clients_org_id_uq").on(t.orgId, t.id),
    index("clients_external_ref_idx").on(t.orgId, t.externalRef),
    index("clients_org_name_idx").on(t.orgId, t.displayName),
    uniqueIndex("clients_account_code_uq").on(t.orgId, t.accountCode),
    index("clients_org_version_idx").on(t.orgId, t.rowVersion),
    check(
      "clients_identity_ck",
      sql`(${t.type} = 'professionnel' and ${t.companyName} is not null)
          or (${t.type} = 'particulier' and ${t.lastName} is not null)`,
    ),
  ],
);

export const sites = pgTable(
  "sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    /** Ex. « Domicile », « Magasin Jarry », « Bureaux 2e étage ». */
    label: text("label").notNull(),
    addressLine1: text("address_line1").notNull(),
    addressLine2: text("address_line2"),
    postalCode: text("postal_code").notNull(),
    city: text("city").notNull(),
    country: text("country").notNull().default("FR"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    /** Origine de la position : gps (relevée sur place), adresse (calculée), manuel (collée). */
    geoSource: text("geo_source"),
    /** Précision du relevé GPS en mètres. */
    geoAccuracyM: integer("geo_accuracy_m"),
    geoUpdatedAt: timestamp("geo_updated_at", { withTimezone: true }),
    /** Code portail, étage, chien, emplacement des unités extérieures… */
    accessNotes: text("access_notes"),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone"),
    notes: text("notes"),
    searchText: text("search_text").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("sites_org_id_uq").on(t.orgId, t.id),
    foreignKey({
      name: "sites_client_fk",
      columns: [t.orgId, t.clientId],
      foreignColumns: [clients.orgId, clients.id],
    }).onDelete("cascade"),
    index("sites_org_client_idx").on(t.orgId, t.clientId),
    index("sites_org_version_idx").on(t.orgId, t.rowVersion),
  ],
);

export type Organization = typeof organizations.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type Site = typeof sites.$inferSelect;
export type NewSite = typeof sites.$inferInsert;

// ─── Lot B : réglages de l'entreprise ──────────────────────────────────────

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

export const vatRegime = pgEnum("vat_regime", ["reel", "franchise"]);
export const docTemplate = pgEnum("doc_template", ["classique", "moderne", "epure"]);
export const logoPosition = pgEnum("logo_position", ["gauche", "centre", "droite"]);
export const docFont = pgEnum("doc_font", ["helvetica", "times"]);

/** Réglages légaux, commerciaux et de mise en page (une ligne par entreprise). */
export const companySettings = pgTable("company_settings", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  // Identité légale (le nom, le SIRET et l'adresse du siège sont dans organizations)
  legalForm: text("legal_form"),
  tradeName: text("trade_name"),
  shareCapitalCents: bigint("share_capital_cents", { mode: "number" }),
  /** Immatriculation : « RCS Pointe-à-Pitre 123 456 789 » ou « RM 971 123 456 789 ». */
  registration: text("registration"),
  vatNumber: text("vat_number"),
  nafCode: text("naf_code"),
  website: text("website"),
  // TVA
  vatRegime: vatRegime("vat_regime").notNull().default("reel"),
  /** Option pour le paiement de la TVA d'après les débits (mention obligatoire si choisie). */
  vatOnDebits: boolean("vat_on_debits").notNull().default(false),
  // Assurance professionnelle (décennale) — mention obligatoire pour les artisans du bâtiment
  insurerName: text("insurer_name"),
  insurerAddress: text("insurer_address"),
  insurancePolicy: text("insurance_policy"),
  insuranceCoverage: text("insurance_coverage"),
  // Paiement
  paymentTermsDays: integer("payment_terms_days").notNull().default(30),
  latePenaltyText: text("late_penalty_text"),
  earlyPaymentDiscountText: text("early_payment_discount_text"),
  quoteValidityDays: integer("quote_validity_days").notNull().default(30),
  depositPercent: integer("deposit_percent").notNull().default(30),
  paymentMethods: text("payment_methods").array().notNull().default(sql`'{virement,cheque}'::text[]`),
  bankName: text("bank_name"),
  iban: text("iban"),
  bic: text("bic"),
  // Textes
  cgv: text("cgv"),
  quoteFooter: text("quote_footer"),
  invoiceFooter: text("invoice_footer"),
  // Mise en page
  primaryColor: text("primary_color").notNull().default("#0b74a8"),
  accentColor: text("accent_color").notNull().default("#13202b"),
  template: docTemplate("template").notNull().default("moderne"),
  logoPosition: logoPosition("logo_position").notNull().default("gauche"),
  font: docFont("font").notNull().default("helvetica"),
  // Catalogue
  /** Coefficient de marge proposé par défaut (×1000 : 1400 = prix d'achat × 1,4). */
  defaultCoefX1000: integer("default_coef_x1000").notNull().default(1400),
  // Fluides frigorigènes (lot F) — imprimés sur chaque fiche d'intervention
  /** Attestation de capacité (le n° est dans organizations) : organisme agréé et fin de validité. */
  fluidCertificateBody: text("fluid_certificate_body"),
  fluidCertificateExpiry: date("fluid_certificate_expiry", { mode: "string" }),
  /** Détecteur manuel de fuite : identification et date de son dernier contrôle. */
  leakDetectorId: text("leak_detector_id"),
  leakDetectorCheckedOn: date("leak_detector_checked_on", { mode: "string" }),
  // Rentabilité (lot G) : coût horaire chargé par défaut de la main-d'œuvre
  labourHourCostCents: integer("labour_hour_cost_cents"),
  // Relances et opportunités (lot H)
  /** Entretien conseillé : mois depuis la pose ou le dernier passage. */
  maintenanceReminderMonths: integer("maintenance_reminder_months").notNull().default(11),
  /** Relance d'un devis sans réponse après N jours. */
  quoteFollowUpDays: integer("quote_follow_up_days").notNull().default(7),
  /** Nouvelle relance d'une facture impayée tous les N jours. */
  unpaidReminderDays: integer("unpaid_reminder_days").notNull().default(7),
  /** Modèles des messages (WhatsApp / e-mail), par type d'opportunité. */
  messageTemplates: jsonb("message_templates").notNull().default({}),
  /** Trésorerie : solde bancaire saisi par l'utilisateur et sa date (point de départ des prévisions). */
  cashBalanceCents: integer("cash_balance_cents"),
  cashBalanceOn: date("cash_balance_on", { mode: "string" }),
  /** Plan comptable et journaux (lot J) ; vide = valeurs par défaut (voir src/lib/accounting.ts). */
  accounting: jsonb("accounting").notNull().default({}),
  ...syncColumns,
});

export const companyLogos = pgTable("company_logos", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: bytea("data").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  sha256: text("sha256").notNull(),
  ...syncColumns,
});

export const taxKind = pgEnum("tax_kind", ["normal", "reduit", "particulier", "exonere", "autoliquidation"]);

/** Taux de TVA proposés sur les lignes de devis/factures (modifiables par le propriétaire). */
export const taxRates = pgTable(
  "tax_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    /** Taux en points de base : 2000 = 20 %, 850 = 8,5 %, 210 = 2,1 %. */
    rateBp: integer("rate_bp").notNull(),
    kind: taxKind("kind").notNull().default("normal"),
    /** Mention imprimée sur le document quand ce taux est utilisé. */
    mention: text("mention"),
    /** Le client doit signer une attestation (taux réduits travaux dans les logements). */
    requiresAttestation: boolean("requires_attestation").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(false),
    position: integer("position").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...syncColumns,
  },
  (t) => [
    unique("tax_rates_org_id_uq").on(t.orgId, t.id),
    index("tax_rates_org_idx").on(t.orgId, t.position),
    check("tax_rates_rate_ck", sql`${t.rateBp} between 0 and 10000`),
  ],
);

export const docType = pgEnum("doc_type", ["devis", "facture", "avoir", "acompte", "commande", "intervention"]);
export const numberReset = pgEnum("number_reset", ["annuel", "jamais"]);

/** Numérotation des documents : une séquence continue par type de document. */
export const numberSeries = pgTable(
  "number_series",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    docType: docType("doc_type").notNull(),
    /** Ex. « FAC-{AAAA}-{N} ». Jetons : {AAAA}, {AA}, {MM}, {N}. */
    pattern: text("pattern").notNull(),
    padding: integer("padding").notNull().default(4),
    reset: numberReset("reset").notNull().default("annuel"),
    lastNumber: integer("last_number").notNull().default(0),
    lastYear: integer("last_year"),
    /** Posé au premier numéro attribué : le format ne peut plus changer ensuite. */
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    ...syncColumns,
  },
  (t) => [uniqueIndex("number_series_org_type_uq").on(t.orgId, t.docType)],
);

export type CompanySettings = typeof companySettings.$inferSelect;
export type TaxRate = typeof taxRates.$inferSelect;
export type NumberSeries = typeof numberSeries.$inferSelect;

// ─── Lot C : fournisseurs et catalogue ─────────────────────────────────────

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    /** E-mail de commande (destinataire des bons de commande). */
    email: text("email"),
    phone: text("phone"),
    website: text("website"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    postalCode: text("postal_code"),
    city: text("city"),
    country: text("country").notNull().default("FR"),
    siret: text("siret"),
    vatNumber: text("vat_number"),
    /** N° de compte client chez ce fournisseur (rappelé sur les bons de commande). */
    customerAccount: text("customer_account"),
    paymentTermsDays: integer("payment_terms_days"),
    /** Compte auxiliaire en comptabilité (F0001…), attribué au premier export. */
    accountCode: text("account_code"),
    notes: text("notes"),
    searchText: text("search_text").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("suppliers_org_id_uq").on(t.orgId, t.id),
    index("suppliers_org_name_idx").on(t.orgId, t.name),
    uniqueIndex("suppliers_account_code_uq").on(t.orgId, t.accountCode),
  ],
);

/** produit = bien (matériel, fourniture) ; main_oeuvre et prestation = services (nature de l'opération sur la facture). */
export const itemKind = pgEnum("item_kind", ["produit", "main_oeuvre", "prestation"]);
/** coef : prix de vente = prix d'achat × coefficient (suit les hausses fournisseur). fixe : prix de vente saisi. */
export const pricingMode = pgEnum("pricing_mode", ["coef", "fixe"]);

export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: itemKind("kind").notNull().default("produit"),
    /** Référence interne (facultative). */
    reference: text("reference"),
    /** Désignation imprimée sur les devis et factures. */
    name: text("name").notNull(),
    /** Description détaillée (caractéristiques, garantie…), reprise sous la désignation. */
    description: text("description"),
    brand: text("brand"),
    /** Famille : « Climatiseurs muraux », « Liaisons frigorifiques »… */
    category: text("category"),
    unit: text("unit").notNull().default("u"),
    /** Montants HT en centimes. */
    purchasePriceCents: integer("purchase_price_cents"),
    pricingMode: pricingMode("pricing_mode").notNull().default("fixe"),
    coefX1000: integer("coef_x1000"),
    salePriceCents: integer("sale_price_cents").notNull().default(0),
    /** Taux de TVA de l'article ; vide = taux par défaut de l'entreprise. */
    taxRateId: uuid("tax_rate_id"),
    supplierId: uuid("supplier_id"),
    /** Référence de l'article chez le fournisseur (clé de rapprochement des imports de grilles). */
    supplierRef: text("supplier_ref"),
    trackStock: boolean("track_stock").notNull().default(false),
    trackSerial: boolean("track_serial").notNull().default(false),
    /** Seuil d'alerte de stock (×1000) : en dessous, l'article est signalé à recommander. */
    minStockX1000: integer("min_stock_x1000"),
    notes: text("notes"),
    searchText: text("search_text").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("catalog_items_org_id_uq").on(t.orgId, t.id),
    foreignKey({
      name: "catalog_items_supplier_fk",
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }),
    foreignKey({
      name: "catalog_items_tax_rate_fk",
      columns: [t.orgId, t.taxRateId],
      foreignColumns: [taxRates.orgId, taxRates.id],
    }),
    index("catalog_items_org_name_idx").on(t.orgId, t.name),
    index("catalog_items_org_supplier_idx").on(t.orgId, t.supplierId, t.supplierRef),
    check("catalog_items_prices_ck", sql`${t.salePriceCents} >= 0 and (${t.purchasePriceCents} is null or ${t.purchasePriceCents} >= 0)`),
    check("catalog_items_coef_ck", sql`${t.pricingMode} = 'fixe' or (${t.coefX1000} is not null and ${t.coefX1000} > 0)`),
  ],
);

export const priceChangeSource = pgEnum("price_change_source", ["creation", "manuel", "import"]);

/** Historique des prix : une ligne à chaque changement de prix d'achat ou de vente. */
export const itemPriceHistory = pgTable(
  "item_price_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    purchasePriceCents: integer("purchase_price_cents"),
    salePriceCents: integer("sale_price_cents").notNull(),
    source: priceChangeSource("source").notNull(),
    importId: uuid("import_id"),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({
      name: "item_price_history_item_fk",
      columns: [t.orgId, t.itemId],
      foreignColumns: [catalogItems.orgId, catalogItems.id],
    }).onDelete("cascade"),
    index("item_price_history_item_idx").on(t.orgId, t.itemId, t.createdAt),
  ],
);

export const importSource = pgEnum("import_source", ["fichier", "ia"]);
export const importStatus = pgEnum("import_status", ["brouillon", "applique", "abandonne"]);

/**
 * Import d'une grille de prix fournisseur. Les lignes lues (fichier ou IA) restent un brouillon
 * tant que l'utilisateur ne les a pas relues et validées : rien n'est appliqué automatiquement.
 */
export const catalogImports = pgTable(
  "catalog_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    supplierId: uuid("supplier_id"),
    source: importSource("source").notNull(),
    fileName: text("file_name"),
    /** Remarques de lecture (ex. « prix TTC », « remise de 30 % indiquée en bas de page »). */
    notes: text("notes"),
    status: importStatus("status").notNull().default("brouillon"),
    /** Lignes extraites (voir src/lib/catalog-import.ts : ImportRow). */
    rows: jsonb("rows").notNull(),
    /** Bilan après application : créés, mis à jour, ignorés. */
    summary: jsonb("summary"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    appliedBy: uuid("applied_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("catalog_imports_org_id_uq").on(t.orgId, t.id),
    foreignKey({
      name: "catalog_imports_supplier_fk",
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }),
    index("catalog_imports_org_idx").on(t.orgId, t.createdAt),
  ],
);

/**
 * Reprise de l'historique (devis, factures, avoirs d'un ancien logiciel). Comme pour les grilles de prix,
 * le fichier lu devient un BROUILLON relu par l'utilisateur ; rien n'est créé avant sa validation.
 */
export const historyImports = pgTable(
  "history_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Logiciel d'origine (« EBP », « Excel »…). */
    label: text("label").notNull(),
    fileName: text("file_name"),
    status: importStatus("status").notNull().default("brouillon"),
    /** Brouillon : documents, clients, équipements et contrats proposés (voir src/lib/history-import.ts). */
    draft: jsonb("draft").notNull(),
    summary: jsonb("summary"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    appliedBy: uuid("applied_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [unique("history_imports_org_id_uq").on(t.orgId, t.id), index("history_imports_org_idx").on(t.orgId, t.createdAt)],
);

export type HistoryImport = typeof historyImports.$inferSelect;

export type Supplier = typeof suppliers.$inferSelect;
export type CatalogItem = typeof catalogItems.$inferSelect;
export type ItemPriceHistory = typeof itemPriceHistory.$inferSelect;
export type CatalogImport = typeof catalogImports.$inferSelect;

// ─── Lot D : devis, factures, acomptes, avoirs ─────────────────────────────

/**
 * brouillon : modifiable, sans numéro.
 * finalise : numéroté et figé (devis envoyé / facture émise). Plus aucune modification possible.
 * accepte / refuse : réponse du client à un devis.
 * annule : devis classé sans suite par l'entreprise (ou version non retenue) — ni signé ni refusé,
 * il sort du pipeline et des taux de conversion.
 */
export const documentStatus = pgEnum("document_status", ["brouillon", "finalise", "accepte", "refuse", "annule"]);
/** « remise » : ligne générée par une option de fin de document (remise globale, par taux de TVA). */
export const lineKind = pgEnum("line_kind", ["article", "section", "deduction", "remise"]);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    type: docType("type").notNull(),
    status: documentStatus("status").notNull().default("brouillon"),
    /** Attribué à la validation, jamais avant (aucun trou possible dans la séquence). */
    number: text("number"),
    clientId: uuid("client_id").notNull(),
    /** Lieu d'intervention (adresse du chantier / de livraison). */
    siteId: uuid("site_id"),
    /** Devis d'origine (facture, acompte) ou facture corrigée (avoir). */
    sourceId: uuid("source_id"),
    subject: text("subject"),
    issueDate: date("issue_date", { mode: "string" }),
    validUntil: date("valid_until", { mode: "string" }),
    workStartDate: date("work_start_date", { mode: "string" }),
    workDuration: text("work_duration"),
    /** Date de la prestation / de la vente (facture). */
    serviceDate: date("service_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    /** N° de bon de commande du client (mention obligatoire s'il en a émis un). */
    purchaseOrderRef: text("purchase_order_ref"),
    /** Facture d'un contrat d'entretien (lot H). */
    contractId: uuid("contract_id"),
    /** Pourcentage d'une facture d'acompte. */
    depositPercent: integer("deposit_percent"),
    /** Texte imprimé sur le document (conditions particulières). */
    publicNotes: text("public_notes"),
    internalNotes: text("internal_notes"),
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    totalTaxCents: integer("total_tax_cents").notNull().default(0),
    totalTtcCents: integer("total_ttc_cents").notNull().default(0),
    /** Coût d'achat des lignes (marge estimée, rentabilité). */
    totalCostCents: integer("total_cost_cents").notNull().default(0),
    paidCents: integer("paid_cents").notNull().default(0),
    /** Montant TTC des avoirs émis sur cette facture. */
    creditedCents: integer("credited_cents").notNull().default(0),
    /** Options de fin de document : remise globale HT (positive). */
    discountCents: integer("discount_cents").notNull().default(0),
    /** Déductions définitives du net à payer (prorata, autres), TTC. */
    deductionCents: integer("deduction_cents").notNull().default(0),
    /** Primes avancées par l'entreprise, déduites du reste à payer du client et attendues d'un organisme. */
    primeCents: integer("prime_cents").notNull().default(0),
    /** Part des primes déjà versée par les organismes (règlements « prime »). */
    primePaidCents: integer("prime_paid_cents").notNull().default(0),
    /** Document tel qu'émis (mentions, identité, client, lignes) : le PDF est toujours reconstruit à l'identique. */
    snapshot: jsonb("snapshot"),
    snapshotSha256: text("snapshot_sha256"),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    finalizedBy: uuid("finalized_by").references(() => users.id, { onDelete: "set null" }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    /** Suivi commercial d'un devis (pipeline) : prochaine action prévue et note libre. */
    followUpOn: date("follow_up_on", { mode: "string" }),
    followUpNote: text("follow_up_note"),
    /**
     * Versions d'un même devis (ex. une en Panasonic, une en Midea) : même identifiant de groupe
     * (celui de la première version). Une seule affaire dans les statistiques.
     */
    variantGroupId: uuid("variant_group_id"),
    /** Nom de la version, imprimé sur le devis (« Panasonic », « Option économique »…). */
    variantLabel: text("variant_label"),
    /** Devis annulé : « annule » (sans suite) ou « version_non_retenue » (une autre version a été signée). */
    closedReason: text("closed_reason"),
    /** Lien de consultation / signature envoyé au client (empreinte du jeton). */
    shareTokenHash: text("share_token_hash"),
    shareExpiresAt: timestamp("share_expires_at", { withTimezone: true }),
    /** Matériel sorti du stock pour ce chantier (évite une double sortie). */
    stockIssuedAt: timestamp("stock_issued_at", { withTimezone: true }),
    /**
     * Reprise d'historique : document émis par l'ancien logiciel (EBP…) et recopié ici pour le suivi
     * (chiffre d'affaires, impayés, parc, contrats). Il garde son numéro d'origine, n'a pas de PDF
     * ClimTerrain, ne se modifie pas et ne part pas dans les exports comptables (déjà passé par l'ancien logiciel).
     */
    importedAt: timestamp("imported_at", { withTimezone: true }),
    importId: uuid("import_id"),
    /** Logiciel d'origine affiché (« EBP », « Excel »…). */
    importSource: text("import_source"),
    /** Part déjà réglée dans l'ancien logiciel (comprise dans paid_cents, sans règlement enregistré ici). */
    importedPaidCents: integer("imported_paid_cents").notNull().default(0),
    /** Devis déjà facturé dans l'ancien logiciel (il n'est plus « à facturer »). */
    importedInvoiced: boolean("imported_invoiced").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("documents_org_id_uq").on(t.orgId, t.id),
    index("documents_import_idx").on(t.orgId, t.importId),
    foreignKey({ name: "documents_import_fk", columns: [t.orgId, t.importId], foreignColumns: [historyImports.orgId, historyImports.id] }),
    uniqueIndex("documents_number_uq").on(t.orgId, t.type, t.number),
    uniqueIndex("documents_share_uq").on(t.shareTokenHash),
    foreignKey({ name: "documents_client_fk", columns: [t.orgId, t.clientId], foreignColumns: [clients.orgId, clients.id] }),
    foreignKey({ name: "documents_site_fk", columns: [t.orgId, t.siteId], foreignColumns: [sites.orgId, sites.id] }),
    foreignKey({ name: "documents_source_fk", columns: [t.orgId, t.sourceId], foreignColumns: [t.orgId, t.id] }),
    index("documents_org_type_idx").on(t.orgId, t.type, t.createdAt),
    index("documents_org_client_idx").on(t.orgId, t.clientId),
    index("documents_org_source_idx").on(t.orgId, t.sourceId),
    index("documents_org_variant_idx").on(t.orgId, t.variantGroupId),
    check("documents_number_ck", sql`(${t.status} = 'brouillon') = (${t.number} is null)`),
  ],
);

export const documentLines = pgTable(
  "document_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull(),
    position: integer("position").notNull(),
    kind: lineKind("kind").notNull().default("article"),
    itemId: uuid("item_id"),
    /** Nature de l'article (biens / services) pour la mention « nature de l'opération ». */
    itemKind: itemKind("item_kind"),
    designation: text("designation").notNull(),
    description: text("description"),
    /** Quantité ×1000 (2,5 m → 2500). */
    quantityX1000: integer("quantity_x1000").notNull().default(1000),
    unit: text("unit").notNull().default("u"),
    unitPriceCents: integer("unit_price_cents").notNull().default(0),
    /** Remise de la ligne en points de base (1000 = 10 %). */
    discountBp: integer("discount_bp").notNull().default(0),
    taxRateId: uuid("tax_rate_id"),
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    /** Prix d'achat unitaire au moment de la saisie (marge, rentabilité). */
    unitCostCents: integer("unit_cost_cents"),
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    /** Acompte déduit (ligne de déduction d'une facture finale). */
    deductedDocumentId: uuid("deducted_document_id"),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "document_lines_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }).onDelete("cascade"),
    foreignKey({ name: "document_lines_item_fk", columns: [t.orgId, t.itemId], foreignColumns: [catalogItems.orgId, catalogItems.id] }),
    foreignKey({ name: "document_lines_tax_fk", columns: [t.orgId, t.taxRateId], foreignColumns: [taxRates.orgId, taxRates.id] }),
    index("document_lines_doc_idx").on(t.orgId, t.documentId, t.position),
    index("document_lines_item_idx").on(t.orgId, t.itemId),
    check("document_lines_discount_ck", sql`${t.discountBp} between 0 and 10000`),
  ],
);

export const paymentMethod = pgEnum("payment_method", ["virement", "cheque", "especes", "carte", "prelevement", "prime"]);

export const documentPayments = pgTable(
  "document_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    method: paymentMethod("method").notNull(),
    reference: text("reference"),
    /** Pointé sur le relevé bancaire (rapprochement). */
    bankCheckedOn: date("bank_checked_on", { mode: "string" }),
    /**
     * Un règlement enregistré ne se supprime ni ne se modifie (inaltérabilité) : il s'annule,
     * avec la date, l'auteur et le motif. Un déclencheur en base l'impose.
     */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledOn: date("cancelled_on", { mode: "string" }),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
    cancelReason: text("cancel_reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "document_payments_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }).onDelete("cascade"),
    index("document_payments_doc_idx").on(t.orgId, t.documentId),
    check("document_payments_amount_ck", sql`${t.amountCents} > 0`),
  ],
);

export const signatureVia = pgEnum("signature_via", ["sur_place", "lien", "papier"]);

/** Accord du client sur un devis (signature manuscrite à l'écran, ou signé sur papier). */
export const documentSignatures = pgTable(
  "document_signatures",
  {
    documentId: uuid("document_id").primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    signerName: text("signer_name").notNull(),
    via: signatureVia("via").notNull(),
    /** Image PNG de la signature (absente si signé sur papier). */
    image: bytea("image"),
    /** Le client a signé la mention pour le taux réduit de TVA. */
    attestationSigned: boolean("attestation_signed").notNull().default(false),
    signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "document_signatures_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }).onDelete("cascade"),
  ],
);

// ─── Options de fin de document (remise, prorata, acompte, primes, autres) ─

export const docOptionKind = pgEnum("doc_option_kind", ["remise", "prorata", "acompte", "prime", "autre"]);
/** avant_tva : réduit le total HT ; net_a_payer : déduit après le TTC ; mention : texte et montant indicatif. */
export const docOptionEffect = pgEnum("doc_option_effect", ["avant_tva", "net_a_payer", "mention"]);
/** avancee : l'entreprise déduit la prime et attend l'organisme ; informative : le client la perçoit lui-même. */
export const primeTreatment = pgEnum("prime_treatment", ["avancee", "informative"]);

/** Primes et aides enregistrées par l'entreprise (Agir Plus, CEE, MaPrimeRénov'…). */
export const primeTypes = pgTable(
  "prime_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Nom interne (« Agir Plus clim 9000 BTU A+++ »). */
    name: text("name").notNull(),
    /** Libellé imprimé sur le devis et la facture. */
    label: text("label").notNull(),
    /** Organisme qui verse la prime. */
    payer: text("payer"),
    /** Montant proposé : fixe (centimes) ou pourcentage du TTC (points de base) ; les deux vides = saisi à chaque fois. */
    defaultAmountCents: integer("default_amount_cents"),
    defaultPercentBp: integer("default_percent_bp"),
    treatment: primeTreatment("treatment").notNull().default("avancee"),
    /** Délai de versement par l'organisme, compté depuis la facture (trésorerie). */
    paymentDelayDays: integer("payment_delay_days").notNull().default(60),
    /** Mentions imprimées sur le document quand la prime est appliquée. */
    mentions: text("mentions"),
    active: boolean("active").notNull().default(true),
    ...syncColumns,
  },
  (t) => [
    unique("prime_types_org_id_uq").on(t.orgId, t.id),
    index("prime_types_org_idx").on(t.orgId),
    check("prime_types_delay_ck", sql`${t.paymentDelayDays} between 0 and 730`),
  ],
);

export const documentOptions = pgTable(
  "document_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull(),
    position: integer("position").notNull(),
    kind: docOptionKind("kind").notNull(),
    effect: docOptionEffect("effect").notNull(),
    label: text("label").notNull(),
    /** Pourcentage (points de base) ou montant (centimes) : l'un des deux. */
    percentBp: integer("percent_bp"),
    amountCents: integer("amount_cents"),
    /** Prime : type enregistré et copie de ses réglages au moment de l'ajout. */
    primeTypeId: uuid("prime_type_id"),
    payer: text("payer"),
    treatment: primeTreatment("treatment"),
    delayDays: integer("delay_days"),
    /** Texte imprimé (mentions de la prime, mention libre). */
    mentions: text("mentions"),
    /** Montant calculé (HT pour une remise, TTC sinon). */
    computedCents: integer("computed_cents").notNull().default(0),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "document_options_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }).onDelete("cascade"),
    foreignKey({ name: "document_options_prime_fk", columns: [t.orgId, t.primeTypeId], foreignColumns: [primeTypes.orgId, primeTypes.id] }),
    index("document_options_doc_idx").on(t.orgId, t.documentId, t.position),
    check("document_options_value_ck", sql`(${t.percentBp} is null or ${t.percentBp} between 0 and 10000) and (${t.amountCents} is null or ${t.amountCents} >= 0)`),
  ],
);

export type DocumentOptionRow = typeof documentOptions.$inferSelect;
export type PrimeTypeRow = typeof primeTypes.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;
export type DocumentLineRow = typeof documentLines.$inferSelect;
export type DocumentPayment = typeof documentPayments.$inferSelect;

// ─── Lot E : achats et stock ───────────────────────────────────────────────

export const poStatus = pgEnum("po_status", ["brouillon", "envoye", "recu_partiel", "recu", "annule"]);

/** Bon de commande fournisseur. Numéroté (série « commande ») quand il est envoyé. */
export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    supplierId: uuid("supplier_id").notNull(),
    status: poStatus("status").notNull().default("brouillon"),
    number: text("number"),
    orderDate: date("order_date", { mode: "string" }),
    expectedDate: date("expected_date", { mode: "string" }),
    /** Devis à l'origine de la commande (commande « en un clic »). */
    sourceDocumentId: uuid("source_document_id"),
    deliveryAddress: text("delivery_address"),
    notes: text("notes"),
    internalNotes: text("internal_notes"),
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    shareTokenHash: text("share_token_hash"),
    shareExpiresAt: timestamp("share_expires_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("purchase_orders_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("purchase_orders_number_uq").on(t.orgId, t.number),
    uniqueIndex("purchase_orders_share_uq").on(t.shareTokenHash),
    foreignKey({ name: "purchase_orders_supplier_fk", columns: [t.orgId, t.supplierId], foreignColumns: [suppliers.orgId, suppliers.id] }),
    foreignKey({ name: "purchase_orders_document_fk", columns: [t.orgId, t.sourceDocumentId], foreignColumns: [documents.orgId, documents.id] }),
    index("purchase_orders_org_idx").on(t.orgId, t.createdAt),
    index("purchase_orders_source_idx").on(t.orgId, t.sourceDocumentId),
  ],
);

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    position: integer("position").notNull(),
    itemId: uuid("item_id"),
    designation: text("designation").notNull(),
    supplierRef: text("supplier_ref"),
    quantityX1000: integer("quantity_x1000").notNull(),
    receivedX1000: integer("received_x1000").notNull().default(0),
    unit: text("unit").notNull().default("u"),
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "purchase_order_lines_order_fk", columns: [t.orgId, t.orderId], foreignColumns: [purchaseOrders.orgId, purchaseOrders.id] }).onDelete("cascade"),
    foreignKey({ name: "purchase_order_lines_item_fk", columns: [t.orgId, t.itemId], foreignColumns: [catalogItems.orgId, catalogItems.id] }),
    index("purchase_order_lines_order_idx").on(t.orgId, t.orderId, t.position),
    check("purchase_order_lines_qty_ck", sql`${t.quantityX1000} > 0 and ${t.receivedX1000} >= 0`),
  ],
);

// ─── Matériel de l'entreprise (groupe électrogène, véhicules, nacelle…) ─────

/**
 * Matériel de l'entreprise, mis à disposition des chantiers. Son coût d'usage par jour est
 * imputé aux chantiers ; ses dépenses (carburant, entretien, réparations) lui sont affectées.
 */
export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** vehicule, groupe_electrogene, nacelle, echafaudage, outillage, mesure, autre */
    kind: text("kind").notNull().default("outillage"),
    /** Immatriculation ou n° de série. */
    identifier: text("identifier"),
    brand: text("brand"),
    model: text("model"),
    acquiredOn: date("acquired_on", { mode: "string" }),
    purchaseCents: integer("purchase_cents"),
    /** Coût d'usage d'une journée, imputé au chantier qui l'a (rentabilité). */
    dailyCostCents: integer("daily_cost_cents"),
    /** actif, en_panne, sorti (vendu, réformé) */
    status: text("status").notNull().default("actif"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("assets_org_id_uq").on(t.orgId, t.id),
    index("assets_org_idx").on(t.orgId, t.name),
    check("assets_status_ck", sql`${t.status} in ('actif', 'en_panne', 'sorti')`),
    check("assets_amounts_ck", sql`coalesce(${t.purchaseCents}, 0) >= 0 and coalesce(${t.dailyCostCents}, 0) >= 0`),
  ],
);

export const purchaseCategory = pgEnum("purchase_category", ["materiel", "sous_traitance", "outillage", "vehicule", "frais_generaux", "autre"]);

/** Facture reçue d'un fournisseur (pré-comptabilité, rentabilité des chantiers). */
export const purchaseInvoices = pgTable(
  "purchase_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    supplierId: uuid("supplier_id").notNull(),
    /** N° de la facture chez le fournisseur. */
    supplierNumber: text("supplier_number").notNull(),
    invoiceDate: date("invoice_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    totalHtCents: integer("total_ht_cents").notNull(),
    totalTaxCents: integer("total_tax_cents").notNull().default(0),
    totalTtcCents: integer("total_ttc_cents").notNull(),
    category: purchaseCategory("category").notNull().default("materiel"),
    purchaseOrderId: uuid("purchase_order_id"),
    /** Chantier concerné (devis ou facture client) : coût réel du chantier. */
    documentId: uuid("document_id"),
    /** Matériel concerné (carburant d'un véhicule, réparation du groupe…). */
    assetId: uuid("asset_id"),
    /** Membre concerné (facture du sous-traitant, formation, équipement de protection…). */
    memberId: uuid("member_id").references(() => users.id, { onDelete: "set null" }),
    /** Nature de la dépense pour le matériel ou le membre : carburant, entretien, reparation… */
    expenseKind: text("expense_kind"),
    paidOn: date("paid_on", { mode: "string" }),
    paymentMethod: paymentMethod("payment_method"),
    /** Pointé sur le relevé bancaire (rapprochement). */
    bankCheckedOn: date("bank_checked_on", { mode: "string" }),
    /**
     * Pièce justificative : « facture » (TVA déductible), « ticket » (reçu, ticket de caisse)
     * ou « aucun » (prélèvement, cotisation…). TVA à zéro hors facture.
     */
    receiptKind: text("receipt_kind").notNull().default("facture"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("purchase_invoices_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("purchase_invoices_number_uq").on(t.orgId, t.supplierId, t.supplierNumber).where(sql`deleted_at is null`),
    foreignKey({ name: "purchase_invoices_supplier_fk", columns: [t.orgId, t.supplierId], foreignColumns: [suppliers.orgId, suppliers.id] }),
    foreignKey({ name: "purchase_invoices_order_fk", columns: [t.orgId, t.purchaseOrderId], foreignColumns: [purchaseOrders.orgId, purchaseOrders.id] }),
    foreignKey({ name: "purchase_invoices_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    foreignKey({ name: "purchase_invoices_asset_fk", columns: [t.orgId, t.assetId], foreignColumns: [assets.orgId, assets.id] }),
    index("purchase_invoices_asset_idx").on(t.orgId, t.assetId),
    index("purchase_invoices_member_idx").on(t.orgId, t.memberId),
    index("purchase_invoices_org_idx").on(t.orgId, t.invoiceDate),
    index("purchase_invoices_document_idx").on(t.orgId, t.documentId),
    check("purchase_invoices_amounts_ck", sql`${t.totalTtcCents} = ${t.totalHtCents} + ${t.totalTaxCents}`),
    check("purchase_invoices_receipt_ck", sql`${t.receiptKind} in ('facture', 'ticket', 'aucun') and (${t.receiptKind} = 'facture' or ${t.totalTaxCents} = 0)`),
  ],
);

/** Pièce jointe d'une facture d'achat (PDF ou photo). */
export const purchaseInvoiceFiles = pgTable(
  "purchase_invoice_files",
  {
    invoiceId: uuid("invoice_id").primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    /** Empreinte SHA-256 du fichier tel que reçu (preuve qu'il n'a pas été modifié) et horodatage du dépôt. */
    sha256: text("sha256"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).defaultNow(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "purchase_invoice_files_invoice_fk", columns: [t.orgId, t.invoiceId], foreignColumns: [purchaseInvoices.orgId, purchaseInvoices.id] }).onDelete("cascade"),
  ],
);

export const stockMoveKind = pgEnum("stock_move_kind", ["reception", "sortie", "ajustement", "inventaire"]);

/** Mouvements de stock : le stock d'un article est la somme de ses mouvements. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    /** Signé : positif à l'entrée, négatif à la sortie (×1000). */
    quantityX1000: integer("quantity_x1000").notNull(),
    kind: stockMoveKind("kind").notNull(),
    unitCostCents: integer("unit_cost_cents"),
    purchaseOrderId: uuid("purchase_order_id"),
    documentId: uuid("document_id"),
    serialId: uuid("serial_id"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "stock_movements_item_fk", columns: [t.orgId, t.itemId], foreignColumns: [catalogItems.orgId, catalogItems.id] }),
    foreignKey({ name: "stock_movements_order_fk", columns: [t.orgId, t.purchaseOrderId], foreignColumns: [purchaseOrders.orgId, purchaseOrders.id] }),
    foreignKey({ name: "stock_movements_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    index("stock_movements_item_idx").on(t.orgId, t.itemId, t.createdAt),
    check("stock_movements_qty_ck", sql`${t.quantityX1000} <> 0`),
  ],
);

export const serialStatus = pgEnum("serial_status", ["en_stock", "installe", "hors_service"]);

/** Numéros de série suivis de la réception jusqu'au client (puis au parc d'équipements, lot F). */
export const serialNumbers = pgTable(
  "serial_numbers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    /** Toujours en majuscules, sans espaces autour. */
    serial: text("serial").notNull(),
    status: serialStatus("status").notNull().default("en_stock"),
    supplierId: uuid("supplier_id"),
    purchaseOrderId: uuid("purchase_order_id"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    documentId: uuid("document_id"),
    clientId: uuid("client_id"),
    siteId: uuid("site_id"),
    installedAt: timestamp("installed_at", { withTimezone: true }),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("serial_numbers_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("serial_numbers_item_serial_uq").on(t.orgId, t.itemId, t.serial),
    foreignKey({ name: "serial_numbers_item_fk", columns: [t.orgId, t.itemId], foreignColumns: [catalogItems.orgId, catalogItems.id] }),
    foreignKey({ name: "serial_numbers_supplier_fk", columns: [t.orgId, t.supplierId], foreignColumns: [suppliers.orgId, suppliers.id] }),
    foreignKey({ name: "serial_numbers_order_fk", columns: [t.orgId, t.purchaseOrderId], foreignColumns: [purchaseOrders.orgId, purchaseOrders.id] }),
    foreignKey({ name: "serial_numbers_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    foreignKey({ name: "serial_numbers_client_fk", columns: [t.orgId, t.clientId], foreignColumns: [clients.orgId, clients.id] }),
    foreignKey({ name: "serial_numbers_site_fk", columns: [t.orgId, t.siteId], foreignColumns: [sites.orgId, sites.id] }),
    index("serial_numbers_serial_idx").on(t.orgId, t.serial),
  ],
);

export type PurchaseOrder = typeof purchaseOrders.$inferSelect;
export type PurchaseOrderLine = typeof purchaseOrderLines.$inferSelect;
export type PurchaseInvoice = typeof purchaseInvoices.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type SerialNumber = typeof serialNumbers.$inferSelect;


// ─── Lot F : parc d'équipements, interventions, fluides frigorigènes ───────

export const equipmentKind = pgEnum("equipment_kind", [
  "split_mural",
  "console",
  "cassette",
  "gainable",
  "groupe_exterieur",
  "pac_air_eau",
  "vrv",
  "chauffe_eau_thermo",
  "froid_commercial",
  "autre",
]);
export const equipmentStatus = pgEnum("equipment_status", ["en_service", "hors_service"]);

/**
 * Équipement installé chez un client (parc). La charge et le fluide servent au calcul de
 * l'équivalent CO2 et de la périodicité des contrôles d'étanchéité (règlement UE 2024/573).
 */
export const equipments = pgTable(
  "equipments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    siteId: uuid("site_id"),
    kind: equipmentKind("kind").notNull().default("split_mural"),
    status: equipmentStatus("status").notNull().default("en_service"),
    brand: text("brand"),
    model: text("model"),
    serial: text("serial"),
    /** Appareil issu du stock (lot E) : lien vers son numéro de série. */
    serialNumberId: uuid("serial_number_id"),
    itemId: uuid("item_id"),
    /** Emplacement chez le client : « Chambre 1 », « Toiture »… */
    location: text("location"),
    powerKw: text("power_kw"),
    /** Code du fluide (R32, R410A…) ; « autre » : PRG saisi. */
    refrigerant: text("refrigerant"),
    customGwp: doublePrecision("custom_gwp"),
    /** Charge totale (usine + complément), en grammes. */
    chargeGrams: integer("charge_grams"),
    hermeticallySealed: boolean("hermetically_sealed").notNull().default(false),
    /** Système permanent de détection des fuites. */
    leakDetection: boolean("leak_detection").notNull().default(false),
    installedOn: date("installed_on", { mode: "string" }),
    warrantyUntil: date("warranty_until", { mode: "string" }),
    /** Dernier contrôle d'étanchéité et fuite constatée non réparée (tenus à jour par les interventions). */
    lastLeakCheckOn: date("last_leak_check_on", { mode: "string" }),
    nextLeakCheckOn: date("next_leak_check_on", { mode: "string" }),
    leakOpen: boolean("leak_open").notNull().default(false),
    lastServiceOn: date("last_service_on", { mode: "string" }),
    /** Jeton du QR code collé sur l'appareil. */
    qrToken: text("qr_token").notNull(),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("equipments_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("equipments_qr_uq").on(t.qrToken),
    uniqueIndex("equipments_serial_number_uq").on(t.orgId, t.serialNumberId),
    foreignKey({ name: "equipments_client_fk", columns: [t.orgId, t.clientId], foreignColumns: [clients.orgId, clients.id] }),
    foreignKey({ name: "equipments_site_fk", columns: [t.orgId, t.siteId], foreignColumns: [sites.orgId, sites.id] }),
    foreignKey({ name: "equipments_serial_fk", columns: [t.orgId, t.serialNumberId], foreignColumns: [serialNumbers.orgId, serialNumbers.id] }),
    foreignKey({ name: "equipments_item_fk", columns: [t.orgId, t.itemId], foreignColumns: [catalogItems.orgId, catalogItems.id] }),
    index("equipments_client_idx").on(t.orgId, t.clientId),
    index("equipments_site_idx").on(t.orgId, t.siteId),
    index("equipments_leak_idx").on(t.orgId, t.nextLeakCheckOn),
  ],
);

export const interventionType = pgEnum("intervention_type", [
  "installation",
  "mise_en_service",
  "entretien",
  "depannage",
  "controle_etancheite",
  "demontage",
  "visite",
  "autre",
]);
export const interventionStatus = pgEnum("intervention_status", ["planifiee", "en_cours", "terminee", "annulee"]);

/**
 * Intervention chez un client. Terminée : numérotée, rapport et fiches fluides figés
 * (instantané + empreinte SHA-256), plus aucune modification possible.
 */
export const interventions = pgTable(
  "interventions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    number: text("number"),
    type: interventionType("type").notNull().default("entretien"),
    status: interventionStatus("status").notNull().default("planifiee"),
    clientId: uuid("client_id").notNull(),
    siteId: uuid("site_id"),
    /** Devis ou facture à l'origine (chantier). */
    documentId: uuid("document_id"),
    /** Visite d'un contrat d'entretien (lot H). */
    contractId: uuid("contract_id"),
    title: text("title").notNull(),
    /** Ce qu'il faut faire (consigne du bureau). */
    instructions: text("instructions"),
    scheduledStart: timestamp("scheduled_start", { withTimezone: true }),
    scheduledEnd: timestamp("scheduled_end", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Rapport : travaux réalisés, puis recommandations au client. */
    report: text("report"),
    recommendations: text("recommendations"),
    signerName: text("signer_name"),
    signature: bytea("signature"),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    clientAbsent: boolean("client_absent").notNull().default(false),
    snapshot: jsonb("snapshot"),
    snapshotSha256: text("snapshot_sha256"),
    shareTokenHash: text("share_token_hash"),
    shareExpiresAt: timestamp("share_expires_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    finishedBy: uuid("finished_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("interventions_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("interventions_number_uq").on(t.orgId, t.number),
    uniqueIndex("interventions_share_uq").on(t.shareTokenHash),
    foreignKey({ name: "interventions_client_fk", columns: [t.orgId, t.clientId], foreignColumns: [clients.orgId, clients.id] }),
    foreignKey({ name: "interventions_site_fk", columns: [t.orgId, t.siteId], foreignColumns: [sites.orgId, sites.id] }),
    foreignKey({ name: "interventions_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    index("interventions_schedule_idx").on(t.orgId, t.scheduledStart),
    index("interventions_client_idx").on(t.orgId, t.clientId),
    check("interventions_finished_ck", sql`(${t.status} = 'terminee') = (${t.number} is not null)`),
  ],
);

/** Techniciens affectés à une intervention. */
export const interventionTechnicians = pgTable(
  "intervention_technicians",
  {
    interventionId: uuid("intervention_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ...syncColumns,
  },
  (t) => [
    primaryKey({ columns: [t.interventionId, t.userId] }),
    foreignKey({ name: "intervention_technicians_intervention_fk", columns: [t.orgId, t.interventionId], foreignColumns: [interventions.orgId, interventions.id] }).onDelete("cascade"),
    index("intervention_technicians_user_idx").on(t.orgId, t.userId),
  ],
);

/** Équipements concernés par une intervention. */
export const interventionEquipments = pgTable(
  "intervention_equipments",
  {
    interventionId: uuid("intervention_id").notNull(),
    equipmentId: uuid("equipment_id").notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Constat ou travaux propres à cet appareil. */
    note: text("note"),
    ...syncColumns,
  },
  (t) => [
    primaryKey({ columns: [t.interventionId, t.equipmentId] }),
    foreignKey({ name: "intervention_equipments_intervention_fk", columns: [t.orgId, t.interventionId], foreignColumns: [interventions.orgId, interventions.id] }).onDelete("cascade"),
    foreignKey({ name: "intervention_equipments_equipment_fk", columns: [t.orgId, t.equipmentId], foreignColumns: [equipments.orgId, equipments.id] }),
    index("intervention_equipments_equipment_idx").on(t.orgId, t.equipmentId),
  ],
);

/** Photos d'intervention (réduites sur le téléphone avant envoi). */
export const interventionPhotos = pgTable(
  "intervention_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    interventionId: uuid("intervention_id").notNull(),
    caption: text("caption"),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sha256: text("sha256").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "intervention_photos_intervention_fk", columns: [t.orgId, t.interventionId], foreignColumns: [interventions.orgId, interventions.id] }).onDelete("cascade"),
    index("intervention_photos_intervention_idx").on(t.orgId, t.interventionId),
  ],
);

/**
 * Fiche d'intervention fluides (CERFA 15497*04) : une par équipement manipulé ou contrôlé.
 * Quantités en grammes.
 */
export const fluidRecords = pgTable(
  "fluid_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    interventionId: uuid("intervention_id").notNull(),
    equipmentId: uuid("equipment_id").notNull(),
    /** Cases « nature de l'intervention » : assemblage, mise_en_service, modification, maintenance, controle_periodique, controle_non_periodique, demantelement, autre. */
    natures: text("natures").array().notNull().default(sql`'{}'::text[]`),
    natureOther: text("nature_other"),
    leakFound: boolean("leak_found").notNull().default(false),
    leakLocation: text("leak_location"),
    leakRepaired: boolean("leak_repaired").notNull().default(false),
    chargedVirginGrams: integer("charged_virgin_grams").notNull().default(0),
    chargedRecycledGrams: integer("charged_recycled_grams").notNull().default(0),
    chargedRegeneratedGrams: integer("charged_regenerated_grams").notNull().default(0),
    /** Changement de fluide : dénomination du fluide chargé. */
    newRefrigerant: text("new_refrigerant"),
    recoveredTreatmentGrams: integer("recovered_treatment_grams").notNull().default(0),
    recoveredReuseGrams: integer("recovered_reuse_grams").notNull().default(0),
    bsffNumber: text("bsff_number"),
    /** Bouteilles utilisées (registre). */
    chargeCylinderId: uuid("charge_cylinder_id"),
    recoveryCylinderId: uuid("recovery_cylinder_id"),
    containerIds: text("container_ids"),
    wasteUnCode: text("waste_un_code"),
    wasteDestination: text("waste_destination"),
    observations: text("observations"),
    ...syncColumns,
  },
  (t) => [
    unique("fluid_records_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("fluid_records_intervention_equipment_uq").on(t.orgId, t.interventionId, t.equipmentId),
    foreignKey({ name: "fluid_records_intervention_fk", columns: [t.orgId, t.interventionId], foreignColumns: [interventions.orgId, interventions.id] }).onDelete("cascade"),
    foreignKey({ name: "fluid_records_equipment_fk", columns: [t.orgId, t.equipmentId], foreignColumns: [equipments.orgId, equipments.id] }),
    check(
      "fluid_records_qty_ck",
      sql`${t.chargedVirginGrams} >= 0 and ${t.chargedRecycledGrams} >= 0 and ${t.chargedRegeneratedGrams} >= 0 and ${t.recoveredTreatmentGrams} >= 0 and ${t.recoveredReuseGrams} >= 0`,
    ),
  ],
);

export const cylinderKind = pgEnum("cylinder_kind", ["neuve", "recuperation"]);
export const cylinderStatus = pgEnum("cylinder_status", ["en_service", "vide", "rendue"]);

/** Bouteille de fluide (neuve chez le distributeur, ou de récupération). */
export const fluidCylinders = pgTable(
  "fluid_cylinders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    identifier: text("identifier").notNull(),
    refrigerant: text("refrigerant").notNull(),
    kind: cylinderKind("kind").notNull(),
    status: cylinderStatus("status").notNull().default("en_service"),
    supplierId: uuid("supplier_id"),
    capacityGrams: integer("capacity_grams"),
    receivedOn: date("received_on", { mode: "string" }).notNull(),
    returnedOn: date("returned_on", { mode: "string" }),
    /** Bon de retour, n° BSFF / Trackdéchets. */
    returnReference: text("return_reference"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("fluid_cylinders_org_id_uq").on(t.orgId, t.id),
    uniqueIndex("fluid_cylinders_identifier_uq").on(t.orgId, t.identifier),
    foreignKey({ name: "fluid_cylinders_supplier_fk", columns: [t.orgId, t.supplierId], foreignColumns: [suppliers.orgId, suppliers.id] }),
  ],
);

export const fluidMoveKind = pgEnum("fluid_move_kind", ["achat", "charge", "recuperation", "retour", "cession", "pesee"]);
export const fluidQuality = pgEnum("fluid_quality", ["vierge", "recycle", "regenere", "dechet"]);

/**
 * Registre des fluides : chaque entrée ou sortie, en grammes (toujours positif ; le sens
 * vient du type). « pesee » corrige le contenu d'une bouteille (écart signé).
 */
export const fluidMovements = pgTable(
  "fluid_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    on: date("on", { mode: "string" }).notNull(),
    kind: fluidMoveKind("kind").notNull(),
    quality: fluidQuality("quality").notNull(),
    refrigerant: text("refrigerant").notNull(),
    /** Grammes ; signé uniquement pour une pesée. */
    grams: integer("grams").notNull(),
    cylinderId: uuid("cylinder_id"),
    interventionId: uuid("intervention_id"),
    fluidRecordId: uuid("fluid_record_id"),
    equipmentId: uuid("equipment_id"),
    reference: text("reference"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "fluid_movements_cylinder_fk", columns: [t.orgId, t.cylinderId], foreignColumns: [fluidCylinders.orgId, fluidCylinders.id] }),
    foreignKey({ name: "fluid_movements_intervention_fk", columns: [t.orgId, t.interventionId], foreignColumns: [interventions.orgId, interventions.id] }),
    foreignKey({ name: "fluid_movements_record_fk", columns: [t.orgId, t.fluidRecordId], foreignColumns: [fluidRecords.orgId, fluidRecords.id] }),
    foreignKey({ name: "fluid_movements_equipment_fk", columns: [t.orgId, t.equipmentId], foreignColumns: [equipments.orgId, equipments.id] }),
    index("fluid_movements_org_on_idx").on(t.orgId, t.on),
    index("fluid_movements_cylinder_idx").on(t.orgId, t.cylinderId),
    check("fluid_movements_grams_ck", sql`${t.grams} <> 0 and (${t.kind} = 'pesee' or ${t.grams} > 0)`),
  ],
);

export type Equipment = typeof equipments.$inferSelect;
export type Intervention = typeof interventions.$inferSelect;
export type FluidRecord = typeof fluidRecords.$inferSelect;
export type FluidCylinder = typeof fluidCylinders.$inferSelect;
export type FluidMovement = typeof fluidMovements.$inferSelect;


// ─── Lot G : rentabilité des chantiers ─────────────────────────────────────

/** Coût horaire chargé d'un membre (salaire + charges), pour la main-d'œuvre des chantiers. */
export const memberCosts = pgTable(
  "member_costs",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hourlyCostCents: integer("hourly_cost_cents").notNull(),
    ...syncColumns,
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] }), check("member_costs_positive_ck", sql`${t.hourlyCostCents} >= 0`)],
);

export const jobCostKind = pgEnum("job_cost_kind", ["main_oeuvre", "materiel", "sous_traitance", "deplacement", "location", "autre"]);

/** Coût d'un chantier saisi à la main (heures, frais, matériel acheté sans facture rattachée…). */
export const jobCosts = pgTable(
  "job_costs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Devis (ou facture sans devis) qui représente le chantier. */
    documentId: uuid("document_id").notNull(),
    kind: jobCostKind("kind").notNull(),
    label: text("label").notNull(),
    on: date("on", { mode: "string" }).notNull(),
    /** Heures (main-d'œuvre) ou quantité, ×1000. */
    quantityX1000: integer("quantity_x1000").notNull().default(1000),
    unitCostCents: integer("unit_cost_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    /** Main-d'œuvre : membre concerné (son coût horaire est repris s'il est connu). */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "job_costs_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    index("job_costs_document_idx").on(t.orgId, t.documentId),
    check("job_costs_amounts_ck", sql`${t.quantityX1000} > 0 and ${t.unitCostCents} >= 0 and ${t.totalCents} >= 0`),
  ],
);

export type JobCost = typeof jobCosts.$inferSelect;


// ─── Lot H : contrats d'entretien et relances ──────────────────────────────

export const contractStatus = pgEnum("contract_status", ["actif", "termine"]);
export const contractBilling = pgEnum("contract_billing", ["periodique", "aucune"]);

/** Contrat d'entretien : visites régulières et, si prévu, facture périodique (préparée en brouillon). */
export const maintenanceContracts = pgTable(
  "maintenance_contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    siteId: uuid("site_id"),
    title: text("title").notNull(),
    status: contractStatus("status").notNull().default("actif"),
    startOn: date("start_on", { mode: "string" }).notNull(),
    /** Fin de la période en cours ; reconduite d'office si tacite reconduction. */
    endOn: date("end_on", { mode: "string" }),
    tacitRenewal: boolean("tacit_renewal").notNull().default(true),
    visitEveryMonths: integer("visit_every_months").notNull().default(12),
    nextVisitOn: date("next_visit_on", { mode: "string" }),
    lastVisitOn: date("last_visit_on", { mode: "string" }),
    billing: contractBilling("billing").notNull().default("periodique"),
    /** Prix HT par période de facturation. */
    priceCents: integer("price_cents").notNull().default(0),
    billEveryMonths: integer("bill_every_months").notNull().default(12),
    taxRateId: uuid("tax_rate_id"),
    nextInvoiceOn: date("next_invoice_on", { mode: "string" }),
    lastInvoiceId: uuid("last_invoice_id"),
    terminatedOn: date("terminated_on", { mode: "string" }),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("maintenance_contracts_org_id_uq").on(t.orgId, t.id),
    foreignKey({ name: "maintenance_contracts_client_fk", columns: [t.orgId, t.clientId], foreignColumns: [clients.orgId, clients.id] }),
    foreignKey({ name: "maintenance_contracts_site_fk", columns: [t.orgId, t.siteId], foreignColumns: [sites.orgId, sites.id] }),
    index("maintenance_contracts_client_idx").on(t.orgId, t.clientId),
    index("maintenance_contracts_visit_idx").on(t.orgId, t.nextVisitOn),
    check("maintenance_contracts_periods_ck", sql`${t.visitEveryMonths} between 1 and 60 and ${t.billEveryMonths} between 1 and 60 and ${t.priceCents} >= 0`),
  ],
);

export const contractEquipments = pgTable(
  "contract_equipments",
  {
    contractId: uuid("contract_id").notNull(),
    equipmentId: uuid("equipment_id").notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ...syncColumns,
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.equipmentId] }),
    foreignKey({ name: "contract_equipments_contract_fk", columns: [t.orgId, t.contractId], foreignColumns: [maintenanceContracts.orgId, maintenanceContracts.id] }).onDelete("cascade"),
    foreignKey({ name: "contract_equipments_equipment_fk", columns: [t.orgId, t.equipmentId], foreignColumns: [equipments.orgId, equipments.id] }),
  ],
);

/**
 * Suite donnée à une opportunité (message envoyé, plus tard, ignorée) : elle disparaît de la
 * liste jusqu'à `until` (ou définitivement si ignorée sans date).
 */
export const opportunityActions = pgTable(
  "opportunity_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    refId: uuid("ref_id").notNull(),
    action: text("action").notNull(),
    channel: text("channel"),
    until: date("until", { mode: "string" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [index("opportunity_actions_ref_idx").on(t.orgId, t.kind, t.refId)],
);

export type MaintenanceContract = typeof maintenanceContracts.$inferSelect;
export type OpportunityAction = typeof opportunityActions.$inferSelect;

// ─── Lot I : pilotage (trésorerie prévisionnelle) ─────────────────────────

export const cashDirection = pgEnum("cash_direction", ["entree", "sortie"]);

/**
 * Mouvements prévus saisis à la main : charges fixes (loyer, salaires, URSSAF, crédit véhicule…)
 * ou rentrées hors factures. Récurrents (tous les N mois) ou ponctuels.
 */
export const cashItems = pgTable(
  "cash_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    direction: cashDirection("direction").notNull().default("sortie"),
    /** Montant débité ou crédité sur le compte (TTC), en centimes. */
    amountCents: integer("amount_cents").notNull(),
    /** Prochaine date de passage sur le compte. */
    nextOn: date("next_on", { mode: "string" }).notNull(),
    /** Récurrence en mois (1 = mensuel) ; null = ponctuel. */
    everyMonths: integer("every_months"),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    index("cash_items_org_idx").on(t.orgId, t.nextOn),
    check("cash_items_amount_ck", sql`${t.amountCents} > 0`),
    check("cash_items_every_ck", sql`${t.everyMonths} is null or ${t.everyMonths} between 1 and 24`),
  ],
);
export type CashItem = typeof cashItems.$inferSelect;

/**
 * Entrées d'argent qui ne sont pas des ventes : apport, prêt, subvention, remboursement…
 * (une vente s'encaisse toujours sur une facture). Comme un règlement client, une entrée
 * ne se supprime pas : elle s'annule avec un motif.
 */
export const cashEntries = pgTable(
  "cash_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    label: text("label").notNull(),
    amountCents: integer("amount_cents").notNull(),
    receivedOn: date("received_on", { mode: "string" }).notNull(),
    method: paymentMethod("method").notNull(),
    reference: text("reference"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
    cancelReason: text("cancel_reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    index("cash_entries_org_idx").on(t.orgId, t.receivedOn),
    check("cash_entries_amount_ck", sql`${t.amountCents} > 0`),
    check("cash_entries_category_ck", sql`${t.category} in ('apport', 'pret', 'subvention', 'remboursement', 'autre')`),
  ],
);
export type CashEntry = typeof cashEntries.$inferSelect;

// ─── RH, documents et ressources ──────────────────────────────────────────

/**
 * Pièce suivie avec sa date de fin : attestation de capacité, attestation URSSAF d'un
 * sous-traitant, habilitation électrique d'un salarié, contrôle technique d'un véhicule…
 * « entreprise » : l'entreprise elle-même ; « membre » : un salarié ou un sous-traitant ;
 * « materiel » : un matériel. Le plus récent d'un type fait foi, les anciens restent en historique.
 */
export const complianceDocuments = pgTable(
  "compliance_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    assetId: uuid("asset_id"),
    /** Clé du type (voir src/lib/hr.ts), « autre » avec un libellé libre. */
    type: text("type").notNull(),
    label: text("label"),
    number: text("number"),
    /** Organisme, assureur ou centre de formation. */
    issuer: text("issuer"),
    /** Catégorie, symboles (I, B1V, BR, permis B…). */
    category: text("category"),
    issuedOn: date("issued_on", { mode: "string" }),
    expiresOn: date("expires_on", { mode: "string" }),
    /** Original vu le … (pièce d'identité vérifiée sans en garder de copie). */
    checkedOn: date("checked_on", { mode: "string" }),
    /** Pièce non concernée pour cette personne (ex. pas de véhicule de l'entreprise). */
    notApplicable: boolean("not_applicable").notNull().default(false),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    unique("compliance_documents_org_id_uq").on(t.orgId, t.id),
    foreignKey({ name: "compliance_documents_asset_fk", columns: [t.orgId, t.assetId], foreignColumns: [assets.orgId, assets.id] }).onDelete("cascade"),
    index("compliance_documents_owner_idx").on(t.orgId, t.scope, t.userId, t.assetId),
    index("compliance_documents_expiry_idx").on(t.orgId, t.expiresOn),
    check(
      "compliance_documents_scope_ck",
      sql`(${t.scope} = 'entreprise' and ${t.userId} is null and ${t.assetId} is null) or (${t.scope} = 'membre' and ${t.userId} is not null and ${t.assetId} is null) or (${t.scope} = 'materiel' and ${t.assetId} is not null and ${t.userId} is null)`,
    ),
  ],
);

/** Fichier d'une pièce (PDF ou photo), conservé tel que reçu avec son empreinte. */
export const complianceDocumentFiles = pgTable(
  "compliance_document_files",
  {
    documentId: uuid("document_id").primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    sha256: text("sha256").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "compliance_document_files_doc_fk", columns: [t.orgId, t.documentId], foreignColumns: [complianceDocuments.orgId, complianceDocuments.id] }).onDelete("cascade"),
  ],
);

/** Dossier d'un salarié : contrat et mentions du registre unique du personnel. */
export const employeeProfiles = pgTable(
  "employee_profiles",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** cdi, cdd, apprentissage, professionnalisation, interim, stage, dirigeant, autre */
    contractType: text("contract_type"),
    hiredOn: date("hired_on", { mode: "string" }),
    leftOn: date("left_on", { mode: "string" }),
    /** Emploi et qualification (registre unique du personnel). */
    position: text("position"),
    qualification: text("qualification"),
    birthDate: date("birth_date", { mode: "string" }),
    nationality: text("nationality"),
    /** « F » ou « M » (mention du registre unique du personnel). */
    sex: text("sex"),
    /** Heures payées par semaine, en minutes (35 h = 2100). Sert au coût réel du salarié. */
    weeklyMinutes: integer("weekly_minutes"),
    /** Droit annuel à congés payés, en dixièmes de jour ouvrable (30 j = 300). */
    annualLeaveX10: integer("annual_leave_x10").notNull().default(300),
    /** Conduit un véhicule de l'entreprise (permis à vérifier). */
    drivesCompanyVehicle: boolean("drives_company_vehicle").notNull().default(false),
    /** Salarié hors Union européenne : titre de séjour valant autorisation de travail à garder en copie. */
    needsWorkPermit: boolean("needs_work_permit").notNull().default(false),
    emergencyName: text("emergency_name"),
    emergencyPhone: text("emergency_phone"),
    notes: text("notes"),
    ...syncColumns,
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId] }),
    check("employee_profiles_sex_ck", sql`${t.sex} is null or ${t.sex} in ('F', 'M')`),
    check("employee_profiles_dates_ck", sql`${t.leftOn} is null or ${t.hiredOn} is null or ${t.leftOn} >= ${t.hiredOn}`),
  ],
);

/**
 * Historique du coût horaire chargé d'un membre : une augmentation ne change pas la
 * rentabilité des chantiers déjà faits. Le coût en vigueur est recopié dans `member_costs`.
 */
export const memberRates = pgTable(
  "member_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    /** Détail du calcul (facultatif) : brut horaire, charges patronales et caisse congés BTP (en ‱). */
    grossHourlyCents: integer("gross_hourly_cents"),
    chargesRateBp: integer("charges_rate_bp"),
    leaveFundRateBp: integer("leave_fund_rate_bp"),
    hourlyCostCents: integer("hourly_cost_cents").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    index("member_rates_user_idx").on(t.orgId, t.userId, t.effectiveFrom),
    check("member_rates_positive_ck", sql`${t.hourlyCostCents} >= 0`),
  ],
);

/** Congés et absences : demandés par le salarié (ou saisis par le bureau), validés par le bureau. */
export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** conges_payes, rtt, sans_solde, formation, intemperies, arret, evenement_familial, autre */
    kind: text("kind").notNull(),
    startOn: date("start_on", { mode: "string" }).notNull(),
    endOn: date("end_on", { mode: "string" }).notNull(),
    /** Demi-journées : commence l'après-midi, finit à midi. */
    startHalf: boolean("start_half").notNull().default(false),
    endHalf: boolean("end_half").notNull().default(false),
    /** Jours ouvrables décomptés, en dixièmes. */
    daysX10: integer("days_x10").notNull(),
    /** demande, acceptee, refusee, annulee */
    status: text("status").notNull().default("demande"),
    comment: text("comment"),
    decisionNote: text("decision_note"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    ...syncColumns,
  },
  (t) => [
    index("leave_requests_user_idx").on(t.orgId, t.userId, t.startOn),
    index("leave_requests_period_idx").on(t.orgId, t.startOn, t.endOn),
    check("leave_requests_dates_ck", sql`${t.endOn} >= ${t.startOn}`),
    check("leave_requests_status_ck", sql`${t.status} in ('demande', 'acceptee', 'refusee', 'annulee')`),
  ],
);

/** Mise à disposition d'un matériel sur un chantier, du … au … (rentré au dépôt le …). */
export const assetBookings = pgTable(
  "asset_bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    assetId: uuid("asset_id").notNull(),
    /** Chantier (devis ou facture). */
    documentId: uuid("document_id"),
    /** Libellé si pas de chantier (prêt, atelier, location à un client…). */
    label: text("label"),
    startOn: date("start_on", { mode: "string" }).notNull(),
    endOn: date("end_on", { mode: "string" }).notNull(),
    returnedOn: date("returned_on", { mode: "string" }),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...syncColumns,
  },
  (t) => [
    foreignKey({ name: "asset_bookings_asset_fk", columns: [t.orgId, t.assetId], foreignColumns: [assets.orgId, assets.id] }).onDelete("cascade"),
    foreignKey({ name: "asset_bookings_document_fk", columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    index("asset_bookings_asset_idx").on(t.orgId, t.assetId, t.startOn),
    index("asset_bookings_document_idx").on(t.orgId, t.documentId),
    check("asset_bookings_dates_ck", sql`${t.endOn} >= ${t.startOn} and (${t.returnedOn} is null or ${t.returnedOn} >= ${t.startOn})`),
    check("asset_bookings_target_ck", sql`${t.documentId} is not null or ${t.label} is not null`),
  ],
);

// ─── Plateforme : abonnements, prospection ─────────────────────────────────
// Tables du gestionnaire : aucune donnée métier des clients, pas d'accès pour app_tenant.

/**
 * Abonnement d'une entreprise : payé en ligne (Stripe) ou réglé autrement (virement, tarif
 * négocié), saisi par le gestionnaire. Le revenu mensuel récurrent (MRR) en découle.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    orgId: uuid("org_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** stripe ou manuel */
    provider: text("provider").notNull(),
    /** active, trialing, past_due, unpaid, canceled, incomplete */
    status: text("status").notNull(),
    planKey: text("plan_key").notNull(),
    /** mensuel ou annuel */
    cycle: text("cycle").notNull().default("mensuel"),
    users: integer("users").notNull().default(1),
    /** Montant HT par échéance (mois ou année). */
    amountCents: integer("amount_cents").notNull(),
    /** Ramené au mois (annuel ÷ 12). */
    mrrCents: integer("mrr_cents").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    /** Premier échec de paiement non régularisé. */
    pastDueSince: timestamp("past_due_since", { withTimezone: true }),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("subscriptions_stripe_sub_uq").on(t.stripeSubscriptionId),
    index("subscriptions_customer_idx").on(t.stripeCustomerId),
    check("subscriptions_provider_ck", sql`${t.provider} in ('stripe', 'manuel')`),
    check("subscriptions_cycle_ck", sql`${t.cycle} in ('mensuel', 'annuel')`),
  ],
);

/** Historique du revenu mensuel récurrent de chaque entreprise (courbe du MRR, résiliations). */
export const subscriptionHistory = pgTable(
  "subscription_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    mrrCents: integer("mrr_cents").notNull(),
    planKey: text("plan_key"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("subscription_history_org_idx").on(t.orgId, t.at)],
);

/** Événements de paiement reçus (Stripe) : une seule fois chacun, pour l'historique et l'encaissé. */
export const billingEvents = pgTable(
  "billing_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
    amountCents: integer("amount_cents"),
    /** N° de facture, lien vers la facture… */
    detail: text("detail"),
    url: text("url"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("billing_events_event_uq").on(t.provider, t.eventId), index("billing_events_org_idx").on(t.orgId, t.occurredAt)],
);

/** Prospect de ClimTerrain (entreprise de climatisation à démarcher). */
export const prospects = pgTable(
  "prospects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    company: text("company").notNull(),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    city: text("city"),
    trade: text("trade"),
    size: text("size"),
    website: text("website"),
    siren: text("siren"),
    source: text("source"),
    /** nouveau, contacte, demo, essai, negociation, signe, perdu */
    stage: text("stage").notNull().default("nouveau"),
    /** haute, moyenne, basse */
    priority: text("priority"),
    planKey: text("plan_key"),
    usersEstimate: integer("users_estimate"),
    nextAction: text("next_action"),
    nextActionOn: date("next_action_on", { mode: "string" }),
    lostReason: text("lost_reason"),
    /** Espace ClimTerrain ouvert par ce prospect (essai, puis client). */
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
    notes: text("notes"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("prospects_stage_idx").on(t.stage, t.nextActionOn),
    check("prospects_stage_ck", sql`${t.stage} in ('nouveau', 'contacte', 'demo', 'essai', 'negociation', 'signe', 'perdu')`),
  ],
);

/** Fil d'un prospect : appels, messages, démos, changements d'étape, notes. */
export const prospectActivities = pgTable(
  "prospect_activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    prospectId: uuid("prospect_id")
      .notNull()
      .references(() => prospects.id, { onDelete: "cascade" }),
    /** note, appel, whatsapp, email, demo, etape, rdv */
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    adminUserId: uuid("admin_user_id").references(() => users.id, { onDelete: "set null" }),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("prospect_activities_prospect_idx").on(t.prospectId, t.at)],
);

/** Réglages du gestionnaire (objectifs, modèles de messages…). */
export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Notifications reçues par une personne (cloche, téléphone, e-mail). Table de la plateforme,
 * lue par destinataire (pas d'accès des espaces clients) ; org_id vide = espace gestionnaire.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    url: text("url"),
    /** Clé anti-doublon : une seule notification par destinataire et par clé. */
    dedupeKey: text("dedupe_key"),
    /** Annonce du gestionnaire à l'origine de la notification (suivi lu / cliqué). */
    announcementId: uuid("announcement_id").references(() => announcements.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Ouverte (clic sur la notification, sur le téléphone ou dans l'e-mail). */
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.createdAt),
    index("notifications_announcement_idx").on(t.announcementId),
    uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey),
  ],
);

/** Téléphones et navigateurs abonnés aux notifications (Web Push). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** « iPhone », « Android », « Ordinateur »… pour la liste des appareils. */
    device: text("device"),
    failures: integer("failures").notNull().default(0),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

/** Segments de comptes enregistrés par le gestionnaire (critères recalculés à chaque usage). */
export const segments = pgTable("segments", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  criteria: jsonb("criteria").$type<SegmentCriteria>().notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Annonces ponctuelles du gestionnaire (maintenance, nouveauté, partenaire, information). */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url"),
    linkLabel: text("link_label"),
    criteria: jsonb("criteria").$type<SegmentCriteria>().notNull(),
    segmentId: uuid("segment_id").references(() => segments.id, { onDelete: "set null" }),
    push: boolean("push").notNull().default(true),
    email: boolean("email").notNull().default(false),
    /** Service urgent : envoyé aussi pendant les heures calmes. */
    urgent: boolean("urgent").notNull().default(false),
    status: text("status").notNull().default("brouillon"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    recipients: integer("recipients").notNull().default(0),
    /** Bandeau en haut de l'appli pendant cette période (maintenance). */
    bannerFrom: timestamp("banner_from", { withTimezone: true }),
    bannerTo: timestamp("banner_to", { withTimezone: true }),
    retractedAt: timestamp("retracted_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("announcements_kind_ck", sql`${t.kind} in ('service', 'nouveaute', 'partenaire', 'information')`),
    check("announcements_status_ck", sql`${t.status} in ('brouillon', 'programmee', 'envoi', 'envoyee', 'retiree')`),
    index("announcements_due_idx").on(t.status, t.scheduledAt),
  ],
);

/** Trophées obtenus par une entreprise (paliers de chiffre d'affaires par année, qualité). */
export const trophies = pgTable(
  "trophies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    /** Année civile pour les paliers de chiffre d'affaires ; 0 pour les trophées uniques. */
    year: integer("year").notNull().default(0),
    achievedAt: timestamp("achieved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("trophies_uq").on(t.orgId, t.key, t.year)],
);
