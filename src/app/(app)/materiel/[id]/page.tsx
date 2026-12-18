import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can, ForbiddenError } from "@/lib/permissions";
import { assetExpenses, chantierTargets, getAsset, listBookings } from "@/server/assets";
import { listDocs } from "@/server/hr";
import { assetInsights } from "@/server/insights";
import { loadOr404 } from "@/lib/page-helpers";
import { ASSET_KINDS, ASSET_STATUS, assetAvailability, bookingDays, bookingEnd, docAlertCount, docChecklist, expectedDocs, expenseLabel, type AssetKind, type AssetStatus } from "@/lib/hr";
import { formatIsoDate, localDate } from "@/lib/dates";
import { centsToInput, euros } from "@/lib/catalog";
import { ButtonLink, Card, Icon, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { KpiTile, Tabs, type TabItem } from "@/components/tabs";
import { CostRevenueChart } from "@/components/charts/cost-revenue-chart";
import { DocChecklist } from "@/components/hr/doc-checklist";
import { AssetDelete, AssetForm, BookingButton, type BookingLite } from "@/components/assets/asset-forms";
import { bookingDeleteAction, bookingReturnAction } from "../actions";

export const metadata: Metadata = { title: "Matériel" };

export default async function AssetPage({ params, searchParams }: PageProps<"/materiel/[id]">) {
  const session = await requireActiveSession();
  if (!can(session, "materiel.gerer") && !can(session, "planning.tous")) throw new ForbiddenError("materiel.gerer");
  const edit = can(session, "materiel.gerer");
  const ctx = toCtx(session);
  const { id } = await params;
  const sp = await searchParams;
  const asset = await loadOr404(id, () => getAsset(ctx, id));
  const [bookings, docs, targets] = await Promise.all([listBookings(ctx, { assetId: id }), edit ? listDocs(ctx, { scope: "materiel", assetId: id }) : [], edit ? chantierTargets(ctx) : []]);
  const insights = edit ? await assetInsights(ctx, id) : null;
  const today = localDate(session.orgTimezone);
  const rows = docChecklist(expectedDocs({ scope: "materiel", kind: asset.kind }), docs, today);
  const docTodo = docAlertCount(rows);
  const lite: BookingLite[] = bookings.map((b) => ({ id: b.id, startOn: b.startOn, endOn: b.endOn, returnedOn: b.returnedOn, where: b.where }));
  const av = assetAvailability(bookings, today);
  const upcoming = bookings.filter((b) => bookingEnd(b) >= today);
  const past = bookings.filter((b) => bookingEnd(b) < today).reverse();
  const conflictIds = new Set<string>();
  for (const a of upcoming) for (const b of upcoming) if (a.id !== b.id && a.startOn <= bookingEnd(b) && b.startOn <= bookingEnd(a)) conflictIds.add(a.id);

  const base = `/materiel/${id}`;
  const tabs: TabItem[] = [{ key: "apercu", label: "Vue d'ensemble" }, { key: "dispo", label: "Mises à disposition", badge: conflictIds.size || null, tone: "danger" }];
  if (edit) tabs.push({ key: "depenses", label: "Dépenses" }, { key: "documents", label: "Documents", badge: docTodo, tone: "warn" }, { key: "fiche", label: "Fiche" });
  const wanted = Array.isArray(sp.onglet) ? sp.onglet[0] : sp.onglet;
  const tab = tabs.some((t) => t.key === wanted) ? wanted! : "apercu";
  const bookingProps = { assets: [{ id, name: asset.name }], assetId: id, bookingsByAsset: { [id]: lite }, targets, today };

  return (
    <div className="lg:max-w-5xl">
      <div className="mb-4 flex items-start gap-3 lg:mb-5">
        <Link href="/materiel" aria-label="Retour" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-200/60">
          <Icon name="back" className="size-6" />
        </Link>
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-slate-800 text-white" aria-hidden>
          <Icon name={asset.kind === "vehicule" ? "truck" : "tool"} className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold leading-tight break-words lg:text-[26px]">{asset.name}</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {ASSET_KINDS[asset.kind as AssetKind] ?? asset.kind}
            {asset.identifier ? ` · ${asset.identifier}` : ""}
            {asset.status !== "actif" ? ` · ${ASSET_STATUS[asset.status as AssetStatus]}` : ""}
          </p>
          <p className={cx("mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold ring-1", av.state === "libre" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-brand-50 text-brand-800 ring-brand-100")} data-testid="asset-availability">
            <span className={cx("size-2 rounded-full", av.state === "libre" ? "bg-emerald-500" : "bg-brand-600")} aria-hidden />
            {av.state === "libre" ? "Au dépôt, libre" : `Sur ${av.where} jusqu'au ${formatIsoDate(av.until!, "medium")}`}
            {av.nextStart && <span className="font-medium text-slate-600"> · ensuite le {formatIsoDate(av.nextStart, "medium")}</span>}
          </p>
        </div>
        {edit && asset.status !== "sorti" && (
          <span className="hidden sm:block">
            <BookingButton label="Mettre à disposition" {...bookingProps} testId="booking-open" />
          </span>
        )}
      </div>
      <Tabs base={base} current={tab} items={tabs} />

      {tab === "apercu" && insights && (
        <div className="space-y-5" data-testid="asset-overview">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile label="Dépenses sur 12 mois" value={euros(insights.totals.costCents)} sub="Carburant, entretien, réparations…" />
            <KpiTile label="Jours sur chantier" value={`${insights.totals.days} j`} sub="Sur 12 mois" />
            <KpiTile label="Imputé aux chantiers" value={euros(insights.totals.revenueCents)} sub={asset.dailyCostCents != null ? `${insights.totals.days} j × ${euros(asset.dailyCostCents)}` : "Coût par jour non réglé"} />
            <KpiTile
              label="Coût réel d'une journée"
              value={insights.realDailyCents == null ? "—" : euros(insights.realDailyCents)}
              sub={asset.dailyCostCents != null ? `Réglé à ${euros(asset.dailyCostCents)} / jour` : "Dépenses ÷ jours sur chantier"}
              tone={insights.realDailyCents == null || asset.dailyCostCents == null ? undefined : insights.realDailyCents <= asset.dailyCostCents ? "pos" : "neg"}
            />
          </div>
          {insights.realDailyCents != null && asset.dailyCostCents != null && insights.realDailyCents > asset.dailyCostCents && (
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
              Une journée lui coûte {euros(insights.realDailyCents)} alors que les chantiers paient {euros(asset.dailyCostCents)} : relevez son coût d&apos;usage, ou utilisez-le plus.
            </p>
          )}
          <Card>
            <h2 className="font-bold">Dépenses et valeur imputée aux chantiers, mois par mois</h2>
            <CostRevenueChart points={insights.months.map((m) => ({ ...m, note: `${m.days} jour${m.days > 1 ? "s" : ""} sur chantier` }))} label="Dépenses et valeur imputée sur 12 mois" costLabel="Dépenses" revenueLabel="Imputé aux chantiers" />
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 font-bold">Où part l&apos;argent (12 mois)</h2>
              {insights.byKind.length === 0 ? (
                <p className="text-sm text-slate-500">Aucune dépense affectée. Depuis une facture d&apos;achat ou un ticket, choisissez « Affecter à : {asset.name} ».</p>
              ) : (
                <ul className="space-y-2.5">
                  {insights.byKind.map((k) => (
                    <li key={k.kind}>
                      <div className="flex justify-between text-sm">
                        <span>{expenseLabel(k.kind)}</span>
                        <span className="font-bold tabular-nums">{euros(k.cents)}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-[#c07a3f]" style={{ width: `${(k.cents / insights.byKind[0].cents) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <h2 className="mb-3 font-bold">Depuis l&apos;achat</h2>
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-sm text-slate-500">Prix d&apos;achat</dt>
                  <dd className="text-xl font-bold tabular-nums">{asset.purchaseCents != null ? euros(asset.purchaseCents) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-sm text-slate-500">Dépenses</dt>
                  <dd className="text-xl font-bold tabular-nums">{euros(insights.lifetime.expensesCents)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-slate-500">Jours sur chantier</dt>
                  <dd className="text-xl font-bold tabular-nums">{insights.lifetime.days} j</dd>
                </div>
                <div>
                  <dt className="text-sm text-slate-500">Coût total</dt>
                  <dd className="text-xl font-bold tabular-nums">{euros(insights.lifetime.expensesCents + insights.lifetime.purchaseCents)}</dd>
                </div>
              </dl>
            </Card>
          </div>
        </div>
      )}

      {(tab === "dispo" || (tab === "apercu" && !insights)) && (
        <div className="space-y-5" data-testid="asset-bookings">
          {edit && asset.status !== "sorti" && <BookingButton label="Mettre à disposition" {...bookingProps} />}
          <section>
            <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">En cours et à venir</h2>
            {upcoming.length === 0 ? (
              <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">Rien de prévu : il est au dépôt.</p>
            ) : (
              <ul className="space-y-2">
                {upcoming.map((b) => {
                  const running = b.startOn <= today;
                  return (
                    <li key={b.id} className={cx("glass rounded-2xl bg-white p-4 ring-1", conflictIds.has(b.id) ? "ring-2 ring-red-300" : "ring-slate-200")}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold">{b.where}</span>
                        {running && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-800 ring-1 ring-brand-100">Sur place</span>}
                        {conflictIds.has(b.id) && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-800 ring-1 ring-red-200">Conflit de dates</span>}
                        <span className="ml-auto text-sm tabular-nums text-slate-500">{bookingDays(b)} j</span>
                      </div>
                      <p className="mt-0.5 text-sm text-slate-600">
                        Du {formatIsoDate(b.startOn, "medium")} au {formatIsoDate(b.endOn, "medium")}
                        {b.notes ? ` · ${b.notes}` : ""}
                      </p>
                      {edit && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <BookingButton
                            label="Modifier ou prolonger"
                            variant="secondary"
                            {...bookingProps}
                            initial={{ id: b.id, documentId: b.documentId, label: b.label, startOn: b.startOn, endOn: b.endOn, notes: b.notes }}
                          />
                          {running && (
                            <form action={bookingReturnAction} className="flex items-center gap-2">
                              <input type="hidden" name="id" value={b.id} />
                              <input type="hidden" name="on" value={today} />
                              <SubmitButton variant="ghost" className="min-h-10 px-3 text-sm" pendingLabel="…">
                                Rentré au dépôt aujourd&apos;hui
                              </SubmitButton>
                            </form>
                          )}
                          {b.documentId && (
                            <Link href={`/chantiers/${b.documentId}`} className="min-h-10 px-3 text-sm font-bold leading-10 text-brand-700">
                              Voir le chantier
                            </Link>
                          )}
                          <form action={bookingDeleteAction} className="ml-auto">
                            <input type="hidden" name="id" value={b.id} />
                            <SubmitButton variant="ghost" className="min-h-10 px-3 text-sm text-slate-500" pendingLabel="…" confirm="Supprimer cette mise à disposition ?">
                              Supprimer
                            </SubmitButton>
                          </form>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section>
              <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">Historique</h2>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white text-sm ring-1 ring-slate-200">
                {past.slice(0, 30).map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                    <span className="font-medium">{b.where}</span>
                    <span className="text-slate-500">
                      {formatIsoDate(b.startOn, "medium")} → {formatIsoDate(bookingEnd(b), "medium")}
                    </span>
                    <span className="ml-auto tabular-nums text-slate-500">{bookingDays(b)} j</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {tab === "depenses" && <Expenses assetId={id} name={asset.name} />}

      {tab === "documents" && <DocChecklist rows={rows} owner={{ scope: "materiel", assetId: id }} kind="materiel" today={today} canEdit canMarkNa />}

      {tab === "fiche" && (
        <div className="max-w-3xl">
          <AssetForm
            mode="update"
            initial={{
              id: asset.id,
              name: asset.name,
              kind: asset.kind,
              identifier: asset.identifier,
              brand: asset.brand,
              acquiredOn: asset.acquiredOn,
              purchase: centsToInput(asset.purchaseCents),
              dailyCost: centsToInput(asset.dailyCostCents),
              status: asset.status,
              notes: asset.notes,
            }}
          />
          <AssetDelete id={asset.id} />
        </div>
      )}
    </div>
  );
}

async function Expenses({ assetId, name }: { assetId: string; name: string }) {
  const session = await requireActiveSession();
  const list = await assetExpenses(toCtx(session), assetId);
  return (
    <div className="space-y-4" data-testid="asset-expenses">
      {can(session, "achats.gerer") && (
        <ButtonLink href={`/factures-achat/nouvelle?depuis=tresorerie&materiel=${assetId}`} variant="primary">
          <Icon name="plus" /> Dépense pour {name}
        </ButtonLink>
      )}
      {list.length === 0 ? (
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">
          Aucune dépense affectée. Ajoutez un plein, une révision, une réparation : elles apparaîtront ici et dans sa rentabilité.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
          {list.map((x) => (
            <li key={x.id}>
              <Link href={`/factures-achat/${x.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{expenseLabel(x.expenseKind)}</span>
                  <span className="block truncate text-sm text-slate-500">
                    {x.supplierName} · {formatIsoDate(x.invoiceDate, "medium")}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block font-bold tabular-nums">{euros(x.totalHtCents)} HT</span>
                  <span className="block text-xs tabular-nums text-slate-500">{euros(x.totalTtcCents)} TTC</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
