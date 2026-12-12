"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { Icon, cx, type IconName } from "./ui";

const ITEMS: { href: string; label: string; icon: IconName; ready: boolean; match?: string[]; permission?: string; anyOf?: string[] }[] = [
  { href: "/tableau-de-bord", label: "Accueil", icon: "home", ready: true, match: ["/tableau-de-bord", "/pipeline", "/tresorerie"], anyOf: ["devis.voir", "factures.voir", "tresorerie.gerer", "chantiers.rentabilite"] },
  { href: "/planning", label: "Planning", icon: "calendar", ready: true, match: ["/planning", "/interventions"], anyOf: ["planning.tous", "interventions.realiser"] },
  { href: "/clients", label: "Clients", icon: "users", ready: true, match: ["/clients", "/sites"], permission: "clients.voir" },
  { href: "/devis", label: "Devis", icon: "doc", ready: true, match: ["/devis"], permission: "devis.voir" },
  { href: "/factures", label: "Factures", icon: "receipt", ready: true, match: ["/factures"], permission: "factures.voir" },
  { href: "/plus", label: "Plus", icon: "menu", ready: true, match: ["/plus", "/equipe", "/reglages", "/catalogue", "/fournisseurs", "/commandes", "/factures-achat", "/stock", "/parc", "/fluides", "/chantiers", "/relances", "/contrats"] },
];

export function BottomNav({ permissions }: { permissions: readonly string[] }) {
  const pathname = usePathname();
  let items = ITEMS.filter((i) => (!i.permission || permissions.includes(i.permission)) && (!i.anyOf || i.anyOf.some((p) => permissions.includes(p))));
  // Cinq onglets au plus : les factures passent alors dans « Plus » (et sur le tableau de bord).
  if (items.length > 5) {
    const dropped = items.find((i) => i.href === "/factures");
    items = items.filter((i) => i !== dropped).map((i) => (i.href === "/plus" && dropped ? { ...i, match: [...(i.match ?? []), ...(dropped.match ?? [])] } : i));
  }
  return (
    <nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/80 bg-white/75 shadow-[0_-10px_30px_-20px_rgb(11_116_168/0.35)] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto grid max-w-2xl" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const active = (item.match ?? [item.href]).some((m) => pathname === m || pathname.startsWith(`${m}/`));
          const content = (
            <>
              <Icon name={item.icon} className="size-6" />
              <span className="text-[11px] font-medium">{item.label}</span>
              {!item.ready && <span className="text-[10px] text-slate-400">bientôt</span>}
            </>
          );
          return (
            <li key={item.href}>
              {item.ready ? (
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx("flex h-16 flex-col items-center justify-center gap-0.5", active ? "text-brand-700" : "text-slate-500")}
                >
                  {content}
                </Link>
              ) : (
                <span aria-disabled className="flex h-16 flex-col items-center justify-center gap-0.5 text-slate-300">
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
