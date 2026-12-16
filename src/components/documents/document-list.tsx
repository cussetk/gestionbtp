import Form from "next/form";
import Link from "@/components/link";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { balanceDue, DOC_LABELS, type DisplayStatus, type DocKind } from "@/lib/documents";
import type { DocumentListRow } from "@/server/documents";
import { EmptyState, Icon, cx, type EmptyAction } from "../ui";
import { DocStatusBadge } from "./doc-status";

export type ListFilter = { key: string; label: string; statuses: DisplayStatus[] | null; types?: string[]; amount?: "ttc" | "balance" };

export const QUOTE_FILTERS: ListFilter[] = [
  { key: "tous", label: "Tous", statuses: null },
  { key: "brouillons", label: "Brouillons", statuses: ["brouillon"] },
  { key: "a-signer", label: "À signer", statuses: ["a_signer"], amount: "ttc" },
  { key: "a-facturer", label: "Acceptés à facturer", statuses: ["accepte"], amount: "ttc" },
  { key: "factures", label: "Facturés", statuses: ["facture"] },
  { key: "perdus", label: "Refusés ou expirés", statuses: ["refuse", "expire"] },
  { key: "annules", label: "Annulés", statuses: ["sans_suite", "non_retenu"] },
];

export const INVOICE_FILTERS: ListFilter[] = [
  { key: "toutes", label: "Toutes", statuses: null },
  { key: "brouillons", label: "Brouillons", statuses: ["brouillon"] },
  { key: "a-encaisser", label: "À encaisser", statuses: ["a_payer", "partiel", "en_retard", "prime_attendue"], amount: "balance" },
  { key: "primes", label: "Primes attendues", statuses: ["prime_attendue"], amount: "balance" },
  { key: "en-retard", label: "En retard", statuses: ["en_retard"], amount: "balance" },
  { key: "payees", label: "Payées", statuses: ["payee"] },
  { key: "avoirs", label: "Avoirs", statuses: null, types: ["avoir"] },
];

function matches(f: ListFilter, r: DocumentListRow) {
  if (f.types && !f.types.includes(r.type)) return false;
  if (f.statuses && !f.statuses.includes(r.display)) return false;
  return true;
}

export function DocumentList({
  rows,
  filters,
  current,
  basePath,
  q,
  emptyText,
  emptyActions,
}: {
  rows: DocumentListRow[];
  filters: ListFilter[];
  current: string;
  basePath: string;
  q: string;
  emptyText: React.ReactNode;
  /** Actions proposées quand il n'y a encore aucun document (pas pour un filtre vide). */
  emptyActions?: (EmptyAction | false)[];
}) {
  const filter = filters.find((f) => f.key === current) ?? filters[0];
  const visible = rows.filter((r) => matches(filter, r));
  const amountOf = (r: DocumentListRow, mode: "ttc" | "balance") => (mode === "balance" ? balanceDue(r) : r.totalTtcCents);
  const href = (key: string) => {
    const p = new URLSearchParams();
    if (key !== filters[0].key) p.set("statut", key);
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  return (
    <>
      <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Form action={basePath} className="relative lg:w-96">
          {current !== filters[0].key && <input type="hidden" name="statut" value={current} />}
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input type="search" name="q" defaultValue={q} placeholder="Client, numéro, objet…" aria-label="Rechercher" className="input pl-11" enterKeyHint="search" />
        </Form>
      </div>

      <nav aria-label="Filtrer" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0">
        {filters.map((f) => {
          const items = rows.filter((r) => matches(f, r));
          const total = f.amount ? items.reduce((s, r) => s + amountOf(r, f.amount!), 0) : null;
          const active = f.key === filter.key;
          return (
            <Link
              key={f.key}
              href={href(f.key)}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex shrink-0 flex-col justify-center rounded-2xl px-4 py-2 text-sm font-bold",
                active ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
              )}
            >
              <span>
                {f.label} <span className={cx("tabular-nums", active ? "text-glacier-300" : "text-slate-400")}>{items.length}</span>
              </span>
              {total !== null && total > 0 && <span className={cx("text-xs font-medium tabular-nums", active ? "text-glacier-200" : "text-slate-500")}>{euros(total)}</span>}
            </Link>
          );
        })}
      </nav>

      {visible.length === 0 ? (
        <EmptyState title={q ? `Aucun résultat pour « ${q} »` : "Rien ici pour le moment"} actions={!q && rows.length === 0 ? emptyActions : undefined}>
          {!q && emptyText}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70 lg:hidden">
            {visible.map((r) => (
              <li key={r.id}>
                <Link href={`/documents/${r.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 active:bg-slate-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{r.clientName}</span>
                    <span className="block truncate text-sm text-slate-500">
                      {[r.number ?? "Brouillon", r.type !== "devis" && r.type !== "facture" ? DOC_LABELS[r.type as DocKind].title : null, r.importSource ? `repris de ${r.importSource}` : null, r.subject, r.variantLabel ? `version ${r.variantLabel}` : null].filter(Boolean).join(", ")}
                    </span>
                    <DocStatusBadge status={r.display} className="mt-1" />
                  </span>
                  <span className="shrink-0 text-right font-bold tabular-nums">{euros(r.totalTtcCents)}</span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 lg:block">
            <table className="w-full text-left text-[15px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-sm text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3 font-bold">N°</th>
                  <th scope="col" className="px-5 py-3 font-bold">Client</th>
                  <th scope="col" className="px-5 py-3 font-bold">Objet</th>
                  <th scope="col" className="px-5 py-3 font-bold">Date</th>
                  <th scope="col" className="px-5 py-3 font-bold">Statut</th>
                  <th scope="col" className="px-5 py-3 text-right font-bold">Total TTC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((r) => (
                  <tr key={r.id} className="group hover:bg-brand-50/50">
                    <td className="px-5 py-3">
                      <Link href={`/documents/${r.id}`} className="font-bold text-ink group-hover:text-brand-700">
                        {r.number ?? "Brouillon"}
                      </Link>
                      {r.type !== "devis" && r.type !== "facture" && <span className="block text-xs text-slate-500">{DOC_LABELS[r.type as DocKind].title}</span>}
                      {r.importSource && <span className="block text-xs text-slate-500">Repris de {r.importSource}</span>}
                    </td>
                    <td className="px-5 py-3">{r.clientName}</td>
                    <td className="max-w-xs truncate px-5 py-3 text-slate-600">
                      {r.subject || r.variantLabel ? [r.subject, r.variantLabel ? `version ${r.variantLabel}` : null].filter(Boolean).join(", ") : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{r.issueDate ? formatIsoDate(r.issueDate, "medium") : <span className="text-slate-400">—</span>}</td>
                    <td className="px-5 py-3">
                      <DocStatusBadge status={r.display} />
                    </td>
                    <td className="px-5 py-3 text-right font-bold tabular-nums">{euros(r.totalTtcCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
