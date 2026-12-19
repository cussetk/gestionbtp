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
import { HealthBadge, Panel } from "@/components/admin/admin-ui";
import { ActionItem, Icon, PageHeader, Panel as Block, StatRibbon, cx, type IconName, type Tone } from "@/components/ui";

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

  // À traiter : du plus urgent au moins urgent, chaque ligne finit par un verbe.
  const todos: { rank: number; href: string; icon: IconName; tone: Tone; title: string; sub?: string; verb: string }[] = [];
  if (finance) for (const u of d.unpaid) todos.push({ rank: 0, href: `/admin/${u.orgId}`, icon: "wallet", tone: "late", title: `Impayé · ${u.name}`, sub: `${eurosShort(u.mrr)}/mois${u.since ? ` · depuis le ${formatDate(u.since)}` : ""}`, verb: "Relancer" });
  if (d.pending) todos.push({ rank: 1, href: "/admin/entreprises?statut=en_attente", icon: "building", tone: "warn", title: `${d.pending} demande${d.pending > 1 ? "s" : ""} d'essai à valider`, sub: "Comptes en attente d'activation", verb: "Valider" });
  for (const t of d.trials) {
    if (t.wantsToSubscribe) todos.push({ rank: 2, href: `/admin/${t.id}`, icon: "check", tone: "ok", title: `${t.name} veut s'abonner`, sub: `Essai jusqu'au ${formatIsoDate(t.endsOn, "medium")}`, verb: "Activer" });
    else if (t.daysLeft <= 3) todos.push({ rank: 3, href: `/admin/${t.id}`, icon: "clock", tone: "warn", title: `Essai de ${t.name} : ${t.daysLeft === 0 ? "dernier jour" : `fin dans ${t.daysLeft} j`}`, sub: `Jusqu'au ${formatIsoDate(t.endsOn, "medium")}`, verb: "Appeler" });
  }
  for (const h of atRisk) todos.push({ rank: h.level === "a_risque" ? 4 : 6, href: `/admin/${h.orgId}`, icon: "alert", tone: h.level === "a_risque" ? "late" : "warn", title: `${names.get(h.orgId) ?? "Entreprise"} ${h.level === "a_risque" ? "décroche" : "à surveiller"}`, sub: h.reasons.join(" · "), verb: "Appeler" });
  if (finance && !stripeConfigured()) todos.push({ rank: 9, href: "/admin/abonnements", icon: "wallet", tone: "info", title: "Paiement en ligne pas encore branché", sub: "Les abonnements se notent à la main en attendant", verb: "Brancher" });
  todos.sort((a, b) => a.rank - b.rank);

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        subtitle={`ClimTerrain au ${formatIsoDate(today, "long")}`}
        action={
          <Link href="/admin/demo" className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-amber-50 px-3 text-sm font-bold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100">
            <Icon name="eye" className="size-4" /> <span className="hidden sm:inline">Espace de démo</span>
          </Link>
        }
      />

      {sp.refuse && <p className="mb-4 rounded-xl px-4 py-3 text-sm tone-warn">Votre rôle ne donne pas accès à cette page.</p>}

      <div className="grid items-start gap-3 md:gap-4 xl:grid-cols-[minmax(0,1fr)_24rem] 2xl:grid-cols-[minmax(0,1fr)_28rem] min-[2200px]:grid-cols-[minmax(0,1fr)_32rem]">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1">
          <StatRibbon
            items={[
              ...(finance
                ? [
                    { testId: "kpi-mrr", label: "Revenu mensuel récurrent", value: eurosShort(d.mrr), sub: `${eurosShort(d.arr)} sur un an, HT` },
                    { label: "Clients payants", value: d.paying, sub: d.unpaid.length ? <b className="text-late">{d.unpaid.length} en impayé</b> : <span className="text-ok">Aucun impayé</span> },
                  ]
                : [
                    { label: "Espaces actifs", value: stats.actives, sub: `${stats.utilisateurs} utilisateurs` },
                    { label: "Clients payants", value: d.paying },
                  ]),
              { label: "Essais en cours", value: d.trials.length, sub: `${d.trials.filter((t) => t.daysLeft <= 3).length} finissent dans 3 jours` },
              { label: "À valider", value: d.pending, tone: d.pending ? ("warn" as const) : undefined, href: d.pending ? "/admin/entreprises?statut=en_attente" : undefined, sub: d.pending ? "Voir les demandes" : "Rien en attente" },
              { label: "Conversion des essais", value: pct(d.conversion.rate), sub: `${d.conversion.converted} sur ${d.conversion.ended} en 90 jours` },
              { label: "Résiliations (30 j)", value: pct(d.churn.rate), tone: d.churn.count ? ("late" as const) : undefined, sub: d.churn.count ? `${d.churn.count} client${d.churn.count > 1 ? "s" : ""}, ${eurosShort(d.churn.lostMrr)}/mois perdus` : "Aucune" },
              { label: "Inscriptions (4 sem.)", value: lastSignups, sub: `${prevSignups} les 4 semaines d'avant` },
              finance
                ? { label: "Encaissé (30 j)", value: eurosShort(d.cash30), sub: "Stripe et virements notés" }
                : { label: "Comptes à risque", value: counts.a_risque, tone: counts.a_risque ? ("late" as const) : undefined },
            ]}
          />
        </div>

        <div className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:self-stretch">
          <Block title="À traiter" count={todos.length} hint={<span className="hidden sm:inline">du plus urgent au moins urgent</span>} className="h-full" flush>
            {todos.length === 0 ? (
              <p className="flex items-center gap-2 px-5 py-6 text-sm text-slate-600">
                <Icon name="check" className="size-5 text-ok" /> Rien d&apos;urgent : tous les comptes vont bien.
              </p>
            ) : (
              <ul className="divide-y divide-line px-2" data-testid="admin-todo">
                {todos.slice(0, 10).map((t) => (
                  <li key={t.title}>
                    <ActionItem {...t} />
                  </li>
                ))}
              </ul>
            )}
            {todos.length > 10 && <p className="px-5 pb-2 text-xs text-slate-500">et {todos.length - 10} autre{todos.length - 10 > 1 ? "s" : ""} dans les entreprises</p>}
          </Block>
        </div>

        <div className={cx("grid min-w-0 grid-cols-1 gap-3 md:gap-4 xl:col-start-1", finance ? "lg:grid-cols-2 2xl:grid-cols-3" : "lg:grid-cols-1")}>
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
                color="#00a888"
              />
            </Panel>
          )}
          <Panel title="Inscriptions par semaine">
            <BarSeriesChart
              label="Inscriptions par semaine"
              points={d.signups.map((w) => ({ key: w.week, label: `${Number(w.week.slice(8))}/${Number(w.week.slice(5, 7))}`, long: `Semaine du ${formatIsoDate(w.week, "medium")}`, value: w.count }))}
              format={(v) => `${v} inscription${v > 1 ? "s" : ""}`}
              axisFormat={(v) => String(Math.round(v))}
              color="#0a5d88"
              integer
            />
          </Panel>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:mt-4 md:grid-cols-2 md:gap-4 2xl:grid-cols-3">
        <Panel title="Santé des comptes" action={<Link href="/admin/entreprises?statut=active" className="text-sm font-bold text-brand-700">Toutes ›</Link>}>
          <div className="mb-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            {(["actif", "nouveau", "a_surveiller", "a_risque"] as const).map((k) =>
              counts[k] ? (
                <span
                  key={k}
                  className={cx("h-full border-r-2 border-white last:border-r-0", k === "actif" ? "bg-ok" : k === "nouveau" ? "bg-brand-600" : k === "a_surveiller" ? "bg-warn-fill" : "bg-late")}
                  style={{ width: `${(counts[k] / Math.max(1, health.size)) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <ul className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(["actif", "nouveau", "a_surveiller", "a_risque"] as const).map((k) => (
              <li key={k}>
                <Link href={`/admin/entreprises?statut=active&sante=${k}`} className="block rounded-lg bg-surface px-3 py-2 hover:bg-slate-100">
                  <span className="num block text-2xl leading-none">{counts[k]}</span>
                  <span className="whitespace-nowrap text-xs text-slate-600">{HEALTH_LABEL[k]}</span>
                </Link>
              </li>
            ))}
          </ul>
          {atRisk.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun compte ne décroche.</p>
          ) : (
            <ul className="divide-y divide-line" data-testid="at-risk">
              {atRisk.slice(0, 6).map((h) => (
                <li key={h.orgId}>
                  <Link href={`/admin/${h.orgId}`} className="flex items-start gap-3 py-2 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block whitespace-nowrap font-medium">{names.get(h.orgId) ?? "Entreprise"}</span>
                      <span className="block truncate text-xs text-slate-500">{h.reasons.join(" · ")}</span>
                    </span>
                    <HealthBadge level={h.level} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Essais qui se terminent" action={<Link href="/admin/entreprises?statut=active" className="text-sm font-bold text-brand-700">Entreprises ›</Link>}>
          {d.trials.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun essai en cours.</p>
          ) : (
            <ul className="divide-y divide-line">
              {d.trials.slice(0, 8).map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/${t.id}`} className="flex items-center gap-3 py-2 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block whitespace-nowrap font-medium">{t.name}</span>
                      <span className="block text-xs text-slate-500">Jusqu&apos;au {formatIsoDate(t.endsOn, "medium")}</span>
                    </span>
                    {t.wantsToSubscribe && <span className="tone-ok whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-bold">Veut s&apos;abonner</span>}
                    <span className={cx("num w-24 whitespace-nowrap text-right text-lg", t.daysLeft <= 3 ? "text-late" : "text-ink")}>{t.daysLeft === 0 ? "Dernier jour" : `${t.daysLeft} j`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {finance && (
          <Panel title="Impayés et formules" action={<Link href="/admin/abonnements" className="text-sm font-bold text-brand-700">Abonnements ›</Link>}>
            {d.unpaid.length > 0 && (
              <ul className="tone-late mb-3 divide-y divide-red-100 rounded-xl px-3" data-testid="unpaid">
                {d.unpaid.map((u) => (
                  <li key={u.orgId}>
                    <Link href={`/admin/${u.orgId}`} className="flex flex-wrap items-center gap-x-3 py-2 text-sm">
                      <span className="whitespace-nowrap font-bold">{u.name}</span>
                      <span className="whitespace-nowrap text-xs">{u.since ? `depuis le ${formatDate(u.since)}` : ""}</span>
                      <span className="num ml-auto whitespace-nowrap">{eurosShort(u.mrr)}/mois</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {d.byPlan.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun abonnement payant pour l&apos;instant.</p>
            ) : (
              <table className="w-full whitespace-nowrap text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="pb-1 font-medium">Formule</th>
                    <th className="pb-1 text-right font-medium">Clients</th>
                    <th className="pb-1 text-right font-medium">Revenu mensuel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.byPlan.map((p) => (
                    <tr key={p.planKey}>
                      <td className="py-2 font-medium">{planByKey(p.planKey)?.name ?? p.planKey}</td>
                      <td className="num py-2 text-right text-base">{p.count}</td>
                      <td className="num py-2 text-right text-base">{eurosShort(p.mrr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}
