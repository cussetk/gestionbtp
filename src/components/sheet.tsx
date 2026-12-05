"use client";

import type { ReactNode } from "react";

/** Panneau qui monte du bas sur téléphone, fenêtre centrée sur PC. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl lg:rounded-3xl ${wide ? "lg:max-w-2xl" : "lg:max-w-md"}`}
      >
        <div className="mb-4 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
