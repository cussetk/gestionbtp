"use client";

import { useActionState } from "react";
import { deletePurchaseInvoiceAction, markPaidAction, type PaidState } from "@/app/(app)/factures-achat/actions";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { FormError, Icon } from "../ui";
import { SubmitButton } from "../submit-button";

/** Paiement d'une dépense : marquer payée, ou annuler le paiement avec un motif (gardé en trace). */
export function PaidPanel({ id, paidLabel, dueLabel, today }: { id: string; paidLabel: string | null; dueLabel: string; today: string }) {
  const [state, action] = useActionState<PaidState, FormData>(markPaidAction, {});
  if (paidLabel) {
    return (
      <div className="space-y-2">
        <p className="font-bold text-emerald-800">
          <Icon name="check" className="mr-1 inline size-5" />
          {paidLabel}
        </p>
        <details>
          <summary className="cursor-pointer text-sm font-bold text-slate-500">Annuler le paiement</summary>
          <form action={action} className="mt-2 flex flex-wrap gap-2">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="unpay" value="1" />
            <input name="reason" required maxLength={300} placeholder="Motif (ex. prélèvement rejeté)" aria-label="Motif de l'annulation" className="input min-h-10 min-w-0 flex-1 text-sm" />
            <SubmitButton variant="danger" className="min-h-10 px-3 text-sm" pendingLabel="…">
              Annuler le paiement
            </SubmitButton>
          </form>
          <p className="mt-1 text-xs text-slate-500">Le motif et la date du paiement annulé restent dans les notes de la dépense.</p>
        </details>
        <FormError message={state.error} />
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="id" value={id} />
      <p className="w-full font-bold">{dueLabel}</p>
      <label className="text-sm">
        Payée le
        <input type="date" name="paidOn" defaultValue={today} max={today} className="input mt-1" />
      </label>
      <label className="text-sm">
        Moyen
        <select name="method" className="input mt-1" defaultValue="virement">
          {Object.entries(PAYMENT_METHOD_LABELS)
            .filter(([k]) => k !== "prime")
            .map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
        </select>
      </label>
      <SubmitButton>Marquer payée</SubmitButton>
      <FormError message={state.error} />
    </form>
  );
}

export function DeleteExpenseButton({ id }: { id: string }) {
  const [state, action] = useActionState<PaidState, FormData>(deletePurchaseInvoiceAction, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="danger" confirm="Supprimer cette facture d'achat ?">
        <Icon name="archive" /> Supprimer la facture
      </SubmitButton>
      <FormError message={state.error} />
    </form>
  );
}
