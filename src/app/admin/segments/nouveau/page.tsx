import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { cleanCriteria } from "@/lib/segments";
import { segmentOptions } from "@/server/segments";
import { SegmentForm } from "@/components/admin/segment-form";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Nouveau segment" };

export default async function NewSegment({ searchParams }: PageProps<"/admin/segments/nouveau">) {
  await requireAdmin("annonces");
  const sp = await searchParams;
  let initial = {};
  try {
    initial = typeof sp.critere === "string" ? cleanCriteria(JSON.parse(sp.critere)) : {};
  } catch {}
  return (
    <>
      <PageHeader title="Nouveau segment" subtitle="Tous les critères choisis doivent être vrais. Le compte se met à jour en direct." back="/admin/segments" />
      <SegmentForm criteria={initial} options={await segmentOptions()} name={typeof sp.nom === "string" ? sp.nom : undefined} />
    </>
  );
}
