/**
 * Schémas de validation des formulaires (zod), messages en français.
 * Utilisés côté serveur (vérité) ; réutilisables côté navigateur pour l'affichage.
 */
export { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PLANS, PURCHASE_CATEGORIES } from "./constants";
import { z } from "zod";
import { PAYMENT_METHODS, PLANS, PURCHASE_CATEGORIES } from "./constants";
import { cleanPhone, isValidSiret } from "./text";
import { parseCoordinates } from "./geo";
import { isPermission } from "./permissions";
import { isValidFrenchVatNumber, isValidIban, LEGAL_FORMS } from "./company";
import { parseRate } from "./tax";
import { ITEM_KINDS, UNITS, parseCoef, parseEuros, salePriceFromCoef, type ItemKind, type Unit } from "./catalog";
import {
  EQUIPMENT_KINDS,
  FLUID_NATURES,
  INTERVENTION_TYPES,
  findFluid,
  parseKg,
  type EquipmentKind,
  type FluidNature,
  type InterventionType,
} from "./fluids";

import { ASSET_KINDS, CONTRACT_TYPES, DOC_TYPES, EXPENSE_KINDS, LEAVE_KINDS } from "./hr";

z.config(z.locales.fr());

/** Champ texte facultatif : "" → null. */
export const optionalText = (max = 200) =>
  z
    .string()
    .trim()
    .max(max, { error: `${max} caractères maximum` })
    .nullish()
    .transform((v) => (v ? v : null));

export const requiredText = (label: string, max = 200) =>
  z
    .string({ error: `${label} obligatoire` })
    .trim()
    .min(1, { error: `${label} obligatoire` })
    .max(max, { error: `${max} caractères maximum` });

export const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || z.email().safeParse(v).success, { error: "Adresse e-mail invalide" });

export const optionalPhone = z
  .string()
  .trim()
  .nullish()
  .refine((v) => !v || /^\+?[\d\s.\-()]+$/.test(v), { error: "Numéro de téléphone invalide" })
  .transform((v) => (v ? cleanPhone(v) : null))
  .refine((v) => v === null || /^\+?\d{6,15}$/.test(v), { error: "Numéro de téléphone invalide" });

export const optionalSiret = z
  .string()
  .nullish()
  .transform((v) => (v ? v.replace(/\s/g, "") : null))
  .refine((v) => v === null || isValidSiret(v), { error: "SIRET invalide (14 chiffres)" });

/** Code postal français, y compris DOM (971–976). */
export const postalCode = z
  .string({ error: "Code postal obligatoire" })
  .trim()
  .regex(/^\d{5}$/, { error: "Code postal à 5 chiffres" });

export const optionalPostalCode = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{5}$/.test(v), { error: "Code postal à 5 chiffres" });

const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.boolean()])
  .nullish()
  .transform((v) => v === true || v === "on" || v === "true");

const uuidField = z.uuid({ error: "Identifiant invalide" });

// ─── Clients ────────────────────────────────────────────────────────────────

export const clientInput = z
  .object({
    id: uuidField.optional(),
    type: z.enum(["particulier", "professionnel"], { error: "Type de client invalide" }),
    companyName: optionalText(150),
    firstName: optionalText(100),
    lastName: optionalText(100),
    siret: optionalSiret,
    email: optionalEmail,
    phone: optionalPhone,
    phone2: optionalPhone,
    addressLine1: optionalText(200),
    addressLine2: optionalText(200),
    postalCode: optionalPostalCode,
    city: optionalText(100),
    notes: optionalText(2000),
    /** À la création : créer aussi un site d'intervention à l'adresse de facturation. */
    createSiteFromAddress: checkbox,
  })
  .superRefine((v, ctx) => {
    if (v.type === "professionnel" && !v.companyName) {
      ctx.addIssue({ code: "custom", path: ["companyName"], message: "Raison sociale obligatoire" });
    }
    if (v.type === "particulier" && !v.lastName) {
      ctx.addIssue({ code: "custom", path: ["lastName"], message: "Nom obligatoire" });
    }
    // Case cochée par défaut : si aucune adresse n'est saisie, on ne crée simplement pas de site.
    // Si l'adresse est commencée, elle doit être complète.
    const anyAddress = Boolean(v.addressLine1 || v.postalCode || v.city);
    if (v.createSiteFromAddress && anyAddress) {
      if (!v.addressLine1)
        ctx.addIssue({ code: "custom", path: ["addressLine1"], message: "Adresse nécessaire pour créer le site" });
      if (!v.postalCode)
        ctx.addIssue({ code: "custom", path: ["postalCode"], message: "Code postal nécessaire pour créer le site" });
      if (!v.city) ctx.addIssue({ code: "custom", path: ["city"], message: "Ville nécessaire pour créer le site" });
    }
  });
export type ClientInput = z.output<typeof clientInput>;

// ─── Sites d'intervention ──────────────────────────────────────────────────

export const siteInput = z.object({
  id: uuidField.optional(),
  clientId: uuidField,
  label: requiredText("Nom du site", 100),
  addressLine1: requiredText("Adresse", 200),
  addressLine2: optionalText(200),
  postalCode,
  city: requiredText("Ville", 100),
  /** Position : texte « lat, lng » ou lien Maps/WhatsApp ; vide = calculée depuis l'adresse. */
  coordinates: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || parseCoordinates(v) !== null, {
      error: "Position non reconnue : collez « 16.24, -61.53 » ou un lien Google Maps",
    }),
  /** Origine des coordonnées du formulaire : gps (bouton), manuel (collées), adresse (déjà calculées). */
  geoSource: z.enum(["gps", "manuel", "adresse"]).nullish().catch(null),
  geoAccuracyM: z.coerce.number().int().min(0).max(100000).nullish().catch(null),
  accessNotes: optionalText(1000),
  contactName: optionalText(100),
  contactPhone: optionalPhone,
  notes: optionalText(2000),
});
export type SiteInput = z.output<typeof siteInput>;

/** Position relevée sur place depuis la fiche du site. */
export const sitePositionInput = z.object({
  siteId: uuidField,
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  accuracy: z.coerce.number().min(0).max(100000).nullish().catch(null),
});

// ─── Équipe ────────────────────────────────────────────────────────────────

const permissionList = z
  .array(z.string())
  .default([])
  .transform((list) => [...new Set(list.filter(isPermission))]);

export const invitationInput = z.object({
  fullName: requiredText("Nom", 100),
  email: z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide" })),
  title: optionalText(60),
  permissions: permissionList,
});
export type InvitationInput = z.output<typeof invitationInput>;

export const memberUpdateInput = z.object({
  userId: uuidField,
  title: optionalText(60),
  permissions: permissionList,
});
export type MemberUpdateInput = z.output<typeof memberUpdateInput>;

