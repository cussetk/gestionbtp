"use client";

import { useState, useSyncExternalStore } from "react";
import { euros } from "@/lib/catalog";
import { marginBreakdown, marginLevel, maxDiscountBp, type Breakdown, type MarginLine } from "@/lib/margin";
import { Icon, cx } from "../ui";

const TARGET_KEY = "ct-marge-visee";
const DEFAULT_TARGET_BP = 3000;

function readTarget(): number {
  try {
    const v = Number(window.localStorage.getItem(TARGET_KEY));
    return Number.isFinite(v) && v > 0 && v < 10000 ? v : DEFAULT_TARGET_BP;
  } catch {
    return DEFAULT_TARGET_BP;
  }
}
const listeners = new Set<() => void>();
let memo: number | null = null;
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function writeTarget(bp: number) {
  try {
    window.localStorage.setItem(TARGET_KEY, String(bp));
  } catch {
    /* stockage indisponible : la valeur vit le temps de la page */
  }
  memo = bp;
  listeners.forEach((l) => l());
}
const getTarget = () => (memo ??= readTarget());

/** Marge visée (taux de marque), mémorisée sur l'appareil. */
export function useMarginTarget(): number {
  return useSyncExternalStore(subscribe, getTarget, () => DEFAULT_TARGET_BP);
}

