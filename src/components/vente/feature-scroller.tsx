"use client";

/**
 * Fonctions principales : le téléphone reste fixe pendant que les textes défilent ; à chaque point,
 * la caméra change d'angle et l'écran bascule en 3D vers la capture correspondante.
 */
import { useEffect, useRef } from "react";
import { PhoneFrame, Screen } from "./phone";
import { Reveal } from "./motion";

export type Feature = { img: string; alt: string; title: string; text: string; points: string[]; tag?: string };

export function FeatureScroller({ features }: { features: Feature[] }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const steps = Array.from(el.querySelectorAll<HTMLElement>("[data-step]"));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) el.dataset.active = (e.target as HTMLElement).dataset.step;
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    steps.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  return (
    <div ref={root} data-active="0" className="feature-scroller relative lg:grid lg:grid-cols-2 lg:gap-16">
      <div className="sticky top-[4.25rem] z-0 flex h-[52svh] items-start justify-center pt-4 lg:top-24 lg:h-[calc(100svh-8rem)] lg:items-center lg:pt-0">
        <div className="camera relative w-[min(13rem,48vw)] lg:w-[19rem]">
          <span className="phone-halo" aria-hidden="true" />
          <PhoneFrame>
            {features.map((f, i) => (
              <div key={f.img} className="fs-screen absolute inset-0" data-i={i}>
                <Screen src={f.img} alt={f.alt} />
              </div>
            ))}
          </PhoneFrame>
        </div>
      </div>
      <ol className="relative z-20 -mt-[16svh] lg:mt-0">
        {features.map((f, i) => (
          <li key={f.title} data-step={i} className="flex min-h-[78svh] items-end pb-6 lg:min-h-[86svh] lg:items-center lg:pb-0">
            <Reveal exit={false} className="glass w-full rounded-3xl p-5 shadow-[0_-20px_60px_-10px_rgba(7,20,28,0.9)] max-lg:bg-[#0b2230] lg:p-8">
              <p className="font-display text-lg font-semibold text-copper-300">
                {String(i + 1).padStart(2, "0")} / {String(features.length).padStart(2, "0")}
                {f.tag && <span className="ml-3 rounded-full bg-white/10 px-2 py-0.5 text-sm text-white">{f.tag}</span>}
              </p>
              <h3 className="mt-2 font-display text-[2rem] font-bold leading-[1.05] text-white lg:text-4xl">{f.title}</h3>
              <p className="mt-3 leading-relaxed text-white/80 lg:text-lg">{f.text}</p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {f.points.map((p) => (
                  <li key={p} className="rounded-full bg-white/[0.08] px-3 py-1 text-sm font-bold text-white ring-1 ring-white/15">
                    {p}
                  </li>
                ))}
              </ul>
            </Reveal>
          </li>
        ))}
      </ol>
    </div>
  );
}
