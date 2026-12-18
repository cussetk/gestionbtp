import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can, ForbiddenError } from "@/lib/permissions";
import { chantierTargets, listAssets, listBookings } from "@/server/assets";
import { complianceAlerts } from "@/server/hr";
import { ASSET_KINDS, type AssetKind } from "@/lib/hr";
import { formatIsoDate } from "@/lib/dates";
import { euros } from "@/lib/catalog";
import { EmptyState, Fab, Icon, PageHeader, buttonStyles, cx } from "@/components/ui";
import { BookingButton, type BookingLite } from "@/components/assets/asset-forms";

export const metadata: Metadata = { title: "Matériel" };

export default async function AssetsPage() {
  const session = await requireActiveSession();
  if (!can(session, "materiel.gerer") && !can(session, "planning.tous")) throw new ForbiddenError("materiel.gerer");
  const ctx = toCtx(session);
  const edit = can(session, "materiel.gerer");
  const { assets, today } = await listAssets(ctx);
  const [alerts, bookings, targets] = await Promise.all([edit ? complianceAlerts(ctx) : [], edit ? listBookings(ctx, { from: today }) : [], edit ? chantierTargets(ctx) : []]);
  const byAsset: Record<string, BookingLite[]> = {};
  for (const b of bookings) (byAsset[b.assetId] ??= []).push({ id: b.id, startOn: b.startOn, endOn: b.endOn, returnedOn: b.returnedOn, where: b.where });

  return (
    <div className="lg:max-w-5xl">
      <PageHeader
        title="Matériel"
        subtitle="Où est chaque matériel, jusqu'à quand, et ce qu'il coûte"
        primary={edit ? { href: "/materiel/nouveau", label: "Ajouter du matériel" } : undefined}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        <Link href="/planning?vue=ressources" className={cx(buttonStyles.secondary, "px-4")}>
          <Icon name="timeline" /> Planning des ressources
        </Link>
        {edit && assets.length > 0 && (
          <BookingButton label="Mettre à disposition" variant="secondary" assets={assets.map((a) => ({ id: a.id, name: a.name }))} bookingsByAsset={byAsset} targets={targets} today={today} testId="booking-open" />
        )}
      </div>
      {assets.length === 0 ? (
        <EmptyState title="Aucun matériel enregistré" actions={[edit && { href: "/materiel/nouveau", label: "Ajouter du matériel" }]}>
          Groupe électrogène, véhicules, nacelle, station de récupération… Mettez-les à disposition des chantiers, affectez-leur les dépenses (carburant, entretien) et voyez ce qu&apos;ils coûtent.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="asset-list">
          {assets.map((a) => {
            const av = a.availability;
            const docs = alerts.filter((x) => x.href.startsWith(`/materiel/${a.id}?`));
            return (
              <li key={a.id}>
                <Link href={`/materiel/${a.id}`} className="glass flex h-full flex-col rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 hover:ring-brand-300">
                  <div className="flex items-start gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700">
                      <Icon name={a.kind === "vehicule" ? "truck" : "tool"} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{a.name}</span>
                      <span className="block truncate text-sm text-slate-500">
                        {ASSET_KINDS[a.kind as AssetKind] ?? a.kind}
                        {a.identifier ? ` · ${a.identifier}` : ""}
                      </span>
                    </span>
                  </div>
                  <div className="mt-3 flex-1 space-y-1 text-sm">
                    {a.status === "en_panne" ? (
                      <p className="flex items-center gap-1.5 font-bold text-red-700">
                        <span className="size-2 rounded-full bg-red-500" aria-hidden /> En panne
                      </p>
                    ) : av.state === "libre" ? (
                      <p className="flex items-center gap-1.5 font-bold text-emerald-700">
                        <span className="size-2 rounded-full bg-emerald-500" aria-hidden /> Au dépôt, libre
                      </p>
                    ) : (
                      <p className="flex items-center gap-1.5 font-bold text-brand-800">
                        <span className="size-2 rounded-full bg-brand-600" aria-hidden /> Sur {av.where} jusqu&apos;au {formatIsoDate(av.until!, "medium")}
                      </p>
                    )}
                    {av.nextStart && (
                      <p className="text-slate-600">
                        Ensuite : {av.nextWhere}, le {formatIsoDate(av.nextStart, "medium")}
                      </p>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                    {a.dailyCostCents != null && <span>{euros(a.dailyCostCents)} / jour</span>}
                    {a.spend12Cents > 0 && <span>· {euros(a.spend12Cents)} de dépenses sur 12 mois</span>}
                    {docs.length > 0 && (
                      <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-900 ring-1 ring-amber-200">
                        <Icon name="alert" className="size-3" /> {docs.length}
                      </span>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {edit && <Fab href="/materiel/nouveau" label="Matériel" />}
    </div>
  );
}
