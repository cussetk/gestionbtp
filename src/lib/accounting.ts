/**
 * Pré-comptabilité (lot J) : écritures des journaux de ventes, d'achats, de banque et de caisse,
 * lettrage des règlements et fichier au format FEC (article A. 47 A-1 du LPF).
 *
 * Calcul pur, sans base : testé à part. Les montants sont en centimes.
 * Ce n'est pas la comptabilité complète de l'entreprise (paie, immobilisations, OD restent chez
 * le comptable) : le fichier sert à importer ces journaux dans son logiciel.
 */
import { PURCHASE_CATEGORIES } from "./constants";

export type PurchaseCategory = keyof typeof PURCHASE_CATEGORIES;
export type JournalKey = "sales" | "purchases" | "bank" | "cash";

export type AccountingSettings = {
  /** Mois de début de l'exercice (1 = janvier). */
  fiscalYearStartMonth: number;
  accounts: {
    clients: string;
    suppliers: string;
    bank: string;
    cash: string;
    salesGoods: string;
    salesServices: string;
    advances: string;
    /** Remises globales accordées (options de fin de document). */
    discounts: string;
    /** Prorata et autres déductions du net à payer, retenues par le client. */
    deductions: string;
    vatCollected: string;
    vatDeductible: string;
    purchases: Record<PurchaseCategory, string>;
  };
  /** Compte de TVA collectée par taux (clé : taux en points de base, ex. « 850 »). */
  vatByRate: Record<string, string>;
  journals: Record<JournalKey, { code: string; label: string }>;
};

export const DEFAULT_ACCOUNTING: AccountingSettings = {
  fiscalYearStartMonth: 1,
  accounts: {
    clients: "411000",
    suppliers: "401000",
    bank: "512000",
    cash: "530000",
    salesGoods: "707000",
    salesServices: "706000",
    advances: "419100",
    discounts: "709000",
    deductions: "628800",
    vatCollected: "445710",
    vatDeductible: "445660",
    purchases: {
      materiel: "607000",
      sous_traitance: "604000",
      outillage: "606300",
      vehicule: "606100",
      frais_generaux: "606400",
      autre: "471000",
    },
  },
  vatByRate: {},
  journals: {
    sales: { code: "VT", label: "Journal des ventes" },
    purchases: { code: "HA", label: "Journal des achats" },
    bank: { code: "BQ", label: "Banque" },
    cash: { code: "CA", label: "Caisse" },
  },
};

export const ACCOUNT_LABELS: Record<Exclude<keyof AccountingSettings["accounts"], "purchases">, string> = {
  clients: "Clients",
  suppliers: "Fournisseurs",
  bank: "Banque",
  cash: "Caisse",
  salesGoods: "Ventes de marchandises",
  salesServices: "Prestations de services",
  advances: "Clients, avances et acomptes reçus",
  discounts: "Rabais, remises et ristournes accordés",
  deductions: "Retenues sur factures (prorata, autres)",
  vatCollected: "TVA collectée",
  vatDeductible: "TVA déductible sur biens et services",
};

export const PURCHASE_ACCOUNT_LABELS: Record<PurchaseCategory, string> = {
  materiel: "Achats de marchandises",
  sous_traitance: "Sous-traitance",
  outillage: "Petit équipement et outillage",
  vehicule: "Carburant et entretien des véhicules",
  frais_generaux: "Fournitures et frais généraux",
  autre: "Compte d'attente",
};

/** Paramètres enregistrés (partiels) complétés par les valeurs par défaut. */
export function accountingSettings(raw: unknown): AccountingSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<AccountingSettings>;
  const accounts = { ...DEFAULT_ACCOUNTING.accounts, ...(r.accounts ?? {}) };
  accounts.purchases = { ...DEFAULT_ACCOUNTING.accounts.purchases, ...(r.accounts?.purchases ?? {}) };
  const journals = { ...DEFAULT_ACCOUNTING.journals };
  for (const k of Object.keys(journals) as JournalKey[]) journals[k] = { ...journals[k], ...(r.journals?.[k] ?? {}) };
  const start = Number(r.fiscalYearStartMonth);
  return {
    fiscalYearStartMonth: Number.isInteger(start) && start >= 1 && start <= 12 ? start : 1,
    accounts,
    vatByRate: { ...(r.vatByRate ?? {}) },
    journals,
  };
}

