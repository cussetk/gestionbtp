/**
 * RH, documents et matériel : règles pures (sans base de données), partagées et testées.
 *
 *  - Pièces suivies (attestation de capacité, attestation URSSAF, habilitation…) : leur
 *    durée de validité par défaut et pour qui elles sont attendues.
 *  - Congés : décompte en jours ouvrables (lundi au samedi, hors jours fériés, y compris
 *    ceux propres aux DOM).
 *  - Coût horaire chargé : brut × (1 + charges patronales + caisse congés BTP).
 *  - Matériel : jours de mise à disposition, prochaine date libre, chevauchements.
 */
import { addDays } from "./dates";
import { addMonths } from "./fluids";

// ─── Pièces suivies ───────────────────────────────────────────────────────

export type DocScope = "entreprise" | "salarie" | "sous_traitant" | "materiel";

export type DocType = {
  key: string;
  label: string;
  /** À qui la pièce s'applique. */
  scopes: DocScope[];
  /** Validité par défaut à partir de la date de délivrance (mois). */
  validityMonths?: number;
  /** Ce que dit la règle, affiché sous le formulaire. */
  hint?: string;
  /** Pièce vérifiée sur l'original : pas de copie par défaut (données personnelles). */
  checkOnly?: boolean;
  /** Libellés propres à la pièce. */
  numberLabel?: string;
  issuerLabel?: string;
  categoryLabel?: string;
};

