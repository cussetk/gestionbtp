import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { adminCan } from "@/lib/admin-roles";
import { saasDashboard, orgsHealth } from "@/server/admin-metrics";
import { adminStats, listOrganizations } from "@/server/admin";
import { stripeConfigured } from "@/server/billing";
import { eurosShort } from "@/lib/billing";
import { planByKey } from "@/lib/offer";
import { monthLong, monthShort } from "@/lib/hr";
import { formatDate, formatIsoDate, localDate } from "@/lib/dates";
import { HEALTH_LABEL } from "@/lib/health";
import { BarSeriesChart } from "@/components/charts/bar-series-chart";
import { HealthBadge, Kpi, Panel } from "@/components/admin/admin-ui";
import { Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Tableau de bord" };

const TZ = "America/Guadeloupe";

function pct(r: number | null): string {
  return r === null ? "—" : `${Math.round(r * 100)} %`;
}

function axisEuros(cents: number): string {
  const e = cents / 100;
  if (e >= 1000) return `${(e / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k€`;
  return `${Math.round(e)} €`;
}

export default async function AdminDashboard({ searchParams }: PageProps<"/admin">) {
  const sp = await searchParams;
  // Anciennes adresses de la liste des entreprises.
  if (sp.statut || sp.q) redirect(`/admin/entreprises?${new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])))}`);
  const session = await requireAdmin("entreprises");
  const finance = adminCan(session.admin.role, "abonnements");
  const today = localDate(TZ);
  const [d, health, stats] = await Promise.all([saasDashboard(today), orgsHealth(), adminStats({ userId: session.userId, isPlatformAdmin: true })]);
  const atRisk = [...health.values()].filter((h) => h.level === "a_risque" || h.level === "a_surveiller").sort((a, b) => (a.level === b.level ? 0 : a.level === "a_risque" ? -1 : 1));
  const counts = { actif: 0, a_surveiller: 0, a_risque: 0, nouveau: 0 };
  for (const h of health.values()) counts[h.level]++;
  const names = new Map((await listOrganizations({ userId: session.userId, isPlatformAdmin: true }, {})).map((o) => [o.id, o.name]));
  const lastSignups = d.signups.slice(-4).reduce((t, w) => t + w.count, 0);
  const prevSignups = d.signups.slice(-8, -4).reduce((t, w) => t + w.count, 0);

  return (
    <>
      <PageHeader title="Tableau de bord" subtitle={`ClimTerrain au ${formatIsoDate(today, "long")}`} />

      {sp.refuse && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">Votre rôle ne donne pas accès à cette page.</p>}

      {finance && !stripeConfigured() && (
        <Link href="/admin/abonnements" className="mb-4 flex items-center gap-3 rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-950 ring-1 ring-sky-200">
          <Icon name="wallet" className="size-5 shrink-0 text-sky-700" />
          <span className="flex-1">
            <b>Paiement en ligne pas encore branché.</b> Les clients peuvent toujours demander à s&apos;abonner, et vous pouvez enregistrer leurs abonnements à la main.
          </span>
          <Icon name="chevron" className="size-5 text-sky-700" />
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {finance ? (
          <>
            <Kpi testId="kpi-mrr" label="Revenu mensuel récurrent" value={eurosShort(d.mrr)} hint={`${eurosShort(d.arr)} sur un an, HT`} />
            <Kpi label="Clients payants" value={d.paying} hint={d.unpaid.length ? `${d.unpaid.length} en impayé` : "Aucun impayé"} tone={d.unpaid.length ? "bad" : undefined} />
          </>
        ) : (
          <>
            <Kpi label="Espaces actifs" value={stats.actives} hint={`${stats.utilisateurs} utilisateurs`} />
            <Kpi label="Clients payants" value={d.paying} />
          </>
        )}
        <Kpi label="Essais en cours" value={d.trials.length} hint={`${d.trials.filter((t) => t.daysLeft <= 3).length} finissent dans 3 jours`} />
        <Kpi label="À valider" value={d.pending} tone={d.pending ? "warn" : undefined} hint={d.pending ? <Link href="/admin/entreprises?statut=en_attente" className="font-medium text-brand-700">Voir les demandes</Link> : "Rien en attente"} />
        <Kpi label="Conversion des essais" value={pct(d.conversion.rate)} hint={`${d.conversion.converted} sur ${d.conversion.ended} essais finis en 90 jours`} />
        <Kpi
          label="Résiliations (30 jours)"
          value={pct(d.churn.rate)}
          tone={d.churn.count ? "bad" : undefined}
          hint={d.churn.count ? `${d.churn.count} client${d.churn.count > 1 ? "s" : ""}, ${eurosShort(d.churn.lostMrr)}/mois perdus` : "Aucune"}
        />
        <Kpi label="Inscriptions (4 semaines)" value={lastSignups} hint={`${prevSignups} les 4 semaines d'avant`} />
        {finance ? <Kpi label="Encaissé (30 jours)" value={eurosShort(d.cash30)} hint="Paiements Stripe et virements notés" /> : <Kpi label="Comptes à risque" value={counts.a_risque} tone={counts.a_risque ? "bad" : undefined} />}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {finance && (
          <Panel title="Revenu mensuel récurrent" action={<span className="text-xs text-slate-500">fin de chaque mois, HT</span>}>
            <BarSeriesChart
              testId="mrr-chart"
              label="Revenu mensuel récurrent par mois"
              points={d.mrrSeries.map((m) => ({ key: m.month, label: monthShort(m.month), long: monthLong(m.month), value: m.cents }))}
              format={eurosShort}
              axisFormat={axisEuros}
            />
          </Panel>
        )}
        {finance && (
          <Panel title="Encaissé par mois" action={<span className="text-xs text-slate-500">TTC reçu</span>}>
            <BarSeriesChart
              label="Encaissé par mois"
              points={d.cashSeries.map((m) => ({ key: m.month, label: monthShort(m.month), long: monthLong(m.month), value: m.cents }))}
              format={eurosShort}
              axisFormat={axisEuros}
              color="#1f8f4e"
            />
          </Panel>
        )}
        <Panel title="Inscriptions par semaine">
          <BarSeriesChart
            label="Inscriptions par semaine"
            points={d.signups.map((w) => ({ key: w.week, label: `${Number(w.week.slice(8))}/${Number(w.week.slice(5, 7))}`, long: `Semaine du ${formatIsoDate(w.week, "medium")}`, value: w.count }))}
            format={(v) => `${v} inscription${v > 1 ? "s" : ""}`}
            axisFormat={(v) => String(Math.round(v))}
            color="#6d5bd0"
            integer
          />
        </Panel>
        <Panel title="Santé des comptes" action={<Link href="/admin/entreprises?statut=active" className="text-sm font-medium text-brand-700">Toutes</Link>}>
          <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            {(["actif", "nouveau", "a_surveiller", "a_risque"] as const).map((k) =>
              counts[k] ? (
                <span
                  key={k}
                  className={cx("h-full border-r-2 border-white last:border-r-0", k === "actif" ? "bg-emerald-500" : k === "nouveau" ? "bg-sky-500" : k === "a_surveiller" ? "bg-amber-500" : "bg-red-500")}
                  style={{ width: `${(counts[k] / Math.max(1, health.size)) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {(["actif", "nouveau", "a_surveiller", "a_risque"] as const).map((k) => (
              <li key={k}>
                <Link href={`/admin/entreprises?statut=active&sante=${k}`} className="text-slate-600 hover:text-slate-900">
                  {HEALTH_LABEL[k]} <b className="tabular-nums text-slate-900">{counts[k]}</b>
                </Link>
              </li>
            ))}
          </ul>
          {atRisk.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun compte ne décroche.</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="at-risk">
              {atRisk.slice(0, 6).map((h) => (
                <li key={h.orgId}>
                  <Link href={`/admin/${h.orgId}`} className="flex items-start gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{names.get(h.orgId) ?? "Entreprise"}</span>
                      <span className="block truncate text-xs text-slate-500">{h.reasons.join(" · ")}</span>
                    </span>
                    <HealthBadge level={h.level} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title="Essais qui se terminent">
          {d.trials.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun essai en cours.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.trials.slice(0, 8).map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/${t.id}`} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{t.name}</span>
                      <span className="block text-xs text-slate-500">Jusqu&apos;au {formatIsoDate(t.endsOn, "medium")}</span>
                    </span>
                    {t.wantsToSubscribe && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-900">Veut s&apos;abonner</span>}
                    <span className={cx("w-20 text-right text-sm font-bold tabular-nums", t.daysLeft <= 3 ? "text-red-700" : "text-slate-700")}>
                      {t.daysLeft === 0 ? "Dernier jour" : `${t.daysLeft} j`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {finance ? (
          <Panel title="Impayés et formules">
            {d.unpaid.length > 0 && (
              <ul className="mb-3 divide-y divide-red-100 rounded-xl bg-red-50 px-3 ring-1 ring-red-200" data-testid="unpaid">
                {d.unpaid.map((u) => (
                  <li key={u.orgId}>
                    <Link href={`/admin/${u.orgId}`} className="flex items-center gap-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate font-medium text-red-900">{u.name}</span>
                      <span className="text-xs text-red-800">{u.since ? `depuis le ${formatDate(u.since)}` : ""}</span>
                      <span className="font-bold tabular-nums text-red-900">{eurosShort(u.mrr)}/mois</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {d.byPlan.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun abonnement payant pour l&apos;instant.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="pb-1 font-medium">Formule</th>
                    <th className="pb-1 text-right font-medium">Clients</th>
                    <th className="pb-1 text-right font-medium">Revenu mensuel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {d.byPlan.map((p) => (
                    <tr key={p.planKey}>
                      <td className="py-2 font-medium">{planByKey(p.planKey)?.name ?? p.planKey}</td>
                      <td className="py-2 text-right tabular-nums">{p.count}</td>
                      <td className="py-2 text-right font-bold tabular-nums">{eurosShort(p.mrr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        ) : null}
      </div>

      <Link href="/admin/demo" className="mt-4 flex items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200 active:bg-amber-100">
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-amber-950">Espace de démo</span>
          <span className="block text-sm text-amber-900/80">Entreprise fictive déjà remplie, pour vos présentations</span>
        </span>
        <Icon name="chevron" className="size-5 text-amber-700" />
      </Link>
    </>
  );
}