export const acceptInvitationInput = z.object({
  token: z.string().min(20).max(200),
  fullName: requiredText("Votre nom", 100),
  phone: optionalPhone,
  password: z
    .string()
    .min(10, { error: "10 caractères minimum" })
    .max(200, { error: "200 caractères maximum" }),
});

// ─── Comptes ───────────────────────────────────────────────────────────────

export const signUpInput = z.object({
  orgName: requiredText("Nom de l'entreprise", 150),
  fullName: requiredText("Votre nom", 100),
  phone: optionalPhone,
  email: z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide" })),
  password: z
    .string()
    .min(10, { error: "10 caractères minimum" })
    .max(200, { error: "200 caractères maximum" }),
  timezone: z
    .enum(["Europe/Paris", "America/Guadeloupe", "America/Martinique", "America/Cayenne", "Indian/Reunion", "Indian/Mayotte"])
    .default("Europe/Paris"),
});
export type SignUpInput = z.output<typeof signUpInput>;

export const signInInput = z.object({
  email: z.string().trim().toLowerCase().min(1, { error: "E-mail obligatoire" }),
  password: z.string().min(1, { error: "Mot de passe obligatoire" }),
});

export type AcceptInvitationInput = z.output<typeof acceptInvitationInput>;

// ─── Gestionnaire de la plateforme ─────────────────────────────────────────

export const adminStatusInput = z.object({
  orgId: uuidField,
  status: z.enum(["en_attente", "active", "suspendue"]),
  reason: optionalText(500),
});

export const adminPlanInput = z.object({ orgId: uuidField, plan: z.enum(PLANS).refine((p) => p !== "demo", { error: "Formule réservée à l'espace de démonstration" }) });
export const adminTrialInput = z.object({
  orgId: uuidField,
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide" }),
});
export const demoSpaceInput = z.object({
  fullName: requiredText("Nom affiché", 100),
  email: z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide" })),
  password: z.string().min(10, { error: "10 caractères minimum" }).max(200, { error: "200 caractères maximum" }),
});
export const demoResetInput = z.object({ orgId: uuidField });
export const adminNoteInput = z.object({ orgId: uuidField, note: requiredText("Note", 2000) });

// ─── Réglages de l'entreprise (lot B) ──────────────────────────────────────

const optionalUpper = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v.replace(/\s/g, "").toUpperCase() : null))
    .refine((v) => v === null || v.length <= max, { error: `${max} caractères maximum` });

export const identityInput = z.object({
  name: requiredText("Raison sociale", 150),
  tradeName: optionalText(150),
  legalForm: z
    .string()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || LEGAL_FORMS.some((f) => f.key === v), { error: "Forme juridique inconnue" }),
  siret: optionalSiret,
  shareCapital: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v.replace(/\s|€/g, "").replace(",", ".") : null))
    .refine((v) => v === null || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 1e10), { error: "Montant invalide (ex. 5000)" }),
  registration: optionalText(120),
  vatNumber: optionalUpper(20).refine((v) => v === null || !v.startsWith("FR") || isValidFrenchVatNumber(v), {
    error: "N° de TVA invalide : FR + 2 chiffres de clé + SIREN",
  }),
  nafCode: optionalUpper(6).refine((v) => v === null || /^\d{2}\.?\d{2}[A-Z]$/.test(v), { error: "Code NAF invalide (ex. 43.22B)" }),
  website: optionalText(200),
  email: optionalEmail,
  phone: optionalPhone,
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  postalCode: optionalPostalCode,
  city: optionalText(100),
  fluidCapacityCertificate: optionalText(100),
  insurerName: optionalText(150),
  insurerAddress: optionalText(300),
  insurancePolicy: optionalText(80),
  insuranceCoverage: optionalText(200),
}).transform(({ shareCapital, ...rest }) => ({
  ...rest,
  shareCapitalCents: shareCapital === null ? null : Math.round(Number(shareCapital) * 100),
}));
export type IdentityInput = z.output<typeof identityInput>;

export const taxSettingsInput = z.object({
  vatRegime: z.enum(["reel", "franchise"]),
  vatOnDebits: checkbox,
});
export type TaxSettingsInput = z.output<typeof taxSettingsInput>;

export const taxRateInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    label: requiredText("Libellé", 80),
    rate: z.string({ error: "Taux obligatoire" }).trim().min(1, { error: "Taux obligatoire" }),
    kind: z.enum(["normal", "reduit", "particulier", "exonere", "autoliquidation"]),
    mention: optionalText(300),
    requiresAttestation: checkbox,
  })
  .transform(({ rate, ...rest }, ctx) => {
    const rateBp = parseRate(rate);
    if (rateBp === null) {
      ctx.addIssue({ code: "custom", path: ["rate"], message: "Taux invalide (ex. 8,5)" });
      return z.NEVER;
    }
    return { ...rest, rateBp };
  });
export type TaxRateInput = z.output<typeof taxRateInput>;

export const seriesInput = z.object({
  docType: z.enum(["devis", "facture", "avoir", "acompte", "commande", "intervention"]),
  pattern: z.string().trim(),
  padding: z.coerce.number({ error: "Nombre invalide" }).int(),
  reset: z.enum(["annuel", "jamais"]),
  /** Prochain numéro du compteur (vide : inchangé). */
  startNumber: z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    z.coerce
      .number({ error: "Numéro invalide" })
      .int({ error: "Nombre entier attendu" })
      .min(1, { error: "Le numéro doit être au moins 1" })
      .max(99_999_999, { error: "Numéro trop grand" })
      .optional(),
  ),
});
export type SeriesInput = z.output<typeof seriesInput>;


export const paymentInput = z.object({
  paymentTermsDays: z.coerce
    .number({ error: "Nombre de jours invalide" })
    .int()
    .min(0, { error: "0 jour minimum (paiement à réception)" })
    .max(60, { error: "60 jours maximum à compter de la facture (art. L441-10 du code de commerce)" }),
  latePenaltyText: requiredText("Taux des pénalités de retard", 500),
  earlyPaymentDiscountText: requiredText("Conditions d'escompte", 300),
  quoteValidityDays: z.coerce.number({ error: "Nombre de jours invalide" }).int().min(1).max(365),
  depositPercent: z.coerce.number({ error: "Pourcentage invalide" }).int().min(0).max(100),
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)).default([]),
  bankName: optionalText(100),
  iban: optionalUpper(34).refine((v) => v === null || isValidIban(v), { error: "IBAN invalide (vérifiez les chiffres)" }),
  bic: optionalUpper(11).refine((v) => v === null || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v), { error: "BIC invalide (8 ou 11 caractères)" }),
  cgv: optionalText(30000),
  quoteFooter: optionalText(1000),
  invoiceFooter: optionalText(1000),
});
export type PaymentInput = z.output<typeof paymentInput>;