export const DOC_TYPES: DocType[] = [
  // Entreprise et sous-traitants
  {
    key: "adc",
    label: "Attestation de capacité (fluides)",
    scopes: ["entreprise", "sous_traitant"],
    validityMonths: 60,
    numberLabel: "N° d'attestation",
    issuerLabel: "Organisme agréé",
    categoryLabel: "Catégorie(s)",
    hint: "Obligatoire pour manipuler des fluides frigorigènes. Délivrée pour 5 ans maximum par un organisme agréé (art. R543-99 du code de l'environnement).",
  },
  {
    key: "urssaf_vigilance",
    label: "Attestation de vigilance URSSAF",
    scopes: ["sous_traitant", "entreprise"],
    validityMonths: 6,
    issuerLabel: "Organisme (URSSAF, MSA…)",
    hint: "Dès 5 000 € HT de travaux confiés : à demander à la signature puis tous les 6 mois, et à vérifier sur le site de l'URSSAF. Sans elle, vous pouvez être tenu solidairement de ses cotisations (art. L8222-1 et D8222-5 du code du travail).",
  },
  {
    key: "kbis",
    label: "Extrait Kbis ou inscription au répertoire",
    scopes: ["sous_traitant", "entreprise"],
    validityMonths: 3,
    hint: "Pour un sous-traitant : extrait de moins de 3 mois (RCS, répertoire des métiers…).",
  },
  {
    key: "liste_etrangers",
    label: "Liste des salariés étrangers ou attestation sur l'honneur",
    scopes: ["sous_traitant"],
    validityMonths: 6,
    hint: "Liste nominative des salariés étrangers soumis à autorisation de travail, ou attestation sur l'honneur qu'il n'en emploie pas.",
  },
  {
    key: "decennale",
    label: "Assurance décennale",
    scopes: ["entreprise", "sous_traitant"],
    validityMonths: 12,
    numberLabel: "N° de police",
    issuerLabel: "Assureur",
  },
  {
    key: "rc_pro",
    label: "Responsabilité civile professionnelle",
    scopes: ["entreprise", "sous_traitant"],
    validityMonths: 12,
    numberLabel: "N° de police",
    issuerLabel: "Assureur",
  },
  { key: "regularite_fiscale", label: "Attestation de régularité fiscale", scopes: ["entreprise", "sous_traitant"], validityMonths: 12 },
  { key: "rge", label: "Qualification RGE (QualiPAC…)", scopes: ["entreprise", "sous_traitant"], numberLabel: "N° de certificat", issuerLabel: "Organisme" },
  // Salariés
  {
    key: "piece_identite",
    label: "Pièce d'identité",
    scopes: ["salarie"],
    checkOnly: true,
    hint: "Vérifiez l'original et notez la date : garder une copie n'est pas nécessaire (la CNIL demande de ne collecter que ce dont vous avez besoin).",
  },
  {
    key: "titre_sejour",
    label: "Titre de séjour (autorisation de travail)",
    scopes: ["salarie"],
    numberLabel: "N° du titre",
    hint: "Salarié hors Union européenne : gardez une copie du titre valant autorisation de travail pendant toute la durée de l'emploi.",
  },
  {
    key: "visite_medicale",
    label: "Visite médicale (avis ou attestation de suivi)",
    scopes: ["salarie"],
    validityMonths: 60,
    issuerLabel: "Service de santé au travail",
    hint: "Gardez seulement l'avis ou l'attestation, jamais d'information médicale.",
  },
  {
    key: "aptitude_fluides",
    label: "Attestation d'aptitude fluides frigorigènes",
    scopes: ["salarie"],
    numberLabel: "N° d'attestation",
    categoryLabel: "Catégorie",
    issuerLabel: "Organisme évaluateur",
    hint: "Obligatoire pour chaque technicien qui manipule des fluides. Le règlement européen 2024/2215 impose une remise à niveau des anciennes attestations avant le 12 mars 2029.",
  },
  {
    key: "habilitation_electrique",
    label: "Habilitation électrique",
    scopes: ["salarie"],
    validityMonths: 36,
    categoryLabel: "Symboles (B1V, BR, BC…)",
    hint: "Titre délivré et signé par l'employeur après la formation. Recyclage recommandé tous les 3 ans (norme NF C18-510).",
  },
  { key: "carte_btp", label: "Carte d'identification professionnelle BTP", scopes: ["salarie"], numberLabel: "N° de carte", hint: "Exigée sur les chantiers pour les salariés du BTP (cartebtp.fr)." },
  { key: "caces", label: "CACES (nacelle, chariot…)", scopes: ["salarie"], validityMonths: 60, categoryLabel: "Catégorie (R486…)" },
  { key: "sst", label: "Sauveteur secouriste du travail (SST)", scopes: ["salarie"], validityMonths: 24 },
  { key: "permis", label: "Permis de conduire", scopes: ["salarie"], checkOnly: true, categoryLabel: "Catégories (B, BE, C…)", hint: "Pour les salariés qui conduisent un véhicule de l'entreprise : notez la catégorie et la date de vérification." },
  { key: "contrat_travail", label: "Contrat de travail", scopes: ["salarie"] },
  { key: "diplome", label: "Diplôme ou certificat", scopes: ["salarie"] },
  // Matériel
  { key: "carte_grise", label: "Carte grise", scopes: ["materiel"], numberLabel: "Immatriculation" },
  { key: "assurance_vehicule", label: "Assurance", scopes: ["materiel"], validityMonths: 12, numberLabel: "N° de police", issuerLabel: "Assureur" },
  { key: "controle_technique", label: "Contrôle technique", scopes: ["materiel"], validityMonths: 24 },
  { key: "vgp", label: "Vérification générale périodique (VGP)", scopes: ["materiel"], validityMonths: 6, issuerLabel: "Organisme de contrôle", hint: "Nacelles et appareils de levage : vérification tous les 6 mois." },
  { key: "entretien", label: "Entretien / révision", scopes: ["materiel"], validityMonths: 12 },
  { key: "garantie", label: "Garantie", scopes: ["materiel"] },
  { key: "autre", label: "Autre document", scopes: ["entreprise", "salarie", "sous_traitant", "materiel"] },
];

const BY_KEY = new Map(DOC_TYPES.map((t) => [t.key, t]));

export function docType(key: string): DocType {
  return BY_KEY.get(key) ?? { key, label: key, scopes: [] };
}

