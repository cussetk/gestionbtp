"use client";

import { useActionState, useEffect, useState } from "react";
import { clientSitesAction, saveEquipmentAction, type EquipmentFormState } from "@/app/(app)/parc/actions";
import { EQUIPMENT_KINDS, FLUIDS, findFluid, leakRule, parseKg } from "@/lib/fluids";
import { Field, FormError, TextArea, TextInput, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { ClientPicker, type PickedClient } from "./client-picker";

export type EquipmentFormValues = {
  id: string;
  client: PickedClient | null;
  siteId: string;
  kind: string;
  brand: string;
  model: string;
  serial: string;
  location: string;
  powerKw: string;
  refrigerant: string;
  customGwp: string;
  charge: string;
  hermeticallySealed: boolean;
  leakDetection: boolean;
  installedOn: string;
  warrantyUntil: string;
  notes: string;
};

/** Fiche équipement : le calcul CO2 et la périodicité s'affichent en direct. */
export function EquipmentForm({
  initial,
  sites: initialSites,
  mode,
  interventionId,
  onSaved,
}: {
  initial: EquipmentFormValues;
  sites: { id: string; label: string; city: string }[];
  mode: "create" | "update";
  /** Créé pendant une intervention : rattaché automatiquement. */
  interventionId?: string;
  onSaved?: () => void;
}) {
  const [state, action] = useActionState<EquipmentFormState, FormData>(saveEquipmentAction, {});
  const e = state.errors ?? {};
  const [client, setClient] = useState<PickedClient | null>(initial.client);
  const [sites, setSites] = useState(initialSites);
  const [refrigerant, setRefrigerant] = useState(findFluid(initial.refrigerant)?.code ?? (initial.refrigerant ? "autre" : ""));
  const [other, setOther] = useState(findFluid(initial.refrigerant) ? "" : initial.refrigerant);
  const [gwp, setGwp] = useState(initial.customGwp);
  const [charge, setCharge] = useState(initial.charge);
  const [sealed, setSealed] = useState(initial.hermeticallySealed);
  const [detect, setDetect] = useState(initial.leakDetection);

  useEffect(() => {
    if (state.ok && onSaved) onSaved();
  }, [state.ok, onSaved]);

  async function pickClient(c: PickedClient | null) {
    setClient(c);
    setSites(c ? await clientSitesAction(c.id) : []);
  }

  const code = refrigerant === "autre" ? other.trim() : refrigerant;
  const g = parseKg(charge);
  const rule = leakRule({
    refrigerant: code || null,
    chargeGrams: g != null && !Number.isNaN(g) ? g : null,
    customGwp: gwp ? Number(gwp.replace(",", ".")) : null,
    hermeticallySealed: sealed,
    leakDetection: detect,
  });

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={initial.id} />
      {interventionId && <input type="hidden" name="interventionId" value={interventionId} />}
      <input type="hidden" name="clientId" value={client?.id ?? ""} />
      <input type="hidden" name="refrigerant" value={code} />
      <FormError message={e._form} />

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        {!interventionId && (
          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Client *</span>
            <ClientPicker value={client} onChange={pickClient} error={e.clientId} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Lieu d'intervention" name="siteId" error={e.siteId}>
            <select id="siteId" name="siteId" className="input" defaultValue={initial.siteId} key={client?.id}>
              <option value="">—</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}, {s.city}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Emplacement" name="location" error={e.location}>
            <TextInput name="location" defaultValue={initial.location} placeholder="Chambre 1, salon, toiture…" error={e.location} />
          </Field>
          <Field label="Type d'appareil" name="kind" error={e.kind}>
            <select id="kind" name="kind" className="input" defaultValue={initial.kind}>
              {EQUIPMENT_KINDS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Marque" name="brand" error={e.brand}>
            <TextInput name="brand" defaultValue={initial.brand} error={e.brand} />
          </Field>
          <Field label="Modèle" name="model" error={e.model}>
            <TextInput name="model" defaultValue={initial.model} error={e.model} />
          </Field>
          <Field label="N° de série" name="serial" error={e.serial}>
            <TextInput name="serial" defaultValue={initial.serial} autoCapitalize="characters" error={e.serial} />
          </Field>
          <Field label="Puissance (kW)" name="powerKw" error={e.powerKw}>
            <TextInput name="powerKw" defaultValue={initial.powerKw} inputMode="decimal" error={e.powerKw} />
          </Field>
          <Field label="Date de pose" name="installedOn" error={e.installedOn}>
            <TextInput name="installedOn" type="date" defaultValue={initial.installedOn} error={e.installedOn} />
          </Field>
          <Field label="Garantie jusqu'au" name="warrantyUntil" error={e.warrantyUntil}>
            <TextInput name="warrantyUntil" type="date" defaultValue={initial.warrantyUntil} error={e.warrantyUntil} />
          </Field>
        </div>
      </section>

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <h2 className="text-[17px] font-bold">Fluide frigorigène</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Fluide" name="refrigerantPick" error={e.refrigerant}>
            <select id="refrigerantPick" className="input" value={refrigerant} onChange={(ev) => setRefrigerant(ev.target.value)}>
              <option value="">Non renseigné</option>
              {FLUIDS.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.label}
                </option>
              ))}
              <option value="autre">Autre…</option>
            </select>
          </Field>
          <Field label="Charge totale (kg)" name="charge" error={e.charge} hint="Charge usine + complément ajouté à la pose.">
            <TextInput name="charge" inputMode="decimal" value={charge} onChange={(ev) => setCharge(ev.target.value)} error={e.charge} />
          </Field>
          {refrigerant === "autre" && (
            <>
              <Field label="Nom du fluide" name="otherFluid">
                <TextInput name="otherFluid" value={other} onChange={(ev) => setOther(ev.target.value)} placeholder="R417A…" />
              </Field>
              <Field label="PRG du fluide" name="customGwp" error={e.customGwp} hint="Pouvoir de réchauffement global (fiche du fabricant).">
                <TextInput name="customGwp" inputMode="decimal" value={gwp} onChange={(ev) => setGwp(ev.target.value)} error={e.customGwp} />
              </Field>
            </>
          )}
          {refrigerant !== "autre" && <input type="hidden" name="customGwp" value="" />}
        </div>
        <label className="flex min-h-11 items-start gap-3 text-[15px]">
          <input type="checkbox" name="hermeticallySealed" checked={sealed} onChange={(ev) => setSealed(ev.target.checked)} className="mt-0.5 size-5 accent-brand-600" />
          <span>
            Équipement hermétiquement scellé
            <span className="block text-sm text-slate-500">Étiqueté comme tel par le fabricant (monobloc, sans raccord démontable).</span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-3 text-[15px]">
          <input type="checkbox" name="leakDetection" checked={detect} onChange={(ev) => setDetect(ev.target.checked)} className="mt-0.5 size-5 accent-brand-600" />
          <span>Système permanent de détection des fuites</span>
        </label>
        <p className={cx("rounded-xl px-4 py-3 text-sm ring-1", rule.months ? "bg-amber-50 text-amber-950 ring-amber-200" : "bg-slate-50 text-slate-700 ring-line")} role="status">
          {rule.months ? (
            <>
              <span className="font-bold">Contrôle d&apos;étanchéité tous les {rule.months} mois.</span> {rule.reason}
              {rule.detectionRequired && !detect && " Un système permanent de détection des fuites est obligatoire."}
            </>
          ) : (
            rule.reason
          )}
        </p>
      </section>

      <Field label="Notes internes" name="notes" error={e.notes}>
        <TextArea name="notes" defaultValue={initial.notes} error={e.notes} />
      </Field>

      <SubmitButton className="w-full lg:w-auto">{mode === "create" ? "Créer l'équipement" : "Enregistrer"}</SubmitButton>
    </form>
  );
}
