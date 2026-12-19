import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePlatformAdmin } from "@/lib/session";
import { ADMIN_ROLES, adminCan, type AdminCap } from "@/lib/admin-roles";
import { twoFactorRequired } from "@/server/admin-security";
import { adminStats } from "@/server/admin";
import { Icon } from "@/components/ui";
import { SignOutButton } from "@/components/sign-out-button";
import { AdminNav, type AdminNavItem } from "@/components/admin/admin-nav";
import { NotificationBell } from "@/components/notifications/bell";
import { unreadCount } from "@/server/notifications";

export const metadata: Metadata = { title: { default: "Espace gestionnaire", template: "%s · Gestionnaire" }, robots: { index: false } };

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const session = await requirePlatformAdmin();
  const admin = session.admin;
  const required = await twoFactorRequired();
  // Double authentification à vérifier (ou à activer si elle est exigée) : seule la page de
  // vérification est accessible, sans menu.
  const gated = !admin || (admin.twoFactor && !admin.verified) || (!admin.twoFactor && required);
  const role = admin?.role ?? "proprietaire";

  let items: AdminNavItem[] = [];
  if (!gated) {
    const stats = await adminStats({ userId: session.userId, isPlatformAdmin: true });
    const all: (AdminNavItem & { cap?: AdminCap })[] = [
      { href: "/admin", label: "Tableau de bord", icon: "chart", cap: "entreprises" },
      { href: "/admin/data", label: "Data", icon: "funnel", cap: "data" },
      { href: "/admin/entreprises", label: "Entreprises", icon: "building", cap: "entreprises", badge: stats.enAttente },
      { href: "/admin/abonnements", label: "Abonnements", icon: "wallet", cap: "abonnements" },
      { href: "/admin/annonces", label: "Annonces", icon: "bell", cap: "annonces" },
      { href: "/admin/prospection", label: "Prospection", icon: "users", cap: "prospection" },
      { href: "/admin/journal", label: "Journal", icon: "timeline", cap: "entreprises" },
      { href: "/admin/gestionnaires", label: "Gestionnaires", icon: "users", cap: "gestionnaires" },
      { href: "/admin/securite", label: "Sécurité", icon: "key" },
      { href: "/admin/demo", label: "Démo", icon: "eye", cap: "demo" },
    ];
    items = all.filter((i) => !i.cap || adminCan(role, i.cap)).map((i) => ({ href: i.href, label: i.label, icon: i.icon, badge: i.badge }));
  }

  return (
    <>
      <header className="sticky top-0 z-30 bg-slate-900 text-white shadow" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
          <Icon name="shield" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold leading-tight">Gestionnaire</p>
            <p className="truncate text-xs text-white/70">
              {session.fullName} · {ADMIN_ROLES[role].label}
            </p>
          </div>
          {!gated && <NotificationBell initial={await unreadCount(session.userId, session.orgId)} href="/admin/notifications" />}
          <Link href="/" className="rounded-full px-3 py-2 text-sm font-bold text-white/90 active:bg-white/15">
            Mon espace
          </Link>
          <SignOutButton />
        </div>
      </header>
      {gated ? (
        <main className="mx-auto w-full max-w-md flex-1 px-4 pb-16 pt-8">{children}</main>
      ) : (
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 pt-4 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
          <aside className="mb-4 lg:mb-0">
            <AdminNav items={items} />
            {!admin?.twoFactor && (
              <Link href="/admin/securite" className="mt-3 hidden rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200 lg:block">
                <span className="block font-bold">Protégez cet accès</span>
                Activez la double authentification.
              </Link>
            )}
          </aside>
          <main className="min-w-0">{children}</main>
        </div>
      )}
    </>
  );
}
