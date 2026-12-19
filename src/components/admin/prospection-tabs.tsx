"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon, cx } from "../ui";

const TABS = [
  { href: "/admin/prospection", label: "Pilotage" },
  { href: "/admin/prospection/pipeline", label: "Pipeline" },
  { href: "/admin/prospection/liste", label: "Prospects" },
  { href: "/admin/prospection/modeles", label: "Messages" },
  { href: "/admin/prospection/importer", label: "Importer" },
];

export function ProspectionTabs() {
  const path = usePathname();
  return (
    <div className="mb-4 flex items-center gap-2">
      <nav aria-label="Prospection" className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-line">
        {TABS.map((t) => {
          const on = t.href === "/admin/prospection" ? path === t.href : path.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={cx("flex min-h-10 items-center justify-center whitespace-nowrap rounded-lg px-4 text-sm font-bold", on ? "bg-glacier-950 text-white" : "text-slate-600")}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
      <Link href="/admin/prospection/nouveau" className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white shadow-sm active:bg-brand-700">
        <Icon name="plus" className="size-5" />
        <span className="max-sm:sr-only">Prospect</span>
      </Link>
    </div>
  );
}
