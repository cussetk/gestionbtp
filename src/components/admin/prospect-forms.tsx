"use client";

import { useActionState, useState } from "react";
import { importProspectsAction, logActivityAction, prospectionGoalAction, saveProspectAction, saveTemplateAction, type ActState } from "@/app/admin/gestion-actions";
import { ACTIVITY_KINDS, PRIORITIES, PROSPECT_STAGES, type Template } from "@/lib/prospects";
import { PLAN_OFFERS } from "@/lib/offer";
import { SubmitButton } from "../submit-button";
import { Field, FormError, TextArea, TextInput, cx } from "../ui";
import { ActionForm } from "./action-form";

export type ProspectDefaults = Partial<Record<string, string | number | null>>;

export function ProspectForm({ id, defaults = {}, today }: { id?: string; defaults?: ProspectDefaults; today: string }) {
  const [state, action] = useActionState<ActState, FormData>(saveProspectAction, {});
  const e = state.errors ?? {};
  const v = (k: string) => (defaults[k] ?? "") as string;
  return (
    <form action={action} className="space-y-5">
      {id && <input type="hidden" name="id" value={id} />}
      <FormError message={state.error} />
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-bold text-slate-700">Entreprise</legend>
        <Field label="Nom de l'entreprise" name="company" error={e.company}>
          <TextInput name="company" defaultValue={v("company")} error={e.company} autoFocus={!id} />
        </Field>
        <Field label="Commune" name="city">
          <TextInput name="city" defaultValue={v("city")} placeholder="Le Gosier" />
        </Field>
        <Field label="Métier" name="trade">
          <TextInput name="trade" defaultValue={v("trade") || "Climatisation"} />
        </Field>
        <Field label="Taille" name="size">
          <TextInput name="size" defaultValue={v("size")} placeholder="Ex. 3 techniciens" />
        </Field>
        <Field label="Site internet" name="website">
          <TextInput name="website" defaultValue={v("website")} inputMode="url" />
        </Field>
        <Field label="SIREN / SIRET" name="siren">
          <TextInput name="siren" defaultValue={v("siren")} inputMode="numeric" />
        </Field>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-bold text-slate-700">Contact</legend>
        <Field label="Nom du contact" name="contactName">
          <TextInput name="contactName" defaultValue={v("contactName")} placeholder="Prénom Nom" />
        </Field>
        <Field label="Téléphone" name="phone" error={e.phone}>
          <TextInput name="phone" type="tel" defaultValue={v("phone")} error={e.phone} placeholder="0690 12 34 56" />
        </Field>
        <Field label="E-mail" name="email" error={e.email}>
          <TextInput name="email" type="email" defaultValue={v("email")} error={e.email} />
        </Field>
        <Field label="Source" name="source">
          <TextInput name="source" defaultValue={v("source")} placeholder="Salon, bouche-à-oreille, PagesJaunes…" />
        </Field>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-bold text-slate-700">Suivi</legend>
        <Field label="Étape" name="stage">
          <select id="stage" name="stage" className="input" defaultValue={v("stage") || "nouveau"}>
            {PROSPECT_STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priorité" name="priority">
          <select id="priority" name="priority" className="input" defaultValue={v("priority") || "moyenne"}>
            <option value="">—</option>
            {Object.entries(PRIORITIES).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Formule visée" name="planKey">
          <select id="planKey" name="planKey" className="input" defaultValue={v("planKey")}>
            <option value="">Je ne sais pas encore</option>
            {PLAN_OFFERS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Utilisateurs estimés" name="usersEstimate">
          <TextInput name="usersEstimate" type="number" min={1} defaultValue={v("usersEstimate")} />
        </Field>
        <Field label="Prochaine action" name="nextAction">
          <TextInput name="nextAction" defaultValue={v("nextAction") || (id ? "" : "Premier appel")} />
        </Field>
        <Field label="Pour le" name="nextActionOn">
          <TextInput name="nextActionOn" type="date" defaultValue={v("nextActionOn") || (id ? "" : today)} />
        </Field>
      </fieldset>
      <Field label="Notes" name="notes">
        <TextArea name="notes" defaultValue={v("notes")} rows={4} />
      </Field>
      <SubmitButton className="w-full sm:w-auto" pendingLabel="Enregistrement…">
        {id ? "Enregistrer" : "Ajouter le prospect"}
      </SubmitButton>
    </form>
  );
}

const QUICK = ["appel", "whatsapp", "email", "demo", "rdv", "note"] as const;

/** Noter un échange et fixer la suite, en un geste. */
export function QuickLog({ id, nextAction, nextActionOn, today }: { id: string; nextAction: string | null; nextActionOn: string | null; today: string }) {
  const [kind, setKind] = useState<(typeof QUICK)[number]>("appel");
  return (
    <ActionForm action={logActivityAction} messages="bottom">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="kind" value={kind} />
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Type d'échange">
            {QUICK.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cx("min-h-9 rounded-full px-3 text-sm font-semibold ring-1", kind === k ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200")}
              >
                {ACTIVITY_KINDS[k]}
              </button>
            ))}
          </div>
          <TextArea name="text" key={s.at} rows={2} placeholder="Ce qui s'est dit, objections, prochaine étape…" error={s.errors?.text} aria-label="Compte rendu" />
          {s.errors?.text && <p className="text-sm text-red-600">{s.errors.text}</p>}
          <div className="grid grid-cols-[minmax(0,1fr)_10rem] gap-2">
            <TextInput name="nextAction" defaultValue={nextAction ?? ""} key={`a${s.at}`} placeholder="Prochaine action" aria-label="Prochaine action" />
            <TextInput name="nextActionOn" type="date" min={today} defaultValue={nextActionOn ?? ""} key={`d${s.at}`} aria-label="Date de la prochaine action" />
          </div>
          <SubmitButton className="w-full" pendingLabel="…">
            Enregistrer l&apos;échange
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function GoalForm({ goal }: { goal: number }) {
  return (
    <ActionForm action={prospectionGoalAction} className="flex flex-wrap items-end gap-2 space-y-0" messages="none">
      {(s) => (
        <>
          <label className="text-xs text-slate-500" htmlFor="goal">
            Objectif de clients
            <input id="goal" name="goal" type="number" min={1} defaultValue={goal} className="input mt-1 min-h-10 w-24 py-1.5" />
          </label>
          <SubmitButton variant="secondary" className="min-h-10 px-3 text-sm" pendingLabel="…">
            {s.ok ? "Enregistré" : "Changer"}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function ImportForm() {
  return (
    <ActionForm action={importProspectsAction}>
      {(s) => (
        <>
          <Field label="Fichier CSV (Excel : « Enregistrer sous… CSV »)" name="file" error={s.errors?.file}>
            <input id="file" name="file" type="file" accept=".csv,text/csv,text/plain" className="input py-2" key={s.at} />
          </Field>
          <Field label="… ou collez les lignes" name="text" hint="Première ligne : les noms de colonnes. Séparateur ; ou , ou tabulation.">
            <TextArea name="text" rows={6} placeholder={"Entreprise;Téléphone;Commune;Gérant\nFroid Caraïbes;0690 11 22 33;Le Gosier;Marc"} key={`t${s.at}`} />
          </Field>
          <Field label="Source" name="source">
            <TextInput name="source" placeholder="Ex. Annuaire CMA 2026" />
          </Field>
          <SubmitButton pendingLabel="Import…">Importer</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function TemplateForm({ t }: { t: Template }) {
  return (
    <ActionForm action={saveTemplateAction} messages="bottom">
      {(s) => (
        <>
          <input type="hidden" name="key" value={t.key} />
          <input type="hidden" name="channel" value={t.channel} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Nom" name={`label-${t.key}`}>
              <input id={`label-${t.key}`} name="label" defaultValue={t.label} className="input" />
            </Field>
            {t.channel === "email" && (
              <Field label="Objet" name={`subject-${t.key}`}>
                <input id={`subject-${t.key}`} name="subject" defaultValue={t.subject} className="input" />
              </Field>
            )}
          </div>
          <Field label="Message" name={`body-${t.key}`} error={s.errors?.body}>
            <textarea id={`body-${t.key}`} name="body" defaultValue={t.body} rows={t.channel === "email" ? 9 : 4} className="input" />
          </Field>
          <SubmitButton variant="secondary" className="min-h-10 px-4 text-sm" pendingLabel="…">
            Enregistrer le modèle
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
