import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import Form from "next/form";
import Link from "@/components/link";
import { listProspects, prospectFacets } from "@/server/prospects";
import { localDate } from "@/lib/dates";
import { PRIORITIES, PROSPECT_STAGES } from "@/lib/prospects";
import { ContactButtons, DueLabel, PriorityDot, StageChip } from "@/components/admin/prospect-ui";
import { EmptyState, Icon, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Prospects" };

const DUE = [
  { key: "retard", label: "En retard" },
  { key: "aujourdhui", label: "Aujourd'hui" },
  { key: "semaine", label: "7 jours" },
];

export default async function ProspectList({ searchParams }: PageProps<"/admin/prospection/liste">) {
  await requireAdmin("prospection");
  const sp = await searchParams;
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const q = s("q").trim();
  const f = { etape: s("etape"), commune: s("commune"), priorite: s("priorite"), echeance: s("echeance") };
  const today = localDate("America/Guadeloupe");
  const [rows, facets] = await Promise.all([
    listProspects({ today, q: q || undefined, stage: f.etape || undefined, city: f.commune || undefined, priority: f.priorite || undefined, due: f.echeance || undefined }),
    prospectFacets(),
  ]);

  // Lien qui bascule un filtre en gardant les autres.
  const href = (k: keyof typeof f, v: string) => {
    const next = { ...f, [k]: f[k] === v ? "" : v };
    const qs = new URLSearchParams(Object.entries({ ...next, q }).filter(([, x]) => x) as [string, string][]);
    return `/admin/prospection/liste${qs.size ? `?${qs}` : ""}`;
  };
  const chip = (on: boolean) => cx("inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full px-3 text-sm font-semibold ring-1", on ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50");

  return (
    <>
      <Form action="/admin/prospection/liste" className="relative mb-3">
        {Object.entries(f).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
        <input type="search" name="q" defaultValue={q} placeholder="Entreprise, contact, téléphone, commune…" aria-label="Rechercher" className="input pl-11" />
      </Form>

      <div className="mb-4 space-y-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label="Étape">
          {PROSPECT_STAGES.map((st) => (
            <Link key={st.key} href={href("etape", st.key)} className={chip(f.etape === st.key)}>
              {st.label}
              <span className="tabular-nums opacity-60">{facets.stages[st.key] ?? 0}</span>
            </Link>
          ))}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {DUE.map((d) => (
            <Link key={d.key} href={href("echeance", d.key)} className={chip(f.echeance === d.key)}>
              {d.label}
            </Link>
          ))}
          <span className="mx-1 w-px shrink-0 bg-slate-200" aria-hidden />
          {Object.entries(PRIORITIES).map(([k, l]) => (
            <Link key={k} href={href("priorite", k)} className={chip(f.priorite === k)}>
              {l}
            </Link>
          ))}
          {facets.cities.length > 0 && <span className="mx-1 w-px shrink-0 bg-slate-200" aria-hidden />}
          {facets.cities.slice(0, 12).map((c) => (
            <Link key={c.city} href={href("commune", c.city)} className={chip(f.commune === c.city)}>
              {c.city}
              <span className="tabular-nums opacity-60">{c.n}</span>
            </Link>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="Aucun prospect avec ces filtres" actions={[{ href: "/admin/prospection/liste", label: "Tout afficher" }]} />
      ) : (
        <>
          <p className="mb-2 px-1 text-sm text-slate-500">
            {rows.length} prospect{rows.length > 1 ? "s" : ""}
            {!f.etape && " en cours (signés et perdus à part)"}
          </p>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" data-testid="prospects">
            {rows.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <Link href={`/admin/prospection/${p.id}`} className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold">{p.company}</span>
                    <StageChip stage={p.stage} />
                    <PriorityDot priority={p.priority} />
                  </span>
                  <span className="block truncate text-sm text-slate-600">{[p.contactName, p.city, p.phone].filter(Boolean).join(" · ")}</span>
                  <DueLabel on={p.nextActionOn} today={today} action={p.nextAction} />
                </Link>
                <ContactButtons phone={p.phone} email={p.email} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
