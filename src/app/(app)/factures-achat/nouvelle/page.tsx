import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { supplierOptions } from "@/server/suppliers";
import { costTargets, getOrder, listOrders } from "@/server/purchases";
import { centsToInput } from "@/lib/catalog";
import { localDate } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { PurchaseInvoiceForm } from "@/components/purchases/purchase-invoice-form";
import { isAiEnabled } from "@/server/ai-extract";
import { cashItemForExpense } from "@/server/treasury";

export const metadata: Metadata = { title: "Nouvelle dépense" };

export default async function NewPurchaseInvoicePage({ searchParams }: PageProps<"/factures-achat/nouvelle">) {
  const session = await requirePermission("achats.gerer");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const [suppliers, orders, targets] = await Promise.all([supplierOptions(ctx), listOrders(ctx), costTargets(ctx)]);
  const orderId = one(sp.commande);
  const order = /^[0-9a-f-]{36}$/i.test(orderId) ? await getOrder(ctx, orderId).catch(() => null) : null;
  const fromTreasury = one(sp.depuis) === "tresorerie" || !!one(sp.prevu);
  const planned = /^[0-9a-f-]{36}$/i.test(one(sp.prevu)) ? await cashItemForExpense(ctx, one(sp.prevu)) : null;
  const today = localDate(session.orgTimezone);
  return (
    <div className="lg:max-w-4xl">
      <PageHeader
        title={fromTreasury ? "Nouvelle dépense" : "Nouvelle facture d'achat"}
        subtitle={planned ? `Dépense prévue : ${planned.label}` : fromTreasury ? "Photo du justificatif, montant, et à quoi elle se rattache." : undefined}
        back={order ? `/commandes/${order.order.id}` : fromTreasury ? "/tresorerie" : "/factures-achat"}
      />
      <PurchaseInvoiceForm
        aiEnabled={isAiEnabled()}
        askPaid={fromTreasury}
        back={fromTreasury ? "tresorerie" : undefined}
        suppliers={suppliers}
        orders={orders.filter((o) => o.status !== "brouillon").map((o) => ({ id: o.id, supplierId: o.supplierId, label: `${o.number} (${o.supplierName})` }))}
        targets={targets}
        hasFile={false}
        initial={{
          id: crypto.randomUUID(),
          supplierId: order?.order.supplierId ?? one(sp.fournisseur),
          invoiceDate: planned ? (planned.nextOn > today ? today : planned.nextOn) : today,
          totalHt: order ? centsToInput(order.order.totalHtCents) : planned ? centsToInput(planned.amountCents) : "",
          purchaseOrderId: order?.order.id ?? "",
          documentId: order?.order.sourceDocumentId ?? one(sp.chantier),
          category: planned ? "frais_generaux" : "materiel",
          receiptKind: planned ? "aucun" : "facture",
          notes: planned?.label ?? "",
          cashItemId: planned?.id ?? "",
          paymentMethod: planned ? "prelevement" : "",
        }}
      />
    </div>
  );
}
