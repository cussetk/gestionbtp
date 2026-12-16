import { itemFormOptions } from "@/server/catalog";
import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { clientForEditor, editorOptions } from "@/server/documents";
import { emptyInitial } from "@/lib/document-editor-data";
import { PageHeader } from "@/components/ui";
import { DocumentEditor } from "@/components/documents/document-editor";

export const metadata: Metadata = { title: "Nouvelle facture" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/factures/nouveau">) {
  const session = await requirePermission("factures.emettre");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const clientId = Array.isArray(sp.client) ? sp.client[0] : sp.client;
  const [options, client] = await Promise.all([
    editorOptions(ctx),
    clientId && /^[0-9a-f-]{36}$/i.test(clientId) ? clientForEditor(ctx, clientId) : Promise.resolve(null),
  ]);
  return (
    <>
      <PageHeader title="Nouvelle facture" back={client ? `/clients/${client.id}` : "/factures"} />
      <DocumentEditor
        type="facture"
        mode="create"
        initial={emptyInitial(crypto.randomUUID(), client, "facture")}
        taxRates={options.taxRates}
        franchise={options.franchise}
        canFinalize={can(session, "factures.emettre")}
        showCost={options.showCost}
          catalog={can(session, "catalogue.modifier") ? { options: await itemFormOptions(ctx), showPurchase: can(session, "prix.achat") } : null}
          labourHourCostCents={options.labourHourCostCents}
        primeTypes={options.primeTypes}
      />
    </>
  );
}
