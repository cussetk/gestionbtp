/**
 * Histogramme simple (une seule série), rendu côté serveur sans bibliothèque.
 * Valeurs négatives sous la ligne de zéro (trésorerie). Survol ou focus : valeur exacte.
 * Une table cachée reprend les chiffres pour les lecteurs d'écran.
 */
import { euros } from "@/lib/catalog";
import { cx } from "../ui";

export type Bar = { key: string; label: string; title: string; cents: number; note?: string };

function compact(cents: number): string {
  const e = Math.abs(cents) / 100;
  const sign = cents < 0 ? "−" : "";
  if (e >= 1_000_000) return `${sign}${(e / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€`;
  if (e >= 1000) return `${sign}${(e / 1000).toLocaleString("fr-FR", { maximumFractionDigits: e >= 10_000 ? 0 : 1 })} k€`;
  return `${sign}${Math.round(e)} €`;
}

export function BarChart({ bars, label, height = 144, thinLabels = false }: { bars: Bar[]; label: string; height?: number; thinLabels?: boolean }) {
  const maxPos = Math.max(0, ...bars.map((b) => b.cents));
  const maxNeg = Math.max(0, ...bars.map((b) => -b.cents));
  const span = maxPos + maxNeg || 1;
  const posH = (maxPos / span) * height;
  const negH = height - posH;
  return (
    <figure className="mt-3">
      <div className="relative flex items-stretch gap-[2px]" style={{ height }} aria-hidden="true">
        {/* Ligne de zéro */}
        <div className="pointer-events-none absolute inset-x-0 border-t border-slate-300" style={{ top: posH }} />
        <div className="pointer-events-none absolute left-0 top-0 text-[11px] tabular-nums text-slate-400">{maxPos > 0 ? compact(maxPos) : ""}</div>
        {bars.map((b, i) => {
          const h = (Math.abs(b.cents) / span) * height;
          const neg = b.cents < 0;
          return (
            <div key={b.key} tabIndex={0} className="group relative flex-1 outline-none">
              <div className="absolute inset-x-0 flex flex-col justify-end" style={{ top: 0, height: posH }}>
                {!neg && b.cents !== 0 && (
                  <div
                    className="anim-bar mx-auto w-full max-w-9 rounded-t-[5px] bg-gradient-to-t from-brand-600 to-[#35c2f0] shadow-[0_0_14px_-4px_rgb(53_194_240/0.7)] group-hover:from-brand-700 group-focus:from-brand-700"
                    style={{ height: Math.max(h, 2), animationDelay: `${i * 45}ms` }}
                  />
                )}
              </div>
              <div className="absolute inset-x-0" style={{ top: posH, height: negH }}>
                {neg && (
                  <div
                    className="anim-bar-down mx-auto w-full max-w-9 rounded-b-[5px] bg-amber-500 group-hover:bg-amber-600 group-focus:bg-amber-600"
                    style={{ height: Math.max(h, 2), animationDelay: `${i * 45}ms` }}
                  />
                )}
              </div>
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-glacier-950 px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus:block">
                <span className="block text-white/70">{b.title}</span>
                <span className="font-bold tabular-nums">{euros(b.cents)}</span>
                {b.note && <span className="block text-white/70">{b.note}</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-[2px]" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={b.key} className={cx("flex-1 truncate text-center text-[11px] text-slate-500", thinLabels && i % 2 === 1 && "invisible sm:visible")}>
            {b.label}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {bars.map((b) => (
            <tr key={b.key}>
              <th scope="row">{b.title}</th>
              <td>{euros(b.cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
