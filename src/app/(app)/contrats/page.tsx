import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { listContracts, type ContractFilter } from "@/server/contracts";
import { EmptyState, Fab, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Contrats d'entretien" };

const PERIOD: Record<number, string> = { 12: "an", 6: "semestre", 4: "quadrimestre", 3: "trimestre", 1: "mois" };

export default async function ContractsPage({ searchParams }: PageProps<"/contrats">) {
  const session = await requirePermission("contrats.gerer");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const keys: ContractFilter[] = ["actifs", "visites", "a-facturer", "termines"];
  const filter = keys.find((k) => k === one(sp.filtre)) ?? "actifs";
  const { rows, counts } = await listContracts(toCtx(session), { filter });
  const tabs: [ContractFilter, string, number | null][] = [
    ["actifs", "Actifs", null],
    ["visites", "Visites à planifier", counts.visites],
    ["a-facturer", "À facturer", counts.factures],
    ["termines", "Terminés", null],
  ];
  return (
    <>
      <PageHeader title="Contrats d'entretien" subtitle="Visites régulières et facturation périodique" primary={{ href: "/contrats/nouveau", label: "Nouveau contrat" }} />
      <nav aria-label="Filtrer" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {tabs.map(([k, l, n]) => (
          <Link
            key={k}
            href={k === "actifs" ? "/contrats" : `/contrats?filtre=${k}`}
            aria-current={k === filter ? "page" : undefined}
            className={cx("flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold", k === filter ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {l}
            {n != null && n > 0 && <span className={cx("rounded-full px-1.5 text-xs", k === filter ? "bg-white/20" : "bg-amber-100 text-amber-900")}>{n}</span>}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState title="Aucun contrat ici" actions={[{ href: "/contrats/nouveau", label: "Créer un contrat d'entretien" }]}>
          Un contrat d&apos;entretien prévoit les visites (et la facture) de vos clients : l&apos;application vous rappelle quand planifier et quand facturer. Vos
          clients entretenus chaque année sont aussi retrouvés à la reprise de l&apos;historique.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/contrats/${c.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{c.clientName}</span>
                  <span className="block truncate text-sm text-slate-500">
                    {[c.title, c.siteCity, `${c.equipmentCount} appareil${c.equipmentCount > 1 ? "s" : ""}`].filter(Boolean).join(", ")}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {c.status === "termine" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">Terminé</span>}
                    {c.visitDue && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">Visite à planifier ({formatIsoDate(c.nextVisitOn, "medium")})</span>}
                    {c.plannedVisitId && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">Visite planifiée</span>}
                    {c.invoiceDue && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-900">Facture à préparer</span>}
                    {c.status === "actif" && !c.visitDue && !c.plannedVisitId && c.nextVisitOn && <span className="text-xs text-slate-500">Prochaine visite : {formatIsoDate(c.nextVisitOn, "medium")}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm">
                  {c.billing === "periodique" ? (
                    <>
                      <span className="block font-bold tabular-nums">{euros(c.priceCents)} HT</span>
                      <span className="text-xs text-slate-500">par {PERIOD[c.billEveryMonths] ?? `${c.billEveryMonths} mois`}</span>
                    </>
                  ) : (
                    <span className="text-xs text-slate-500">non facturé</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Fab href="/contrats/nouveau" label="Contrat" />
    </>
  );
}
