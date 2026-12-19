import type { Metadata } from "next";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { getTemplates, prospectionDashboard } from "@/server/prospects";
import { requestOrigin } from "@/lib/origin";
import { localDate } from "@/lib/dates";
import { eurosShort } from "@/lib/billing";
import { PROSPECT_STAGES } from "@/lib/prospects";
import { ContactButtons, DueLabel, PriorityDot, StageChip, stageColor, templateLink } from "@/components/admin/prospect-ui";
import { GoalForm } from "@/components/admin/prospect-forms";
import { Panel } from "@/components/admin/admin-ui";
import { EmptyState, Icon, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Prospection" };

export default async function ProspectionHome() {
  await requireAdmin("prospection");
  const today = localDate("America/Guadeloupe");
  const [d, templates, origin] = await Promise.all([prospectionDashboard(today), getTemplates(), requestOrigin()]);
  const signup = `${origin}/inscription`;
  const progress = Math.min(1, d.signedTotal / Math.max(1, d.goal));
  const funnelMax = Math.max(1, ...d.funnel.filter((f) => f.key !== "perdu").map((f) => f.count));
  const first = d.next;
  const firstTemplate = first ? templates.find((t) => t.key === (first.stage === "nouveau" ? "premier_contact" : "relance")) : null;

  if (d.total === 0) {
    return (
      <EmptyState
        title="Votre prospection commence ici"
        actions={[
          { href: "/admin/prospection/nouveau", label: "Ajouter un prospect", primary: true },
          { href: "/admin/prospection/importer", label: "Importer une liste" },
        ]}
      >
        Ajoutez les climaticiens à contacter, ou importez une liste (annuaire, fichier Excel) : ClimTerrain vous dira chaque jour qui appeler.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* Le prochain appel : la seule chose à faire maintenant. */}
        <section className="relative overflow-hidden rounded-2xl bg-slate-900 p-5 text-white shadow-lg" data-testid="next-call">
          <p className="text-sm font-medium text-white/60">{first ? "Prochain appel" : "À jour"}</p>
          {first ? (
            <>
              <Link href={`/admin/prospection/${first.id}`} className="mt-1 block text-2xl font-bold leading-tight hover:underline">
                {first.company}
              </Link>
              <p className="mt-1 text-white/80">
                {[first.contactName, first.city, first.phone].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-2 text-sm text-white/70">
                {first.nextAction ?? "Premier contact"}
                {first.nextActionOn && first.nextActionOn < today ? " · en retard" : ""}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {first.phone && (
                  <a href={`tel:${first.phone.replace(/\s/g, "")}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-5 font-bold text-slate-900">
                    <Icon name="phone" className="size-5" /> Appeler
                  </a>
                )}
                {firstTemplate && templateLink(firstTemplate, first, signup) && (
                  <a href={templateLink(firstTemplate, first, signup)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#1f8f4e] px-5 font-bold text-white">
                    <Icon name="whatsapp" className="size-5" /> {firstTemplate.label}
                  </a>
                )}
                <Link href={`/admin/prospection/${first.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl px-4 font-bold text-white/90 ring-1 ring-white/30">
                  Noter l&apos;échange
                </Link>
              </div>
            </>
          ) : (
            <p className="mt-1 text-lg">Aucun appel en retard ni prévu aujourd&apos;hui.</p>
          )}
          <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-white/15 pt-4 text-center">
            <div>
              <dt className="text-xs text-white/60">En retard</dt>
              <dd className={cx("text-2xl font-bold tabular-nums", d.late > 0 && "text-red-300")}>{d.late}</dd>
            </div>
            <div>
              <dt className="text-xs text-white/60">Aujourd&apos;hui</dt>
              <dd className="text-2xl font-bold tabular-nums">{d.today}</dd>
            </div>
            <div>
              <dt className="text-xs text-white/60">Sans suite prévue</dt>
              <dd className={cx("text-2xl font-bold tabular-nums", d.noNext > 0 && "text-amber-300")}>{d.noNext}</dd>
            </div>
          </dl>
        </section>

        <Panel title="Objectif">
          <div className="flex items-end gap-3" data-testid="goal">
            <p className="text-5xl font-bold tabular-nums leading-none tracking-tight">{d.signedTotal}</p>
            <p className="pb-1 text-slate-500">
              client{d.signedTotal > 1 ? "s" : ""} signé{d.signedTotal > 1 ? "s" : ""} sur {d.goal}
            </p>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={d.signedTotal} aria-valuemax={d.goal} aria-label="Avancement de l'objectif">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress * 100}%` }} />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Signés ce mois</dt>
              <dd className="font-bold tabular-nums">{d.signedMonth}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">En cours</dt>
              <dd className="font-bold tabular-nums">{d.active}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Potentiel / mois</dt>
              <dd className="font-bold tabular-nums">{eurosShort(d.potentialMrr)}</dd>
            </div>
          </dl>
          <div className="mt-4 border-t border-slate-100 pt-3">
            <GoalForm goal={d.goal} />
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Panel title="Entonnoir" action={<Link href="/admin/prospection/pipeline" className="text-sm font-medium text-brand-700">Pipeline</Link>}>
          <ul className="space-y-2" data-testid="funnel">
            {PROSPECT_STAGES.map((s) => {
              const n = d.funnel.find((f) => f.key === s.key)?.count ?? 0;
              return (
                <li key={s.key}>
                  <Link href={`/admin/prospection/liste?etape=${s.key}`} className="grid grid-cols-[8rem_minmax(0,1fr)_2rem] items-center gap-2 text-sm">
                    <span className="truncate text-slate-600">{s.label}</span>
                    <span className="h-6 rounded-md bg-slate-100 p-0">
                      <span className="block h-full rounded-md" style={{ background: stageColor(s.key), width: `${Math.min(100, Math.max(n ? 4 : 0, (n / funnelMax) * 100))}%` }} />
                    </span>
                    <span className="text-right font-bold tabular-nums">{n}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel title="À relancer cette semaine" action={<Link href="/admin/prospection/liste?echeance=semaine" className="text-sm font-medium text-brand-700">Tout voir</Link>}>
          {d.dueList.length === 0 ? (
            <p className="text-sm text-slate-500">Rien de prévu dans les 7 prochains jours.</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="due-list">
              {d.dueList.map((p) => (
                <li key={p.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center">
                  <Link href={`/admin/prospection/${p.id}`} className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{p.company}</span>
                      <StageChip stage={p.stage} />
                      <PriorityDot priority={p.priority} />
                    </span>
                    <DueLabel on={p.nextActionOn} today={today} action={p.nextAction} />
                  </Link>
                  <ContactButtons phone={p.phone} email={null} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
