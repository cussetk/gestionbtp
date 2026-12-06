/**
 * Reprise de l'historique d'un ancien logiciel (EBP, Batappli, Excel…) : lecture d'un export
 * (liste des documents, avec ou sans le détail des lignes), regroupement par document, et
 * propositions pour le parc et les contrats d'entretien.
 *
 * Fonctions pures, utilisées dans le navigateur (aperçu) et sur le serveur (brouillon).
 * Rien n'est créé ici : le serveur prépare un brouillon que l'utilisateur relit et valide.
 */
import { addMonths, type EquipmentKind } from "./fluids";
import { normalizeSearch } from "./text";

export const MAX_HISTORY_DOCS = 3000;
export const MAX_HISTORY_LINES = 20000;

export type HistType = "devis" | "facture" | "avoir";
export type QuoteState = "en_attente" | "accepte" | "refuse" | "facture";

export type HistLine = {
  designation: string;
  quantityX1000: number;
  unit: string;
  unitPriceCents: number;
  totalHtCents: number;
  /** Taux lu dans le fichier (points de base), sinon celui du document. */
  taxRateBp: number | null;
};

export type HistClient = {
  ref: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  postalCode: string | null;
  city: string | null;
};

export type HistDoc = {
  key: string;
  type: HistType;
  number: string;
  issueDate: string;
  dueDate: string | null;
  validUntil: string | null;
  subject: string | null;
  client: HistClient;
  totalHtCents: number;
  totalTaxCents: number;
  totalTtcCents: number;
  /** Factures : part déjà réglée dans l'ancien logiciel. */
  paidCents: number;
  /** Le fichier ne disait rien du règlement : réglée par défaut (évite de relancer de vieilles factures). */
  paidAssumed: boolean;
  quoteState: QuoteState | null;
  /** Devis ancien sans réponse, classé perdu à l'import (option). */
  autoClosed: boolean;
  lines: HistLine[];
  /** N° de la première ligne du fichier (relecture). */
  sourceLine: number;
  warnings: string[];
};

export type SkippedRow = { line: number; reason: string };

// ─── Colonnes ──────────────────────────────────────────────────────────────

export type HistField =
  | "type"
  | "number"
  | "date"
  | "dueDate"
  | "clientRef"
  | "clientName"
  | "address"
  | "postalCode"
  | "city"
  | "email"
  | "phone"
  | "subject"
  | "totalHt"
  | "totalTva"
  | "totalTtc"
  | "remaining"
  | "paid"
  | "state"
  | "lineDesignation"
  | "lineQty"
  | "lineUnit"
  | "linePrice"
  | "lineTotal"
  | "lineVat";

export type HistFieldDef = { key: HistField; label: string; group: "document" | "client" | "montants" | "lignes"; required?: boolean; hint?: string };

export const HIST_FIELDS: HistFieldDef[] = [
  { key: "number", label: "N° du document", group: "document", required: true },
  { key: "date", label: "Date", group: "document", required: true },
  { key: "type", label: "Type (devis, facture, avoir)", group: "document", hint: "Sinon : déduit du numéro, ou le type choisi plus haut" },
  { key: "subject", label: "Objet / chantier", group: "document" },
  { key: "dueDate", label: "Échéance", group: "document" },
  { key: "state", label: "État (réglée, acceptée…)", group: "document" },
  { key: "clientName", label: "Nom du client", group: "client", required: true },
  { key: "clientRef", label: "Code client", group: "client", hint: "Le plus sûr pour ne pas créer de doublons" },
  { key: "address", label: "Adresse", group: "client" },
  { key: "postalCode", label: "Code postal", group: "client" },
  { key: "city", label: "Ville", group: "client" },
  { key: "phone", label: "Téléphone", group: "client" },
  { key: "email", label: "E-mail", group: "client" },
  { key: "totalHt", label: "Total HT", group: "montants" },
  { key: "totalTva", label: "Total TVA", group: "montants" },
  { key: "totalTtc", label: "Total TTC", group: "montants" },
  { key: "remaining", label: "Reste à payer", group: "montants" },
  { key: "paid", label: "Montant réglé", group: "montants" },
  { key: "lineDesignation", label: "Désignation de la ligne", group: "lignes", hint: "Export avec le détail des lignes : retrouve les climatiseurs posés" },
  { key: "lineQty", label: "Quantité", group: "lignes" },
  { key: "lineUnit", label: "Unité", group: "lignes" },
  { key: "linePrice", label: "Prix unitaire HT", group: "lignes" },
  { key: "lineTotal", label: "Montant HT de la ligne", group: "lignes" },
  { key: "lineVat", label: "Taux de TVA", group: "lignes" },
];

