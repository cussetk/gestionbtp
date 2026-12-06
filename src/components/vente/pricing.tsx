"use client";

/** Trois formules, bascule mensuel / annuel ; sur téléphone, carrousel centré sur la formule conseillée. */
import { useEffect, useRef, useState } from "react";
import Link from "@/components/link";
import { Icon } from "@/components/ui";
import { ANNUAL_MONTHS_PAID, euros, PLAN_OFFERS, yearlyCents, type BillingCycle } from "@/lib/offer";

export function Pricing() {
  const [cycle, setCycle] = useState<BillingCycle>("mensuel");
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = track.current;
    const featured = el?.querySelector<HTMLElement>("[data-featured]");
    if (el && featured && el.scrollWidth > el.clientWidth) el.scrollLeft = featured.offsetLeft - (el.clientWidth - featured.clientWidth) / 2;
  }, []);

  return (
    <div>
      <div className="mx-auto flex w-fit rounded-full bg-white/[0.06] p-1 ring-1 ring-white/15" role="radiogroup" aria-label="Rythme de paiement">
        {(["mensuel", "annuel"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={cycle === c}
            onClick={() => setCycle(c)}
            className={`min-h-11 rounded-full px-5 text-sm font-bold transition-colors ${cycle === c ? "bg-white text-[#07141c]" : "text-white/80"}`}
          >
            {c === "mensuel" ? "Mensuel" : `Annuel, ${12 - ANNUAL_MONTHS_PAID} mois offerts`}
          </button>
        ))}
      </div>

      <div ref={track} className="pricing-track -mx-4 mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-6 pt-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:items-center lg:gap-6 lg:overflow-visible lg:px-0">
        {PLAN_OFFERS.map((p, idx) => {
          const perMonth = cycle === "annuel" ? Math.round(yearlyCents(p) / 12) : p.monthlyCents;
          return (
            <article
              key={p.key}
              data-featured={p.featured ? "" : undefined}
              className={`price-card relative w-[84%] shrink-0 snap-center rounded-3xl p-6 sm:w-[60%] lg:w-auto ${p.featured ? "edge-glow price-featured lg:py-10" : "glass"}`}
            >
              {p.featured && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-copper-300 px-3 py-1 text-xs font-bold text-[#07141c] shadow-[0_0_24px_rgba(226,180,138,0.6)]">
                  Conseillé
                </span>
              )}
              <h3 className="font-display text-3xl font-bold text-white">{p.name}</h3>
              <p className="mt-1 min-h-12 text-white/70">{p.pitch}</p>
              <p className="mt-4 flex items-baseline gap-1 text-white">
                <span className="font-display text-6xl font-bold tabular-nums">{euros(perMonth)}</span>
                <span className="text-white/70">€ HT/mois</span>
              </p>
              <p className="mt-1 min-h-6 text-sm text-white/60">
                {cycle === "annuel" ? `soit ${euros(yearlyCents(p))} € HT par an au lieu de ${euros(p.monthlyCents * 12)} €` : "sans engagement"}
              </p>
              <p className="mt-4 rounded-xl bg-white/[0.06] px-3 py-2 text-sm text-white/90 ring-1 ring-white/10">
                <span className="font-bold">
                  {p.usersIncluded} utilisateur{p.usersIncluded > 1 ? "s" : ""} inclus
                </span>
                , puis {euros(p.extraUserCents).replace(",00", "")} € HT par compte en plus
              </p>
              <Link
                href="/inscription"
                className={`mt-5 flex min-h-12 items-center justify-center rounded-xl font-bold ${p.featured ? "bg-copper-300 text-[#07141c]" : "bg-white/10 text-white ring-1 ring-white/20"}`}
              >
                Essayer {p.name} gratuitement
              </Link>
              <p className="mt-6 text-sm font-bold text-white/60">{idx === 0 ? "Inclus :" : `Tout ${PLAN_OFFERS[idx - 1].name}, plus :`}</p>
              <ul className="mt-3 space-y-2.5">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5 text-white/90">
                    <Icon name="check" className={`mt-0.5 size-5 shrink-0 ${p.featured ? "text-copper-300" : "text-emerald-400"}`} />
                    {f}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </div>
  );
}
