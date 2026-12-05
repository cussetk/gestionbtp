/**
 * Trésorerie prévisionnelle : calcul pur (sans base), testé à part.
 *
 * Point de départ : le solde bancaire saisi à une date, corrigé de ce que l'application sait
 * depuis (règlements clients enregistrés, factures d'achat payées). Ensuite, semaine par semaine :
 * factures clients à encaisser (à l'échéance), factures d'achat à payer, factures de contrats
 * d'entretien à venir et mouvements saisis à la main (charges fixes…).
 * Ce qui est en retard est compté dans la semaine en cours : c'est là qu'on l'attend.
 */
import { addDays } from "./dates";
import { addMonths } from "./fluids";

export type CashFlow = {
  on: string;
  /** Positif = entrée, négatif = sortie (centimes). */
  amountCents: number;
  label: string;
  kind: "facture" | "achat" | "contrat" | "prevision";
  href?: string;
  late?: boolean;
};

export type WeekRow = { start: string; end: string; inCents: number; outCents: number; balanceCents: number; flows: CashFlow[] };

/** Lundi de la semaine d'une date « AAAA-MM-JJ ». */
export function mondayOf(iso: string): string {
  const wd = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return addDays(iso, -((wd + 6) % 7));
}

/** Échéances d'un mouvement prévu entre deux dates (incluses). Un retard compte aujourd'hui. */
export function occurrences(item: { nextOn: string; everyMonths: number | null }, today: string, until: string): { on: string; late: boolean }[] {
  const out: { on: string; late: boolean }[] = [];
  let d = item.nextOn;
  let guard = 0;
  while (d <= until && guard++ < 200) {
    out.push(d < today ? { on: today, late: true } : { on: d, late: false });
    if (!item.everyMonths) break;
    d = addMonths(item.nextOn, item.everyMonths * guard);
  }
  return out;
}

export function project(opts: { startCents: number; today: string; weeks: number; flows: CashFlow[] }): { weeks: WeekRow[]; lowest: { cents: number; on: string } } {
  const first = mondayOf(opts.today);
  const weeks: WeekRow[] = [];
  let balance = opts.startCents;
  let lowest = { cents: balance, on: opts.today };
  for (let w = 0; w < opts.weeks; w++) {
    const start = addDays(first, w * 7);
    const end = addDays(start, 6);
    const flows = opts.flows
      .map((f) => (f.on < opts.today ? { ...f, on: opts.today, late: true } : f))
      .filter((f) => f.on >= start && f.on <= end)
      .sort((a, b) => a.on.localeCompare(b.on) || a.amountCents - b.amountCents);
    const inCents = flows.filter((f) => f.amountCents > 0).reduce((s, f) => s + f.amountCents, 0);
    const outCents = flows.filter((f) => f.amountCents < 0).reduce((s, f) => s - f.amountCents, 0);
    for (const f of flows) {
      balance += f.amountCents;
      if (balance < lowest.cents) lowest = { cents: balance, on: f.on };
    }
    weeks.push({ start, end, inCents, outCents, balanceCents: balance, flows });
  }
  return { weeks, lowest };
}

/** Prochaines dates de facture d'un contrat périodique jusqu'à une date. */
export function contractBillings(c: { nextInvoiceOn: string | null; billEveryMonths: number }, until: string): string[] {
  if (!c.nextInvoiceOn) return [];
  const out: string[] = [];
  for (let k = 0; k < 60; k++) {
    const d = addMonths(c.nextInvoiceOn, c.billEveryMonths * k);
    if (d > until) break;
    out.push(d);
  }
  return out;
}
