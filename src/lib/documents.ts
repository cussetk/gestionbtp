/**
 * Devis et factures : calculs et libellés (fonctions pures, navigateur et serveur).
 * Montants en centimes, quantités ×1000, taux et remises en points de base.
 */
import type { ItemKind } from "./catalog";

export type DocKind = "devis" | "facture" | "acompte" | "avoir";
export type DocStatus = "brouillon" | "finalise" | "accepte" | "refuse" | "annule";

export const DOC_LABELS: Record<DocKind, { title: string; one: string; article: string }> = {
  devis: { title: "Devis", one: "devis", article: "le devis" },
  facture: { title: "Facture", one: "facture", article: "la facture" },
  acompte: { title: "Facture d'acompte", one: "facture d'acompte", article: "la facture d'acompte" },
  avoir: { title: "Avoir", one: "avoir", article: "l'avoir" },
};

export type LineInput = {
  kind: "article" | "section" | "deduction" | "remise";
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

// ─── Options de fin de document ───────────────────────────────────────────

export type OptionKind = "remise" | "prorata" | "acompte" | "prime" | "autre";
export type OptionEffect = "avant_tva" | "net_a_payer" | "mention";
export type PrimeTreatment = "avancee" | "informative";

export const OPTION_KINDS: Record<OptionKind, { label: string; hint: string; defaultLabel: string }> = {
  remise: { label: "Remise", hint: "Réduit le total HT, avant la TVA", defaultLabel: "Remise commerciale" },
  prorata: { label: "Prorata", hint: "Retenue du compte prorata, déduite du net à payer", defaultLabel: "Retenue compte prorata" },
  acompte: { label: "Acompte", hint: "Acompte demandé à la commande (mention, sans effet sur le total)", defaultLabel: "Acompte à la commande" },
  prime: { label: "Prime", hint: "Prime ou aide (Agir Plus, CEE…) déduite du reste à payer du client", defaultLabel: "Prime" },
  autre: { label: "Autre", hint: "Ligne libre : avant TVA, déduite du net à payer ou simple mention", defaultLabel: "" },
};

/** Options proposées selon le document. */
export function optionKindsFor(type: DocKind): OptionKind[] {
  if (type === "devis") return ["remise", "prorata", "acompte", "prime", "autre"];
  if (type === "facture") return ["remise", "prorata", "prime", "autre"];
  if (type === "avoir") return ["remise"];
  return [];
}

export type OptionInput = {
  kind: OptionKind;
  /** Pris en compte seulement pour « autre » ; imposé pour les autres types. */
  effect?: OptionEffect | null;
  percentBp: number | null;
  amountCents: number | null;
  treatment?: PrimeTreatment | null;
};

/** Effet réel d'une option : imposé par son type, au choix pour « autre ». */
export function optionEffect(o: Pick<OptionInput, "kind" | "effect" | "treatment">): OptionEffect {
  switch (o.kind) {
    case "remise":
      return "avant_tva";
    case "prorata":
      return "net_a_payer";
    case "acompte":
      return "mention";
    case "prime":
      return o.treatment === "informative" ? "mention" : "net_a_payer";
    default:
      return o.effect ?? "mention";
  }
}

type PricedLine = LineInput & { taxRateId?: string | null };

/** Répartit un montant entre des bases, au prorata, sans perdre de centime (plus forts restes). */
export function splitProrata(total: number, bases: number[]): number[] {
  const sum = bases.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total === 0) return bases.map(() => 0);
  const raw = bases.map((b) => (total * b) / sum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    out[i]++;
    rest--;
  }
  return out;
}

/**
 * Totaux d'un document avec ses options.
 * - Remises (avant TVA) : une ligne négative par taux de TVA des articles, ce qui garde la TVA juste.
 * - Prorata, primes avancées, autres déductions : retirées du net à payer, après le TTC.
 * - Acompte, primes « informatives », mentions : montant indicatif, sans effet sur les totaux.
 * Les pourcentages se calculent sur le montant des articles remisés (hors acomptes déjà facturés) :
 * le HT pour un prorata, le TTC sinon.
 */
