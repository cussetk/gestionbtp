"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { prepareMessageAction, recordActionAction, updateOpportunitySettingsAction, type SettingsState } from "@/app/(app)/relances/actions";
import { mailtoLink, OPPORTUNITY_KINDS, TEMPLATE_FIELDS, DEFAULT_TEMPLATES, opportunityKindLabel } from "@/lib/opportunities";
import { formatPhone, whatsappLink } from "@/lib/text";
import { Field, FormError, Icon, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { SavedNotice } from "../settings-ui";

export type OpportunityView = {
  kind: string;
  refId: string;
  clientId: string;
  clientName: string;
  phone: string | null;
  email: string | null;
  title: string;
  detail: string;
  message: string;
  needsLink: boolean;
  planHref: string | null;
  docHref: string | null;
  subject: string;
};

const KIND_CLS: Record<string, string> = {
  entretien: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  etancheite: "bg-sky-50 text-sky-800 ring-sky-200",
  devis: "bg-violet-50 text-violet-800 ring-violet-200",
  impaye: "bg-red-50 text-red-800 ring-red-200",
  contrat: "bg-amber-50 text-amber-900 ring-amber-200",
};

/**
 * Une opportunité : le message est prêt (modifiable). Un clic ouvre WhatsApp ou la messagerie
 * avec le texte ; l'envoi lui-même reste fait par l'utilisateur.
 */
export function OpportunityCard({ o }: { o: OpportunityView }) {
  const router = useRouter();
  const [text, setText] = useState(o.message);
  const [ready, setReady] = useState(!o.needsLink);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const wa = ready ? whatsappLink(o.phone, text) : null;
  const mail = ready ? mailtoLink(o.email, o.subject, text) : null;

  function record(action: "envoye" | "plus_tard" | "ignore", channel: string | null, refresh = true) {
    start(async () => {
      const res = await recordActionAction({ kind: o.kind, refId: o.refId, action, channel });
      if (!res.ok) return setError(res.error);
      if (refresh) router.refresh();
    });
  }

  function prepare() {
    setError(null);
    start(async () => {
      const res = await prepareMessageAction(o.kind, o.refId);
      if (!res.ok) return setError(res.error);
      setText(res.message);
      setReady(true);
    });
  }

  return (
    <li className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", KIND_CLS[o.kind])}>{opportunityKindLabel(o.kind)}</span>
        <Link href={`/clients/${o.clientId}`} className="font-bold hover:underline">
          {o.clientName}
        </Link>
        {o.phone && <span className="text-sm text-slate-500">{formatPhone(o.phone)}</span>}
      </div>
      <p className="mt-1 font-medium">
        {o.docHref ? (
          <Link href={o.docHref} className="hover:underline">
            {o.title}
          </Link>
        ) : (
          o.title
        )}
      </p>
      <p className="text-sm text-slate-600">{o.detail}</p>
      <label className="mt-3 block">
        <span className="sr-only">Message pour {o.clientName}</span>
        <textarea className="input text-sm" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <FormError message={error ?? undefined} />
      <div className="mt-2 flex flex-wrap gap-2">
        {!ready ? (
          <button type="button" onClick={prepare} disabled={pending} className={cx(buttonStyles.primary, "min-h-10 px-4 text-sm")}>
            {pending ? "Préparation…" : "Préparer le message avec le lien"}
          </button>
        ) : (
          <>
            {wa ? (
              <a href={wa} target="_blank" rel="noopener noreferrer" onClick={() => record("envoye", "whatsapp")} className={cx(buttonStyles.whatsapp, "min-h-10 px-4 text-sm")}>
                <Icon name="whatsapp" className="size-4" /> WhatsApp
              </a>
            ) : null}
            {mail ? (
              <a href={mail} onClick={() => record("envoye", "email")} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
                <Icon name="mail" className="size-4" /> E-mail
              </a>
            ) : null}
            {!wa && !mail && <span className="self-center text-sm text-slate-500">Ni mobile ni e-mail sur la fiche du client.</span>}
          </>
        )}
        {o.planHref && (
          <Link href={o.planHref} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
            <Icon name="calendar" className="size-4" /> Planifier
          </Link>
        )}
        <span className="ml-auto flex gap-1">
          <button type="button" disabled={pending} onClick={() => record("plus_tard", null)} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm")}>
            Plus tard
          </button>
          <button type="button" disabled={pending} onClick={() => record("ignore", null)} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm text-slate-500")}>
            Ignorer
          </button>
        </span>
      </div>
    </li>
  );
}

export function OpportunitySettingsForm({
  initial,
}: {
  initial: { maintenanceReminderMonths: number; quoteFollowUpDays: number; unpaidReminderDays: number; templates: Record<string, string> };
}) {
  const [state, action] = useActionState<SettingsState, FormData>(updateOpportunitySettingsAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6" noValidate>
      <FormError message={e._form} />
      <SavedNotice key={state.at} text={state.ok} />
      <h2 className="text-[17px] font-bold">Délais</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Entretien conseillé après (mois)" name="maintenanceReminderMonths" error={e.maintenanceReminderMonths} hint="Depuis la pose ou le dernier passage. 11 mois : on relance avant la date anniversaire.">
          <TextInput name="maintenanceReminderMonths" inputMode="numeric" defaultValue={String(initial.maintenanceReminderMonths)} error={e.maintenanceReminderMonths} />
        </Field>
        <Field label="Relancer un devis après (jours)" name="quoteFollowUpDays" error={e.quoteFollowUpDays}>
          <TextInput name="quoteFollowUpDays" inputMode="numeric" defaultValue={String(initial.quoteFollowUpDays)} error={e.quoteFollowUpDays} />
        </Field>
        <Field label="Relancer un impayé tous les (jours)" name="unpaidReminderDays" error={e.unpaidReminderDays}>
          <TextInput name="unpaidReminderDays" inputMode="numeric" defaultValue={String(initial.unpaidReminderDays)} error={e.unpaidReminderDays} />
        </Field>
      </div>
      <h2 className="pt-2 text-[17px] font-bold">Messages</h2>
      <p className="text-sm text-slate-600">
        Champs remplis automatiquement : <span className="font-mono text-xs">{TEMPLATE_FIELDS.join(" ")}</span>. Vide : message proposé par défaut.
      </p>
      {OPPORTUNITY_KINDS.map((k) => (
        <label key={k.key} className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{k.label}</span>
          <textarea name={`template:${k.key}`} className="input text-sm" rows={3} defaultValue={initial.templates[k.key] ?? ""} placeholder={DEFAULT_TEMPLATES[k.key]} />
        </label>
      ))}
      <SubmitButton className="w-full lg:w-auto">Enregistrer</SubmitButton>
    </form>
  );
}