const hexColor = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, { error: "Couleur invalide" }).transform((v) => v.toLowerCase());

export const brandingInput = z.object({
  primaryColor: hexColor,
  accentColor: hexColor,
  template: z.enum(["classique", "moderne", "epure"]),
  logoPosition: z.enum(["gauche", "centre", "droite"]),
  font: z.enum(["helvetica", "times"]),
});
export type BrandingInput = z.output<typeof brandingInput>;

// ─── Lot C : fournisseurs et catalogue ─────────────────────────────────────

const optionalUuid = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || z.uuid().safeParse(v).success, { error: "Identifiant invalide" });

export const supplierInput = z.object({
  id: uuidField.optional().or(z.literal("").transform(() => undefined)),
  name: requiredText("Nom du fournisseur", 150),
  contactName: optionalText(120),
  email: optionalEmail,
  phone: optionalPhone,
  website: optionalText(200),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  postalCode: optionalPostalCode,
  city: optionalText(100),
  siret: optionalSiret,
  vatNumber: optionalUpper(20),
  customerAccount: optionalText(60),
  paymentTermsDays: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 120), { error: "Entre 0 et 120 jours" }),
  notes: optionalText(2000),
});
export type SupplierInput = z.output<typeof supplierInput>;

const euroField = (label: string) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((v, ctx) => {
      if (!v) return null;
      const cents = parseEuros(v);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: `${label} invalide (ex. 1250,50)` });
        return z.NEVER;
      }
      return cents;
    });

const coefField = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const c = parseCoef(v);
    if (c === null) {
      ctx.addIssue({ code: "custom", message: "Coefficient invalide (ex. 1,4)" });
      return z.NEVER;
    }
    return c;
  });

const UNIT_KEYS = UNITS.map((u) => u.key) as [Unit, ...Unit[]];
const KIND_KEYS = ITEM_KINDS.map((k) => k.key) as [ItemKind, ...ItemKind[]];

export const itemInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    kind: z.enum(KIND_KEYS, { error: "Nature invalide" }),
    reference: optionalText(80),
    name: requiredText("Désignation", 300),
    description: optionalText(3000),
    brand: optionalText(80),
    category: optionalText(80),
    unit: z.enum(UNIT_KEYS, { error: "Unité invalide" }),
    purchasePrice: euroField("Prix d'achat"),
    pricingMode: z.enum(["coef", "fixe"]).default("fixe"),
    coef: coefField,
    salePrice: euroField("Prix de vente"),
    taxRateId: optionalUuid,
    supplierId: optionalUuid,
    supplierRef: optionalText(80),
    trackStock: checkbox,
    trackSerial: checkbox,
    minStock: z
      .string()
      .trim()
      .nullish()
      .transform((v, ctx) => {
        if (!v) return null;
        const n = Number(v.replace(",", "."));
        if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
          ctx.addIssue({ code: "custom", message: "Quantité invalide" });
          return z.NEVER;
        }
        return Math.round(n * 1000);
      }),
    notes: optionalText(2000),
  })
  .transform(({ purchasePrice, coef, salePrice, minStock, ...rest }, ctx) => {
    const minStockX1000 = minStock;
    if (rest.pricingMode === "coef") {
      if (purchasePrice === null) ctx.addIssue({ code: "custom", path: ["purchasePrice"], message: "Prix d'achat obligatoire pour calculer le prix de vente" });
      if (coef === null) ctx.addIssue({ code: "custom", path: ["coef"], message: "Coefficient obligatoire (ex. 1,4)" });
      if (purchasePrice === null || coef === null) return z.NEVER;
      return { ...rest, minStockX1000, purchasePriceCents: purchasePrice, coefX1000: coef, salePriceCents: salePriceFromCoef(purchasePrice, coef) };
    }
    if (salePrice === null) {
      ctx.addIssue({ code: "custom", path: ["salePrice"], message: "Prix de vente obligatoire" });
      return z.NEVER;
    }
    return { ...rest, minStockX1000, purchasePriceCents: purchasePrice, coefX1000: null, salePriceCents: salePrice };
  });
export type ItemInput = z.output<typeof itemInput>;

export const catalogSettingsInput = z.object({
  defaultCoef: z
    .string({ error: "Coefficient obligatoire" })
    .trim()
    .transform((v, ctx) => {
      const c = parseCoef(v);
      if (c === null) {
        ctx.addIssue({ code: "custom", message: "Coefficient invalide (ex. 1,4)" });
        return z.NEVER;
      }
      return c;
    }),
});

/** Ligne d'import relue et éventuellement corrigée sur l'écran de validation. */
export const importRowInput = z.object({
  key: z.string().min(1).max(40),
  action: z.enum(["creer", "maj", "ignorer"]),
  supplierRef: z.string().trim().max(80).nullable().transform((v) => (v ? v : null)),
  name: z.string().trim().max(300),
  brand: z.string().trim().max(80).nullable().transform((v) => (v ? v : null)),
  unit: z.enum(UNIT_KEYS),
  purchasePriceCents: z.number().int().min(0).max(1_000_000_000).nullable(),
  category: z.string().trim().max(80).nullable().transform((v) => (v ? v : null)),
  kind: z.enum(KIND_KEYS),
});
export type ImportRowInput = z.output<typeof importRowInput>;

export const importApplyInput = z.object({
  importId: uuidField,
  coefX1000: z.number().int().min(100).max(20000),
  taxRateId: z.uuid().nullable(),
  rows: z.array(importRowInput).max(5000),
});
export type ImportApplyInput = z.output<typeof importApplyInput>;

// ─── Lot D : devis et factures ───────────────────────────────────────────

const isoDate = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), { error: "Date invalide" });

export const documentLineInput = z.object({
  kind: z.enum(["article", "section"]),
  itemId: z.uuid().nullable().default(null),
  itemKind: z.enum(KIND_KEYS).nullable().default(null),
  designation: z.string().trim().max(300),
  description: z.string().trim().max(3000).nullable().default(null).transform((v) => (v ? v : null)),
  quantityX1000: z.number().int().min(0).max(1_000_000_000),
  unit: z.enum(UNIT_KEYS),
  unitPriceCents: z.number().int().min(0).max(1_000_000_000),
  discountBp: z.number().int().min(0).max(10000),
  taxRateId: z.uuid().nullable().default(null),
  /** Coût d'achat unitaire saisi à l'écran (pris en compte seulement avec le droit « prix d'achat »). */
  unitCostCents: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
});
export type DocumentLineInput = z.output<typeof documentLineInput>;

