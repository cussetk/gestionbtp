/**
 * Devis et factures : calculs et libellés (fonctions pures, navigateur et serveur).
 * Montants en centimes, quantités ×1000, taux et remises en points de base.
 */
import type { ItemKind } from "./catalog";

export type DocKind = "devis" | "facture" | "acompte" | "avoir";
export type DocStatus = "brouillon" | "finalise" | "accepte" | "refuse";

export const DOC_LABELS: Record<DocKind, { title: string; one: string; article: string }> = {
  devis: { title: "Devis", one: "devis", article: "le devis" },
  facture: { title: "Facture", one: "facture", article: "la facture" },
  acompte: { title: "Facture d'acompte", one: "facture d'acompte", article: "la facture d'acompte" },
  avoir: { title: "Avoir", one: "avoir", article: "l'avoir" },
};

export type LineInput = {
  kind: "article" | "section" | "deduction";
  quantityX1000: number;
  unitPriceCents: number;
  discountBp: number;
  taxRateBp: number;
  unitCostCents?: number | null;
};

/** Total HT d'une ligne : quantité × PU, moins la remise, arrondi au centime. */
export function lineTotal(l: Pick<LineInput, "kind" | "quantityX1000" | "unitPriceCents" | "discountBp">): number {
  if (l.kind === "section") return 0;
  return Math.round((l.quantityX1000 * l.unitPriceCents * (10000 - l.discountBp)) / 10_000_000);
}

/** Totaux : HT, TVA arrondie par taux (comme sur le document), TTC, coût d'achat. */
export function documentTotals(lines: LineInput[]) {
  const byRate = new Map<number, number>();
  let ht = 0;
  let cost = 0;
  for (const l of lines) {
    if (l.kind === "section") continue;
    const t = lineTotal(l);
    ht += t;
    byRate.set(l.taxRateBp, (byRate.get(l.taxRateBp) ?? 0) + t);
    if (l.kind === "article" && l.unitCostCents != null) cost += Math.round((l.quantityX1000 * l.unitCostCents) / 1000);
  }
  const vat = [...byRate.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rateBp, baseCents]) => ({ rateBp, baseCents, vatCents: Math.round((baseCents * rateBp) / 10000) }));
  const tax = vat.reduce((s, v) => s + v.vatCents, 0);
  return { totalHtCents: ht, vat, totalTaxCents: tax, totalTtcCents: ht + tax, totalCostCents: cost };
}

/** Nature de l'opération (mention obligatoire de la facturation électronique). */
export function operationNature(kinds: (ItemKind | null | undefined)[]): string | null {
  const known = kinds.filter((k): k is ItemKind => !!k);
  if (known.length === 0) return null;
  const goods = known.some((k) => k === "produit");
  const services = known.some((k) => k !== "produit");
  if (goods && services) return "Livraison de biens et prestation de services";
  return goods ? "Livraison de biens" : "Prestation de services";
}

// ─── Statuts affichés ─────────────────────────────────────────────────────

export type DisplayStatus =
  | "brouillon"
  | "a_signer"
  | "expire"
  | "accepte"
  | "facture"
  | "refuse"
  | "a_payer"
  | "en_retard"
  | "partiel"
  | "payee"
  | "annulee"
  | "emis";

export const STATUS_LABELS: Record<DisplayStatus, { label: string; tone: "slate" | "amber" | "sky" | "emerald" | "red" | "violet" }> = {
  brouillon: { label: "Brouillon", tone: "slate" },
  a_signer: { label: "En attente de signature", tone: "sky" },
  expire: { label: "Expiré", tone: "amber" },
  accepte: { label: "Accepté, à facturer", tone: "violet" },
  facture: { label: "Facturé", tone: "emerald" },
  refuse: { label: "Refusé", tone: "red" },
  a_payer: { label: "À payer", tone: "sky" },
  en_retard: { label: "En retard", tone: "red" },
  partiel: { label: "Partiellement payée", tone: "amber" },
  payee: { label: "Payée", tone: "emerald" },
  annulee: { label: "Annulée par avoir", tone: "slate" },
  emis: { label: "Émis", tone: "emerald" },
};

export function displayStatus(
  d: {
    type: DocKind;
    status: DocStatus;
    validUntil: string | null;
    dueDate: string | null;
    totalTtcCents: number;
    paidCents: number;
    creditedCents: number;
    invoiced?: boolean;
  },
  today: string,
): DisplayStatus {
  if (d.status === "brouillon") return "brouillon";
  if (d.type === "devis") {
    if (d.status === "refuse") return "refuse";
    if (d.status === "accepte") return d.invoiced ? "facture" : "accepte";
    return d.validUntil && d.validUntil < today ? "expire" : "a_signer";
  }
  if (d.type === "avoir") return "emis";
  const due = d.totalTtcCents - d.creditedCents;
  if (d.creditedCents > 0 && d.creditedCents >= d.totalTtcCents) return "annulee";
  if (d.paidCents >= due) return "payee";
  if (d.dueDate && d.dueDate < today) return "en_retard";
  if (d.paidCents > 0) return "partiel";
  return "a_payer";
}

/** Reste à payer d'une facture (TTC − avoirs − règlements). */
export function balanceDue(d: { totalTtcCents: number; paidCents: number; creditedCents: number }): number {
  return Math.max(0, d.totalTtcCents - d.creditedCents - d.paidCents);
}

/** « 2,5 » → 2500 ; null si invalide. */
export function parseQuantity(raw: string): number | null {
  const v = Number(raw.replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(v) || v < 0 || v > 1_000_000) return null;
  return Math.round(v * 1000);
}

export function formatQuantity(x1000: number): string {
  return (x1000 / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3 }).replace(/[  ]/g, " ");
}
