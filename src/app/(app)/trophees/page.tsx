import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireActiveSession } from "@/lib/session";
import { trophyPage } from "@/server/trophies";
import { CA_TROPHIES, QUALITY_TROPHIES, TIER_COLORS, quarterLabel, type TrophyDef } from "@/lib/trophies";
import { ShareTrophy } from "@/components/trophies/share-button";
import { PageHeader, SectionTitle, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Mes trophées" };

const euros = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR")} €`;

function Medal({ def, earned }: { def: TrophyDef; earned: boolean }) {
  const c = TIER_COLORS[def.tier];
  return (
    <span
      className={cx(
        "grid size-20 shrink-0 place-items-center overflow-hidden rounded-full text-center font-extrabold leading-tight ring-4",
        def.short.length > 9 ? "text-[11px]" : "text-sm",
        earned ? "shadow-md ring-white" : "bg-slate-100 text-slate-400 ring-slate-50",
      )}
      style={earned ? { background: `linear-gradient(135deg, ${c.from}, ${c.to})`, color: c.ink } : undefined}
    >
      <span className="break-words px-2.5">{def.short}</span>
    </span>
  );
}

export default async function TrophiesPage() {
  const session = await requireActiveSession();
  if (session.role !== "proprietaire") redirect("/tableau-de-bord");
  const { stats, list, progress } = await trophyPage(session.orgId, session.orgTimezone);
  const have = new Map(list.map((t) => [`${t.key}:${t.year}`, t]));
  const quality = (key: string) => list.find((t) => t.key === key);
  return (
    <>
      <PageHeader title="Mes trophées" subtitle="Privés : vous seul les voyez, et vous choisissez de les partager." />

      <section className="relative overflow-hidden rounded-3xl bg-glacier-950 p-5 text-white shadow-lg md:p-6" data-testid="trophy-progress">
        <p className="text-sm text-white/60">Facturé HT avec ClimTerrain en {stats.year}</p>
        <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight">{euros(stats.revenueYearCents)}</p>
        {progress.next ? (
          <>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuenow={Math.round(progress.ratio * 100)} aria-valuemax={100} aria-label={`Vers ${progress.next.label}`}>
              <div className="h-full rounded-full" style={{ width: `${progress.ratio * 100}%`, background: `linear-gradient(90deg, ${TIER_COLORS[progress.next.tier].from}, ${TIER_COLORS[progress.next.tier].to})` }} />
            </div>
            <p className="mt-2 text-sm text-white/80">
              Encore <b>{euros(progress.next.amountCents! - stats.revenueYearCents)}</b> pour le palier {progress.next.short}.
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-white/80">Tous les paliers de l&apos;année sont atteints. Chapeau.</p>
        )}
        <p className="mt-3 text-xs text-white/50">Factures et acomptes émis, moins les avoirs. Les paliers repartent de zéro chaque 1er janvier.</p>
      </section>

      <SectionTitle>Paliers {stats.year}</SectionTitle>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="trophies-ca">
        {CA_TROPHIES.map((def) => {
          const t = have.get(`${def.key}:${stats.year}`);
          return (
            <li key={def.key} className={cx("flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-line", !t && "opacity-70")} data-earned={t ? "1" : "0"}>
              <Medal def={def} earned={!!t} />
              <div className="min-w-0 flex-1">
                <p className="font-bold">{def.label}</p>
                <p className="text-xs text-slate-500">{t ? `Obtenu le ${t.achievedAt.toLocaleDateString("fr-FR", { timeZone: session.orgTimezone })}` : TIER_COLORS[def.tier].label}</p>
                {t && (
                  <div className="mt-2">
                    <ShareTrophy href={`/trophees/carte?k=${def.key}&y=${stats.year}`} filename={`trophee-${def.key}-${stats.year}.png`} text={`${session.orgName} : ${def.label} avec ClimTerrain en ${stats.year} !`} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <SectionTitle>Trophées de qualité</SectionTitle>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="trophies-quality">
        {QUALITY_TROPHIES.map((def) => {
          const t = quality(def.key);
          const progressText =
            def.key === "interventions_100" ? `${Math.min(100, stats.interventionsDone)} / 100` : def.key === "contrats_20" ? `${Math.min(20, stats.activeContracts)} / 20` : null;
          return (
            <li key={def.key} className={cx("flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-line", !t && "opacity-70")} data-earned={t ? "1" : "0"}>
              <Medal def={def} earned={!!t} />
              <div className="min-w-0 flex-1">
                <p className="font-bold">{def.label}</p>
                <p className="text-xs text-slate-500">
                  {t ? `Obtenu${t.year ? ` (${quarterLabel(t.year)})` : ""} le ${t.achievedAt.toLocaleDateString("fr-FR", { timeZone: session.orgTimezone })}` : (progressText ?? def.hint)}
                </p>
                {t && (
                  <div className="mt-2">
                    <ShareTrophy href={`/trophees/carte?k=${def.key}&y=${t.year}`} filename={`trophee-${def.key}.png`} text={`${session.orgName} : ${def.label} avec ClimTerrain !`} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