export const documentOptionInput = z.object({
  kind: z.enum(["remise", "prorata", "acompte", "prime", "autre"]),
  effect: z.enum(["avant_tva", "net_a_payer", "mention"]).nullable().default(null),
  label: z.string().trim().max(160).default(""),
  percentBp: z.number().int().min(0, { error: "Pourcentage entre 0 et 100" }).max(10000, { error: "Pourcentage entre 0 et 100" }).nullable().default(null),
  amountCents: z.number().int().min(0, { error: "Montant positif" }).max(100_000_000).nullable().default(null),
  primeTypeId: z.uuid().nullable().default(null),
  mentions: z.string().trim().max(2000).nullable().default(null).transform((v) => (v ? v : null)),
});
export type DocumentOptionInput = z.output<typeof documentOptionInput>;

export const documentDraftInput = z.object({
  id: uuidField,
  type: z.enum(["devis", "facture", "acompte", "avoir"]),
  clientId: z.uuid({ error: "Choisissez un client" }),
  siteId: z.uuid().nullable().default(null),
  subject: z.string().trim().max(300).nullable().default(null).transform((v) => (v ? v : null)),
  validUntil: isoDate,
  workStartDate: isoDate,
  workDuration: z.string().trim().max(100).nullable().default(null).transform((v) => (v ? v : null)),
  serviceDate: isoDate,
  purchaseOrderRef: z.string().trim().max(80).nullable().default(null).transform((v) => (v ? v : null)),
  publicNotes: z.string().trim().max(3000).nullable().default(null).transform((v) => (v ? v : null)),
  internalNotes: z.string().trim().max(3000).nullable().default(null).transform((v) => (v ? v : null)),
  lines: z.array(documentLineInput).max(500, { error: "500 lignes maximum" }),
  options: z.array(documentOptionInput).max(20, { error: "20 options maximum" }).default([]),
});
export type DocumentDraftInput = z.output<typeof documentDraftInput>;

export const primeTypeInput = z.object({
  id: uuidField.optional().or(z.literal("").transform(() => undefined)),
  name: requiredText("Nom interne", 120),
  label: requiredText("Libellé sur le devis", 160),
  payer: optionalText(120),
  amountMode: z.enum(["fixe", "pourcentage", "libre"]).default("fixe"),
  amount: z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (!v) return null;
      const c = parseEuros(v);
      if (c === null || c < 0) {
        ctx.addIssue({ code: "custom", message: "Montant invalide (ex. 300,00)" });
        return z.NEVER;
      }
      return c;
    }),
  percent: z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (!v) return null;
      const n = Number(v.replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        ctx.addIssue({ code: "custom", message: "Pourcentage entre 0 et 100" });
        return z.NEVER;
      }
      return Math.round(n * 100);
    }),
  treatment: z.enum(["avancee", "informative"]).default("avancee"),
  paymentDelayDays: z.coerce.number({ error: "Délai en jours" }).int().min(0).max(730, { error: "730 jours maximum" }).default(60),
  mentions: optionalText(2000),
});
export type PrimeTypeInput = z.output<typeof primeTypeInput>;

export const paymentRecordInput = z.object({
  documentId: uuidField,
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide" }),
  amount: z
    .string({ error: "Montant obligatoire" })
    .trim()
    .transform((v, ctx) => {
      const c = parseEuros(v);
      if (c === null || c <= 0) {
        ctx.addIssue({ code: "custom", message: "Montant invalide (ex. 450,00)" });
        return z.NEVER;
      }
      return c;
    }),
  method: z.enum(PAYMENT_METHODS),
  reference: optionalText(80),
});
export type PaymentRecordInput = z.output<typeof paymentRecordInput>;

export const signatureInput = z.object({
  signerName: requiredText("Nom du signataire", 120),
  /** PNG en data URL (signature tracée à l'écran) ; absent si signé sur papier. */
  image: z
    .string()
    .max(400_000, { error: "Signature trop lourde" })
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, { error: "Signature invalide" })
    .nullable()
    .default(null),
  attestation: z.boolean().default(false),
  accepted: z.literal(true, { error: "Cochez « Bon pour accord »" }),
});
export type SignatureInput = z.output<typeof signatureInput>;

// ─── Lot E : achats et stock ─────────────────────────────────────────────

export const purchaseOrderDraftInput = z.object({
  id: uuidField,
  supplierId: z.uuid({ error: "Choisissez le fournisseur" }),
  expectedDate: isoDate,
  deliveryAddress: z.string().trim().max(500).nullable().default(null).transform((v) => (v ? v : null)),
  notes: z.string().trim().max(2000).nullable().default(null).transform((v) => (v ? v : null)),
  internalNotes: z.string().trim().max(2000).nullable().default(null).transform((v) => (v ? v : null)),
  lines: z
    .array(
      z.object({
        itemId: z.uuid().nullable().default(null),
        designation: z.string().trim().min(1, { error: "Désignation obligatoire" }).max(300),
        supplierRef: z.string().trim().max(80).nullable().default(null).transform((v) => (v ? v : null)),
        quantityX1000: z.number().int().min(1, { error: "Quantité invalide" }).max(1_000_000_000),
        unit: z.enum(UNIT_KEYS),
        unitCostCents: z.number().int().min(0).max(1_000_000_000),
      }),
    )
    .max(300),
});
export type PurchaseOrderDraftInput = z.output<typeof purchaseOrderDraftInput>;

export const receiptInput = z.object({
  orderId: uuidField,
  lines: z
    .array(
      z.object({
        lineId: uuidField,
        quantityX1000: z.number().int().min(0).max(1_000_000_000),
        serials: z.array(z.string().trim().min(1).max(80)).max(500).default([]),
      }),
    )
    .max(300),
});
export type ReceiptInput = z.output<typeof receiptInput>;


export const RECEIPT_KINDS = {
  facture: "Facture du fournisseur",
  ticket: "Ticket ou reçu",
  aucun: "Sans justificatif (prélèvement, cotisation…)",
} as const;

