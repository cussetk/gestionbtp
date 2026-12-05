import { euros } from "@/lib/catalog";
import { formatRate } from "@/lib/jobs";
import { cx } from "../ui";

const TONE = {
  neg: "bg-red-100 text-red-800",
  low: "bg-amber-100 text-amber-900",
  ok: "bg-emerald-100 text-emerald-800",
  none: "bg-slate-100 text-slate-600",
};

/** Marge d'un chantier : montant et taux, coloré (négative, faible sous 15 %, correcte). */
export function MarginBadge({ cents, x1000, tone, className }: { cents: number; x1000: number | null; tone: keyof typeof TONE; className?: string }) {
  return (
    <span className={cx("mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-bold tabular-nums", TONE[tone], className)}>
      marge {euros(cents)}, {formatRate(x1000)}
    </span>
  );
}
