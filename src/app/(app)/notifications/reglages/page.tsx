import type { Metadata } from "next";
import { requireActiveSession } from "@/lib/session";
import { adminCan } from "@/lib/admin-roles";
import { typesFor } from "@/lib/notifications";
import { getNotificationPrefs, userDevices } from "@/server/notifications";
import { pushConfigured, vapidPublicKey } from "@/server/push";
import { mailConfig } from "@/server/mail";
import { unsubscribePushAction } from "../actions";
import { PushSetup } from "@/components/notifications/push-setup";
import { PrefsForm } from "@/components/notifications/prefs-form";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader, SectionTitle } from "@/components/ui";
import { formatDateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Réglages des notifications" };

export default async function NotificationSettings() {
  const session = await requireActiveSession();
  const [prefs, devices] = await Promise.all([getNotificationPrefs(session.userId), userDevices(session.userId)]);
  const role = session.admin?.role ?? (session.isPlatformAdmin ? "proprietaire" : null);
  const types = typesFor({ permissions: session.permissions, adminRole: role ? (cap) => adminCan(role, cap) : null, isOwner: session.role === "proprietaire" });
  return (
    <div className="max-w-3xl">
      <PageHeader title="Réglages des notifications" subtitle="Ce que vous recevez, et où" back="/notifications" />
      <SectionTitle>Cet appareil</SectionTitle>
      <PushSetup publicKey={pushConfigured() ? vapidPublicKey() : null} />
      {devices.length > 0 && (
        <>
          <SectionTitle>Mes appareils</SectionTitle>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" data-testid="devices">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="flex-1">
                  <b className="block">{d.device ?? "Appareil"}</b>
                  <span className="text-xs text-slate-500">
                    Ajouté le {formatDateTime(d.createdAt)}
                    {d.lastSuccessAt ? ` · dernière notification le ${formatDateTime(d.lastSuccessAt)}` : ""}
                  </span>
                </span>
                <form action={unsubscribePushAction.bind(null, d.id)}>
                  <SubmitButton variant="ghost" className="min-h-9 px-2 text-sm text-red-700" pendingLabel="…">
                    Retirer
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </>
      )}
      <SectionTitle>Alertes</SectionTitle>
      <p className="mb-3 text-sm text-slate-600">La cloche garde toujours toutes vos alertes. Choisissez en plus ce qui arrive sur votre téléphone{mailConfig() ? " ou par e-mail" : ""}.</p>
      <PrefsForm types={types} prefs={prefs} emailOn={!!mailConfig()} />
    </div>
  );
}
