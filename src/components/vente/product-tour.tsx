"use client";

/**
 * Deuxième écran : la vidéo de présentation (VSL) si elle existe, sinon une visite animée
 * des vrais écrans, qui tourne seule comme une vidéo (toucher pour mettre en pause).
 */
import { useEffect, useRef, useState } from "react";
import { PhoneFrame, Screen } from "./phone";

export type TourStep = { img: string; alt: string; caption: string };

const STEP_MS = 3400;

export function ProductTour({ steps, videoSrc, poster }: { steps: TourStep[]; videoSrc?: string; poster?: string }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const visible = useRef(false);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      visible.current = e.isIntersecting;
    });
    io.observe(el);
    const t = window.setInterval(() => {
      if (visible.current && !paused && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setI((n) => (n + 1) % steps.length);
    }, STEP_MS);
    return () => {
      io.disconnect();
      window.clearInterval(t);
    };
  }, [paused, steps.length]);

  if (videoSrc) {
    return (
      <div className="vsl-stage edge-glow overflow-hidden rounded-3xl">
        <video className="aspect-video w-full bg-black" src={videoSrc} poster={poster || undefined} controls playsInline preload="none" />
      </div>
    );
  }

  return (
    <div
      ref={stage}
      className="vsl-stage edge-glow relative overflow-hidden rounded-3xl"
      data-paused={paused ? "" : undefined}
      onClick={() => setPaused((p) => !p)}
      role="group"
      aria-label="Visite animée de ClimTerrain"
    >
      <div className="relative grid aspect-[4/5] grid-rows-[auto_1fr] p-5 sm:aspect-video sm:grid-cols-[1fr_auto] sm:grid-rows-1 sm:items-center sm:gap-8 sm:p-10">
        <div className="tour-bars absolute inset-x-5 top-4 flex gap-1.5 sm:inset-x-10">
          {steps.map((s, k) => (
            <span key={s.img} className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
              <span className={`block h-full rounded-full bg-white ${k < i ? "w-full" : k === i ? "tour-fill" : "w-0"}`} style={k === i ? { animationDuration: `${STEP_MS}ms` } : undefined} />
            </span>
          ))}
        </div>
        <div className="relative mt-6 min-h-[5.5rem] sm:mt-0 sm:min-h-0">
          {steps.map((s, k) => (
            <p
              key={s.caption}
              aria-hidden={k !== i}
              className={`tour-caption font-display text-[1.9rem] font-bold leading-[1.05] text-white sm:text-5xl ${k === i ? "is-on" : ""} ${k === i ? "" : "absolute inset-x-0 top-0"}`}
            >
              {s.caption}
            </p>
          ))}
        </div>
        <div className="tour-camera relative mx-auto h-full max-h-full w-auto self-end sm:h-[92%] sm:self-center" data-i={i % 2}>
          <PhoneFrame className="h-full w-auto">
            {steps.map((s, k) => (
              <div key={s.img} className={`tour-screen absolute inset-0 ${k === i ? "is-on" : ""}`}>
                <Screen src={s.img} alt={s.alt} />
              </div>
            ))}
          </PhoneFrame>
        </div>
        <span className="pointer-events-none absolute bottom-4 right-5 rounded-full bg-black/40 px-3 py-1 text-xs font-bold text-white/80 backdrop-blur">
          {paused ? "En pause : touchez pour reprendre" : "Visite en 20 secondes"}
        </span>
      </div>
    </div>
  );
}
