"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  deleteFluidRecordAction,
  equipmentOptionsAction,
  linkEquipmentAction,
  saveFluidRecordAction,
  unlinkEquipmentAction,
} from "@/app/(app)/interventions/actions";
import { FLUID_NATURES, FLUIDS, equipmentKindLabel, fluidLabel, formatKg, gramsToInput, type FluidNature } from "@/lib/fluids";
import { FormError, Icon, buttonStyles, cx } from "../ui";
import { Sheet } from "../sheet";
import { EquipmentForm } from "./equipment-form";

export type FieldRecord = {
  natures: string[];
  natureOther: string | null;
  leakFound: boolean;
  leakLocation: string | null;
  leakRepaired: boolean;
  chargedVirginGrams: number;
  chargedRecycledGrams: number;
  chargedRegeneratedGrams: number;
  newRefrigerant: string | null;
  recoveredTreatmentGrams: number;
  recoveredReuseGrams: number;
  bsffNumber: string | null;
  chargeCylinderId: string | null;
  recoveryCylinderId: string | null;
  containerIds: string | null;
  wasteUnCode: string | null;
  wasteDestination: string | null;
  observations: string | null;
};

export type FieldEquipment = {
  id: string;
  kind: string;
  brand: string | null;
  model: string | null;
  serial: string | null;
  location: string | null;
  refrigerant: string | null;
  chargeGrams: number | null;
  ruleText: string;
  months: number | null;
  record: FieldRecord | null;
};

type Cylinder = { id: string; identifier: string; refrigerant: string; kind: "neuve" | "recuperation" };

function label(e: { brand: string | null; model: string | null; kind: string }) {
  return [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind);
}

