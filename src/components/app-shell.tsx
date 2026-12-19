"use client";

import Link from "@/components/link";
import { NotificationBell } from "./notifications/bell";
import Form from "next/form";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { APP_NAME } from "@/lib/config";
import { isActive, type NavSection } from "@/lib/navigation";
import { Icon, cx, type IconName } from "./ui";
import { SignOutButton } from "./sign-out-button";

export type ShellUser = {
  fullName: string;
  roleLabel: string;
  orgName: string;
  isDemo: boolean;
  isPlatformAdmin: boolean;
  canCreateClient: boolean;
  canManageTeam: boolean;
  canCreateItem: boolean;
  canCreateQuote: boolean;
  canCreateInvoice: boolean;
  canManageSuppliers: boolean;
  canCreateIntervention: boolean;
  canEditParc: boolean;
  canManageContracts: boolean;
  /** Notifications non lues (pastille de la cloche). */
  unread: number;
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/**
 * Menu latéral. Tablette (à partir de 768 px) : rail compact, icône et libellé court.
 * Ordinateur et tablette en paysage (à partir de 1024 px) : menu complet.
 */
export function Sidebar({ nav, user }: { nav: NavSection[]; user: ShellUser }) {
  const pathname = usePathname();
  return (
    <aside
      className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col bg-glacier-950 text-white md:flex lg:w-64"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="flex h-16 items-center justify-center gap-3 border-b border-white/10 lg:justify-start lg:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-600">
          <Icon name="drop" className="size-5" />
        </span>
        <div className="hidden min-w-0 lg:block">
          <p className="truncate text-[15px] font-bold leading-tight">{user.orgName}</p>
          {user.isDemo ? <p className="text-xs font-bold text-amber-300">Espace de démonstration</p> : <p className="text-xs text-glacier-300">{APP_NAME}</p>}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-1.5 py-3 lg:px-3 lg:py-4" aria-label="Navigation principale">
        {nav.map((section, i) => (
          <div key={section.label} className={cx("mb-2 lg:mb-5", i > 0 && "border-t border-white/10 pt-2 lg:border-0 lg:pt-0")}>
            <p className="mb-1 hidden px-3 text-xs font-bold text-glacier-300 lg:block">{section.label}</p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(item, pathname);
                const content = (
                  <>
                    <Icon name={item.icon} className="size-5 shrink-0 lg:size-[18px]" />
                    <span className="w-full truncate lg:hidden">{item.short ?? item.label}</span>
                    <span className="hidden flex-1 truncate lg:block">{item.label}</span>
                    {!item.ready && <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-glacier-300 lg:inline">bientôt</span>}
                  </>
                );
                return (
                  <li key={item.href}>
                    {item.ready ? (
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        title={item.label}
                        className={cx(
                          "relative flex h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-[11px] leading-tight transition-colors lg:h-10 lg:flex-row lg:gap-3 lg:px-3 lg:text-left lg:text-[15px]",
                          active ? "bg-glacier-800 font-bold text-white" : "text-white/80 hover:bg-glacier-900 hover:text-white",
                        )}
                      >
                        {active && <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-copper-500" />}
                        {content}
                      </Link>
                    ) : (
                      <span
                        aria-disabled
                        className="flex h-14 cursor-default flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-[11px] text-white/35 lg:h-10 lg:flex-row lg:gap-3 lg:px-3 lg:text-left lg:text-[15px]"
                      >
                        {content}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-2 lg:p-3">
        {user.isPlatformAdmin && (
          <Link
            href="/admin"
            title="Espace gestionnaire"
            className="mb-2 flex h-10 items-center justify-center gap-3 rounded-lg px-3 text-[15px] text-white/80 hover:bg-glacier-900 hover:text-white lg:justify-start"
          >
            <Icon name="shield" className="size-5 lg:size-[18px]" /> <span className="hidden lg:inline">Espace gestionnaire</span>
          </Link>
        )}
        <div className="flex flex-col items-center gap-2 rounded-lg px-2 py-1.5 lg:flex-row lg:gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-glacier-800 text-sm font-bold" title={`${user.fullName}, ${user.roleLabel}`}>
            {initials(user.fullName)}
          </span>
          <div className="hidden min-w-0 flex-1 lg:block">
            <p className="truncate text-sm font-bold">{user.fullName}</p>
            <p className="truncate text-xs text-glacier-300">{user.roleLabel}</p>
          </div>
          <SignOutButton />
        </div>
      </div>
    </aside>
  );
}

type CreateEntry = { href: string; label: string; icon: IconName; ready: boolean; show: boolean };

/** Bouton « Créer » : accès direct aux créations, depuis n'importe quelle page. */
function CreateMenu({ user }: { user: ShellUser }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);
  const entries: CreateEntry[] = [
    { href: "/clients/nouveau", label: "Client", icon: "user", ready: true, show: user.canCreateClient },
    { href: "/devis/nouveau", label: "Devis", icon: "doc", ready: true, show: user.canCreateQuote },
    { href: "/factures/nouveau", label: "Facture", icon: "receipt", ready: true, show: user.canCreateInvoice },
    { href: "/interventions/nouvelle", label: "Intervention", icon: "calendar", ready: true, show: user.canCreateIntervention },
    { href: "/parc/nouveau", label: "Équipement", icon: "box", ready: true, show: user.canEditParc },
    { href: "/contrats/nouveau", label: "Contrat d'entretien", icon: "clock", ready: true, show: user.canManageContracts },
    { href: "/catalogue/nouveau", label: "Article du catalogue", icon: "tag", ready: true, show: user.canCreateItem },
    { href: "/commandes/nouvelle", label: "Bon de commande", icon: "truck", ready: true, show: user.canManageSuppliers },
    { href: "/factures-achat/nouvelle", label: "Facture d'achat", icon: "receipt", ready: true, show: user.canManageSuppliers },
    { href: "/fournisseurs/nouveau", label: "Fournisseur", icon: "building", ready: true, show: user.canManageSuppliers },
    { href: "/equipe/inviter", label: "Membre de l'équipe", icon: "users", ready: true, show: user.canManageTeam },
  ];
  return (
    <details ref={ref} className="relative">
      <summary className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-lg bg-brand-600 px-4 font-bold text-white hover:bg-brand-700 [&::-webkit-details-marker]:hidden">
        <Icon name="plus" className="size-5" /> Créer
      </summary>
      <ul className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200">
        {entries
          .filter((e) => e.show)
          .map((e) => (
            <li key={e.label}>
              {e.ready ? (
                <Link href={e.href} className="flex h-10 items-center gap-3 px-4 text-[15px] hover:bg-slate-50">
                  <Icon name={e.icon} className="size-[18px] text-slate-500" /> {e.label}
                </Link>
              ) : (
                <span className="flex h-10 items-center gap-3 px-4 text-[15px] text-slate-400">
                  <Icon name={e.icon} className="size-[18px]" /> {e.label}
                  <span className="ml-auto text-xs">bientôt</span>
                </span>
              )}
            </li>
          ))}
      </ul>
    </details>
  );
}

/** Barre du haut sur ordinateur : recherche et création. */
export function TopBar({ user }: { user: ShellUser }) {
  return (
    <div
      className="glass-bar sticky top-0 z-30 hidden box-content h-16 items-center gap-4 border-b border-white/80 px-6 shadow-[0_10px_30px_-24px_rgb(11_116_168/0.4)] md:flex lg:px-8"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <Form action="/clients" className="relative max-w-xl flex-1">
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          name="q"
          placeholder="Rechercher un client, un téléphone, une adresse…"
          aria-label="Rechercher"
          className="h-10 w-full rounded-lg border border-slate-200 bg-surface pl-11 pr-3 text-[15px] focus:border-brand-500 focus:bg-white focus:outline-none"
        />
      </Form>
      <div className="ml-auto flex items-center gap-2">
        <NotificationBell initial={user.unread} tone="light" />
        <CreateMenu user={user} />
      </div>
    </div>
  );
}

/** En-tête sur téléphone. */
export function MobileHeader({ user }: { user: ShellUser }) {
  return (
    <header className="sticky top-0 z-30 bg-glacier-950 text-white md:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex h-14 items-center gap-3 px-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-bold leading-tight">
            <span className="truncate">{user.orgName}</span>
            {user.isDemo && <span className="shrink-0 rounded-full bg-amber-300 px-2 py-px text-[11px] font-bold text-amber-950">Démo</span>}
          </p>
          <p className="truncate text-xs text-glacier-300">
            {user.fullName}, {user.roleLabel.toLowerCase()}
          </p>
        </div>
        <NotificationBell initial={user.unread} />
        {user.isPlatformAdmin && (
          <Link href="/admin" aria-label="Espace gestionnaire" className="grid size-11 place-items-center rounded-full text-white/90 active:bg-white/15">
            <Icon name="shield" />
          </Link>
        )}
        <SignOutButton />
      </div>
    </header>
  );
}
