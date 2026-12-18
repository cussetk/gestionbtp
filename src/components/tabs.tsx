/** Onglets d'une fiche (lien par onglet : l'onglet ouvert se partage et revient avec « Retour »). */
import Link from "@/components/link";
import { cx } from "./ui";

export type TabItem = { key: string; label: string; badge?: number | string | null; tone?: "warn" | "danger" | "info" };

export function Tabs({ base, current, items, param = "onglet" }: { base: string; current: string; items: TabItem[]; param?: string }) {
  return (
    <nav aria-label="Rubriques" className="-mx-4 mb-5 overflow-x-auto px-4 lg:mx-0 lg:px-0">
      <ul className="flex w-max gap-1 rounded-2xl bg-slate-200/60 p-1">
        {items.map((t, i) => {
          const active = t.key === current;
          return (
            <li key={t.key}>
              <Link
                href={i === 0 ? base : `${base}?${param}=${t.key}`}
                aria-current={active ? "page" : undefined}
                className={cx("flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-bold transition", active ? "bg-white text-ink shadow-sm" : "text-slate-600 hover:text-ink")}
              >
                {t.label}
                {t.badge != null && t.badge !== 0 && (
                  <span
                    className={cx(
                      "grid min-w-5 place-items-center rounded-full px-1.5 text-[11px] leading-5 text-white",
                      t.tone === "danger" ? "bg-red-600" : t.tone === "info" ? "bg-brand-600" : "bg-amber-500",
                    )}
                  >
                    {t.badge}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Tuile chiffrée (vue d'ensemble). */
export function KpiTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "pos" | "neg" | "neutral" }) {
  return (
    <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cx("mt-1 text-2xl font-bold tabular-nums leading-tight lg:text-[26px]", tone === "pos" && "text-emerald-700", tone === "neg" && "text-red-700")}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
