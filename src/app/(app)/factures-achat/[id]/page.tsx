import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { centsToInput, euros } from "@/lib/catalog";
import { formatIsoDate, localDate } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS, PURCHASE_CATEGORIES } from "@/lib/validation";
import { costTargets, getPurchaseInvoice, listOrders } from "@/server/purchases";
import { supplierOptions } from "@/server/suppliers";
import { Card, Icon, PageHeader, SectionTitle } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { PurchaseInvoiceForm } from "@/components/purchases/purchase-invoice-form";
import { deletePurchaseInvoiceAction, markPaidAction } from "../actions";

export const metadata: Metadata = { title: "Facture d'achat" };

export default async function PurchaseInvoicePage({ params }: PageProps<"/factures-achat/[id]">) {
  const session = await requirePermission("achats.gerer");
  const ctx = toCtx(session);
  const { id } = await params;
  const { invoice: i, supplierName, orderNumber, documentNumber, file } = await loadOr404(id, () => getPurchaseInvoice(ctx, id));
  const [suppliers, orders, targets] = await Promise.all([supplierOptions(ctx), listOrders(ctx), costTargets(ctx)]);
  const today = localDate(session.orgTimezone);

  return (
    <div className="lg:max-w-4xl">
      <PageHeader back="/factures-achat" title={`Facture ${i.supplierNumber}`} subtitle={`${supplierName}, ${formatIsoDate(i.invoiceDate)}`} />
      <Card>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <dt className="text-sm text-slate-500">Total TTC</dt>
            <dd className="text-2xl font-bold tabular-nums">{euros(i.totalTtcCents)}</dd>
            <dd className="text-xs text-slate-500">
              {euros(i.totalHtCents)} HT, TVA {euros(i.totalTaxCents)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">Catégorie</dt>
            <dd className="font-bold">{PURCHASE_CATEGORIES[i.category]}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">Commande</dt>
            <dd>
              {i.purchaseOrderId ? (
                <Link href={`/commandes/${i.purchaseOrderId}`} className="font-bold text-brand-700 hover:underline">
                  {orderNumber}
                </Link>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">Chantier</dt>
            <dd>
              {i.documentId ? (
                <Link href={`/documents/${i.documentId}`} className="font-bold text-brand-700 hover:underline">
                  {documentNumber}
                </Link>
              ) : (
                "Frais généraux"
              )}
            </dd>
          </div>
        </dl>
        {file && (
          <a href={`/factures-achat/${i.id}/fichier`} target="_blank" rel="noopener" className="mt-4 inline-flex min-h-11 items-center gap-2 font-bold text-brand-700">
            <Icon name="doc" /> Voir la facture ({file.fileName})
          </a>
        )}
      </Card>

      <Card className="mt-3">
        {i.paidOn ? (
          <form action={markPaidAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="id" value={i.id} />
            <input type="hidden" name="unpay" value="1" />
            <p className="flex-1 font-bold text-emerald-800">
              <Icon name="check" className="mr-1 inline size-5" />
              Payée le {formatIsoDate(i.paidOn)}
              {i.paymentMethod ? ` (${PAYMENT_METHOD_LABELS[i.paymentMethod].toLowerCase()})` : ""}
            </p>
            <SubmitButton variant="ghost" pendingLabel="…">
              Annuler le paiement
            </SubmitButton>
          </form>
        ) : (
          <form action={markPaidAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={i.id} />
            <p className="w-full font-bold">
              {i.dueDate ? (i.dueDate < today ? `En retard : échéance le ${formatIsoDate(i.dueDate)}` : `À payer avant le ${formatIsoDate(i.dueDate)}`) : "À payer"}
            </p>
            <label className="text-sm">
              Payée le
              <input type="date" name="paidOn" defaultValue={today} className="input mt-1" />
            </label>
            <label className="text-sm">
              Moyen
              <select name="method" className="input mt-1" defaultValue="virement">
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <SubmitButton>Marquer payée</SubmitButton>
          </form>
        )}
      </Card>

      <details className="mt-6">
        <summary className="cursor-pointer px-1 font-bold text-brand-700">Modifier la facture</summary>
        <div className="mt-3">
          <PurchaseInvoiceForm
            suppliers={suppliers}
            orders={orders.filter((o) => o.status !== "brouillon").map((o) => ({ id: o.id, supplierId: o.supplierId, label: `${o.number} (${o.supplierName})` }))}
            targets={targets}
            hasFile={!!file}
            initial={{
              id: i.id,
              supplierId: i.supplierId,
              supplierNumber: i.supplierNumber,
              invoiceDate: i.invoiceDate,
              dueDate: i.dueDate ?? "",
              totalHt: centsToInput(i.totalHtCents),
              totalTax: centsToInput(i.totalTaxCents),
              category: i.category,
              purchaseOrderId: i.purchaseOrderId ?? "",
              documentId: i.documentId ?? "",
              notes: i.notes,
            }}
          />
        </div>
      </details>

      <SectionTitle>Suppression</SectionTitle>
      <form action={deletePurchaseInvoiceAction}>
        <input type="hidden" name="id" value={i.id} />
        <SubmitButton variant="danger" confirm="Supprimer cette facture d'achat ?">
          <Icon name="archive" /> Supprimer la facture
        </SubmitButton>
      </form>
    </div>
  );
}
