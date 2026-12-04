"use client";

import { useActionState, useState, type ReactNode } from "react";
import { adjustStockAction, addSerialsAction, type StockFormState } from "@/app/(app)/stock/actions";
import { unitShort } from "@/lib/catalog";
import { formatQuantity } from "@/lib/documents";
import { Field, FormError, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { SavedNotice } from "../settings-ui";

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl lg:max-w-md lg:rounded-3xl">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Bouton « Ajuster » d'une ligne de stock (entrée, sortie, inventaire ; ou ajout de n° de série). */
export function StockAdjustButton({
  item,
  label,
}: {
  item: { id: string; name: string; unit: string; trackSerial: boolean; quantityX1000: number };
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm")} aria-label={`${label ?? "Ajuster le stock"} : ${item.name}`}>
        {label ?? (item.trackSerial ? "Ajouter" : "Ajuster")}
      </button>
      {open && (
        <Sheet title={item.name} onClose={() => setOpen(false)}>
          {item.trackSerial ? <SerialsForm itemId={item.id} /> : <AdjustForm item={item} />}
        </Sheet>
      )}
    </>
  );
}

function AdjustForm({ item }: { item: { id: string; unit: string; quantityX1000: number } }) {
  const [state, action] = useActionState<StockFormState, FormData>(adjustStockAction, {});
  const e = state.errors ?? {};
  const [mode, setMode] = useState("ajout");
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="itemId" value={item.id} />
      <p className="text-sm text-slate-600">
        En stock : <span className="font-bold">{formatQuantity(item.quantityX1000)} {unitShort(item.unit)}</span>
      </p>
      <FormError message={e._form} />
      <SavedNotice key={state.at} text={state.ok} />
      <fieldset className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1">
        <legend className="sr-only">Opération</legend>
        {[
          ["ajout", "Entrée"],
          ["retrait", "Sortie"],
          ["inventaire", "Inventaire"],
        ].map(([k, label]) => (
          <label key={k} className={cx("flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-bold", mode === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}>
            <input type="radio" name="mode" value={k} checked={mode === k} onChange={() => setMode(k)} className="sr-only" />
            {label}
          </label>
        ))}
      </fieldset>
      <Field label={mode === "inventaire" ? `Quantité comptée (${unitShort(item.unit)})` : `Quantité (${unitShort(item.unit)})`} name="quantity" error={e.quantity}>
        <TextInput name="quantity" inputMode="decimal" error={e.quantity} />
      </Field>
      <Field label="Motif" name="note" error={e.note}>
        <TextInput name="note" placeholder="Stock de départ, casse, retour…" error={e.note} />
      </Field>
      <SubmitButton className="w-full">Enregistrer</SubmitButton>
    </form>
  );
}

function SerialsForm({ itemId }: { itemId: string }) {
  const [state, action] = useActionState<StockFormState, FormData>(addSerialsAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="itemId" value={itemId} />
      <p className="text-sm text-slate-600">Appareils déjà au dépôt, retour client… Pour une livraison fournisseur, passez par la réception de la commande.</p>
      <FormError message={e._form} />
      <SavedNotice key={state.at} text={state.ok} />
      <Field label="Numéros de série" name="serials" error={e.serials} hint="Un numéro par ligne.">
        <textarea id="serials" name="serials" rows={4} className="input font-mono text-sm" />
      </Field>
      <Field label="Motif" name="note" error={e.note}>
        <TextInput name="note" placeholder="Stock de départ, retour SAV…" error={e.note} />
      </Field>
      <SubmitButton className="w-full">Ajouter au stock</SubmitButton>
    </form>
  );
}
