import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { notFound } from "next/navigation";
import { getProspect } from "@/server/prospects";
import { localDate } from "@/lib/dates";
import { ProspectForm } from "@/components/admin/prospect-forms";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Modifier le prospect" };

export default async function EditProspect({ params }: PageProps<"/admin/prospection/[id]/modifier">) {
  await requireAdmin("prospection");
  const { id } = await params;
  const data = await getProspect(id);
  if (!data) notFound();
  const p = data.prospect;
  return (
    <div className="max-w-3xl">
      <PageHeader title={p.company} subtitle="Modifier la fiche" back={`/admin/prospection/${p.id}`} />
      <Card className="p-5">
        <ProspectForm id={p.id} defaults={{ company: p.company, contactName: p.contactName, phone: p.phone, email: p.email, city: p.city, trade: p.trade, size: p.size, website: p.website, siren: p.siren, source: p.source, stage: p.stage, priority: p.priority, planKey: p.planKey, usersEstimate: p.usersEstimate, nextAction: p.nextAction, nextActionOn: p.nextActionOn, notes: p.notes }} today={localDate("America/Guadeloupe")} />
      </Card>
    </div>
  );
}