export type HistMapping = Partial<Record<HistField, number>>;

/** Intitulé de colonne simplifié : minuscules, sans accents ni ponctuation. */
export function normHeader(cell: unknown): string {
  return normalizeSearch(String(cell ?? ""))
    .replace(/[°º]/g, "")
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();
}

/** Reconnaît l'information d'une colonne d'après son intitulé (l'ordre des tests compte). */
export function histFieldFor(header: unknown): HistField | null {
  const h = normHeader(header);
  if (!h) return null;
  if (/mail|courriel/.test(h)) return "email";
  if (/\b(tel|telephone|phone|portable|mobile|gsm)\b/.test(h)) return "phone";
  if (/code postal|^cp$/.test(h)) return "postalCode";
  if (/^(ville|commune|localite)\b/.test(h)) return "city";
  if (/echeance/.test(h)) return "dueDate";
  if (/^(code|ref|reference|n|no|num|numero) ?(du |de )?(client|tiers)\b|^client code|^code tiers|^tiers$/.test(h)) return "clientRef";
  if (/^(etat|statut|status|situation)\b/.test(h)) return "state";
  if (/taux( de)? tva|^tva ?%|^% ?tva|code tva/.test(h)) return "lineVat";
  if (/(montant|total|net).*ligne|ligne.*(montant|total)/.test(h)) return "lineTotal";
  if (/\b(reste|restant|solde)\b|montant du$|^du$/.test(h)) return "remaining";
  if (/\b(regle|reglee|reglement|paye|payee|encaisse|acquitte)\b/.test(h)) return "paid";
  if (/ttc|net a payer|^total$|^montant total$/.test(h)) return "totalTtc";
  if (/^(total |montant )?(de la )?tva$|^montant tva|^total tva/.test(h)) return "totalTva";
  if (/^(total|montant|net)( total)? ht\b|^ht$|^total ht|^net ht/.test(h)) return "totalHt";
  if (/^type\b|^nature( de la piece)?$/.test(h)) return "type";
  if (/client|tiers|siret|tva intra|serie/.test(h) && /^(n|no|num|numero)\b/.test(h)) return null;
  if (/^(n|no|num|numero)( de| du)?( (piece|document|doc|facture|devis|avoir))?$|^n (piece|document|facture|devis)|^piece$|^document$|^ref(erence)? piece/.test(h)) return "number";
  if (/^date( (de |d )?(la |l )?(piece|document|facture|devis|emission|creation|saisie))?$/.test(h)) return "date";
  if (/^(nom|raison sociale|client|nom (du )?client|nom tiers|intitule( du)? client|destinataire|societe)$|^raison sociale|^nom client/.test(h)) return "clientName";
  if (/^adresse/.test(h)) return "address";
  if (/^objet|^libelle( (du )?(document|piece))?$|^reference (chantier|affaire)|^chantier|^affaire|^intitule$/.test(h)) return "subject";
  if (/designation|^article|^description|^libelle article|^produit/.test(h)) return "lineDesignation";
  if (/^(qte|quantite|qty)\b/.test(h)) return "lineQty";
  if (/^(unite|u)$/.test(h)) return "lineUnit";
  if (/^(p ?u|prix unitaire|pu ht|prix ht|prix de vente|pv ht)/.test(h)) return "linePrice";
  if (/^montant$/.test(h)) return "totalTtc";
  return null;
}

/** Trouve la ligne d'en-tête parmi les 20 premières (celle qui nomme le plus de colonnes connues). */
export function detectHistHeaderRow(rows: unknown[][]): number {
  let best = 0;
  let bestScore = 1;
  rows.slice(0, 20).forEach((row, i) => {
    const fields = new Set(row.map(histFieldFor).filter(Boolean));
    if (fields.size > bestScore) {
      best = i;
      bestScore = fields.size;
    }
  });
  return best;
}

export function guessHistMapping(header: unknown[]): HistMapping {
  const mapping: HistMapping = {};
  header.forEach((cell, i) => {
    const f = histFieldFor(cell);
    if (f && mapping[f] === undefined) mapping[f] = i;
  });
  // « Montant HT » seul et « Total HT » ailleurs : le montant est celui de la ligne.
  const montantHt = header.findIndex((c) => /^montant ht$/.test(normHeader(c)));
  const totalHt = header.findIndex((c) => /^total ht/.test(normHeader(c)));
  if (montantHt > -1 && totalHt > -1 && montantHt !== totalHt) {
    mapping.totalHt = totalHt;
    if (mapping.lineTotal === undefined) mapping.lineTotal = montantHt;
  }
  return mapping;
}

