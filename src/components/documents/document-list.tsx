import Form from "next/form";
import Link from "@/components/link";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { balanceDue, DOC_LABELS, type DisplayStatus, type DocKind } from "@/lib/documents";
import type { DocumentListRow } from "@/server/documents";
import { EmptyState, Icon, Panel, cx, type EmptyAction } from "../ui";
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

/** Verbe de la prochaine action selon le statut affiché (l'action elle-même se fait dans la fiche). */
export function nextVerb(r: Pick<DocumentListRow, "display" | "type">): string | null {
  switch (r.display) {
    case "brouillon":
      return "Valider";
    case "a_signer":
      return "Relancer";
    case "accepte":
      return "Facturer";
    case "en_retard":
      return "Relancer";
    case "a_payer":
    case "partiel":
      return "Encaisser";
    case "prime_attendue":
      return "Suivre";
    default:
      return null;
  }
}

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

  const invoices = filters === INVOICE_FILTERS;
  // À surveiller : ce qui attend une action, du plus urgent au moins urgent.
  const order: Partial<Record<DisplayStatus, number>> = { en_retard: 0, accepte: 1, a_signer: 2, brouillon: 3, partiel: 4, a_payer: 5, prime_attendue: 6 };
  const urgent = rows.filter((r) => order[r.display] !== undefined).sort((a, b) => (order[a.display]! - order[b.display]!) || ((a.dueDate ?? a.validUntil ?? "") < (b.dueDate ?? b.validUntil ?? "") ? -1 : 1));

  return (
    <div className="grid items-start gap-4 min-[1800px]:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0">
      <nav aria-label="Filtrer" className="glass -mx-3 mb-3 flex overflow-x-auto bg-white ring-1 ring-line min-[400px]:mx-0 min-[400px]:rounded-2xl lg:grid lg:overflow-visible lg:[grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))]">
        {filters.map((f) => {
          const items = rows.filter((r) => matches(f, r));
          const total = f.amount ? items.reduce((s, r) => s + amountOf(r, f.amount!), 0) : null;
          const active = f.key === filter.key;
          const late = f.key === "en-retard" && items.length > 0;
          return (
            <Link
              key={f.key}
              href={href(f.key)}
              aria-current={active ? "page" : undefined}
              className={cx(
                "relative flex min-w-32 shrink-0 flex-col justify-center border-r border-line px-4 py-2.5 last:border-r-0",
                active ? "bg-glacier-950 text-white" : "hover:bg-slate-50",
              )}
            >
              <span className={cx("whitespace-nowrap text-[13px] font-bold", active ? "text-white" : "text-slate-600")}>{f.label}</span>
              <span className="flex items-baseline gap-2">
                <span className={cx("num text-2xl leading-tight", !active && late && "text-late")}>{items.length}</span>
                {total !== null && total > 0 && <span className={cx("whitespace-nowrap text-xs tabular-nums", active ? "text-glacier-300" : late ? "font-bold text-late" : "text-slate-500")}>{euros(total)}</span>}
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Form action={basePath} className="relative sm:w-96">
          {current !== filters[0].key && <input type="hidden" name="statut" value={current} />}
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input type="search" name="q" defaultValue={q} placeholder="Client, numéro, objet…" aria-label="Rechercher" className="input pl-11" enterKeyHint="search" />
        </Form>
        <p className="text-sm text-slate-500 sm:ml-auto">
          {visible.length} {filter.label.toLowerCase()}
          {visible.length ? ` · ${euros(visible.reduce((s, r) => s + r.totalTtcCents, 0))} TTC` : ""}
        </p>
      </div>


      {visible.length === 0 ? (
        <EmptyState title={q ? `Aucun résultat pour « ${q} »` : "Rien ici pour le moment"} actions={!q && rows.length === 0 ? emptyActions : undefined}>
          {!q && emptyText}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-line lg:hidden">
            {visible.map((r) => (
              <li key={r.id}>
                {/* Seul l'objet peut être rogné : numéro, client, statut et montant restent entiers, sur une ligne. */}
                <Link href={`/documents/${r.id}`} className="block px-4 py-3 active:bg-slate-50">
                  {/* Quand la place manque, un élément entier passe à la ligne suivante, jamais coupé. */}
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap">
                    <span className="font-bold">{r.number ?? "Brouillon"}</span>
                    <DocStatusBadge status={r.display} />
                    <span className="num ml-auto text-lg">{euros(r.totalTtcCents)}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 whitespace-nowrap">
                    <span className="font-medium text-ink">{r.clientName}</span>
                    {nextVerb(r) && <span className="ml-auto text-xs font-bold text-brand-700">{nextVerb(r)} ›</span>}
                  </span>
                  {(r.subject || r.variantLabel || r.importSource || (r.type !== "devis" && r.type !== "facture")) && (
                    <span className="block truncate text-sm text-slate-500">
                      {[r.type !== "devis" && r.type !== "facture" ? DOC_LABELS[r.type as DocKind].title : null, r.importSource ? `repris de ${r.importSource}` : null, r.subject, r.variantLabel ? `version ${r.variantLabel}` : null].filter(Boolean).join(", ")}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>

          <div className="glass hidden overflow-x-auto rounded-2xl bg-white ring-1 ring-line lg:block">
            <table className="w-full whitespace-nowrap text-left text-[15px] [&_td]:px-4 [&_th]:px-4 2xl:[&_td]:px-5 2xl:[&_th]:px-5">
              <thead className="border-b border-line bg-surface/70 text-[13px] text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3 font-bold">N°</th>
                  <th scope="col" className="px-5 py-3 font-bold">Client</th>
                  <th scope="col" className="w-full px-5 py-3 font-bold">Objet</th>
                  <th scope="col" className="hidden px-5 py-3 font-bold min-[1440px]:table-cell">Date</th>
                  <th scope="col" className="hidden px-5 py-3 font-bold min-[1800px]:table-cell">{invoices ? "Échéance" : "Validité"}</th>
                  <th scope="col" className="px-5 py-3 font-bold">Statut</th>
                  <th scope="col" className="px-5 py-3 text-right font-bold">Total TTC</th>
                  {invoices && <th scope="col" className="hidden px-5 py-3 text-right font-bold xl:table-cell">Reste dû</th>}
                  <th scope="col" className="px-5 py-3"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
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
                    <td className="w-full max-w-0 truncate px-5 py-3 text-slate-600" title={[r.subject, r.variantLabel ? `version ${r.variantLabel}` : null].filter(Boolean).join(", ") || undefined}>
                      {r.subject || r.variantLabel ? [r.subject, r.variantLabel ? `version ${r.variantLabel}` : null].filter(Boolean).join(", ") : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="hidden px-5 py-3 text-slate-600 min-[1440px]:table-cell">{r.issueDate ? formatIsoDate(r.issueDate, "medium") : <span className="text-slate-400">—</span>}</td>
                    <td className="hidden px-5 py-3 text-slate-600 min-[1800px]:table-cell">{(invoices ? r.dueDate : r.validUntil) ? formatIsoDate((invoices ? r.dueDate : r.validUntil)!, "medium") : <span className="text-slate-400">—</span>}</td>
                    <td className="px-5 py-3">
                      <DocStatusBadge status={r.display} />
                    </td>
                    <td className="num px-5 py-3 text-right text-lg">{euros(r.totalTtcCents)}</td>
                    {invoices && <td className={cx("num hidden px-5 py-3 text-right text-lg xl:table-cell", r.display === "en_retard" ? "text-late" : "text-slate-600")}>{balanceDue(r) > 0 ? euros(balanceDue(r)) : "—"}</td>}
                    <td className="px-5 py-3 text-right">
                      {nextVerb(r) && (
                        <Link href={`/documents/${r.id}`} className="inline-flex items-center gap-0.5 text-sm font-bold text-brand-700 hover:underline">
                          {nextVerb(r)} <Icon name="chevron" className="size-4" />
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      </div>
      <aside className="min-w-0 min-[1800px]:sticky min-[1800px]:top-24" aria-label="À surveiller">
        <Panel title="À traiter" count={urgent.length} hint={invoices ? "retards d'abord" : "les plus avancés d'abord"} flush>
          {urgent.length === 0 ? (
            <p className="flex items-center gap-2 px-5 pb-4 pt-1 text-sm text-slate-600">
              <Icon name="check" className="size-4 text-ok" /> Rien n&apos;attend d&apos;action.
            </p>
          ) : (
            <ul className="divide-y divide-line px-2">
              {urgent.slice(0, 7).map((r) => (
                <li key={r.id}>
                  <Link href={`/documents/${r.id}`} className="flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50">
                    <span className="min-w-0 flex-1 whitespace-nowrap">
                      <span className="block text-sm font-bold">{r.clientName}</span>
                      <span className="flex items-center gap-2 text-xs text-slate-500">
                        <DocStatusBadge status={r.display} />
                        <span>{r.number ?? "Brouillon"}</span>
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-right">
                      <span className="num block">{euros(invoices ? balanceDue(r) || r.totalTtcCents : r.totalTtcCents)}</span>
                      <span className="text-xs font-bold text-brand-700">{nextVerb(r)} ›</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {urgent.length > 7 && <p className="px-5 pb-2 text-xs text-slate-500">et {urgent.length - 7} autre{urgent.length - 7 > 1 ? "s" : ""} dans les filtres ci-contre</p>}
        </Panel>
      </aside>
    </div>
  );
}
