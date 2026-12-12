"use client";

import { useActionState, useRef, useState } from "react";
import { savePurchaseInvoiceAction, type InvoiceFormState } from "@/app/(app)/factures-achat/actions";
import { euros, parseEuros } from "@/lib/catalog";
import { PURCHASE_CATEGORIES } from "@/lib/constants";
import { Field, FormError, Icon, TextArea, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { resizeImage } from "../import/files";

type Values = Record<string, string | null | undefined>;

export function PurchaseInvoiceForm({
  initial,
  suppliers,
  orders,
  targets,
  hasFile,
}: {
  initial: Values;
  suppliers: { id: string; name: string }[];
  orders: { id: string; label: string; supplierId: string }[];
  targets: { id: string; label: string }[];
  hasFile: boolean;
}) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(async (prev, form) => {
    // Photo réduite avant l'envoi (réseau mobile)
    const f = form.get("file");
    if (f instanceof File && f.size > 0 && f.type.startsWith("image/")) form.set("file", await resizeImage(f, 2200, 0.85));
    return savePurchaseInvoiceAction(prev, form);
  }, {});
  const v: Values = state.values ?? initial;
  const e = state.errors ?? {};
  const val = (k: string) => v[k] ?? "";
  const [supplierId, setSupplierId] = useState(val("supplierId"));
  const [ht, setHt] = useState(val("totalHt"));
  const [tax, setTax] = useState(val("totalTax"));
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const ttc = (parseEuros(ht || "0") ?? 0) + (parseEuros(tax || "0") ?? 0);

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={val("id")} />
      <FormError message={e._form} />
      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <div className="grid gap-4 lg:grid-cols-2">
          <Field label="Fournisseur *" name="supplierId" error={e.supplierId}>
            <select id="supplierId" name="supplierId" className="input" value={supplierId} onChange={(ev) => setSupplierId(ev.target.value)}>
              <option value="">Choisir…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="N° de la facture *" name="supplierNumber" error={e.supplierNumber}>
            <TextInput name="supplierNumber" defaultValue={val("supplierNumber")} error={e.supplierNumber} />
          </Field>
          <Field label="Date de la facture *" name="invoiceDate" error={e.invoiceDate}>
            <TextInput name="invoiceDate" type="date" defaultValue={val("invoiceDate")} error={e.invoiceDate} />
          </Field>
          <Field label="Échéance" name="dueDate" error={e.dueDate} hint="Vide : calculée avec le délai de paiement du fournisseur.">
            <TextInput name="dueDate" type="date" defaultValue={val("dueDate")} error={e.dueDate} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Field label="Montant HT (€) *" name="totalHt" error={e.totalHt}>
            <TextInput name="totalHt" inputMode="decimal" value={ht} onChange={(ev) => setHt(ev.target.value)} error={e.totalHt} />
          </Field>
          <Field label="TVA (€)" name="totalTax" error={e.totalTax}>
            <TextInput name="totalTax" inputMode="decimal" value={tax} onChange={(ev) => setTax(ev.target.value)} error={e.totalTax} />
          </Field>
          <div className="col-span-2 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200 lg:col-span-1">
            <p className="text-sm text-slate-500">Total TTC</p>
            <p className="text-xl font-bold tabular-nums">{euros(ttc)}</p>
          </div>
        </div>
      </section>

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <Field label="Catégorie" name="category" error={e.category}>
            <select id="category" name="category" className="input" defaultValue={val("category") || "materiel"}>
              {Object.entries(PURCHASE_CATEGORIES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bon de commande" name="purchaseOrderId" error={e.purchaseOrderId}>
            <select id="purchaseOrderId" name="purchaseOrderId" className="input" defaultValue={val("purchaseOrderId")}>
              <option value="">Aucun</option>
              {orders
                .filter((o) => !supplierId || o.supplierId === supplierId)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Chantier" name="documentId" error={e.documentId} hint="Pour calculer la rentabilité du chantier.">
            <select id="documentId" name="documentId" className="input" defaultValue={val("documentId")}>
              <option value="">Aucun (frais généraux)</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Facture (PDF ou photo)</p>
          <input ref={fileRef} id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(ev) => setFileName(ev.target.files?.[0]?.name ?? null)} />
          <label htmlFor="file" className={cx(buttonStyles.secondary, "cursor-pointer")}>
            <Icon name="camera" /> {fileName ?? (hasFile ? "Remplacer le fichier" : "Photo ou PDF de la facture")}
          </label>
          <p className="mt-1 text-xs text-slate-500">3 Mo maximum. À garder pour votre comptable.</p>
        </div>
        <Field label="Notes" name="notes" error={e.notes}>
          <TextArea name="notes" defaultValue={val("notes")} error={e.notes} />
        </Field>
      </section>
      <SubmitButton className="w-full lg:w-auto">Enregistrer la facture</SubmitButton>
    </form>
  );
}