export const purchaseInvoiceInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    supplierId: z.string().trim().nullish(),
    /** Fournisseur créé à la volée (nom seul) quand il n'est pas encore dans la liste. */
    newSupplierName: optionalText(150),
    receiptKind: z.enum(["facture", "ticket", "aucun"]).default("facture"),
    supplierNumber: optionalText(60),
    invoiceDate: z.string({ error: "Date obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date obligatoire" }),
    dueDate: isoDate,
    totalHt: euroField("Montant HT").refine((v) => v !== null, { error: "Montant HT obligatoire" }),
    totalTax: euroField("TVA"),
    category: z.enum(Object.keys(PURCHASE_CATEGORIES) as [keyof typeof PURCHASE_CATEGORIES, ...(keyof typeof PURCHASE_CATEGORIES)[]]),
    purchaseOrderId: optionalUuid,
    documentId: optionalUuid,
    assetId: optionalUuid,
    memberId: optionalUuid,
    expenseKind: z
      .string()
      .nullish()
      .transform((v) => (v && v in EXPENSE_KINDS ? v : null)),
    notes: optionalText(2000),
    /** Payée tout de suite (dépense saisie depuis la trésorerie). */
    paid: checkbox,
    paidOn: isoDate,
    paymentMethod: z.enum(["virement", "cheque", "especes", "carte", "prelevement"]).nullish(),
    /** Prévision de trésorerie réglée par cette dépense. */
    cashItemId: optionalUuid,
  })
  .superRefine((v, ctx) => {
    const sid = v.supplierId && /^[0-9a-f-]{36}$/i.test(v.supplierId) ? v.supplierId : null;
    if (!sid && !v.newSupplierName) ctx.addIssue({ code: "custom", path: ["supplierId"], message: "Choisissez le fournisseur ou saisissez son nom" });
    if (v.receiptKind === "facture" && !v.supplierNumber) ctx.addIssue({ code: "custom", path: ["supplierNumber"], message: "N° de facture obligatoire" });
    if (v.receiptKind !== "facture" && (v.totalTax ?? 0) > 0) {
      ctx.addIssue({ code: "custom", path: ["totalTax"], message: "TVA déductible seulement avec une facture : saisissez le montant TTC en HT" });
    }
    if (v.paid && !v.paidOn) ctx.addIssue({ code: "custom", path: ["paidOn"], message: "Date du paiement obligatoire" });
  })
  .transform(({ totalHt, totalTax, supplierId, ...rest }) => {
    const ht = totalHt ?? 0;
    const tax = rest.receiptKind === "facture" ? (totalTax ?? 0) : 0;
    const sid = supplierId && /^[0-9a-f-]{36}$/i.test(supplierId) ? supplierId : null;
    return { ...rest, supplierId: sid, totalHtCents: ht, totalTaxCents: tax, totalTtcCents: ht + tax };
  });
export type PurchaseInvoiceInput = z.output<typeof purchaseInvoiceInput>;

export const stockAdjustInput = z.object({
  itemId: uuidField,
  mode: z.enum(["ajout", "retrait", "inventaire"]),
  quantity: z
    .string({ error: "Quantité obligatoire" })
    .trim()
    .transform((v, ctx) => {
      const n = Number(v.replace(/\s/g, "").replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
        ctx.addIssue({ code: "custom", message: "Quantité invalide" });
        return z.NEVER;
      }
      return Math.round(n * 1000);
    }),
  note: optionalText(300),
});
export type StockAdjustInput = z.output<typeof stockAdjustInput>;

export const stockIssueInput = z.object({
  documentId: uuidField,
  lines: z
    .array(
      z.object({
        itemId: uuidField,
        quantityX1000: z.number().int().min(0).max(1_000_000_000),
        serialIds: z.array(uuidField).max(500).default([]),
      }),
    )
    .max(300),
});
export type StockIssueInput = z.output<typeof stockIssueInput>;

// ─── Lot F : parc, interventions, fluides ──────────────────────────────────

/** Masse saisie en kg (« 1,25 ») → grammes ; vide → null. */
const kgField = (label: string) =>
  z
    .string()
    .nullish()
    .transform((v, ctx) => {
      const g = parseKg(v);
      if (g !== null && Number.isNaN(g)) {
        ctx.addIssue({ code: "custom", message: `${label} : masse invalide (en kg, ex. 1,25)` });
        return z.NEVER;
      }
      return g;
    });

const kgRequiredZero = (label: string) => kgField(label).transform((v) => v ?? 0);

export const equipmentInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    clientId: z.uuid({ error: "Choisissez le client" }),
    siteId: optionalUuid,
    kind: z.enum(EQUIPMENT_KINDS.map((k) => k.key) as [EquipmentKind, ...EquipmentKind[]], { error: "Type d'équipement invalide" }),
    brand: optionalText(80),
    model: optionalText(120),
    serial: optionalText(80),
    location: optionalText(120),
    powerKw: optionalText(30),
    refrigerant: optionalText(30),
    customGwp: z
      .string()
      .nullish()
      .transform((v, ctx) => {
        const t = (v ?? "").trim().replace(",", ".");
        if (!t) return null;
        const n = Number(t);
        if (!Number.isFinite(n) || n < 0 || n > 30000) {
          ctx.addIssue({ code: "custom", message: "PRG invalide" });
          return z.NEVER;
        }
        return n;
      }),
    charge: kgField("Charge"),
    hermeticallySealed: checkbox,
    leakDetection: checkbox,
    installedOn: isoDate,
    warrantyUntil: isoDate,
    notes: optionalText(2000),
  })
  .transform(({ charge, ...rest }) => ({ ...rest, chargeGrams: charge }))
  .refine((v) => !v.refrigerant || findFluid(v.refrigerant) || v.customGwp !== null, {
    error: "Fluide inconnu : indiquez son PRG",
    path: ["customGwp"],
  });
export type EquipmentInput = z.output<typeof equipmentInput>;

const dateTime = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v), { error: "Date et heure invalides" });

export const interventionInput = z
  .object({
    id: uuidField,
    clientId: z.uuid({ error: "Choisissez le client" }),
    siteId: optionalUuid,
    documentId: optionalUuid,
    contractId: optionalUuid,
    type: z.enum(INTERVENTION_TYPES.map((k) => k.key) as [InterventionType, ...InterventionType[]], { error: "Type d'intervention invalide" }),
    title: requiredText("Objet", 150),
    instructions: optionalText(4000),
    /** Heure locale de l'entreprise, « AAAA-MM-JJTHH:MM ». */
    start: dateTime,
    durationMinutes: z.coerce.number().int().min(15).max(24 * 60 * 5).default(120),
    technicianIds: z.array(uuidField).max(10).default([]),
    equipmentIds: z.array(uuidField).max(50).default([]),
  });
export type InterventionInput = z.output<typeof interventionInput>;

export const interventionReportInput = z.object({
  id: uuidField,
  report: optionalText(10000),
  recommendations: optionalText(4000),
  equipmentNotes: z.array(z.object({ equipmentId: uuidField, note: optionalText(2000) })).max(50).default([]),
});
export type InterventionReportInput = z.output<typeof interventionReportInput>;

