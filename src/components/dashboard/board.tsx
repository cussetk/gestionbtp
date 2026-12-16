"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { saveLayoutAction } from "@/app/(app)/tableau-de-bord/actions";
import { Icon, buttonStyles, cx } from "../ui";

export type BoardTile = { key: string; label: string; hint: string; wide: boolean };

/**
 * Grille des tuiles. « Personnaliser » : glisser une tuile pour la déplacer (ordinateur),
 * flèches pour monter ou descendre (téléphone), œil pour masquer ou afficher.
 */
export function DashboardBoard({ available, visible, nodes }: { available: BoardTile[]; visible: string[]; nodes: Record<string, ReactNode> }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState<string[]>(visible);
  const [dragged, setDragged] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byKey = new Map(available.map((t) => [t.key, t]));
  const shown = editing ? order : visible;
  const hidden = available.filter((t) => !order.includes(t.key));

  const move = (key: string, delta: number) =>
    setOrder((cur) => {
      const i = cur.indexOf(key);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const dropOn = (target: string) =>
    setOrder((cur) => {
      if (!dragged || dragged === target) return cur;
      const next = cur.filter((k) => k !== dragged);
      next.splice(next.indexOf(target), 0, dragged);
      return next;
    });
  const save = (tiles: string[] | null) =>
    start(async () => {
      await saveLayoutAction(tiles);
      setEditing(false);
      router.refresh();
    });

  return (
    <>
      <div
        className={cx(
          "mb-3 flex flex-wrap items-center justify-end gap-2",
          editing && "sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 bg-white/95 px-4 py-2 shadow-sm backdrop-blur lg:top-16 lg:mx-0 lg:rounded-2xl",
        )}
      >
        {editing ? (
          <>
            <p className="mr-auto text-sm text-slate-600">
              <span className="hidden lg:inline">Glissez les tuiles pour les déplacer. </span>Masquez celles qui ne vous servent pas.
            </p>
            <button type="button" disabled={pending} onClick={() => save(null)} className={cx(buttonStyles.ghost, "min-h-10 px-3 text-sm")}>
              Par défaut
            </button>
            <button type="button" disabled={pending} onClick={() => (setOrder(visible), setEditing(false))} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
              Annuler
            </button>
            <button type="button" disabled={pending} onClick={() => save(order)} className={cx(buttonStyles.primary, "min-h-10 px-4 text-sm")}>
              {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => (setOrder(visible), setEditing(true))} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
            <Icon name="grip" className="size-4" /> Personnaliser
          </button>
        )}
      </div>

      {shown.length === 0 && !editing ? (
        <p className="rounded-2xl border-2 border-dashed border-slate-300 px-6 py-10 text-center text-slate-600">Toutes les tuiles sont masquées. « Personnaliser » pour en afficher.</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {shown.map((key, i) => {
            const t = byKey.get(key);
            if (!t) return null;
            return (
              <li
                key={key}
                className={cx(t.wide && "sm:col-span-2", editing && "relative", dragged === key && "opacity-40")}
                draggable={editing}
                onDragStart={() => setDragged(key)}
                onDragEnd={() => setDragged(null)}
                onDragOver={(e) => {
                  if (!editing || !dragged) return;
                  e.preventDefault();
                  dropOn(key);
                }}
              >
                {editing ? (
                  <div className="flex h-full items-center gap-2 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/60 p-2.5 lg:min-h-28 lg:flex-col lg:items-stretch lg:p-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2 lg:flex-none">
                      <Icon name="grip" className="hidden size-5 cursor-grab text-brand-700 lg:block" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold text-ink">{t.label}</span>
                        <span className="hidden truncate text-xs text-slate-600 sm:block">{t.hint}</span>
                      </span>
                    </div>
                    <div className="flex shrink-0 gap-1 lg:mt-auto lg:pt-3">
                      <button type="button" aria-label={`Monter « ${t.label} »`} disabled={i === 0} onClick={() => move(key, -1)} className="grid size-10 place-items-center rounded-lg bg-white text-slate-700 ring-1 ring-slate-200 disabled:opacity-30">
                        <Icon name="up" className="size-4" />
                      </button>
                      <button type="button" aria-label={`Descendre « ${t.label} »`} disabled={i === shown.length - 1} onClick={() => move(key, 1)} className="grid size-10 place-items-center rounded-lg bg-white text-slate-700 ring-1 ring-slate-200 disabled:opacity-30">
                        <Icon name="down" className="size-4" />
                      </button>
                      <button type="button" onClick={() => setOrder((cur) => cur.filter((k) => k !== key))} className="flex min-h-10 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-bold text-slate-700 ring-1 ring-slate-200 lg:ml-auto"
                        aria-label={`Masquer « ${t.label} »`}
                      >
                        <Icon name="eyeOff" className="size-4" /> <span className="hidden sm:inline">Masquer</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  nodes[key]
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && hidden.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-[15px] font-bold text-slate-700">Tuiles masquées</h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {hidden.map((t) => (
              <li key={t.key} className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.label}</span>
                  <span className="block truncate text-xs text-slate-500">{t.hint}</span>
                </span>
                <button type="button" onClick={() => setOrder((cur) => [...cur, t.key])} className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-brand-700 ring-1 ring-brand-200">
                  <Icon name="eye" className="size-4" /> Afficher
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
