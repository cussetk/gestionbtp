"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { readReceiptAction, savePurchaseInvoiceAction, type InvoiceFormState } from "@/app/(app)/factures-achat/actions";
import { centsToInput, euros, parseEuros } from "@/lib/catalog";
import { PURCHASE_CATEGORIES } from "@/lib/constants";
import { RECEIPT_KINDS } from "@/lib/validation";
import { EXPENSE_KINDS } from "@/lib/hr";
import { Field, FormError, Icon, TextArea, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { resizeImage } from "../import/files";

type Values = Record<string, string | null | undefined>;

/** Limite d'envoi : en dessous, le justificatif part tel quel (aucune retouche). */
const MAX_FILE = 4 * 1024 * 1024;
const NEW = "__nouveau__";

export function PurchaseInvoiceForm({
  initial,
  suppliers,
  orders,
  targets,
  assets = [],
  members = [],
  hasFile,
  fileLocked = false,
  aiEnabled = false,
  back,
  askPaid = false,
}: {
  initial: Values;
  suppliers: { id: string; name: string }[];
  orders: { id: string; label: string; supplierId: string }[];
  targets: { id: string; label: string }[];
  /** Matériel et membres auxquels affecter la dépense (carburant d'un véhicule, facture d'un sous-traitant…). */
  assets?: { id: string; name: string }[];
  members?: { id: string; name: string }[];
  hasFile: boolean;
  /** Justificatif d'une dépense payée : il fait foi, il ne se remplace pas. */
  fileLocked?: boolean;
  /** Lecture automatique du justificatif disponible. */
  aiEnabled?: boolean;
  /** Retour après enregistrement (« tresorerie »). */
  back?: string;
  /** Proposer « Déjà payée » (saisie d'une dépense depuis la trésorerie). */
  askPaid?: boolean;
}) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(async (prev, form) => {
    // Le justificatif part tel quel ; une photo trop lourde pour l'envoi est réduite.
    const f = form.get("file");
    if (f instanceof File && f.size > MAX_FILE && f.type.startsWith("image/")) form.set("file", await resizeImage(f, 2600, 0.9));
    return savePurchaseInvoiceAction(prev, form);
  }, {});
  const v: Values = state.values ?? initial;
  const e = state.errors ?? {};
  const val = (k: string) => v[k] ?? "";
  const [kind, setKind] = useState<keyof typeof RECEIPT_KINDS>((val("receiptKind") as keyof typeof RECEIPT_KINDS) || "facture");
  const [supplierId, setSupplierId] = useState(val("supplierId") || (val("newSupplierName") ? NEW : ""));
  const [newSupplier, setNewSupplier] = useState(val("newSupplierName"));
  const [number, setNumber] = useState(val("supplierNumber"));
  const [date, setDate] = useState(val("invoiceDate"));
  const [ht, setHt] = useState(val("totalHt"));
  const [tax, setTax] = useState(val("totalTax"));
  const [paid, setPaid] = useState(val("paid") === "on" || (askPaid && !state.values));
  const [file, setFile] = useState<File | null>(null);
  const [reading, startReading] = useTransition();
  const [readMsg, setReadMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const invoice = kind === "facture";
  const ttc = (parseEuros(ht || "0") ?? 0) + (invoice ? (parseEuros(tax || "0") ?? 0) : 0);
  const fileTooBig = !!file && file.size > MAX_FILE && !file.type.startsWith("image/");

  function read() {
    if (!file) return;
    setReadMsg(null);
    startReading(async () => {
      const fd = new FormData();
      fd.set("file", file.size > MAX_FILE && file.type.startsWith("image/") ? await resizeImage(file, 2600, 0.9) : file);
      const r = await readReceiptAction(fd);
      if (!r.ok) {
        setReadMsg({ ok: false, text: r.error });
        return;
      }
      const x = r.reading;
      const k = x.kind === "facture" ? "facture" : "ticket";
      setKind(k);
      if (r.supplierId) setSupplierId(r.supplierId);
      else if (x.supplier) {
        setSupplierId(NEW);
        setNewSupplier(x.supplier);
      }
      if (x.number) setNumber(x.number);
      if (x.date) setDate(x.date);
      if (k === "facture" && x.htCents != null) {
        setHt(centsToInput(x.htCents) ?? "");
        setTax(centsToInput(x.taxCents ?? (x.ttcCents != null ? x.ttcCents - x.htCents : 0)) ?? "");
      } else if (x.ttcCents != null) {
        setHt(centsToInput(x.ttcCents) ?? "");
        setTax("");
      }
      setReadMsg({ ok: true, text: `Lu automatiquement : vérifiez chaque champ avant d'enregistrer.${x.notes ? ` ${x.notes}` : ""}` });
    });
  }

  return (
    <form action={action} className="space-y-4" noValidate data-testid="expense-form">
      <input type="hidden" name="id" value={val("id")} />
      <input type="hidden" name="receiptKind" value={kind} />
      {val("cashItemId") && <input type="hidden" name="cashItemId" value={val("cashItemId")} />}
      {back && <input type="hidden" name="back" value={back} />}
      <FormError message={e._form} />

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Justificatif</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type de justificatif">
            {(Object.entries(RECEIPT_KINDS) as [keyof typeof RECEIPT_KINDS, string][]).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cx("min-h-10 rounded-full px-3 text-sm ring-1", kind === k ? "bg-brand-600 font-bold text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50")}
              >
                {label}
              </button>
            ))}
          </div>
          {!invoice && (
            <p className="mt-2 text-sm text-slate-600">
              Sans facture, la TVA n&apos;est pas récupérable : saisissez le montant payé (TTC) comme montant de la dépense.
            </p>
          )}
        </div>

        {kind !== "aucun" && (
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <input
              ref={fileRef}
              id="file"
              name="file"
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={fileLocked}
              onChange={(ev) => {
                setFile(ev.target.files?.[0] ?? null);
                setReadMsg(null);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              {fileLocked ? (
                <p className="text-sm text-slate-600">
                  <Icon name="key" className="mr-1 inline size-4" />
                  Justificatif déposé : il fait foi et ne se remplace pas.
                </p>
              ) : (
                <label htmlFor="file" className={cx(buttonStyles.secondary, "cursor-pointer")}>
                  <Icon name="camera" /> {file?.name ?? (hasFile ? "Remplacer le justificatif" : "Photo ou PDF du justificatif")}
                </label>
              )}
              {aiEnabled && file && !fileLocked && (
                <button type="button" onClick={read} disabled={reading} className={cx(buttonStyles.ghost, "text-brand-700")}>
                  <Icon name="eye" /> {reading ? "Lecture…" : "Remplir automatiquement"}
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">Conservé tel quel, horodaté, avec son empreinte, 10 ans. 4 Mo maximum.</p>
            {fileTooBig && <p className="mt-1 text-sm font-bold text-red-700">PDF trop lourd (4 Mo maximum).</p>}
            {readMsg && <p className={cx("mt-2 rounded-lg px-3 py-2 text-sm", readMsg.ok ? "bg-sky-50 text-sky-950" : "bg-red-50 text-red-800")}>{readMsg.text}</p>}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Field label="Fournisseur *" name="supplierId" error={e.supplierId}>
            <select id="supplierId" name="supplierId" className="input" value={supplierId} onChange={(ev) => setSupplierId(ev.target.value)}>
              <option value="">Choisir…</option>
              <option value={NEW}>+ Nouveau fournisseur…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          {supplierId === NEW ? (
            <Field label="Nom du nouveau fournisseur *" name="newSupplierName" error={e.newSupplierName}>
              <TextInput name="newSupplierName" value={newSupplier} onChange={(ev) => setNewSupplier(ev.target.value)} placeholder="Ex. Total Énergies, URSSAF" />
            </Field>
          ) : (
            <span className="hidden lg:block" />
          )}
          <Field label={invoice ? "N° de la facture *" : "N° du ticket ou référence"} name="supplierNumber" error={e.supplierNumber}>
            <TextInput name="supplierNumber" value={number} onChange={(ev) => setNumber(ev.target.value)} error={e.supplierNumber} placeholder={invoice ? "" : "Facultatif"} />
          </Field>
          <Field label="Date *" name="invoiceDate" error={e.invoiceDate}>
            <TextInput name="invoiceDate" type="date" value={date} onChange={(ev) => setDate(ev.target.value)} error={e.invoiceDate} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Field label={invoice ? "Montant HT (€) *" : "Montant payé (€) *"} name="totalHt" error={e.totalHt}>
            <TextInput name="totalHt" inputMode="decimal" value={ht} onChange={(ev) => setHt(ev.target.value)} error={e.totalHt} />
          </Field>
          {invoice ? (
            <Field label="TVA (€)" name="totalTax" error={e.totalTax}>
              <TextInput name="totalTax" inputMode="decimal" value={tax} onChange={(ev) => setTax(ev.target.value)} error={e.totalTax} />
            </Field>
          ) : (
            <input type="hidden" name="totalTax" value="" />
          )}
          <div className="col-span-2 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200 lg:col-span-1">
            <p className="text-sm text-slate-500">Total TTC</p>
            <p className="text-xl font-bold tabular-nums" data-testid="expense-ttc">
              {euros(ttc)}
            </p>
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
          <Field label="Commande fournisseur" name="purchaseOrderId" error={e.purchaseOrderId} hint="Acompte ou solde d'une commande.">
            <select id="purchaseOrderId" name="purchaseOrderId" className="input" defaultValue={val("purchaseOrderId")}>
              <option value="">Aucune</option>
              {orders
                .filter((o) => !supplierId || supplierId === NEW || o.supplierId === supplierId)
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
        {(assets.length > 0 || members.length > 0) && <AssignTo assets={assets} members={members} initial={{ assetId: val("assetId"), memberId: val("memberId"), expenseKind: val("expenseKind") }} errors={e} />}
        {askPaid && (
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <label className="flex min-h-10 cursor-pointer items-center gap-3 font-medium">
              <input type="checkbox" name="paid" className="size-5 accent-brand-600" checked={paid} onChange={(ev) => setPaid(ev.target.checked)} />
              Déjà payée
            </label>
            {paid && (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:max-w-md">
                <Field label="Payée le" name="paidOn" error={e.paidOn}>
                  <input id="paidOn" name="paidOn" type="date" className="input" defaultValue={val("paidOn") || val("invoiceDate")} />
                </Field>
                <Field label="Moyen" name="paymentMethod" error={e.paymentMethod}>
                  <select id="paymentMethod" name="paymentMethod" className="input" defaultValue={val("paymentMethod") || "carte"}>
                    <option value="carte">Carte bancaire</option>
                    <option value="virement">Virement</option>
                    <option value="prelevement">Prélèvement</option>
                    <option value="cheque">Chèque</option>
                    <option value="especes">Espèces</option>
                  </select>
                </Field>
              </div>
            )}
          </div>
        )}
        <Field label="Notes" name="notes" error={e.notes}>
          <TextArea name="notes" defaultValue={val("notes")} error={e.notes} />
        </Field>
      </section>
      <SubmitButton className="w-full lg:w-auto">{askPaid ? "Enregistrer la dépense" : "Enregistrer la facture"}</SubmitButton>
    </form>
  );
}

/** Affecter la dépense à un matériel ou à un membre, avec sa nature (pour leur rentabilité). */
function AssignTo({
  assets,
  members,
  initial,
  errors,
}: {
  assets: { id: string; name: string }[];
  members: { id: string; name: string }[];
  initial: { assetId: string; memberId: string; expenseKind: string };
  errors: Record<string, string>;
}) {
  const [target, setTarget] = useState(initial.assetId ? `a:${initial.assetId}` : initial.memberId ? `m:${initial.memberId}` : "");
  const assetId = target.startsWith("a:") ? target.slice(2) : "";
  const memberId = target.startsWith("m:") ? target.slice(2) : "";
  return (
    <div className="grid gap-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 sm:grid-cols-2" data-testid="assign-to">
      <input type="hidden" name="assetId" value={assetId} />
      <input type="hidden" name="memberId" value={memberId} />
      <Field label="Affecter à" name="assignTo" error={errors.assetId ?? errors.memberId} hint="Véhicule, groupe, outillage, ou une personne de l'équipe.">
        <select id="assignTo" className="input" value={target} onChange={(ev) => setTarget(ev.target.value)}>
          <option value="">Rien en particulier</option>
          {assets.length > 0 && (
            <optgroup label="Matériel">
              {assets.map((a) => (
                <option key={a.id} value={`a:${a.id}`}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          )}
          {members.length > 0 && (
            <optgroup label="Équipe">
              {members.map((m) => (
                <option key={m.id} value={`m:${m.id}`}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </Field>
      {target && (
        <Field label="Nature de la dépense" name="expenseKind" error={errors.expenseKind}>
          <select id="expenseKind" name="expenseKind" className="input" defaultValue={initial.expenseKind || (assetId ? "carburant" : "sous_traitance")}>
            {Object.entries(EXPENSE_KINDS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      )}
    </div>
  );
}