export const fluidRecordInput = z
  .object({
    interventionId: uuidField,
    equipmentId: uuidField,
    natures: z.array(z.enum(FLUID_NATURES.map((n) => n.key) as [FluidNature, ...FluidNature[]])).min(1, { error: "Cochez la nature de l'intervention" }),
    natureOther: optionalText(150),
    leakFound: checkbox,
    leakLocation: optionalText(300),
    leakRepaired: checkbox,
    chargedVirgin: kgRequiredZero("Fluide vierge chargé"),
    chargedRecycled: kgRequiredZero("Fluide recyclé chargé"),
    chargedRegenerated: kgRequiredZero("Fluide régénéré chargé"),
    newRefrigerant: optionalText(30),
    recoveredTreatment: kgRequiredZero("Fluide récupéré à traiter"),
    recoveredReuse: kgRequiredZero("Fluide récupéré réutilisé"),
    bsffNumber: optionalText(60),
    chargeCylinderId: optionalUuid,
    recoveryCylinderId: optionalUuid,
    containerIds: optionalText(300),
    wasteUnCode: optionalText(120),
    wasteDestination: optionalText(300),
    observations: optionalText(2000),
  })
  .refine((v) => !v.natures.includes("autre") || !!v.natureOther, { error: "Précisez la nature « autre »", path: ["natureOther"] })
  .refine((v) => !v.leakFound || !!v.leakLocation, { error: "Indiquez où se trouve la fuite", path: ["leakLocation"] });
export type FluidRecordInput = z.output<typeof fluidRecordInput>;

export const cylinderInput = z.object({
  id: uuidField.optional().or(z.literal("").transform(() => undefined)),
  identifier: requiredText("N° de la bouteille", 60),
  refrigerant: requiredText("Fluide", 30),
  kind: z.enum(["neuve", "recuperation"]),
  supplierId: optionalUuid,
  capacity: kgField("Contenance"),
  content: kgField("Contenu"),
  receivedOn: z.string({ error: "Date obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date obligatoire" }),
  reference: optionalText(80),
  notes: optionalText(1000),
});
export type CylinderInput = z.output<typeof cylinderInput>;

export const cylinderReturnInput = z.object({
  id: uuidField,
  returnedOn: z.string({ error: "Date obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date obligatoire" }),
  returnReference: optionalText(80),
  status: z.enum(["vide", "rendue"]),
});

export const cylinderWeighInput = z.object({
  id: uuidField,
  content: kgField("Contenu pesé").refine((v) => v !== null, { error: "Contenu pesé obligatoire" }),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date obligatoire" }),
  note: optionalText(300),
});

export const fluidSettingsInput = z.object({
  fluidCapacityCertificate: optionalText(100),
  fluidCertificateBody: optionalText(120),
  fluidCertificateExpiry: isoDate,
  leakDetectorId: optionalText(80),
  leakDetectorCheckedOn: isoDate,
});
export type FluidSettingsInput = z.output<typeof fluidSettingsInput>;

// ─── Lot G : rentabilité des chantiers ─────────────────────────────────────

export const jobCostInput = z
  .object({
    id: uuidField,
    documentId: uuidField,
    kind: z.enum(["main_oeuvre", "materiel", "sous_traitance", "deplacement", "location", "autre"], { error: "Type de coût invalide" }),
    label: optionalText(150),
    on: z.string({ error: "Date obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date obligatoire" }),
    quantity: z
      .string()
      .nullish()
      .transform((v, ctx) => {
        const t = (v ?? "").trim().replace(/\s/g, "").replace(",", ".");
        if (!t) return 1000;
        const n = Number(t);
        if (!Number.isFinite(n) || n <= 0 || n > 100_000) {
          ctx.addIssue({ code: "custom", message: "Quantité invalide" });
          return z.NEVER;
        }
        return Math.round(n * 1000);
      }),
    unitCost: euroField("Coût unitaire"),
    userId: optionalUuid,
  })
  .refine((v) => v.kind === "main_oeuvre" || v.unitCost !== null, { error: "Indiquez le montant", path: ["unitCost"] })
  .refine((v) => v.kind === "main_oeuvre" || !!v.label || (v.kind === "sous_traitance" && !!v.userId), { error: "Indiquez un libellé", path: ["label"] });
export type JobCostInput = z.output<typeof jobCostInput>;

export const costRatesInput = z.object({
  labourHourCost: euroField("Coût horaire"),
  members: z.array(z.object({ userId: uuidField, cost: euroField("Coût horaire") })).max(100).default([]),
});
export type CostRatesInput = z.output<typeof costRatesInput>;

// ─── Lot H : contrats d'entretien et relances ──────────────────────────────

const monthsField = (label: string) =>
  z.coerce.number({ error: `${label} invalide` }).int({ error: `${label} invalide` }).min(1, { error: `${label} : 1 mois minimum` }).max(60, { error: `${label} : 60 mois maximum` });

export const contractInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    clientId: z.uuid({ error: "Choisissez le client" }),
    siteId: optionalUuid,
    title: requiredText("Intitulé", 150),
    startOn: z.string({ error: "Date de début obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date de début obligatoire" }),
    endOn: isoDate,
    tacitRenewal: checkbox,
    visitEveryMonths: monthsField("Fréquence des visites"),
    nextVisitOn: isoDate,
    billing: z.enum(["periodique", "aucune"]),
    price: euroField("Prix"),
    billEveryMonths: monthsField("Fréquence de facturation"),
    taxRateId: optionalUuid,
    nextInvoiceOn: isoDate,
    notes: optionalText(2000),
    equipmentIds: z.array(uuidField).max(100).default([]),
  })
  .refine((v) => v.billing === "aucune" || (v.price ?? 0) > 0, { error: "Indiquez le prix HT par période", path: ["price"] })
  .refine((v) => !v.endOn || v.endOn > v.startOn, { error: "La fin doit être après le début", path: ["endOn"] })
  .transform(({ price, ...rest }) => ({ ...rest, priceCents: price ?? 0 }));
export type ContractInput = z.output<typeof contractInput>;

export const opportunitySettingsInput = z.object({
  maintenanceReminderMonths: z.coerce.number({ error: "Nombre de mois invalide" }).int().min(1, { error: "1 mois minimum" }).max(60, { error: "60 mois maximum" }),
  quoteFollowUpDays: z.coerce.number({ error: "Nombre de jours invalide" }).int().min(1, { error: "1 jour minimum" }).max(120, { error: "120 jours maximum" }),
  unpaidReminderDays: z.coerce.number({ error: "Nombre de jours invalide" }).int().min(1, { error: "1 jour minimum" }).max(120, { error: "120 jours maximum" }),
  templates: z.partialRecord(z.enum(["entretien", "etancheite", "devis", "impaye", "contrat"]), z.string().trim().max(1500)).default({}),
});
export type OpportunitySettingsInput = z.output<typeof opportunitySettingsInput>;

/** Transforme les erreurs zod en { champ: message } pour les formulaires. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** FormData → objet simple (les champs vides restent des chaînes vides). */
export function formToObject(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** Valeurs multiples d'un champ (cases à cocher). */
export function formList(form: FormData, name: string): string[] {
  return form.getAll(name).filter((v): v is string => typeof v === "string");
}

// ─── Lot I : pilotage ──────────────────────────────────────────────────────

const requiredDate = (label: string) => z.string({ error: `${label} obligatoire` }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: `${label} obligatoire` });