export function docTypesFor(scope: DocScope): DocType[] {
  return DOC_TYPES.filter((t) => t.scopes.includes(scope));
}

/** Pièces attendues pour une personne ou un matériel (les autres restent possibles). */
export function expectedDocs(
  owner:
    | { scope: "entreprise" }
    | { scope: "sous_traitant" }
    | { scope: "salarie"; field: boolean; drives: boolean; needsWorkPermit: boolean; employee: boolean }
    | { scope: "materiel"; kind: string },
): string[] {
  switch (owner.scope) {
    case "entreprise":
      return ["adc", "decennale", "rc_pro"];
    case "sous_traitant":
      return ["urssaf_vigilance", "kbis", "liste_etrangers", "decennale", "rc_pro", "adc"];
    case "salarie": {
      const out: string[] = [];
      if (owner.employee) out.push("piece_identite", "visite_medicale");
      if (owner.needsWorkPermit) out.push("titre_sejour");
      if (owner.field) out.push("aptitude_fluides", "habilitation_electrique", "carte_btp");
      if (owner.drives) out.push("permis");
      return out;
    }
    case "materiel":
      if (owner.kind === "vehicule") return ["carte_grise", "assurance_vehicule", "controle_technique"];
      if (owner.kind === "nacelle") return ["vgp"];
      return [];
  }
}

/** Fin de validité proposée à partir de la date de délivrance. */
export function defaultExpiry(typeKey: string, issuedOn: string | null): string | null {
  const t = docType(typeKey);
  if (!issuedOn || !t.validityMonths) return null;
  return addDays(addMonths(issuedOn, t.validityMonths), -1);
}

export type DocStatus = "ok" | "bientot" | "expire" | "manquant" | "non_concerne";

export type DocLike = { expiresOn: string | null; checkedOn: string | null; issuedOn: string | null; notApplicable: boolean; hasFile?: boolean };

/** Alerte un mois avant l'échéance. */
export const DOC_WARN_DAYS = 30;

export function docStatus(doc: DocLike | null | undefined, today: string): DocStatus {
  if (!doc) return "manquant";
  if (doc.notApplicable) return "non_concerne";
  if (doc.expiresOn && doc.expiresOn < today) return "expire";
  if (doc.expiresOn && doc.expiresOn <= addDays(today, DOC_WARN_DAYS)) return "bientot";
  return "ok";
}

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  ok: "À jour",
  bientot: "À renouveler",
  expire: "Expiré",
  manquant: "Manquant",
  non_concerne: "Non concerné",
};

/** Dernière pièce de chaque type (la plus récente fait foi). */
export function latestByType<T extends { type: string; issuedOn: string | null; createdAt: Date | string }>(docs: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const d of docs) {
    const cur = out.get(d.type);
    const key = (x: T) => `${x.issuedOn ?? ""}|${new Date(x.createdAt).toISOString()}`;
    if (!cur || key(d) > key(cur)) out.set(d.type, d);
  }
  return out;
}

/** Lignes du suivi : pièces attendues (même manquantes) puis les autres pièces présentes. */
export function docChecklist<T extends DocLike & { type: string; issuedOn: string | null; createdAt: Date | string }>(
  expected: string[],
  docs: T[],
  today: string,
): { type: string; label: string; expected: boolean; doc: T | null; status: DocStatus; history: T[] }[] {
  const latest = latestByType(docs.filter((d) => d.type !== "autre"));
  const rows = expected.map((type) => ({ type, label: docType(type).label, expected: true, doc: latest.get(type) ?? null, status: docStatus(latest.get(type), today), history: [] as T[] }));
  for (const [type, doc] of latest) {
    if (expected.includes(type)) continue;
    rows.push({ type, label: docType(type).label, expected: false, doc, status: docStatus(doc, today), history: [] });
  }
  for (const d of docs.filter((x) => x.type === "autre")) rows.push({ type: "autre", label: "Autre document", expected: false, doc: d, status: docStatus(d, today), history: [] });
  for (const r of rows) if (r.doc && r.type !== "autre") r.history = docs.filter((d) => d.type === r.type && d !== r.doc);
  return rows;
}

