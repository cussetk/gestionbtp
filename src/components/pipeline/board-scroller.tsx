"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, cx } from "../ui";

/**
 * Défilement horizontal du pipeline, pensé aussi pour la souris : boutons ← →,
 * accès direct à une colonne, flèches du clavier et barre de défilement bien visible.
 */
export function BoardScroller({ stages, children }: { stages: { key: string; label: string; count: number }[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  function measure() {
    const el = ref.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function step(dir: 1 | -1) {
    const el = ref.current;
    if (!el) return;
    const col = el.querySelector("section");
    const w = col ? col.getBoundingClientRect().width + 12 : 300;
    el.scrollBy({ left: dir * w, behavior: "smooth" });
  }

  function jump(key: string) {
    const el = ref.current;
    const col = el?.querySelector<HTMLElement>(`#${CSS.escape(key)}`);
    if (!el || !col) return;
    el.scrollTo({ left: col.offsetLeft - el.offsetLeft - 4, behavior: "smooth" });
  }

  const arrow = "grid size-11 place-items-center rounded-full bg-white text-ink shadow-sm ring-1 ring-slate-200 hover:bg-brand-50 hover:ring-brand-300 disabled:opacity-35 disabled:hover:bg-white";

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <nav aria-label="Aller à une colonne" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
          {stages.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => jump(s.key)}
              className="min-h-9 shrink-0 rounded-full bg-white px-3 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-brand-50 hover:text-brand-800 hover:ring-brand-300"
            >
              {s.label} <span className="tabular-nums text-slate-500">{s.count}</span>
            </button>
          ))}
        </nav>
        <div className="hidden shrink-0 gap-2 sm:flex">
          <button type="button" className={arrow} onClick={() => step(-1)} disabled={edge.start} aria-label="Colonne précédente" data-testid="pipeline-prev">
            <Icon name="back" />
          </button>
          <button type="button" className={arrow} onClick={() => step(1)} disabled={edge.end} aria-label="Colonne suivante" data-testid="pipeline-next">
            <Icon name="chevron" />
          </button>
        </div>
      </div>
      <div
        ref={ref}
        onScroll={measure}
        tabIndex={0}
        aria-label="Colonnes du pipeline (flèches gauche et droite pour défiler)"
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            step(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            step(-1);
          }
        }}
        className={cx("scroll-x-visible -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-400 lg:mx-0 lg:px-0")}
        data-testid="pipeline-board"
      >
        {children}
      </div>
    </div>
  );
}
