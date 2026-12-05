import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { localDate } from "@/lib/dates";
import { getClient, NotFoundError } from "@/server/clients";
import { editorOptions } from "@/server/documents";
import { equipmentOptions } from "@/server/equipments";
import { PageHeader } from "@/components/ui";
import { ContractForm } from "@/components/relances/contract-form";

export const metadata: Metadata = { title: "Nouveau contrat d'entretien" };

export default async function NewContractPage({ searchParams }: PageProps<"/contrats/nouveau">) {
  const session = await requirePermission("contrats.gerer");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const clientId = one(sp.client);
  let client: { id: string; name: string; city: string | null } | null = null;
  let sites: { id: string; label: string; city: string }[] = [];
  let equipments: Awaited<ReturnType<typeof equipmentOptions>> = [];
  if (/^[0-9a-f-]{36}$/i.test(clientId)) {
    try {
      const r = await getClient(ctx, clientId);
      client = { id: r.client.id, name: r.client.displayName, city: r.client.city };
      sites = r.sites.map((s) => ({ id: s.id, label: s.label, city: s.city }));
      equipments = await equipmentOptions(ctx, clientId);
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  const { taxRates } = await editorOptions(ctx);
  const site = one(sp.site);
  const siteId = sites.some((s) => s.id === site) ? site : (sites[0]?.id ?? "");
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Nouveau contrat d'entretien" back={client ? `/clients/${client.id}` : "/contrats"} />
      <ContractForm
        mode="create"
        sites={sites}
        equipments={equipments}
        taxRates={taxRates}
        initial={{
          id: crypto.randomUUID(),
          client,
          siteId,
          title: "Entretien annuel",
          startOn: localDate(session.orgTimezone),
          endOn: "",
          tacitRenewal: true,
          visitEveryMonths: "12",
          nextVisitOn: "",
          billing: "periodique",
          price: "",
          billEveryMonths: "12",
          taxRateId: "",
          nextInvoiceOn: "",
          notes: "",
          equipmentIds: equipments.filter((e) => !siteId || !e.siteId || e.siteId === siteId).map((e) => e.id),
        }}
      />
    </div>
  );
}
