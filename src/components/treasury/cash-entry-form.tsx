"use client";

import { useActionState } from "react";
import { addCashEntryAction, type TreasuryState } from "@/app/(app)/tresorerie/actions";
import { CASH_ENTRY_CATEGORIES } from "@/lib/validation";
import { Field, FormError, TextInput } from "../ui";
import { SubmitButton } from "../submit-button";

/** Entrée d'argent hors vente : ne se modifie plus une fois enregistrée (elle s'annule). */
export function CashEntryForm({ today }: { today: string }) {
  const [state, action] = useActionState<TreasuryState, FormData>(addCashEntryAction, {});
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form action={action} key={state.at} className="space-y-3" noValidate>
      <FormError message={e._form} />
      {state.ok && (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {state.ok}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Nature" name="category" error={e.category}>
          <select id="category" name="category" className="input" defaultValue={v.category ?? "apport"}>
            {Object.entries(CASH_ENTRY_CATEGORIES).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Libellé *" name="label" error={e.label}>
          <TextInput name="label" defaultValue={v.label} error={e.label} placeholder="Ex. Apport en compte courant" />
        </Field>
        <Field label="Montant (€) *" name="amount" error={e.amount}>
          <TextInput name="amount" inputMode="decimal" defaultValue={v.amount} error={e.amount} />
        </Field>
        <Field label="Reçu le *" name="receivedOn" error={e.receivedOn}>
          <input id="receivedOn" name="receivedOn" type="date" className="input" defaultValue={v.receivedOn ?? today} max={today} />
        </Field>
        <Field label="Mode" name="method" error={e.method}>
          <select id="method" name="method" className="input" defaultValue={v.method ?? "virement"}>
            <option value="virement">Virement</option>
            <option value="cheque">Chèque</option>
            <option value="especes">Espèces</option>
            <option value="carte">Carte bancaire</option>
            <option value="prelevement">Prélèvement</option>
          </select>
        </Field>
        <Field label="Référence" name="reference" error={e.reference}>
          <TextInput name="reference" defaultValue={v.reference} error={e.reference} />
        </Field>
      </div>
      <p className="text-xs text-slate-500">Une entrée enregistrée ne se modifie plus : en cas d&apos;erreur, annulez-la avec un motif et saisissez-la à nouveau.</p>
      <SubmitButton variant="secondary">Enregistrer l&apos;entrée</SubmitButton>
    </form>
  );
}
