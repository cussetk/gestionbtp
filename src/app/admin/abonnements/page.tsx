import type { Metadata } from "next";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { allSubscriptions, stripeConfigured } from "@/server/billing";
import { eurosShort, isLive } from "@/lib/billing";
import { planByKey } from "@/lib/offer";
import { formatDate } from "@/lib/dates";
import { Kpi, Panel, SubscriptionBadge } from "@/components/admin/admin-ui";
import { EmptyState, Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Abonnements" };

const FILTERS = [
  { key: "actifs", label: "En cours" },
  { key: "impayes", label: "Impayés" },
  { key: "termines", label: "Terminés" },
  { key: "tous", label: "Tous" },
] as const;

export default async function AdminSubscriptions({ searchParams }: PageProps<"/admin/abonnements">) {
  await requireAdmin("abonnements");
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.filtre)?.key ?? "actifs";
  const rows = await allSubscriptions();
  const live = rows.filter((r) => isLive(r.sub.status));
  const mrr = live.reduce((t, r) => t + r.sub.mrrCents, 0);
  const shown = rows.filter((r) =>
    filter === "actifs" ? isLive(r.sub.status) : filter === "impayes" ? r.sub.status === "past_due" || r.sub.status === "unpaid" : filter === "termines" ? !isLive(r.sub.status) : true,
  );
  const online = stripeConfigured();
  const stripeCount = live.filter((r) => r.sub.provider === "stripe").length;

  return (
    <>
      <PageHeader title="Abonnements" subtitle="Ce que paient vos clients, en ligne ou par virement" />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi label="Revenu mensuel" value={eurosShort(mrr)} hint="HT, abonnements en cours" />
        <Kpi label="Abonnements en cours" value={live.length} hint={`${stripeCount} en ligne, ${live.length - stripeCount} à la main`} />
        <Kpi label="Panier moyen" value={live.length ? eurosShort(Math.round(mrr / live.length)) : "—"} hint="par client et par mois" />
        <Kpi label="Impayés" value={rows.filter((r) => r.sub.status === "past_due" || r.sub.status === "unpaid").length} tone={rows.some((r) => r.sub.status === "past_due") ? "bad" : undefined} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <nav className="mb-3 flex gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={`/admin/abonnements?filtre=${f.key}`}
                className={cx("flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm font-bold", filter === f.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}
              >
                {f.label}
              </Link>
            ))}
          </nav>
          {shown.length === 0 ? (
            <EmptyState title="Aucun abonnement ici">Les abonnements apparaissent dès qu&apos;un client paie en ligne, ou quand vous en enregistrez un depuis la fiche d&apos;une entreprise.</EmptyState>
          ) : (
            <div className="overflow-x-auto glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Entreprise</th>
                    <th className="px-2 py-2.5 font-medium">Formule</th>
                    <th className="px-2 py-2.5 font-medium">État</th>
                    <th className="px-2 py-2.5 font-medium">Paiement</th>
                    <th className="px-2 py-2.5 font-medium">Échéance</th>
                    <th className="px-4 py-2.5 text-right font-medium">Mensuel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map(({ sub, orgName }) => (
                    <tr key={sub.orgId} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <Link href={`/admin/${sub.orgId}`} className="font-medium text-slate-900 hover:text-brand-700">
                          {orgName}
                        </Link>
                      </td>
                      <td className="px-2 py-2.5 text-slate-600">
                        {planByKey(sub.planKey)?.name ?? sub.planKey} · {sub.users} util. · {sub.cycle}
                      </td>
                      <td className="px-2 py-2.5">
                        <SubscriptionBadge status={sub.status} />
                        {sub.cancelAtPeriodEnd && <span className="ml-1 text-xs text-amber-700">résiliation demandée</span>}
                      </td>
                      <td className="px-2 py-2.5 text-slate-600">{sub.provider === "stripe" ? "En ligne" : "Virement"}</td>
                      <td className="px-2 py-2.5 text-slate-600">{sub.currentPeriodEnd ? formatDate(sub.currentPeriodEnd) : "—"}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">{isLive(sub.status) ? eurosShort(sub.mrrCents) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Panel title="Paiement en ligne">
          {online ? (
            <p className="flex items-start gap-2 text-sm text-emerald-900" data-testid="stripe-on">
              <Icon name="check" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              Stripe est branché : vos clients paient par carte depuis leur page Abonnement, et gèrent leur carte et leurs factures eux-mêmes.
            </p>
          ) : (
            <div className="space-y-2 text-sm text-slate-700" data-testid="stripe-off">
              <p>
                <b>Pas encore branché.</b> En attendant, les clients demandent à s&apos;abonner et vous enregistrez l&apos;abonnement depuis la fiche de l&apos;entreprise.
              </p>
              <p>Pour l&apos;activer :</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Ouvrez un compte Stripe (pays : France ; la Guadeloupe est acceptée).</li>
                <li>
                  Dans Vercel, ajoutez <code className="rounded bg-slate-100 px-1">STRIPE_SECRET_KEY</code> et <code className="rounded bg-slate-100 px-1">STRIPE_WEBHOOK_SECRET</code>.
                </li>
                <li>
                  Dans Stripe, créez un webhook vers <code className="break-all rounded bg-slate-100 px-1">/api/stripe</code>.
                </li>
              </ol>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
