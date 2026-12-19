import type { Metadata } from "next";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { listNotifications } from "@/server/notifications";
import { NotificationList } from "@/components/notifications/notification-list";
import { EmptyState, Icon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Notifications" };

/** Les alertes du gestionnaire (et celles de son entreprise), depuis l'espace gestionnaire. */
export default async function AdminNotifications() {
  const session = await requireAdmin();
  const list = await listNotifications(session.userId, session.orgId, { limit: 100 });
  return (
    <>
      <PageHeader
        title="Notifications"
        action={
          <Link href="/notifications/reglages" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-brand-700 hover:bg-brand-50">
            <Icon name="settings" className="size-4" /> Réglages
          </Link>
        }
      />
      {list.length === 0 ? <EmptyState title="Aucune notification pour l'instant" /> : <NotificationList list={list} tz="America/Guadeloupe" />}
    </>
  );
}