/** Équipements de l'intervention : constat, fiche fluides (CERFA), ajout sur place. */
export function FieldEquipments({
  interventionId,
  clientId,
  siteId,
  sites,
  equipments,
  cylinders,
  defaultNatures,
  canFill,
  canCreateEquipment,
}: {
  interventionId: string;
  clientId: string;
  siteId: string | null;
  sites: { id: string; label: string; city: string }[];
  equipments: FieldEquipment[];
  cylinders: Cylinder[];
  defaultNatures: FluidNature[];
  canFill: boolean;
  canCreateEquipment: boolean;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState<null | { kind: "fluid"; eq: FieldEquipment } | { kind: "add" } | { kind: "new" }>(null);
  const [options, setOptions] = useState<{ id: string; label: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function openAdd() {
    setSheet({ kind: "add" });
    setOptions(null);
    start(async () => {
      const all = await equipmentOptionsAction(clientId);
      setOptions(
        all
          .filter((e) => !equipments.some((x) => x.id === e.id))
          .map((e) => ({ id: e.id, label: `${label(e)}${e.location ? `, ${e.location}` : ""}${e.serial ? ` (${e.serial})` : ""}` })),
      );
    });
  }

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, close = true) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "Erreur");
      if (close) setSheet(null);
      router.refresh();
    });
  }

  return (
    <section className="space-y-2 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200" aria-labelledby="eq-title">
      <h2 id="eq-title" className="text-[17px] font-bold">
        Équipements
      </h2>
      {equipments.length === 0 && <p className="text-sm text-slate-500">Aucun équipement rattaché.</p>}
      <ul className="space-y-2">
        {equipments.map((e) => {
          const r = e.record;
          const charged = r ? r.chargedVirginGrams + r.chargedRecycledGrams + r.chargedRegeneratedGrams : 0;
          const recovered = r ? r.recoveredTreatmentGrams + r.recoveredReuseGrams : 0;
          return (
            <li key={e.id} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <div className="flex items-start gap-2">
                <Link href={`/parc/${e.id}`} className="min-w-0 flex-1">
                  <span className="block font-bold">{label(e)}</span>
                  <span className="block text-sm text-slate-600">
                    {[e.location, e.serial && `N° ${e.serial}`, e.refrigerant && `${fluidLabel(e.refrigerant)}${e.chargeGrams != null ? ` ${formatKg(e.chargeGrams)}` : ""}`].filter(Boolean).join(", ") || equipmentKindLabel(e.kind)}
                  </span>
                  <span className="block text-xs text-slate-500">{e.ruleText}</span>
                </Link>
                {canFill && !r && (
                  <button type="button" onClick={() => act(() => unlinkEquipmentAction(interventionId, e.id), false)} aria-label={`Retirer ${label(e)} de l'intervention`} className="grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-white">
                    ✕
                  </button>
                )}
              </div>
              {r ? (
                <p className="mt-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
                  <span className="font-bold">Fiche fluides remplie</span> :{" "}
                  {[
                    r.natures.map((n) => FLUID_NATURES.find((x) => x.key === n)?.label.toLowerCase()).join(", "),
                    r.leakFound ? (r.leakRepaired ? "fuite réparée" : "fuite à réparer") : "pas de fuite",
                    charged ? `chargé ${formatKg(charged)}` : null,
                    recovered ? `récupéré ${formatKg(recovered)}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              ) : null}
              {canFill && (
                <button type="button" onClick={() => setSheet({ kind: "fluid", eq: e })} className={cx(buttonStyles.secondary, "mt-2 min-h-10 w-full text-sm")}>
                  <Icon name="drop" className="size-4" /> {r ? "Modifier la fiche fluides" : "Fiche fluides (CERFA)"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {canFill && (
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" onClick={openAdd} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm")}>
            <Icon name="plus" className="size-4" /> Équipement du client
          </button>
          {canCreateEquipment && (
            <button type="button" onClick={() => setSheet({ kind: "new" })} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm")}>
              <Icon name="plus" className="size-4" /> Nouvel équipement
            </button>
          )}
        </div>
      )}
      {!sheet && <FormError message={error ?? undefined} />}

      {sheet?.kind === "add" && (
        <Sheet title="Ajouter un équipement" onClose={() => setSheet(null)}>
          {!options ? (
            <p className="text-sm text-slate-500">Chargement…</p>
          ) : options.length === 0 ? (
            <p className="text-sm text-slate-600">Tous les équipements du client sont déjà rattachés. Créez-en un nouveau si l&apos;appareil n&apos;est pas encore au parc.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {options.map((o) => (
                <li key={o.id}>
                  <button type="button" disabled={pending} onClick={() => act(() => linkEquipmentAction(interventionId, o.id))} className="flex min-h-12 w-full items-center gap-3 px-1 py-2 text-left hover:bg-slate-50">
                    <Icon name="plus" className="size-5 text-brand-700" />
                    {o.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <FormError message={error ?? undefined} />
        </Sheet>
      )}

      {sheet?.kind === "new" && (
        <Sheet title="Nouvel équipement" onClose={() => setSheet(null)} wide>
          <EquipmentForm
            mode="create"
            interventionId={interventionId}
            sites={sites}
            onSaved={() => {
              setSheet(null);
              router.refresh();
            }}
            initial={{
              id: crypto.randomUUID(),
              client: { id: clientId, name: "" },
              siteId: siteId ?? "",
              kind: "split_mural",
              brand: "",
              model: "",
              serial: "",
              location: "",
              powerKw: "",
              refrigerant: "R32",
              customGwp: "",
              charge: "",
              hermeticallySealed: false,
              leakDetection: false,
              installedOn: "",
              warrantyUntil: "",
              notes: "",
            }}
          />
        </Sheet>
      )}

      {sheet?.kind === "fluid" && (
        <Sheet title={`Fiche fluides : ${label(sheet.eq)}`} onClose={() => setSheet(null)} wide>
          <FluidRecordForm
            interventionId={interventionId}
            eq={sheet.eq}
            cylinders={cylinders}
            defaultNatures={defaultNatures}
            onDone={() => {
              setSheet(null);
              router.refresh();
            }}
          />
        </Sheet>
      )}
    </section>
  );
}

function FluidRecordForm({
  interventionId,
  eq,
  cylinders,
  defaultNatures,
  onDone,
}: {
  interventionId: string;
  eq: FieldEquipment;
  cylinders: Cylinder[];
  defaultNatures: FluidNature[];
  onDone: () => void;
}) {
  const r = eq.record;
  const [natures, setNatures] = useState<string[]>(r?.natures ?? defaultNatures);
  const [leak, setLeak] = useState(r?.leakFound ?? false);
  const [change, setChange] = useState(!!r?.newRefrigerant);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  if (!eq.refrigerant || eq.chargeGrams == null) {
    return (
      <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
        Renseignez d&apos;abord le fluide et la charge de cet appareil.{" "}
        <Link href={`/parc/${eq.id}/modifier`} className="font-bold underline">
          Compléter la fiche équipement
        </Link>
      </p>
    );
  }

  function submit(form: FormData) {
    setError(null);
    setErrors({});
    const get = (k: string) => (form.get(k) as string | null) ?? "";
    start(async () => {
      const res = await saveFluidRecordAction({
        interventionId,
        equipmentId: eq.id,
        natures,
        natureOther: get("natureOther"),
        leakFound: leak,
        leakLocation: get("leakLocation"),
        leakRepaired: form.get("leakRepaired") === "on",
        chargedVirgin: get("chargedVirgin"),
        chargedRecycled: get("chargedRecycled"),
        chargedRegenerated: get("chargedRegenerated"),
        newRefrigerant: change ? get("newRefrigerant") : "",
        recoveredTreatment: get("recoveredTreatment"),
        recoveredReuse: get("recoveredReuse"),
        bsffNumber: get("bsffNumber"),
        chargeCylinderId: get("chargeCylinderId"),
        recoveryCylinderId: get("recoveryCylinderId"),
        containerIds: get("containerIds"),
        wasteUnCode: get("wasteUnCode"),
        wasteDestination: get("wasteDestination"),
        observations: get("observations"),
      });
      if (!res.ok) {
        setError(res.error);
        setErrors(res.errors ?? {});
        return;
      }
      onDone();
    });
  }

  const virgin = cylinders.filter((c) => c.kind === "neuve");
  const recovery = cylinders.filter((c) => c.kind === "recuperation");
  const kg = (g: number | undefined) => (g ? gramsToInput(g) : "");
  const err = (k: string) => (errors[k] ? <span className="mt-1 block text-sm font-medium text-red-600">{errors[k]}</span> : null);

  return (
    <form action={submit} className="space-y-4" noValidate>
      <p className="text-sm text-slate-600">
        {fluidLabel(eq.refrigerant)}, {formatKg(eq.chargeGrams)}. {eq.ruleText}
      </p>
      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">Nature de l&apos;intervention *</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {FLUID_NATURES.map((n) => (
            <label key={n.key} className="flex min-h-10 items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                className="size-5 accent-brand-600"
                checked={natures.includes(n.key)}
                onChange={(e) => setNatures(e.target.checked ? [...natures, n.key] : natures.filter((x) => x !== n.key))}
              />
              {n.label}
            </label>
          ))}
        </div>
        {err("natures")}
        {natures.includes("autre") && (
          <label className="mt-2 block">
            <span className="mb-1 block text-sm text-slate-700">Préciser</span>
            <input name="natureOther" className="input" defaultValue={r?.natureOther ?? ""} />
            {err("natureOther")}
          </label>
        )}
      </fieldset>

      <fieldset className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
        <legend className="px-1 text-sm font-bold">Fuite constatée ?</legend>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
          {[
            [false, "Non"],
            [true, "Oui"],
          ].map(([v, l]) => (
            <label key={String(v)} className={cx("flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-bold", leak === v ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}>
              <input type="radio" name="leakFoundPick" className="sr-only" checked={leak === v} onChange={() => setLeak(v as boolean)} />
              {l as string}
            </label>
          ))}
        </div>
        {leak && (
          <div className="mt-3 space-y-2">
            <label className="block">
              <span className="mb-1 block text-sm text-slate-700">Localisation de la fuite *</span>
              <input name="leakLocation" className="input" defaultValue={r?.leakLocation ?? ""} />
              {err("leakLocation")}
            </label>
            <label className="flex min-h-10 items-center gap-3 text-[15px]">
              <input type="checkbox" name="leakRepaired" defaultChecked={r?.leakRepaired ?? true} className="size-5 accent-brand-600" />
              Réparation réalisée (sinon : à faire, l&apos;appareil reste signalé)
            </label>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-bold">Fluide chargé (kg)</legend>
        <div className="grid grid-cols-3 gap-2">
          {[
            ["chargedVirgin", "Vierge", r?.chargedVirginGrams],
            ["chargedRecycled", "Recyclé", r?.chargedRecycledGrams],
            ["chargedRegenerated", "Régénéré", r?.chargedRegeneratedGrams],
          ].map(([name, l, g]) => (
            <label key={name as string} className="block">
              <span className="mb-1 block text-xs text-slate-600">{l as string}</span>
              <input name={name as string} className="input text-right" inputMode="decimal" defaultValue={kg(g as number | undefined)} placeholder="0" />
              {err(name as string)}
            </label>
          ))}
        </div>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-600">Bouteille utilisée</span>
          <select name="chargeCylinderId" className="input" defaultValue={r?.chargeCylinderId ?? ""}>
            <option value="">Non précisée</option>
            {virgin.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.identifier} ({c.refrigerant})
                </option>
              ))}
          </select>
        </label>
        <label className="flex min-h-10 items-center gap-3 text-[15px]">
          <input type="checkbox" checked={change} onChange={(e) => setChange(e.target.checked)} className="size-5 accent-brand-600" />
          Changement de fluide
        </label>
        {change && (
          <select name="newRefrigerant" className="input" defaultValue={r?.newRefrigerant ?? ""} aria-label="Nouveau fluide">
            <option value="">Choisir…</option>
            {FLUIDS.map((f) => (
              <option key={f.code} value={f.code}>
                {f.label}
              </option>
            ))}
          </select>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-bold">Fluide récupéré (kg)</legend>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">À traiter (déchet)</span>
            <input name="recoveredTreatment" className="input text-right" inputMode="decimal" defaultValue={kg(r?.recoveredTreatmentGrams)} placeholder="0" />
            {err("recoveredTreatment")}
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">Gardé pour réutilisation</span>
            <input name="recoveredReuse" className="input text-right" inputMode="decimal" defaultValue={kg(r?.recoveredReuseGrams)} placeholder="0" />
            {err("recoveredReuse")}
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-600">Bouteille de récupération</span>
          <select name="recoveryCylinderId" className="input" defaultValue={r?.recoveryCylinderId ?? ""}>
            <option value="">Non précisée</option>
            {recovery.map((c) => (
              <option key={c.id} value={c.id}>
                {c.identifier} ({c.refrigerant})
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">N° de bordereau (BSFF / Trackdéchets)</span>
            <input name="bsffNumber" className="input" defaultValue={r?.bsffNumber ?? ""} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">Contenant(s)</span>
            <input name="containerIds" className="input" defaultValue={r?.containerIds ?? ""} placeholder="Si autre que la bouteille choisie" />
          </label>
        </div>
      </fieldset>

      <details className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-bold">Déchets de fluide (cadres 12 et 13) et observations</summary>
        <div className="mt-2 space-y-2">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">Code UN et dénomination ADR/RID</span>
            <input name="wasteUnCode" className="input" defaultValue={r?.wasteUnCode ?? ""} placeholder="UN 3163 Gaz liquéfié, n.s.a." />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">Installation de destination</span>
            <input name="wasteDestination" className="input" defaultValue={r?.wasteDestination ?? ""} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-600">Observations</span>
            <textarea name="observations" className="input" rows={2} defaultValue={r?.observations ?? ""} />
          </label>
        </div>
      </details>

      <FormError message={error ?? undefined} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={cx(buttonStyles.primary, "flex-1")}>
          {pending ? "Enregistrement…" : "Enregistrer la fiche"}
        </button>
        {r && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await deleteFluidRecordAction(interventionId, eq.id);
                if (!res.ok) return setError(res.error);
                onDone();
              })
            }
            className={cx(buttonStyles.danger, "px-4")}
          >
            Supprimer
          </button>
        )}
      </div>
    </form>
  );
}
