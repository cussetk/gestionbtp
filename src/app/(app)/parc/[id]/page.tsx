import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { loadOr404 } from "@/lib/page-helpers";
import { formatDate, formatIsoDate } from "@/lib/dates";
import { equipmentKindLabel, findFluid, fluidLabel, formatKg, interventionTypeLabel } from "@/lib/fluids";
import { requestOrigin } from "@/lib/origin";
import { getEquipment } from "@/server/equipments";
import { qrSvg } from "@/server/qr";
import { ButtonLink, Card, EmptyState, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { InterventionStatusBadge, LeakBadge } from "@/components/terrain/badges";
import { renewQrAction, setEquipmentStatusAction } from "../actions";

export async function generateMetadata({ params }: PageProps<"/parc/[id]">): Promise<Metadata> {
  const session = await requirePermission("clients.voir");
  const { id } = await params;
  const { equipment: e } = await loadOr404(id, () => getEquipment(toCtx(session), id));
  return { title: [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind) };
}

export default async function EquipmentPage({ params }: PageProps<"/parc/[id]">) {
  const session = await requirePermission("clients.voir");
  const { id } = await params;
  const { equipment: e, client, site, history, today, rule } = await loadOr404(id, () => getEquipment(toCtx(session), id));
  const canEdit = can(session, "parc.modifier");
  const canPlan = can(session, "planning.tous") || can(session, "interventions.realiser");
  const qrUrl = `${await requestOrigin()}/e/${e.qrToken}`;
  const svg = await qrSvg(qrUrl);
  const fluid = findFluid(e.refrigerant);
  const title = [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind);
  const planHref = `/interventions/nouvelle?client=${client.id}${site ? `&site=${site.id}` : ""}&equipement=${e.id}`;

  return (
    <>
      <PageHeader
        back="/parc"
        title={title}
        subtitle={
          <>
            {equipmentKindLabel(e.kind)}
            {e.location ? `, ${e.location}` : ""} chez{" "}
            <Link href={`/clients/${client.id}`} className="font-medium text-brand-700 hover:underline">
              {client.displayName}
            </Link>
            {e.status === "hors_service" && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-700">Hors service</span>}
          </>
        }
        action={
          canEdit && (
            <Link href={`/parc/${e.id}/modifier`} aria-label="Modifier l'équipement" className="grid size-11 shrink-0 place-items-center rounded-full text-brand-700 active:bg-brand-50 lg:hidden">
              <Icon name="edit" />
            </Link>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start">
        <div className="space-y-3">
          <Card className={cx(e.leakOpen && "bg-red-50 ring-red-200")}>
            <p className="text-sm text-slate-500">Contrôle d&apos;étanchéité</p>
            {rule.months ? (
              <p className="text-lg font-bold">Tous les {rule.months} mois</p>
            ) : (
              <p className="text-lg font-bold">Pas de contrôle périodique imposé</p>
            )}
            <p className="text-sm text-slate-600">{rule.reason}</p>
            {rule.detectionRequired && !e.leakDetection && <p className="mt-1 text-sm font-bold text-red-700">Détection permanente des fuites obligatoire pour cette charge.</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <LeakBadge nextOn={e.nextLeakCheckOn} today={today} leakOpen={e.leakOpen} />
              {e.lastLeakCheckOn && <span className="text-sm text-slate-600">Dernier contrôle : {formatIsoDate(e.lastLeakCheckOn, "medium")}</span>}
            </div>
          </Card>

          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px]">
              <dt className="text-slate-500">Fluide</dt>
              <dd>
                {e.refrigerant ? fluidLabel(e.refrigerant) : <span className="text-slate-400">non renseigné</span>}
                {fluid?.composition && <span className="block text-xs text-slate-500">{fluid.composition}</span>}
              </dd>
              <dt className="text-slate-500">Charge</dt>
              <dd>
                {e.chargeGrams != null ? formatKg(e.chargeGrams) : <span className="text-slate-400">non renseignée</span>}
                {rule.tco2e != null && rule.category !== "naturel" && (
                  <span className="block text-xs text-slate-500">{rule.tco2e.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} t éq. CO2 (PRG {rule.gwp?.toLocaleString("fr-FR")})</span>
                )}
              </dd>
              {e.serial && (
                <>
                  <dt className="text-slate-500">N° de série</dt>
                  <dd className="font-mono">{e.serial}</dd>
                </>
              )}
              {e.powerKw && (
                <>
                  <dt className="text-slate-500">Puissance</dt>
                  <dd>{e.powerKw} kW</dd>
                </>
              )}
              {site && (
                <>
                  <dt className="text-slate-500">Lieu</dt>
                  <dd>
                    <Link href={`/sites/${site.id}`} className="text-brand-700 hover:underline">
                      {site.label}, {site.city}
                    </Link>
                  </dd>
                </>
              )}
              <dt className="text-slate-500">Pose</dt>
              <dd>{e.installedOn ? formatIsoDate(e.installedOn) : "—"}</dd>
              {e.warrantyUntil && (
                <>
                  <dt className="text-slate-500">Garantie</dt>
                  <dd className={cx(e.warrantyUntil < today && "text-slate-500")}>jusqu&apos;au {formatIsoDate(e.warrantyUntil)}</dd>
                </>
              )}
              <dt className="text-slate-500">Options</dt>
              <dd>{[e.hermeticallySealed && "hermétiquement scellé", e.leakDetection && "détection permanente des fuites"].filter(Boolean).join(", ") || "—"}</dd>
            </dl>
            {e.notes && <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm text-slate-700">{e.notes}</p>}
          </Card>

          <Card className="flex items-center gap-4">
            <div className="size-28 shrink-0" aria-label="QR code de l'appareil" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
            <div className="min-w-0 space-y-2">
              <p className="text-sm text-slate-600">À coller sur l&apos;appareil : en le scannant, votre client retrouve l&apos;appareil et vous contacte ; vos techniciens ouvrent directement cette fiche.</p>
              <div className="flex flex-wrap gap-2">
                <a href={`/etiquettes?ids=${e.id}`} target="_blank" rel="noopener" className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
                  Imprimer l&apos;étiquette
                </a>
                <a href={`${qrUrl}?apercu=1`} target="_blank" rel="noopener" className="flex min-h-10 items-center px-2 text-sm font-bold text-brand-700">
                  Page vue par le client
                </a>
              </div>
            </div>
          </Card>

          <div className="flex flex-col gap-2">
            {canPlan && e.status === "en_service" && (
              <ButtonLink href={planHref}>
                <Icon name="calendar" /> Planifier une intervention
              </ButtonLink>
            )}
            {canEdit && (
              <span className="hidden lg:contents">
                <ButtonLink href={`/parc/${e.id}/modifier`} variant="secondary">
                  <Icon name="edit" /> Modifier l&apos;équipement
                </ButtonLink>
              </span>
            )}
            {canEdit && (
              <form action={setEquipmentStatusAction}>
                <input type="hidden" name="id" value={e.id} />
                <input type="hidden" name="status" value={e.status === "en_service" ? "hors_service" : "en_service"} />
                <SubmitButton variant="ghost" className="w-full justify-start" confirm={e.status === "en_service" ? "Retirer cet appareil du parc (démonté, remplacé) ?" : undefined}>
                  <Icon name="archive" /> {e.status === "en_service" ? "Mettre hors service" : "Remettre en service"}
                </SubmitButton>
              </form>
            )}
            {canEdit && (
              <form action={renewQrAction}>
                <input type="hidden" name="id" value={e.id} />
                <SubmitButton variant="ghost" className="w-full justify-start text-sm" confirm="L'ancienne étiquette ne fonctionnera plus. Créer un nouveau QR code ?">
                  Nouveau QR code (étiquette perdue)
                </SubmitButton>
              </form>
            )}
          </div>
        </div>

        <div className="mt-6 lg:-mt-6">
          <SectionTitle>Historique des interventions</SectionTitle>
          {history.length === 0 ? (
            <EmptyState title="Aucune intervention">Les interventions sur cet appareil apparaîtront ici.</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {history.map((h) => (
                <li key={h.id}>
                  <Link href={`/interventions/${h.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {interventionTypeLabel(h.type)} : {h.title}
                      </span>
                      <span className="block text-sm text-slate-500">
                        {[
                          h.number,
                          h.finishedAt ? formatDate(h.finishedAt, session.orgTimezone) : h.scheduledStart ? formatDate(h.scheduledStart, session.orgTimezone) : "Non planifiée",
                          h.charged ? `chargé ${formatKg(h.charged)}` : null,
                          h.recovered ? `récupéré ${formatKg(h.recovered)}` : null,
                          h.leakFound ? "fuite constatée" : null,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                      {h.note && <span className="block truncate text-sm text-slate-600">{h.note}</span>}
                    </span>
                    <InterventionStatusBadge status={h.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