// ─── Valeurs ───────────────────────────────────────────────────────────────

/** Montant signé en centimes : « 1 234,56 € », « -12,5 », « (300,00) », 1234.5. */
export function parseSignedCents(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) && Math.abs(raw) <= 100_000_000 ? Math.round(raw * 100) : null;
  let v = String(raw).replace(/[\s  €]|EUR|HT|TTC/gi, "");
  if (!v) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(v)) {
    sign = -1;
    v = v.slice(1, -1);
  }
  if (v.startsWith("-")) {
    sign = -sign;
    v = v.slice(1);
  } else if (v.endsWith("-")) {
    sign = -sign;
    v = v.slice(0, -1);
  }
  const lastComma = v.lastIndexOf(",");
  const lastDot = v.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) v = lastComma > lastDot ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  else if (lastComma > -1) v = v.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n > 100_000_000) return null;
  return sign * Math.round(n * 100);
}

/** Quantité ×1000 (« 2,5 » → 2500). */
export function parseQtyX1000(raw: unknown): number | null {
  const c = parseSignedCents(raw);
  return c === null ? null : c * 10;
}

/** Taux de TVA en points de base : « 8,5 », « 8.5 % », « 20,00 », 0.085. */
export function parseRateBp(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  let n: number;
  if (typeof raw === "number") n = raw > 0 && raw < 1 ? raw * 100 : raw;
  else {
    const s = String(raw).replace(/[%\s]/g, "").replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    n = Number(s);
  }
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100);
}

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

/** Date au format AAAA-MM-JJ : « 15/03/2025 », « 15-03-25 », « 2025-03-15 », date Excel. */
export function parseHistDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    // read-excel-file renvoie minuit UTC : on garde le jour calendaire.
    return iso(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }
  if (typeof raw === "number") {
    if (raw < 20000 || raw > 80000) return null; // n° de série Excel (jours depuis 1899-12-30)
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86_400_000);
    return dt.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  return null;
}

function text(raw: unknown, max = 300): string | null {
  if (raw === null || raw === undefined) return null;
  const s = (raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw)).replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

// ─── Type et états ─────────────────────────────────────────────────────────

/** Type d'après la colonne « Type », sinon d'après le préfixe du numéro. « acompte » : ignoré par défaut. */
export function typeFrom(typeCell: string | null, number: string): HistType | "acompte" | null {
  const t = normalizeSearch(typeCell ?? "");
  if (t) {
    if (/acompte/.test(t)) return "acompte";
    if (/avoir|credit/.test(t)) return "avoir";
    if (/devis|proposition|estimat|offre/.test(t)) return "devis";
    if (/factur/.test(t)) return "facture";
  }
  const n = number.toUpperCase().replace(/\s/g, "");
  if (/^AV/.test(n)) return "avoir";
  if (/^AC/.test(n)) return "acompte";
  if (/^(DE|DV|DEV|D\d)/.test(n)) return "devis";
  if (/^(FA|FC|FAC|F\d)/.test(n)) return "facture";
  return null;
}

export function quoteStateFrom(cell: string | null): QuoteState | null {
  const t = normalizeSearch(cell ?? "");
  if (!t) return null;
  if (/factur|transf|termin|livr|clotur|solde/.test(t)) return "facture";
  if (/refus|perdu|annul|abandon|sans suite|rejet/.test(t)) return "refuse";
  if (/accept|sign|valid|command|bon pour accord|gagn/.test(t)) return "accepte";
  return "en_attente";
}

/** Facture : réglée (true), non réglée (false) ou inconnu (null) d'après l'état. */
export function paidFromState(cell: string | null): { paid: boolean | null; partial: boolean } {
  const t = normalizeSearch(cell ?? "");
  if (!t) return { paid: null, partial: false };
  if (/partiel/.test(t)) return { paid: false, partial: true };
  if (/non (regle|paye|solde)|impaye|a regler|en attente|en retard|relance|litige|contentieux|ouvert/.test(t)) return { paid: false, partial: false };
  if (/solde|regle|paye|encaisse|acquitte|lettre|termine|clotur/.test(t)) return { paid: true, partial: false };
  return { paid: null, partial: false };
}

