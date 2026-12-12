"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import { saveReportAction, startInterventionAction } from "@/app/(app)/interventions/actions";
import { FormError, Icon, buttonStyles, cx } from "../ui";

export function StartButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await startInterventionAction(id);
            if (!res.ok) return setError(res.error);
            router.refresh();
          })
        }
        className={cx(buttonStyles.primary, "w-full")}
      >
        <Icon name="clock" /> {pending ? "…" : "Je démarre l'intervention"}
      </button>
      <FormError message={error ?? undefined} />
    </>
  );
}

type Draft = { report: string; recommendations: string; notes: Record<string, string> };

const noopSubscribe = () => () => {};

/**
 * Rapport du technicien. Chaque frappe est gardée sur le téléphone (brouillon local) :
 * rien n'est perdu si le réseau coupe ou si l'onglet se ferme avant l'enregistrement.
 */
export function ReportForm({
  id,
  initial,
  equipments,
}: {
  id: string;
  initial: Draft;
  equipments: { id: string; label: string }[];
}) {
  const router = useRouter();
  const key = `intervention-draft:${id}`;
  const [d, setD] = useState<Draft>(initial);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [dismissed, setDismissed] = useState(false);
  // Brouillon gardé sur le téléphone (lu sans effet : pas de rendu en cascade)
  const stored = useSyncExternalStore(
    noopSubscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  let local: Draft | null = null;
  try {
    local = stored ? (JSON.parse(stored) as Draft) : null;
  } catch {
    local = null;
  }
  const offer = !dismissed && local && JSON.stringify(local) !== JSON.stringify(d) ? local : null;

  function persist(next: Draft) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // stockage indisponible : sans conséquence
    }
  }

  function save() {
    setError(null);
    start(async () => {
      const res = await saveReportAction({
        id,
        report: d.report || null,
        recommendations: d.recommendations || null,
        equipmentNotes: equipments.map((e) => ({ equipmentId: e.id, note: d.notes[e.id] || null })),
      });
      if (!res.ok) return setError(res.error);
      try {
        localStorage.removeItem(key);
      } catch {
        // sans conséquence
      }
      setSaved(true);
      setDismissed(true);
      router.refresh();
    });
  }

  const change = (patch: Partial<Draft>) => {
    const next = { ...d, ...patch };
    setD(next);
    persist(next);
    setDismissed(true);
    setSaved(false);
  };

  return (
    <section className="space-y-3 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200" aria-labelledby="report-title">
      <h2 id="report-title" className="text-[17px] font-bold">
        Rapport
      </h2>
      {offer && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
          <span className="flex-1">Un brouillon non envoyé a été retrouvé sur ce téléphone.</span>
          <button
            type="button"
            onClick={() => {
              setD(offer);
              setDismissed(true);
              setSaved(false);
            }}
            className="min-h-10 rounded-lg bg-white px-3 font-bold text-amber-900 ring-1 ring-amber-300"
          >
            Reprendre le brouillon
          </button>
        </div>
      )}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Travaux réalisés *</span>
        <textarea className="input" rows={5} value={d.report} onChange={(e) => change({ report: e.target.value })} placeholder="Constat, opérations réalisées, mesures (pressions, températures)…" />
      </label>
      {equipments.map((e) => (
        <label key={e.id} className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Constat sur {e.label}</span>
          <textarea className="input" rows={2} value={d.notes[e.id] ?? ""} onChange={(ev) => change({ notes: { ...d.notes, [e.id]: ev.target.value } })} />
        </label>
      ))}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Recommandations au client</span>
        <textarea className="input" rows={2} value={d.recommendations} onChange={(e) => change({ recommendations: e.target.value })} placeholder="Nettoyer les filtres tous les mois…" />
      </label>
      <FormError message={error ?? undefined} />
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={pending} className={cx(buttonStyles.primary, "px-5")}>
          {pending ? "Enregistrement…" : "Enregistrer le rapport"}
        </button>
        <span className="text-sm text-slate-500" role="status">
          {saved ? "Enregistré" : "Gardé sur le téléphone, pas encore envoyé"}
        </span>
      </div>
    </section>
  );
}
