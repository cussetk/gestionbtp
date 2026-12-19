"use client";

import { useActionState, useState } from "react";
import { cancelCashEntryAction, saveCashItemAction, updateCashBalanceAction, type TreasuryState } from "@/app/(app)/tresorerie/actions";
import { Sheet } from "../sheet";
import { Field, FormError, Icon, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

function Ok({ state }: { state: TreasuryState }) {
  if (!state.ok) return null;
  return (
    <p key={state.at} role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
      {state.ok}
    </p>
  );
}

export function BalanceForm({ balance, on, today }: { balance: string; on: string | null; today: string }) {
  const [state, action] = useActionState<TreasuryState, FormData>(updateCashBalanceAction, {});
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-3" noValidate>
      <Ok state={state} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <Field label="Solde du compte bancaire (€)" name="balance" error={e.balance} hint="Tel qu'affiché par votre banque. Négatif : -800">
          <TextInput name="balance" inputMode="decimal" defaultValue={v.balance ?? balance} error={e.balance} />
        </Field>
        <Field label="Au" name="on" error={e.on}>
          <input id="on" name="on" type="date" className="input" defaultValue={v.on ?? on ?? today} max={today} />
        </Field>
        <SubmitButton className="sm:mb-[22px]">Enregistrer</SubmitButton>
      </div>
    </form>
  );
}

const EVERY = [
  ["", "Une seule fois"],
  ["1", "Tous les mois"],
  ["3", "Tous les trimestres"],
  ["6", "Tous les 6 mois"],
  ["12", "Tous les ans"],
];

export type CashItemView = { id: string; label: string; direction: "entree" | "sortie"; amount: string; nextOn: string; everyMonths: number | null };

export function CashItemButton({ item, today }: { item?: CashItemView; today: string }) {
  const [state, action] = useActionState<TreasuryState, FormData>(saveCashItemAction, {});
  const [openedAt, setOpenedAt] = useState<TreasuryState | null>(null);
  const open = openedAt !== null && (openedAt === state || !!state.errors);
  const [direction, setDirection] = useState<"entree" | "sortie">(item?.direction ?? "sortie");
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <>
      {item ? (
        <button type="button" onClick={() => setOpenedAt(state)} className={cx(buttonStyles.ghost, "min-h-9 px-2.5 text-sm")}>
          Modifier
        </button>
      ) : (
        <button type="button" onClick={() => setOpenedAt(state)} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
          <Icon name="plus" className="size-4" /> Ajouter
        </button>
      )}
      {open && (
        <Sheet title={item ? "Modifier la prévision" : "Charge ou rentrée prévue"} onClose={() => setOpenedAt(null)}>
          <form action={action} className="space-y-4" noValidate>
            {item && <input type="hidden" name="id" value={item.id} />}
            <input type="hidden" name="direction" value={direction} />
            <FormError message={e._form} />
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1" role="radiogroup" aria-label="Sens">
              {(
                [
                  ["sortie", "Sortie (charge)"],
                  ["entree", "Entrée"],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={direction === k}
                  onClick={() => setDirection(k)}
                  className={cx("min-h-11 rounded-lg text-sm font-bold", direction === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}
                >
                  {l}
                </button>
              ))}
            </div>
            <Field label="Libellé" name="label" error={e.label}>
              <TextInput name="label" defaultValue={v.label ?? item?.label} placeholder="Loyer de l'atelier, salaires, URSSAF…" error={e.label} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Montant (€)" name="amount" error={e.amount}>
                <TextInput name="amount" inputMode="decimal" defaultValue={v.amount ?? item?.amount} error={e.amount} />
              </Field>
              <Field label="Prochaine date" name="nextOn" error={e.nextOn}>
                <input id="nextOn" name="nextOn" type="date" className="input" defaultValue={v.nextOn ?? item?.nextOn ?? today} />
              </Field>
            </div>
            <Field label="Fréquence" name="everyMonths" error={e.everyMonths}>
              <select id="everyMonths" name="everyMonths" className="input" defaultValue={v.everyMonths ?? (item ? (item.everyMonths ? String(item.everyMonths) : "") : "1")}>
                {EVERY.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <SubmitButton className="w-full">{item ? "Enregistrer" : "Ajouter"}</SubmitButton>
          </form>
        </Sheet>
      )}
    </>
  );
}

/** Annuler une entrée hors vente : motif obligatoire, l'entrée reste visible, barrée. */
export function CancelEntryForm({ id }: { id: string }) {
  const [state, action] = useActionState<TreasuryState, FormData>(cancelCashEntryAction, {});
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-bold text-slate-500">Annuler</summary>
      <form action={action} className="mt-1 flex flex-wrap gap-2">
        <input type="hidden" name="id" value={id} />
        <input name="reason" required maxLength={300} placeholder="Motif" aria-label="Motif de l'annulation" className="input min-h-9 min-w-0 flex-1 py-1 text-sm" />
        <SubmitButton variant="danger" className="min-h-9 px-3 text-sm" pendingLabel="…">
          Annuler l&apos;entrée
        </SubmitButton>
        <FormError message={state.errors?._form} />
      </form>
    </details>
  );
}
