import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { adminCan } from "@/lib/admin-roles";
import { adminJournal, actionLabel, listAdmins, pendingTwoFactor, twoFactorRequired } from "@/server/admin-security";
import { startTwoFactorAction } from "@/app/admin/gestion-actions";
import { formatDateTime } from "@/lib/dates";
import { RegenerateCodes, TwoFactorSetup } from "@/components/admin/two-factor";
import { DisableOwnTwoFactor, RequireTwoFactorForm } from "@/components/admin/admins-forms";
import { Panel } from "@/components/admin/admin-ui";
import { SubmitButton } from "@/components/submit-button";
import { Icon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Sécurité" };

export default async function AdminSecurity() {
  const session = await requireAdmin();
  const me = session.admin;
  const [required, pending, admins, events] = await Promise.all([
    twoFactorRequired(),
    me.twoFactor ? null : pendingTwoFactor(session.userId),
    listAdmins(),
    adminJournal({ adminId: session.userId, limit: 60 }),
  ]);
  const mine = admins.find((a) => a.id === session.userId);
  const without = admins.filter((a) => !a.twoFactor);
  const logins = events.filter((e) => e.action.startsWith("2fa_")).slice(0, 10);

  return (
    <>
      <PageHeader title="Sécurité" subtitle="Protégez l'accès à l'espace gestionnaire" />
      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
        <Panel title="Ma double authentification">
          {me.twoFactor ? (
            <div className="space-y-4">
              <p className="flex items-start gap-2 text-sm text-emerald-900" data-testid="2fa-on">
                <Icon name="check" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                Active. Un code de votre téléphone est demandé à chaque nouvelle connexion. Il vous reste {mine?.recoveryLeft ?? 0} code{(mine?.recoveryLeft ?? 0) > 1 ? "s" : ""} de secours.
              </p>
              <RegenerateCodes />
              {!required && <DisableOwnTwoFactor />}
            </div>
          ) : pending ? (
            <TwoFactorSetup qrSvg={pending.qrSvg} secret={pending.secret} doneHref="/admin/securite" />
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-700">
                Avec la double authentification, votre mot de passe seul ne suffit plus : il faut aussi le code à 6 chiffres de votre téléphone. C&apos;est la meilleure protection de l&apos;espace qui voit toutes les entreprises et le chiffre d&apos;affaires.
              </p>
              <form action={startTwoFactorAction}>
                <SubmitButton pendingLabel="…">Activer la double authentification</SubmitButton>
              </form>
            </div>
          )}
        </Panel>

        {adminCan(me.role, "gestionnaires") && (
          <Panel title="Pour tous les gestionnaires">
            <p className="mb-3 text-sm text-slate-700">
              {required
                ? "La double authentification est exigée : un gestionnaire qui ne l'a pas doit l'activer avant d'entrer."
                : without.length
                  ? `${without.length} gestionnaire${without.length > 1 ? "s n'ont" : " n'a"} pas encore la double authentification : ${without.map((a) => a.fullName).join(", ")}.`
                  : "Tous les gestionnaires ont activé la double authentification."}
            </p>
            <RequireTwoFactorForm required={required} />
          </Panel>
        )}

        <Panel title="Mes dernières vérifications" className="xl:col-span-2">
          {logins.length === 0 ? (
            <p className="text-sm text-slate-500">Rien pour l&apos;instant.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {logins.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2">
                  <span className="flex-1">
                    {actionLabel(e.action)}
                    {e.detail && <span className="text-slate-500"> · {e.detail}</span>}
                  </span>
                  <span className="text-xs text-slate-500">{formatDateTime(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