// ─── Lecture du tableau ────────────────────────────────────────────────────

export type HistReadOptions = {
  /** Type si ni la colonne « Type » ni le numéro ne le disent. */
  defaultType: HistType;
  today: string;
  quoteValidityDays: number;
  paymentTermsDays: number;
  /** Taux de TVA par défaut (si le fichier ne donne qu'un total HT ou TTC). */
  defaultRateBp: number;
  /** Factures sans information de règlement : considérées réglées (par défaut). */
  unknownPaidAsPaid: boolean;
  /** Devis sans réponse et expirés : classés perdus (par défaut). */
  closeOldQuotes: boolean;
};

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type Group = { type: HistType | "acompte" | null; number: string; first: number; rows: unknown[][] };

/**
 * Regroupe les lignes du fichier par document (même numéro) et calcule chaque document.
 * Un export « liste des factures » donne une ligne par document ; un export avec le détail
 * donne plusieurs lignes par document (une par article), totaux répétés ou absents.
 */
export function readHistory(
  rows: unknown[][],
  headerIndex: number,
  mapping: HistMapping,
  opts: HistReadOptions,
): { docs: HistDoc[]; skipped: SkippedRow[]; deposits: number } {
  const cell = (row: unknown[], f: HistField): unknown => {
    const i = mapping[f];
    return i === undefined || i < 0 ? null : row[i];
  };
  const str = (row: unknown[], f: HistField, max?: number) => text(cell(row, f), max);
  const skipped: SkippedRow[] = [];
  const groups = new Map<string, Group>();
  let deposits = 0;

  rows.forEach((row, idx) => {
    if (idx <= headerIndex) return;
    if (!row.some((c) => c !== null && c !== undefined && String(c).trim() !== "")) return;
    const number = str(row, "number", 60);
    if (!number) {
      // Ligne de détail sans numéro répété : rattachée au document précédent.
      const last = [...groups.values()].at(-1);
      if (last && mapping.lineDesignation !== undefined && str(row, "lineDesignation")) last.rows.push(row);
      else skipped.push({ line: idx + 1, reason: "Numéro de document manquant" });
      return;
    }
    if (/^(total|sous[- ]total)/i.test(number)) return;
    const type = typeFrom(str(row, "type"), number);
    const key = `${type ?? "?"}|${number}`;
    const g = groups.get(key);
    if (g) g.rows.push(row);
    else groups.set(key, { type, number, first: idx + 1, rows: [row] });
  });

  const docs: HistDoc[] = [];
  for (const g of groups.values()) {
    if (g.type === "acompte") {
      deposits++;
      skipped.push({ line: g.first, reason: `Facture d'acompte ${g.number} : non reprise (déjà comprise dans la facture finale)` });
      continue;
    }
    const head = g.rows[0];
    const warnings: string[] = [];
    let type: HistType = g.type ?? opts.defaultType;
    const issueDate = parseHistDate(cell(head, "date"));
    if (!issueDate) {
      skipped.push({ line: g.first, reason: `${g.number} : date illisible ou absente` });
      continue;
    }
    const clientName = str(head, "clientName", 200) ?? str(head, "clientRef", 80);
    if (!clientName) {
      skipped.push({ line: g.first, reason: `${g.number} : client absent` });
      continue;
    }

    // Lignes
    const lines: HistLine[] = [];
    if (mapping.lineDesignation !== undefined) {
      for (const r of g.rows) {
        const designation = str(r, "lineDesignation", 500);
        if (!designation) continue;
        const qty = parseQtyX1000(cell(r, "lineQty")) ?? 1000;
        const price = parseSignedCents(cell(r, "linePrice"));
        let total = parseSignedCents(cell(r, "lineTotal"));
        if (total === null && price !== null) total = Math.round((price * qty) / 1000);
        if (total === null) {
          // Ligne de texte (commentaire, titre) : gardée pour la détection, sans montant.
          lines.push({ designation, quantityX1000: 0, unit: "u", unitPriceCents: 0, totalHtCents: 0, taxRateBp: null });
          continue;
        }
        const unitPrice = price ?? (qty !== 0 ? Math.round((total * 1000) / qty) : total);
        lines.push({
          designation,
          quantityX1000: qty,
          unit: (str(r, "lineUnit", 20) ?? "u").toLowerCase(),
          unitPriceCents: unitPrice,
          totalHtCents: total,
          taxRateBp: parseRateBp(cell(r, "lineVat")),
        });
      }
    }

    // Totaux : ceux du fichier, sinon calculés depuis les lignes.
    let ht = parseSignedCents(cell(head, "totalHt"));
    const tva = parseSignedCents(cell(head, "totalTva"));
    let ttc = parseSignedCents(cell(head, "totalTtc"));
    const priced = lines.filter((l) => l.quantityX1000 !== 0 || l.totalHtCents !== 0);
    const linesHt = priced.reduce((s, l) => s + l.totalHtCents, 0);
    const linesTva = priced.reduce((s, l) => s + Math.round((l.totalHtCents * (l.taxRateBp ?? opts.defaultRateBp)) / 10000), 0);
    if (ht === null && ttc !== null && tva !== null) ht = ttc - tva;
    if (ttc === null && ht !== null && tva !== null) ttc = ht + tva;
    if (ht === null && ttc === null) {
      if (!priced.length) {
        skipped.push({ line: g.first, reason: `${g.number} : montant absent` });
        continue;
      }
      ht = linesHt;
      ttc = linesHt + linesTva;
    } else if (ht === null && ttc !== null) {
      ht = priced.length && linesHt !== 0 ? Math.round((ttc * linesHt) / (linesHt + linesTva)) : Math.round((ttc * 10000) / (10000 + opts.defaultRateBp));
      if (!priced.length) warnings.push("Total HT absent : calculé avec le taux de TVA par défaut");
    } else if (ttc === null && ht !== null) {
      ttc = priced.length && linesHt !== 0 ? Math.round((ht * (linesHt + linesTva)) / linesHt) : ht + Math.round((ht * opts.defaultRateBp) / 10000);
      if (!priced.length) warnings.push("Total TTC absent : calculé avec le taux de TVA par défaut");
    }
    let htC = ht as number;
    let ttcC = ttc as number;
    if (type === "facture" && ttcC < 0) {
      type = "avoir";
      warnings.push("Montant négatif : repris comme avoir");
    }
    // Les avoirs sont enregistrés en montants positifs (comme ceux émis ici).
    if (type === "avoir" || (htC < 0 && ttcC < 0)) {
      htC = Math.abs(htC);
      ttcC = Math.abs(ttcC);
      for (const l of lines) {
        l.totalHtCents = Math.abs(l.totalHtCents);
        l.unitPriceCents = Math.abs(l.unitPriceCents);
        l.quantityX1000 = Math.abs(l.quantityX1000);
      }
    }
    if (ttcC <= 0) {
      skipped.push({ line: g.first, reason: `${g.number} : montant nul` });
      continue;
    }
    const taxC = ttcC - htC;
    if (taxC < 0) warnings.push("Total TTC inférieur au total HT : vérifiez les colonnes");
    if (priced.length && Math.abs(Math.abs(linesHt) - htC) > 100) {
      warnings.push(`Lignes (${(Math.abs(linesHt) / 100).toFixed(2).replace(".", ",")} € HT) différentes du total : remise globale ou lignes manquantes`);
    }

    // Dates par défaut
    const dueDate = type === "facture" ? (parseHistDate(cell(head, "dueDate")) ?? addDaysIso(issueDate, opts.paymentTermsDays)) : null;
    const validUntil = type === "devis" ? addDaysIso(issueDate, opts.quoteValidityDays) : null;

    // Règlement (factures)
    let paidCents = 0;
    let paidAssumed = false;
    const stateCell = str(head, "state", 80);
    if (type === "facture") {
      const remaining = parseSignedCents(cell(head, "remaining"));
      const paid = parseSignedCents(cell(head, "paid"));
      const fromState = paidFromState(stateCell);
      if (remaining !== null) paidCents = ttcC - Math.min(Math.max(remaining, 0), ttcC);
      else if (paid !== null) paidCents = Math.min(Math.max(paid, 0), ttcC);
      else if (fromState.paid === true) paidCents = ttcC;
      else if (fromState.paid === false) {
        paidCents = 0;
        if (fromState.partial) warnings.push("Réglée en partie : indiquez le montant restant dans le fichier, sinon elle est reprise comme non réglée");
      } else if (opts.unknownPaidAsPaid) {
        paidCents = ttcC;
        paidAssumed = true;
      }
    }

    // Devis
    let quoteState: QuoteState | null = null;
    let autoClosed = false;
    if (type === "devis") {
      quoteState = quoteStateFrom(stateCell) ?? "en_attente";
      if (quoteState === "en_attente" && opts.closeOldQuotes && validUntil! < opts.today) {
        quoteState = "refuse";
        autoClosed = true;
      }
    }

    const phone = str(head, "phone", 40);
    docs.push({
      key: `d${docs.length}`,
      type,
      number: g.number,
      issueDate,
      dueDate,
      validUntil,
      subject: str(head, "subject", 200),
      client: {
        ref: str(head, "clientRef", 60),
        name: clientName,
        email: str(head, "email", 200)?.toLowerCase() ?? null,
        phone: phone ? phone.replace(/[^\d+]/g, "") || null : null,
        addressLine1: str(head, "address", 200),
        postalCode: str(head, "postalCode", 10),
        city: str(head, "city", 100),
      },
      totalHtCents: htC,
      totalTaxCents: taxC,
      totalTtcCents: ttcC,
      paidCents,
      paidAssumed,
      quoteState,
      autoClosed,
      lines,
      sourceLine: g.first,
      warnings,
    });
  }
  return { docs, skipped, deposits };
}