/** 2845 → « 28,5 % » */
export function pct(bp: number | null): string {
  if (bp === null) return "—";
  return `${(bp / 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

const LEVEL = {
  bon: { text: "Objectif atteint", icon: "check", chip: "bg-emerald-50 text-emerald-800 ring-emerald-200", bar: "bg-emerald-500" },
  moyen: { text: "Sous l'objectif", icon: "clock", chip: "bg-amber-50 text-amber-900 ring-amber-200", bar: "bg-amber-500" },
  faible: { text: "Marge faible", icon: "ban", chip: "bg-red-50 text-red-800 ring-red-200", bar: "bg-red-500" },
} as const;

const SLIDER_MAX_BP = 5000;

/**
 * Rentabilité du devis en direct : marge, ventilation, et remise globale réglable
 * en voyant la marge bouger. Visible seulement avec le droit « prix d'achat ».
 */
export function MarginPanel({
  lines,
  discountCents,
  remiseBp,
  onRemise,
}: {
  lines: MarginLine[];
  /** Remise globale (options « avant TVA ») déjà calculée par le moteur de prix. */
  discountCents: number;
  /** Remise globale en % pilotée par le curseur (null : aucune, ou saisie en montant). */
  remiseBp: number | null;
  onRemise: (bp: number) => void;
}) {
  const target = useMarginTarget();
  const [by, setBy] = useState<Breakdown>("nature");
  const [targetInput, setTargetInput] = useState<string | null>(null);
  const { rows, total } = marginBreakdown(lines, discountCents, by);
  const level = marginLevel(total.rateBp, target);
  const L = LEVEL[level];
  const maxBp = maxDiscountBp(total.grossSaleCents, total.costCents, target);
  const known = lines.length - total.unknownCost;
  const slider = Math.min(SLIDER_MAX_BP, remiseBp ?? 0);
  const safeStop = Math.min(100, (maxBp / SLIDER_MAX_BP) * 100);

  if (lines.length === 0) return null;

  const costShare = total.saleCents > 0 ? Math.min(100, Math.max(0, (total.costCents / total.saleCents) * 100)) : 0;

  return (
    <section aria-labelledby="marge-titre" className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6" data-testid="margin-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="marge-titre" className="text-[17px] font-bold">
          Rentabilité
        </h2>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Marge visée
          <span className="relative">
            <input
              className="input min-h-9 w-20 py-1 pr-7 text-right tabular-nums"
              inputMode="decimal"
              aria-label="Marge visée en pourcentage du prix de vente"
              value={targetInput ?? String(target / 100).replace(".", ",")}
              onChange={(e) => {
                setTargetInput(e.target.value);
                const v = Number(e.target.value.replace(",", "."));
                if (Number.isFinite(v) && v > 0 && v < 100) writeTarget(Math.round(v * 100));
              }}
              onBlur={() => setTargetInput(null)}
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400">%</span>
          </span>
        </label>
      </div>

      {/* Chiffres clés */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Kpi label="Vente HT" value={euros(total.saleCents)} hint={total.discountCents > 0 ? `après ${euros(total.discountCents)} de remise` : undefined} />
        <Kpi label="Coût d'achat" value={euros(total.costCents)} hint={total.coefficient ? `coef. ${total.coefficient.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}` : undefined} />
        <Kpi label="Marge" value={euros(total.marginCents)} strong testId="margin-total" />
        <div>
          <p className="text-sm text-slate-500">Taux de marque</p>
          <p className="text-[22px] font-bold tabular-nums" data-testid="margin-rate">
            {pct(total.rateBp)}
          </p>
          <span className={cx("mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ring-1", L.chip)}>
            <Icon name={L.icon} className="size-3.5" />
            {L.text}
          </span>
        </div>
      </div>

      {/* Barre coût / marge avec repère de l'objectif */}
      <div>
        <div className="relative h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`Coût ${pct(Math.round(costShare * 100))} du prix de vente, marge ${pct(total.rateBp)}`}>
          <div className="absolute inset-y-0 left-0 rounded-l-full bg-slate-400" style={{ width: `${costShare}%` }} />
          <div className={cx("absolute inset-y-0 right-0 rounded-r-full", total.marginCents < 0 ? "bg-red-500" : "bg-brand-500")} style={{ left: `calc(${costShare}% + 2px)` }} />
        </div>
        <div className="relative mt-1 h-4 text-xs text-slate-500">
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${100 - target / 100}%` }}>
            ▲ objectif {pct(target)}
          </span>
        </div>
        <div className="mt-1 flex justify-between text-xs text-slate-500">
          <span>
            <span className="mr-1 inline-block size-2 rounded-full bg-slate-400 align-middle" />
            Coût
          </span>
          <span>
            Marge
            <span className="ml-1 inline-block size-2 rounded-full bg-brand-500 align-middle" />
          </span>
        </div>
      </div>

      {/* Remise globale pilotée par la marge */}
      <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label htmlFor="remise-globale" className="font-bold">
            Remise globale
          </label>
          <span className="text-lg font-bold tabular-nums" data-testid="remise-value">
            {pct(remiseBp ?? 0)}
          </span>
        </div>
        <input
          id="remise-globale"
          type="range"
          min={0}
          max={SLIDER_MAX_BP}
          step={50}
          value={slider}
          onChange={(e) => onRemise(Number(e.target.value))}
          className="range-margin mt-2 w-full"
          style={{
            background: `linear-gradient(to right, var(--color-emerald-400, #34d399) 0 ${safeStop}%, var(--color-red-300, #fca5a5) ${safeStop}% 100%)`,
          }}
          aria-valuetext={`${pct(remiseBp ?? 0)}, marge ${pct(total.rateBp)}`}
        />
        <div className="mt-1 flex justify-between text-xs text-slate-500">
          <span>0 %</span>
          <span>{pct(SLIDER_MAX_BP)}</span>
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
          {total.costCents > 0 ? (
            maxBp > 0 ? (
              <>
                <span>
                  Jusqu&apos;à <strong className="tabular-nums text-ink">{pct(maxBp)}</strong> de remise, la marge reste à {pct(target)} ou plus.
                </span>
                <button type="button" onClick={() => onRemise(Math.floor(maxBp / 50) * 50)} className="min-h-9 rounded-lg px-2 font-bold text-brand-700 hover:bg-brand-50">
                  Appliquer {pct(Math.floor(maxBp / 50) * 50)}
                </button>
              </>
            ) : (
              <span>Sans remise, la marge est déjà sous l&apos;objectif de {pct(target)}.</span>
            )
          ) : (
            <span>Renseignez les coûts d&apos;achat pour savoir jusqu&apos;où remiser.</span>
          )}
          {remiseBp === null && discountCents > 0 && <span>Une remise en montant est déjà saisie : le curseur la remplacera par un pourcentage.</span>}
        </p>
      </div>

      {/* Ventilation */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Ventilation</h3>
          <div role="tablist" aria-label="Ventiler par" className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm">
            {(
              [
                ["nature", "Nature"],
                ["section", "Section"],
                ["ligne", "Ligne"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={by === k}
                onClick={() => setBy(k)}
                className={cx("min-h-9 rounded-md px-3", by === k ? "bg-white font-bold text-ink shadow-sm" : "text-slate-600")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem_7rem_9rem] gap-3 border-b border-slate-200 pb-1 text-xs text-slate-500 sm:grid">
          <span />
          <span className="text-right">Vente HT</span>
          <span className="text-right">Coût</span>
          <span className="text-right">Marge</span>
          <span className="text-right">Taux de marque</span>
        </div>
        <ul className="divide-y divide-slate-100" data-testid="margin-rows">
          {rows.map((r) => {
            const lv = LEVEL[marginLevel(r.rateBp, target)];
            const w = r.rateBp === null ? 0 : Math.max(0, Math.min(100, r.rateBp / 100));
            return (
              <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem_9rem] sm:items-center">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.label}</span>
                  {r.unknownCost > 0 && (
                    <span className="block text-xs text-amber-800">
                      {r.unknownCost === 1 ? "1 ligne sans coût d'achat" : `${r.unknownCost} lignes sans coût d'achat`}
                    </span>
                  )}
                </span>
                <span className="text-right tabular-nums sm:block">
                  <span className="text-xs text-slate-500 sm:hidden">Vente </span>
                  {euros(r.saleCents)}
                </span>
                <span className="col-span-2 flex justify-between text-sm text-slate-600 sm:hidden">
                  <span>Coût {euros(r.costCents)}</span>
                  <span>Marge {euros(r.marginCents)}</span>
                </span>
                <span className="hidden text-right tabular-nums text-slate-600 sm:block">{euros(r.costCents)}</span>
                <span className="hidden text-right tabular-nums sm:block">{euros(r.marginCents)}</span>
                <span className="col-span-2 flex items-center gap-2 sm:col-span-1">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className={cx("block h-full rounded-full", lv.bar)} style={{ width: `${w}%` }} />
                  </span>
                  <span className="w-14 text-right text-sm font-bold tabular-nums">{pct(r.rateBp)}</span>
                </span>
              </li>
            );
          })}
        </ul>
        {total.unknownCost > 0 && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {known === 0 ? "Aucune ligne n'a de coût d'achat" : `${total.unknownCost} ligne${total.unknownCost > 1 ? "s" : ""} sans coût d'achat`} : la marge affichée est surestimée. Saisissez le coût sur la ligne, ou le prix d&apos;achat dans le catalogue.
          </p>
        )}
      </div>
    </section>
  );
}

function Kpi({ label, value, hint, strong, testId }: { label: string; value: string; hint?: string; strong?: boolean; testId?: string }) {
  return (
    <div>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cx("tabular-nums", strong ? "text-[22px] font-bold" : "text-lg font-bold")} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
