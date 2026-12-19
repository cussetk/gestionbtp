import type { Metadata } from "next";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { COMMERCIAL_STATUSES, MODULES, PERSON_ROLES, REVENUE_BUCKETS, SIZE_BUCKETS, TERRITORIES, type ModuleKey, type SegmentCriteria } from "@/lib/segments";
import { HEALTH_LABEL } from "@/lib/health";
import { ALL_TROPHIES } from "@/lib/trophies";
import { orgFacts, peopleFacts } from "@/server/segments";
import { recentAnnouncementResults } from "@/server/announcements";
import { BarList, Kpi, Panel } from "@/components/admin/admin-ui";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Data" };

/** Lien « créer un segment » déjà réglé sur une valeur. */
const seg = (c: SegmentCriteria, nom: string) => `/admin/segments/nouveau?critere=${encodeURIComponent(JSON.stringify(c))}&nom=${encodeURIComponent(nom)}`;

function tally<T>(items: T[], keys: (x: T) => string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) for (const k of new Set(keys(it))) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}
const top = (m: Map<string, number>, n = 10) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);

export default async function DataPage() {
  await requireAdmin("data");
  const [all, people, results] = await Promise.all([orgFacts(), peopleFacts(), recentAnnouncementResults(6)]);
  const active = all.filter((o) => o.status === "active");
  const activeIds = new Set(active.map((o) => o.id));
  const ppl = people.filter((p) => activeIds.has(p.orgId));
  const pushOn = ppl.filter((p) => p.push).length;
  const n = active.length;

  const statuses = tally(all, (o) => [...o.statuses]);
  const territories = tally(active, (o) => [o.territory]);
  const plans = tally(
    active.filter((o) => o.sub && ["active", "trialing", "past_due"].includes(o.sub.status)),
    (o) => [o.sub!.planKey],
  );
  const health = tally(active, (o) => (o.health ? [o.health] : []));
  const sizes = tally(active, (o) => [SIZE_BUCKETS.find((b) => o.members >= b.min && o.members <= b.max)?.key ?? "solo"]);
  const revenue = tally(active, (o) => [REVENUE_BUCKETS.find((b) => o.revenueLastMonthCents >= b.min && o.revenueLastMonthCents <= b.max)?.key ?? "0"]);
  const modules = tally(active, (o) => [...o.modules]);
  const brands = tally(active, (o) => o.brands);
  const fluids = tally(active, (o) => o.refrigerants);
  const suppliers = tally(active, (o) => o.suppliers);
  const trophies = tally(active, (o) => o.trophies);
  const roles = tally(ppl, (p) => [p.role]);
  const devices = tally(ppl, (p) => p.devices);
  const withCert = active.filter((o) => o.fluidCertificate).length;
  const withContracts = active.filter((o) => o.activeContracts > 0).length;

  return (
    <>
      <PageHeader title="Data" subtitle="Vos comptes vus sous tous les angles. Un clic sur une ligne prépare le segment correspondant." />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5" data-testid="data-kpis">
        <Kpi label="Espaces en service" value={n} hint={`${all.length} au total, démo exclue`} />
        <Kpi label="Payants" value={statuses.get("payant") ?? 0} hint={`${statuses.get("essai") ?? 0} en essai`} />
        <Kpi label="Personnes avec accès" value={ppl.length} hint={`${n ? (ppl.length / n).toFixed(1).replace(".", ",") : 0} par espace`} />
        <Kpi label="Téléphone activé" value={ppl.length ? `${Math.round((pushOn / ppl.length) * 100)} %` : "—"} hint={`${pushOn} personne${pushOn > 1 ? "s" : ""}`} />
        <Kpi label="Facturé le mois dernier" value={`${Math.round(active.reduce((t, o) => t + o.revenueLastMonthCents, 0) / 100).toLocaleString("fr-FR")} €`} hint="HT, par tous vos clients" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <Panel title="Statut commercial">
          <BarList
            testId="data-statuses"
            total={all.length}
            rows={(Object.keys(COMMERCIAL_STATUSES) as (keyof typeof COMMERCIAL_STATUSES)[])
              .map((k) => ({ label: COMMERCIAL_STATUSES[k], n: statuses.get(k) ?? 0, href: seg({ statuses: [k] }, COMMERCIAL_STATUSES[k]) }))
              .filter((r) => r.n > 0)}
          />
        </Panel>
        <Panel title="Territoire">
          <BarList
            total={n}
            rows={top(territories).map(([k, v]) => ({ label: TERRITORIES[k as keyof typeof TERRITORIES]?.label ?? "Autre", n: v, href: k in TERRITORIES ? seg({ territories: [k as keyof typeof TERRITORIES] }, TERRITORIES[k as keyof typeof TERRITORIES].label) : undefined }))}
          />
        </Panel>
        <Panel title="Santé des comptes">
          <BarList total={n} rows={(["actif", "nouveau", "a_surveiller", "a_risque"] as const).map((k) => ({ label: HEALTH_LABEL[k], n: health.get(k) ?? 0, href: seg({ health: [k] }, `Santé : ${HEALTH_LABEL[k]}`) }))} />
        </Panel>
        <Panel title="Formule (payants)">
          <BarList total={[...plans.values()].reduce((a, b) => a + b, 0)} empty="Aucun abonnement payant pour l'instant." rows={top(plans).map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1), n: v, href: seg({ plans: [k as "pro"] }, `Formule ${k}`) }))} />
        </Panel>
        <Panel title="Taille de l'équipe">
          <BarList total={n} rows={SIZE_BUCKETS.map((b) => ({ label: b.label, n: sizes.get(b.key) ?? 0, href: seg({ sizes: [b.key] }, b.label) }))} />
        </Panel>
        <Panel title="Facturé HT le mois dernier">
          <BarList total={n} rows={REVENUE_BUCKETS.map((b) => ({ label: b.label, n: revenue.get(b.key) ?? 0, href: seg({ revenue: [b.key] }, `Facturé : ${b.label}`) }))} />
        </Panel>
        <Panel title="Modules utilisés" className="lg:col-span-2 2xl:col-span-1">
          <BarList
            testId="data-modules"
            total={n}
            rows={(Object.keys(MODULES) as ModuleKey[])
              .map((k) => ({ label: MODULES[k], n: modules.get(k) ?? 0, href: seg({ modulesNotUsed: [k] }, `Sans ${MODULES[k]}`), hint: `Clic : ceux qui n'utilisent pas ${MODULES[k]}` }))
              .sort((a, b) => b.n - a.n)}
          />
          <p className="mt-2 text-xs text-slate-500">Un clic prépare le segment de ceux qui n&apos;utilisent pas encore le module.</p>
        </Panel>
        <Panel title="Marques dans les parcs">
          <BarList testId="data-brands" total={n} empty="Aucun équipement enregistré." rows={top(brands).map(([k, v]) => ({ label: k, n: v, href: seg({ brands: [k] }, `Parc ${k}`) }))} />
        </Panel>
        <Panel title="Fluides utilisés">
          <BarList total={n} empty="Aucun fluide renseigné." rows={top(fluids).map(([k, v]) => ({ label: k, n: v, href: seg({ refrigerants: [k] }, `Fluide ${k}`) }))} />
        </Panel>
        <Panel title="Fournisseurs (factures d'achat)">
          <BarList total={n} empty="Aucune facture d'achat." rows={top(suppliers).map(([k, v]) => ({ label: k, n: v, href: seg({ suppliers: [k] }, `Clients ${k}`) }))} />
        </Panel>
        <Panel title="Métier">
          <BarList
            total={n}
            rows={[
              { label: "Attestation fluides renseignée", n: withCert, href: seg({ fluidCertificate: "renseignee" }, "Attestation fluides") },
              { label: "Sans attestation fluides", n: n - withCert, href: seg({ fluidCertificate: "absente" }, "Sans attestation fluides") },
              { label: "Avec contrats d'entretien", n: withContracts, href: seg({ contracts: "avec" }, "Avec contrats") },
              { label: "Sans contrat d'entretien", n: n - withContracts, href: seg({ contracts: "sans" }, "Sans contrat") },
            ]}
          />
        </Panel>
        <Panel title="Trophées cette année">
          <BarList
            total={n}
            empty="Aucun trophée encore."
            rows={ALL_TROPHIES.map((t) => ({ label: t.label, n: trophies.get(t.key) ?? 0, href: seg({ trophies: [t.key] }, `Trophée ${t.short}`) })).filter((r) => r.n > 0)}
          />
        </Panel>
        <Panel title="Personnes">
          <BarList total={ppl.length} rows={(Object.keys(PERSON_ROLES) as (keyof typeof PERSON_ROLES)[]).map((k) => ({ label: PERSON_ROLES[k], n: roles.get(k) ?? 0, href: seg({ roles: [k] }, PERSON_ROLES[k]) }))} />
          <div className="mt-3 border-t border-slate-100 pt-3">
            <BarList
              total={ppl.length}
              rows={[
                { label: "Téléphone activé", n: pushOn, href: seg({ push: "active" }, "Téléphone activé") },
                { label: "Pas encore activé", n: ppl.length - pushOn, href: seg({ push: "inactive" }, "À inviter : activer les notifications") },
                ...top(devices, 4).map(([k, v]) => ({ label: `dont ${k}`, n: v })),
              ]}
            />
          </div>
        </Panel>
        <Panel title="Dernières annonces" action={<Link href="/admin/annonces" className="text-sm font-medium text-brand-700">Toutes</Link>} className="lg:col-span-2">
          {results.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune annonce envoyée.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="pb-1 font-medium">Annonce</th>
                  <th className="pb-1 text-right font-medium">Reçue</th>
                  <th className="pb-1 text-right font-medium">Lue</th>
                  <th className="pb-1 text-right font-medium">Ouverte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2">
                      <Link href={`/admin/annonces/${r.id}`} className="font-medium hover:text-brand-700">
                        {r.title}
                      </Link>
                    </td>
                    <td className="py-2 text-right tabular-nums">{r.stats.sent}</td>
                    <td className="py-2 text-right tabular-nums">{r.stats.sent ? `${Math.round((r.stats.read / r.stats.sent) * 100)} %` : "—"}</td>
                    <td className="py-2 text-right tabular-nums">{r.stats.sent ? `${Math.round((r.stats.clicked / r.stats.sent) * 100)} %` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
