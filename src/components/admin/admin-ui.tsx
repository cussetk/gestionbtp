import type { ReactNode } from "react";
import Link from "@/components/link";
import { HEALTH_LABEL, type HealthLevel } from "@/lib/health";
import { statusLabel } from "@/lib/billing";
import { cx } from "../ui";

const HEALTH_TONE: Record<HealthLevel, { dot: string; chip: string }> = {
  // Sémantique unique : vert = va bien, orange = à surveiller, rouge = à risque (toujours avec le mot).
  actif: { dot: "bg-ok", chip: "tone-ok" },
  a_surveiller: { dot: "bg-warn-fill", chip: "tone-warn" },
  a_risque: { dot: "bg-late", chip: "tone-late" },
  nouveau: { dot: "bg-brand-600", chip: "tone-info" },
};

/** Santé du compte : pastille + libellé (jamais la couleur seule). */
export function HealthBadge({ level, title }: { level: HealthLevel; title?: string }) {
  const t = HEALTH_TONE[level];
  return (
    <span title={title} data-health={level} className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-bold", t.chip)}>
      <span className={cx("size-2 rounded-full", t.dot)} aria-hidden />
      {HEALTH_LABEL[level]}
    </span>
  );
}

const SUB_TONE: Record<string, string> = {
  active: "tone-ok",
  trialing: "tone-info",
  past_due: "tone-late",
  unpaid: "tone-late",
};

export function SubscriptionBadge({ status }: { status: string }) {
  return <span className={cx("inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-bold", SUB_TONE[status] ?? "bg-slate-100 text-slate-700")}>{statusLabel(status)}</span>;
}

/** Chiffre clé : grande valeur, libellé, précision. */
export function Kpi({ label, value, hint, tone, testId }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "bad" | "warn"; testId?: string }) {
  return (
    <div className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-line" data-testid={testId}>
      <p className="text-[13px] text-slate-500">{label}</p>
      <p
        className={cx(
          "num mt-1 whitespace-nowrap text-[30px] leading-none",
          tone === "good" ? "text-ok" : tone === "bad" ? "text-late" : tone === "warn" ? "text-warn" : "text-ink",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Panel({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("glass min-w-0 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-line lg:px-5", className)}>
      <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-ink lg:text-base">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * Répartition en barres horizontales (une seule couleur, longueur = part du total).
 * Chaque ligne peut ouvrir un segment déjà réglé sur cette valeur.
 */
export function BarList({ rows, total, empty = "Pas encore de données.", testId }: { rows: { label: string; n: number; href?: string; hint?: string }[]; total: number; empty?: string; testId?: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="space-y-1" data-testid={testId}>
      {rows.map((r) => {
        const inner = (
          <>
            <span className="relative z-10 min-w-0 flex-1 truncate">{r.label}</span>
            <span className="relative z-10 w-20 shrink-0 text-right tabular-nums text-slate-500">
              {total ? `${Math.round((r.n / total) * 100)} %` : ""}
            </span>
            <span className="relative z-10 w-10 shrink-0 text-right font-bold tabular-nums">{r.n}</span>
            <span className="absolute inset-y-1 left-0 rounded-md bg-brand-100" style={{ width: `${Math.max(r.n ? 2 : 0, (r.n / max) * 100)}%` }} aria-hidden />
          </>
        );
        return (
          <li key={r.label} title={r.hint}>
            {r.href ? (
              <Link href={r.href} className="relative flex min-h-9 items-center gap-2 rounded-md px-2 text-sm hover:bg-slate-50">
                {inner}
              </Link>
            ) : (
              <span className="relative flex min-h-9 items-center gap-2 px-2 text-sm">{inner}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
