import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { centsToInput } from "@/lib/catalog";
import { getClient } from "@/server/clients";
import { getContract } from "@/server/contracts";
import { editorOptions } from "@/server/documents";
import { equipmentOptions } from "@/server/equipments";
import { PageHeader } from "@/components/ui";
import { ContractForm } from "@/components/relances/contract-form";

export const metadata: Metadata = { title: "Modifier le contrat" };

export default async function EditContractPage({ params }: PageProps<"/contrats/[id]/modifier">) {
  const session = await requirePermission("contrats.gerer");
  const ctx = toCtx(session);
  const { id } = await params;
  const d = await loadOr404(id, () => getContract(ctx, id));
  const c = d.contract;
  const [{ sites }, equipments, { taxRates }] = await Promise.all([getClient(ctx, c.clientId), equipmentOptions(ctx, c.clientId), editorOptions(ctx)]);
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Modifier le contrat" back={`/contrats/${id}`} />
      <ContractForm
        mode="update"
        sites={sites.map((s) => ({ id: s.id, label: s.label, city: s.city }))}
        equipments={equipments}
        taxRates={taxRates}
        initial={{
          id,
          client: { id: d.client.id, name: d.client.displayName, city: d.client.city },
          siteId: c.siteId ?? "",
          title: c.title,
          startOn: c.startOn,
          endOn: c.endOn ?? "",
          tacitRenewal: c.tacitRenewal,
          visitEveryMonths: String(c.visitEveryMonths),
          nextVisitOn: c.nextVisitOn ?? "",
          billing: c.billing,
          price: centsToInput(c.priceCents || null),
          billEveryMonths: String(c.billEveryMonths),
          taxRateId: c.taxRateId ?? "",
          nextInvoiceOn: c.nextInvoiceOn ?? "",
          notes: c.notes ?? "",
          equipmentIds: d.equipments.map((e) => e.id),
        }}
      />
    </div>
  );
}
