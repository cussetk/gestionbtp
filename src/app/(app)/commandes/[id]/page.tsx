import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { euros, unitShort } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { formatQuantity } from "@/lib/documents";
import { getOrder } from "@/server/purchases";
import { supplierOptions } from "@/server/suppliers";
import { Card, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { OrderEditor } from "@/components/purchases/order-editor";
import { orderLineFrom } from "@/lib/order-editor-data";
import { OrderActions } from "@/components/purchases/order-actions";
import { OrderStatusBadge } from "@/components/purchases/order-status";
import { deleteOrderAction } from "../actions";

export const metadata: Metadata = { title: "Bon de commande" };

export default async function OrderPage({ params }: PageProps<"/commandes/[id]">) {
  const session = await requirePermission("achats.gerer");
  const ctx = toCtx(session);
  const { id } = await params;
  const { order, lines, supplier, source, invoices } = await loadOr404(id, () => getOrder(ctx, id));

  if (order.status === "brouillon") {
    const suppliers = await supplierOptions(ctx);
    return (
      <>
        <PageHeader
          back="/commandes"
          title="Commande (brouillon)"
          subtitle={source ? `Préparée depuis le devis ${source.number}` : "Pas encore numérotée : modifiable"}
          action={
            <form action={deleteOrderAction}>
              <input type="hidden" name="id" value={order.id} />
              <SubmitButton variant="ghost" className="px-3 text-red-700" pendingLabel="…" confirm="Supprimer ce brouillon de commande ?">
                <Icon name="archive" /> <span className="hidden sm:inline">Supprimer</span>
              </SubmitButton>
            </form>
          }
        />
        <OrderEditor
          mode="update"
          suppliers={suppliers}
          initial={{
            id: order.id,
            supplierId: order.supplierId,
            expectedDate: order.expectedDate ?? "",
            deliveryAddress: order.deliveryAddress ?? "",
            notes: order.notes ?? "",
            internalNotes: order.internalNotes ?? "",
            lines: lines.map(orderLineFrom),
          }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        back="/commandes"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            Commande {order.number}
            <OrderStatusBadge status={order.status} />
          </span>
        }
        subtitle={
          <>
            <Link href={`/fournisseurs/${supplier.id}`} className="font-medium text-brand-700 hover:underline">
              {supplier.name}
            </Link>
            {order.orderDate && `, ${formatIsoDate(order.orderDate)}`}
          </>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-4">
          <Card>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-sm text-slate-500">Total HT</dt>
                <dd className="text-2xl font-bold tabular-nums">{euros(order.totalHtCents)}</dd>
              </div>
              {order.expectedDate && (
                <div>
                  <dt className="text-sm text-slate-500">Livraison souhaitée</dt>
                  <dd className="text-lg font-bold">{formatIsoDate(order.expectedDate, "medium")}</dd>
                </div>
              )}
              {source && (
                <div>
                  <dt className="text-sm text-slate-500">Chantier</dt>
                  <dd>
                    <Link href={`/documents/${source.id}`} className="font-bold text-brand-700 hover:underline">
                      Devis {source.number}
                    </Link>
                  </dd>
                </div>
              )}
            </dl>
          </Card>

          <section>
            <SectionTitle
              action={
                <a href={`/commandes/${order.id}/pdf`} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                  <Icon name="doc" className="size-4" /> Voir le PDF
                </a>
              }
            >
              Articles
            </SectionTitle>
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {lines.map((l) => {
                const done = l.receivedX1000 >= l.quantityX1000;
                return (
                  <li key={l.id} className="flex items-start gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block">{l.designation}</span>
                      <span className="block text-xs text-slate-500">
                        {[l.supplierRef && `Réf. ${l.supplierRef}`, `${formatQuantity(l.quantityX1000)} ${unitShort(l.unit)} × ${euros(l.unitCostCents)}`].filter(Boolean).join(", ")}
                      </span>
                      <span className={cx("mt-0.5 block text-xs font-bold", done ? "text-emerald-700" : l.receivedX1000 > 0 ? "text-amber-700" : "text-slate-500")}>
                        Reçu {formatQuantity(l.receivedX1000)} / {formatQuantity(l.quantityX1000)}
                      </span>
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">{euros(l.totalHtCents)}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          {order.deliveryAddress && (
            <Card>
              <p className="mb-1 text-sm font-bold text-slate-500">Livraison</p>
              <p className="whitespace-pre-wrap text-sm">{order.deliveryAddress}</p>
            </Card>
          )}

          {invoices.length > 0 && (
            <section>
              <SectionTitle>Factures du fournisseur</SectionTitle>
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
                {invoices.map((i) => (
                  <li key={i.id}>
                    <Link href={`/factures-achat/${i.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                      <Icon name="receipt" className="size-5 text-slate-400" />
                      <span className="flex-1">
                        Facture {i.supplierNumber}
                        <span className="block text-xs text-slate-500">{formatIsoDate(i.invoiceDate, "medium")}</span>
                      </span>
                      <span className="font-bold tabular-nums">{euros(i.totalTtcCents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {order.internalNotes && (
            <Card>
              <p className="mb-1 text-sm font-bold text-slate-500">Notes internes</p>
              <p className="whitespace-pre-wrap text-sm">{order.internalNotes}</p>
            </Card>
          )}
        </div>
        <aside className="mt-6 space-y-3 lg:sticky lg:top-24 lg:mt-0">
          <OrderActions
            id={order.id}
            status={order.status}
            number={order.number ?? ""}
            supplierName={supplier.name}
            supplierPhone={supplier.phone}
            supplierEmail={supplier.email}
            companyName={session.orgName}
            lines={lines.map((l) => ({ id: l.id, designation: l.designation, unit: l.unit, quantityX1000: l.quantityX1000, receivedX1000: l.receivedX1000, trackSerial: l.trackSerial, trackStock: l.trackStock }))}
          />
          <a href={`/commandes/${order.id}/pdf?telecharger`} className={cx(buttonStyles.secondary, "w-full")}>
            <Icon name="upload" className="size-5 rotate-180" /> Télécharger le PDF
          </a>
        </aside>
      </div>
    </>
  );
}
