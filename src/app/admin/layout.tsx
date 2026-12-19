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

  const unread = gated ? 0 : await unreadCount(session.userId, session.orgId);
  const initials = session.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  if (gated) {
    return (
      <>
        <header className="sticky top-0 z-30 bg-glacier-950 text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <div className="flex h-14 items-center gap-3 px-4">
            <Icon name="shield" />
            <p className="min-w-0 flex-1 truncate font-bold">Gestionnaire</p>
            <SignOutButton />
          </div>
        </header>
        <main className="mx-auto w-full max-w-md flex-1 px-4 pb-16 pt-8">{children}</main>
      </>
    );
  }

  return (
    <>
      {/* Tablette et ordinateur : colonne bleu nuit, comme l'application des entreprises. */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col bg-glacier-950 text-white md:flex lg:w-64" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="flex h-16 items-center justify-center gap-3 border-b border-white/10 lg:justify-start lg:px-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-copper-500">
            <Icon name="shield" className="size-5" />
          </span>
          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-[15px] font-bold leading-tight">Gestionnaire</p>
            <p className="text-xs text-glacier-300">ClimTerrain</p>
          </div>
        </div>
        <AdminNav items={items} variant="side" />
        {!admin?.twoFactor && (
          <Link href="/admin/securite" className="mx-3 mb-3 hidden rounded-lg bg-white/10 p-3 text-xs text-white/90 lg:block">
            <span className="block font-bold text-white">Protégez cet accès</span>
            Activez la double authentification.
          </Link>
        )}
        <div className="border-t border-white/10 p-2 lg:p-3">
          <div className="flex flex-col items-center gap-2 rounded-lg px-2 py-1.5 lg:flex-row lg:gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-glacier-800 text-sm font-bold" title={`${session.fullName}, ${ADMIN_ROLES[role].label}`}>
              {initials}
            </span>
            <div className="hidden min-w-0 flex-1 lg:block">
              <p className="truncate text-sm font-bold">{session.fullName}</p>
              <p className="truncate text-xs text-glacier-300">{ADMIN_ROLES[role].label}</p>
            </div>
            <SignOutButton />
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col md:pl-20 lg:pl-64">
        {/* Téléphone : en-tête bleu nuit et menu en bandeau. */}
        <header className="sticky top-0 z-30 md:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <div className="flex h-14 items-center gap-3 bg-glacier-950 px-4 text-white">
            <Icon name="shield" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold leading-tight">Gestionnaire</p>
              <p className="truncate text-xs text-glacier-300">
                {session.fullName} · {ADMIN_ROLES[role].label}
              </p>
            </div>
            <NotificationBell initial={unread} href="/admin/notifications" />
            <SignOutButton />
          </div>
          <AdminNav items={items} />
        </header>
        {/* Tablette et ordinateur : barre du haut avec la recherche d'entreprise. */}
        <div className="sticky top-0 z-30 hidden box-content h-16 items-center gap-4 border-b border-line bg-white px-6 md:flex lg:px-7 2xl:px-9" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <form action="/admin/entreprises" className="relative max-w-2xl flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              name="q"
              placeholder="Rechercher une entreprise, un e-mail, un téléphone…"
              aria-label="Rechercher une entreprise"
              className="h-10 w-full rounded-lg border border-line bg-surface pl-11 pr-3 text-[15px] focus:border-brand-500 focus:bg-white focus:outline-none"
            />
          </form>
          <div className="ml-auto flex items-center gap-2">
            <NotificationBell initial={unread} tone="light" href="/admin/notifications" />
            <Link href="/" className="flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 font-bold text-white hover:bg-brand-700">
              <Icon name="home" className="size-5" /> Mon espace
            </Link>
          </div>
        </div>
        <main className="w-full min-w-0 flex-1 px-4 pb-16 pt-4 md:px-6 md:pt-5 lg:px-7 2xl:px-9">{children}</main>
      </div>
    </>
  );
}
