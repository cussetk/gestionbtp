/**
 * Coût et rapport, mois par mois : deux barres par mois, un seul axe en euros.
 * Survol ou focus d'un mois : les deux montants et l'écart. Légende toujours visible,
 * et une table cachée reprend les chiffres pour les lecteurs d'écran.
 */
import { euros } from "@/lib/catalog";
import { monthLong, monthShort } from "@/lib/hr";
import { cx } from "../ui";

export type CostRevenuePoint = { month: string; costCents: number; revenueCents: number; note?: string };

const COST = "#c07a3f";
const REVENUE = "#0b74a8";

function compact(cents: number): string {
  const e = Math.abs(cents) / 100;
  if (e >= 1_000_000) return `${(e / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€`;
  if (e >= 1000) return `${(e / 1000).toLocaleString("fr-FR", { maximumFractionDigits: e >= 10_000 ? 0 : 1 })} k€`;
  return `${Math.round(e)} €`;
}

function niceMax(v: number): number {
  if (v <= 0) return 100;
  const mag = 10 ** Math.floor(Math.log10(v));
  const n = v / mag;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * mag;
}

export function CostRevenueChart({
  points: raw,
  label,
  costLabel = "Coût",
  revenueLabel = "Rapporté",
  height = 180,
  hideRevenue = false,
}: {
  points: CostRevenuePoint[];
  label: string;
  costLabel?: string;
  revenueLabel?: string;
  height?: number;
  /** Seulement le coût (sous-traitant sans intervention : rien à lui attribuer). */
  hideRevenue?: boolean;
}) {
  const points = hideRevenue ? raw.map((p) => ({ ...p, revenueCents: 0 })) : raw;
  const max = niceMax(Math.max(0, ...points.flatMap((p) => [p.costCents, p.revenueCents])));
  const ticks = [max, max / 2, 0];
  return (
    <figure className="mt-2" data-testid="cost-revenue-chart">
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
        {!hideRevenue && (
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-[3px]" style={{ background: REVENUE }} aria-hidden />
            {revenueLabel}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-[3px]" style={{ background: COST }} aria-hidden />
          {costLabel}
        </span>
      </figcaption>
      <div className="flex gap-2" aria-hidden="true">
        <div className="relative w-10 shrink-0 text-right text-[11px] tabular-nums text-slate-400" style={{ height }}>
          {ticks.map((t, i) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: (i / 2) * height }}>
              {compact(t)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0" style={{ height }}>
            {ticks.map((t, i) => (
              <div key={t} className={cx("absolute inset-x-0 border-t", i === 2 ? "border-slate-300" : "border-dashed border-slate-200")} style={{ top: (i / 2) * height }} />
            ))}
          </div>
          <div className="relative flex items-end gap-1 sm:gap-2" style={{ height }}>
            {points.map((p, i) => {
              const gap = p.revenueCents - p.costCents;
              const anchor = i < 2 ? "left-0" : i > points.length - 3 ? "right-0" : "left-1/2 -translate-x-1/2";
              return (
                <div key={p.month} tabIndex={0} className="group relative flex h-full flex-1 items-end justify-center gap-[2px] rounded-md outline-none hover:bg-slate-100/70 focus-visible:bg-slate-100/70">
                  {!hideRevenue && <div className="w-full max-w-4 rounded-t-[4px]" style={{ height: p.revenueCents ? Math.max(2, (p.revenueCents / max) * height) : 0, background: REVENUE }} />}
                  <div className="w-full max-w-4 rounded-t-[4px]" style={{ height: p.costCents ? Math.max(2, (p.costCents / max) * height) : 0, background: COST }} />
                  <div className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-lg ${anchor} bg-glacier-950 px-3 py-2 text-xs text-white shadow-lg group-hover:block group-focus-visible:block`}>
                    <span className="block font-bold capitalize">{monthLong(p.month)}</span>
                    {!hideRevenue && (
                      <span className="mt-1 flex justify-between gap-4">
                        <span className="text-white/70">{revenueLabel}</span>
                        <span className="tabular-nums">{euros(p.revenueCents)}</span>
                      </span>
                    )}
                    <span className="flex justify-between gap-4">
                      <span className="text-white/70">{costLabel}</span>
                      <span className="tabular-nums">{euros(p.costCents)}</span>
                    </span>
                    {!hideRevenue && (
                      <span className="mt-1 flex justify-between gap-4 border-t border-white/20 pt-1 font-bold">
                        <span>Écart</span>
                        <span className="tabular-nums">{gap >= 0 ? "+" : "−"} {euros(Math.abs(gap))}</span>
                      </span>
                    )}
                    {p.note && <span className="mt-1 block text-white/70">{p.note}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 sm:gap-2">
            {points.map((p, i) => (
              <span key={p.month} className={cx("flex-1 truncate text-center text-[11px] capitalize text-slate-500", i % 2 === 1 && "max-sm:invisible")}>
                {monthShort(p.month)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Mois</th>
            {!hideRevenue && <th scope="col">{revenueLabel}</th>}
            <th scope="col">{costLabel}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.month}>
              <th scope="row">{monthLong(p.month)}</th>
              {!hideRevenue && <td>{euros(p.revenueCents)}</td>}
              <td>{euros(p.costCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
