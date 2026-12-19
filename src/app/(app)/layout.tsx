import { requireActiveSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { visibleNav } from "@/lib/navigation";
import { BottomNav } from "@/components/app-nav";
import { MobileHeader, Sidebar, TopBar, type ShellUser } from "@/components/app-shell";
import Link from "@/components/link";
import { unreadCount } from "@/server/notifications";
import { activeBanners } from "@/server/announcements";
import { AnnouncementBanners } from "@/components/notifications/announcement-banner";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requireActiveSession();
  const user: ShellUser = {
    fullName: session.fullName,
    roleLabel: session.role === "proprietaire" ? "Propriétaire" : (session.title ?? "Membre"),
    orgName: session.orgName,
    isDemo: session.isDemo,
    isPlatformAdmin: session.isPlatformAdmin,
    canCreateClient: can(session, "clients.modifier"),
    canManageTeam: can(session, "equipe.gerer"),
    canCreateItem: can(session, "catalogue.modifier"),
    canCreateQuote: can(session, "devis.modifier"),
    canCreateInvoice: can(session, "factures.emettre"),
    canManageSuppliers: can(session, "achats.gerer"),
    canCreateIntervention: can(session, "planning.tous") || can(session, "interventions.realiser"),
    canEditParc: can(session, "parc.modifier"),
    canManageContracts: can(session, "contrats.gerer"),
    unread: await unreadCount(session.userId, session.orgId),
  };
  const banners = await activeBanners(session.userId);
  return (
    <>
      <Sidebar nav={visibleNav(session.permissions)} user={user} />
      <div className="app-light flex min-h-dvh flex-col md:pl-20 lg:pl-64">
        <MobileHeader user={user} />
        <TopBar user={user} />
        <AnnouncementBanners banners={banners} />
        {session.trial.kind === "running" && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950 md:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span>
                Essai gratuit : {session.trial.daysLeft === 0 ? "dernier jour" : session.trial.daysLeft === 1 ? "plus qu'un jour" : `${session.trial.daysLeft} jours restants`}
              </span>
              <Link href="/abonnement" className="font-bold underline">
                {session.subscribeRequestedAt ? "Demande d'abonnement envoyée" : "Continuer après l'essai"}
              </Link>
            </div>
          </div>
        )}
        {/* Toute la largeur utile, quel que soit l'écran : chaque page range son contenu en colonnes (pas de bande vide). */}
        <main className="w-full min-w-0 flex-1 px-4 pb-40 pt-4 md:px-6 md:pb-16 md:pt-5 lg:px-7 2xl:px-9">{children}</main>
      </div>
      <BottomNav permissions={session.permissions} />
    </>
  );
}