/** Bornes de l'exercice qui contient une date (début inclus, fin incluse). */
export function fiscalYear(startMonth: number, anyDate: string): { from: string; to: string } {
  const y = Number(anyDate.slice(0, 4));
  const m = Number(anyDate.slice(5, 7));
  const startYear = m >= startMonth ? y : y - 1;
  const from = `${startYear}-${String(startMonth).padStart(2, "0")}-01`;
  const end = new Date(Date.UTC(startYear + 1, startMonth - 1, 0));
  return { from, to: end.toISOString().slice(0, 10) };
}

// ─── Écritures ────────────────────────────────────────────────────────────

export type EntryLine = {
  account: string;
  accountLabel: string;
  auxNum: string | null;
  auxLabel: string | null;
  debit: number;
  credit: number;
  /** Lignes à lettrer ensemble (même clé : facture et ses règlements). */
  letterKey?: string;
  letter?: string;
  letterDate?: string;
};

export type Entry = {
  journal: JournalKey;
  date: string;
  piece: string;
  pieceDate: string;
  label: string;
  validDate: string;
  lines: EntryLine[];
};

export type SalesDoc = {
  id: string;
  type: "facture" | "acompte" | "avoir";
  number: string;
  issueDate: string;
  validDate: string;
  sourceId: string | null;
  totalHtCents: number;
  totalTaxCents: number;
  totalTtcCents: number;
  /** Prorata et autres déductions retenues par le client (TTC), soldées à l'émission. */
  deductionCents?: number;
  client: { code: string; name: string };
  lines: { kind: "article" | "section" | "deduction" | "remise"; itemKind: string | null; totalHtCents: number; taxRateBp: number }[];
};

const clean = (s: string) => s.replace(/[\t\r\n|]+/g, " ").trim().slice(0, 200);

function vatAccount(s: AccountingSettings, rateBp: number) {
  return s.vatByRate[String(rateBp)] || s.accounts.vatCollected;
}

