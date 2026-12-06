import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { getHistoryImport } from "@/server/history-import";
import { PageHeader } from "@/components/ui";
import { HistoryReview } from "@/components/reprise/history-review";

export const metadata: Metadata = { title: "Relire la reprise" };
export const maxDuration = 120;

export default async function HistoryReviewPage({ params }: PageProps<"/reprise/[id]">) {
  const ctx = toCtx(await requirePermission("reglages.gerer"));
  const { id } = await params;
  const review = await loadOr404(id, () => getHistoryImport(ctx, id));
  return (
    <div className="lg:max-w-4xl">
      <PageHeader
        title={review.status === "brouillon" ? "Relire avant de reprendre" : "Reprise de l'historique"}
        subtitle={`${review.label}${review.fileName ? `, ${review.fileName}` : ""}`}
        back="/reprise"
      />
      <HistoryReview review={review} />
    </div>
  );
}
