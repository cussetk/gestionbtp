"use client";

import { useActionState, useState } from "react";
import { savePrimeTypeAction, type SettingsState } from "@/app/(app)/reglages/actions";
import { Field, FormError, TextInput } from "../ui";
import { SubmitButton } from "../submit-button";
import { SavedNotice } from "../settings-ui";

export type PrimeFormInitial = {
  id: string;
  name: string;
  label: string;
  payer: string;
  amountMode: "fixe" | "pourcentage" | "libre";
  amount: string;
  percent: string;
  treatment: "avancee" | "informative";
  paymentDelayDays: string;
  mentions: string;
};

/** Création ou modification d'une prime enregistrée. */
export function PrimeTypeForm({ initial, submitLabel }: { initial?: PrimeFormInitial; submitLabel: string }) {
  const [state, action] = useActionState<SettingsState, FormData>(savePrimeTypeAction, {});
  const e = state.errors ?? {};
  const v = state.values;
  const k = initial?.id ?? "new";
  const [mode, setMode] = useState<string>(v?.amountMode ?? initial?.amountMode ?? "fixe");
  const [treatment, setTreatment] = useState<string>(v?.treatment ?? initial?.treatment ?? "avancee");
  return (
    <form action={action} className="space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-line">
      <input type="hidden" name="id" value={initial?.id ?? ""} />
      <FormError message={e._form} />
      <SavedNotice text={state.ok} />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Field label="Nom interne" name={`name-${k}`} error={e.name} hint="Pour la retrouver dans vos devis, ex. « Agir Plus 9000 BTU A+++ ».">
          <TextInput id={`name-${k}`} name="name" defaultValue={v?.name ?? initial?.name} error={e.name} />
        </Field>
        <Field label="Libellé sur le devis" name={`label-${k}`} error={e.label} hint="Ex. « Prime Agir Plus EDF ».">
          <TextInput id={`label-${k}`} name="label" defaultValue={v?.label ?? initial?.label} error={e.label} />
        </Field>
        <Field label="Organisme qui verse la prime" name={`payer-${k}`} error={e.payer}>
          <TextInput id={`payer-${k}`} name="payer" defaultValue={v?.payer ?? initial?.payer} error={e.payer} placeholder="EDF Archipel Guadeloupe" />
        </Field>
        <Field label="Délai de versement (jours après la facture)" name={`delay-${k}`} error={e.paymentDelayDays} hint="Pour placer le versement dans votre trésorerie.">
          <TextInput id={`delay-${k}`} name="paymentDelayDays" inputMode="numeric" defaultValue={v?.paymentDelayDays ?? initial?.paymentDelayDays ?? "60"} error={e.paymentDelayDays} />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">Comment la prime est décomptée</legend>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {[
            { value: "avancee", title: "Je l'avance au client", text: "Déduite du reste à payer du client ; vous attendez le versement de l'organisme (trésorerie)." },
            { value: "informative", title: "Le client la perçoit lui-même", text: "Indiquée sur le devis à titre d'information, sans changer ce qu'il vous doit." },
          ].map((o) => (
            <label key={o.value} className="flex cursor-pointer gap-3 rounded-xl bg-white p-3 ring-1 ring-line has-[:checked]:ring-2 has-[:checked]:ring-brand-600">
              <input type="radio" name="treatment" value={o.value} checked={treatment === o.value} onChange={() => setTreatment(o.value)} className="mt-0.5 size-5 accent-brand-600" />
              <span>
                <span className="block font-bold">{o.title}</span>
                <span className="text-sm text-slate-600">{o.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[14rem_1fr]">
        <Field label="Montant proposé" name={`mode-${k}`}>
          <select id={`mode-${k}`} name="amountMode" className="input" value={mode} onChange={(ev) => setMode(ev.target.value)}>
            <option value="fixe">Montant fixe (€)</option>
            <option value="pourcentage">Pourcentage du TTC</option>
            <option value="libre">Saisi sur chaque devis</option>
          </select>
        </Field>
        {mode === "fixe" && (
          <Field label="Montant (€)" name={`amount-${k}`} error={e.amount}>
            <TextInput id={`amount-${k}`} name="amount" inputMode="decimal" defaultValue={v?.amount ?? initial?.amount} error={e.amount} placeholder="300,00" />
          </Field>
        )}
        {mode === "pourcentage" && (
          <Field label="Pourcentage (%)" name={`percent-${k}`} error={e.percent}>
            <TextInput id={`percent-${k}`} name="percent" inputMode="decimal" defaultValue={v?.percent ?? initial?.percent} error={e.percent} placeholder="10" />
          </Field>
        )}
      </div>

      <Field label="Mentions imprimées sur le devis et la facture" name={`mentions-${k}`} error={e.mentions} hint="Une mention par ligne, comme demandé par l'organisme ou votre partenaire.">
        <textarea
          id={`mentions-${k}`}
          name="mentions"
          rows={3}
          className="input"
          defaultValue={v?.mentions ?? initial?.mentions}
          placeholder="Opération réalisée dans le cadre du programme Agir Plus d'EDF…"
        />
      </Field>
      <SubmitButton variant="secondary">{submitLabel}</SubmitButton>
    </form>
  );
}
