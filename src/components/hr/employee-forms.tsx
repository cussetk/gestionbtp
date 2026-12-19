"use client";

import { useActionState, useState } from "react";
import Link from "@/components/link";
import { employeeAction, type SubcontractorState } from "@/app/(app)/equipe/actions";
import { employeeProfileAction, memberRateAction, type FormState } from "@/app/(app)/equipe/rh-actions";
import { CONTRACT_TYPES, loadedHourlyCents } from "@/lib/hr";
import { euros, parseEuros } from "@/lib/catalog";
import { Field, FormError, Icon, TextArea, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { PermissionPicker } from "../permission-picker";
import { ShareLink } from "../share-link";

type Values = Record<string, string | null | undefined>;

function Saved({ show, text = "Enregistré" }: { show?: boolean; text?: string }) {
  if (!show) return null;
  return (
    <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
      {text}
    </p>
  );
}

const card = "glass space-y-4 rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6";

/** Fiche RH d'un salarié : identité, contrat, mentions du registre du personnel. */
export function EmployeeProfileForm({ userId, initial }: { userId: string; initial: Values }) {
  const [state, action] = useActionState<FormState, FormData>(employeeProfileAction, {});
  const v: Values = state.values ?? initial;
  const e = state.errors ?? {};
  const val = (k: string) => v[k] ?? "";
  const checked = (k: string) => v[k] === "on" || v[k] === "true";
  return (
    <form action={action} className="space-y-4" noValidate data-testid="employee-profile-form">
      <input type="hidden" name="userId" value={userId} />
      <FormError message={e._form} />
      <Saved show={state.saved} text="Fiche enregistrée" />
      <section className={card}>
        <h3 className="font-bold">Identité et contact</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Nom et prénom *" name="fullName" error={e.fullName}>
            <TextInput name="fullName" defaultValue={val("fullName")} error={e.fullName} />
          </Field>
          <Field label="Téléphone" name="phone" error={e.phone}>
            <TextInput name="phone" inputMode="tel" defaultValue={val("phone")} error={e.phone} />
          </Field>
          <Field label="Date de naissance" name="birthDate" error={e.birthDate}>
            <input id="birthDate" name="birthDate" type="date" className="input" defaultValue={val("birthDate")} />
          </Field>
          <Field label="Sexe" name="sex" error={e.sex} hint="Mention du registre unique du personnel.">
            <select id="sex" name="sex" className="input" defaultValue={val("sex")}>
              <option value="">—</option>
              <option value="F">Femme</option>
              <option value="M">Homme</option>
            </select>
          </Field>
          <Field label="Nationalité" name="nationality" error={e.nationality}>
            <TextInput name="nationality" defaultValue={val("nationality")} error={e.nationality} placeholder="Ex. Française" />
          </Field>
          <Field label="À prévenir en cas d'urgence" name="emergencyName" error={e.emergencyName}>
            <TextInput name="emergencyName" defaultValue={val("emergencyName")} error={e.emergencyName} placeholder="Nom, lien" />
          </Field>
          <Field label="Son téléphone" name="emergencyPhone" error={e.emergencyPhone}>
            <TextInput name="emergencyPhone" inputMode="tel" defaultValue={val("emergencyPhone")} error={e.emergencyPhone} />
          </Field>
        </div>
      </section>
      <section className={card}>
        <h3 className="font-bold">Contrat</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Type de contrat" name="contractType" error={e.contractType}>
            <select id="contractType" name="contractType" className="input" defaultValue={val("contractType")}>
              <option value="">—</option>
              {Object.entries(CONTRACT_TYPES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Emploi" name="position" error={e.position}>
            <TextInput name="position" defaultValue={val("position")} error={e.position} placeholder="Ex. Technicien frigoriste" />
          </Field>
          <Field label="Qualification" name="qualification" error={e.qualification}>
            <TextInput name="qualification" defaultValue={val("qualification")} error={e.qualification} placeholder="Ex. Ouvrier N3 P2" />
          </Field>
          <Field label="Heures payées par semaine" name="weeklyHours" error={e.weeklyHours} hint="Sert à calculer ce qu'il coûte réellement chaque mois.">
            <TextInput name="weeklyHours" inputMode="decimal" defaultValue={val("weeklyHours")} error={e.weeklyHours} placeholder="35" />
          </Field>
          <Field label="Date d'entrée" name="hiredOn" error={e.hiredOn}>
            <input id="hiredOn" name="hiredOn" type="date" className="input" defaultValue={val("hiredOn")} />
          </Field>
          <Field label="Date de sortie" name="leftOn" error={e.leftOn}>
            <input id="leftOn" name="leftOn" type="date" className="input" defaultValue={val("leftOn")} />
          </Field>
          <Field label="Congés payés par an (jours ouvrables)" name="annualLeave" error={e.annualLeave}>
            <TextInput name="annualLeave" inputMode="decimal" defaultValue={val("annualLeave")} error={e.annualLeave} placeholder="30" />
          </Field>
        </div>
        <div className="space-y-2">
          <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-line">
            <input type="checkbox" name="drivesCompanyVehicle" className="mt-0.5 size-5" defaultChecked={checked("drivesCompanyVehicle")} />
            <span>
              <span className="font-bold">Conduit un véhicule de l&apos;entreprise</span>
              <span className="block text-slate-600">Le permis de conduire est alors à vérifier.</span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-line">
            <input type="checkbox" name="needsWorkPermit" className="mt-0.5 size-5" defaultChecked={checked("needsWorkPermit")} />
            <span>
              <span className="font-bold">Salarié hors Union européenne</span>
              <span className="block text-slate-600">Son titre de séjour valant autorisation de travail est alors attendu.</span>
            </span>
          </label>
        </div>
        <Field label="Notes" name="notes" error={e.notes}>
          <TextArea name="notes" defaultValue={val("notes")} error={e.notes} rows={2} />
        </Field>
      </section>
      <SubmitButton className="w-full lg:w-auto" pendingLabel="Enregistrement…">
        Enregistrer la fiche
      </SubmitButton>
    </form>
  );
}

/** Nouveau coût horaire chargé : calculé depuis le brut et les taux, ou saisi directement. */
export function RateForm({ userId, today }: { userId: string; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(memberRateAction, {});
  const e = state.errors ?? {};
  const [mode, setMode] = useState<"calcul" | "direct">("calcul");
  const [gross, setGross] = useState("");
  const [charges, setCharges] = useState("");
  const [fund, setFund] = useState("");
  const pct = (s: string) => {
    const n = Number(s.replace(",", ".").replace(/\s|%/g, ""));
    return Number.isFinite(n) && s.trim() ? Math.round(n * 100) : null;
  };
  const grossCents = parseEuros(gross);
  const computed = grossCents ? loadedHourlyCents(grossCents, pct(charges), pct(fund)) : null;
  return (
    <form action={action} key={state.saved ? state.at : "rate"} className="space-y-4" noValidate data-testid="rate-form">
      <input type="hidden" name="userId" value={userId} />
      <FormError message={e._form} />
      <Saved show={state.saved} text="Coût horaire enregistré" />
      <div role="radiogroup" aria-label="Mode de saisie" className="inline-flex rounded-xl bg-slate-100 p-1">
        {(
          [
            ["calcul", "Calculer depuis le brut"],
            ["direct", "Saisir le coût chargé"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={cx("min-h-10 rounded-lg px-3 text-sm font-bold", mode === k ? "bg-white shadow-sm" : "text-slate-600")}>
            {l}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="À partir du" name="effectiveFrom" error={e.effectiveFrom}>
          <input id="effectiveFrom" name="effectiveFrom" type="date" className="input" defaultValue={today} />
        </Field>
        {mode === "direct" ? (
          <Field label="Coût horaire chargé (€)" name="hourlyCost" error={e.hourlyCost} hint="Salaire + charges + congés, par heure payée.">
            <TextInput name="hourlyCost" inputMode="decimal" error={e.hourlyCost} placeholder="Ex. 26,50" />
          </Field>
        ) : (
          <>
            <Field label="Salaire brut horaire (€)" name="gross" error={e.gross ?? e.hourlyCost}>
              <TextInput name="gross" inputMode="decimal" value={gross} onChange={(ev) => setGross(ev.target.value)} error={e.gross} placeholder="Ex. 14,50" />
            </Field>
            <Field label="Charges patronales (%)" name="chargesRate" error={e.chargesRate} hint="Sur la fiche de paie, ou demandez à votre comptable.">
              <TextInput name="chargesRate" inputMode="decimal" value={charges} onChange={(ev) => setCharges(ev.target.value)} error={e.chargesRate} placeholder="Ex. 42" />
            </Field>
            <Field label="Cotisation caisse congés BTP (%)" name="leaveFundRate" error={e.leaveFundRate} hint="Taux appelé par la caisse de congés payés du BTP.">
              <TextInput name="leaveFundRate" inputMode="decimal" value={fund} onChange={(ev) => setFund(ev.target.value)} error={e.leaveFundRate} />
            </Field>
          </>
        )}
      </div>
      {mode === "calcul" && computed !== null && (
        <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-900 ring-1 ring-brand-100" data-testid="rate-computed">
          Coût horaire chargé : <strong className="text-base tabular-nums">{euros(computed)}</strong>
        </p>
      )}
      <SubmitButton className="w-full sm:w-auto" pendingLabel="Enregistrement…">
        Enregistrer ce coût
      </SubmitButton>
    </form>
  );
}

const DEFAULT_PERMISSIONS = ["clients.voir", "interventions.realiser", "catalogue.voir"];

/** Salarié ajouté par le bureau, avec ou sans accès au logiciel. */
export function EmployeeCreateForm({ grantable, orgName, today }: { grantable: string[]; orgName: string; today: string }) {
  const [state, action] = useActionState<SubcontractorState, FormData>(employeeAction, {});
  const v: Values = state.values ?? { hiredOn: today, contractType: "cdi" };
  const e = state.errors ?? {};
  const [access, setAccess] = useState(v.access === "on");
  if (state.link && state.name) {
    return (
      <div className="space-y-4">
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
          <strong>{state.name}</strong> est ajouté à l&apos;équipe. Envoyez-lui ce lien : il choisira son mot de passe (valable 24 h, une seule fois). Son identifiant : {state.email}.
        </p>
        <ShareLink link={state.link} email={state.email ?? undefined} subject={`Votre accès au logiciel de ${orgName}`} message={`Bonjour, ${orgName} vous donne accès au logiciel ClimTerrain. Choisissez votre mot de passe ici :`} />
        <Link href={`/equipe/${state.userId}?onglet=fiche`} className={`${buttonStyles.ghost} w-full`}>
          Compléter sa fiche
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate data-testid="employee-create-form">
      <FormError message={e._form} />
      <section className={card}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Nom et prénom *" name="fullName" error={e.fullName}>
            <TextInput name="fullName" defaultValue={v.fullName ?? ""} error={e.fullName} />
          </Field>
          <Field label="Emploi" name="position" error={e.position}>
            <TextInput name="position" defaultValue={v.position ?? ""} error={e.position} placeholder="Ex. Technicien frigoriste" />
          </Field>
          <Field label="Téléphone" name="phone" error={e.phone}>
            <TextInput name="phone" inputMode="tel" defaultValue={v.phone ?? ""} error={e.phone} />
          </Field>
          <Field label={access ? "E-mail *" : "E-mail"} name="email" error={e.email} hint={access ? "Ce sera son identifiant de connexion." : undefined}>
            <TextInput name="email" type="email" inputMode="email" autoComplete="off" defaultValue={v.email ?? ""} error={e.email} />
          </Field>
          <Field label="Type de contrat" name="contractType" error={e.contractType}>
            <select id="contractType" name="contractType" className="input" defaultValue={v.contractType ?? ""}>
              <option value="">—</option>
              {Object.entries(CONTRACT_TYPES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date d'entrée" name="hiredOn" error={e.hiredOn}>
            <input id="hiredOn" name="hiredOn" type="date" className="input" defaultValue={v.hiredOn ?? ""} />
          </Field>
        </div>
      </section>
      <section className={card}>
        <h2 className="font-bold">Accès au logiciel</h2>
        <div role="radiogroup" aria-label="Accès au logiciel" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(
            [
              [false, "Sans accès", "Il apparaît dans l'équipe et le planning. Il ne se connecte pas."],
              [true, "Avec accès", "Il se connecte et voit seulement ce que vous cochez."],
            ] as const
          ).map(([on, label, hint]) => (
            <button
              key={String(on)}
              type="button"
              role="radio"
              aria-checked={access === on}
              onClick={() => setAccess(on)}
              className={cx("rounded-xl p-3 text-left ring-1", access === on ? "bg-brand-50 ring-2 ring-brand-500" : "bg-white ring-line hover:bg-slate-50")}
            >
              <span className="flex items-center gap-2 font-bold">
                <Icon name={on ? "key" : "ban"} className="size-4" />
                {label}
              </span>
              <span className="mt-1 block text-sm text-slate-600">{hint}</span>
            </button>
          ))}
        </div>
        {access && <input type="hidden" name="access" value="on" />}
        {access && <PermissionPicker initial={state.permissions ?? DEFAULT_PERMISSIONS} grantable={grantable} />}
      </section>
      <SubmitButton className="w-full lg:w-auto" pendingLabel="Enregistrement…">
        {access ? "Ajouter et créer son lien d'accès" : "Ajouter le salarié"}
      </SubmitButton>
    </form>
  );
}
