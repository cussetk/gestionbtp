import type { Metadata } from "next";
import Form from "next/form";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { adminStats, listOrganizations, type OrgStatus } from "@/server/admin";
import { progressForOrgs } from "@/server/onboarding";
import { formatDate, formatIsoDate } from "@/lib/dates";
import { formatPhone } from "@/lib/text";
import { EmptyState, Icon, cx, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { HealthBadge, SubscriptionBadge } from "@/components/admin/admin-ui";
import { orgsHealth } from "@/server/admin-metrics";
import { subscriptionsFor } from "@/server/billing";
import { eurosShort, isLive } from "@/lib/billing";
import type { HealthLevel } from "@/lib/health";

export const metadata: Metadata = { title: "Entreprises" };


const TABS: { key: OrgStatus | "toutes"; label: string }[] = [
  { key: "en_attente", label: "À valider" },
  { key: "active", label: "Actives" },
  { key: "suspendue", label: "Suspendues" },
  { key: "toutes", label: "Toutes" },
];

export default async function AdminOrganizations({ searchParams }: PageProps<"/admin/entreprises">) {
  const session = await requireAdmin("entreprises");
  const ctx = { userId: session.userId, isPlatformAdmin: session.isPlatformAdmin };
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = first(sp.q)?.trim() ?? "";
  const stats = await adminStats(ctx);
  const defaultTab = stats.enAttente > 0 ? "en_attente" : "toutes";
  const tab = (TABS.find((t) => t.key === first(sp.statut))?.key ?? defaultTab) as OrgStatus | "toutes";
  const orgs = await listOrganizations(ctx, { status: tab === "toutes" ? undefined : tab, q });
  // Prise en main des espaces ouverts (pas les démos) : qui avance, qui bloque, et sur quoi.
  const live = orgs.filter((o) => o.status === "active" && o.plan !== "demo").map((o) => o.id);
  const [progress, health, subs] = await Promise.all([progressForOrgs(live), orgsHealth(live), subscriptionsFor(orgs.map((o) => o.id))]);
  const sante = first(sp.sante) as HealthLevel | undefined;
  const shown = sante ? orgs.filter((o) => health.get(o.id)?.level === sante) : orgs;

  const counters = [
    { label: "À valider", value: stats.enAttente, tone: stats.enAttente > 0 ? "text-warn" : "text-ink" },
    { label: "Actives", value: stats.actives, tone: "text-ok" },
    { label: "Suspendues", value: stats.suspendues, tone: "text-slate-900" },
    { label: "Utilisateurs", value: stats.utilisateurs, tone: "text-slate-900" },
  ];

  return (
    <>
      <PageHeader title="Entreprises" subtitle="Comptes clients de ClimTerrain : demandes, espaces actifs, santé" />
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {counters.map((c) => (
          <div key={c.label} className="glass rounded-2xl bg-white p-3 shadow-sm ring-1 ring-line">
            <p className={cx("num text-[28px] leading-none", c.tone)}>{c.value}</p>
            <p className="text-xs text-slate-500">{c.label}</p>
          </div>
        ))}
      </div>


      <nav className="mb-3 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-line">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/entreprises?statut=${t.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            className={cx(
              "flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm font-bold",
              tab === t.key ? "bg-glacier-950 text-white" : "text-slate-600",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <Form action="/admin/entreprises" className="relative mb-4">
        <input type="hidden" name="statut" value={tab} />
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
        <input type="search" name="q" defaultValue={q} placeholder="Entreprise, SIRET, e-mail, nom…" aria-label="Rechercher" className="input pl-11" />
      </Form>

      {sante && (
        <p className="mb-3 flex items-center gap-2 text-sm text-slate-600">
          Filtre santé : <HealthBadge level={sante} />
          <Link href={`/admin/entreprises?statut=${tab}`} className="font-medium text-brand-700">
            Retirer
          </Link>
        </p>
      )}
      {shown.length === 0 ? (
        <EmptyState title={tab === "en_attente" ? "Aucun espace à valider" : "Aucune entreprise"} />
      ) : (
        <ul className="dense-list divide-y divide-line overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-line">
          {shown.map((o) => (
            <li key={o.id}>
              <Link href={`/admin/${o.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{o.name}</span>
                    <StatusBadge status={o.status} />
                    {health.get(o.id) && <HealthBadge level={health.get(o.id)!.level} title={health.get(o.id)!.reasons.join(" · ")} />}
                    {subs.get(o.id) && isLive(subs.get(o.id)!.status) && (
                      <span className="ml-auto shrink-0 text-sm font-bold tabular-nums text-slate-700">{eurosShort(subs.get(o.id)!.mrrCents)}/mois</span>
                    )}
                    {subs.get(o.id) && subs.get(o.id)!.status !== "active" && <SubscriptionBadge status={subs.get(o.id)!.status} />}
                  </span>
                  <span className="block truncate text-sm text-slate-600">
                    {o.ownerName ?? "—"} · {o.ownerEmail ?? "—"}
                    {o.ownerPhone ? ` · ${formatPhone(o.ownerPhone)}` : ""}
                  </span>
                  <span className="block text-xs text-slate-400">
                    Créé le {formatDate(o.createdAt)} · {o.memberCount} compte(s) · {o.clientCount} client(s) · formule {o.plan}
                    {o.plan === "essai" && o.trialEndsOn ? ` jusqu'au ${formatIsoDate(o.trialEndsOn, "medium")}` : ""}
                  </span>
                  {progress.get(o.id) && (
                    <span className="mt-1 flex items-center gap-2 text-xs text-slate-600" data-progress={o.id}>
                      <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-slate-200">
                        <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((progress.get(o.id)!.done / progress.get(o.id)!.total) * 100)}%` }} />
                      </span>
                      <span className="truncate">
                        Prise en main {progress.get(o.id)!.done}/{progress.get(o.id)!.total}
                        {progress.get(o.id)!.next ? `, prochaine étape : ${progress.get(o.id)!.next!.toLowerCase()}` : ", terminée"}
                      </span>
                    </span>
                  )}
                  {o.subscribeRequestedAt && <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-900">Veut s&apos;abonner</span>}
                </span>
                <Icon name="chevron" className="size-5 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
