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

/** Menu de l'espace gestionnaire : colonne fixe sur ordinateur, bandeau défilant sur téléphone. */
export function AdminNav({ items }: { items: AdminNavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Espace gestionnaire" className="lg:sticky lg:top-20">
      <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {items.map((it) => {
          const on = active(path, it.href);
          return (
            <li key={it.href} className="shrink-0">
              <Link
                href={it.href}
                aria-current={on ? "page" : undefined}
                className={cx(
                  "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition",
                  on ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-200/70 active:bg-slate-200",
                )}
              >
                <Icon name={it.icon} className="size-[18px]" />
                <span className="whitespace-nowrap">{it.label}</span>
                {!!it.badge && (
                  <span className={cx("ml-auto rounded-full px-2 py-0.5 text-xs tabular-nums", on ? "bg-white/20" : "bg-amber-100 text-amber-800")}>{it.badge}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
