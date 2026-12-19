/**
 * Segments de comptes : critères combinés (ET), listes d'inclusion et d'exclusion.
 * Partagé entre le moteur (serveur), le constructeur (écran) et l'espace Data.
 */
import type { HealthLevel } from "./health";

export const COMMERCIAL_STATUSES = {
  essai: "En essai",
  payant: "Payant",
  pilote: "Pilote ou gratuit",
  en_attente: "En attente de validation",
  suspendu: "Suspendu",
  demande_abonnement: "A demandé à s'abonner",
  impaye: "Impayé en cours",
  resiliation: "Résiliation demandée",
  ancien_client: "Ancien client (résilié)",
} as const;
export type CommercialStatus = keyof typeof COMMERCIAL_STATUSES;

export const TERRITORIES = {
  guadeloupe: { label: "Guadeloupe", tz: ["America/Guadeloupe"], postal: ["971"] },
  martinique: { label: "Martinique", tz: ["America/Martinique"], postal: ["972"] },
  guyane: { label: "Guyane", tz: ["America/Cayenne"], postal: ["973"] },
  reunion: { label: "La Réunion", tz: ["Indian/Reunion"], postal: ["974"] },
  mayotte: { label: "Mayotte", tz: ["Indian/Mayotte"], postal: ["976"] },
  st_martin_barth: { label: "Saint-Martin, Saint-Barthélemy", tz: ["America/Marigot", "America/St_Barthelemy"], postal: ["9715", "9708"] },
  metropole: { label: "Métropole", tz: ["Europe/Paris"], postal: [] },
} as const;
export type Territory = keyof typeof TERRITORIES;

/** Territoire d'une entreprise : code postal d'abord (plus précis), sinon fuseau horaire. */
export function territoryOf(tz: string, postalCode: string | null): Territory | "autre" {
  const pc = (postalCode ?? "").replace(/\s/g, "");
  if (pc.startsWith("97150") || pc.startsWith("97133")) return "st_martin_barth";
  for (const [k, t] of Object.entries(TERRITORIES)) if (t.postal.some((p) => pc.startsWith(p))) return k as Territory;
  if (/^\d{5}$/.test(pc) && !pc.startsWith("97") && !pc.startsWith("98")) return "metropole";
  for (const [k, t] of Object.entries(TERRITORIES)) if ((t.tz as readonly string[]).includes(tz)) return k as Territory;
  return "autre";
}

/** Modules : une entreprise « utilise » un module si elle y a au moins un enregistrement. */
export const MODULES = {
  devis: "Devis",
  factures: "Factures",
  planning: "Planning et interventions",
  contrats: "Contrats d'entretien",
  parc: "Parc d'équipements",
  fluides: "Fluides frigorigènes",
  achats: "Achats",
  tresorerie: "Trésorerie",
  rh: "RH (documents, congés)",
  materiel: "Matériel",
  sous_traitance: "Sous-traitance",
} as const;
export type ModuleKey = keyof typeof MODULES;

export const PERSON_ROLES = {
  proprietaire: "Patron",
  bureau: "Bureau, secrétariat",
  technicien: "Technicien",
  sous_traitant: "Sous-traitant",
} as const;
export type PersonRole = keyof typeof PERSON_ROLES;

export const SIZE_BUCKETS = [
  { key: "solo", label: "Seul", min: 1, max: 1 },
  { key: "petite", label: "2 à 5 personnes", min: 2, max: 5 },
  { key: "moyenne", label: "6 à 15 personnes", min: 6, max: 15 },
  { key: "grande", label: "Plus de 15", min: 16, max: 100000 },
] as const;

export const REVENUE_BUCKETS = [
  { key: "0", label: "Rien facturé", min: 0, max: 0 },
  { key: "1", label: "Moins de 5 000 €", min: 1, max: 499_999 },
  { key: "2", label: "5 000 à 20 000 €", min: 500_000, max: 1_999_999 },
  { key: "3", label: "20 000 à 50 000 €", min: 2_000_000, max: 4_999_999 },
  { key: "4", label: "Plus de 50 000 €", min: 5_000_000, max: Number.MAX_SAFE_INTEGER },
] as const;

