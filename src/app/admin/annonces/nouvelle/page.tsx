import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { cleanCriteria } from "@/lib/segments";
import { getSegment, listSegments, segmentOptions } from "@/server/segments";
import { mailConfig } from "@/server/mail";
import { pushConfigured } from "@/server/push";
import { AnnouncementEditor } from "@/components/admin/announcement-editor";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Nouvelle annonce" };

export default async function NewAnnouncement({ searchParams }: PageProps<"/admin/annonces/nouvelle">) {
  await requireAdmin("annonces");
  const sp = await searchParams;
  const seg = typeof sp.segment === "string" ? await getSegment(sp.segment) : null;
  let criteria = {};
  try {
    criteria = typeof sp.critere === "string" ? cleanCriteria(JSON.parse(sp.critere)) : {};
  } catch {}
  const [options, segments] = await Promise.all([segmentOptions(), listSegments()]);
  return (
    <>
      <PageHeader title="Nouvelle annonce" back="/admin/annonces" />
      <AnnouncementEditor
        draft={{ kind: "nouveaute", title: "", body: "", url: null, linkLabel: null, criteria: seg?.criteria ?? criteria, segmentId: seg?.id ?? null, push: true, email: false, urgent: false, scheduledAt: null, bannerFrom: null, bannerTo: null }}
        options={options}
        segments={segments.map((s) => ({ id: s.id, name: s.name }))}
        emailOn={!!mailConfig()}
        pushOn={pushConfigured()}
      />
    </>
  );
}
