/**
 * Rentabilité d'un chantier : ce qui a été vendu et facturé, contre ce que le chantier a
 * réellement coûté. Calcul pur (sans base de données), partagé et testé.
 *
 * Un chantier est représenté par son devis (ou par une facture faite sans devis).
 * Coûts réels :
 *  - factures d'achat rattachées au chantier (HT). Si la facture correspond à une commande dont
 *    une partie est entrée en stock, cette partie est retirée : elle est comptée à la sortie de
 *    stock (sinon le matériel compterait deux fois) ;
 *  - matériel sorti du stock pour le chantier, au prix d'achat du moment ;
 *  - main-d'œuvre des interventions terminées (durée réelle × techniciens × coût horaire) ;
 *  - coûts saisis à la main (heures, déplacement, location, sous-traitance…).
 */

export const JOB_COST_KINDS = [
  { key: "main_oeuvre", label: "Main-d'œuvre" },
  { key: "materiel", label: "Matériel" },
  { key: "sous_traitance", label: "Sous-traitance" },
  { key: "deplacement", label: "Déplacement" },
  { key: "location", label: "Location d'outillage" },
  { key: "autre", label: "Autre" },
] as const;
export type JobCostKind = (typeof JOB_COST_KINDS)[number]["key"];

export function jobCostKindLabel(k: string): string {
  return JOB_COST_KINDS.find((x) => x.key === k)?.label ?? k;
}

export type JobInput = {
  /** Vendu HT (devis, ou facture sans devis moins ses avoirs). */
  soldHtCents: number;
  /** Coût d'achat prévu au devis (prix d'achat des articles). */
  plannedCostCents: number;
  invoicedHtCents: number;
  paidTtcCents: number;
  invoicedTtcCents: number;
  purchases: { id: string; totalHtCents: number; stockedCents: number }[];
  stockIssues: { costCents: number | null }[];
  /** Interventions terminées : minutes × techniciens. */
  labour: { interventionId: string; minutes: number; technicians: { userId: string }[] }[];
  manual: { kind: string; totalCents: number }[];
  rates: { defaultCents: number | null; byUser: Map<string, number> };
};

export type JobResult = {
  soldHtCents: number;
  invoicedHtCents: number;
  toInvoiceHtCents: number;
  paidTtcCents: number;
  costs: {
    purchasesCents: number;
    stockCents: number;
    labourCents: number;
    manualCents: number;
    totalCents: number;
  };
  labourMinutes: number;
  /** Heures d'intervention sans coût horaire connu (non chiffrées). */
  unpricedMinutes: number;
  /** Sorties de stock sans prix d'achat connu. */
  unpricedStock: number;
  marginCents: number;
  /** Taux de marge sur le vendu (‰), null si rien de vendu. */
  marginRateX1000: number | null;
  plannedMarginCents: number;
  plannedMarginRateX1000: number | null;
};

const rate = (num: number, den: number) => (den > 0 ? Math.round((num * 1000) / den) : null);

export function computeJob(j: JobInput): JobResult {
  const purchasesCents = j.purchases.reduce((s, p) => s + Math.max(0, p.totalHtCents - p.stockedCents), 0);
  const stockCents = j.stockIssues.reduce((s, x) => s + (x.costCents ?? 0), 0);
  let labourCents = 0;
  let labourMinutes = 0;
  let unpricedMinutes = 0;
  for (const l of j.labour) {
    const techs = l.technicians.length ? l.technicians : [{ userId: "" }];
    for (const t of techs) {
      labourMinutes += l.minutes;
      const hourly = j.rates.byUser.get(t.userId) ?? j.rates.defaultCents;
      if (hourly == null) unpricedMinutes += l.minutes;
      else labourCents += Math.round((hourly * l.minutes) / 60);
    }
  }
  const manualCents = j.manual.reduce((s, m) => s + m.totalCents, 0);
  const totalCents = purchasesCents + stockCents + labourCents + manualCents;
  const marginCents = j.soldHtCents - totalCents;
  return {
    soldHtCents: j.soldHtCents,
    invoicedHtCents: j.invoicedHtCents,
    toInvoiceHtCents: Math.max(0, j.soldHtCents - j.invoicedHtCents),
    paidTtcCents: j.paidTtcCents,
    costs: { purchasesCents, stockCents, labourCents, manualCents, totalCents },
    labourMinutes,
    unpricedMinutes,
    unpricedStock: j.stockIssues.filter((x) => x.costCents == null).length,
    marginCents,
    marginRateX1000: rate(marginCents, j.soldHtCents),
    plannedMarginCents: j.soldHtCents - j.plannedCostCents,
    plannedMarginRateX1000: rate(j.soldHtCents - j.plannedCostCents, j.soldHtCents),
  };
}

/** Durée réelle d'une intervention terminée, plafonnée à 16 h (oubli de clôture). */
export function interventionMinutes(startedAt: Date | null, finishedAt: Date | null): number {
  if (!startedAt || !finishedAt) return 0;
  const m = Math.round((+finishedAt - +startedAt) / 60000);
  return Math.max(0, Math.min(m, 16 * 60));
}

export function formatRate(x1000: number | null): string {
  if (x1000 == null) return "—";
  return `${(x1000 / 10).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

/** Couleur de la marge : rouge si négative, orange sous 15 %, vert au-delà. */
export function marginTone(x1000: number | null): "neg" | "low" | "ok" | "none" {
  if (x1000 == null) return "none";
  if (x1000 < 0) return "neg";
  if (x1000 < 150) return "low";
  return "ok";
}

export function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
