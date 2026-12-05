"use client";

import { useActionState, useState } from "react";
import { updateFollowUpAction, type FollowUpState } from "@/app/(app)/pipeline/actions";
import { formatIsoDate } from "@/lib/dates";
import { Sheet } from "../sheet";
import { Field, FormError, Icon, TextArea, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

/** Prochaine action sur un devis : une date et une note (« rappeler après les congés »…). */
export function FollowUpButton({ id, label, on, note, today }: { id: string; label: string; on: string | null; note: string | null; today: string }) {
  const [state, action] = useActionState<FollowUpState, FormData>(updateFollowUpAction, {});
  // Ouvert jusqu'à un enregistrement réussi (un état sans erreur referme le panneau).
  const [openedAt, setOpenedAt] = useState<FollowUpState | null>(null);
  const open = openedAt !== null && (openedAt === state || !!state.errors);
  const setOpen = (v: boolean) => setOpenedAt(v ? state : null);
  const e = state.errors ?? {};
  const due = on && on <= today;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          "flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold ring-1",
          due ? "bg-amber-50 text-amber-900 ring-amber-300" : on ? "bg-white text-slate-700 ring-slate-200" : "bg-white text-brand-700 ring-brand-200",
        )}
      >
        <Icon name="clock" className="size-3.5" />
        {on ? `${due ? "À relancer" : "Relance"} le ${formatIsoDate(on, "medium")}` : "Prévoir une relance"}
      </button>
      {open && (
        <Sheet title={`Suivi : ${label}`} onClose={() => setOpen(false)}>
          <form action={action} className="space-y-4">
            <input type="hidden" name="id" value={id} />
            <FormError message={e._form} />
            <Field label="Prochaine relance le" name="on" error={e.on}>
              <input id="on" name="on" type="date" className="input" defaultValue={on ?? ""} />
            </Field>
            <Field label="Note" name="note" error={e.note} hint="Visible seulement par votre équipe.">
              <TextArea name="note" rows={3} defaultValue={note ?? ""} placeholder="Ex. le client attend l'accord de son syndic" error={e.note} />
            </Field>
            <div className="flex gap-2">
              {on && (
                <button
                  type="submit"
                  className={cx(buttonStyles.ghost, "min-h-11 px-3 text-sm")}
                  onClick={(ev) => {
                    const f = ev.currentTarget.form!;
                    (f.elements.namedItem("on") as HTMLInputElement).value = "";
                  }}
                >
                  Retirer la date
                </button>
              )}
              <SubmitButton className="ml-auto">Enregistrer</SubmitButton>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}
