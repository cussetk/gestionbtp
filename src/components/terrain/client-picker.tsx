"use client";

import { useEffect, useState, useTransition } from "react";
import { searchClientsAction } from "@/app/(app)/parc/actions";
import { Icon } from "../ui";

export type PickedClient = { id: string; name: string; city?: string | null };

/** Choix du client par recherche (nom, téléphone, ville…). */
export function ClientPicker({ value, onChange, error }: { value: PickedClient | null; onChange: (c: PickedClient | null) => void; error?: string }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<PickedClient[]>([]);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (value) return;
    const t = setTimeout(() => start(async () => setFound(await searchClientsAction(q))), 250);
    return () => clearTimeout(t);
  }, [q, value]);

  if (value) {
    return (
      <div className="flex min-h-12 items-center gap-3 rounded-xl bg-brand-50 px-4 py-2 ring-1 ring-brand-200">
        <Icon name="user" className="size-5 text-brand-700" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{value.name}</span>
          {value.city && <span className="block text-xs text-slate-600">{value.city}</span>}
        </span>
        <button type="button" onClick={() => onChange(null)} className="min-h-10 px-2 text-sm font-bold text-brand-700">
          Changer
        </button>
      </div>
    );
  }
  return (
    <div>
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
        <input
          className="input pl-11"
          placeholder="Nom, téléphone, ville…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Rechercher le client"
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error && <p className="mt-1 text-sm font-medium text-red-600">{error}</p>}
      <ul className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200" aria-busy={pending}>
        {found.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onChange(c)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {c.city && <span className="shrink-0 text-xs text-slate-500">{c.city}</span>}
            </button>
          </li>
        ))}
        {found.length === 0 && !pending && <li className="px-3 py-3 text-sm text-slate-500">Aucun client trouvé.</li>}
      </ul>
    </div>
  );
}
