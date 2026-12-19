"use client";

import { useSyncExternalStore } from "react";
import { Icon, cx } from "../ui";

export type Banner = { id: string; kind: string; title: string; body: string; url: string | null; linkLabel: string | null };

const KEY = "climterrain:bandeaux-masques";

const EVENT = "climterrain:bandeaux";

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

/**
 * Bandeau d'annonce (maintenance…) en haut de l'appli. Masquable : le choix est gardé sur
 * l'appareil. Les messages de service restent visibles tant qu'ils sont en cours.
 */
export function AnnouncementBanners({ banners }: { banners: Banner[] }) {
  const raw = useSyncExternalStore(subscribe, read, () => "[]");
  let closed: string[] = [];
  try {
    closed = JSON.parse(raw) as string[];
  } catch {}
  const shown = banners.filter((b) => !closed.includes(b.id));
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col" data-testid="announcement-banner">
      {shown.map((b) => {
        const service = b.kind === "service";
        return (
          <div key={b.id} className={cx("border-b px-4 py-2.5 text-sm md:px-6 lg:px-8", service ? "border-red-200 bg-red-50 text-red-950" : "border-sky-200 bg-sky-50 text-sky-950")}>
            <div className="mx-auto flex max-w-2xl items-start gap-3 md:max-w-4xl lg:max-w-6xl">
              <Icon name={service ? "alert" : "bell"} className={cx("mt-0.5 size-4 shrink-0", service ? "text-red-600" : "text-sky-700")} />
              <p className="min-w-0 flex-1">
                <b>{b.title}</b> <span className="opacity-90">{b.body}</span>{" "}
                {b.url && (
                  <a href={b.url} target={b.url.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="font-bold underline">
                    {b.linkLabel || "En savoir plus"}
                  </a>
                )}
              </p>
              <button
                type="button"
                aria-label="Masquer ce bandeau"
                className="-m-1.5 grid size-8 shrink-0 place-items-center rounded-full hover:bg-black/5"
                onClick={() => {
                  try {
                    localStorage.setItem(KEY, JSON.stringify([...closed, b.id].slice(-30)));
                  } catch {}
                  window.dispatchEvent(new Event(EVENT));
                }}
              >
                <Icon name="x" className="size-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