export type SegmentCriteria = {
  statuses?: CommercialStatus[];
  /** Essais qui se terminent dans au plus N jours. */
  trialEndsWithinDays?: number | null;
  plans?: ("essentiel" | "pro" | "expert")[];
  cycle?: "mensuel" | "annuel" | null;
  payment?: "stripe" | "manuel" | null;
  signedUpWithinDays?: number | null;
  clientForMonthsMin?: number | null;
  territories?: Territory[];
  /** Codes postaux ou débuts de code postal (« 97122 », « 971 »). */
  postalCodes?: string[];
  cities?: string[];
  sizes?: (typeof SIZE_BUCKETS)[number]["key"][];
  health?: HealthLevel[];
  inactiveDaysMin?: number | null;
  docs30Min?: number | null;
  interventions30Min?: number | null;
  /** Facturé HT le mois dernier (tranches). */
  revenue?: (typeof REVENUE_BUCKETS)[number]["key"][];
  modulesUsed?: ModuleKey[];
  modulesNotUsed?: ModuleKey[];
  brands?: string[];
  refrigerants?: string[];
  suppliers?: string[];
  suppliersNot?: string[];
  fluidCertificate?: "renseignee" | "absente" | null;
  contracts?: "avec" | "sans" | null;
  trophies?: string[];
  roles?: PersonRole[];
  push?: "active" | "inactive" | null;
  devices?: ("iPhone" | "Android")[];
  /** Entreprises choisies : seules celles-ci (si non vide). */
  onlyOrgs?: string[];
  /** Ajoutées quels que soient les autres critères. */
  includeOrgs?: string[];
  excludeOrgs?: string[];
};

const list = (a: unknown[] | undefined | null) => Array.isArray(a) && a.length > 0;

/** Résumé lisible d'un segment, pour les listes et l'aperçu d'envoi. */
export function describeCriteria(c: SegmentCriteria, orgNames?: Map<string, string>): string[] {
  const out: string[] = [];
  if (list(c.onlyOrgs)) out.push(`Entreprises choisies : ${c.onlyOrgs!.map((id) => orgNames?.get(id) ?? "…").join(", ")}`);
  if (list(c.statuses)) out.push(c.statuses!.map((s) => COMMERCIAL_STATUSES[s]).join(" ou "));
  if (c.trialEndsWithinDays) out.push(`Essai qui finit dans ${c.trialEndsWithinDays} j au plus`);
  if (list(c.plans)) out.push(`Formule ${c.plans!.map((p) => p[0].toUpperCase() + p.slice(1)).join(" ou ")}`);
  if (c.cycle) out.push(c.cycle === "annuel" ? "Abonnement annuel" : "Abonnement mensuel");
  if (c.payment) out.push(c.payment === "stripe" ? "Paie en ligne" : "Paie par virement");
  if (c.signedUpWithinDays) out.push(`Inscrit depuis moins de ${c.signedUpWithinDays} jours`);
  if (c.clientForMonthsMin) out.push(`Client depuis plus de ${c.clientForMonthsMin} mois`);
  if (list(c.territories)) out.push(c.territories!.map((t) => TERRITORIES[t]?.label ?? t).join(" ou "));
  if (list(c.postalCodes)) out.push(`Code postal ${c.postalCodes!.join(", ")}`);
  if (list(c.cities)) out.push(`Commune ${c.cities!.join(", ")}`);
  if (list(c.sizes)) out.push(c.sizes!.map((k) => SIZE_BUCKETS.find((b) => b.key === k)?.label).join(" ou "));
  if (list(c.health)) out.push(`Santé : ${c.health!.join(", ").replace(/_/g, " ")}`);
  if (c.inactiveDaysMin) out.push(`Pas connecté depuis ${c.inactiveDaysMin} jours`);
  if (c.docs30Min) out.push(`Au moins ${c.docs30Min} devis ou factures en 30 jours`);
  if (c.interventions30Min) out.push(`Au moins ${c.interventions30Min} interventions en 30 jours`);
  if (list(c.revenue)) out.push(`Facturé le mois dernier : ${c.revenue!.map((k) => REVENUE_BUCKETS.find((b) => b.key === k)?.label).join(" ou ")}`);
  if (list(c.modulesUsed)) out.push(`Utilise ${c.modulesUsed!.map((m) => MODULES[m]).join(" et ")}`);
  if (list(c.modulesNotUsed)) out.push(`N'utilise pas ${c.modulesNotUsed!.map((m) => MODULES[m]).join(" ni ")}`);
  if (list(c.brands)) out.push(`Marques ${c.brands!.join(", ")}`);
  if (list(c.refrigerants)) out.push(`Fluides ${c.refrigerants!.join(", ")}`);
  if (list(c.suppliers)) out.push(`Achète chez ${c.suppliers!.join(" ou ")}`);
  if (list(c.suppliersNot)) out.push(`N'achète pas chez ${c.suppliersNot!.join(" ni ")}`);
  if (c.fluidCertificate) out.push(c.fluidCertificate === "renseignee" ? "Attestation fluides renseignée" : "Sans attestation fluides");
  if (c.contracts) out.push(c.contracts === "avec" ? "A des contrats d'entretien" : "Aucun contrat d'entretien");
  if (list(c.trophies)) out.push(`Trophée ${c.trophies!.join(", ")}`);
  if (list(c.roles)) out.push(`Personnes : ${c.roles!.map((r) => PERSON_ROLES[r]).join(", ")}`);
  if (c.push) out.push(c.push === "active" ? "Notifications téléphone activées" : "Notifications téléphone non activées");
  if (list(c.devices)) out.push(`Sur ${c.devices!.join(" ou ")}`);
  if (list(c.includeOrgs)) out.push(`+ ${c.includeOrgs!.length} entreprise(s) ajoutée(s)`);
  if (list(c.excludeOrgs)) out.push(`Sauf ${c.excludeOrgs!.map((id) => orgNames?.get(id) ?? "…").join(", ")}`);
  if (out.length === 0) out.push("Tous les comptes actifs (hors démo)");
  return out;
}

