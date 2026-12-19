/**
 * Une série dans le temps (revenu mensuel, encaissé, inscriptions) : barres fines sur un seul
 * axe, survol ou focus pour la valeur exacte, table cachée pour les lecteurs d'écran.
 */
import { cx } from "../ui";

export type BarPoint = { key: string; label: string; long: string; value: number };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  const n = v / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}

export function BarSeriesChart({
  points,
  label,
  format,
  axisFormat = format,
  color = "#0b74a8",
  height = 160,
  highlightLast = true,
  testId,
  integer = false,
}: {
  points: BarPoint[];
  label: string;
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  color?: string;
  height?: number;
  highlightLast?: boolean;
  testId?: string;
  /** Valeurs entières (comptes) : graduations entières. */
  integer?: boolean;
}) {
  const raw = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const max = integer ? Math.max(2, raw % 2 ? raw + 1 : raw) : raw;
  const ticks = [max, max / 2, 0];
  return (
    <figure data-testid={testId}>
      <div className="flex gap-2" aria-hidden="true">
        <div className="relative w-12 shrink-0 text-right text-[11px] tabular-nums text-slate-400" style={{ height }}>
          {ticks.map((t, i) => (
            <span key={i} className="absolute right-0 -translate-y-1/2" style={{ top: (i / 2) * height }}>
              {axisFormat(t)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0" style={{ height }}>
            {ticks.map((_, i) => (
              <div key={i} className={cx("absolute inset-x-0 border-t", i === 2 ? "border-slate-300" : "border-dashed border-slate-200")} style={{ top: (i / 2) * height }} />
            ))}
          </div>
          <div className="relative flex items-end gap-1 sm:gap-1.5" style={{ height }}>
            {points.map((p, i) => {
              const last = highlightLast && i === points.length - 1;
              const anchor = i < 2 ? "left-0" : i > points.length - 3 ? "right-0" : "left-1/2 -translate-x-1/2";
              return (
                <div key={p.key} tabIndex={0} className="group relative flex h-full flex-1 items-end justify-center rounded-md outline-none hover:bg-slate-100/70 focus-visible:bg-slate-100/70">
                  <div
                    className="w-full max-w-6 rounded-t-[4px]"
                    style={{ height: p.value ? Math.max(2, (p.value / max) * height) : 0, background: color, opacity: highlightLast && !last ? 0.55 : 1 }}
                  />
                  <div className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-lg ${anchor} bg-slate-900 px-3 py-2 text-xs text-white shadow-lg group-hover:block group-focus-visible:block`}>
                    <span className="block text-white/70">{p.long}</span>
                    <span className="block font-bold tabular-nums">{format(p.value)}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 sm:gap-1.5">
            {points.map((p, i) => (
              <span key={p.key} className={cx("flex-1 truncate text-center text-[11px] capitalize text-slate-500", i % 2 === 1 && "max-sm:invisible")}>
                {p.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.key}>
              <th scope="row">{p.long}</th>
              <td>{format(p.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
