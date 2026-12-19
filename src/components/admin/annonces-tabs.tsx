"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { cx } from "../ui";

export function AnnouncesTabs() {
  const path = usePathname();
  const tabs = [
    { href: "/admin/annonces", label: "Annonces" },
    { href: "/admin/segments", label: "Segments" },
  ];
  return (
    <nav aria-label="Annonces" className="mb-4 flex w-fit gap-1 rounded-xl bg-white p-1 ring-1 ring-line">
      {tabs.map((t) => {
        const on = path === t.href || path.startsWith(`${t.href}/`);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={cx("flex min-h-10 items-center rounded-lg px-5 text-sm font-bold", on ? "bg-glacier-950 text-white" : "text-slate-600")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
