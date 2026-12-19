"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clientSitesAction } from "@/app/(app)/parc/actions";
import { equipmentOptionsAction } from "@/app/(app)/interventions/actions";
import { saveContractAction } from "@/app/(app)/contrats/actions";
import { equipmentKindLabel } from "@/lib/fluids";
import { FormError, buttonStyles, cx } from "../ui";
import { ClientPicker, type PickedClient } from "../terrain/client-picker";

type Eq = { id: string; siteId: string | null; kind: string; brand: string | null; model: string | null; serial: string | null; location: string | null };

export type ContractFormInitial = {
  id: string;
  client: PickedClient | null;
  siteId: string;
  title: string;
  startOn: string;
  endOn: string;
  tacitRenewal: boolean;
  visitEveryMonths: string;
  nextVisitOn: string;
  billing: "periodique" | "aucune";
  price: string;
  billEveryMonths: string;
  taxRateId: string;
  nextInvoiceOn: string;
  notes: string;
  equipmentIds: string[];
};

const PERIODS = [
  ["12", "Tous les ans"],
  ["6", "Tous les 6 mois"],
  ["4", "Tous les 4 mois"],
  ["3", "Tous les 3 mois"],
  ["1", "Tous les mois"],
];

export function ContractForm({
  mode,
  initial,
  sites: initialSites,
  equipments: initialEqs,
  taxRates,
}: {
  mode: "create" | "update";
  initial: ContractFormInitial;
  sites: { id: string; label: string; city: string }[];
  equipments: Eq[];
  taxRates: { id: string; label: string; isDefault: boolean }[];
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [sites, setSites] = useState(initialSites);
  const [eqs, setEqs] = useState(initialEqs);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = (patch: Partial<ContractFormInitial>) => setV((cur) => ({ ...cur, ...patch }));

  async function pickClient(c: PickedClient | null) {
    set({ client: c, siteId: "", equipmentIds: [] });
    if (!c) return;
    const [s, e] = await Promise.all([clientSitesAction(c.id), equipmentOptionsAction(c.id)]);
    setSites(s);
    setEqs(e);
    set({ client: c, siteId: s[0]?.id ?? "", equipmentIds: e.map((x) => x.id) });
  }

  function submit() {
    setError(null);
    setErrors({});
    start(async () => {
      const res = await saveContractAction({
        id: v.id,
        clientId: v.client?.id ?? "",
        siteId: v.siteId || null,
        title: v.title,
        startOn: v.startOn,
        endOn: v.endOn || null,
        tacitRenewal: v.tacitRenewal,
        visitEveryMonths: v.visitEveryMonths,
        nextVisitOn: v.nextVisitOn || null,
        billing: v.billing,
        price: v.price || null,
        billEveryMonths: v.billEveryMonths,
        taxRateId: v.taxRateId || null,
        nextInvoiceOn: v.nextInvoiceOn || null,
        notes: v.notes || null,
        equipmentIds: v.equipmentIds,
      });
      if (!res.ok) {
        setError(res.error);
        setErrors(res.errors ?? {});
        return;
      }
      router.push(`/contrats/${res.id}`);
      router.refresh();
    });
  }

  const err = (k: string) => (errors[k] ? <span className="mt-1 block text-sm font-medium text-red-600">{errors[k]}</span> : null);
  const visibleEqs = eqs.filter((e) => !v.siteId || !e.siteId || e.siteId === v.siteId);

  return (
    <div className="space-y-4">
      <FormError message={error ?? undefined} />
      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Client *</span>
          {mode === "update" && v.client ? <p className="font-bold">{v.client.name}</p> : <ClientPicker value={v.client} onChange={pickClient} error={errors.clientId} />}
        </div>
        {v.client && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Lieu</span>
            <select className="input" value={v.siteId} onChange={(e) => set({ siteId: e.target.value })}>
              <option value="">—</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}, {s.city}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Intitulé *</span>
          <input className="input" value={v.title} onChange={(e) => set({ title: e.target.value })} placeholder="Entretien annuel des 3 splits" />
          {err("title")}
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Début *</span>
            <input type="date" className="input" value={v.startOn} onChange={(e) => set({ startOn: e.target.value })} />
            {err("startOn")}
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Fin de la période</span>
            <input type="date" className="input" value={v.endOn} onChange={(e) => set({ endOn: e.target.value })} />
            {err("endOn")}
          </label>
        </div>
        <label className="flex min-h-11 items-center gap-3 text-[15px]">
          <input type="checkbox" className="size-5 accent-brand-600" checked={v.tacitRenewal} onChange={(e) => set({ tacitRenewal: e.target.checked })} />
          Tacite reconduction (renouvelé chaque année sauf résiliation)
        </label>
      </section>

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <h2 className="text-[17px] font-bold">Visites</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Fréquence</span>
            <select className="input" value={v.visitEveryMonths} onChange={(e) => set({ visitEveryMonths: e.target.value })}>
              {PERIODS.map(([m, l]) => (
                <option key={m} value={m}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Prochaine visite</span>
            <input type="date" className="input" value={v.nextVisitOn} onChange={(e) => set({ nextVisitOn: e.target.value })} />
            <span className="mt-1 block text-xs text-slate-500">Vide : à la date de début. Recalculée à chaque visite terminée.</span>
          </label>
        </div>
        {v.client && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-slate-700">Appareils couverts</legend>
            {visibleEqs.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun appareil au parc pour ce lieu.</p>
            ) : (
              visibleEqs.map((e) => (
                <label key={e.id} className="flex min-h-10 items-center gap-3 text-[15px]">
                  <input
                    type="checkbox"
                    className="size-5 accent-brand-600"
                    checked={v.equipmentIds.includes(e.id)}
                    onChange={() => set({ equipmentIds: v.equipmentIds.includes(e.id) ? v.equipmentIds.filter((x) => x !== e.id) : [...v.equipmentIds, e.id] })}
                  />
                  {[e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind)}
                  {e.location && <span className="text-sm text-slate-500">, {e.location}</span>}
                </label>
              ))
            )}
          </fieldset>
        )}
      </section>

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <h2 className="text-[17px] font-bold">Facturation</h2>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
          {[
            ["periodique", "Facturé"],
            ["aucune", "Non facturé"],
          ].map(([k, l]) => (
            <label key={k} className={cx("flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-bold", v.billing === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}>
              <input type="radio" className="sr-only" checked={v.billing === k} onChange={() => set({ billing: k as "periodique" | "aucune" })} />
              {l}
            </label>
          ))}
        </div>
        {v.billing === "periodique" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Prix HT par période (€) *</span>
              <input className="input" inputMode="decimal" value={v.price} onChange={(e) => set({ price: e.target.value })} />
              {err("price")}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Période facturée</span>
              <select className="input" value={v.billEveryMonths} onChange={(e) => set({ billEveryMonths: e.target.value })}>
                {PERIODS.map(([m, l]) => (
                  <option key={m} value={m}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">TVA</span>
              <select className="input" value={v.taxRateId} onChange={(e) => set({ taxRateId: e.target.value })}>
                <option value="">Taux par défaut</option>
                {taxRates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Prochaine facture le</span>
              <input type="date" className="input" value={v.nextInvoiceOn} onChange={(e) => set({ nextInvoiceOn: e.target.value })} />
              <span className="mt-1 block text-xs text-slate-500">La facture est préparée en brouillon : vous la relisez avant de la valider.</span>
            </label>
          </div>
        )}
      </section>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Notes internes</span>
        <textarea className="input" rows={3} value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>

      <div className="sticky bottom-20 z-20 lg:bottom-4">
        <button type="button" onClick={submit} disabled={pending} className={cx(buttonStyles.primary, "w-full shadow-lg lg:w-auto")}>
          {pending ? "Enregistrement…" : mode === "create" ? "Créer le contrat" : "Enregistrer"}
        </button>
      </div>
    </div>
  );
}
