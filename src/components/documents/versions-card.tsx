"use client";

import { useActionState } from "react";
import Link from "@/components/link";
import { variantLabelAction } from "@/app/(app)/documents/actions";
import { euros } from "@/lib/catalog";
import type { DisplayStatus } from "@/lib/documents";
import { FormError, Icon, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { DocStatusBadge } from "./doc-status";

export type VersionRow = {
  id: string;
  number: string | null;
  label: string | null;
  display: DisplayStatus;
  totalHtCents: number;
};

/**
 * Les versions d'un même devis (autre marque, autre gamme) : une seule affaire.
 * Le nom de la version courante se modifie ici ; il est imprimé sur le devis à la validation.
 */
export function VersionsCard({ versions, currentId, canEdit, draft }: { versions: VersionRow[]; currentId: string; canEdit: boolean; draft: boolean }) {
  const current = versions.find((v) => v.id === currentId);
  const [state, formAction] = useActionState(variantLabelAction, null);
  if (versions.length < 2 || !current) return null;
  return (
    <section className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200" data-testid="versions-card" aria-labelledby="versions-titre">
      <h2 id="versions-titre" className="font-bold">
        {versions.length} versions de ce devis
      </h2>
      <p className="mb-3 text-sm text-slate-600">
        Une seule affaire dans vos statistiques. Quand le client en signe une, les autres passent en « version non retenue ».
      </p>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl ring-1 ring-slate-200">
        {versions.map((v, i) => {
          const name = v.label || `Version ${String.fromCharCode(65 + i)}`;
          const here = v.id === currentId;
          return (
            <li key={v.id}>
              <Link
                href={`/documents/${v.id}`}
                aria-current={here ? "page" : undefined}
                className={cx("flex min-h-12 items-center gap-3 px-3 py-2", here ? "bg-brand-50" : "hover:bg-slate-50")}
              >
                <span className={cx("grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold", here ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600")}>
                  {String.fromCharCode(65 + i)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{name}</span>
                  <span className="block text-xs text-slate-500">{v.number ?? "Brouillon"}</span>
                </span>
                <DocStatusBadge status={v.display} className="hidden sm:inline-flex" />
                <span className="font-bold tabular-nums">{euros(v.totalHtCents)} HT</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <form action={formAction} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={currentId} />
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-sm font-medium text-slate-700">Nom de cette version</span>
            <input
              name="label"
              defaultValue={current.label ?? ""}
              maxLength={60}
              placeholder="Ex. Panasonic, Midea, Option économique"
              className="input"
              data-testid="variant-label"
            />
          </label>
          <SubmitButton variant="secondary" className="px-4" pendingLabel="…">
            <Icon name="check" /> Enregistrer
          </SubmitButton>
          <p className="w-full text-xs text-slate-500">
            {draft ? "Imprimé sur le devis : « Objet (version Panasonic) »." : "Le PDF déjà émis garde le nom qu'il avait à sa validation."}
          </p>
          {state && !state.ok && <FormError message={state.error} />}
          {state?.ok && <p className="text-sm font-bold text-emerald-700">Nom enregistré.</p>}
        </form>
      )}
    </section>
  );
}