/** Nombre de pièces à traiter (manquantes, expirées ou à renouveler). */
export function docAlertCount(rows: { status: DocStatus }[]): number {
  return rows.filter((r) => r.status === "manquant" || r.status === "expire" || r.status === "bientot").length;
}

// ─── Fiche salarié ─────────────────────────────────────────────────────────

export const CONTRACT_TYPES = {
  cdi: "CDI",
  cdd: "CDD",
  apprentissage: "Apprentissage",
  professionnalisation: "Contrat de professionnalisation",
  interim: "Intérim",
  stage: "Stage",
  dirigeant: "Dirigeant (non salarié)",
  autre: "Autre",
} as const;
export type ContractType = keyof typeof CONTRACT_TYPES;

export function contractLabel(k: string | null | undefined): string {
  return k ? (CONTRACT_TYPES[k as ContractType] ?? k) : "—";
}

/** Coût horaire chargé : brut × (1 + charges patronales + cotisation caisse congés). Taux en ‱. */
export function loadedHourlyCents(grossCents: number, chargesBp: number | null, leaveFundBp: number | null): number {
  return Math.round((grossCents * (10_000 + (chargesBp ?? 0) + (leaveFundBp ?? 0))) / 10_000);
}

/** Heures payées par mois à partir des heures hebdomadaires (35 h → 151,67 h). */
export function monthlyMinutes(weeklyMinutes: number): number {
  return Math.round((weeklyMinutes * 52) / 12);
}

/** Coût horaire en vigueur à une date (historique trié ou non). */
export function rateAt(history: { effectiveFrom: string; hourlyCostCents: number }[] | undefined, on: string): number | null {
  if (!history?.length) return null;
  let best: { effectiveFrom: string; hourlyCostCents: number } | null = null;
  for (const h of history) if (h.effectiveFrom <= on && (!best || h.effectiveFrom > best.effectiveFrom)) best = h;
  return best?.hourlyCostCents ?? null;
}

// ─── Congés et absences ───────────────────────────────────────────────────

export const LEAVE_KINDS = {
  conges_payes: "Congés payés",
  rtt: "Repos (RTT, récupération)",
  sans_solde: "Congé sans solde",
  formation: "Formation",
  intemperies: "Intempéries",
  arret: "Arrêt de travail",
  evenement_familial: "Événement familial",
  autre: "Autre absence",
} as const;
export type LeaveKind = keyof typeof LEAVE_KINDS;

export const LEAVE_STATUS = { demande: "À valider", acceptee: "Acceptée", refusee: "Refusée", annulee: "Annulée" } as const;
export type LeaveStatus = keyof typeof LEAVE_STATUS;

function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Jours fériés légaux, avec l'abolition de l'esclavage et la fête Victor Schœlcher dans les DOM. */
export function publicHolidays(year: number, timeZone = "Europe/Paris"): Map<string, string> {
  const y = String(year);
  const e = easter(year);
  const out = new Map<string, string>([
    [`${y}-01-01`, "Jour de l'an"],
    [addDays(e, 1), "Lundi de Pâques"],
    [`${y}-05-01`, "Fête du Travail"],
    [`${y}-05-08`, "Victoire 1945"],
    [addDays(e, 39), "Ascension"],
    [addDays(e, 50), "Lundi de Pentecôte"],
    [`${y}-07-14`, "Fête nationale"],
    [`${y}-08-15`, "Assomption"],
    [`${y}-11-01`, "Toussaint"],
    [`${y}-11-11`, "Armistice"],
    [`${y}-12-25`, "Noël"],
  ]);
  const dom: Record<string, [string, string][]> = {
    "America/Guadeloupe": [["05-27", "Abolition de l'esclavage"], ["07-21", "Fête Victor Schœlcher"]],
    "America/Martinique": [["05-22", "Abolition de l'esclavage"], ["07-21", "Fête Victor Schœlcher"]],
    "America/Cayenne": [["06-10", "Abolition de l'esclavage"]],
    "Indian/Reunion": [["12-20", "Abolition de l'esclavage"]],
    "Indian/Mayotte": [["04-27", "Abolition de l'esclavage"]],
  };
  for (const [md, label] of dom[timeZone] ?? []) out.set(`${y}-${md}`, label);
  return out;
}

