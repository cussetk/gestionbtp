/**
 * Suivi des pièces d'une personne, d'un matériel ou de l'entreprise : une ligne par pièce
 * attendue (même manquante), son état, son fichier, et l'action utile (ajouter, renouveler).
 */
import { docDeleteAction, docNotApplicableAction } from "@/app/(app)/equipe/rh-actions";
import { DOC_STATUS_LABEL, docType, type DocScope, type DocStatus } from "@/lib/hr";
import { formatIsoDate } from "@/lib/dates";
import type { DocRow } from "@/server/hr";
import { Icon, cx } from "../ui";
import { SubmitButton } from "../submit-button";
import { DocButton, type DocOwnerProps } from "./doc-form";

export type ChecklistRow = { type: string; label: string; expected: boolean; doc: DocRow | null; status: DocStatus; history: DocRow[] };

const PILL: Record<DocStatus, string> = {
  ok: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  bientot: "bg-amber-50 text-amber-900 ring-amber-200",
  expire: "bg-red-50 text-red-800 ring-red-200",
  manquant: "bg-slate-100 text-slate-700 ring-slate-300",
  non_concerne: "bg-slate-50 text-slate-500 ring-slate-200",
};

const DOT: Record<DocStatus, string> = {
  ok: "bg-emerald-500",
  bientot: "bg-amber-500",
  expire: "bg-red-500",
  manquant: "bg-slate-300",
  non_concerne: "bg-slate-200",
};

export function StatusPill({ status }: { status: DocStatus }) {
  return <span className={cx("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", PILL[status])}>{DOC_STATUS_LABEL[status]}</span>;
}

function details(d: DocRow): string {
  const t = docType(d.type);
  const parts: string[] = [];
  if (d.category) parts.push(d.category);
  if (d.number) parts.push(`${t.numberLabel ?? "N°"} ${d.number}`);
  if (d.issuer) parts.push(d.issuer);
  if (d.checkedOn) parts.push(`vérifié le ${formatIsoDate(d.checkedOn, "medium")}`);
  else if (d.issuedOn) parts.push(`délivré le ${formatIsoDate(d.issuedOn, "medium")}`);
  return parts.join(", ");
}

