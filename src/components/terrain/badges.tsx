import { formatIsoDate } from "@/lib/dates";
import { INTERVENTION_STATUS_LABELS, leakDueState } from "@/lib/fluids";
import { cx } from "../ui";

const LEAK: Record<string, { cls: string; label: (d: string | null) => string }> = {
  fuite: { cls: "bg-red-100 text-red-800", label: () => "Fuite à réparer" },
  retard: { cls: "bg-red-100 text-red-800", label: (d) => `Contrôle en retard (${d})` },
  bientot: { cls: "bg-amber-100 text-amber-900", label: (d) => `Contrôle à faire le ${d}` },
  ok: { cls: "bg-emerald-50 text-emerald-800", label: (d) => `Prochain contrôle : ${d}` },
};

/** Échéance du contrôle d'étanchéité d'un appareil. */
export function LeakBadge({ nextOn, today, leakOpen, className }: { nextOn: string | null; today: string; leakOpen?: boolean; className?: string }) {
  const state = leakDueState(nextOn, today, leakOpen);
  if (state === "aucun") return null;
  const l = LEAK[state];
  return <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold", l.cls, className)}>{l.label(nextOn ? formatIsoDate(nextOn, "medium") : null)}</span>;
}

const STATUS_CLS: Record<string, string> = {
  planifiee: "bg-sky-50 text-sky-800 ring-sky-200",
  en_cours: "bg-amber-50 text-amber-900 ring-amber-200",
  terminee: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  annulee: "bg-slate-100 text-slate-500 ring-slate-200",
};

export function InterventionStatusBadge({ status, className }: { status: string; className?: string }) {
  return <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", STATUS_CLS[status], className)}>{INTERVENTION_STATUS_LABELS[status] ?? status}</span>;
}
