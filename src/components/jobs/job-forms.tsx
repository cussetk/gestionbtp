"use client";

import { useActionState, useState } from "react";
import Link from "@/components/link";
import { addJobCostAction, updateCostRatesAction, type JobFormState } from "@/app/(app)/chantiers/actions";
import { JOB_COST_KINDS } from "@/lib/jobs";
import { Field, FormError, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { SavedNotice } from "../settings-ui";
import { Sheet } from "../sheet";

export function AddJobCostButton({ documentId, team, today }: { documentId: string; team: { id: string; name: string; kind?: "salarie" | "sous_traitant" }[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
        Ajouter un coût
      </button>
      {open && (
        <Sheet title="Ajouter un coût au chantier" onClose={() => setOpen(false)}>
          <AddJobCostForm key={n} documentId={documentId} team={team} today={today} onAnother={() => setN(n + 1)} />
        </Sheet>
      )}
    </>
  );
}

function AddJobCostForm({ documentId, team, today, onAnother }: { documentId: string; team: { id: string; name: string; kind?: "salarie" | "sous_traitant" }[]; today: string; onAnother: () => void }) {
  const [state, action] = useActionState<JobFormState, FormData>(addJobCostAction, {});
  const e = state.errors ?? {};
  const [kind, setKind] = useState("main_oeuvre");
  const labour = kind === "main_oeuvre";
  if (state.ok) {
    return (
      <div className="space-y-3">
        <SavedNotice text={state.ok} />
        <button type="button" onClick={onAnother} className={cx(buttonStyles.secondary, "w-full")}>
          Ajouter un autre coût
        </button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="documentId" value={documentId} />
      <FormError message={e._form} />
      <Field label="Type" name="kind" error={e.kind}>
        <select id="kind" name="kind" className="input" value={kind} onChange={(ev) => setKind(ev.target.value)}>
          {JOB_COST_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
      </Field>
      {kind === "sous_traitance" && (
        <div className="space-y-2">
          <Field label="Sous-traitant" name="userId" error={e.userId}>
            <select id="userId" name="userId" className="input" defaultValue="">
              <option value="">Non précisé</option>
              {team
                .filter((t) => t.kind === "sous_traitant")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name.replace(/ \(sous-traitant\)$/, "")}
                  </option>
                ))}
            </select>
          </Field>
          {!team.some((t) => t.kind === "sous_traitant") && (
            <p className="text-sm text-slate-600">
              Aucun sous-traitant dans l&apos;équipe.{" "}
              <Link href="/equipe/sous-traitant" className="font-bold text-brand-700">
                Ajouter un sous-traitant
              </Link>
            </p>
          )}
          <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200">
            Vous avez sa facture ? Saisissez-la plutôt dans Factures d&apos;achat, avec ce chantier et « Affecter à » ce sous-traitant : elle ne sera comptée qu&apos;une fois.
          </p>
        </div>
      )}
      {labour && (
        <Field label="Qui ?" name="userId" error={e.userId}>
          <select id="userId" name="userId" className="input" defaultValue="">
            <option value="">—</option>
            {team.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={labour || kind === "sous_traitance" ? "Libellé (facultatif)" : "Libellé *"} name="label" error={e.label}>
        <TextInput name="label" error={e.label} placeholder={labour ? "Préparation, finitions…" : kind === "sous_traitance" ? "Raccordement électrique, carottage…" : "Gasoil, nacelle, location…"} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={labour ? "Heures" : kind === "sous_traitance" ? "Quantité (jours, forfaits…)" : "Quantité"} name="quantity" error={e.quantity}>
          <TextInput name="quantity" inputMode="decimal" defaultValue="1" error={e.quantity} />
        </Field>
        <Field label={labour ? "Coût horaire (€)" : "Coût unitaire HT (€)"} name="unitCost" error={e.unitCost} hint={labour ? "Vide : coût horaire réglé pour la personne." : undefined}>
          <TextInput name="unitCost" inputMode="decimal" error={e.unitCost} />
        </Field>
      </div>
      <Field label="Date" name="on" error={e.on}>
        <TextInput name="on" type="date" defaultValue={today} error={e.on} />
      </Field>
      <SubmitButton className="w-full">Ajouter</SubmitButton>
    </form>
  );
}

export function CostRatesForm({ defaultCost, members }: { defaultCost: string; members: { id: string; name: string; cost: string }[] }) {
  const [state, action] = useActionState<JobFormState, FormData>(updateCostRatesAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6" noValidate>
      <FormError message={e._form} />
      <SavedNotice key={state.at} text={state.ok} />
      <p className="text-sm text-slate-600">
        Coût d&apos;une heure de travail pour l&apos;entreprise (salaire brut + charges, ou votre rémunération horaire visée). Il sert à chiffrer les heures passées sur les chantiers. Seules les personnes ayant le droit « rentabilité des chantiers » le voient.
      </p>
      <Field label="Coût horaire par défaut (€)" name="labourHourCost" error={e.labourHourCost}>
        <TextInput name="labourHourCost" inputMode="decimal" defaultValue={defaultCost} error={e.labourHourCost} className="input max-w-40" />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-bold">Par personne (vide : coût par défaut)</legend>
        {members.map((m) => (
          <label key={m.id} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-[15px]">{m.name}</span>
            <input name={`member:${m.id}`} className="input w-32 text-right" inputMode="decimal" defaultValue={m.cost} aria-label={`Coût horaire de ${m.name}`} />
            <span className="text-sm text-slate-500">€/h</span>
          </label>
        ))}
      </fieldset>
      <SubmitButton className="w-full lg:w-auto">Enregistrer</SubmitButton>
    </form>
  );
}