function isOuvrable(day: string, holidays: Map<string, string>): boolean {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return dow !== 0 && !holidays.has(day);
}

/** Jours ouvrables décomptés (lundi au samedi hors fériés), en dixièmes, demi-journées comprises. */
export function leaveDaysX10(startOn: string, endOn: string, opts: { startHalf?: boolean; endHalf?: boolean; timeZone?: string } = {}): number {
  if (endOn < startOn) return 0;
  const years = new Set([Number(startOn.slice(0, 4)), Number(endOn.slice(0, 4))]);
  const holidays = new Map<string, string>();
  for (const y of years) for (const [k, v] of publicHolidays(y, opts.timeZone)) holidays.set(k, v);
  let x10 = 0;
  for (let d = startOn; d <= endOn; d = addDays(d, 1)) if (isOuvrable(d, holidays)) x10 += 10;
  if (opts.startHalf && isOuvrable(startOn, holidays)) x10 -= 5;
  if (opts.endHalf && isOuvrable(endOn, holidays) && !(startOn === endOn && opts.startHalf)) x10 -= 5;
  return Math.max(0, x10);
}

export function formatDaysX10(x10: number): string {
  const n = x10 / 10;
  return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} j`;
}

/** Année de congés des caisses du BTP : du 1er mai au 30 avril. */
export function leaveYear(today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const start = today.slice(5) >= "05-01" ? y : y - 1;
  return { from: `${start}-05-01`, to: `${start + 1}-04-30` };
}

/** Jours d'une absence compris dans une période (pour le solde de l'année en cours). */
export function leaveDaysInPeriod(
  l: { startOn: string; endOn: string; startHalf: boolean; endHalf: boolean },
  from: string,
  to: string,
  timeZone?: string,
): number {
  const s = l.startOn < from ? from : l.startOn;
  const e = l.endOn > to ? to : l.endOn;
  if (e < s) return 0;
  return leaveDaysX10(s, e, { startHalf: s === l.startOn && l.startHalf, endHalf: e === l.endOn && l.endHalf, timeZone });
}

// ─── Matériel ──────────────────────────────────────────────────────────────

export const ASSET_KINDS = {
  vehicule: "Véhicule",
  groupe_electrogene: "Groupe électrogène",
  nacelle: "Nacelle, élévateur",
  echafaudage: "Échafaudage",
  mesure: "Récupération, mesure (station, pompe à vide…)",
  outillage: "Outillage",
  autre: "Autre matériel",
} as const;
export type AssetKind = keyof typeof ASSET_KINDS;

export const ASSET_STATUS = { actif: "En service", en_panne: "En panne", sorti: "Sorti du parc (vendu, réformé)" } as const;
export type AssetStatus = keyof typeof ASSET_STATUS;

/** Nature d'une dépense affectée à un matériel ou à un membre. */
export const EXPENSE_KINDS = {
  carburant: "Carburant",
  entretien: "Entretien, révision",
  reparation: "Réparation",
  pieces: "Pièces, pneus",
  assurance: "Assurance",
  peage_parking: "Péage, parking",
  location: "Location",
  sous_traitance: "Facture de sous-traitance",
  formation: "Formation",
  equipement: "Équipement, EPI",
  frais: "Frais (repas, déplacement)",
  autre: "Autre",
} as const;
export type ExpenseKind = keyof typeof EXPENSE_KINDS;

export function expenseLabel(k: string | null | undefined): string {
  return k ? (EXPENSE_KINDS[k as ExpenseKind] ?? k) : "Non précisé";
}

export type BookingLike = { id: string; startOn: string; endOn: string; returnedOn: string | null };

/** Dernier jour sur le chantier : rentré au dépôt, sinon fin prévue. */
export function bookingEnd(b: Pick<BookingLike, "endOn" | "returnedOn">): string {
  return b.returnedOn ?? b.endOn;
}

/** Jours de mise à disposition, bornes incluses. */
export function bookingDays(b: Pick<BookingLike, "startOn" | "endOn" | "returnedOn">): number {
  const end = bookingEnd(b);
  return Math.max(1, Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${b.startOn}T12:00:00Z`)) / 86_400_000) + 1);
}

