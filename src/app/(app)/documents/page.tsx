import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can, ForbiddenError } from "@/lib/permissions";
import { complianceAlerts, listDocs } from "@/server/hr";
import { docChecklist, expectedDocs } from "@/lib/hr";
import { formatIsoDate, localDate } from "@/lib/dates";
import { Icon, PageHeader, cx } from "@/components/ui";
import { DocChecklist, StatusPill } from "@/components/hr/doc-checklist";

export const metadata: Metadata = { title: "Documents et attestations" };

const KIND_LABEL = { entreprise: "Entreprise", salarie: "Salarié", sous_traitant: "Sous-traitant", materiel: "Matériel" } as const;

/** Toutes les pièces à traiter (équipe, sous-traitants, matériel) et celles de l'entreprise. */
export default async function DocumentsPage() {
  const session = await requireActiveSession();
  if (!can(session, "rh.gerer") && !can(session, "materiel.gerer")) throw new ForbiddenError("rh.gerer");
  const ctx = toCtx(session);
  const today = localDate(session.orgTimezone);
  const rh = can(session, "rh.gerer");
  const [alerts, companyDocs] = await Promise.all([complianceAlerts(ctx), rh ? listDocs(ctx, { scope: "entreprise" }) : []]);
  const others = alerts.filter((a) => a.ownerKind !== "entreprise");
  return (
    <div className="lg:max-w-5xl">
      <PageHeader title="Documents et attestations" subtitle="Ce qui manque, ce qui expire, et les pièces de l'entreprise" />
      <section className="mb-8">
        <h2 className="mb-2 flex items-center gap-2 px-1 text-lg font-bold">
          À traiter <span className="rounded-full bg-slate-200 px-2 text-sm">{others.length}</span>
        </h2>
        {others.length === 0 ? (
          <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">Tout est à jour pour l&apos;équipe et le matériel.</p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200" data-testid="alerts-list">
            {others.map((a, i) => (
              <li key={`${a.href}-${a.type}-${i}`}>
                <Link href={a.href} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <span className={cx("grid size-9 shrink-0 place-items-center rounded-xl", a.ownerKind === "materiel" ? "bg-slate-100 text-slate-600" : a.ownerKind === "sous_traitant" ? "bg-orange-50 text-copper-500" : "bg-brand-50 text-brand-700")}>
                    <Icon name={a.ownerKind === "materiel" ? "tool" : a.ownerKind === "sous_traitant" ? "truck" : "user"} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{a.label}</span>
                    <span className="block truncate text-sm text-slate-500">
                      {a.ownerLabel} · {KIND_LABEL[a.ownerKind]}
                      {a.expiresOn ? ` · ${a.status === "expire" ? "expiré le" : "jusqu'au"} ${formatIsoDate(a.expiresOn, "medium")}` : ""}
                    </span>
                  </span>
                  <StatusPill status={a.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {rh && (
        <section>
          <h2 className="mb-1 px-1 text-lg font-bold">L&apos;entreprise</h2>
          <p className="mb-3 px-1 text-sm text-slate-600">Le numéro de l&apos;attestation de capacité saisi ici est celui imprimé sur les fiches d&apos;intervention.</p>
          <DocChecklist rows={docChecklist(expectedDocs({ scope: "entreprise" }), companyDocs, today)} owner={{ scope: "entreprise" }} kind="entreprise" today={today} canEdit canMarkNa />
        </section>
      )}
    </div>
  );
}
