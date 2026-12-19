"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { previewSegmentAction } from "@/app/admin/data-actions";
import {
  COMMERCIAL_STATUSES,
  MODULES,
  PERSON_ROLES,
  REVENUE_BUCKETS,
  SIZE_BUCKETS,
  TERRITORIES,
  describeCriteria,
  type SegmentCriteria,
} from "@/lib/segments";
import { HEALTH_LABEL } from "@/lib/health";
import { ALL_TROPHIES } from "@/lib/trophies";
import { Icon, cx } from "../ui";

export type SegmentOptions = {
  brands: { value: string; n: number }[];
  refrigerants: { value: string; n: number }[];
  suppliers: { value: string; n: number }[];
  cities: { value: string; n: number }[];
  orgs: { id: string; name: string; status: string }[];
};

type Preview = { orgs: number; people: number; pushPeople: number; sample: { id: string; name: string }[]; orgsWithoutPeople: number };

type ArrKey = { [K in keyof SegmentCriteria]-?: SegmentCriteria[K] extends string[] | undefined ? K : never }[keyof SegmentCriteria];

function Chips({ options, value, onChange, testId }: { options: { value: string; label: string; n?: number }[]; value: string[] | undefined; onChange: (v: string[]) => void; testId?: string }) {
  const set = new Set(value ?? []);
  return (
    <div className="flex flex-wrap gap-1.5" data-testid={testId}>
      {options.map((o) => {
        const on = set.has(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => {
              const next = new Set(set);
              if (on) next.delete(o.value);
              else next.add(o.value);
              onChange([...next]);
            }}
            className={cx("inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-semibold ring-1 transition", on ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50")}
          >
            {o.label}
            {o.n !== undefined && <span className="tabular-nums opacity-60">{o.n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Valeurs libres (marques, fluides, fournisseurs, communes) : les plus fréquentes + saisie. */
function Values({ options, value, onChange, placeholder, testId }: { options: { value: string; n: number }[]; value: string[] | undefined; onChange: (v: string[]) => void; placeholder: string; testId?: string }) {
  const [q, setQ] = useState("");
  const chosen = value ?? [];
  const shown = (q ? options.filter((o) => o.value.toLowerCase().includes(q.toLowerCase())) : options).slice(0, 14);
  const extra = chosen.filter((c) => !shown.some((o) => o.value === c)).map((c) => ({ value: c, label: c }));
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && q.trim()) {
              e.preventDefault();
              onChange([...new Set([...chosen, q.trim().toUpperCase()])]);
              setQ("");
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="input min-h-10 py-1.5 text-sm"
        />
      </div>
      <Chips testId={testId} options={[...extra, ...shown.map((o) => ({ value: o.value, label: o.value, n: o.n }))]} value={chosen} onChange={onChange} />
      {options.length === 0 && <p className="text-xs text-slate-500">Rien encore dans les comptes. Tapez une valeur puis Entrée.</p>}
    </div>
  );
}

function OrgPicker({ orgs, value, onChange, label }: { orgs: SegmentOptions["orgs"]; value: string[] | undefined; onChange: (v: string[]) => void; label: string }) {
  const [q, setQ] = useState("");
  const chosen = value ?? [];
  const names = new Map(orgs.map((o) => [o.id, o.name]));
  const matches = q.length >= 1 ? orgs.filter((o) => !chosen.includes(o.id) && o.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : [];
  return (
    <div className="space-y-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} aria-label={label} className="input min-h-10 py-1.5 text-sm" />
      {matches.length > 0 && (
        <ul className="rounded-xl ring-1 ring-slate-200">
          {matches.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => {
                  onChange([...chosen, o.id]);
                  setQ("");
                }}
              >
                {o.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chosen.map((id) => (
            <button key={id} type="button" onClick={() => onChange(chosen.filter((x) => x !== id))} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-slate-100 px-3 text-sm font-medium text-slate-800">
              {names.get(id) ?? "Entreprise"} <Icon name="x" className="size-3.5" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ title, count, children, open }: { title: string; count: number; children: ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-2xl bg-white ring-1 ring-slate-200/80 open:shadow-sm" open={open || count > 0 || undefined}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-bold text-slate-800">
        <span className="flex-1">{title}</span>
        {count > 0 && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">{count}</span>}
        <Icon name="chevron" className="size-4 rotate-90 text-slate-400 transition group-open:-rotate-90" />
      </summary>
      <div className="space-y-4 border-t border-slate-100 p-4">{children}</div>
    </details>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-600">{label}</p>
      {children}
    </div>
  );
}

function NumberIn({ value, onChange, suffix, label }: { value: number | null | undefined; onChange: (v: number | null) => void; suffix: string; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input
        type="number"
        min={1}
        inputMode="numeric"
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className="input min-h-10 w-24 py-1.5"
      />
      {suffix}
    </label>
  );
}

function OneOf<T extends string>({ value, options, onChange }: { value: T | null | undefined; options: { value: T; label: string }[]; onChange: (v: T | null) => void }) {
  return <Chips options={options} value={value ? [value] : []} onChange={(v) => onChange((v.find((x) => x !== value) as T) ?? null)} />;
}

const toOpts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

/**
 * Constructeur de segment : critères combinés (tous doivent être vrais), compte en direct.
 * Le résultat part dans le champ caché « criteria » du formulaire parent.
 */
export function SegmentBuilder({ initial, options, name = "criteria" }: { initial: SegmentCriteria; options: SegmentOptions; name?: string }) {
  const [c, setC] = useState<SegmentCriteria>(initial);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const json = useMemo(() => JSON.stringify(c), [c]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      previewSegmentAction(JSON.parse(json) as SegmentCriteria)
        .then((p) => {
          if (live) {
            setPreview(p);
            setLoading(false);
          }
        })
        .catch(() => live && setLoading(false));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [json]);

  const set = <K extends keyof SegmentCriteria>(k: K, v: SegmentCriteria[K]) => setC((prev) => ({ ...prev, [k]: v }));
  const arr = (k: ArrKey) => (v: string[]) => set(k, v as never);
  const n = (...keys: (keyof SegmentCriteria)[]) => keys.filter((k) => (Array.isArray(c[k]) ? (c[k] as unknown[]).length > 0 : c[k] != null)).length;
  const names = new Map(options.orgs.map((o) => [o.id, o.name]));

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      <input type="hidden" name={name} value={json} />
      <div className="space-y-2">
        <Section title="Statut commercial" count={n("statuses", "trialEndsWithinDays", "plans", "cycle", "payment", "signedUpWithinDays", "clientForMonthsMin")} open>
          <Field label="Statut">
            <Chips testId="crit-statuses" options={toOpts(COMMERCIAL_STATUSES)} value={c.statuses} onChange={arr("statuses")} />
          </Field>
          <Field label="Formule payée">
            <Chips options={[{ value: "essentiel", label: "Essentiel" }, { value: "pro", label: "Pro" }, { value: "expert", label: "Expert" }]} value={c.plans} onChange={arr("plans")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Périodicité">
              <OneOf value={c.cycle} onChange={(v) => set("cycle", v)} options={[{ value: "mensuel", label: "Mensuel" }, { value: "annuel", label: "Annuel" }]} />
            </Field>
            <Field label="Paiement">
              <OneOf value={c.payment} onChange={(v) => set("payment", v)} options={[{ value: "stripe", label: "En ligne" }, { value: "manuel", label: "Virement" }]} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Essai qui finit dans">
              <NumberIn label="Essai qui finit dans" value={c.trialEndsWithinDays} onChange={(v) => set("trialEndsWithinDays", v)} suffix="jours au plus" />
            </Field>
            <Field label="Inscrit depuis moins de">
              <NumberIn label="Inscrit depuis moins de" value={c.signedUpWithinDays} onChange={(v) => set("signedUpWithinDays", v)} suffix="jours" />
            </Field>
            <Field label="Client depuis plus de">
              <NumberIn label="Client depuis plus de" value={c.clientForMonthsMin} onChange={(v) => set("clientForMonthsMin", v)} suffix="mois" />
            </Field>
          </div>
        </Section>

        <Section title="Territoire" count={n("territories", "postalCodes", "cities")}>
          <Chips testId="crit-territories" options={Object.entries(TERRITORIES).map(([value, t]) => ({ value, label: t.label }))} value={c.territories} onChange={arr("territories")} />
          <Field label="Codes postaux (ou début : 971, 9712…)">
            <input
              defaultValue={(c.postalCodes ?? []).join(", ")}
              onBlur={(e) => set("postalCodes", e.target.value.split(/[,\s]+/).filter((x) => /^\d{2,5}$/.test(x)))}
              placeholder="97122, 97190"
              aria-label="Codes postaux"
              className="input min-h-10 py-1.5 text-sm"
            />
          </Field>
          <Field label="Communes">
            <Values options={options.cities} value={c.cities} onChange={arr("cities")} placeholder="Chercher ou taper une commune" />
          </Field>
        </Section>

        <Section title="Taille et activité" count={n("sizes", "health", "inactiveDaysMin", "docs30Min", "interventions30Min", "revenue")}>
          <Field label="Taille de l'équipe">
            <Chips options={SIZE_BUCKETS.map((b) => ({ value: b.key, label: b.label }))} value={c.sizes} onChange={arr("sizes")} />
          </Field>
          <Field label="Santé du compte">
            <Chips testId="crit-health" options={(["actif", "nouveau", "a_surveiller", "a_risque"] as const).map((k) => ({ value: k, label: HEALTH_LABEL[k] }))} value={c.health} onChange={arr("health")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Pas connecté depuis">
              <NumberIn label="Pas connecté depuis" value={c.inactiveDaysMin} onChange={(v) => set("inactiveDaysMin", v)} suffix="jours" />
            </Field>
            <Field label="Devis et factures (30 j)">
              <NumberIn label="Devis et factures sur 30 jours, au moins" value={c.docs30Min} onChange={(v) => set("docs30Min", v)} suffix="au moins" />
            </Field>
            <Field label="Interventions (30 j)">
              <NumberIn label="Interventions sur 30 jours, au moins" value={c.interventions30Min} onChange={(v) => set("interventions30Min", v)} suffix="au moins" />
            </Field>
          </div>
          <Field label="Facturé HT le mois dernier">
            <Chips options={REVENUE_BUCKETS.map((b) => ({ value: b.key, label: b.label }))} value={c.revenue} onChange={arr("revenue")} />
          </Field>
        </Section>

        <Section title="Modules utilisés" count={n("modulesUsed", "modulesNotUsed")}>
          <Field label="Utilise (tous)">
            <Chips options={toOpts(MODULES)} value={c.modulesUsed} onChange={arr("modulesUsed")} />
          </Field>
          <Field label="N'utilise pas (aucun)">
            <Chips testId="crit-modules-not" options={toOpts(MODULES)} value={c.modulesNotUsed} onChange={arr("modulesNotUsed")} />
          </Field>
        </Section>

        <Section title="Métier : marques, fluides, fournisseurs" count={n("brands", "refrigerants", "suppliers", "suppliersNot", "fluidCertificate", "contracts")}>
          <Field label="Marques installées dans leur parc (au moins une)">
            <Values testId="crit-brands" options={options.brands} value={c.brands} onChange={arr("brands")} placeholder="Chercher une marque" />
          </Field>
          <Field label="Fluides utilisés">
            <Values options={options.refrigerants} value={c.refrigerants} onChange={arr("refrigerants")} placeholder="R32, R410A…" />
          </Field>
          <Field label="Achètent chez">
            <Values options={options.suppliers} value={c.suppliers} onChange={arr("suppliers")} placeholder="Chercher un fournisseur" />
          </Field>
          <Field label="N'achètent pas chez">
            <Values options={options.suppliers} value={c.suppliersNot} onChange={arr("suppliersNot")} placeholder="Chercher un fournisseur" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Attestation de capacité fluides">
              <OneOf value={c.fluidCertificate} onChange={(v) => set("fluidCertificate", v)} options={[{ value: "renseignee", label: "Renseignée" }, { value: "absente", label: "Absente" }]} />
            </Field>
            <Field label="Contrats d'entretien">
              <OneOf value={c.contracts} onChange={(v) => set("contracts", v)} options={[{ value: "avec", label: "En a" }, { value: "sans", label: "Aucun" }]} />
            </Field>
          </div>
          <Field label="Trophées obtenus cette année">
            <Chips options={ALL_TROPHIES.map((t) => ({ value: t.key, label: t.short }))} value={c.trophies} onChange={arr("trophies")} />
          </Field>
        </Section>

        <Section title="Personnes dans l'entreprise" count={n("roles", "push", "devices")}>
          <Field label="Rôle">
            <Chips testId="crit-roles" options={toOpts(PERSON_ROLES)} value={c.roles} onChange={arr("roles")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Notifications téléphone">
              <OneOf value={c.push} onChange={(v) => set("push", v)} options={[{ value: "active", label: "Activées" }, { value: "inactive", label: "Pas activées" }]} />
            </Field>
            <Field label="Appareil">
              <Chips options={[{ value: "iPhone", label: "iPhone" }, { value: "Android", label: "Android" }]} value={c.devices} onChange={arr("devices")} />
            </Field>
          </div>
        </Section>

        <Section title="Choix manuel" count={n("onlyOrgs", "includeOrgs", "excludeOrgs")}>
          <Field label="Seulement ces entreprises">
            <OrgPicker orgs={options.orgs} value={c.onlyOrgs} onChange={arr("onlyOrgs")} label="Chercher une entreprise" />
          </Field>
          <Field label="Ajouter en plus (même hors critères)">
            <OrgPicker orgs={options.orgs} value={c.includeOrgs} onChange={arr("includeOrgs")} label="Chercher une entreprise" />
          </Field>
          <Field label="Exclure">
            <OrgPicker orgs={options.orgs} value={c.excludeOrgs} onChange={arr("excludeOrgs")} label="Chercher une entreprise" />
          </Field>
        </Section>
      </div>

      <aside className="xl:sticky xl:top-20">
        <div className="rounded-2xl bg-slate-900 p-4 text-white shadow-lg" data-testid="segment-preview" aria-live="polite">
          <p className="text-sm text-white/60">Personnes visées</p>
          <p className={cx("text-4xl font-bold tabular-nums leading-tight", loading && "opacity-50")} data-testid="segment-people">
            {preview?.people ?? "…"}
          </p>
          <p className="text-sm text-white/80">
            dans <b data-testid="segment-orgs">{preview?.orgs ?? "…"}</b> entreprise{(preview?.orgs ?? 0) > 1 ? "s" : ""}
            {preview ? ` · ${preview.pushPeople} avec le téléphone activé` : ""}
          </p>
          {preview && preview.sample.length > 0 && (
            <ul className="mt-3 space-y-0.5 border-t border-white/15 pt-3 text-sm text-white/85">
              {preview.sample.map((o) => (
                <li key={o.id} className="truncate">
                  {o.name}
                </li>
              ))}
              {preview.orgs > preview.sample.length && <li className="text-white/60">et {preview.orgs - preview.sample.length} autres</li>}
            </ul>
          )}
          <ul className="mt-3 space-y-1 border-t border-white/15 pt-3 text-xs text-white/70">
            {describeCriteria(c, names).map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          {Object.keys(c).length > 0 && (
            <button type="button" onClick={() => setC({})} className="mt-3 text-xs font-bold text-white/80 underline-offset-2 hover:underline">
              Tout effacer
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
