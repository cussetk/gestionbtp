"use client";

import { useActionState, useState } from "react";
import { leaveAction, type FormState } from "@/app/(app)/equipe/rh-actions";
import { LEAVE_KINDS, formatDaysX10, leaveDaysX10 } from "@/lib/hr";
import { Field, FormError, TextInput } from "../ui";
import { SubmitButton } from "../submit-button";

/**
 * Demande de congé (salarié) ou absence saisie par le bureau pour un membre (acceptée d'office).
 * Le nombre de jours ouvrables décomptés s'affiche pendant la saisie.
 */
export function LeaveForm({ userId, timeZone, today, office }: { userId?: string; timeZone: string; today: string; office?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(leaveAction, {});
  return <LeaveFields key={state.saved ? state.at : "form"} state={state} action={action} userId={userId} timeZone={timeZone} today={today} office={office} />;
}

function LeaveFields({
  state,
  action,
  userId,
  timeZone,
  today,
  office,
}: {
  state: FormState;
  action: (f: FormData) => void;
  userId?: string;
  timeZone: string;
  today: string;
  office?: boolean;
}) {
  const e = state.errors ?? {};
  const v = state.saved ? {} : ((state.values ?? {}) as Record<string, string>);
  const [start, setStart] = useState(v.startOn ?? "");
  const [end, setEnd] = useState(v.endOn ?? "");
  const [startHalf, setStartHalf] = useState(false);
  const [endHalf, setEndHalf] = useState(false);
  const days = start && end && end >= start ? leaveDaysX10(start, end, { startHalf, endHalf, timeZone }) : null;
  return (
    <form action={action} className="space-y-4" noValidate data-testid="leave-form">
      {userId && <input type="hidden" name="userId" value={userId} />}
      <FormError message={e._form} />
      {state.saved && state.message && (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
          {state.message}
        </p>
      )}
      <Field label="Type" name="kind" error={e.kind}>
        <select id="kind" name="kind" className="input" defaultValue={v.kind ?? "conges_payes"}>
          {Object.entries(LEAVE_KINDS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Field label="Du" name="startOn" error={e.startOn}>
            <input id="startOn" name="startOn" type="date" className="input" min={office ? undefined : today} value={start} onChange={(ev) => setStart(ev.target.value)} />
          </Field>
          <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="startHalf" className="size-4" checked={startHalf} onChange={(ev) => setStartHalf(ev.target.checked)} />
            À partir de l&apos;après-midi
          </label>
        </div>
        <div>
          <Field label="Au (inclus)" name="endOn" error={e.endOn}>
            <input id="endOn" name="endOn" type="date" className="input" min={start || undefined} value={end} onChange={(ev) => setEnd(ev.target.value)} />
          </Field>
          <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="endHalf" className="size-4" checked={endHalf} onChange={(ev) => setEndHalf(ev.target.checked)} />
            Jusqu&apos;à midi
          </label>
        </div>
      </div>
      {days !== null && (
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-line" data-testid="leave-days">
          <strong>{formatDaysX10(days)}</strong> ouvrables décomptés (lundi au samedi, jours fériés exclus).
        </p>
      )}
      <Field label="Commentaire" name="comment" error={e.comment}>
        <TextInput name="comment" defaultValue={v.comment ?? ""} error={e.comment} placeholder="Facultatif" />
      </Field>
      <SubmitButton className="w-full sm:w-auto" pendingLabel="Envoi…">
        {office ? "Enregistrer l'absence" : "Envoyer la demande"}
      </SubmitButton>
    </form>
  );
}
