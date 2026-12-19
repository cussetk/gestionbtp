"use client";

import { useActionState } from "react";
import { savePrefsAction, type PrefsState } from "@/app/(app)/notifications/actions";
import { NOTIFICATION_GROUPS, channelEnabled, quietHours, type NotificationGroup, type NotificationPrefs, type NotificationType } from "@/lib/notifications";
import { SubmitButton } from "../submit-button";
import { cx } from "../ui";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function Toggle({ name, defaultChecked, label, disabled }: { name: string; defaultChecked: boolean; label: string; disabled?: boolean }) {
  return (
    <label className={cx("relative inline-flex items-center", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer")} title={disabled ? "Toujours envoyé" : label}>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} aria-label={label} className="peer sr-only" />
      <span className="h-7 w-12 rounded-full bg-slate-300 transition peer-checked:bg-brand-600 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400 peer-focus-visible:ring-offset-2" />
      <span className="absolute left-1 top-1 size-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
    </label>
  );
}

/** Par type d'alerte : sur le téléphone, par e-mail ; heures calmes. */
export function PrefsForm({ types, prefs, emailOn }: { types: NotificationType[]; prefs: NotificationPrefs; emailOn: boolean }) {
  const [state, action] = useActionState<PrefsState, FormData>(savePrefsAction, {});
  const groups = [...new Set(types.map((t) => t.group))] as NotificationGroup[];
  const q = quietHours(prefs);
  return (
    <form action={action} className="space-y-5">
      {groups.map((g) => (
        <fieldset key={g} className="glass overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <legend className="sr-only">{NOTIFICATION_GROUPS[g]}</legend>
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-2.5">
            <p className="flex-1 font-bold text-slate-800">{NOTIFICATION_GROUPS[g]}</p>
            <span className="w-12 text-center text-xs font-medium text-slate-500">Téléphone</span>
            {emailOn && <span className="w-12 text-center text-xs font-medium text-slate-500">E-mail</span>}
          </div>
          <ul className="divide-y divide-slate-100">
            {types
              .filter((t) => t.group === g)
              .map((t) => (
                <li key={t.key} className="flex items-center gap-3 px-4 py-3">
                  <input type="hidden" name={`seen:${t.key}`} value="1" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{t.label}</p>
                    <p className="text-xs text-slate-500">{t.hint}</p>
                  </div>
                  <span className="grid w-12 place-items-center">
                    <Toggle name={`push:${t.key}`} defaultChecked={channelEnabled(prefs, t.key, "push")} label={`${t.label} : sur le téléphone`} disabled={t.locked} />
                  </span>
                  {emailOn && (
                    <span className="grid w-12 place-items-center">
                      <Toggle name={`email:${t.key}`} defaultChecked={channelEnabled(prefs, t.key, "email")} label={`${t.label} : par e-mail`} />
                    </span>
                  )}
                </li>
              ))}
          </ul>
        </fieldset>
      ))}

      <fieldset className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <legend className="sr-only">Heures calmes</legend>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <p className="font-bold text-slate-800">Heures calmes</p>
            <p className="text-xs text-slate-500">Rien sur le téléphone pendant ces heures : les alertes attendent dans la cloche.</p>
          </div>
          <Toggle name="quiet" defaultChecked={!!q} label="Heures calmes" />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
          De
          <select name="quietFrom" defaultValue={q?.from ?? 21} className="input min-h-10 w-24 py-1.5" aria-label="Début des heures calmes">
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {h} h
              </option>
            ))}
          </select>
          à
          <select name="quietTo" defaultValue={q?.to ?? 7} className="input min-h-10 w-24 py-1.5" aria-label="Fin des heures calmes">
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {h} h
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
        {state.ok && (
          <p role="status" className={cx("text-sm font-medium text-emerald-700")}>
            {state.ok}
          </p>
        )}
      </div>
    </form>
  );
}
