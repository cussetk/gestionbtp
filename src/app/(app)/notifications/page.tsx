import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession } from "@/lib/session";
import { listNotifications } from "@/server/notifications";
import { pushConfigured, vapidPublicKey } from "@/server/push";
import { markAllReadAction } from "./actions";
import { PushSetup } from "@/components/notifications/push-setup";
import { SubmitButton } from "@/components/submit-button";
import { EmptyState, Icon, PageHeader } from "@/components/ui";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const session = await requireActiveSession();
  const list = await listNotifications(session.userId, session.orgId, { limit: 100 });
  const unread = list.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} non lue${unread > 1 ? "s" : ""}` : "Tout est lu"}
        action={
          <Link href="/notifications/reglages" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-brand-700 hover:bg-brand-50">
            <Icon name="settings" className="size-4" /> Réglages
          </Link>
        }
      />
      {pushConfigured() && (
        <div className="mb-4">
          <PushSetup publicKey={vapidPublicKey()} compact />
        </div>
      )}
      {list.length === 0 ? (
        <EmptyState title="Aucune notification pour l'instant">Les nouvelles interventions, devis signés, congés à valider et rappels arriveront ici.</EmptyState>
      ) : (
        <>
          {unread > 0 && (
            <form action={markAllReadAction} className="mb-2 flex justify-end">
              <SubmitButton variant="ghost" className="min-h-10 px-3 text-sm" pendingLabel="…">
                Tout marquer comme lu
              </SubmitButton>
            </form>
          )}
          <NotificationList list={list} tz={session.orgTimezone} />
        </>
      )}
    </>
  );
}
