"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/link";
import { Icon, cx } from "../ui";

/**
 * Cloche avec la pastille des non-lues. Mise à jour au retour sur l'appli, à chaque
 * changement de page, toutes les 2 minutes, et dès qu'une notification arrive sur le téléphone.
 */
export function NotificationBell({ initial, tone = "dark", href = "/notifications" }: { initial: number; tone?: "dark" | "light"; href?: string }) {
  const [count, setCount] = useState(initial);
  const path = usePathname();

  useEffect(() => {
    let stop = false;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/notifications/compte", { cache: "no-store", credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { n: number } | null) => {
          if (!stop && j) setCount(j.n);
        })
        .catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 120_000);
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === "notification") refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [path]);

  const label = count ? `Notifications, ${count} non lue${count > 1 ? "s" : ""}` : "Notifications";
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      data-testid="bell"
      className={cx(
        "relative grid size-11 shrink-0 place-items-center rounded-full transition",
        tone === "dark" ? "text-white/90 active:bg-white/15" : "text-slate-600 hover:bg-slate-100 active:bg-slate-200",
      )}
    >
      <Icon name="bell" />
      {count > 0 && (
        <span
          data-testid="bell-count"
          className={cx(
            "absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold tabular-nums text-white ring-2",
            tone === "dark" ? "ring-glacier-950" : "ring-white",
          )}
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
