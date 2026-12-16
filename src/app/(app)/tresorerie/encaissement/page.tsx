import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { localDate } from "@/lib/dates";
import { clientsToCollect } from "@/server/cash";
import { clientReceivables } from "@/server/documents";
import { PageHeader } from "@/components/ui";
import { ReceiptForm } from "@/components/treasury/receipt-form";
import { CashEntryForm } from "@/components/treasury/cash-entry-form";

export const metadata: Metadata = { title: "Enregistrer un règlement" };

export default async function ReceiptPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission("factures.emettre");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const wanted = typeof sp.client === "string" && /^[0-9a-f-]{36}$/i.test(sp.client) ? sp.client : null;
  const clients = await clientsToCollect(ctx);
  const initial = wanted && clients.some((c) => c.id === wanted) ? { clientId: wanted, ...(await clientReceivables(ctx, wanted)) } : null;
  const today = localDate(session.orgTimezone);
  return (
    <div className="lg:max-w-4xl">
      <PageHeader
        back="/tresorerie"
        title="Enregistrer un règlement"
        subtitle="Une vente s'encaisse toujours sur une facture : l'argent reçu sur un devis signé devient une facture d'acompte."
      />
      <ReceiptForm clients={clients} today={today} initial={initial} />
      <details className="mt-6 glass rounded-2xl bg-white ring-1 ring-slate-200">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 font-bold">Autre entrée d&apos;argent (hors vente)</summary>
        <div className="px-4 pb-4">
          <p className="mb-3 text-sm text-slate-600">Apport, prêt, subvention, remboursement d&apos;un fournisseur ou d&apos;une assurance. Pas de TVA collectée.</p>
          <CashEntryForm today={today} />
        </div>
      </details>
    </div>
  );
}
