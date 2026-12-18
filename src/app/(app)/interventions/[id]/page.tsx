import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { loadOr404, mapsUrl, wazeUrl } from "@/lib/page-helpers";
import { formatDateTime, formatTime, localDate } from "@/lib/dates";
import { DOC_LABELS, type DocKind } from "@/lib/documents";
import { defaultNatures, equipmentKindLabel, interventionTypeLabel } from "@/lib/fluids";
import { formatPhone, whatsappLink } from "@/lib/text";
import { getClient } from "@/server/clients";
import { finishBlockers, getIntervention, MAX_PHOTOS } from "@/server/interventions";
import { assignmentWarnings } from "@/server/hr";
import { Card, Icon, PageHeader, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { InterventionStatusBadge } from "@/components/terrain/badges";
import { ReportForm, StartButton } from "@/components/terrain/field-report";
import { FieldEquipments } from "@/components/terrain/field-equipments";
import { FinishPanel, PhotosPanel, ShareReport, SignaturePanel } from "@/components/terrain/field-media";
import { cancelInterventionAction } from "../actions";

export async function generateMetadata({ params }: PageProps<"/interventions/[id]">): Promise<Metadata> {
  const session = await requireActiveSession();
  const { id } = await params;
  const d = await loadOr404(id, () => getIntervention(toCtx(session), id));
  return { title: d.intervention.number ?? `${interventionTypeLabel(d.intervention.type)} ${d.client.displayName}` };
}

export default async function InterventionPage({ params }: PageProps<"/interventions/[id]">) {
  const session = await requireActiveSession();
  const ctx = toCtx(session);
  const { id } = await params;
  const d = await loadOr404(id, () => getIntervention(ctx, id));
  const { intervention: i, client, site, timezone: tz } = d;
  const done = i.status === "terminee";
  const sites = d.canFill ? (await getClient(ctx, client.id)).sites.map((s) => ({ id: s.id, label: s.label, city: s.city })) : [];
  const blockers = finishBlockers({
    report: i.report,
    clientAbsent: i.clientAbsent,
    hasSignature: i.hasSignature,
    records: d.equipments.filter((e) => e.record).map((e) => e.record!),
    certificate: d.fluidReady.certificate,
    siret: d.fluidReady.siret,
    detectorId: d.fluidReady.detectorId,
    equipmentsWithoutFluid: d.equipments.filter((e) => e.record && (!e.refrigerant || e.chargeGrams == null)).map((e) => [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind)),
  });
  const warnings =
    !done && i.status !== "annulee" && can(session, "planning.tous")
      ? await assignmentWarnings(ctx, { technicianIds: d.technicians.map((t) => t.id), type: i.type, on: i.scheduledStart ? localDate(tz, i.scheduledStart) : null })
      : [];
  const phone = site?.contactPhone ?? client.phone;
  const wa = whatsappLink(phone);
  const when = i.scheduledStart
    ? `${formatDateTime(i.scheduledStart, tz)}${i.scheduledEnd ? ` – ${formatTime(i.scheduledEnd, tz)}` : ""}`
    : "Pas encore planifiée";

  return (
    <>
      <PageHeader
        back="/planning"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {i.number ?? interventionTypeLabel(i.type)}
            <InterventionStatusBadge status={i.status} />
          </span>
        }
        subtitle={
          <>
            {i.number ? `${interventionTypeLabel(i.type)} : ` : ""}
            {i.title}
            <span className="block">
              <Link href={`/clients/${client.id}`} className="font-medium text-brand-700 hover:underline">
                {client.displayName}
              </Link>
              , {when}
            </span>
          </>
        }
      />

      {warnings.length > 0 && (
        <div className="mb-4 space-y-1.5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200" data-testid="assignment-warnings">
          {warnings.map((w) => (
            <p key={w} className="flex gap-2">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-4">
          {(site || phone) && (
            <Card className="space-y-2">
              {site && (
                <div>
                  <p className="font-bold">{site.label}</p>
                  <p className="text-sm text-slate-600">
                    {site.addressLine1}
                    {site.addressLine2 ? `, ${site.addressLine2}` : ""}, {site.postalCode} {site.city}
                  </p>
                  {site.accessNotes && <p className="mt-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Accès : {site.accessNotes}</p>}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {site && (
                  <>
                    <a href={mapsUrl(site)} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
                      <Icon name="pin" className="size-4" /> Itinéraire
                    </a>
                    <a href={wazeUrl(site)} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
                      Waze
                    </a>
                  </>
                )}
                {phone && (
                  <a href={`tel:${phone}`} className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
                    <Icon name="phone" className="size-4" /> {formatPhone(phone)}
                  </a>
                )}
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
                    <Icon name="whatsapp" className="size-4" /> WhatsApp
                  </a>
                )}
              </div>
            </Card>
          )}

          {i.instructions && (
            <Card className="bg-sky-50 ring-sky-200">
              <p className="mb-1 text-sm font-bold text-sky-900">Consignes</p>
              <p className="whitespace-pre-wrap text-sm">{i.instructions}</p>
            </Card>
          )}

          {d.canFill && i.status === "planifiee" && <StartButton id={i.id} />}

          {done ? (
            <Card>
              <p className="mb-1 text-sm font-bold text-slate-500">Travaux réalisés</p>
              <p className="whitespace-pre-wrap text-[15px]">{i.report}</p>
              {i.recommendations && (
                <>
                  <p className="mb-1 mt-3 text-sm font-bold text-slate-500">Recommandations</p>
                  <p className="whitespace-pre-wrap text-[15px]">{i.recommendations}</p>
                </>
              )}
            </Card>
          ) : d.canFill ? (
            <ReportForm
              id={i.id}
              initial={{
                report: i.report ?? "",
                recommendations: i.recommendations ?? "",
                notes: Object.fromEntries(d.equipments.map((e) => [e.id, e.note ?? ""])),
              }}
              equipments={d.equipments.map((e) => ({ id: e.id, label: [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind) }))}
            />
          ) : null}

          <FieldEquipments
            interventionId={i.id}
            clientId={client.id}
            siteId={i.siteId}
            sites={sites}
            canFill={d.canFill}
            canCreateEquipment={can(session, "parc.modifier")}
            cylinders={d.cylinders}
            defaultNatures={defaultNatures(i.type)}
            equipments={d.equipments.map((e) => ({
              id: e.id,
              kind: e.kind,
              brand: e.brand,
              model: e.model,
              serial: e.serial,
              location: e.location,
              refrigerant: e.refrigerant,
              chargeGrams: e.chargeGrams,
              ruleText: e.rule.months ? `Contrôle d'étanchéité tous les ${e.rule.months} mois (${e.rule.reason.replace(/\.$/, "")}).` : e.rule.reason,
              months: e.rule.months,
              record: e.record,
            }))}
          />

          {(d.canFill || d.photos.length > 0) && <PhotosPanel id={i.id} photos={d.photos} canFill={d.canFill} max={MAX_PHOTOS} />}

          {d.canFill ? (
            <SignaturePanel
              id={i.id}
              signed={i.hasSignature && i.signerName ? { name: i.signerName, at: i.signedAt ? formatDateTime(i.signedAt, tz) : "" } : null}
              clientAbsent={i.clientAbsent}
              defaultName={site?.contactName ?? client.displayName}
            />
          ) : (
            done && (
              <Card>
                <p className="mb-1 text-sm font-bold text-slate-500">Signature du client</p>
                {i.hasSignature ? (
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- image privée servie par l'application */}
                    <img src={`/interventions/${i.id}/signature`} alt={`Signature de ${i.signerName}`} className="h-14 rounded bg-slate-50 px-2" />
                    <p className="text-sm">
                      {i.signerName}
                      <span className="block text-slate-500">{i.signedAt ? formatDateTime(i.signedAt, tz) : ""}</span>
                    </p>
                  </div>
                ) : (
                  <p className="text-sm">{i.clientAbsent ? "Client absent." : "—"}</p>
                )}
              </Card>
            )
          )}

          {d.canFill && i.status !== "planifiee" && <FinishPanel id={i.id} blockers={blockers} />}
          {d.canFill && i.status === "planifiee" && blockers.length > 0 && (
            <p className="px-1 text-sm text-slate-500">Démarrez l&apos;intervention pour saisir le rapport, les fiches fluides, les photos et la signature.</p>
          )}
        </div>

        <aside className="mt-6 space-y-3 lg:sticky lg:top-24 lg:mt-0">
          {done && (
            <>
              <ShareReport id={i.id} number={i.number!} clientPhone={client.phone} clientEmail={client.email} companyName={session.orgName} />
              <a href={`/interventions/${i.id}/pdf`} target="_blank" rel="noopener" className={cx(buttonStyles.secondary, "w-full justify-start")}>
                <Icon name="doc" /> Rapport PDF
              </a>
              {d.equipments.some((e) => e.record) && (
                <a href={`/interventions/${i.id}/pdf?fiches=1`} target="_blank" rel="noopener" className={cx(buttonStyles.secondary, "w-full justify-start")}>
                  <Icon name="drop" /> Fiches fluides (CERFA)
                </a>
              )}
              <p className="px-1 text-xs text-slate-500">
                Verrouillé le {i.finishedAt ? formatDateTime(i.finishedAt, tz) : ""}
                {d.finishedByName ? ` par ${d.finishedByName}` : ""}. Empreinte : <span className="break-all font-mono">{i.snapshotSha256?.slice(0, 16)}…</span>
              </p>
            </>
          )}
          <Card className="space-y-1 text-sm">
            <p>
              <span className="text-slate-500">Technicien{d.technicians.length > 1 ? "s" : ""} : </span>
              {d.technicians.map((t) => t.name).join(", ") || <span className="font-bold text-amber-700">aucun</span>}
            </p>
            {i.startedAt && (
              <p>
                <span className="text-slate-500">Démarrée : </span>
                {formatDateTime(i.startedAt, tz)}
              </p>
            )}
            {d.document && (
              <p>
                <span className="text-slate-500">Chantier : </span>
                <Link href={`/documents/${d.document.id}`} className="text-brand-700 hover:underline">
                  {DOC_LABELS[d.document.type as DocKind].title} {d.document.number}
                </Link>
              </p>
            )}
          </Card>
          {d.canPlan && (
            <>
              <Link href={`/interventions/${i.id}/modifier`} className={cx(buttonStyles.secondary, "w-full justify-start")}>
                <Icon name="calendar" /> Modifier le rendez-vous
              </Link>
              <form action={cancelInterventionAction}>
                <input type="hidden" name="id" value={i.id} />
                <SubmitButton variant="ghost" className="w-full justify-start text-red-700" confirm="Annuler cette intervention ?">
                  <Icon name="ban" /> Annuler l&apos;intervention
                </SubmitButton>
              </form>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
