"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { issueStockAction } from "@/app/(app)/stock/actions";
import { unitShort } from "@/lib/catalog";
import { formatQuantity, parseQuantity } from "@/lib/documents";
import type { IssuePreviewLine } from "@/server/stock";
import { FormError, Icon, buttonStyles, cx } from "../ui";

/** Sortie du matériel d'un chantier : quantités et choix des appareils par n° de série. */
export function StockIssue({ documentId, lines }: { documentId: string; lines: IssuePreviewLine[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.itemId, formatQuantity(Math.min(l.neededX1000, Math.max(l.inStockX1000, 0)))])));
  const [chosen, setChosen] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(lines.filter((l) => l.trackSerial).map((l) => [l.itemId, l.serials.slice(0, Math.round(l.neededX1000 / 1000)).map((s) => s.id)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setError(null);
    const payload = lines.map((l) => ({
      itemId: l.itemId,
      quantityX1000: l.trackSerial ? (chosen[l.itemId]?.length ?? 0) * 1000 : (parseQuantity(qty[l.itemId] ?? "0") ?? -1),
      serialIds: l.trackSerial ? (chosen[l.itemId] ?? []) : [],
    }));
    if (payload.some((p) => p.quantityX1000 < 0)) return setError("Quantité illisible.");
    if (payload.every((p) => p.quantityX1000 === 0)) return setError("Rien à sortir.");
    start(async () => {
      const res = await issueStockAction({ documentId, lines: payload });
      if (!res.ok) return setError(res.error ?? "Sortie impossible");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cx(buttonStyles.secondary, "w-full justify-start")}>
        <Icon name="box" /> Sortir le matériel du stock
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-label="Sortie de stock">
          <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl lg:max-w-xl lg:rounded-3xl">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="flex-1 text-lg font-bold">Sortie de stock pour ce chantier</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="grid size-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100">
                ✕
              </button>
            </div>
            <p className="mb-3 text-sm text-slate-600">Les appareils cochés passent « posés » chez le client : vous saurez ensuite qui a quel numéro de série.</p>
            <ul className="space-y-3">
              {lines.map((l) => (
                <li key={l.itemId} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                  <p className="font-medium">{l.name}</p>
                  <p className={cx("text-xs", l.inStockX1000 < l.neededX1000 ? "font-bold text-amber-700" : "text-slate-500")}>
                    Prévu {formatQuantity(l.neededX1000)} {unitShort(l.unit)}, en stock {formatQuantity(l.inStockX1000)}
                  </p>
                  {l.trackSerial ? (
                    l.serials.length === 0 ? (
                      <p className="mt-2 text-sm text-amber-800">Aucun appareil en stock : réceptionnez d&apos;abord la commande.</p>
                    ) : (
                      <fieldset className="mt-2 space-y-1">
                        <legend className="sr-only">Numéros de série de {l.name}</legend>
                        {l.serials.map((s) => (
                          <label key={s.id} className="flex min-h-10 items-center gap-3 font-mono text-sm">
                            <input
                              type="checkbox"
                              className="size-5 accent-brand-600"
                              checked={chosen[l.itemId]?.includes(s.id) ?? false}
                              onChange={(e) =>
                                setChosen((prev) => ({
                                  ...prev,
                                  [l.itemId]: e.target.checked ? [...(prev[l.itemId] ?? []), s.id] : (prev[l.itemId] ?? []).filter((x) => x !== s.id),
                                }))
                              }
                            />
                            {s.serial}
                          </label>
                        ))}
                      </fieldset>
                    )
                  ) : (
                    <label className="mt-2 flex items-center gap-2 text-sm">
                      Sortir
                      <input
                        className="input w-24 py-2 text-right"
                        inputMode="decimal"
                        value={qty[l.itemId] ?? ""}
                        onChange={(e) => setQty({ ...qty, [l.itemId]: e.target.value })}
                        aria-label={`Quantité à sortir : ${l.name}`}
                      />
                      {unitShort(l.unit)}
                    </label>
                  )}
                </li>
              ))}
            </ul>
            <FormError message={error ?? undefined} />
            <button type="button" onClick={submit} disabled={pending} className={cx(buttonStyles.primary, "mt-4 w-full")}>
              {pending ? "Enregistrement…" : "Valider la sortie"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
