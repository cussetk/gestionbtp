/**
 * Abonnements de ClimTerrain : montant d'une formule, revenu mensuel récurrent (MRR) et
 * indicateurs du tableau de bord du gestionnaire. Règles pures, testées.
 */
import { ANNUAL_MONTHS_PAID, planByKey, type BillingCycle } from "./offer";
import { addDays } from "./dates";

/** Montant HT d'une échéance (mois ou année) pour une formule et un nombre d'utilisateurs. */
export function subscriptionAmountCents(planKey: string, cycle: BillingCycle, users: number): number {
  const plan = planByKey(planKey);
  if (!plan) throw new Error(`Formule inconnue : ${planKey}`);
  const monthly = plan.monthlyCents + Math.max(0, users - plan.usersIncluded) * plan.extraUserCents;
  return cycle === "annuel" ? monthly * ANNUAL_MONTHS_PAID : monthly;
}

/** Ramené au mois : un abonnement annuel compte pour 1/12 par mois. */
export function mrrOf(amountCents: number, cycle: BillingCycle): number {
  return cycle === "annuel" ? Math.round(amountCents / 12) : amountCents;
}

/** Statuts qui comptent dans le revenu récurrent (l'impayé compte encore tant qu'il n'est pas résilié). */
export const LIVE_STATUSES = ["active", "trialing", "past_due"] as const;

export function isLive(status: string): boolean {
  return (LIVE_STATUSES as readonly string[]).includes(status);
}

export const SUBSCRIPTION_STATUS_LABEL: Record<string, string> = {
  active: "Actif",
  trialing: "Période d'essai",
  past_due: "Paiement en retard",
  unpaid: "Impayé",
  canceled: "Résilié",
  incomplete: "Paiement non finalisé",
  incomplete_expired: "Paiement abandonné",
  paused: "En pause",
};

export function statusLabel(status: string): string {
  return SUBSCRIPTION_STATUS_LABEL[status] ?? status;
}

export type HistoryPoint = { orgId: string; status: string; mrrCents: number; at: Date };

/** MRR à une date : dernier état connu de chaque entreprise à cette date. */
export function mrrAt(history: HistoryPoint[], at: Date): number {
  const last = new Map<string, HistoryPoint>();
  for (const h of history) {
    if (h.at > at) continue;
    const cur = last.get(h.orgId);
    if (!cur || h.at >= cur.at) last.set(h.orgId, h);
  }
  let sum = 0;
  for (const h of last.values()) if (isLive(h.status)) sum += h.mrrCents;
  return sum;
}

/** Fin de chaque mois (les 12 derniers), en UTC, pour la courbe du MRR. */
export function monthEnds(today: string, n = 12): { month: string; end: Date }[] {
  const out: { month: string; end: Date }[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < n; i++) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    const end = month === today.slice(0, 7) ? new Date(`${today}T23:59:59Z`) : new Date(Date.UTC(y, m, 0, 23, 59, 59));
    out.unshift({ month, end });
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

/** Début de la semaine (lundi) d'une date AAAA-MM-JJ. */
export function weekOf(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}

/** Taux (en %) arrondi, ou null si rien à comparer. */
export function rate(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 100) : null;
}

/** Montant en euros sans centimes inutiles : « 1 234 € », « 39,90 € ». */
export function eurosShort(cents: number): string {
  const e = cents / 100;
  return `${e.toLocaleString("fr-FR", { minimumFractionDigits: Number.isInteger(e) ? 0 : 2, maximumFractionDigits: 2 })} €`;
}