function rateLabel(bp: number) {
  return `${(bp / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
}

/** Facture, acompte ou avoir émis → écriture du journal des ventes (équilibrée). */
export function salesEntry(d: SalesDoc, s: AccountingSettings): Entry {
  // Montants signés « au crédit » (positif) ; un avoir est inversé à la fin.
  const credit = new Map<string, { label: string; cents: number }>();
  const add = (account: string, label: string, cents: number) => {
    const cur = credit.get(account) ?? { label, cents: 0 };
    cur.cents += cents;
    credit.set(account, cur);
  };
  const bases = new Map<number, number>();
  let ht = 0;
  for (const l of d.lines) {
    if (l.kind === "section") continue;
    ht += l.totalHtCents;
    bases.set(l.taxRateBp, (bases.get(l.taxRateBp) ?? 0) + l.totalHtCents);
    if (d.type === "acompte" || l.kind === "deduction") add(s.accounts.advances, ACCOUNT_LABELS.advances, l.totalHtCents);
    else if (l.kind === "remise") add(s.accounts.discounts, ACCOUNT_LABELS.discounts, l.totalHtCents);
    else if (l.itemKind === "produit") add(s.accounts.salesGoods, ACCOUNT_LABELS.salesGoods, l.totalHtCents);
    else add(s.accounts.salesServices, ACCOUNT_LABELS.salesServices, l.totalHtCents);
  }
  // Arrondis : on se cale sur les totaux du document (ceux imprimés sur la facture).
  if (ht !== d.totalHtCents && credit.size) {
    const biggest = [...credit.values()].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))[0];
    biggest.cents += d.totalHtCents - ht;
  }
  const vatLines = [...bases.entries()]
    .filter(([bp]) => bp > 0)
    .map(([bp, base]) => ({ bp, cents: Math.round((base * bp) / 10000) }))
    .filter((v) => v.cents !== 0);
  const vatSum = vatLines.reduce((t, v) => t + v.cents, 0);
  if (vatLines.length && vatSum !== d.totalTaxCents) vatLines[0].cents += d.totalTaxCents - vatSum;
  else if (!vatLines.length && d.totalTaxCents !== 0) vatLines.push({ bp: 0, cents: d.totalTaxCents });
  for (const v of vatLines) add(vatAccount(s, v.bp), v.bp ? `${ACCOUNT_LABELS.vatCollected} ${rateLabel(v.bp)}` : ACCOUNT_LABELS.vatCollected, v.cents);

  const sign = d.type === "avoir" ? -1 : 1;
  const label = clean(`${d.type === "avoir" ? "Avoir" : d.type === "acompte" ? "Acompte" : "Facture"} ${d.number} ${d.client.name}`);
  const lines: EntryLine[] = [];
  const ttc = sign * d.totalTtcCents;
  lines.push({
    account: s.accounts.clients,
    accountLabel: ACCOUNT_LABELS.clients,
    auxNum: d.client.code,
    auxLabel: clean(d.client.name),
    debit: Math.max(ttc, 0),
    credit: Math.max(-ttc, 0),
    letterKey: `c:${d.type === "avoir" && d.sourceId ? d.sourceId : d.id}`,
  });
  for (const [account, v] of credit) {
    const c = sign * v.cents;
    if (c === 0) continue;
    lines.push({ account, accountLabel: v.label, auxNum: null, auxLabel: null, debit: Math.max(-c, 0), credit: Math.max(c, 0) });
  }
  // Prorata et autres retenues du client : la créance client est soldée d'autant, à la date de la facture.
  const kept = d.type === "avoir" ? 0 : (d.deductionCents ?? 0);
  if (kept > 0) {
    lines.push({ account: s.accounts.deductions, accountLabel: ACCOUNT_LABELS.deductions, auxNum: null, auxLabel: null, debit: kept, credit: 0 });
    lines.push({
      account: s.accounts.clients,
      accountLabel: ACCOUNT_LABELS.clients,
      auxNum: d.client.code,
      auxLabel: clean(d.client.name),
      debit: 0,
      credit: kept,
      letterKey: `c:${d.id}`,
    });
  }
  return { journal: "sales", date: d.issueDate, piece: d.number, pieceDate: d.issueDate, label, validDate: d.validDate, lines };
}

export type PurchaseDoc = {
  id: string;
  number: string;
  invoiceDate: string;
  validDate: string;
  category: PurchaseCategory;
  totalHtCents: number;
  totalTaxCents: number;
  totalTtcCents: number;
  supplier: { code: string; name: string };
};

export function purchaseEntry(p: PurchaseDoc, s: AccountingSettings): Entry {
  const label = clean(`Facture ${p.number} ${p.supplier.name}`);
  const lines: EntryLine[] = [
    { account: s.accounts.purchases[p.category], accountLabel: PURCHASE_ACCOUNT_LABELS[p.category], auxNum: null, auxLabel: null, debit: p.totalHtCents, credit: 0 },
  ];
  if (p.totalTaxCents) lines.push({ account: s.accounts.vatDeductible, accountLabel: ACCOUNT_LABELS.vatDeductible, auxNum: null, auxLabel: null, debit: p.totalTaxCents, credit: 0 });
  lines.push({ account: s.accounts.suppliers, accountLabel: ACCOUNT_LABELS.suppliers, auxNum: p.supplier.code, auxLabel: clean(p.supplier.name), debit: 0, credit: p.totalTtcCents, letterKey: `f:${p.id}` });
  return { journal: "purchases", date: p.invoiceDate, piece: p.number, pieceDate: p.invoiceDate, label, validDate: p.validDate, lines };
}

export type ClientPayment = { id: string; documentId: string; documentNumber: string; paidOn: string; validDate: string; amountCents: number; method: string; client: { code: string; name: string } };

export function clientPaymentEntry(p: ClientPayment, s: AccountingSettings): Entry {
  const cash = p.method === "especes";
  return {
    journal: cash ? "cash" : "bank",
    date: p.paidOn,
    piece: p.documentNumber,
    pieceDate: p.paidOn,
    label: clean(`Règlement ${p.documentNumber} ${p.client.name}`),
    validDate: p.validDate,
    lines: [
      { account: cash ? s.accounts.cash : s.accounts.bank, accountLabel: cash ? ACCOUNT_LABELS.cash : ACCOUNT_LABELS.bank, auxNum: null, auxLabel: null, debit: p.amountCents, credit: 0 },
      { account: s.accounts.clients, accountLabel: ACCOUNT_LABELS.clients, auxNum: p.client.code, auxLabel: clean(p.client.name), debit: 0, credit: p.amountCents, letterKey: `c:${p.documentId}` },
    ],
  };
}

export type SupplierPayment = { id: string; number: string; paidOn: string; validDate: string; amountCents: number; method: string | null; supplier: { code: string; name: string } };

export function supplierPaymentEntry(p: SupplierPayment, s: AccountingSettings): Entry {
  const cash = p.method === "especes";
  return {
    journal: cash ? "cash" : "bank",
    date: p.paidOn,
    piece: p.number,
    pieceDate: p.paidOn,
    label: clean(`Paiement ${p.number} ${p.supplier.name}`),
    validDate: p.validDate,
    lines: [
      { account: s.accounts.suppliers, accountLabel: ACCOUNT_LABELS.suppliers, auxNum: p.supplier.code, auxLabel: clean(p.supplier.name), debit: p.amountCents, credit: 0, letterKey: `f:${p.id}` },
      { account: cash ? s.accounts.cash : s.accounts.bank, accountLabel: cash ? ACCOUNT_LABELS.cash : ACCOUNT_LABELS.bank, auxNum: null, auxLabel: null, debit: 0, credit: p.amountCents },
    ],
  };
}

/** A, B… Z, AA, AB… */
export function letterCode(n: number): string {
  let out = "";
  let k = n + 1;
  while (k > 0) {
    const r = (k - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    k = Math.floor((k - 1) / 26);
  }
  return out;
}

/**
 * Lettrage : une facture et ses règlements (et avoirs) qui se soldent à zéro reçoivent le même
 * code, propre à chaque compte auxiliaire, attribué dans l'ordre chronologique.
 */
export function applyLettering(entries: Entry[]): void {
  const groups = new Map<string, { line: EntryLine; date: string }[]>();
  for (const e of entries) for (const l of e.lines) if (l.letterKey) groups.set(l.letterKey, [...(groups.get(l.letterKey) ?? []), { line: l, date: e.date }]);
  const settled = [...groups.values()]
    .filter((g) => g.length > 1 && g.reduce((t, x) => t + x.line.debit - x.line.credit, 0) === 0)
    .map((g) => ({ g, date: g.reduce((m, x) => (x.date > m ? x.date : m), "") }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const counters = new Map<string, number>();
  for (const { g, date } of settled) {
    const aux = `${g[0].line.account}/${g[0].line.auxNum ?? ""}`;
    const n = counters.get(aux) ?? 0;
    counters.set(aux, n + 1);
    for (const x of g) {
      x.line.letter = letterCode(n);
      x.line.letterDate = date;
    }
  }
}

export function isBalanced(e: Entry): boolean {
  return e.lines.reduce((t, l) => t + l.debit - l.credit, 0) === 0;
}

// ─── Fichier FEC ──────────────────────────────────────────────────────────

export const FEC_FIELDS = [
  "JournalCode",
  "JournalLib",
  "EcritureNum",
  "EcritureDate",
  "CompteNum",
  "CompteLib",
  "CompAuxNum",
  "CompAuxLib",
  "PieceRef",
  "PieceDate",
  "EcritureLib",
  "Debit",
  "Credit",
  "EcritureLet",
  "DateLet",
  "ValidDate",
  "Montantdevise",
  "Idevise",
] as const;

const ymd = (iso: string) => iso.replaceAll("-", "");
const amount = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

const JOURNAL_ORDER: JournalKey[] = ["sales", "purchases", "bank", "cash"];

/**
 * Numérote les écritures (continu par journal, dans l'ordre chronologique) et produit le fichier :
 * première ligne = noms des champs, séparateur tabulation, dates AAAAMMJJ, montants « 1234,56 ».
 */
export function toFec(entries: Entry[], s: AccountingSettings): string {
  const rows: string[] = [FEC_FIELDS.join("\t")];
  for (const j of JOURNAL_ORDER) {
    const list = entries.filter((e) => e.journal === j).sort((a, b) => a.date.localeCompare(b.date) || a.piece.localeCompare(b.piece, "fr", { numeric: true }));
    list.forEach((e, i) => {
      const num = `${s.journals[j].code}${String(i + 1).padStart(6, "0")}`;
      for (const l of e.lines) {
        rows.push(
          [
            s.journals[j].code,
            clean(s.journals[j].label),
            num,
            ymd(e.date),
            l.account,
            clean(l.accountLabel),
            l.auxNum ?? "",
            l.auxLabel ?? "",
            clean(e.piece),
            ymd(e.pieceDate),
            e.label,
            amount(l.debit),
            amount(l.credit),
            l.letter ?? "",
            l.letterDate ? ymd(l.letterDate) : "",
            ymd(e.validDate),
            "",
            "",
          ].join("\t"),
        );
      }
    });
  }
  return rows.join("\r\n") + "\r\n";
}

/** Nom imposé : SIREN + « FEC » + date de clôture de l'exercice (AAAAMMJJ). */
export function fecFileName(siren: string | null, closingDate: string): string {
  return `${siren && /^\d{9}$/.test(siren) ? siren : "000000000"}FEC${ymd(closingDate)}.txt`;
}

/** CSV pour tableur : séparateur « ; », décimales à la virgule, BOM pour Excel. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return "";
    const t = typeof v === "number" ? amount(v) : v;
    return /[;"\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

// ─── Périodes ─────────────────────────────────────────────────────────────

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export type PeriodChoice = { key: string; from: string; to: string; label: string; kind: "mois" | "exercice" };

/** « 2026-11 » = un mois ; « E2026 » = l'exercice qui commence en 2026. Par défaut : le mois en cours. */
export function parsePeriod(key: string | undefined, startMonth: number, today: string): PeriodChoice {
  const m = key?.match(/^(\d{4})-(\d{2})$/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
    const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).toISOString().slice(0, 10);
    return { key: key!, from: `${key}-01`, to: end, label: `${MONTHS[Number(m[2]) - 1]} ${m[1]}`, kind: "mois" };
  }
  const e = key?.match(/^E(\d{4})$/);
  if (e) {
    const fy = fiscalYear(startMonth, `${e[1]}-${String(startMonth).padStart(2, "0")}-01`);
    return { key: key!, ...fy, label: exerciseLabel(fy), kind: "exercice" };
  }
  return parsePeriod(today.slice(0, 7), startMonth, today);
}

export function exerciseLabel(fy: { from: string; to: string }): string {
  return fy.from.slice(0, 4) === fy.to.slice(0, 4) ? `Exercice ${fy.from.slice(0, 4)}` : `Exercice ${fy.from.slice(0, 4)}-${fy.to.slice(2, 4)}`;
}

/** Choix proposés : les 15 derniers mois et les 3 derniers exercices. */
export function periodChoices(startMonth: number, today: string): PeriodChoice[] {
  const out: PeriodChoice[] = [];
  const [y, mo] = today.split("-").map(Number);
  for (let k = 0; k < 15; k++) {
    const d = new Date(Date.UTC(y, mo - 1 - k, 1)).toISOString().slice(0, 7);
    out.push(parsePeriod(d, startMonth, today));
  }
  const current = fiscalYear(startMonth, today);
  for (let k = 0; k < 3; k++) out.push(parsePeriod(`E${Number(current.from.slice(0, 4)) - k}`, startMonth, today));
  return out;
}
