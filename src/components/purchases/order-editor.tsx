"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveOrderAction, searchSupplierCatalogAction, sendOrderAction } from "@/app/(app)/commandes/actions";
import { UNITS, centsToInput, euros, parseEuros, type Unit } from "@/lib/catalog";
import { parseQuantity } from "@/lib/documents";
import { orderLineKey as key, type OrderLineState } from "@/lib/order-editor-data";
import { Icon, buttonStyles, cx } from "../ui";

export type OrderEditorInitial = {
  id: string;
  supplierId: string;
  expectedDate: string;
  deliveryAddress: string;
  notes: string;
  internalNotes: string;
  lines: OrderLineState[];
};

type Found = Awaited<ReturnType<typeof searchSupplierCatalogAction>>[number];

export function OrderEditor({
  mode,
  initial,
  suppliers,
}: {
  mode: "create" | "update";
  initial: OrderEditorInitial;
  suppliers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [h, setH] = useState({ ...initial });
  const [lines, setLines] = useState<OrderLineState[]>(initial.lines);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(mode === "update");
  const [pending, start] = useTransition();
  const [searching, startSearch] = useTransition();

  useEffect(() => {
    const t = setTimeout(() => startSearch(async () => setFound(await searchSupplierCatalogAction(h.supplierId || null, q))), 250);
    return () => clearTimeout(t);
  }, [q, h.supplierId]);

  const computed = lines.map((l) => ({ qty: parseQuantity(l.qty), cost: parseEuros(l.cost || "0") }));
  const total = computed.reduce((s, c) => s + (c.qty !== null && c.cost !== null ? Math.round((c.qty * c.cost) / 1000) : 0), 0);
  const bad = computed.some((c) => c.qty === null || c.qty === 0 || c.cost === null);

  function update(k: string, patch: Partial<OrderLineState>) {
    setLines((prev) => prev.map((l) => (l.key === k ? { ...l, ...patch } : l)));
    setSaved(false);
  }
  function add(i: Found) {
    setLines((prev) => [...prev, { key: key(), itemId: i.id, designation: i.name, supplierRef: i.supplierRef ?? "", qty: "1", unit: i.unit as Unit, cost: centsToInput(i.purchasePriceCents ?? 0) }]);
    setSaved(false);
  }

  async function save(): Promise<boolean> {
    setError(null);
    if (!h.supplierId) {
      setError("Choisissez le fournisseur.");
      return false;
    }
    if (lines.length === 0) {
      setError("Ajoutez au moins une ligne.");
      return false;
    }
    if (bad || lines.some((l) => !l.designation.trim())) {
      setError("Vérifiez les désignations, quantités et prix (cases en rouge).");
      return false;
    }
    const res = await saveOrderAction({
      id: initial.id,
      supplierId: h.supplierId,
      expectedDate: h.expectedDate || null,
      deliveryAddress: h.deliveryAddress || null,
      notes: h.notes || null,
      internalNotes: h.internalNotes || null,
      lines: lines.map((l, i) => ({
        itemId: l.itemId,
        designation: l.designation.trim(),
        supplierRef: l.supplierRef || null,
        quantityX1000: computed[i].qty!,
        unit: l.unit,
        unitCostCents: computed[i].cost!,
      })),
    });
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    setSaved(true);
    if (mode === "create") router.replace(`/commandes/${initial.id}`);
    return true;
  }

  return (
    <div className="space-y-4 pb-36 lg:pb-6">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-800 ring-1 ring-red-200">
          {error}
        </p>
      )}
      <section className="grid gap-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:grid-cols-2 lg:p-6">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Fournisseur *</span>
          <select className="input" value={h.supplierId} onChange={(e) => { setH({ ...h, supplierId: e.target.value }); setSaved(false); }}>
            <option value="">Choisir…</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Livraison souhaitée le</span>
          <input type="date" className="input" value={h.expectedDate} onChange={(e) => { setH({ ...h, expectedDate: e.target.value }); setSaved(false); }} />
        </label>
        <label className="block lg:col-span-2">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Adresse de livraison</span>
          <textarea className="input" rows={3} value={h.deliveryAddress} onChange={(e) => { setH({ ...h, deliveryAddress: e.target.value }); setSaved(false); }} />
        </label>
      </section>

      <section className="space-y-2" aria-label="Lignes de la commande">
        {lines.map((l, i) => (
          <div key={l.key} className="glass rounded-2xl bg-white p-3 ring-1 ring-slate-200">
            <div className="flex items-start gap-2">
              <input className="input flex-1 font-medium" value={l.designation} onChange={(e) => update(l.key, { designation: e.target.value })} aria-label={`Désignation de la ligne ${i + 1}`} placeholder="Désignation" />
              <button type="button" onClick={() => { setLines((p) => p.filter((x) => x.key !== l.key)); setSaved(false); }} aria-label="Supprimer la ligne" className="grid size-11 shrink-0 place-items-center rounded-lg text-red-600 hover:bg-red-50">
                ✕
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_6rem_6rem_8rem_8rem]">
              <label className="col-span-2 sm:col-span-1">
                <span className="mb-0.5 block text-xs text-slate-500">Réf. fournisseur</span>
                <input className="input py-2" value={l.supplierRef} onChange={(e) => update(l.key, { supplierRef: e.target.value })} />
              </label>
              <label>
                <span className="mb-0.5 block text-xs text-slate-500">Quantité</span>
                <input className={cx("input py-2 text-right tabular-nums", (computed[i].qty === null || computed[i].qty === 0) && "ring-2 ring-red-400")} inputMode="decimal" value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} />
              </label>
              <label>
                <span className="mb-0.5 block text-xs text-slate-500">Unité</span>
                <select className="input py-2" value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value as Unit })}>
                  {UNITS.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.short}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-0.5 block text-xs text-slate-500">Prix d&apos;achat HT</span>
                <input className={cx("input py-2 text-right tabular-nums", computed[i].cost === null && "ring-2 ring-red-400")} inputMode="decimal" value={l.cost} onChange={(e) => update(l.key, { cost: e.target.value })} />
              </label>
              <div className="flex items-end justify-end pb-2 font-bold tabular-nums">
                {computed[i].qty !== null && computed[i].cost !== null ? euros(Math.round((computed[i].qty! * computed[i].cost!) / 1000)) : "—"}
              </div>
            </div>
          </div>
        ))}

        <div className="rounded-2xl border-2 border-dashed border-slate-300 p-3">
          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
            <input className="input pl-11" placeholder="Ajouter un article du catalogue…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un article à commander" />
          </div>
          <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto" aria-busy={searching}>
            {found.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => add(i)} className="flex min-h-12 w-full items-center gap-3 px-1 py-2 text-left hover:bg-slate-50">
                  <Icon name="plus" className="size-5 shrink-0 text-brand-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px]">{i.name}</span>
                    <span className="block text-xs text-slate-500">
                      {[i.supplierRef && `Réf. ${i.supplierRef}`, i.supplierId && i.supplierId !== h.supplierId ? "autre fournisseur" : null].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">{euros(i.purchasePriceCents)}</span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => { setLines((p) => [...p, { key: key(), itemId: null, designation: "", supplierRef: "", qty: "1", unit: "u", cost: "" }]); setSaved(false); }}
            className={cx(buttonStyles.ghost, "mt-1")}
          >
            <Icon name="plus" /> Ligne libre
          </button>
        </div>
      </section>

      <section className="grid gap-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:grid-cols-2 lg:p-6">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Message au fournisseur (imprimé)</span>
          <textarea className="input" rows={2} value={h.notes} onChange={(e) => { setH({ ...h, notes: e.target.value }); setSaved(false); }} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Notes internes</span>
          <textarea className="input" rows={2} value={h.internalNotes} onChange={(e) => { setH({ ...h, internalNotes: e.target.value }); setSaved(false); }} />
        </label>
      </section>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:sticky lg:bottom-4 lg:rounded-2xl lg:border lg:shadow-lg">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-sm text-slate-600" role="status">
            <span className="whitespace-nowrap font-bold text-ink">{euros(total)} HT</span>
            <span className="block truncate text-xs">{pending ? "Enregistrement…" : saved ? "Brouillon enregistré" : "Modifications non enregistrées"}</span>
          </p>
          <button type="button" disabled={pending} onClick={() => start(async () => void (await save()))} className={cx(buttonStyles.secondary, "px-4")}>
            Enregistrer
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Valider la commande ? Elle sera numérotée et ne pourra plus être modifiée.")) return;
              start(async () => {
                if (!(await save())) return;
                const res = await sendOrderAction(initial.id);
                if (!res.ok) return setError(res.error);
                router.refresh();
              });
            }}
            className={cx(buttonStyles.primary, "px-4")}
          >
            Valider
          </button>
        </div>
      </div>
    </div>
  );
}
