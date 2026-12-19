"use client";

import { useState } from "react";
import { manualPaymentAction, manualSubscriptionAction, stopSubscriptionAction } from "@/app/admin/gestion-actions";
import { PLAN_OFFERS, euros, planByKey } from "@/lib/offer";
import { subscriptionAmountCents } from "@/lib/billing";
import { SubmitButton } from "../submit-button";
import { Field, TextInput, buttonStyles, cx } from "../ui";
import { ActionForm } from "./action-form";

/** Abonnement hors Stripe (virement, chèque, tarif négocié) : il compte dans le revenu mensuel. */
export function ManualSubscriptionForm({
  orgId,
  current,
}: {
  orgId: string;
  current: { planKey: string; cycle: string; users: number; amountCents: number } | null;
}) {
  const [planKey, setPlanKey] = useState(current?.planKey ?? "pro");
  const [cycle, setCycle] = useState(current?.cycle === "annuel" ? "annuel" : "mensuel");
  const [users, setUsers] = useState(current?.users ?? planByKey("pro")!.usersIncluded);
  const list = subscriptionAmountCents(planKey, cycle as "mensuel" | "annuel", Math.max(1, users || 1));
  return (
    <ActionForm action={manualSubscriptionAction}>
      {(s) => (
        <>
          <input type="hidden" name="orgId" value={orgId} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Formule" name="planKey">
              <select id="planKey" name="planKey" className="input" value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
                {PLAN_OFFERS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Périodicité" name="cycle" error={s.errors?.cycle}>
              <select id="cycle" name="cycle" className="input" value={cycle} onChange={(e) => setCycle(e.target.value)}>
                <option value="mensuel">Mensuel</option>
                <option value="annuel">Annuel</option>
              </select>
            </Field>
            <Field label="Utilisateurs" name="users" error={s.errors?.users}>
              <TextInput name="users" type="number" min={1} max={200} value={users} onChange={(e) => setUsers(Number(e.target.value))} error={s.errors?.users} />
            </Field>
            <Field label="Prix HT (€)" name="amount" error={s.errors?.amount} hint={`Tarif : ${euros(list)}`}>
              <TextInput name="amount" inputMode="decimal" placeholder={(list / 100).toFixed(2).replace(".", ",")} error={s.errors?.amount} />
            </Field>
          </div>
          <Field label="Note (facultatif)" name="note">
            <TextInput name="note" placeholder="Ex. virement le 5 du mois, tarif pionnier" />
          </Field>
          <SubmitButton className="w-full" pendingLabel="Enregistrement…">
            {current ? "Mettre à jour l'abonnement" : "Enregistrer l'abonnement"}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function ManualPaymentForm({ orgId, today }: { orgId: string; today: string }) {
  return (
    <ActionForm action={manualPaymentAction}>
      {(s) => (
        <>
          <input type="hidden" name="orgId" value={orgId} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Montant reçu (€)" name="amount" error={s.errors?.amount}>
              <TextInput name="amount" inputMode="decimal" placeholder="47,88" error={s.errors?.amount} />
            </Field>
            <Field label="Reçu le" name="on">
              <TextInput name="on" type="date" defaultValue={today} />
            </Field>
          </div>
          <Field label="Note" name="note">
            <TextInput name="note" placeholder="Virement, chèque…" />
          </Field>
          <SubmitButton variant="secondary" className="w-full" pendingLabel="…">
            Enregistrer le paiement
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function StopSubscriptionForm({ orgId }: { orgId: string }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={cx(buttonStyles.danger, "w-full")}>
        Arrêter l&apos;abonnement
      </button>
    );
  return (
    <ActionForm action={stopSubscriptionAction} className="rounded-2xl bg-red-50 p-3 ring-1 ring-red-200">
      <input type="hidden" name="orgId" value={orgId} />
      <Field label="Motif" name="reason">
        <TextInput name="reason" placeholder="Ex. fermeture de l'entreprise" />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className={buttonStyles.secondary}>
          Annuler
        </button>
        <SubmitButton variant="danger" pendingLabel="…">
          Arrêter
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
