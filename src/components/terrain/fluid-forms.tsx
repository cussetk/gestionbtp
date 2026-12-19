"use client";

import { useActionState, useState } from "react";
import { closeCylinderAction, saveCylinderAction, updateFluidSettingsAction, weighCylinderAction, type FluidFormState } from "@/app/(app)/fluides/actions";
import { FLUIDS, gramsToInput } from "@/lib/fluids";
import { Field, FormError, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { SavedNotice } from "../settings-ui";
import { Sheet } from "../sheet";

export function NewCylinderButton({ suppliers, today }: { suppliers: { id: string; name: string }[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonStyles.primary}>
        Nouvelle bouteille
      </button>
      {open && (
        <Sheet title="Nouvelle bouteille" onClose={() => setOpen(false)}>
          <CylinderForm key={n} suppliers={suppliers} today={today} onAnother={() => setN(n + 1)} />
        </Sheet>
      )}
    </>
  );
}

function CylinderForm({ suppliers, today, onAnother }: { suppliers: { id: string; name: string }[]; today: string; onAnother: () => void }) {
  const [state, action] = useActionState<FluidFormState, FormData>(saveCylinderAction, {});
  const e = state.errors ?? {};
  const [kind, setKind] = useState("neuve");
  if (state.ok) {
    return (
      <div className="space-y-3">
        <SavedNotice text={state.ok} />
        <button type="button" onClick={onAnother} className={cx(buttonStyles.secondary, "w-full")}>
          Ajouter une autre bouteille
        </button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormError message={e._form} />
      <fieldset className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
        <legend className="sr-only">Type de bouteille</legend>
        {[
          ["neuve", "Fluide neuf"],
          ["recuperation", "Récupération"],
        ].map(([k, l]) => (
          <label key={k} className={cx("flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-bold", kind === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}>
            <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
            {l}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="N° de la bouteille *" name="identifier" error={e.identifier}>
          <TextInput name="identifier" error={e.identifier} autoCapitalize="characters" />
        </Field>
        <Field label="Fluide *" name="refrigerant" error={e.refrigerant}>
          <select id="refrigerant" name="refrigerant" className="input" defaultValue="R32">
            {FLUIDS.map((f) => (
              <option key={f.code} value={f.code}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Contenance (kg)" name="capacity" error={e.capacity}>
          <TextInput name="capacity" inputMode="decimal" error={e.capacity} />
        </Field>
        <Field label={kind === "neuve" ? "Fluide reçu (kg)" : "Déjà dedans (kg)"} name="content" error={e.content}>
          <TextInput name="content" inputMode="decimal" error={e.content} />
        </Field>
        <Field label="Reçue le *" name="receivedOn" error={e.receivedOn}>
          <TextInput name="receivedOn" type="date" defaultValue={today} error={e.receivedOn} />
        </Field>
        <Field label="Bon de livraison" name="reference" error={e.reference}>
          <TextInput name="reference" error={e.reference} />
        </Field>
      </div>
      <Field label="Distributeur" name="supplierId" error={e.supplierId}>
        <select id="supplierId" name="supplierId" className="input" defaultValue="">
          <option value="">—</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      <SubmitButton className="w-full">Enregistrer la bouteille</SubmitButton>
    </form>
  );
}

export function CylinderActions({ c, today }: { c: { id: string; identifier: string; contentGrams: number; kind: string }; today: string }) {
  const [open, setOpen] = useState<null | "weigh" | "close">(null);
  return (
    <div className="flex gap-1">
      <button type="button" onClick={() => setOpen("weigh")} className={cx(buttonStyles.ghost, "min-h-10 px-2 text-sm")} aria-label={`Peser la bouteille ${c.identifier}`}>
        Peser
      </button>
      <button type="button" onClick={() => setOpen("close")} className={cx(buttonStyles.ghost, "min-h-10 px-2 text-sm")} aria-label={`Clôturer la bouteille ${c.identifier}`}>
        {c.kind === "recuperation" ? "Rendre" : "Vide / rendue"}
      </button>
      {open === "weigh" && (
        <Sheet title={`Pesée : ${c.identifier}`} onClose={() => setOpen(null)}>
          <WeighForm id={c.id} current={c.contentGrams} today={today} />
        </Sheet>
      )}
      {open === "close" && (
        <Sheet title={`Bouteille ${c.identifier}`} onClose={() => setOpen(null)}>
          <CloseForm id={c.id} kind={c.kind} today={today} />
        </Sheet>
      )}
    </div>
  );
}

function WeighForm({ id, current, today }: { id: string; current: number; today: string }) {
  const [state, action] = useActionState<FluidFormState, FormData>(weighCylinderAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-slate-600">D&apos;après le registre : {gramsToInput(current)} kg. Indiquez le contenu pesé (poids total moins la tare).</p>
      <FormError message={e._form} />
      <SavedNotice key={state.at} text={state.ok} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Contenu pesé (kg)" name="content" error={e.content}>
          <TextInput name="content" inputMode="decimal" error={e.content} />
        </Field>
        <Field label="Date" name="on" error={e.on}>
          <TextInput name="on" type="date" defaultValue={today} error={e.on} />
        </Field>
      </div>
      <Field label="Note" name="note" error={e.note}>
        <TextInput name="note" placeholder="Pesée mensuelle…" error={e.note} />
      </Field>
      <SubmitButton className="w-full">Enregistrer la pesée</SubmitButton>
    </form>
  );
}

function CloseForm({ id, kind, today }: { id: string; kind: string; today: string }) {
  const [state, action] = useActionState<FluidFormState, FormData>(closeCylinderAction, {});
  const e = state.errors ?? {};
  const [status, setStatus] = useState(kind === "recuperation" ? "rendue" : "vide");
  if (state.ok) return <SavedNotice text={state.ok} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={id} />
      <FormError message={e._form} />
      <fieldset className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
        <legend className="sr-only">Clôture</legend>
        {[
          ["vide", "Vide (gardée)"],
          ["rendue", "Rendue au distributeur"],
        ].map(([k, l]) => (
          <label key={k} className={cx("flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-center text-sm font-bold", status === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}>
            <input type="radio" name="status" value={k} checked={status === k} onChange={() => setStatus(k)} className="sr-only" />
            {l}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" name="returnedOn" error={e.returnedOn}>
          <TextInput name="returnedOn" type="date" defaultValue={today} error={e.returnedOn} />
        </Field>
        <Field label={kind === "recuperation" ? "N° BSFF / Trackdéchets" : "Bon de retour"} name="returnReference" error={e.returnReference}>
          <TextInput name="returnReference" error={e.returnReference} />
        </Field>
      </div>
      <SubmitButton className="w-full">Valider</SubmitButton>
    </form>
  );
}

export function FluidSettingsForm({
  initial,
}: {
  initial: { certificate: string; body: string; expiry: string; detectorId: string; detectorCheckedOn: string };
}) {
  const [state, action] = useActionState<FluidFormState, FormData>(updateFluidSettingsAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6" noValidate>
      <FormError message={e._form} />
      <SavedNotice key={state.at} text={state.ok} />
      <h2 className="text-[17px] font-bold">Attestation de capacité</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="N° d'attestation" name="fluidCapacityCertificate" error={e.fluidCapacityCertificate} hint="Imprimé sur chaque fiche d'intervention.">
          <TextInput name="fluidCapacityCertificate" defaultValue={initial.certificate} error={e.fluidCapacityCertificate} />
        </Field>
        <Field label="Organisme agréé" name="fluidCertificateBody" error={e.fluidCertificateBody}>
          <TextInput name="fluidCertificateBody" defaultValue={initial.body} placeholder="Bureau Veritas, Socotec…" error={e.fluidCertificateBody} />
        </Field>
        <Field label="Valable jusqu'au" name="fluidCertificateExpiry" error={e.fluidCertificateExpiry}>
          <TextInput name="fluidCertificateExpiry" type="date" defaultValue={initial.expiry} error={e.fluidCertificateExpiry} />
        </Field>
      </div>
      <h2 className="pt-2 text-[17px] font-bold">Détecteur manuel de fuite</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Identification (n° de série ou repère)" name="leakDetectorId" error={e.leakDetectorId}>
          <TextInput name="leakDetectorId" defaultValue={initial.detectorId} error={e.leakDetectorId} />
        </Field>
        <Field label="Date de son dernier contrôle" name="leakDetectorCheckedOn" error={e.leakDetectorCheckedOn} hint="Le détecteur doit être contrôlé au moins une fois par an.">
          <TextInput name="leakDetectorCheckedOn" type="date" defaultValue={initial.detectorCheckedOn} error={e.leakDetectorCheckedOn} />
        </Field>
      </div>
      <SubmitButton className="w-full lg:w-auto">Enregistrer</SubmitButton>
    </form>
  );
}