/** Jours d'une mise à disposition compris dans une période. */
export function bookingDaysIn(b: Pick<BookingLike, "startOn" | "endOn" | "returnedOn">, from: string, to: string): number {
  const s = b.startOn < from ? from : b.startOn;
  const end = bookingEnd(b);
  const e = end > to ? to : end;
  if (e < s) return 0;
  return Math.round((Date.parse(`${e}T12:00:00Z`) - Date.parse(`${s}T12:00:00Z`)) / 86_400_000) + 1;
}

export function overlaps(a: { startOn: string; endOn: string }, b: { startOn: string; endOn: string }): boolean {
  return a.startOn <= b.endOn && b.startOn <= a.endOn;
}

/** Mises à disposition qui chevauchent une période demandée. */
export function bookingConflicts<T extends BookingLike>(bookings: T[], wanted: { startOn: string; endOn: string; id?: string }): T[] {
  return bookings.filter((b) => b.id !== wanted.id && overlaps({ startOn: b.startOn, endOn: bookingEnd(b) }, wanted));
}

/**
 * Premier jour à partir duquel le matériel est libre pendant `days` jours (à partir de `from`).
 * C'est la date à laquelle le prochain chantier peut démarrer.
 */
export function nextFreeStart(bookings: BookingLike[], from: string, days = 1, ignoreId?: string): string {
  const busy = bookings.filter((b) => b.id !== ignoreId).map((b) => ({ startOn: b.startOn, endOn: bookingEnd(b) })).sort((a, b) => a.startOn.localeCompare(b.startOn));
  let start = from;
  for (let guard = 0; guard < 500; guard++) {
    const end = addDays(start, Math.max(1, days) - 1);
    const hit = busy.find((b) => overlaps(b, { startOn: start, endOn: end }));
    if (!hit) return start;
    start = addDays(hit.endOn, 1);
  }
  return start;
}

/** Disponibilité du matériel aujourd'hui, pour la liste et la fiche. */
export function assetAvailability(
  bookings: (BookingLike & { where: string })[],
  today: string,
): { state: "libre" | "sur_chantier"; where?: string; until?: string; nextStart?: string; nextWhere?: string } {
  const current = bookings.find((b) => b.startOn <= today && bookingEnd(b) >= today);
  const next = bookings.filter((b) => b.startOn > today).sort((a, b) => a.startOn.localeCompare(b.startOn))[0];
  if (current) return { state: "sur_chantier", where: current.where, until: bookingEnd(current), nextStart: next?.startOn, nextWhere: next?.where };
  return { state: "libre", nextStart: next?.startOn, nextWhere: next?.where };
}

// ─── Bilans mensuels (coût et rapport) ────────────────────────────────────

/** Les `n` derniers mois « AAAA-MM », du plus ancien au plus récent. */
export function lastMonths(today: string, n = 12): string[] {
  const out: string[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export function monthShort(month: string): string {
  return new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`)).replace(".", "");
}

export function monthLong(month: string): string {
  return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
}