export function priceDocument(lines: PricedLine[], options: OptionInput[]) {
  const kept = lines.filter((l) => l.kind !== "section" && l.kind !== "remise");
  const groups = new Map<string, { taxRateId: string | null; taxRateBp: number; ht: number }>();
  for (const l of kept) {
    if (l.kind !== "article") continue;
    const key = `${l.taxRateId ?? ""}|${l.taxRateBp}`;
    const g = groups.get(key) ?? { taxRateId: l.taxRateId ?? null, taxRateBp: l.taxRateBp, ht: 0 };
    g.ht += lineTotal(l);
    groups.set(key, g);
  }
  const groupList = [...groups.values()];
  const articlesHt = groupList.reduce((t, g) => t + g.ht, 0);

  const amounts = options.map(() => 0);
  const discountLines: { optionIndex: number; taxRateId: string | null; taxRateBp: number; amountCents: number }[] = [];
  let discountLeft = Math.max(0, articlesHt);
  options.forEach((o, i) => {
    if (optionEffect(o) !== "avant_tva") return;
    let parts: number[];
    if (o.percentBp != null) parts = groupList.map((g) => Math.round((Math.max(0, g.ht) * o.percentBp!) / 10000));
    else parts = splitProrata(Math.min(o.amountCents ?? 0, discountLeft), groupList.map((g) => Math.max(0, g.ht)));
    let total = parts.reduce((a, b) => a + b, 0);
    if (total > discountLeft) {
      parts = splitProrata(discountLeft, groupList.map((g) => Math.max(0, g.ht)));
      total = discountLeft;
    }
    discountLeft -= total;
    amounts[i] = total;
    parts.forEach((p, k) => {
      if (p > 0) discountLines.push({ optionIndex: i, taxRateId: groupList[k].taxRateId, taxRateBp: groupList[k].taxRateBp, amountCents: -p });
    });
  });
  const asLines: LineInput[] = discountLines.map((d) => ({ kind: "remise", quantityX1000: 1000, unitPriceCents: d.amountCents, discountBp: 0, taxRateBp: d.taxRateBp }));
  const gross = documentTotals([...kept.filter((l) => l.kind === "article"), ...asLines]);
  const totals = documentTotals([...kept, ...asLines]);

  let deductionCents = 0;
  let primeCents = 0;
  options.forEach((o, i) => {
    const effect = optionEffect(o);
    if (effect === "avant_tva") return;
    const base = o.kind === "prorata" ? gross.totalHtCents : gross.totalTtcCents;
    const value = o.percentBp != null ? Math.round((Math.max(0, base) * o.percentBp) / 10000) : (o.amountCents ?? 0);
    amounts[i] = value;
    if (effect !== "net_a_payer") return;
    if (o.kind === "prime") primeCents += value;
    else deductionCents += value;
  });
  return {
    ...totals,
    discountLines,
    amounts,
    articlesHtCents: articlesHt,
    discountCents: discountLines.reduce((t, d) => t - d.amountCents, 0),
    deductionCents,
    primeCents,
    /** Ce que le client doit payer lui-même (TTC − déductions − primes avancées). */
    netToPayCents: totals.totalTtcCents - deductionCents - primeCents,
  };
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
  | "sans_suite"
  | "non_retenu"
  | "a_payer"
  | "en_retard"
  | "partiel"
  | "payee"
  | "prime_attendue"
  | "annulee"
  | "emis";

export const STATUS_LABELS: Record<DisplayStatus, { label: string; tone: "slate" | "amber" | "sky" | "emerald" | "red" | "violet" }> = {
  brouillon: { label: "Brouillon", tone: "slate" },
  a_signer: { label: "En attente de signature", tone: "sky" },
  expire: { label: "Expiré", tone: "amber" },
  accepte: { label: "Accepté, à facturer", tone: "violet" },
  facture: { label: "Facturé", tone: "emerald" },
  refuse: { label: "Refusé", tone: "red" },
  sans_suite: { label: "Annulé", tone: "slate" },
  non_retenu: { label: "Version non retenue", tone: "slate" },
  a_payer: { label: "À payer", tone: "sky" },
  en_retard: { label: "En retard", tone: "red" },
  partiel: { label: "Partiellement payée", tone: "amber" },
  payee: { label: "Payée", tone: "emerald" },
  prime_attendue: { label: "Prime attendue", tone: "violet" },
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
    deductionCents?: number;
    primeCents?: number;
    primePaidCents?: number;
    invoiced?: boolean;
    closedReason?: string | null;
  },
  today: string,
): DisplayStatus {
  if (d.status === "brouillon") return "brouillon";
  if (d.type === "devis") {
    if (d.status === "annule") return d.closedReason === "version_non_retenue" ? "non_retenu" : "sans_suite";
    if (d.status === "refuse") return "refuse";
    if (d.status === "accepte") return d.invoiced ? "facture" : "accepte";
    return d.validUntil && d.validUntil < today ? "expire" : "a_signer";
  }
  if (d.type === "avoir") return "emis";
  const due = d.totalTtcCents - d.creditedCents - (d.deductionCents ?? 0);
  if (d.creditedCents > 0 && d.creditedCents >= d.totalTtcCents) return "annulee";
  if (d.paidCents >= due) return "payee";
  // Le client a réglé sa part : il ne manque que la prime avancée, attendue de l'organisme.
  const primeLeft = (d.primeCents ?? 0) - (d.primePaidCents ?? 0);
  if (primeLeft > 0 && d.paidCents - (d.primePaidCents ?? 0) >= due - (d.primeCents ?? 0)) return "prime_attendue";
  if (d.dueDate && d.dueDate < today) return "en_retard";
  if (d.paidCents > 0) return "partiel";
  return "a_payer";
}

