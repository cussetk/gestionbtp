"use client";

import { useEffect, useRef } from "react";
import { euros } from "@/lib/catalog";

type Kind = "euros" | "int" | "pct";

function format(v: number, kind: Kind): string {
  if (kind === "euros") return euros(v);
  if (kind === "pct") return `${v} %`;
  return String(v);
}

/**
 * Chiffre qui défile jusqu'à sa valeur à l'affichage (0,8 s). Le serveur rend déjà la valeur finale :
 * sans JavaScript, ou si l'appareil demande moins de mouvement, rien ne bouge.
 */
export function CountUp({ value, kind }: { value: number; kind: Kind }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || value === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / 800, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(Math.round(value * eased), kind);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = format(value, kind);
    };
  }, [value, kind]);
  return (
    <span ref={ref} className="tabular-nums">
      {format(value, kind)}
    </span>
  );
}
