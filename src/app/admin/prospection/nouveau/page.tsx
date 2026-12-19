import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { localDate } from "@/lib/dates";
import { ProspectForm } from "@/components/admin/prospect-forms";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Nouveau prospect" };

export default async function NewProspect() {
  await requireAdmin("prospection");
  return (
    <div className="max-w-3xl">
      <PageHeader title="Nouveau prospect" back="/admin/prospection/liste" />
      <Card className="p-5">
        <ProspectForm today={localDate("America/Guadeloupe")} />
      </Card>
    </div>
  );
}