/** Reste à payer d'une facture (TTC − avoirs − déductions − règlements), primes attendues comprises. */
export function balanceDue(d: { totalTtcCents: number; paidCents: number; creditedCents: number; deductionCents?: number }): number {
  return Math.max(0, d.totalTtcCents - d.creditedCents - (d.deductionCents ?? 0) - d.paidCents);
}

/** Part du client et part des primes dans le reste à payer. */
export function balanceSplit(d: {
  totalTtcCents: number;
  paidCents: number;
  creditedCents: number;
  deductionCents?: number;
  primeCents?: number;
  primePaidCents?: number;
}): { clientCents: number; primeCents: number } {
  const primeLeft = Math.max(0, (d.primeCents ?? 0) - (d.primePaidCents ?? 0));
  const total = balanceDue(d);
  return { clientCents: Math.max(0, total - primeLeft), primeCents: Math.min(primeLeft, total) };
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

/**
 * Acompte d'un montant TTC donné (argent reçu) : répartit le HT par taux de TVA au prorata
 * du devis, de sorte que HT + TVA (arrondie par taux, comme sur le document) tombe pile
 * sur le montant reçu. Renvoie null si aucun découpage au centime n'y parvient.
 */
export function splitDepositTtc(groups: { rateBp: number; baseCents: number }[], ttcCents: number): number[] | null {
  const positive = groups.map((g) => Math.max(0, g.baseCents));
  const quoteTtc = groups.reduce((s, g, i) => s + positive[i] + Math.round((positive[i] * g.rateBp) / 10000), 0);
  if (quoteTtc <= 0 || ttcCents <= 0) return null;
  const ht = groups.map((g, i) => Math.round((positive[i] * ttcCents) / quoteTtc));
  const ttcOf = (h: number[]) => h.reduce((s, v, i) => s + v + Math.round((v * groups[i].rateBp) / 10000), 0);
  // Le plus gros groupe absorbe l'écart d'arrondi.
  const big = positive.indexOf(Math.max(...positive));
  for (let step = 0; step < 6; step++) {
    const diff = ttcCents - ttcOf(ht);
    if (diff === 0) return ht;
    ht[big] += Math.round(diff / (1 + groups[big].rateBp / 10000)) || Math.sign(diff);
  }
  return ttcOf(ht) === ttcCents ? ht : null;
}