// ─── Clients ───────────────────────────────────────────────────────────────

const COMPANY_RX =
  /\b(sarl|sas|sasu|eurl|sa|sci|snc|scp|selarl|ets|etablissements?|societe|ste|entreprise|groupe?|holding|mairie|commune|ville de|syndic|copro|copropriete|residence|hotel|restaurant|pharmacie|cabinet|clinique|ehpad|association|lycee|college|ecole|banque|garage|boulangerie|magasin|boutique|conseil|chu|centre|agence|office|bureau|cgss|caf|cpam|epic|sem|spl|gie)\b/;
const CIVILITY_RX = /^(m\.?\s*et\s*mme\.?|mr\.?\s*et\s*mme\.?|monsieur et madame|m\.|mr\.?|mme\.?|mlle\.?|monsieur|madame|mademoiselle|dr\.?|me\.?)\s+/i;

export type ClientIdentity = { type: "particulier" | "professionnel"; companyName: string | null; firstName: string | null; lastName: string | null };

/** « M. DURAND Marie » → particulier DURAND / Marie ; « SARL Clim Services » → professionnel. */
export function splitClientName(name: string): ClientIdentity {
  const clean = name.replace(/\s+/g, " ").trim();
  if (COMPANY_RX.test(normalizeSearch(clean))) return { type: "professionnel", companyName: clean, firstName: null, lastName: null };
  const person = clean.replace(CIVILITY_RX, "").trim() || clean;
  const tokens = person.split(" ");
  const upper = tokens.filter((t) => t.length > 1 && t === t.toUpperCase() && /[A-ZÀ-Ý]/.test(t));
  if (tokens.length > 1 && upper.length > 0 && upper.length < tokens.length) {
    return { type: "particulier", companyName: null, lastName: upper.join(" "), firstName: tokens.filter((t) => !upper.includes(t)).join(" ") };
  }
  return { type: "particulier", companyName: null, lastName: person, firstName: null };
}

