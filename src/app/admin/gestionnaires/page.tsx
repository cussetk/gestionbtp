import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { ADMIN_ROLES } from "@/lib/admin-roles";
import { listAdmins } from "@/server/admin-security";
import { formatDateTime } from "@/lib/dates";
import { AddAdminForm, AdminRowActions } from "@/components/admin/admins-forms";
import { Panel } from "@/components/admin/admin-ui";
import { Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Gestionnaires" };

export default async function AdminManagers() {
  const session = await requireAdmin("gestionnaires");
  const admins = await listAdmins();
  return (
    <>
      <PageHeader title="Gestionnaires" subtitle="Les personnes qui ont accès à cet espace, et ce qu'elles peuvent faire" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" data-testid="admins">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {a.fullName}
                  {a.id === session.userId && <span className="font-normal text-slate-500"> (vous)</span>}
                </p>
                <p className="truncate text-sm text-slate-600">{a.email}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">{ADMIN_ROLES[a.role].label}</span>
                  <span className={cx("flex items-center gap-1 font-medium", a.twoFactor ? "text-emerald-700" : "text-amber-700")}>
                    <Icon name={a.twoFactor ? "check" : "alert"} className="size-3.5" />
                    {a.twoFactor ? `2FA active · ${a.recoveryLeft} code${a.recoveryLeft > 1 ? "s" : ""} de secours` : "Sans double authentification"}
                  </span>
                  <span className="text-slate-500">{a.lastLoginAt ? `Connecté le ${formatDateTime(a.lastLoginAt)}` : "Jamais connecté"}</span>
                </p>
              </div>
              <AdminRowActions userId={a.id} role={a.role} twoFactor={!!a.twoFactor} self={a.id === session.userId} />
            </li>
          ))}
        </ul>
        <div className="space-y-4">
          <Panel title="Ajouter un gestionnaire">
            <p className="mb-3 text-sm text-slate-600">La personne doit déjà avoir un compte ClimTerrain (par exemple invitée dans l&apos;espace de démo).</p>
            <AddAdminForm />
          </Panel>
          <Panel title="Rôles">
            <dl className="space-y-2 text-sm">
              {Object.values(ADMIN_ROLES).map((r) => (
                <div key={r.label}>
                  <dt className="font-bold">{r.label}</dt>
                  <dd className="text-slate-600">{r.hint}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}
