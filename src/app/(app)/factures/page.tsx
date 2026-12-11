import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listDocuments } from "@/server/documents";
import { Fab, PageHeader } from "@/components/ui";
import { DocumentList, INVOICE_FILTERS } from "@/components/documents/document-list";

export const metadata: Metadata = { title: "Factures" };

export default async function InvoicesPage({ searchParams }: PageProps<"/factures">) {
  const session = await requirePermission("factures.voir");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  const q = one(sp.q);
  const { rows } = await listDocuments(toCtx(session), { family: "factures", q });
  const canCreate = can(session, "factures.emettre");
  const canImport = canCreate && can(session, "reglages.gerer") && can(session, "clients.modifier") && can(session, "devis.modifier");
  return (
    <>
      <PageHeader title="Factures" subtitle="Factures, acomptes et avoirs" primary={canCreate ? { href: "/factures/nouveau", label: "Nouvelle facture" } : undefined} />
      <DocumentList
        rows={rows}
        filters={INVOICE_FILTERS}
        current={one(sp.statut) || "toutes"}
        basePath="/factures"
        q={q}
        emptyText="Facturez un devis accepté en un clic depuis sa fiche, ou créez une facture directe (dépannage). Le reste dû, les relances et la trésorerie suivent tout seuls."
        emptyActions={[
          canCreate && { href: "/devis?statut=a-facturer", label: "Facturer un devis accepté" },
          canCreate && { href: "/factures/nouveau", label: "Facture directe" },
          canImport && { href: "/reprise", label: "Importer depuis EBP ou Excel" },
        ]}
      />
      {canCreate && <Fab href="/factures/nouveau" label="Facture" />}
    </>
  );
}
