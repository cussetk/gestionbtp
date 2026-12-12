"use client";

import { useActionState } from "react";
import { saveAccountingSettingsAction, type PlanState } from "@/app/(app)/comptabilite/actions";
import { ACCOUNT_LABELS, PURCHASE_ACCOUNT_LABELS, type AccountingSettings, type JournalKey } from "@/lib/accounting";
import { FormError } from "../ui";
import { SubmitButton } from "../submit-button";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const JOURNALS: [JournalKey, string][] = [
  ["sales", "Ventes"],
  ["purchases", "Achats"],
  ["bank", "Banque"],
  ["cash", "Caisse"],
];

function Row({ name, label, value, error }: { name: string; label: string; value: string; error?: string }) {
  return (
    <label className="grid grid-cols-[1fr_8.5rem] items-center gap-3 py-1.5">
      <span className="text-sm text-slate-700">{label}</span>
      <span>
        <input name={name} defaultValue={value} className="input font-mono text-sm" inputMode="text" aria-invalid={error ? true : undefined} />
        {error && <span className="mt-1 block text-xs font-medium text-red-600">{error}</span>}
      </span>
    </label>
  );
}

export function PlanForm({ settings, rates }: { settings: AccountingSettings; rates: { bp: number; label: string }[] }) {
  const [state, action] = useActionState<PlanState, FormData>(saveAccountingSettingsAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4">
      <FormError message={e._form} />
      {state.ok && (
        <p key={state.at} role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {state.ok}
        </p>
      )}
      <section className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <h2 className="text-[17px] font-bold">Exercice</h2>
        <label className="mt-2 grid grid-cols-[1fr_12rem] items-center gap-3">
          <span className="text-sm text-slate-700">Début de l&apos;exercice comptable</span>
          <select name="fiscalYearStartMonth" defaultValue={String(settings.fiscalYearStartMonth)} className="input">
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                1er {m}
              </option>
            ))}
          </select>
        </label>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
          <h2 className="mb-1 text-[17px] font-bold">Comptes</h2>
          {(Object.keys(ACCOUNT_LABELS) as (keyof typeof ACCOUNT_LABELS)[]).map((k) => (
            <Row key={k} name={`a.${k}`} label={ACCOUNT_LABELS[k]} value={settings.accounts[k]} error={e[`a.${k}`]} />
          ))}
          {rates.length > 0 && (
            <>
              <h3 className="mt-3 text-sm font-bold text-slate-700">TVA collectée par taux (vide : compte général)</h3>
              {rates.map((r) => (
                <Row key={r.bp} name={`v.${r.bp}`} label={r.label} value={settings.vatByRate[String(r.bp)] ?? ""} error={e[`v.${r.bp}`]} />
              ))}
            </>
          )}
        </section>
        <section className="space-y-4">
          <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
            <h2 className="mb-1 text-[17px] font-bold">Charges par catégorie d&apos;achat</h2>
            {(Object.keys(PURCHASE_ACCOUNT_LABELS) as (keyof typeof PURCHASE_ACCOUNT_LABELS)[]).map((k) => (
              <Row key={k} name={`p.${k}`} label={PURCHASE_ACCOUNT_LABELS[k]} value={settings.accounts.purchases[k]} error={e[`p.${k}`]} />
            ))}
          </div>
          <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
            <h2 className="mb-1 text-[17px] font-bold">Journaux</h2>
            {JOURNALS.map(([k, l]) => (
              <div key={k} className="grid grid-cols-[6rem_5rem_1fr] items-center gap-2 py-1.5">
                <span className="text-sm text-slate-700">{l}</span>
                <input name={`j.${k}.code`} defaultValue={settings.journals[k].code} aria-label={`Code du journal ${l}`} className="input font-mono text-sm" />
                <input name={`j.${k}.label`} defaultValue={settings.journals[k].label} aria-label={`Libellé du journal ${l}`} className="input text-sm" />
                {(e[`j.${k}.code`] || e[`j.${k}.label`]) && <span className="col-span-3 text-xs font-medium text-red-600">{e[`j.${k}.code`] ?? e[`j.${k}.label`]}</span>}
              </div>
            ))}
          </div>
        </section>
      </div>
      <SubmitButton className="w-full lg:w-auto">Enregistrer le plan comptable</SubmitButton>
    </form>
  );
}
