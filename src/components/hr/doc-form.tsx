"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { docAction, type FormState } from "@/app/(app)/equipe/rh-actions";
import { defaultExpiry, docType, docTypesFor, type DocScope } from "@/lib/hr";
import { formatIsoDate } from "@/lib/dates";
import { Sheet } from "../sheet";
import { Field, FormError, Icon, TextArea, TextInput, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

export type DocOwnerProps = { scope: "entreprise" | "membre" | "materiel"; userId?: string; assetId?: string };

export type DocInitial = {
  id?: string;
  type: string;
  label?: string | null;
  number?: string | null;
  issuer?: string | null;
  category?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
  checkedOn?: string | null;
  notes?: string | null;
  hasFile?: boolean;
};

/** Bouton qui ouvre le formulaire d'une pièce (ajout, renouvellement ou correction). */
export function DocButton({
  owner,
  kind,
  initial,
  label,
  variant = "secondary",
  today,
  testId,
}: {
  owner: DocOwnerProps;
  kind: DocScope;
  initial?: DocInitial;
  label: string;
  variant?: "primary" | "secondary" | "ghost";
  today: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cx(buttonStyles[variant], "min-h-10 px-3 text-sm")} data-testid={testId}>
        {variant === "primary" && <Icon name="plus" className="size-4" />}
        {label}
      </button>
      {open && (
        <Sheet title={initial?.id ? "Modifier le document" : initial?.type ? docType(initial.type).label : "Ajouter un document"} onClose={() => setOpen(false)} wide>
          <DocForm owner={owner} kind={kind} initial={initial} today={today} onDone={() => setOpen(false)} />
        </Sheet>
      )}
    </>
  );
}

export function DocForm({ owner, kind, initial, today, onDone }: { owner: DocOwnerProps; kind: DocScope; initial?: DocInitial; today: string; onDone?: () => void }) {
  const [state, action] = useActionState<FormState, FormData>(docAction, {});
  const done = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (state.saved && state.at !== done.current) {
      done.current = state.at;
      onDone?.();
    }
  }, [state, onDone]);
  const v = (state.values ?? {}) as Record<string, string>;
  const e = state.errors ?? {};
  const pick = (k: keyof DocInitial) => v[k] ?? (initial?.[k] as string | null | undefined) ?? "";
  const [type, setType] = useState(initial?.type ?? "");
  const t = type ? docType(type) : null;
  const [issuedOn, setIssuedOn] = useState(pick("issuedOn"));
  const [keepCopy, setKeepCopy] = useState(!!initial?.hasFile);
  const suggested = t && !t.checkOnly ? defaultExpiry(type, issuedOn || null) : null;
  const types = docTypesFor(kind);

  return (
    <form action={action} className="space-y-4" noValidate data-testid="doc-form">
      <input type="hidden" name="scope" value={owner.scope} />
      {owner.userId && <input type="hidden" name="userId" value={owner.userId} />}
      {owner.assetId && <input type="hidden" name="assetId" value={owner.assetId} />}
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <FormError message={e._form} />
      {initial?.type ? (
        <input type="hidden" name="type" value={type} />
      ) : (
        <Field label="Document" name="type" error={e.type}>
          <select id="type" name="type" className="input" value={type} onChange={(ev) => setType(ev.target.value)}>
            <option value="">Choisir…</option>
            {types.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {t?.hint && (
        <p className="flex gap-2 rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-900 ring-1 ring-sky-200">
          <Icon name="shield" className="mt-0.5 size-4 shrink-0" />
          {t.hint}
        </p>
      )}
      {t && (
        <>
          {type === "autre" && (
            <Field label="De quel document s'agit-il ? *" name="label" error={e.label}>
              <TextInput name="label" defaultValue={pick("label")} error={e.label} placeholder="Ex. Certificat QualiPAC, carte grise de la remorque" />
            </Field>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {t.checkOnly ? (
              <Field label="Original vérifié le" name="checkedOn" error={e.checkedOn}>
                <input id="checkedOn" name="checkedOn" type="date" className="input" defaultValue={pick("checkedOn") || today} />
              </Field>
            ) : (
              <Field label="Délivré le" name="issuedOn" error={e.issuedOn}>
                <input id="issuedOn" name="issuedOn" type="date" className="input" value={issuedOn} onChange={(ev) => setIssuedOn(ev.target.value)} />
              </Field>
            )}
            <Field
              label="Valable jusqu'au"
              name="expiresOn"
              error={e.expiresOn}
              hint={suggested ? `Laissé vide : ${formatIsoDate(suggested, "medium")} (${t.validityMonths} mois).` : t.validityMonths && !t.checkOnly ? `Validité habituelle : ${t.validityMonths} mois.` : undefined}
            >
              <input id="expiresOn" name="expiresOn" type="date" className="input" defaultValue={pick("expiresOn")} />
            </Field>
            <Field label={t.numberLabel ?? "Numéro"} name="number" error={e.number}>
              <TextInput name="number" defaultValue={pick("number")} error={e.number} />
            </Field>
            {t.categoryLabel && (
              <Field label={t.categoryLabel} name="category" error={e.category}>
                <TextInput name="category" defaultValue={pick("category")} error={e.category} />
              </Field>
            )}
            {!t.checkOnly && (
              <Field label={t.issuerLabel ?? "Délivré par"} name="issuer" error={e.issuer}>
                <TextInput name="issuer" defaultValue={pick("issuer")} error={e.issuer} />
              </Field>
            )}
          </div>
          {t.checkOnly && (
            <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-line">
              <input type="checkbox" className="mt-0.5 size-5" checked={keepCopy} onChange={(ev) => setKeepCopy(ev.target.checked)} />
              <span>
                <span className="font-bold">Garder aussi une copie</span>
                <span className="block text-slate-600">Facultatif. Sans copie, seule la date de vérification est gardée.</span>
              </span>
            </label>
          )}
          {(!t.checkOnly || keepCopy) && (
            <Field label={initial?.hasFile ? "Remplacer le fichier" : "Photo ou PDF"} name="file" error={e.file} hint="6 Mo maximum. Sur téléphone, vous pouvez photographier le document.">
              <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="input py-2.5 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:font-bold file:text-brand-700" />
            </Field>
          )}
          <Field label="Notes" name="notes" error={e.notes}>
            <TextArea name="notes" defaultValue={pick("notes")} error={e.notes} rows={2} />
          </Field>
          <SubmitButton className="w-full" pendingLabel="Enregistrement…">
            Enregistrer
          </SubmitButton>
        </>
      )}
    </form>
  );
}
