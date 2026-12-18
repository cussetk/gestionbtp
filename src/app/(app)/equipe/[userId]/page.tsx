import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission, toCtx } from "@/lib/session";
import { getMember } from "@/server/team";
import { loadOr404 } from "@/lib/page-helpers";
import { formatDateTime, localDate } from "@/lib/dates";
import { subcontractorAlerts } from "@/lib/subcontractors";
import { isPlaceholderEmail } from "@/server/team";
import { SubcontractorAccess, SubcontractorForm } from "@/components/subcontractor-form";
import { formatPhone } from "@/lib/text";
import { ActionRow, Card, PageHeader, SectionTitle, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { MemberForm } from "@/components/member-form";
import { memberResetLinkAction, setMemberActiveAction } from "../actions";
import { ResetLinkPanel } from "@/components/reset-link";

export const metadata: Metadata = { title: "Membre de l'équipe" };

export default async function MemberPage({ params }: PageProps<"/equipe/[userId]">) {
  const session = await requirePermission("equipe.gerer");
  const { userId } = await params;
  if (userId === session.userId) redirect("/equipe");
  const member = await loadOr404(userId, () => getMember(toCtx(session), userId));
  if (member.role === "proprietaire") redirect("/equipe");
  const st = member.kind === "sous_traitant";
  const realEmail = isPlaceholderEmail(member.email) ? null : member.email;
  const alerts = st && member.profile ? subcontractorAlerts(member.profile, localDate(session.orgTimezone)) : [];

  return (
    <div className="lg:max-w-3xl">
      <PageHeader
        title={member.fullName}
        subtitle={`${st ? "Sous-traitant, " : ""}${member.title ?? "Membre"}${member.active ? "" : " · désactivé"}${st && !member.canLogin ? " · sans accès au logiciel" : ""}`}
        back="/equipe"
      />
      {alerts.length > 0 && (
        <div className="mb-4 space-y-2" data-testid="st-alerts">
          {alerts.map((a) => (
            <p key={a.text} className={cx("rounded-xl px-4 py-3 text-sm font-medium ring-1", a.level === "danger" ? "bg-red-50 text-red-800 ring-red-200" : "bg-amber-50 text-amber-900 ring-amber-200")}>
              {a.text}
            </p>
          ))}
        </div>
      )}
      <Card className="mb-4 space-y-1">
        {realEmail && (
          <ActionRow href={`mailto:${realEmail}`} icon="mail" hint={member.canLogin ? "Identifiant de connexion" : "E-mail"}>
            {realEmail}
          </ActionRow>
        )}
        {member.phone && (
          <ActionRow href={`tel:${member.phone}`} icon="phone" hint="Appeler">
            {formatPhone(member.phone)}
          </ActionRow>
        )}
        {member.canLogin && <p className="pt-1 text-xs text-slate-500">Dernière connexion : {formatDateTime(member.lastLoginAt, session.orgTimezone)}</p>}
        {member.active && member.canLogin && member.userId !== session.userId && (
          <div className="pt-3">
            <ResetLinkPanel action={memberResetLinkAction} fields={{ userId: member.userId }} who={member.fullName} />
          </div>
        )}
      </Card>

      {st && (
        <>
          <SectionTitle>Accès au logiciel</SectionTitle>
          <Card className="mb-4">
            <SubcontractorAccess userId={member.userId} canLogin={member.canLogin} email={realEmail} name={member.fullName} orgName={session.orgName} />
          </Card>
          <SectionTitle>Fiche du sous-traitant</SectionTitle>
          <SubcontractorForm
            userId={member.userId}
            grantable={session.permissions}
            orgName={session.orgName}
            initial={{
              companyName: member.profile?.companyName ?? member.fullName,
              contactName: member.profile?.contactName,
              phone: member.phone,
              specialty: member.profile?.specialty,
              siret: member.profile?.siret,
              vigilanceOn: member.profile?.vigilanceOn,
              insurer: member.profile?.insurer,
              insurancePolicy: member.profile?.insurancePolicy,
              insuranceUntil: member.profile?.insuranceUntil,
              notes: member.profile?.notes,
            }}
          />
        </>
      )}
      {(!st || member.canLogin) && (
        <>
          {st && <SectionTitle>Ce qu&apos;il voit dans le logiciel</SectionTitle>}
          <MemberForm userId={member.userId} title={member.title} permissions={member.permissions} grantable={session.permissions} />
        </>
      )}

      <form action={setMemberActiveAction} className="mt-8">
        <input type="hidden" name="userId" value={member.userId} />
        <input type="hidden" name="active" value={member.active ? "false" : "true"} />
        {member.active ? (
          <SubmitButton
            variant="danger"
            className="w-full"
            pendingLabel="…"
            confirm={`Désactiver ${member.fullName} ? Il sera déconnecté immédiatement. Son historique est conservé.`}
          >
            Désactiver ce compte
          </SubmitButton>
        ) : (
          <SubmitButton variant="secondary" className="w-full" pendingLabel="…">
            Réactiver ce compte
          </SubmitButton>
        )}
      </form>
    </div>
  );
}
