import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/dates";
import { historyDefaults, listHistoryImports } from "@/server/history-import";
import type { HistorySummary } from "@/lib/history-import";
import { Icon, PageHeader, SectionTitle } from "@/components/ui";
import { LegalNote } from "@/components/settings-ui";
import { HistoryStart } from "@/components/reprise/history-start";

export const metadata: Metadata = { title: "Reprendre mon historique" };
export const maxDuration = 120;

const STATUS = { brouillon: "À relire", applique: "Repris", abandonne: "Abandonné" } as const;

export default async function HistoryPage() {
  const session = await requirePermission("reglages.gerer");
  for (const p of ["clients.modifier", "factures.emettre", "devis.modifier"] as const) {
    if (!can(session, p)) redirect(`/acces-refuse?droit=${p}`);
  }
  const ctx = toCtx(session);
  const [defaults, imports] = await Promise.all([historyDefaults(ctx), listHistoryImports(ctx, 15)]);

  return (
    <div className="lg:max-w-5xl">
      <PageHeader
        title="Reprendre mon historique"
        subtitle="Vos devis et factures d'EBP ou d'un autre logiciel : clients, chiffre d'affaires, impayés, parc et entretiens à jour."
        back="/reglages"
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <HistoryStart defaults={defaults} />
        <aside className="mt-4 space-y-4 lg:mt-0">
          <LegalNote>
            Les documents repris gardent leur numéro d&apos;origine et restent en lecture seule : leur PDF officiel est dans votre ancien logiciel. Ils ne sont
            pas envoyés dans vos exports comptables, puisque votre comptable les a déjà. Conservez votre ancien logiciel (ou ses exports) pendant 10 ans.
          </LegalNote>
          <LegalNote>
            Comment ça marche : 1) vous choisissez le fichier, 2) vous relisez documents, clients, appareils et contrats proposés, 3) vous validez. Un import
            se retire en un clic tant que vous n&apos;avez rien fait sur ses documents.
          </LegalNote>
        </aside>
      </div>
      {imports.length > 0 && (
        <>
          <SectionTitle>Imports précédents</SectionTitle>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
            {imports.map((i) => {
              const s = i.summary as (HistorySummary & { cancelledAt?: string }) | null;
              return (
                <li key={i.id}>
                  <Link href={`/reprise/${i.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                    <Icon name="upload" className="size-5 text-slate-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">
                        {i.label}
                        {i.fileName ? `, ${i.fileName}` : ""}
                      </span>
                      <span className="block text-sm text-slate-500">
                        {formatDateTime(i.createdAt, session.orgTimezone)}
                        {s && !s.cancelledAt ? `, ${s.documents} documents` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold text-slate-600">{s?.cancelledAt ? "Annulé" : STATUS[i.status]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
