import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { getSegment, segmentOptions } from "@/server/segments";
import { deleteSegmentAction } from "@/app/admin/data-actions";
import { SegmentForm } from "@/components/admin/segment-form";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Segment" };

export default async function EditSegment({ params }: PageProps<"/admin/segments/[id]">) {
  await requireAdmin("annonces");
  const { id } = await params;
  const s = await getSegment(id);
  if (!s) notFound();
  return (
    <>
      <PageHeader title={s.name} subtitle="Modifier le segment" back="/admin/segments" />
      <SegmentForm id={s.id} name={s.name} criteria={s.criteria} options={await segmentOptions()} />
      <form action={deleteSegmentAction} className="mt-6 border-t border-slate-200 pt-4">
        <input type="hidden" name="id" value={s.id} />
        <SubmitButton variant="ghost" className="text-red-700" confirm={`Supprimer le segment « ${s.name} » ? Les annonces déjà envoyées ne changent pas.`} pendingLabel="…">
          Supprimer ce segment
        </SubmitButton>
      </form>
    </>
  );
}
