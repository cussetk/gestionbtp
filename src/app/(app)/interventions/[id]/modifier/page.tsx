import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { utcToLocalInput } from "@/lib/dates";
import { DOC_LABELS, type DocKind } from "@/lib/documents";
import { getClient } from "@/server/clients";
import { equipmentOptions } from "@/server/equipments";
import { getIntervention } from "@/server/interventions";
import { teamOptions } from "@/server/members";
import { PageHeader } from "@/components/ui";
import { InterventionForm } from "@/components/terrain/intervention-form";

export const metadata: Metadata = { title: "Modifier l'intervention" };

export default async function EditInterventionPage({ params }: PageProps<"/interventions/[id]/modifier">) {
  const session = await requirePermission("planning.tous");
  const ctx = toCtx(session);
  const { id } = await params;
  const d = await loadOr404(id, () => getIntervention(ctx, id));
  if (!d.canPlan) notFound();
  const i = d.intervention;
  const [{ sites }, equipments, team] = await Promise.all([getClient(ctx, d.client.id), equipmentOptions(ctx, d.client.id), teamOptions(session.orgId)]);
  const duration = i.scheduledStart && i.scheduledEnd ? Math.round((+i.scheduledEnd - +i.scheduledStart) / 60000) : 90;
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Modifier l'intervention" back={`/interventions/${id}`} />
      <InterventionForm
        mode="update"
        sites={sites.map((s) => ({ id: s.id, label: s.label, city: s.city }))}
        equipments={equipments}
        team={team}
        canAssign
        initial={{
          id,
          client: { id: d.client.id, name: d.client.displayName, city: d.client.city },
          siteId: i.siteId ?? "",
          documentId: i.documentId ?? "",
          documentLabel: d.document ? `${DOC_LABELS[d.document.type as DocKind].title} ${d.document.number ?? ""}` : null,
          contractId: i.contractId ?? "",
          type: i.type,
          title: i.title,
          instructions: i.instructions ?? "",
          start: i.scheduledStart ? utcToLocalInput(i.scheduledStart, d.timezone) : "",
          durationMinutes: [30, 60, 90, 120, 180, 240, 480].includes(duration) ? duration : 90,
          technicianIds: d.technicians.map((t) => t.id),
          equipmentIds: d.equipments.map((e) => e.id),
        }}
      />
    </div>
  );
}
