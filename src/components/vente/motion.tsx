"use client";

/**
 * Animations de la page de vente, sans bibliothèque : IntersectionObserver et une variable CSS
 * de progression du défilement. Tout est coupé si le téléphone demande de réduire les animations.
 * Les états passent par des attributs data-* posés directement sur le DOM (pas de rendu React à chaque image).
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type Tag = "div" | "li" | "p" | "h2" | "h3" | "section" | "article" | "ul" | "ol";

/** Entre en se défloutant quand il arrive à l'écran, ressort flou quand on le dépasse. */
export function Reveal({
  as = "div",
  children,
  className = "",
  delay = 0,
  style,
  exit = true,
}: {
  as?: Tag;
  children: ReactNode;
  className?: string;
  delay?: number;
  style?: CSSProperties;
  /** false : reste visible une fois passé (cartes qui glissent par-dessus un élément fixe). */
  exit?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    const place = (top: number, bottom: number) => {
      if (bottom < 0) el.dataset.state = exit ? "after" : "in";
      else if (top > window.innerHeight) el.dataset.state = "before";
    };
    // Hors écran au chargement : on le cache sans transition, il entrera au défilement.
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight || r.bottom < 0) {
      el.dataset.instant = "";
      place(r.top, r.bottom);
      requestAnimationFrame(() => requestAnimationFrame(() => delete el.dataset.instant));
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) el.dataset.state = "in";
        else el.dataset.state = e.boundingClientRect.top > 0 ? "before" : exit ? "after" : "in";
      },
      { rootMargin: "-6% 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [exit]);
  // Même interface DOM pour toutes les balises proposées : on type comme un div.
  const Comp = as as "div";
  return (
    <Comp ref={ref as React.RefObject<HTMLDivElement>} className={`reveal ${className}`} data-state="in" style={{ ...style, "--d": `${delay}ms` } as CSSProperties}>
      {children}
    </Comp>
  );
}

/**
 * Pose --p (0 à 1) sur l'élément selon le défilement.
 * « through » : 0 quand le haut arrive en bas de l'écran, 1 quand le bas sort par le haut.
 * « exit » : 0 tant que le haut est visible en haut de page, 1 quand l'élément est sorti.
 */
export function ScrollScene({
  children,
  className = "",
  mode = "through",
  style,
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  mode?: "through" | "exit";
  style?: CSSProperties;
  as?: Tag;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = mode === "exit" ? -r.top / Math.max(1, r.height) : (vh - r.top) / (vh + r.height);
      el.style.setProperty("--p", Math.min(1, Math.max(0, p)).toFixed(4));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [mode]);
  const Comp = as as "div";
  return (
    <Comp ref={ref as React.RefObject<HTMLDivElement>} className={className} style={{ "--p": 0, ...style } as CSSProperties}>
      {children}
    </Comp>
  );
}

/** Halo lumineux qui suit le doigt ou la souris (cartes « verre »). */
export function Spotlight({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    el.addEventListener("pointermove", move);
    return () => el.removeEventListener("pointermove", move);
  }, []);
  return (
    <div ref={ref} className={`spotlight ${className}`}>
      {children}
    </div>
  );
}
