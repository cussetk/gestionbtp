/**
 * Marge d'un devis en cours de saisie : ventilation par nature, par section ou par ligne.
 * Partagé navigateur / tests. Montants en centimes, taux en points de base (3000 = 30 %).
 *
 * Taux de marque = marge / prix de vente HT (ce que les artisans appellent « la marge en % »).
 * Coefficient = prix de vente HT / coût d'achat.
 */
import { ITEM_KINDS, type ItemKind } from "./catalog";

export type MarginLine = {
  key: string;
  label: string;
  /** Titre de la section qui précède la ligne (null si aucune). */
  section: string | null;
  itemKind: ItemKind | null;
  /** Vente HT de la ligne, après sa remise propre. */
  saleCents: number;
  /** Coût d'achat total de la ligne (quantité × coût unitaire), null si inconnu. */
  costCents: number | null;
};

export type MarginRow = {
  key: string;
  label: string;
  /** Vente HT après la part de remise globale qui revient à ce groupe. */
  saleCents: number;
  costCents: number;
  marginCents: number;
  /** Taux de marque, null si la vente est nulle. */
  rateBp: number | null;
  /** Lignes du groupe dont le coût d'achat n'est pas renseigné. */
  unknownCost: number;
};

export type MarginSummary = MarginRow & {
  /** Vente HT avant la remise globale. */
  grossSaleCents: number;
  discountCents: number;
  /** Prix de vente / coût, null si le coût est nul. */
  coefficient: number | null;
};

export type Breakdown = "nature" | "section" | "ligne";

const NATURE_LABEL: Record<string, string> = Object.fromEntries(ITEM_KINDS.map((k) => [k.key, k.plural]));

function rate(margin: number, sale: number): number | null {
  return sale > 0 ? Math.round((margin * 10000) / sale) : null;
}

/** Répartit la remise globale au prorata des ventes, sans perdre un centime. */
function shareDiscount(sales: number[], discount: number): number[] {
  const total = sales.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || discount <= 0) return sales.map(() => 0);
  const parts = sales.map((s) => Math.floor((Math.max(0, s) * discount) / total));
  let left = discount - parts.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0 && i < parts.length; i = (i + 1) % parts.length) {
    if (sales[i] > 0) {
      parts[i]++;
      left--;
    }
  }
  return parts;
}

function groupKey(l: MarginLine, by: Breakdown): { key: string; label: string } {
  if (by === "ligne") return { key: l.key, label: l.label || "Ligne sans désignation" };
  if (by === "section") return { key: `s:${l.section ?? ""}`, label: l.section || "Hors section" };
  return { key: `n:${l.itemKind ?? ""}`, label: l.itemKind ? NATURE_LABEL[l.itemKind] : "Lignes libres (nature non précisée)" };
}

export function marginBreakdown(lines: MarginLine[], discountCents: number, by: Breakdown): { rows: MarginRow[]; total: MarginSummary } {
  const shares = shareDiscount(
    lines.map((l) => l.saleCents),
    discountCents,
  );
  const groups = new Map<string, MarginRow>();
  lines.forEach((l, i) => {
    const { key, label } = groupKey(l, by);
    const g = groups.get(key) ?? { key, label, saleCents: 0, costCents: 0, marginCents: 0, rateBp: null, unknownCost: 0 };
    g.saleCents += l.saleCents - shares[i];
    g.costCents += l.costCents ?? 0;
    if (l.costCents == null) g.unknownCost++;
    groups.set(key, g);
  });
  const rows = [...groups.values()].map((g) => {
    const marginCents = g.saleCents - g.costCents;
    return { ...g, marginCents, rateBp: rate(marginCents, g.saleCents) };
  });
  const grossSaleCents = lines.reduce((a, l) => a + l.saleCents, 0);
  const saleCents = grossSaleCents - discountCents;
  const costCents = lines.reduce((a, l) => a + (l.costCents ?? 0), 0);
  const marginCents = saleCents - costCents;
  return {
    rows,
    total: {
      key: "total",
      label: "Total",
      grossSaleCents,
      discountCents,
      saleCents,
      costCents,
      marginCents,
      rateBp: rate(marginCents, saleCents),
      unknownCost: lines.filter((l) => l.costCents == null).length,
      coefficient: costCents > 0 ? saleCents / costCents : null,
    },
  };
}

/**
 * Remise globale la plus forte (en points de base) qui garde le taux de marque visé.
 * grossSale : vente HT avant remise globale ; cost : coût d'achat total.
 * Renvoie 0 si la marge visée n'est déjà plus atteinte sans remise.
 */
export function maxDiscountBp(grossSaleCents: number, costCents: number, targetRateBp: number): number {
  if (grossSaleCents <= 0 || targetRateBp >= 10000) return 0;
  // vente × (1 − d) × (1 − cible) ≥ coût
  // En entiers (BigInt) pour éviter les arrondis flottants (1999 au lieu de 2000).
  const g = BigInt(grossSaleCents) * BigInt(10000 - targetRateBp);
  const tenK = BigInt(10000);
  const d = ((g - BigInt(costCents) * tenK) * tenK) / g;
  return Math.max(0, Number(d));
}

/** Niveau de la marge par rapport à l'objectif : bon, à surveiller, faible. */
export function marginLevel(rateBp: number | null, targetBp: number): "bon" | "moyen" | "faible" {
  if (rateBp === null) return "faible";
  if (rateBp >= targetBp) return "bon";
  if (rateBp >= targetBp / 2) return "moyen";
  return "faible";
}
