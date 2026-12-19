"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { assetAction, assetDeleteAction, bookingAction, type AssetFormState, type BookingState } from "@/app/(app)/materiel/actions";
import { ASSET_KINDS, ASSET_STATUS, bookingConflicts, bookingEnd, nextFreeStart } from "@/lib/hr";
import { addDays, formatIsoDate } from "@/lib/dates";
import { Sheet } from "../sheet";
import { Field, FormError, Icon, TextArea, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

type Values = Record<string, string | null | undefined>;

/** Fiche d'un matériel : nom, type, identification, achat, coût d'usage par jour. */
export function AssetForm({ initial, mode }: { initial: Values; mode: "create" | "update" }) {
  const [state, action] = useActionState<AssetFormState, FormData>(assetAction, {});
  const v: Values = state.values ?? initial;
  const e = state.errors ?? {};
  const val = (k: string) => v[k] ?? "";
  return (
    <form action={action} className="space-y-4" noValidate data-testid="asset-form">
      <input type="hidden" name="mode" value={mode} />
      {val("id") && <input type="hidden" name="id" value={val("id")} />}
      <FormError message={e._form} />
      {state.saved && (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
          Fiche enregistrée
        </p>
      )}
      <section className="glass space-y-4 rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Nom *" name="name" error={e.name}>
            <TextInput name="name" defaultValue={val("name")} error={e.name} placeholder="Ex. Groupe électrogène 6 kVA, Kangoo blanc" />
          </Field>
          <Field label="Type" name="kind" error={e.kind}>
            <select id="kind" name="kind" className="input" defaultValue={val("kind") || "outillage"}>
              {Object.entries(ASSET_KINDS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Immatriculation ou n° de série" name="identifier" error={e.identifier}>
            <TextInput name="identifier" defaultValue={val("identifier")} error={e.identifier} />
          </Field>
          <Field label="Marque et modèle" name="brand" error={e.brand}>
            <TextInput name="brand" defaultValue={val("brand")} error={e.brand} placeholder="Ex. Honda EU70is" />
          </Field>
          <Field label="Acheté le" name="acquiredOn" error={e.acquiredOn}>
            <input id="acquiredOn" name="acquiredOn" type="date" className="input" defaultValue={val("acquiredOn")} />
          </Field>
          <Field label="Prix d'achat HT (€)" name="purchase" error={e.purchase}>
            <TextInput name="purchase" inputMode="decimal" defaultValue={val("purchase")} error={e.purchase} />
          </Field>
          <Field
            label="Coût d'usage par jour (€)"
            name="dailyCost"
            error={e.dailyCost}
            hint="Imputé au chantier pour chaque jour où il y est. La vue d'ensemble vous montre ce qu'une journée coûte réellement."
          >
            <TextInput name="dailyCost" inputMode="decimal" defaultValue={val("dailyCost")} error={e.dailyCost} placeholder="Ex. 30" />
          </Field>
          {mode === "update" && (
            <Field label="État" name="status" error={e.status}>
              <select id="status" name="status" className="input" defaultValue={val("status") || "actif"}>
                {Object.entries(ASSET_STATUS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <Field label="Notes" name="notes" error={e.notes}>
          <TextArea name="notes" defaultValue={val("notes")} error={e.notes} rows={2} />
        </Field>
      </section>
      <SubmitButton className="w-full lg:w-auto" pendingLabel="Enregistrement…">
        {mode === "create" ? "Ajouter le matériel" : "Enregistrer"}
      </SubmitButton>
    </form>
  );
}

export function AssetDelete({ id }: { id: string }) {
  const [state, action] = useActionState<AssetFormState, FormData>(assetDeleteAction, {});
  return (
    <form action={action} className="mt-8 space-y-2">
      <input type="hidden" name="id" value={id} />
      <FormError message={state.errors?._form} />
      <SubmitButton variant="danger" className="w-full" pendingLabel="…" confirm="Supprimer ce matériel ?">
        Supprimer ce matériel
      </SubmitButton>
    </form>
  );
}

export type BookingLite = { id: string; startOn: string; endOn: string; returnedOn: string | null; where: string };
export type Target = { id: string; label: string };

type BookingInitial = { id?: string; documentId?: string | null; label?: string | null; startOn?: string; endOn?: string; notes?: string | null };

/**
 * Mise à disposition sur un chantier : la disponibilité se vérifie pendant la saisie. Si le matériel
 * est déjà ailleurs, l'écran donne la date à laquelle il sera libre et propose de démarrer ce jour-là.
 */
export function BookingForm({
  assets,
  assetId: fixedAsset,
  bookingsByAsset,
  targets,
  today,
  initial,
  onDone,
}: {
  assets: { id: string; name: string }[];
  assetId?: string;
  bookingsByAsset: Record<string, BookingLite[]>;
  targets: Target[];
  today: string;
  initial?: BookingInitial;
  onDone?: () => void;
}) {
  const [state, action] = useActionState<BookingState, FormData>(bookingAction, {});
  const done = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (state.saved && state.at !== done.current) {
      done.current = state.at;
      onDone?.();
    }
  }, [state, onDone]);
  const e = state.errors ?? {};
  const v = (state.values ?? {}) as Record<string, string>;
  const [assetId, setAssetId] = useState(v.assetId ?? fixedAsset ?? assets[0]?.id ?? "");
  const [target, setTarget] = useState<string>(v.documentId ?? initial?.documentId ?? (initial?.label ? "autre" : ""));
  const [start, setStart] = useState(v.startOn ?? initial?.startOn ?? today);
  const [end, setEnd] = useState(v.endOn ?? initial?.endOn ?? addDays(today, 4));
  const [accept, setAccept] = useState(false);
  const others = bookingsByAsset[assetId] ?? [];
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start;
  const days = valid ? Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000) + 1 : 0;
  const conflicts = valid ? bookingConflicts(others, { id: initial?.id, startOn: start, endOn: end }) : [];
  const free = valid && conflicts.length ? nextFreeStart(others, start, days, initial?.id) : null;
  const shift = (to: string) => {
    setStart(to);
    setEnd(addDays(to, days - 1));
  };
  const name = assets.find((a) => a.id === assetId)?.name ?? "Le matériel";
  return (
    <form action={action} className="space-y-4" noValidate data-testid="booking-form">
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="assetId" value={assetId} />
      <FormError message={e._form} />
      {!fixedAsset && (
        <Field label="Matériel" name="assetPick">
          <select id="assetPick" className="input" value={assetId} onChange={(ev) => setAssetId(ev.target.value)}>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Chantier" name="documentId" error={e.documentId}>
        <select id="documentId" name={target === "autre" ? undefined : "documentId"} className="input" value={target} onChange={(ev) => setTarget(ev.target.value)}>
          <option value="">Choisir le chantier…</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
          <option value="autre">Autre (prêt, atelier, location…)</option>
        </select>
      </Field>
      {target === "autre" && (
        <Field label="Où part-il ?" name="label" error={e.label}>
          <TextInput name="label" defaultValue={v.label ?? initial?.label ?? ""} error={e.label} placeholder="Ex. Prêt à Clim Services, réparation chez Honda" />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Du" name="startOn" error={e.startOn}>
          <input id="startOn" name="startOn" type="date" className="input" value={start} onChange={(ev) => setStart(ev.target.value)} />
        </Field>
        <Field label="Au (inclus)" name="endOn" error={e.endOn}>
          <input id="endOn" name="endOn" type="date" className="input" min={start} value={end} onChange={(ev) => setEnd(ev.target.value)} />
        </Field>
      </div>
      {valid &&
        (conflicts.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200" data-testid="booking-free">
            <Icon name="check" className="size-4" /> Libre sur ces {days} jour{days > 1 ? "s" : ""}.
          </p>
        ) : (
          <div className="space-y-2 rounded-xl bg-amber-50 px-3 py-3 text-sm text-amber-950 ring-1 ring-amber-200" data-testid="booking-busy">
            {conflicts.map((c) => (
              <p key={c.id} className="flex gap-2">
                <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
                <span>
                  {name} est sur <strong>{c.where}</strong> du {formatIsoDate(c.startOn, "medium")} au {formatIsoDate(bookingEnd(c), "medium")}.
                </span>
              </p>
            ))}
            {free && (
              <button type="button" onClick={() => shift(free)} className={cx(buttonStyles.secondary, "min-h-10 w-full px-3 text-sm")} data-testid="booking-shift">
                Démarrer le {formatIsoDate(free, "medium")}, dès qu&apos;il est libre
              </button>
            )}
          </div>
        ))}
      {state.conflict && (
        <div className="space-y-2 rounded-xl bg-red-50 px-3 py-3 text-sm text-red-900 ring-1 ring-red-200">
          <p>{state.conflict.message}</p>
          {state.conflict.canExtend && (
            <label className="flex items-start gap-2">
              <input type="checkbox" name="acceptConflict" className="mt-0.5 size-4" checked={accept} onChange={(ev) => setAccept(ev.target.checked)} />
              <span>Prolonger quand même : le chantier suivant sera signalé en conflit, à décaler.</span>
            </label>
          )}
        </div>
      )}
      <Field label="Notes" name="notes" error={e.notes}>
        <TextInput name="notes" defaultValue={v.notes ?? initial?.notes ?? ""} error={e.notes} placeholder="Facultatif" />
      </Field>
      <SubmitButton className="w-full" pendingLabel="Enregistrement…">
        {initial?.id ? "Enregistrer" : "Mettre à disposition"}
      </SubmitButton>
    </form>
  );
}

/** Bouton qui ouvre la mise à disposition (ajout ou modification) dans un panneau. */
export function BookingButton({
  label,
  variant = "primary",
  testId,
  ...props
}: Omit<Parameters<typeof BookingForm>[0], "onDone"> & { label: string; variant?: "primary" | "secondary" | "ghost"; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cx(buttonStyles[variant], variant !== "primary" && "min-h-10 px-3 text-sm")} data-testid={testId}>
        {variant === "primary" && <Icon name="plus" className="size-5" />}
        {label}
      </button>
      {open && (
        <Sheet title={props.initial?.id ? "Modifier la mise à disposition" : "Mettre à disposition"} onClose={() => setOpen(false)} wide>
          <BookingForm {...props} onDone={() => setOpen(false)} />
        </Sheet>
      )}
    </>
  );
}
