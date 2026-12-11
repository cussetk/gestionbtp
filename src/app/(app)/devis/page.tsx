import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listDocuments } from "@/server/documents";
import { Fab, PageHeader } from "@/components/ui";
import { DocumentList, QUOTE_FILTERS } from "@/components/documents/document-list";

export const metadata: Metadata = { title: "Devis" };

export default async function QuotesPage({ searchParams }: PageProps<"/devis">) {
  const session = await requirePermission("devis.voir");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  const q = one(sp.q);
  const { rows } = await listDocuments(toCtx(session), { family: "devis", q });
  const canCreate = can(session, "devis.modifier");
  const canImport = canCreate && can(session, "reglages.gerer") && can(session, "clients.modifier") && can(session, "factures.emettre");
  return (
    <>
      <PageHeader title="Devis" subtitle={`${rows.length} devis`} primary={canCreate ? { href: "/devis/nouveau", label: "Nouveau devis" } : undefined} />
      <DocumentList
        rows={rows}
        filters={QUOTE_FILTERS}
        current={one(sp.statut) || "tous"}
        basePath="/devis"
        q={q}
        emptyText={
          canCreate
            ? "Choisissez le client, ajoutez les lignes de votre catalogue, puis validez : le PDF est prêt et le lien de signature part par WhatsApp ou e-mail."
            : "Les devis de votre entreprise apparaîtront ici."
        }
        emptyActions={[canCreate && { href: "/devis/nouveau", label: "Faire mon premier devis" }, canImport && { href: "/reprise", label: "Importer depuis EBP ou Excel" }]}
      />
      {canCreate && <Fab href="/devis/nouveau" label="Devis" />}
    </>
  );
}