/** Clé de rapprochement par nom : sans civilité, sans accents, mots triés (« Marie DURAND » = « DURAND Marie »). */
export function nameKey(name: string | null | undefined): string {
  const n = normalizeSearch((name ?? "").replace(CIVILITY_RX, ""))
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return n.split(" ").filter(Boolean).sort().join(" ");
}

/** 9 derniers chiffres du téléphone (0690…, +590 690… et 690… se rejoignent). */
export function phoneKey(phone: string | null | undefined): string {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}

/** Clé d'un client dans le fichier : son code s'il existe, sinon son nom. */
export function fileClientKey(c: HistClient): string {
  return c.ref ? `ref:${normalizeSearch(c.ref)}` : `nom:${nameKey(c.name)}`;
}

// ─── Parc : climatiseurs posés ─────────────────────────────────────────────

/** Lignes de service ou d'accessoire (le début de la désignation suffit : « Liaison frigorifique… », « Entretien du split… »). */
const SERVICE_START_RX =
  /^(entretien|maintenance|nettoyage|depannage|reparation|diagnostic|recharge|depose|demontage|main d|mo |deplacement|controle|visite|location|remplacement|forfait (entretien|deplacement|depannage)|liaison|support|goulotte|pompe de relevage|relevage|telecommande|filtre|cable|disjoncteur|raccord|tuyau|kit|accessoire|garantie|extension de garantie|mise en service|carte|sonde|capteur|compresseur|ventilateur|condensat|evacuation)/;
