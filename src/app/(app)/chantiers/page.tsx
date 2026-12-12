import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { euros, centsToInput } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { formatRate, marginTone } from "@/lib/jobs";
import { getCostRates, listJobs, type JobFilter } from "@/server/jobs";
import { EmptyState, PageHeader, cx } from "@/components/ui";
import { CostRatesForm } from "@/components/jobs/job-forms";
import { MarginBadge } from "@/components/jobs/margin";

export const metadata: Metadata = { title: "Chantiers" };

const VIEWS: { key: JobFilter | "couts"; label: string }[] = [
  { key: "en-cours", label: "En cours" },
  { key: "factures", label: "Facturés" },
  { key: "tous", label: "Tous" },
  { key: "couts", label: "Coûts horaires" },
];

export default async function JobsPage({ searchParams }: PageProps<"/chantiers">) {
  const session = await requirePermission("chantiers.rentabilite");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const view = VIEWS.find((v) => v.key === one(sp.vue))?.key ?? "en-cours";

  return (
    <>
      <PageHeader title="Chantiers" subtitle="Vendu, coûts réels et marge de chaque chantier" />
      <nav aria-label="Vues" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={v.key === "en-cours" ? "/chantiers" : `/chantiers?vue=${v.key}`}
            aria-current={v.key === view ? "page" : undefined}
            className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", v.key === view ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {view === "couts" ? <Rates ctx={ctx} /> : <List ctx={ctx} filter={view} />}
    </>
  );
}

type Ctx = ReturnType<typeof toCtx>;

async function Rates({ ctx }: { ctx: Ctx }) {
  const r = await getCostRates(ctx);
  return <CostRatesForm defaultCost={centsToInput(r.defaultCents)} members={r.members.map((m) => ({ id: m.id, name: m.name, cost: centsToInput(m.hourlyCents) }))} />;
}

async function List({ ctx, filter }: { ctx: Ctx; filter: JobFilter }) {
  const rows = await listJobs(ctx, { filter });
  if (rows.length === 0) {
    return (
      <EmptyState title={filter === "en-cours" ? "Aucun chantier en cours" : "Aucun chantier"} actions={[{ href: "/devis", label: "Voir mes devis" }]}>
        Un chantier apparaît dès qu&apos;un devis est accepté, facturé ou commencé (achat, sortie de stock, intervention). Les coûts réels s&apos;y ajoutent tout seuls.
      </EmptyState>
    );
  }
  const sold = rows.reduce((s, r) => s + r.result.soldHtCents, 0);
  const costs = rows.reduce((s, r) => s + r.result.costs.totalCents, 0);
  const margin = sold - costs;
  const unpriced = rows.filter((r) => r.result.unpricedMinutes > 0).length;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-sm text-slate-500">Vendu HT</p>
          <p className="text-2xl font-bold tabular-nums">{euros(sold)}</p>
          <p className="text-xs text-slate-500">
            {rows.length} chantier{rows.length > 1 ? "s" : ""}
          </p>
        </div>
        <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-sm text-slate-500">Coûts réels</p>
          <p className="text-2xl font-bold tabular-nums">{euros(costs)}</p>
        </div>
        <div className={cx("col-span-2 rounded-2xl p-4 ring-1 lg:col-span-1", margin < 0 ? "bg-red-50 ring-red-200" : "bg-emerald-50 ring-emerald-200")}>
          <p className="text-sm text-slate-600">Marge à ce jour</p>
          <p className={cx("text-2xl font-bold tabular-nums", margin < 0 && "text-red-800")}>{euros(margin)}</p>
          <p className="text-xs text-slate-600">{formatRate(sold > 0 ? Math.round((margin * 1000) / sold) : null)} du vendu</p>
        </div>
      </div>
      {unpriced > 0 && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          Des heures d&apos;intervention ne sont pas chiffrées sur {unpriced} chantier{unpriced > 1 ? "s" : ""}.{" "}
          <Link href="/chantiers?vue=couts" className="font-bold underline">
            Régler les coûts horaires
          </Link>
        </p>
      )}
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        {rows.map((r) => {
          const pct = r.result.soldHtCents > 0 ? Math.min(100, Math.round((r.result.invoicedHtCents * 100) / r.result.soldHtCents)) : 0;
          return (
            <li key={r.id}>
              <Link href={`/chantiers/${r.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{r.clientName}</span>
                  <span className="block truncate text-sm text-slate-500">
                    {[r.number, r.subject, r.issueDate && formatIsoDate(r.issueDate, "medium")].filter(Boolean).join(", ")}
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                      <span className="block h-full bg-brand-500" style={{ width: `${pct}%` }} />
                    </span>
                    facturé {pct} %
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold tabular-nums">{euros(r.result.soldHtCents)}</span>
                  <MarginBadge cents={r.result.marginCents} x1000={r.result.marginRateX1000} tone={marginTone(r.result.marginRateX1000)} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
