import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { centsToInput, euros } from "@/lib/catalog";
import { formatDateTime, formatIsoDate, localDate } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS, PURCHASE_CATEGORIES } from "@/lib/validation";
import { costTargets, expenseAssignOptions, getPurchaseInvoice, listOrders } from "@/server/purchases";
import { supplierOptions } from "@/server/suppliers";
import { Card, Icon, PageHeader, SectionTitle } from "@/components/ui";
import { PurchaseInvoiceForm } from "@/components/purchases/purchase-invoice-form";
import { DeleteExpenseButton, PaidPanel } from "@/components/purchases/paid-panel";
import { RECEIPT_KINDS } from "@/lib/validation";

export const metadata: Metadata = { title: "Facture d'achat" };

export default async function PurchaseInvoicePage({ params }: PageProps<"/factures-achat/[id]">) {
  const session = await requirePermission("achats.gerer");
  const ctx = toCtx(session);
  const { id } = await params;
  const { invoice: i, supplierName, orderNumber, documentNumber, file } = await loadOr404(id, () => getPurchaseInvoice(ctx, id));
  const [suppliers, orders, targets, assign] = await Promise.all([supplierOptions(ctx), listOrders(ctx), costTargets(ctx), expenseAssignOptions(ctx)]);
  const today = localDate(session.orgTimezone);

  return (
    <div className="lg:max-w-4xl">
      <PageHeader
        back="/factures-achat"
        title={i.receiptKind === "facture" ? `Facture ${i.supplierNumber}` : `Dépense ${supplierName}`}
        subtitle={`${supplierName}, ${formatIsoDate(i.invoiceDate)}, ${RECEIPT_KINDS[i.receiptKind as keyof typeof RECEIPT_KINDS].toLowerCase()}`}
      />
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
        {file ? (
          <div className="mt-4">
            <a href={`/factures-achat/${i.id}/fichier`} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-2 font-bold text-brand-700">
              <Icon name="doc" /> Voir le justificatif ({file.fileName})
            </a>
            {file.sha256 && (
              <p className="text-xs text-slate-500" data-testid="file-proof">
                Déposé {file.uploadedAt ? `le ${formatDateTime(file.uploadedAt, session.orgTimezone)}` : ""}, conservé tel quel. Empreinte SHA-256 :{" "}
                <span className="font-mono break-all">{file.sha256}</span>
              </p>
            )}
          </div>
        ) : (
          i.receiptKind !== "aucun" && (
            <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Justificatif manquant : ajoutez la photo ou le PDF (Modifier, plus bas). À conserver 10 ans.</p>
          )
        )}
      </Card>

      <Card className="mt-3">
        <PaidPanel
          id={i.id}
          today={today}
          paidLabel={i.paidOn ? `Payée le ${formatIsoDate(i.paidOn)}${i.paymentMethod ? ` (${PAYMENT_METHOD_LABELS[i.paymentMethod].toLowerCase()})` : ""}` : null}
          dueLabel={i.dueDate ? (i.dueDate < today ? `En retard : échéance le ${formatIsoDate(i.dueDate)}` : `À payer avant le ${formatIsoDate(i.dueDate)}`) : "À payer"}
        />
      </Card>

      <details className="mt-6">
        <summary className="cursor-pointer px-1 font-bold text-brand-700">Modifier la facture</summary>
        <div className="mt-3">
          <PurchaseInvoiceForm
            suppliers={suppliers}
            orders={orders.filter((o) => o.status !== "brouillon").map((o) => ({ id: o.id, supplierId: o.supplierId, label: `${o.number} (${o.supplierName})` }))}
            targets={targets}
            assets={assign.assets}
            members={assign.members}
            hasFile={!!file}
            fileLocked={!!file && !!i.paidOn}
            initial={{
              id: i.id,
              receiptKind: i.receiptKind,
              supplierId: i.supplierId,
              supplierNumber: i.supplierNumber,
              invoiceDate: i.invoiceDate,
              dueDate: i.dueDate ?? "",
              totalHt: centsToInput(i.totalHtCents),
              totalTax: centsToInput(i.totalTaxCents),
              category: i.category,
              purchaseOrderId: i.purchaseOrderId ?? "",
              documentId: i.documentId ?? "",
              assetId: i.assetId ?? "",
              memberId: i.memberId ?? "",
              expenseKind: i.expenseKind ?? "",
              notes: i.notes,
            }}
          />
        </div>
      </details>

      <SectionTitle>Suppression</SectionTitle>
      {i.paidOn ? (
        <p className="text-sm text-slate-600">Une dépense payée ne se supprime pas. Annulez d&apos;abord son paiement, avec un motif.</p>
      ) : (
        <DeleteExpenseButton id={i.id} />
      )}
    </div>
  );
}
