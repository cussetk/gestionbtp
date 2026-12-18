"use client";

import { useActionState, useState } from "react";
import Link from "@/components/link";
import { subcontractorAccessAction, subcontractorAction, type AccessState, type SubcontractorState } from "@/app/(app)/equipe/actions";
import { Field, FormError, Icon, TextArea, TextInput, buttonStyles, cx } from "./ui";
import { SubmitButton } from "./submit-button";
import { PermissionPicker } from "./permission-picker";
import { ShareLink } from "./share-link";

/** Droits proposés par défaut à un sous-traitant qui a accès : ses interventions, rien d'autre. */
const DEFAULT_PERMISSIONS = ["interventions.realiser"];

type Values = Record<string, string | null | undefined>;

/**
 * Fiche d'un sous-traitant : son entreprise, ses attestations (vigilance URSSAF, assurance)
 * et, à la création, le choix de lui donner ou non accès au logiciel.
 */
export function SubcontractorForm({ initial, grantable, orgName, userId }: { initial?: Values; grantable: string[]; orgName: string; userId?: string }) {
  const [state, action] = useActionState<SubcontractorState, FormData>(subcontractorAction, {});
  const v: Values = state.values ?? initial ?? {};
  const e = state.errors ?? {};
  const [access, setAccess] = useState(v.access === "on");

  if (state.link && state.name) {
    return (
      <div className="space-y-4">
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
          <strong>{state.name}</strong> est ajouté à l&apos;équipe et au planning. Envoyez-lui ce lien : il choisira son mot de passe (valable 24 h, une seule fois). Son
          identifiant : {state.email}.
        </p>
        <ShareLink
          link={state.link}
          email={state.email ?? undefined}
          subject={`Votre accès au logiciel de ${orgName}`}
          message={`Bonjour, ${orgName} vous donne accès à ses interventions sur ClimTerrain. Choisissez votre mot de passe ici :`}
        />
        <Link href={`/equipe/${state.userId}`} className={`${buttonStyles.ghost} w-full`}>
          Voir sa fiche
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate data-testid="subcontractor-form">
      {userId && <input type="hidden" name="userId" value={userId} />}
      <FormError message={e._form} />
      {state.saved && (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          Fiche enregistrée
        </p>
      )}
      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Entreprise *" name="companyName" error={e.companyName}>
            <TextInput name="companyName" defaultValue={v.companyName ?? ""} error={e.companyName} placeholder="Ex. Clim Services Antilles" />
          </Field>
          <Field label="Spécialité" name="specialty" error={e.specialty} hint="Affichée dans l'équipe et le planning.">
            <TextInput name="specialty" defaultValue={v.specialty ?? ""} error={e.specialty} placeholder="Ex. Électricité, Frigoriste" />
          </Field>
          <Field label="Contact" name="contactName" error={e.contactName}>
            <TextInput name="contactName" defaultValue={v.contactName ?? ""} error={e.contactName} />
          </Field>
          <Field label="Téléphone" name="phone" error={e.phone}>
            <TextInput name="phone" inputMode="tel" defaultValue={v.phone ?? ""} error={e.phone} />
          </Field>
          {!userId && (
            <Field label={access ? "E-mail *" : "E-mail"} name="email" error={e.email} hint={access ? "Ce sera son identifiant de connexion." : undefined}>
              <TextInput name="email" type="email" inputMode="email" autoComplete="off" defaultValue={v.email ?? ""} error={e.email} />
            </Field>
          )}
          <Field label="SIRET" name="siret" error={e.siret}>
            <TextInput name="siret" inputMode="numeric" defaultValue={v.siret ?? ""} error={e.siret} />
          </Field>
        </div>
      </section>

      <section className="space-y-3 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <h2 className="font-bold">Attestations</h2>
        <p className="text-sm text-slate-600">
          Dès 5 000 € HT de travaux confiés, demandez l&apos;attestation de vigilance URSSAF à la signature puis tous les 6 mois : sans elle, vous pouvez être tenu
          solidairement de ses cotisations. L&apos;application vous préviendra avant l&apos;échéance.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date de l'attestation de vigilance URSSAF" name="vigilanceOn" error={e.vigilanceOn}>
            <input id="vigilanceOn" name="vigilanceOn" type="date" className="input" defaultValue={v.vigilanceOn ?? ""} />
          </Field>
          <Field label="Assurance valable jusqu'au" name="insuranceUntil" error={e.insuranceUntil}>
            <input id="insuranceUntil" name="insuranceUntil" type="date" className="input" defaultValue={v.insuranceUntil ?? ""} />
          </Field>
          <Field label="Assureur (décennale, RC pro)" name="insurer" error={e.insurer}>
            <TextInput name="insurer" defaultValue={v.insurer ?? ""} error={e.insurer} />
          </Field>
          <Field label="N° de police" name="insurancePolicy" error={e.insurancePolicy}>
            <TextInput name="insurancePolicy" defaultValue={v.insurancePolicy ?? ""} error={e.insurancePolicy} />
          </Field>
        </div>
        <Field label="Notes" name="notes" error={e.notes}>
          <TextArea name="notes" defaultValue={v.notes ?? ""} error={e.notes} />
        </Field>
      </section>

      {!userId && (
        <section className="space-y-3 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
          <h2 className="font-bold">Accès au logiciel</h2>
          <div role="radiogroup" aria-label="Accès au logiciel" className="grid gap-2 sm:grid-cols-2">
            {[
              [false, "Sans accès", "Il apparaît dans le planning, vous lui affectez des interventions. Il ne se connecte pas."],
              [true, "Avec accès", "Il se connecte et voit seulement ce que vous cochez (par défaut : ses interventions)."],
            ].map(([on, label, hint]) => (
              <button
                key={String(on)}
                type="button"
                role="radio"
                aria-checked={access === on}
                onClick={() => setAccess(on as boolean)}
                className={cx("rounded-xl p-3 text-left ring-1", access === on ? "bg-brand-50 ring-2 ring-brand-500" : "bg-white ring-slate-200 hover:bg-slate-50")}
              >
                <span className="flex items-center gap-2 font-bold">
                  <Icon name={on ? "key" : "ban"} className="size-4" />
                  {label as string}
                </span>
                <span className="mt-1 block text-sm text-slate-600">{hint as string}</span>
              </button>
            ))}
          </div>
          {access && <input type="hidden" name="access" value="on" />}
          {access && <PermissionPicker initial={state.permissions ?? DEFAULT_PERMISSIONS} grantable={grantable} />}
        </section>
      )}
      <SubmitButton className="w-full lg:w-auto" pendingLabel="Enregistrement…">
        {userId ? "Enregistrer la fiche" : access ? "Ajouter et créer son lien d'accès" : "Ajouter le sous-traitant"}
      </SubmitButton>
    </form>
  );
}

/** Donner ou retirer l'accès au logiciel à un sous-traitant déjà dans l'équipe. */
export function SubcontractorAccess({ userId, canLogin, email, name, orgName }: { userId: string; canLogin: boolean; email: string | null; name: string; orgName: string }) {
  const [state, action] = useActionState<AccessState, FormData>(subcontractorAccessAction, {});
  if (state.link) {
    return (
      <div className="space-y-3">
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
          Accès ouvert. Envoyez ce lien à {name} pour qu&apos;il choisisse son mot de passe (valable 24 h).
        </p>
        <ShareLink
          link={state.link}
          email={email ?? undefined}
          subject={`Votre accès au logiciel de ${orgName}`}
          message={`Bonjour, ${orgName} vous donne accès à ses interventions sur ClimTerrain. Choisissez votre mot de passe ici :`}
        />
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="access" value={canLogin ? "false" : "true"} />
      {canLogin ? (
        <>
          <p className="text-sm text-slate-600">
            Il se connecte avec <strong>{email}</strong>.
          </p>
          <SubmitButton variant="danger" pendingLabel="…" confirm={`Retirer l'accès au logiciel à ${name} ? Il sera déconnecté. Il reste dans le planning.`}>
            <Icon name="ban" /> Retirer l&apos;accès au logiciel
          </SubmitButton>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-600">Pas d&apos;accès : il figure dans le planning mais ne peut pas se connecter.</p>
          <Field label="E-mail (son identifiant)" name="email">
            <TextInput name="email" type="email" inputMode="email" defaultValue={email ?? ""} />
          </Field>
          <SubmitButton variant="secondary" pendingLabel="…">
            <Icon name="key" /> Donner accès au logiciel
          </SubmitButton>
        </>
      )}
      <FormError message={state.error} />
    </form>
  );
}