export function DocChecklist({
  rows,
  owner,
  kind,
  today,
  canEdit,
  canMarkNa,
  emptyText,
}: {
  rows: ChecklistRow[];
  owner: DocOwnerProps;
  kind: DocScope;
  today: string;
  canEdit: boolean;
  canMarkNa: boolean;
  emptyText?: string;
}) {
  const ownerFields = (
    <>
      <input type="hidden" name="scope" value={owner.scope} />
      {owner.userId && <input type="hidden" name="userId" value={owner.userId} />}
      {owner.assetId && <input type="hidden" name="assetId" value={owner.assetId} />}
    </>
  );
  const todo = rows.filter((r) => r.status === "manquant" || r.status === "expire" || r.status === "bientot").length;
  return (
    <div data-testid="doc-checklist">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-slate-600">
          {rows.length === 0 ? (emptyText ?? "Aucun document pour l'instant.") : todo === 0 ? "Tout est à jour." : `${todo} document${todo > 1 ? "s" : ""} à traiter.`}
        </p>
        {canEdit && <DocButton owner={owner} kind={kind} today={today} label="Ajouter un document" variant="primary" testId="doc-add" />}
      </div>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        {rows.map((r) => {
          const d = r.doc && !r.doc.notApplicable ? r.doc : null;
          return (
            <li key={d?.id ?? `${r.type}-${r.status}`} className="p-3 sm:p-4" data-testid={`doc-${r.type}`}>
              <div className="flex items-start gap-3">
                <span className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", DOT[r.status])} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-bold">{d?.label ?? r.label}</span>
                    <StatusPill status={r.status} />
                  </div>
                  {d && (
                    <p className="mt-0.5 text-sm text-slate-600">
                      {d.expiresOn ? (
                        <span className={cx("font-medium", r.status === "expire" ? "text-red-700" : r.status === "bientot" ? "text-amber-800" : "text-slate-800")}>
                          {r.status === "expire" ? "Expiré le" : "Valable jusqu'au"} {formatIsoDate(d.expiresOn, "medium")}
                        </span>
                      ) : (
                        <span className="text-slate-500">Sans date de fin</span>
                      )}
                      {details(d) && <span className="text-slate-500"> · {details(d)}</span>}
                    </p>
                  )}
                  {!d && r.status === "manquant" && docType(r.type).hint && <p className="mt-0.5 text-sm text-slate-500">{docType(r.type).hint}</p>}
                  {d?.hasFile && (
                    <a href={`/documents/fichier/${d.id}`} target="_blank" rel="noopener" className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700">
                      <Icon name="doc" className="size-4" /> {d.fileName}
                    </a>
                  )}
                  {r.history.length > 0 && (
                    <details className="mt-1.5 text-sm">
                      <summary className="cursor-pointer text-slate-500">Historique ({r.history.length})</summary>
                      <ul className="mt-1 space-y-1 text-slate-600">
                        {r.history.map((h) => (
                          <li key={h.id} className="flex flex-wrap items-center gap-2">
                            {h.expiresOn ? `jusqu'au ${formatIsoDate(h.expiresOn, "medium")}` : formatIsoDate(h.issuedOn ?? h.checkedOn, "medium")}
                            {h.hasFile && (
                              <a href={`/documents/fichier/${h.id}`} target="_blank" rel="noopener" className="font-bold text-brand-700">
                                fichier
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              </div>
              {canEdit && (
                <div className="mt-2 flex flex-wrap gap-2 pl-5">
                  {r.status === "non_concerne" ? (
                    <form action={docNotApplicableAction}>
                      {ownerFields}
                      <input type="hidden" name="type" value={r.type} />
                      <input type="hidden" name="value" value="false" />
                      <button className="min-h-10 rounded-xl px-3 text-sm font-bold text-brand-700 hover:bg-brand-50">Le rendre à nouveau attendu</button>
                    </form>
                  ) : d ? (
                    <>
                      {r.type !== "autre" && (
                        <DocButton
                          owner={owner}
                          kind={kind}
                          today={today}
                          initial={{ type: r.type }}
                          label={r.status === "ok" ? "Nouvelle version" : "Renouveler"}
                          variant={r.status === "ok" ? "ghost" : "secondary"}
                          testId={`doc-renew-${r.type}`}
                        />
                      )}
                      <DocButton owner={owner} kind={kind} today={today} initial={{ id: d.id, type: d.type, label: d.label, number: d.number, issuer: d.issuer, category: d.category, issuedOn: d.issuedOn, expiresOn: d.expiresOn, checkedOn: d.checkedOn, notes: d.notes, hasFile: d.hasFile }} label="Corriger" variant="ghost" />
                      <form action={docDeleteAction}>
                        <input type="hidden" name="id" value={d.id} />
                        <SubmitButton variant="ghost" className="min-h-10 px-3 text-sm text-slate-500" pendingLabel="…" confirm="Supprimer ce document et son fichier ?">
                          Supprimer
                        </SubmitButton>
                      </form>
                    </>
                  ) : (
                    <>
                      <DocButton owner={owner} kind={kind} today={today} initial={{ type: r.type }} label={docType(r.type).checkOnly ? "Noter la vérification" : "Ajouter"} variant="secondary" testId={`doc-fill-${r.type}`} />
                      {canMarkNa && r.expected && (
                        <form action={docNotApplicableAction}>
                          {ownerFields}
                          <input type="hidden" name="type" value={r.type} />
                          <input type="hidden" name="value" value="true" />
                          <button className="min-h-10 rounded-xl px-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Non concerné</button>
                        </form>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
