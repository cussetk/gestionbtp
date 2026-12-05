"use client";

import Link from "@/components/link";
import { useActionState } from "react";
import { Field, FormError, TextInput } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { resetPasswordAction, signInAction, signUpAction, type AuthState } from "./actions";

export function SignInForm() {
  const [state, action] = useActionState<AuthState, FormData>(signInAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4">
      <FormError message={e._form} />
      <Field label="E-mail" name="email" error={e.email}>
        <TextInput name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state.values?.email} error={e.email} />
      </Field>
      <Field label="Mot de passe" name="password" error={e.password}>
        <TextInput name="password" type="password" autoComplete="current-password" required error={e.password} />
      </Field>
      <SubmitButton className="w-full" pendingLabel="Connexion…">Se connecter</SubmitButton>
      <p className="text-center text-sm">
        <Link href="/mot-de-passe-oublie" className="font-medium text-slate-600 underline">
          Mot de passe oublié ?
        </Link>
      </p>
      <p className="text-center text-sm text-slate-600">
        Pas encore de compte ?{" "}
        <Link href="/inscription" className="font-bold text-brand-700 underline">
          Créer mon espace
        </Link>
      </p>
    </form>
  );
}

const ZONES = [
  ["Europe/Paris", "Métropole"],
  ["America/Guadeloupe", "Guadeloupe"],
  ["America/Martinique", "Martinique"],
  ["America/Cayenne", "Guyane"],
  ["Indian/Reunion", "La Réunion"],
  ["Indian/Mayotte", "Mayotte"],
] as const;

export function SignUpForm() {
  const [state, action] = useActionState<AuthState, FormData>(signUpAction, {});
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-4">
      <FormError message={e._form} />
      <Field label="Nom de l'entreprise" name="orgName" error={e.orgName}>
        <TextInput name="orgName" autoComplete="organization" required defaultValue={v.orgName} error={e.orgName} />
      </Field>
      <Field label="Votre nom" name="fullName" error={e.fullName}>
        <TextInput name="fullName" autoComplete="name" required defaultValue={v.fullName} error={e.fullName} />
      </Field>
      <Field label="Zone" name="timezone" hint="Pour l'heure du planning et des signatures.">
        <select id="timezone" name="timezone" className="input" defaultValue={v.timezone ?? "Europe/Paris"}>
          {ZONES.map(([tz, label]) => (
            <option key={tz} value={tz}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Téléphone" name="phone" error={e.phone} hint="Pour vous contacter lors de la validation de votre espace.">
        <TextInput name="phone" type="tel" autoComplete="tel" inputMode="tel" defaultValue={v.phone} error={e.phone} />
      </Field>
      <Field label="E-mail" name="email" error={e.email}>
        <TextInput name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={v.email} error={e.email} />
      </Field>
      <Field label="Mot de passe" name="password" error={e.password} hint="10 caractères minimum.">
        <TextInput name="password" type="password" autoComplete="new-password" minLength={10} required error={e.password} />
      </Field>
      <label className="flex items-start gap-3 text-sm text-slate-700">
        <input type="checkbox" name="acceptTerms" className="mt-0.5 size-5 shrink-0 accent-brand-600" defaultChecked={v.acceptTerms === "on"} aria-invalid={e.acceptTerms ? true : undefined} />
        <span>
          J&apos;accepte les{" "}
          <a href="/conditions" target="_blank" className="font-bold text-brand-700 underline">
            conditions de la bêta
          </a>{" "}
          (dont le{" "}
          <a href="/sous-traitance" target="_blank" className="font-bold text-brand-700 underline">
            contrat de sous-traitance des données
          </a>
          ) et j&apos;ai lu la{" "}
          <a href="/confidentialite" target="_blank" className="font-bold text-brand-700 underline">
            politique de confidentialité
          </a>
          .
        </span>
      </label>
      {e.acceptTerms && <p className="-mt-2 text-sm font-medium text-red-600">{e.acceptTerms}</p>}
      <SubmitButton className="w-full" pendingLabel="Création…">Créer mon espace</SubmitButton>
      <p className="text-center text-xs text-slate-500">
        Vos données sont hébergées dans l&apos;Union européenne et ne sont jamais revendues.
      </p>
      <p className="text-center text-sm text-slate-600">
        Déjà un compte ?{" "}
        <Link href="/connexion" className="font-bold text-brand-700 underline">
          Se connecter
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState<AuthState, FormData>(resetPasswordAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <FormError message={e._form} />
      <Field label="Nouveau mot de passe" name="password" error={e.password} hint="10 caractères minimum.">
        <TextInput name="password" type="password" autoComplete="new-password" required minLength={10} error={e.password} />
      </Field>
      <Field label="Confirmez le mot de passe" name="confirm" error={e.confirm}>
        <TextInput name="confirm" type="password" autoComplete="new-password" required minLength={10} error={e.confirm} />
      </Field>
      <SubmitButton className="w-full" pendingLabel="Enregistrement…">
        Enregistrer le mot de passe
      </SubmitButton>
    </form>
  );
}
