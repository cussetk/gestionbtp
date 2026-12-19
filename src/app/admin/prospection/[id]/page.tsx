import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { getProspect, getTemplates, matchingOrgs, orgOptions } from "@/server/prospects";
import { deleteProspectAction, linkProspectOrgAction, moveProspectAction, snoozeProspectAction } from "@/app/admin/gestion-actions";
import { requestOrigin } from "@/lib/origin";
import { formatDateTime, localDate } from "@/lib/dates";
import { ACTIVITY_KINDS, PROSPECT_STAGES, nextStage } from "@/lib/prospects";
import { planByKey } from "@/lib/offer";
import { eurosShort, statusLabel } from "@/lib/billing";
import { ContactButtons, DueLabel, PriorityDot, StageChip, templateLink } from "@/components/admin/prospect-ui";
import { QuickLog } from "@/components/admin/prospect-forms";
import { Panel } from "@/components/admin/admin-ui";
import { SubmitButton } from "@/components/submit-button";
import { Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Prospect" };

const KIND_ICON: Record<string, "phone" | "whatsapp" | "mail" | "eye" | "calendar" | "edit" | "funnel"> = {
  appel: "phone",
  whatsapp: "whatsapp",
  email: "mail",
  demo: "eye",
  rdv: "calendar",
  note: "edit",
  etape: "funnel",
};

export default async function ProspectPage({ params }: PageProps<"/admin/prospection/[id]">) {
  await requireAdmin("prospection");
  const { id } = await params;
  const data = await getProspect(id);
  if (!data) notFound();
  const { prospect: p, activities, org } = data;
  const today = localDate("America/Guadeloupe");
  const [templates, origin, matches, options] = await Promise.all([getTemplates(), requestOrigin(), org ? [] : matchingOrgs(p), org ? [] : orgOptions()]);
  const signup = `${origin}/inscription`;
  const next = nextStage(p.stage);
  const plan = p.planKey ? planByKey(p.planKey) : null;

  return (
    <>
      <PageHeader
        back="/admin/prospection/liste"
        title={p.company}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StageChip stage={p.stage} />
            <PriorityDot priority={p.priority} />
            {[p.city, p.trade, p.size].filter(Boolean).join(" · ")}
          </span>
        }
        action={
          <Link href={`/admin/prospection/${p.id}/modifier`} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-brand-700 hover:bg-brand-50">
            <Icon name="edit" className="size-4" /> Modifier
          </Link>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <div className="min-w-0 space-y-4">
          <Panel title={p.contactName ?? "Contact"}>
            <p className="mb-3 text-sm text-slate-600">{[p.phone, p.email].filter(Boolean).join(" · ") || "Pas de coordonnées"}</p>
            <ContactButtons phone={p.phone} email={p.email} size="lg" />
            <div className="mt-4 rounded-xl bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Prochaine action</p>
              <p className="font-semibold">{p.nextAction ?? "—"}</p>
              <DueLabel on={p.nextActionOn} today={today} />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[
                  { d: 1, l: "+1 jour" },
                  { d: 3, l: "+3 jours" },
                  { d: 7, l: "+1 semaine" },
                ].map((x) => (
                  <form key={x.d} action={snoozeProspectAction}>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="days" value={x.d} />
                    <button type="submit" className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100">
                      {x.l}
                    </button>
                  </form>
                ))}
              </div>
            </div>
          </Panel>

          <Panel title="Noter un échange">
            <QuickLog id={p.id} nextAction={p.nextAction} nextActionOn={p.nextActionOn} today={today} />
          </Panel>

          <Panel title="Historique">
            {activities.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun échange pour l&apos;instant.</p>
            ) : (
              <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-slate-200" data-testid="timeline">
                {activities.map((a) => (
                  <li key={a.id} className="relative flex gap-3">
                    <span className={cx("z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-white", a.kind === "etape" ? "bg-slate-100 text-slate-500" : "bg-brand-50 text-brand-700")}>
                      <Icon name={KIND_ICON[a.kind] ?? "edit"} className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="text-xs text-slate-500">
                        <b className="text-slate-700">{ACTIVITY_KINDS[a.kind as keyof typeof ACTIVITY_KINDS] ?? a.kind}</b> · {formatDateTime(a.at)}
                        {a.adminName ? ` · ${a.adminName}` : ""}
                      </p>
                      {a.text && <p className="mt-0.5 whitespace-pre-line text-sm">{a.text}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        <aside className="min-w-0 space-y-4">
          <Panel title="Étape">
            <div className="grid grid-cols-2 gap-1.5">
              {PROSPECT_STAGES.map((s) => (
                <form key={s.key} action={moveProspectAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="stage" value={s.key} />
                  <button
                    type="submit"
                    disabled={s.key === p.stage}
                    className={cx(
                      "min-h-10 w-full rounded-lg px-2 text-sm font-semibold ring-1",
                      s.key === p.stage ? "bg-slate-900 text-white ring-slate-900" : s.key === next ? "bg-brand-50 text-brand-800 ring-brand-200" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50",
                    )}
                  >
                    {s.label}
                  </button>
                </form>
              ))}
            </div>
            {p.lostReason && p.stage === "perdu" && <p className="mt-2 text-sm text-slate-600">Motif : {p.lostReason}</p>}
          </Panel>

          <Panel title="Messages prêts à envoyer">
            <ul className="space-y-1.5">
              {templates.map((t) => {
                const href = templateLink(t, p, signup);
                return (
                  <li key={t.key}>
                    {href ? (
                      <a
                        href={href}
                        target={t.channel === "whatsapp" ? "_blank" : undefined}
                        rel="noopener noreferrer"
                        className="flex min-h-11 items-center gap-3 rounded-xl px-3 ring-1 ring-slate-200 hover:bg-slate-50"
                      >
                        <Icon name={t.channel === "whatsapp" ? "whatsapp" : "mail"} className={cx("size-4", t.channel === "whatsapp" ? "text-[#1f8f4e]" : "text-slate-500")} />
                        <span className="flex-1 text-sm font-semibold">{t.label}</span>
                        <Icon name="chevron" className="size-4 text-slate-400" />
                      </a>
                    ) : (
                      <span className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm text-slate-400 ring-1 ring-slate-100">
                        <Icon name={t.channel === "whatsapp" ? "whatsapp" : "mail"} className="size-4" />
                        {t.label} : {t.channel === "whatsapp" ? "pas de téléphone" : "pas d'e-mail"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-slate-500">S&apos;ouvre dans WhatsApp ou votre messagerie : rien n&apos;est envoyé sans vous. Pensez à noter l&apos;échange ensuite.</p>
          </Panel>

          <Panel title="Espace ClimTerrain">
            {org ? (
              <div className="space-y-1 text-sm" data-testid="linked-org">
                <Link href={`/admin/${org.id}`} className="font-bold text-brand-700">
                  {org.name}
                </Link>
                <p className="text-slate-600">
                  {org.subStatus ? `${statusLabel(org.subStatus)}${org.mrr ? ` · ${eurosShort(org.mrr)}/mois` : ""}` : org.plan === "essai" ? `Essai${org.trialEndsOn ? ` jusqu'au ${org.trialEndsOn.split("-").reverse().join("/")}` : ""}` : `Formule ${org.plan}`}
                </p>
                <form action={linkProspectOrgAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="orgId" value="" />
                  <button type="submit" className="text-xs font-medium text-slate-500 underline-offset-2 hover:underline">
                    Délier
                  </button>
                </form>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-slate-600">Quand il crée son espace, reliez-le : vous suivrez son essai et son abonnement d&apos;ici.</p>
                {matches.length > 0 && (
                  <ul className="space-y-1.5">
                    {matches.map((m) => (
                      <li key={m.id}>
                        <form action={linkProspectOrgAction} className="flex items-center gap-2 rounded-xl bg-emerald-50 p-2 ring-1 ring-emerald-200">
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="orgId" value={m.id} />
                          <span className="min-w-0 flex-1 truncate font-medium text-emerald-950">{m.name}</span>
                          <SubmitButton className="min-h-9 px-3 text-sm" pendingLabel="…">
                            Relier
                          </SubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
                {options.length > 0 && (
                  <form action={linkProspectOrgAction} className="flex gap-2">
                    <input type="hidden" name="id" value={p.id} />
                    <select name="orgId" className="input min-h-10 flex-1 py-1.5 text-sm" aria-label="Espace à relier" defaultValue="">
                      <option value="" disabled>
                        Choisir un espace…
                      </option>
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                    <SubmitButton variant="secondary" className="min-h-10 px-3 text-sm" pendingLabel="…">
                      Relier
                    </SubmitButton>
                  </form>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Fiche">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              {[
                ["Formule visée", plan ? `${plan.name}${p.usersEstimate ? ` · ${p.usersEstimate} util.` : ""}` : "—"],
                ["Source", p.source ?? "—"],
                ["SIREN", p.siren ?? "—"],
                ["Site", p.website ?? "—"],
              ].map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-slate-500">{k}</dt>
                  <dd className="truncate">{v}</dd>
                </div>
              ))}
            </dl>
            {p.notes && <p className="mt-3 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm">{p.notes}</p>}
            <form action={deleteProspectAction} className="mt-3 border-t border-slate-100 pt-3">
              <input type="hidden" name="id" value={p.id} />
              <SubmitButton variant="ghost" className="min-h-9 px-0 text-sm text-red-700" pendingLabel="…" confirm={`Supprimer ${p.company} de la prospection ?`}>
                Supprimer ce prospect
              </SubmitButton>
            </form>
          </Panel>
        </aside>
      </div>
    </>
  );
}
