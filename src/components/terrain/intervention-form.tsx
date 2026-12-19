"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clientSitesAction } from "@/app/(app)/parc/actions";
import { equipmentOptionsAction, saveInterventionAction } from "@/app/(app)/interventions/actions";
import { INTERVENTION_TYPES, equipmentKindLabel } from "@/lib/fluids";
import { FormError, buttonStyles, cx } from "../ui";
import { ClientPicker, type PickedClient } from "./client-picker";

type Eq = { id: string; siteId: string | null; kind: string; brand: string | null; model: string | null; serial: string | null; location: string | null };

export type InterventionFormInitial = {
  id: string;
  client: PickedClient | null;
  siteId: string;
  documentId: string;
  documentLabel: string | null;
  contractId?: string;
  contractLabel?: string | null;
  type: string;
  title: string;
  instructions: string;
  start: string;
  durationMinutes: number;
  technicianIds: string[];
  equipmentIds: string[];
};

const DURATIONS = [30, 60, 90, 120, 180, 240, 480];

function durationLabel(m: number) {
  if (m < 60) return `${m} min`;
  if (m === 480) return "Journée (8 h)";
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}`;
}

export function InterventionForm({
  mode,
  initial,
  sites: initialSites,
  equipments: initialEquipments,
  team,
  canAssign,
}: {
  mode: "create" | "update";
  initial: InterventionFormInitial;
  sites: { id: string; label: string; city: string }[];
  equipments: Eq[];
  team: { id: string; name: string }[];
  canAssign: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [sites, setSites] = useState(initialSites);
  const [eqs, setEqs] = useState(initialEquipments);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  async function pickClient(c: PickedClient | null) {
    setV({ ...v, client: c, siteId: "", equipmentIds: [], documentId: "", documentLabel: null, contractId: "", contractLabel: null });
    if (!c) {
      setSites([]);
      setEqs([]);
      return;
    }
    const [s, e] = await Promise.all([clientSitesAction(c.id), equipmentOptionsAction(c.id)]);
    setSites(s);
    setEqs(e);
    setV((cur) => ({ ...cur, siteId: s[0]?.id ?? "" }));
  }

  const visibleEqs = eqs.filter((e) => !v.siteId || !e.siteId || e.siteId === v.siteId);

  function submit() {
    setError(null);
    setErrors({});
    start(async () => {
      const res = await saveInterventionAction({
        id: v.id,
        clientId: v.client?.id ?? "",
        siteId: v.siteId || null,
        documentId: v.documentId || null,
        contractId: v.contractId || null,
        type: v.type,
        title: v.title,
        instructions: v.instructions || null,
        start: v.start || null,
        durationMinutes: v.durationMinutes,
        technicianIds: v.technicianIds,
        equipmentIds: v.equipmentIds.filter((id) => visibleEqs.some((e) => e.id === id)),
      });
      if (!res.ok) {
        setError(res.error);
        setErrors(res.errors ?? {});
        return;
      }
      router.push(`/interventions/${v.id}`);
      router.refresh();
    });
  }

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div className="space-y-4">
      <FormError message={error ?? undefined} />
      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Client *</span>
          {mode === "update" && v.client ? (
            <p className="font-bold">{v.client.name}</p>
          ) : (
            <ClientPicker value={v.client} onChange={pickClient} error={errors.clientId} />
          )}
        </div>
        {v.client && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Lieu d&apos;intervention</span>
            <select className="input" value={v.siteId} onChange={(e) => setV({ ...v, siteId: e.target.value })}>
              <option value="">—</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}, {s.city}
                </option>
              ))}
            </select>
          </label>
        )}
        {v.documentLabel && <p className="text-sm text-slate-600">Chantier : {v.documentLabel}</p>}
        {v.contractLabel && <p className="text-sm text-slate-600">Contrat d&apos;entretien : {v.contractLabel}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Type</span>
            <select className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}>
              {INTERVENTION_TYPES.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Objet *</span>
            <input className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Entretien annuel, ne refroidit plus…" aria-invalid={errors.title ? true : undefined} />
            {errors.title && <span className="mt-1 block text-sm font-medium text-red-600">{errors.title}</span>}
          </label>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Consignes pour le technicien</span>
          <textarea className="input" rows={3} value={v.instructions} onChange={(e) => setV({ ...v, instructions: e.target.value })} placeholder="Accès, matériel à prévoir, symptômes décrits par le client…" />
        </label>
      </section>

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
        <h2 className="text-[17px] font-bold">Rendez-vous</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Date et heure</span>
            <input type="datetime-local" className="input" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} />
            <span className="mt-1 block text-xs text-slate-500">Vide : à planifier plus tard.</span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Durée prévue</span>
            <select className="input" value={v.durationMinutes} onChange={(e) => setV({ ...v, durationMinutes: Number(e.target.value) })}>
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {durationLabel(d)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {canAssign && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-slate-700">Techniciens</legend>
            <div className="flex flex-wrap gap-2">
              {team.map((t) => {
                const on = v.technicianIds.includes(t.id);
                return (
                  <label key={t.id} className={cx("flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-bold ring-1", on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-300")}>
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => setV({ ...v, technicianIds: toggle(v.technicianIds, t.id) })} />
                    {t.name}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
      </section>

      {v.client && (
        <section className="space-y-2 glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-6">
          <h2 className="text-[17px] font-bold">Équipements concernés</h2>
          {visibleEqs.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun équipement enregistré pour ce lieu : le technicien pourra en ajouter sur place.</p>
          ) : (
            visibleEqs.map((e) => (
              <label key={e.id} className="flex min-h-11 items-center gap-3 text-[15px]">
                <input type="checkbox" className="size-5 accent-brand-600" checked={v.equipmentIds.includes(e.id)} onChange={() => setV({ ...v, equipmentIds: toggle(v.equipmentIds, e.id) })} />
                <span>
                  {[e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind)}
                  <span className="block text-xs text-slate-500">{[e.location, e.serial && `N° ${e.serial}`].filter(Boolean).join(", ") || equipmentKindLabel(e.kind)}</span>
                </span>
              </label>
            ))
          )}
        </section>
      )}

      <div className="sticky bottom-20 z-20 lg:bottom-4">
        <button type="button" onClick={submit} disabled={pending} className={cx(buttonStyles.primary, "w-full shadow-lg lg:w-auto")}>
          {pending ? "Enregistrement…" : mode === "create" ? "Créer l'intervention" : "Enregistrer"}
        </button>
      </div>
    </div>
  );
}
