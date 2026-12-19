import type { Metadata } from "next";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { describeCriteria } from "@/lib/segments";
import { listSegments, orgFacts, orgMatches, peopleFacts, personMatches } from "@/server/segments";
import { AnnouncesTabs } from "@/components/admin/annonces-tabs";
import { EmptyState, Icon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Segments" };

export default async function SegmentsPage() {
  await requireAdmin("annonces");
  const [list, facts] = await Promise.all([listSegments(), orgFacts()]);
  const people = await peopleFacts();
  const names = new Map(facts.map((o) => [o.id, o.name]));
  const counted = list.map((s) => {
    const c = s.criteria;
    const inc = new Set(c.includeOrgs ?? []);
    const exc = new Set(c.excludeOrgs ?? []);
    const byDefault = !c.statuses?.length && !c.onlyOrgs?.length;
    const orgs = new Set(facts.filter((o) => !exc.has(o.id) && (inc.has(o.id) || ((!byDefault || o.status === "active") && orgMatches(o, c)))).map((o) => o.id));
    const ppl = people.filter((p) => orgs.has(p.orgId) && personMatches(p, c));
    return { ...s, orgs: new Set(ppl.map((p) => p.orgId)).size, people: ppl.length };
  });
  return (
    <>
      <PageHeader
        title="Annonces"
        subtitle="Segments : des groupes de comptes qui se mettent à jour tout seuls"
        action={
          <Link href="/admin/segments/nouveau" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white">
            <Icon name="plus" className="size-5" /> Segment
          </Link>
        }
      />
      <AnnouncesTabs />
      {counted.length === 0 ? (
        <EmptyState title="Aucun segment enregistré" actions={[{ href: "/admin/segments/nouveau", label: "Créer un segment", primary: true }, { href: "/admin/data", label: "Partir de l'espace Data" }]}>
          Un segment regroupe les comptes qui répondent à des critères (statut, territoire, modules, marques…). Il sert à cibler les annonces.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2" data-testid="segments">
          {counted.map((s) => (
            <li key={s.id} className="glass flex flex-col rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <div className="flex items-start gap-3">
                <Link href={`/admin/segments/${s.id}`} className="min-w-0 flex-1 font-bold text-slate-900 hover:text-brand-700">
                  {s.name}
                </Link>
                <span className="text-right">
                  <span className="block text-2xl font-bold tabular-nums leading-none">{s.people}</span>
                  <span className="text-xs text-slate-500">pers. · {s.orgs} entr.</span>
                </span>
              </div>
              <ul className="mt-2 flex-1 space-y-0.5 text-sm text-slate-600">
                {describeCriteria(s.criteria, names).map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              <div className="mt-3 flex gap-2 border-t border-slate-100 pt-3">
                <Link href={`/admin/annonces/nouvelle?segment=${s.id}`} className="inline-flex min-h-10 items-center rounded-xl bg-slate-900 px-3 text-sm font-bold text-white">
                  Écrire une annonce
                </Link>
                <Link href={`/admin/segments/${s.id}`} className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-bold text-brand-700 hover:bg-brand-50">
                  Modifier
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
