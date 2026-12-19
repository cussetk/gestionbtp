"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon, cx, type IconName } from "../ui";

export type AdminNavItem = { href: string; label: string; icon: IconName; badge?: number };

function active(path: string, href: string) {
  if (href === "/admin") return path === "/admin";
  if (href === "/admin/entreprises") return path === href || /^\/admin\/[0-9a-f-]{36}/.test(path);
  if (href === "/admin/annonces") return path.startsWith("/admin/annonces") || path.startsWith("/admin/segments");
  return path === href || path.startsWith(`${href}/`);
}

/**
 * Menu de l'espace gestionnaire (refonte v1).
 * « side » : colonne bleu nuit, rail compact sur tablette, menu complet sur ordinateur, repère cuivre.
 * « bar » : bandeau défilant sous l'en-tête, sur téléphone.
 */
export function AdminNav({ items, variant = "bar" }: { items: AdminNavItem[]; variant?: "side" | "bar" }) {
  const path = usePathname();
  if (variant === "side") {
    return (
      <nav aria-label="Espace gestionnaire" className="flex-1 overflow-y-auto px-1.5 py-3 lg:px-3 lg:py-4">
        <ul className="space-y-0.5">
          {items.map((it) => {
            const on = active(path, it.href);
            return (
              <li key={it.href}>
                <Link
                  href={it.href}
                  aria-current={on ? "page" : undefined}
                  title={it.label}
                  className={cx(
                    "relative flex h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-[11px] leading-tight transition-colors lg:h-10 lg:flex-row lg:gap-3 lg:px-3 lg:text-left lg:text-[15px]",
                    on ? "bg-glacier-800 font-bold text-white" : "text-white/80 hover:bg-glacier-900 hover:text-white",
                  )}
                >
                  {on && <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-copper-500" />}
                  <Icon name={it.icon} className="size-5 shrink-0 lg:size-[18px]" />
                  <span className="w-full truncate lg:flex-1">{it.label}</span>
                  {!!it.badge && (
                    <span className="absolute right-1 top-1 rounded-md bg-warn-fill px-1.5 text-[11px] font-bold leading-5 text-white tabular-nums lg:static">{it.badge}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }
  return (
    <nav aria-label="Espace gestionnaire" className="border-b border-line bg-white">
      <ul className="flex gap-1 overflow-x-auto px-3 py-2">
        {items.map((it) => {
          const on = active(path, it.href);
          return (
            <li key={it.href} className="shrink-0">
              <Link
                href={it.href}
                aria-current={on ? "page" : undefined}
                className={cx("flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-bold", on ? "bg-glacier-950 text-white" : "text-slate-600 active:bg-slate-100")}
              >
                <Icon name={it.icon} className="size-4" />
                <span className="whitespace-nowrap">{it.label}</span>
                {!!it.badge && <span className="rounded-md bg-warn-fill px-1.5 text-xs leading-5 text-white tabular-nums">{it.badge}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