export const cashBalanceInput = z.object({
  balance: z
    .string({ error: "Solde obligatoire" })
    .trim()
    .transform((v, ctx) => {
      const negative = /^-|^−/.test(v);
      const cents = parseEuros(v.replace(/^[-−]\s*/, ""));
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Solde invalide (ex. 12 450,30 ou -800)" });
        return z.NEVER;
      }
      return negative ? -cents : cents;
    }),
  on: requiredDate("Date du solde"),
}).transform(({ balance, on }) => ({ balanceCents: balance, on }));
export type CashBalanceInput = z.output<typeof cashBalanceInput>;

export const cashItemInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    label: requiredText("Libellé", 120),
    direction: z.enum(["entree", "sortie"]),
    amount: euroField("Montant"),
    nextOn: requiredDate("Prochaine date"),
    everyMonths: z
      .string()
      .nullish()
      .transform((v) => (v ? Number(v) : null))
      .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 24), { error: "Fréquence invalide" }),
  })
  .refine((v) => (v.amount ?? 0) > 0, { error: "Montant obligatoire", path: ["amount"] })
  .transform(({ amount, ...rest }) => ({ ...rest, amountCents: amount ?? 0 }));
export type CashItemInput = z.output<typeof cashItemInput>;

/** Encaissement saisi depuis la trésorerie : réparti sur des factures et/ou un acompte sur devis signé. */
export const clientReceiptInput = z
  .object({
    clientId: uuidField,
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide" }),
    method: z.enum(["virement", "cheque", "especes", "carte", "prelevement"]),
    reference: optionalText(80),
    allocations: z.array(z.object({ documentId: uuidField, amountCents: z.number().int().positive() })).max(50),
    deposit: z.object({ quoteId: uuidField, amountCents: z.number().int().positive() }).nullable().default(null),
  })
  .refine((v) => v.allocations.length > 0 || v.deposit, { error: "Choisissez au moins une facture ou un devis à régler." });
export type ClientReceiptInput = z.output<typeof clientReceiptInput>;

export const CASH_ENTRY_CATEGORIES = {
  apport: "Apport du dirigeant ou des associés",
  pret: "Prêt bancaire ou d'un tiers",
  subvention: "Subvention ou aide",
  remboursement: "Remboursement (fournisseur, assurance, trop-perçu)",
  autre: "Autre entrée (hors vente)",
} as const;

export const cashEntryInput = z
  .object({
    category: z.enum(Object.keys(CASH_ENTRY_CATEGORIES) as [keyof typeof CASH_ENTRY_CATEGORIES, ...(keyof typeof CASH_ENTRY_CATEGORIES)[]]),
    label: requiredText("Libellé", 120),
    amount: euroField("Montant"),
    receivedOn: requiredDate("Date"),
    method: z.enum(["virement", "cheque", "especes", "carte", "prelevement"]),
    reference: optionalText(80),
  })
  .refine((v) => (v.amount ?? 0) > 0, { error: "Montant obligatoire", path: ["amount"] })
  .transform(({ amount, ...rest }) => ({ ...rest, amountCents: amount ?? 0 }));
export type CashEntryInput = z.output<typeof cashEntryInput>;

export const followUpInput = z.object({
  id: uuidField,
  on: isoDate,
  note: optionalText(500),
});
export type FollowUpInput = z.output<typeof followUpInput>;

export const dashboardLayoutInput = z.object({ tiles: z.array(z.string().max(40)).max(30).nullable() });

// ─── Lot J : comptabilité ─────────────────────────────────────────────────

const accountNumber = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9A-Z]{3,15}$/, { error: "Numéro de compte invalide (chiffres, 3 à 15 caractères)" });
const journalCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9A-Z]{1,5}$/, { error: "Code journal : 1 à 5 lettres ou chiffres" });

export const accountingSettingsInput = z.object({
  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12),
  accounts: z.object({
    clients: accountNumber,
    suppliers: accountNumber,
    bank: accountNumber,
    cash: accountNumber,
    salesGoods: accountNumber,
    salesServices: accountNumber,
    advances: accountNumber,
    discounts: accountNumber,
    deductions: accountNumber,
    vatCollected: accountNumber,
    vatDeductible: accountNumber,
    purchases: z.object(Object.fromEntries(Object.keys(PURCHASE_CATEGORIES).map((k) => [k, accountNumber])) as Record<keyof typeof PURCHASE_CATEGORIES, typeof accountNumber>),
  }),
  vatByRate: z.record(z.string().regex(/^\d{1,5}$/), z.union([accountNumber, z.literal("")])).transform((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v))),
  journals: z.object({
    sales: z.object({ code: journalCode, label: requiredText("Libellé du journal", 60) }),
    purchases: z.object({ code: journalCode, label: requiredText("Libellé du journal", 60) }),
    bank: z.object({ code: journalCode, label: requiredText("Libellé du journal", 60) }),
    cash: z.object({ code: journalCode, label: requiredText("Libellé du journal", 60) }),
  }),
});

export const passwordResetInput = z
  .object({
    token: z.string().min(20).max(200),
    password: z.string().min(10, { error: "10 caractères minimum" }).max(200, { error: "200 caractères maximum" }),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { error: "Les deux mots de passe ne sont pas identiques", path: ["confirm"] });

/** Sous-traitant ajouté à l'équipe : avec ou sans accès au logiciel. */
export const subcontractorInput = z
  .object({
    companyName: requiredText("Entreprise", 120),
    contactName: optionalText(100),
    phone: optionalPhone,
    email: z
      .string()
      .optional()
      .transform((v) => (v ?? "").trim().toLowerCase() || null)
      .pipe(z.email({ error: "Adresse e-mail invalide" }).nullable()),
    specialty: optionalText(80),
    siret: z
      .string()
      .optional()
      .transform((v) => (v ?? "").replace(/\s/g, "") || null)
      .refine((v) => v === null || /^\d{14}$/.test(v), { error: "14 chiffres" }),
    notes: optionalText(2000),
    access: checkbox,
    permissions: permissionList,
  })
  .refine((v) => !v.access || !!v.email, { error: "E-mail obligatoire pour donner accès au logiciel (ce sera son identifiant)", path: ["email"] });
export type SubcontractorInput = z.output<typeof subcontractorInput>;

// ─── RH, documents et matériel ────────────────────────────────────────────

const percentBp = (label: string) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = Number(v.replace(/\s|%/g, "").replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 200) {
        ctx.addIssue({ code: "custom", message: `${label} invalide (ex. 42 ou 42,5)` });
        return z.NEVER;
      }
      return Math.round(n * 100);
    });