const EXCLUDE_RX = /(remise|acompte|avoir|escompte)/;

const KIND_RULES: [EquipmentKind, RegExp][] = [
  ["pac_air_eau", /pompe a chaleur air[ /-]?eau|\bpac\b.*\b(eau|chauffage|hydro)|air[ /-]eau/],
  ["chauffe_eau_thermo", /chauffe[ -]?eau thermo|ballon thermo|\bcet\b/],
  ["vrv", /\b(vrv|vrf|drv)\b/],
  ["gainable", /gainable/],
  ["cassette", /cassette/],
  ["console", /\bconsole\b/],
  ["froid_commercial", /chambre froide|groupe froid|vitrine refrig|meuble (frigo|refrig)/],
  ["split_mural", /\bsplit|mural|climatiseur|climatisation reversible|\bclim\b.*(btu|kw)|\bpac\b|pompe a chaleur/],
  ["groupe_exterieur", /groupe exterieur|unite exterieure/],
];

const BRANDS = [
  "Daikin", "Mitsubishi Electric", "Mitsubishi", "Atlantic", "Toshiba", "Panasonic", "LG", "Samsung", "Fujitsu", "Hitachi", "Gree", "Midea",
  "Carrier", "Airwell", "Hisense", "Haier", "Sharp", "Hyundai", "Thermor", "Viessmann", "Saunier Duval", "De Dietrich", "Trane", "York", "Lennox",
  "Tosot", "Bosch", "General", "Westinghouse", "Aux", "TCL", "Kaysun", "Sinclair", "Chigo", "Olimpia Splendid", "Ariston", "Riello", "Chaffoteaux",
];

export function brandIn(designation: string): string | null {
  const n = ` ${normalizeSearch(designation).replace(/[^a-z0-9]+/g, " ")} `;
  for (const b of BRANDS) if (n.includes(` ${normalizeSearch(b)} `)) return b;
  return null;
}

/** Puissance en kW : « 12000 BTU » → « 3,5 » ; « 2,5 kW » → « 2,5 ». */
export function powerIn(designation: string): string | null {
  const n = normalizeSearch(designation);
  const btu = n.match(/(\d{1,2}[ .]?\d{3})\s*btu/);
  if (btu) {
    const kw = Number(btu[1].replace(/[ .]/g, "")) * 0.000293071;
    if (kw > 0.5 && kw < 50) return (Math.round(kw * 10) / 10).toString().replace(".", ",");
  }
  const kw = n.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*kw/);
  if (kw) return kw[1].replace(".", ",");
  return null;
}

export function equipmentKindIn(designation: string): EquipmentKind | null {
  const n = normalizeSearch(designation).replace(/[^a-z0-9]+/g, " ").trim();
  if (SERVICE_START_RX.test(n) || EXCLUDE_RX.test(n)) return null;
  for (const [kind, rx] of KIND_RULES) if (rx.test(n)) return kind;
  return null;
}

export type EquipmentProposal = {
  key: string;
  docKey: string;
  docNumber: string;
  clientKey: string;
  installedOn: string;
  designation: string;
  kind: EquipmentKind;
  brand: string | null;
  powerKw: string | null;
  quantity: number;
};

/** Appareils vendus et posés, lus dans les lignes des factures. */
export function proposeEquipments(docs: HistDoc[]): EquipmentProposal[] {
  const out: EquipmentProposal[] = [];
  for (const d of docs) {
    if (d.type !== "facture") continue;
    for (const l of d.lines) {
      if (l.totalHtCents <= 0 || l.quantityX1000 <= 0) continue;
      const kind = equipmentKindIn(l.designation);
      if (!kind) continue;
      out.push({
        key: `e${out.length}`,
        docKey: d.key,
        docNumber: d.number,
        clientKey: fileClientKey(d.client),
        installedOn: d.issueDate,
        designation: l.designation.slice(0, 200),
        kind,
        brand: brandIn(l.designation),
        powerKw: powerIn(l.designation),
        quantity: Math.min(Math.max(Math.round(l.quantityX1000 / 1000), 1), 10),
      });
    }
  }
  return out;
}

// ─── Contrats d'entretien ──────────────────────────────────────────────────

const MAINTENANCE_RX = /entretien|maintenance|contrat|visite (annuelle|d entretien|periodique)|nettoyage (des |de la |du )?(clim|split|unite|climatis)/;

export function isMaintenance(textValue: string | null | undefined): boolean {
  return MAINTENANCE_RX.test(normalizeSearch(textValue ?? "").replace(/[^a-z0-9]+/g, " "));
}

