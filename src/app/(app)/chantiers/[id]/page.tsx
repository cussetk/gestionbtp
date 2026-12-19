import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { euros, unitShort } from "@/lib/catalog";
import { formatDate, formatIsoDate, localDate } from "@/lib/dates";
import { DOC_LABELS, formatQuantity, type DocKind } from "@/lib/documents";
import { formatHours, formatRate, jobCostKindLabel, marginTone } from "@/lib/jobs";
import { interventionTypeLabel } from "@/lib/fluids";
import { getJob } from "@/server/jobs";
import { teamOptions } from "@/server/members";
import { Card, Icon, PageHeader, SectionTitle, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { AddJobCostButton } from "@/components/jobs/job-forms";
import { MarginBadge } from "@/components/jobs/margin";
import { deleteJobCostAction } from "../actions";

export async function generateMetadata({ params }: PageProps<"/chantiers/[id]">): Promise<Metadata> {
  const session = await requirePermission("chantiers.rentabilite");
  const { id } = await params;
  const j = await loadOr404(id, () => getJob(toCtx(session), id));
  return { title: `Chantier ${j.clientName}` };
}

const BAR = [
  { key: "purchasesCents", label: "Achats", cls: "bg-sky-500" },
  { key: "stockCents", label: "Stock", cls: "bg-violet-500" },
  { key: "labourCents", label: "Main-d'œuvre", cls: "bg-amber-500" },
  { key: "manualCents", label: "Autres coûts", cls: "bg-slate-500" },
  { key: "equipmentCents", label: "Matériel de l'entreprise", cls: "bg-teal-600" },
] as const;

export default async function JobPage({ params }: PageProps<"/chantiers/[id]">) {
  const session = await requirePermission("chantiers.rentabilite");
  const ctx = toCtx(session);
  const { id } = await params;
  const j = await loadOr404(id, () => getJob(ctx, id));
  const team = await teamOptions(session.orgId);
  const r = j.result;
  const a = j.anchor;
  const tz = session.orgTimezone;
  const scale = Math.max(r.soldHtCents, r.costs.totalCents, 1);
  const docLabel = `${DOC_LABELS[a.type as DocKind].title} ${a.number ?? ""}`;

  return (
    <>
      <PageHeader
        back="/chantiers"
        title={j.clientName}
        subtitle={
          <>
            <Link href={`/documents/${a.id}`} className="font-medium text-brand-700 hover:underline">
              {docLabel}
            </Link>
            {a.subject ? `, ${a.subject}` : ""}
            {a.issueDate ? `, ${formatIsoDate(a.issueDate, "medium")}` : ""}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <p className="text-sm text-slate-500">Vendu HT</p>
          <p className="text-2xl font-bold tabular-nums">{euros(r.soldHtCents)}</p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Coûts réels</p>
          <p className="text-2xl font-bold tabular-nums">{euros(r.costs.totalCents)}</p>
        </Card>
        <Card className={cx(r.marginCents < 0 ? "bg-red-50 ring-red-200" : "bg-emerald-50 ring-emerald-200")}>
          <p className="text-sm text-slate-600">Marge réelle</p>
          <p className={cx("text-2xl font-bold tabular-nums", r.marginCents < 0 && "text-red-800")}>{euros(r.marginCents)}</p>
          <p className="text-xs text-slate-600">
            {formatRate(r.marginRateX1000)}, prévue {formatRate(r.plannedMarginRateX1000)}
          </p>
        </Card>
        <Card>
          <p className="text-sm text-slate-500">Facturé HT</p>
          <p className="text-2xl font-bold tabular-nums">{euros(r.invoicedHtCents)}</p>
          <p className="text-xs text-slate-500">
            {r.toInvoiceHtCents > 0 ? `reste ${euros(r.toInvoiceHtCents)} à facturer` : "tout est facturé"}, encaissé {euros(r.paidTtcCents)} TTC
          </p>
        </Card>
      </div>

      <Card className="mb-4">
        <div className="space-y-2" aria-hidden>
          <div className="flex items-center gap-3">
            <span className="w-16 shrink-0 text-xs text-slate-500">Vendu</span>
            <span className="flex h-4 flex-1">
              <span className="h-4 rounded bg-brand-600" style={{ width: `${(r.soldHtCents / scale) * 100}%` }} />
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="w-16 shrink-0 text-xs text-slate-500">Coûts</span>
            <span className="flex h-4 flex-1 overflow-hidden rounded">
              {BAR.map((b) => (
                <span key={b.key} className={b.cls} style={{ width: `${(r.costs[b.key] / scale) * 100}%` }} />
              ))}
            </span>
          </div>
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {BAR.map((b) => (
            <li key={b.key} className="flex items-center gap-1.5">
              <span className={cx("size-2.5 rounded-full", b.cls)} aria-hidden />
              {b.label} <span className="font-bold tabular-nums">{euros(r.costs[b.key])}</span>
            </li>
          ))}
        </ul>
        <MarginBadge cents={r.marginCents} x1000={r.marginRateX1000} tone={marginTone(r.marginRateX1000)} className="mt-3" />
      </Card>

      {(r.unpricedMinutes > 0 || r.unpricedStock > 0) && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          {r.unpricedMinutes > 0 && (
            <>
              {formatHours(r.unpricedMinutes)} d&apos;intervention ne sont pas chiffrées (pas de coût horaire).{" "}
              <Link href="/chantiers?vue=couts" className="font-bold underline">
                Régler les coûts horaires
              </Link>
              .{" "}
            </>
          )}
          {r.unpricedStock > 0 && `${r.unpricedStock} sortie${r.unpricedStock > 1 ? "s" : ""} de stock sans prix d'achat connu.`}
        </p>
      )}

      <div className="grid gap-x-8 lg:grid-cols-2 lg:items-start">
        <section>
          <SectionTitle>Main-d&apos;œuvre des interventions</SectionTitle>
          {j.labour.length === 0 ? (
            <Card className="text-sm text-slate-500">Aucune intervention terminée rattachée à ce chantier.</Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {j.labour.map((l) => (
                <li key={l.id}>
                  <Link href={`/interventions/${l.id}`} className="block px-4 py-3 hover:bg-slate-50">
                    <span className="block font-medium">
                      {l.number} : {interventionTypeLabel(l.type)}, {l.title}
                    </span>
                    <span className="block text-sm text-slate-500">
                      {l.finishedAt ? formatDate(l.finishedAt, tz) : ""}, {formatHours(l.minutes)}
                    </span>
                    {l.technicians.map((t) => (
                      <span key={t.userId} className="flex justify-between text-sm">
                        <span>
                          {t.name}
                          {t.hourlyCents != null ? `, ${euros(t.hourlyCents)}/h` : ""}
                        </span>
                        <span className={cx("tabular-nums", t.costCents == null && "font-bold text-amber-700")}>{t.costCents == null ? "non chiffré" : euros(t.costCents)}</span>
                      </span>
                    ))}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle action={<AddJobCostButton documentId={a.id} team={team} today={localDate(tz)} />}>Coûts saisis</SectionTitle>
          {j.manual.length === 0 ? (
            <Card className="text-sm text-slate-500">Heures hors intervention, déplacement, location, sous-traitance sans facture…</Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {j.manual.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{m.label}</span>
                    <span className="block text-sm text-slate-500">
                      {jobCostKindLabel(m.kind)}, {formatIsoDate(m.on, "medium")}, {m.kind === "main_oeuvre" ? `${formatQuantity(m.quantityX1000)} h × ${euros(m.unitCostCents)}` : `${formatQuantity(m.quantityX1000)} × ${euros(m.unitCostCents)}`}
                    </span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">{euros(m.totalCents)}</span>
                  <form action={deleteJobCostAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <SubmitButton variant="ghost" className="min-h-10 px-2 text-red-700" pendingLabel="…" confirm="Supprimer ce coût ?">
                      <span aria-hidden>✕</span>
                      <span className="sr-only">Supprimer {m.label}</span>
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle action={<Link href="/materiel" className="text-sm font-bold text-brand-700">Matériel</Link>}>Matériel de l&apos;entreprise sur place</SectionTitle>
          {j.equipment.length === 0 ? (
            <Card className="text-sm text-slate-500">Groupe électrogène, nacelle, véhicule… mis à disposition de ce chantier : leur coût par jour s&apos;ajoute ici.</Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200" data-testid="job-equipment">
              {j.equipment.map((x) => (
                <li key={x.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{x.assetName}</span>
                    <span className="block text-sm text-slate-500">
                      {formatIsoDate(x.startOn, "medium")} → {formatIsoDate(x.returnedOn ?? x.endOn, "medium")}, {x.days} j{x.dailyCostCents != null ? ` × ${euros(x.dailyCostCents)}` : " (coût par jour non réglé)"}
                    </span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">{x.costCents == null ? "—" : euros(x.costCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle>Factures d&apos;achat</SectionTitle>
          {j.purchases.length === 0 ? (
            <Card className="text-sm text-slate-500">
              Aucune facture d&apos;achat rattachée.{" "}
              <Link href={`/factures-achat/nouvelle?chantier=${a.id}`} className="font-bold text-brand-700">
                Saisir une facture
              </Link>
            </Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {j.purchases.map((p) => (
                <li key={p.id}>
                  <Link href={`/factures-achat/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {p.supplierName}, n° {p.supplierNumber}
                      </span>
                      <span className="block text-sm text-slate-500">
                        {formatIsoDate(p.invoiceDate, "medium")}
                        {p.memberName ? `, ${p.memberName}` : ""}
                        {p.stockedCents > 0 ? `, dont ${euros(p.stockedCents)} passés par le stock (comptés à la sortie)` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right font-bold tabular-nums">
                      {euros(Math.max(0, p.totalHtCents - p.stockedCents))}
                      {p.stockedCents > 0 && <span className="block text-xs font-normal text-slate-500 line-through">{euros(p.totalHtCents)}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle>Matériel sorti du stock</SectionTitle>
          {j.stock.length === 0 ? (
            <Card className="text-sm text-slate-500">Aucune sortie de stock pour ce chantier.</Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {j.stock.map((s, i) => (
                <li key={i} className="flex items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{s.itemName}</span>
                    <span className="block text-sm text-slate-500">
                      {formatQuantity(-s.quantityX1000)} {unitShort(s.unit)}
                      {s.unitCostCents != null ? ` × ${euros(s.unitCostCents)}` : ""}, {formatDate(s.at, tz)}
                    </span>
                  </span>
                  <span className={cx("shrink-0 font-bold tabular-nums", s.costCents == null && "text-amber-700")}>{s.costCents == null ? "prix inconnu" : euros(s.costCents)}</span>
                </li>
              ))}
            </ul>
          )}

          {(j.invoices.length > 0 || j.credits.length > 0) && (
            <>
              <SectionTitle>Facturation</SectionTitle>
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
                {[...j.invoices, ...j.credits].map((d) => (
                  <li key={d.id}>
                    <Link href={`/documents/${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                      <Icon name="receipt" className="size-5 text-slate-400" />
                      <span className="min-w-0 flex-1">
                        {DOC_LABELS[d.type as DocKind].title} {d.number}
                        <span className="block text-sm text-slate-500">{d.issueDate ? formatIsoDate(d.issueDate, "medium") : ""}</span>
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        {d.type === "avoir" ? "−" : ""}
                        {euros(d.totalHtCents)} HT
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </>
  );
}