/** Pièce suivie (attestation, habilitation, contrôle technique…). */
export const complianceDocInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    scope: z.enum(["entreprise", "membre", "materiel"]),
    userId: optionalUuid,
    assetId: optionalUuid,
    type: z.string().refine((v) => DOC_TYPES.some((t) => t.key === v), { error: "Type de document inconnu" }),
    label: optionalText(120),
    number: optionalText(80),
    issuer: optionalText(120),
    category: optionalText(80),
    issuedOn: isoDate,
    expiresOn: isoDate,
    checkedOn: isoDate,
    notes: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.scope === "membre" && !v.userId) ctx.addIssue({ code: "custom", path: ["userId"], message: "Membre manquant" });
    if (v.scope === "materiel" && !v.assetId) ctx.addIssue({ code: "custom", path: ["assetId"], message: "Matériel manquant" });
    if (v.type === "autre" && !v.label) ctx.addIssue({ code: "custom", path: ["label"], message: "Indiquez de quel document il s'agit" });
    if (v.issuedOn && v.expiresOn && v.expiresOn < v.issuedOn) ctx.addIssue({ code: "custom", path: ["expiresOn"], message: "La fin de validité est avant la date de délivrance" });
  });
export type ComplianceDocInput = z.output<typeof complianceDocInput>;

const optionalHours = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const n = Number(v.replace(",", ".").replace(/\s|h/gi, ""));
    if (!Number.isFinite(n) || n <= 0 || n > 60) {
      ctx.addIssue({ code: "custom", message: "Heures par semaine invalides (ex. 35 ou 39)" });
      return z.NEVER;
    }
    return Math.round(n * 60);
  });

/** Fiche RH d'un salarié (contrat, mentions du registre unique du personnel). */
export const employeeProfileInput = z
  .object({
    fullName: requiredText("Nom et prénom", 120),
    phone: optionalPhone,
    position: optionalText(80),
    qualification: optionalText(80),
    contractType: z
      .string()
      .nullish()
      .transform((v) => (v && v in CONTRACT_TYPES ? v : null)),
    hiredOn: isoDate,
    leftOn: isoDate,
    birthDate: isoDate,
    nationality: optionalText(60),
    sex: z
      .string()
      .nullish()
      .transform((v) => (v === "F" || v === "M" ? v : null)),
    weeklyHours: optionalHours,
    annualLeave: z
      .string()
      .trim()
      .nullish()
      .transform((v, ctx) => {
        if (!v) return 300;
        const n = Number(v.replace(",", "."));
        if (!Number.isFinite(n) || n < 0 || n > 60) {
          ctx.addIssue({ code: "custom", message: "Entre 0 et 60 jours" });
          return z.NEVER;
        }
        return Math.round(n * 10);
      }),
    drivesCompanyVehicle: checkbox,
    needsWorkPermit: checkbox,
    emergencyName: optionalText(100),
    emergencyPhone: optionalPhone,
    notes: optionalText(2000),
  })
  .refine((v) => !v.hiredOn || !v.leftOn || v.leftOn >= v.hiredOn, { error: "La date de sortie est avant la date d'entrée", path: ["leftOn"] });
export type EmployeeProfileInput = z.output<typeof employeeProfileInput>;

/** Salarié ajouté par le bureau, avec ou sans accès au logiciel. */
export const employeeCreateInput = z
  .object({
    fullName: requiredText("Nom et prénom", 120),
    phone: optionalPhone,
    email: z
      .string()
      .optional()
      .transform((v) => (v ?? "").trim().toLowerCase() || null)
      .pipe(z.email({ error: "Adresse e-mail invalide" }).nullable()),
    position: optionalText(80),
    contractType: z
      .string()
      .nullish()
      .transform((v) => (v && v in CONTRACT_TYPES ? v : null)),
    hiredOn: isoDate,
    access: checkbox,
    permissions: permissionList,
  })
  .refine((v) => !v.access || !!v.email, { error: "E-mail obligatoire pour donner accès au logiciel (ce sera son identifiant)", path: ["email"] });
export type EmployeeCreateInput = z.output<typeof employeeCreateInput>;

/** Nouveau coût horaire (avec le détail du calcul s'il est saisi). */
export const memberRateInput = z
  .object({
    effectiveFrom: z.string({ error: "Date obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date obligatoire" }),
    gross: euroField("Salaire brut horaire"),
    chargesRate: percentBp("Taux de charges"),
    leaveFundRate: percentBp("Cotisation caisse congés"),
    hourlyCost: euroField("Coût horaire chargé"),
  })
  .refine((v) => v.hourlyCost !== null || v.gross !== null, { error: "Indiquez le salaire brut horaire ou directement le coût chargé", path: ["hourlyCost"] });
export type MemberRateInput = z.output<typeof memberRateInput>;

/** Demande de congé ou absence saisie par le bureau. */
export const leaveInput = z
  .object({
    userId: optionalUuid,
    kind: z.string().refine((v) => v in LEAVE_KINDS, { error: "Type d'absence invalide" }),
    startOn: z.string({ error: "Date de début obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date de début obligatoire" }),
    endOn: z.string({ error: "Date de fin obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date de fin obligatoire" }),
    startHalf: checkbox,
    endHalf: checkbox,
    comment: optionalText(500),
  })
  .refine((v) => v.endOn >= v.startOn, { error: "La fin est avant le début", path: ["endOn"] });
export type LeaveInput = z.output<typeof leaveInput>;

export const assetInput = z.object({
  id: uuidField.optional().or(z.literal("").transform(() => undefined)),
  name: requiredText("Nom", 100),
  kind: z.string().refine((v) => v in ASSET_KINDS, { error: "Type de matériel invalide" }),
  identifier: optionalText(60),
  brand: optionalText(60),
  model: optionalText(60),
  acquiredOn: isoDate,
  purchase: euroField("Prix d'achat"),
  dailyCost: euroField("Coût par jour"),
  status: z.enum(["actif", "en_panne", "sorti"]).default("actif"),
  notes: optionalText(2000),
});
export type AssetInput = z.output<typeof assetInput>;

export const bookingInput = z
  .object({
    id: uuidField.optional().or(z.literal("").transform(() => undefined)),
    assetId: uuidField,
    documentId: optionalUuid,
    label: optionalText(120),
    startOn: z.string({ error: "Date de début obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date de début obligatoire" }),
    endOn: z.string({ error: "Date de fin obligatoire" }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date de fin obligatoire" }),
    notes: optionalText(500),
    /** Prolonger malgré le chantier suivant (il sera signalé en conflit). */
    acceptConflict: checkbox,
  })
  .refine((v) => v.endOn >= v.startOn, { error: "La fin est avant le début", path: ["endOn"] })
  .refine((v) => !!v.documentId || !!v.label, { error: "Choisissez le chantier ou indiquez où il part", path: ["documentId"] });
export type BookingInput = z.output<typeof bookingInput>;
