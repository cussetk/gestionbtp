"use client";

/** Questions fréquentes : une réponse ouverte à la fois, ouverture et fermeture animées. */
import { useId, useState } from "react";
import { Icon } from "@/components/ui";

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  const id = useId();
  return (
    <div className="space-y-3">
      {items.map((f, i) => {
        const isOpen = open === i;
        return (
          <div key={f.q} className={`faq-item glass rounded-2xl ${isOpen ? "is-open" : ""}`}>
            <h3>
              <button
                type="button"
                id={`${id}-q${i}`}
                aria-expanded={isOpen}
                aria-controls={`${id}-a${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex min-h-14 w-full items-center justify-between gap-4 px-5 py-3 text-left text-lg font-bold text-white"
              >
                {f.q}
                <span className="faq-icon grid size-8 shrink-0 place-items-center rounded-full bg-white/10">
                  <Icon name="plus" className="size-4" />
                </span>
              </button>
            </h3>
            <div id={`${id}-a${i}`} role="region" aria-labelledby={`${id}-q${i}`} className="faq-answer grid">
              <div className="overflow-hidden">
                <p className="px-5 pb-5 leading-relaxed text-white/75">{f.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