/** Nettoie des critères reçus d'un formulaire (types, longueurs, valeurs connues). */
export function cleanCriteria(raw: unknown): SegmentCriteria {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const strs = (v: unknown, allowed?: readonly string[], max = 50) =>
    Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().slice(0, 80)).filter((x) => x && (!allowed || allowed.includes(x))))].slice(0, max) : undefined;
  const num = (v: unknown, lo: number, hi: number) => {
    const n = Number(v);
    return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : Math.min(hi, Math.max(lo, Math.round(n)));
  };
  const one = <T extends string>(v: unknown, allowed: readonly T[]) => (allowed.includes(v as T) ? (v as T) : null);
  const uuids = (v: unknown) => strs(v)?.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const c: SegmentCriteria = {
    statuses: strs(r.statuses, Object.keys(COMMERCIAL_STATUSES)) as CommercialStatus[],
    trialEndsWithinDays: num(r.trialEndsWithinDays, 0, 365),
    plans: strs(r.plans, ["essentiel", "pro", "expert"]) as SegmentCriteria["plans"],
    cycle: one(r.cycle, ["mensuel", "annuel"] as const),
    payment: one(r.payment, ["stripe", "manuel"] as const),
    signedUpWithinDays: num(r.signedUpWithinDays, 1, 3650),
    clientForMonthsMin: num(r.clientForMonthsMin, 1, 600),
    territories: strs(r.territories, Object.keys(TERRITORIES)) as Territory[],
    postalCodes: strs(r.postalCodes)?.map((x) => x.replace(/\s/g, "")).filter((x) => /^\d{2,5}$/.test(x)),
    cities: strs(r.cities),
    sizes: strs(r.sizes, SIZE_BUCKETS.map((b) => b.key)) as SegmentCriteria["sizes"],
    health: strs(r.health, ["actif", "nouveau", "a_surveiller", "a_risque"]) as HealthLevel[],
    inactiveDaysMin: num(r.inactiveDaysMin, 1, 3650),
    docs30Min: num(r.docs30Min, 1, 100000),
    interventions30Min: num(r.interventions30Min, 1, 100000),
    revenue: strs(r.revenue, REVENUE_BUCKETS.map((b) => b.key)) as SegmentCriteria["revenue"],
    modulesUsed: strs(r.modulesUsed, Object.keys(MODULES)) as ModuleKey[],
    modulesNotUsed: strs(r.modulesNotUsed, Object.keys(MODULES)) as ModuleKey[],
    brands: strs(r.brands),
    refrigerants: strs(r.refrigerants),
    suppliers: strs(r.suppliers),
    suppliersNot: strs(r.suppliersNot),
    fluidCertificate: one(r.fluidCertificate, ["renseignee", "absente"] as const),
    contracts: one(r.contracts, ["avec", "sans"] as const),
    trophies: strs(r.trophies),
    roles: strs(r.roles, Object.keys(PERSON_ROLES)) as PersonRole[],
    push: one(r.push, ["active", "inactive"] as const),
    devices: strs(r.devices, ["iPhone", "Android"]) as SegmentCriteria["devices"],
    onlyOrgs: uuids(r.onlyOrgs),
    includeOrgs: uuids(r.includeOrgs),
    excludeOrgs: uuids(r.excludeOrgs),
  };
  // Pas de clés vides : critères compacts et comparables.
  for (const k of Object.keys(c) as (keyof SegmentCriteria)[]) {
    const v = c[k];
    if (v === null || v === undefined || (Array.isArray(v) && v.length === 0)) delete c[k];
  }
  return c;
}

/** Normalise une marque ou un fluide saisi (« daikin » → « DAIKIN », « r32 » → « R32 »). */
export function normKey(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, " ");
}
