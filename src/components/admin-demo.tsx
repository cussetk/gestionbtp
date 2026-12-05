"use client";

import { useActionState } from "react";
import { createDemoAction, resetDemoAction, type DemoFormState } from "@/app/admin/actions";
import { Field, FormError, TextInput } from "./ui";
import { SubmitButton } from "./submit-button";

function Ok({ text }: { text?: string }) {
  if (!text) return null;
  return <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{text}</p>;
}

export function CreateDemoForm() {
  const [state, action] = useActionState<DemoFormState, FormData>(createDemoAction, {});
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormError message={e._form} />
      <Ok text={state.ok} />
      <Field label="Nom affiché" name="fullName" error={e.fullName} hint="Le nom du « patron » de l'entreprise fictive, visible pendant la démo.">
        <TextInput name="fullName" autoComplete="off" defaultValue={v.fullName} error={e.fullName} />
      </Field>
      <Field label="E-mail de connexion" name="email" error={e.email} hint="Un e-mail qui n'a pas encore de compte, par exemple demo@votre-domaine.">
        <TextInput name="email" type="email" inputMode="email" autoComplete="off" defaultValue={v.email} error={e.email} />
      </Field>
      <Field label="Mot de passe" name="password" error={e.password} hint="10 caractères minimum. Vous le choisissez : il n'est affiché nulle part.">
        <TextInput name="password" type="password" autoComplete="new-password" error={e.password} />
      </Field>
      <SubmitButton className="w-full lg:w-auto" pendingLabel="Création et remplissage…">
        Créer l&apos;espace de démo
      </SubmitButton>
    </form>
  );
}

export function ResetDemoForm({ orgId }: { orgId: string }) {
  const [state, action] = useActionState<DemoFormState, FormData>(resetDemoAction, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orgId" value={orgId} />
      <FormError message={state.errors?._form} />
      <Ok key={state.at} text={state.ok} />
      <SubmitButton
        variant="secondary"
        className="w-full lg:w-auto"
        pendingLabel="Remise à zéro…"
        confirm="Tout ce qui a été saisi dans l'espace de démo sera effacé et remplacé par des données neuves. Continuer ?"
      >
        Remettre à zéro
      </SubmitButton>
    </form>
  );
}
