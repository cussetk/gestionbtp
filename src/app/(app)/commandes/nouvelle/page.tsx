import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { supplierOptions } from "@/server/suppliers";
import { PageHeader } from "@/components/ui";
import { OrderEditor } from "@/components/purchases/order-editor";
import { defaultDeliveryAddress } from "@/server/purchases";

export const metadata: Metadata = { title: "Nouvelle commande" };

export default async function NewOrderPage({ searchParams }: PageProps<"/commandes/nouvelle">) {
  const session = await requirePermission("achats.gerer");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const wanted = Array.isArray(sp.fournisseur) ? sp.fournisseur[0] : sp.fournisseur;
  const suppliers = await supplierOptions(ctx);
  const delivery = await defaultDeliveryAddress(ctx);
  return (
    <>
      <PageHeader title="Nouvelle commande" back="/commandes" />
      <OrderEditor
        mode="create"
        suppliers={suppliers}
        initial={{
          id: crypto.randomUUID(),
          supplierId: suppliers.some((s) => s.id === wanted) ? wanted! : "",
          expectedDate: "",
          deliveryAddress: delivery,
          notes: "",
          internalNotes: "",
          lines: [],
        }}
      />
    </>
  );
}
