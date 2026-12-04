import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { supplierOptions } from "@/server/suppliers";
import { costTargets, getOrder, listOrders } from "@/server/purchases";
import { centsToInput } from "@/lib/catalog";
import { localDate } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { PurchaseInvoiceForm } from "@/components/purchases/purchase-invoice-form";

export const metadata: Metadata = { title: "Nouvelle facture d'achat" };

export default async function NewPurchaseInvoicePage({ searchParams }: PageProps<"/factures-achat/nouvelle">) {
  const session = await requirePermission("achats.gerer");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const [suppliers, orders, targets] = await Promise.all([supplierOptions(ctx), listOrders(ctx), costTargets(ctx)]);
  const orderId = one(sp.commande);
  const order = /^[0-9a-f-]{36}$/i.test(orderId) ? await getOrder(ctx, orderId).catch(() => null) : null;
  return (
    <div className="lg:max-w-4xl">
      <PageHeader title="Nouvelle facture d'achat" back={order ? `/commandes/${order.order.id}` : "/factures-achat"} />
      <PurchaseInvoiceForm
        suppliers={suppliers}
        orders={orders.filter((o) => o.status !== "brouillon").map((o) => ({ id: o.id, supplierId: o.supplierId, label: `${o.number} (${o.supplierName})` }))}
        targets={targets}
        hasFile={false}
        initial={{
          id: crypto.randomUUID(),
          supplierId: order?.order.supplierId ?? one(sp.fournisseur),
          invoiceDate: localDate(session.orgTimezone),
          totalHt: order ? centsToInput(order.order.totalHtCents) : "",
          purchaseOrderId: order?.order.id ?? "",
          documentId: order?.order.sourceDocumentId ?? one(sp.chantier),
          category: "materiel",
        }}
      />
    </div>
  );
}
