import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { getPipeline, STAGES, type PipelineCard, type Stage } from "@/server/pipeline";
import { PageHeader, cx } from "@/components/ui";
import { FollowUpButton } from "@/components/pipeline/follow-up";
import { BoardScroller } from "@/components/pipeline/board-scroller";

export const metadata: Metadata = { title: "Pipeline des devis" };

const STAGE_TONE: Record<Stage, string> = {
  a_valider: "bg-slate-400",
  envoye: "bg-brand-500",
  expire: "bg-amber-500",
  signe: "bg-emerald-500",
  facture: "bg-emerald-700",
  perdu: "bg-slate-300",
};

function ago(n: number) {
  if (n <= 0) return "aujourd'hui";
  if (n === 1) return "hier";
  return `il y a ${n} j`;
}

function meta(c: PipelineCard): string {
  switch (c.stage) {
    case "a_valider":
      return `Créé ${ago(c.ageDays)}`;
    case "envoye":
      return `Envoyé ${ago(c.ageDays)}${c.validUntil ? `, valable jusqu'au ${formatIsoDate(c.validUntil, "medium")}` : ""}`;
    case "expire":
      return `Expiré le ${formatIsoDate(c.validUntil, "medium")}`;
    case "signe":
      return c.respondedOn ? `Signé le ${formatIsoDate(c.respondedOn, "medium")}` : "Signé";
    case "facture":
      return "Facture finale émise";
    case "perdu":
      return c.respondedOn ? `Refusé le ${formatIsoDate(c.respondedOn, "medium")}` : "Refusé";
  }
}

export default async function PipelinePage() {
  const session = await requirePermission("devis.voir");
  const p = await getPipeline(toCtx(session));
  const { stats } = p;
  const kpis = [
    { label: "En jeu", value: euros(stats.openHtCents), sub: `${stats.openCount} devis envoyé${stats.openCount > 1 ? "s" : ""}, HT` },
    { label: "Taux de signature", value: stats.signRate === null ? "—" : `${Math.round(stats.signRate * 100)} %`, sub: `${stats.issuedCount} affaire${stats.issuedCount > 1 ? "s" : ""} en 90 jours (versions comptées une fois)` },
    { label: "Délai de signature", value: stats.averageDelayDays === null ? "—" : `${stats.averageDelayDays} j`, sub: "en moyenne, entre envoi et signature" },
    { label: "Relances du jour", value: String(stats.followUpsDue), sub: "prévues aujourd'hui ou en retard" },
  ];
  return (
    <>
      <PageHeader title="Pipeline des devis" subtitle="Où en est chaque devis, et qui relancer" primary={{ href: "/devis/nouveau", label: "Nouveau devis" }} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-line">
            <p className="text-sm text-slate-500">{k.label}</p>
            <p className="text-2xl font-bold tabular-nums text-ink">{k.value}</p>
            <p className="text-xs text-slate-500">{k.sub}</p>
          </div>
        ))}
      </div>

      <BoardScroller stages={STAGES.map((s) => ({ key: s.key, label: s.label, count: p.cards.filter((c) => c.stage === s.key).length }))}>
        {STAGES.map((s) => {
          const cards = p.cards
            .filter((c) => c.stage === s.key)
            .sort((a, b) => (a.followUpOn ?? "9999").localeCompare(b.followUpOn ?? "9999") || b.ageDays - a.ageDays);
          const total = cards.reduce((t, c) => t + c.htCents, 0);
          return (
            <section key={s.key} id={s.key} aria-labelledby={`h-${s.key}`} className="flex w-[82vw] max-w-80 shrink-0 snap-start scroll-mt-24 scroll-ml-4 flex-col rounded-2xl bg-slate-100 p-2 sm:w-72">
              <header className="px-2 pb-2 pt-1">
                <h2 id={`h-${s.key}`} className="flex items-center gap-2 font-bold text-ink">
                  <span className={cx("size-2.5 rounded-full", STAGE_TONE[s.key])} aria-hidden="true" />
                  {s.label}
                  <span className="ml-auto text-sm font-medium tabular-nums text-slate-500">{cards.length}</span>
                </h2>
                <p className="text-xs text-slate-500">
                  {cards.length ? `${euros(total)} HT` : s.hint}
                </p>
              </header>
              <ul className="space-y-2">
                {cards.map((c) => (
                  <li key={c.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-line">
                    <Link href={`/documents/${c.id}`} className="block">
                      {/* Seul l'objet peut être rogné : client, numéro et montant restent entiers. */}
                      <span className="flex flex-wrap items-baseline gap-x-2 whitespace-nowrap">
                        <span className="text-sm font-bold text-slate-600">{c.number ?? "Brouillon"}</span>
                        <span className="num ml-auto text-base">{euros(c.htCents)} HT</span>
                      </span>
                      <span className="block whitespace-nowrap font-bold text-ink">{c.clientName}</span>
                      <span className="block truncate text-sm text-slate-600">{c.subject ?? "Sans objet"}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">{meta(c)}</span>
                    </Link>
                    {c.versions.length > 1 && (
                      <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2" aria-label={`${c.versions.length} versions`}>
                        {c.versions.map((v, i) => (
                          <li key={v.id}>
                            <Link
                              href={`/documents/${v.id}`}
                              className={cx("flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-slate-50", v.id === c.id && "font-bold text-ink")}
                            >
                              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
                                {String.fromCharCode(65 + i)}
                              </span>
                              <span className="min-w-0 flex-1 whitespace-nowrap">{v.label || v.number || "Brouillon"}</span>
                              <span className="whitespace-nowrap tabular-nums">{euros(v.htCents)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    {c.followUpNote && <p className="mt-2 rounded-lg bg-slate-50 px-2 py-1.5 text-xs text-slate-700">{c.followUpNote}</p>}
                    {p.canEdit && (c.stage === "a_valider" || c.stage === "envoye" || c.stage === "expire" || c.stage === "signe") && (
                      <div className="mt-2">
                        <FollowUpButton id={c.id} label={c.clientName} on={c.followUpOn} note={c.followUpNote} today={p.today} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </BoardScroller>
    </>
  );
}
