import type { Metadata } from "next";
import { requireActiveSession, toCtx } from "@/lib/session";
import { getEmployeeProfile, leaveBalance, listLeaves, memberDocChecklist, teamMembers } from "@/server/hr";
import { localDate } from "@/lib/dates";
import { Card, PageHeader } from "@/components/ui";
import { LeaveForm } from "@/components/hr/leave";
import { LeaveBalance, LeaveList } from "@/components/hr/leave-list";
import { DocChecklist } from "@/components/hr/doc-checklist";

export const metadata: Metadata = { title: "Mon espace" };

/** Ce qui concerne la personne connectée : ses congés (demande, solde) et ses documents. */
export default async function MySpacePage() {
  const session = await requireActiveSession();
  const ctx = toCtx(session);
  const today = localDate(session.orgTimezone);
  const me = (await teamMembers(session.orgId)).find((m) => m.userId === session.userId);
  const employee = me?.kind !== "sous_traitant";
  const [profile, leaves, docs] = await Promise.all([
    employee ? getEmployeeProfile(ctx, session.userId) : null,
    employee ? listLeaves(ctx, { userId: session.userId }) : [],
    memberDocChecklist(ctx, session.userId),
  ]);
  return (
    <div className="lg:max-w-5xl">
      <PageHeader title="Mon espace" subtitle={employee ? "Vos congés et vos documents" : "Vos documents"} />
      {employee && (
        <div className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <LeaveBalance balance={leaveBalance(profile?.annualLeaveX10 ?? 300, leaves, today, session.orgTimezone)} />
            <Card>
              <h2 className="mb-3 font-bold">Demander un congé</h2>
              <LeaveForm timeZone={session.orgTimezone} today={today} />
            </Card>
          </div>
          <div>
            <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">Mes demandes</h2>
            <LeaveList leaves={leaves} canDecide={false} canCancel="self" today={today} empty="Aucune demande pour l'instant." />
          </div>
        </div>
      )}
      <h2 className="mb-2 px-1 text-lg font-bold">Mes documents</h2>
      <p className="mb-3 px-1 text-sm text-slate-600">Déposez ici vos attestations (habilitation, aptitude fluides, permis…) : le bureau est prévenu avant leur échéance.</p>
      <DocChecklist rows={docs.rows.filter((r) => r.status !== "non_concerne")} owner={{ scope: "membre", userId: session.userId }} kind={docs.scope} today={today} canEdit canMarkNa={false} />
    </div>
  );
}
