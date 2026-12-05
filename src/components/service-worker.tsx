"use client";

import { useEffect } from "react";

/** Au-delà, serveur et base se sont probablement mis en veille. */
const IDLE_MS = 4 * 60_000;

function wakeUp() {
  fetch("/api/reveil", { cache: "no-store", credentials: "same-origin", keepalive: true }).catch(() => {});
}

/**
 * Enregistre le service worker (production uniquement) et réveille le serveur quand
 * l'application revient au premier plan après une pause : le premier écran consulté
 * n'attend plus le démarrage à froid.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    if (location.pathname === "/connexion") wakeUp();
    let hiddenAt = document.visibilityState === "hidden" ? Date.now() : 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > IDLE_MS) wakeUp();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", wakeUp);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", wakeUp);
    };
  }, []);
  return null;
}

/** Vide les pages gardées en cache sur le téléphone (à la déconnexion). */
export async function clearOfflineCache() {
  try {
    navigator.serviceWorker?.controller?.postMessage("clear-cache");
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("pages-")).map((k) => caches.delete(k)));
    }
  } catch {
    // sans conséquence
  }
}