export type ContractProposal = {
  key: string;
  clientKey: string;
  title: string;
  firstVisitOn: string;
  lastVisitOn: string;
  visitEveryMonths: number;
  nextVisitOn: string;
  /** Prix HT de la dernière visite (indicatif). */
  priceCents: number;
  docNumbers: string[];
};

function monthsBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma) + (db - da) / 30;
}

/** Fréquence des visites d'après l'écart médian entre factures d'entretien (3, 4, 6, 12 ou 24 mois). */
export function visitFrequency(dates: string[]): number {
  const sorted = [...new Set(dates)].sort();
  if (sorted.length < 2) return 12;
  const gaps = sorted.slice(1).map((d, i) => monthsBetween(sorted[i], d)).filter((g) => g >= 1.5);
  if (!gaps.length) return 12;
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return [3, 4, 6, 12, 24].reduce((best, v) => (Math.abs(v - median) < Math.abs(best - median) ? v : best), 12);
}

/**
 * Un contrat proposé par client ayant des factures d'entretien dans les 3 dernières années.
 * Prochaine visite = dernière visite + fréquence (si elle est passée, la visite est à planifier).
 */
export function proposeContracts(docs: HistDoc[], today: string): ContractProposal[] {
  const since = addMonths(today, -36);
  const byClient = new Map<string, { dates: string[]; last: { date: string; ht: number }; numbers: string[] }>();
  for (const d of docs) {
    if (d.type !== "facture" || d.issueDate < since) continue;
    const maintLines = d.lines.filter((l) => isMaintenance(l.designation) && !equipmentKindIn(l.designation));
    const hasEquipment = d.lines.some((l) => l.totalHtCents > 0 && equipmentKindIn(l.designation));
    const bySubject = !d.lines.length && isMaintenance(d.subject);
    if (!maintLines.length && !bySubject) continue;
    if (!maintLines.length && hasEquipment) continue;
    const ht = maintLines.length ? maintLines.reduce((s, l) => s + Math.max(l.totalHtCents, 0), 0) : d.totalHtCents;
    const k = fileClientKey(d.client);
    const g = byClient.get(k) ?? { dates: [], last: { date: "", ht: 0 }, numbers: [] };
    g.dates.push(d.issueDate);
    g.numbers.push(d.number);
    if (d.issueDate >= g.last.date) g.last = { date: d.issueDate, ht };
    byClient.set(k, g);
  }
  const out: ContractProposal[] = [];
  for (const [clientKey, g] of byClient) {
    const every = visitFrequency(g.dates);
    const sorted = [...g.dates].sort();
    out.push({
      key: `c${out.length}`,
      clientKey,
      title: "Entretien climatisation",
      firstVisitOn: sorted[0],
      lastVisitOn: g.last.date,
      visitEveryMonths: every,
      nextVisitOn: addMonths(g.last.date, every),
      priceCents: g.last.ht,
      docNumbers: g.numbers.slice(-10),
    });
  }
  return out;
}

// ─── Brouillon ─────────────────────────────────────────────────────────────

export type DraftClient = {
  key: string;
  ref: string | null;
  name: string;
  identity: ClientIdentity;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  postalCode: string | null;
  city: string | null;
  /** Client existant reconnu (code, nom, e-mail ou téléphone). */
  matchId: string | null;
  matchName: string | null;
  matchedBy: "code" | "nom" | "email" | "telephone" | null;
  docCount: number;
};

export type DraftDoc = HistDoc & {
  clientKey: string;
  /** Déjà présent (même type et même numéro) : ignoré. */
  duplicate: boolean;
};

export type DraftContract = ContractProposal & {
  /** Contrat actif existant chez ce client : sa dernière visite est mise à jour si plus récente. */
  existingId: string | null;
};

export type HistoryDraft = {
  source: string;
  docs: DraftDoc[];
  clients: DraftClient[];
  equipments: EquipmentProposal[];
  contracts: DraftContract[];
  skipped: SkippedRow[];
};

export type HistorySummary = {
  documents: number;
  factures: number;
  devis: number;
  avoirs: number;
  clientsCreated: number;
  clientsMatched: number;
  equipments: number;
  contractsCreated: number;
  contractsUpdated: number;
  ignored: number;
};

export const SOURCES = ["EBP", "Batappli", "Obat", "Tolteck", "Sage", "Excel", "Autre logiciel"] as const;
