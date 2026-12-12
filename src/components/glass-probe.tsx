"use client";

import { useEffect } from "react";

/** Mémoire de la décision, par appareil (navigateur). */
export const GLASS_KEY = "ct-glass";
const LITE_DAYS = 30;
const FULL_DAYS = 7;

/**
 * Script exécuté avant l'affichage (dans <body>, en premier) : applique tout de suite le mode
 * sans flou déjà décidé, ou le choisit d'emblée pour un appareil très modeste / en économie de données.
 */
export const GLASS_BOOT = `(function(){try{
var d=document.documentElement,n=navigator,s=JSON.parse(localStorage.getItem("${GLASS_KEY}")||"null");
if(s&&s.mode==="lite"&&Date.now()-s.at<${LITE_DAYS}*864e5){d.dataset.glass="lite";return;}
if((n.deviceMemory&&n.deviceMemory<=2)||(n.connection&&n.connection.saveData)){d.dataset.glass="lite";}
}catch(e){}})();`;

type Stored = { mode: "lite" | "full"; at: number };

function read(): Stored | null {
  try {
    return JSON.parse(localStorage.getItem(GLASS_KEY) ?? "null") as Stored | null;
  } catch {
    return null;
  }
}

function save(mode: Stored["mode"]) {
  try {
    localStorage.setItem(GLASS_KEY, JSON.stringify({ mode, at: Date.now() }));
  } catch {
    // Stockage indisponible (navigation privée) : la décision vaut pour cette visite.
  }
}

/**
 * Mesure la fluidité au premier défilement : si plus d'une image sur quatre met plus de 34 ms
 * (moins de 30 images par seconde), l'appareil passe en mode sans flou et s'en souvient 30 jours.
 * Un appareil fluide est re-mesuré au bout de 7 jours.
 */
export function GlassProbe() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.glass === "lite") return;
    const stored = read();
    if (stored?.mode === "full" && Date.now() - stored.at < FULL_DAYS * 864e5) return;

    let frames = 0;
    let slow = 0;
    let last = 0;
    let raf = 0;
    let sampling = false;
    let stopAt = 0;

    const tick = (now: number) => {
      if (last) {
        frames++;
        if (now - last > 34) slow++;
      }
      last = now;
      if (now < stopAt) raf = requestAnimationFrame(tick);
      else finish();
    };
    const finish = () => {
      sampling = false;
      if (frames < 30) return; // pas assez d'images mesurées : on réessaiera au prochain défilement
      window.removeEventListener("scroll", onScroll);
      if (slow / frames > 0.25) {
        root.dataset.glass = "lite";
        save("lite");
      } else save("full");
    };
    const onScroll = () => {
      if (sampling) {
        stopAt = performance.now() + 600; // on mesure tant que ça défile
        return;
      }
      sampling = true;
      last = 0;
      stopAt = performance.now() + 2000;
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
