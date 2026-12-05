"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { finalizeAction, saveDraftAction, searchCatalogAction, searchClientsAction } from "@/app/(app)/documents/actions";
import { UNITS, centsToInput, euros, parseEuros, type ItemKind, type Unit } from "@/lib/catalog";
import { DOC_LABELS, documentTotals, lineTotal, parseQuantity, type DocKind } from "@/lib/documents";
import { formatRate } from "@/lib/tax";
import { Icon, buttonStyles, cx } from "../ui";

type ClientOption = { id: string; name: string; city: string | null; type: string; sites: { id: string; label: string; city: string; addressLine1: string }[] };
type RateOption = { id: string; label: string; rateBp: number; isDefault: boolean; requiresAttestation: boolean };

export type EditorLine = {
  key: string;
  kind: "article" | "section";
  itemId: string | null;
  itemKind: ItemKind | null;
  designation: string;
  description: string;
  qty: string;
  unit: Unit;
  price: string;
  discount: string;
  taxRateId: string | null;
  unitCostCents: number | null;
};

export type EditorInitial = {
  id: string;
  client: ClientOption | null;
  siteId: string | null;
  subject: string;
  validUntil: string;
  workStartDate: string;
  workDuration: string;
  serviceDate: string;
  purchaseOrderRef: string;
  publicNotes: string;
  internalNotes: string;
  lines: EditorLine[];
  deductions: { designation: string; totalHtCents: number; taxRateBp: number }[];
};

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export function blankLine(kind: "article" | "section", defaultRateId: string | null): EditorLine {
  return {
    key: newKey(),
    kind,
    itemId: null,
    itemKind: null,
    designation: "",
    description: "",
    qty: "1",
    unit: "u",
    price: "",
    discount: "",
    taxRateId: defaultRateId,
    unitCostCents: null,
  };
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ─── Choix du client ──────────────────────────────────────────────────────

function ClientPicker({ value, onChange }: { value: ClientOption | null; onChange: (c: ClientOption | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClientOption[]>([]);
  const [pending, start] = useTransition();
  const debounced = useDebounced(q, 250);

  useEffect(() => {
    if (value) return;
    start(async () => setResults(await searchClientsAction(debounced)));
  }, [debounced, value]);

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
        <Icon name={value.type === "professionnel" ? "building" : "user"} className="size-5 text-slate-500" />
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{value.name}</span>
          {value.city && <span className="block text-sm text-slate-500">{value.city}</span>}
        </span>
        <button type="button" onClick={() => onChange(null)} className="min-h-11 px-2 text-sm font-bold text-brand-700">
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
          placeholder="Rechercher un client (nom, téléphone, ville)…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Rechercher un client"
          autoFocus
        />
      </div>
      <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200" aria-busy={pending}>
        {results.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onChange(c)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 active:bg-slate-100">
              <Icon name={c.type === "professionnel" ? "building" : "user"} className="size-5 shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{c.name}</span>
                {c.city && <span className="block text-xs text-slate-500">{c.city}</span>}
              </span>
            </button>
          </li>
        ))}
        {results.length === 0 && !pending && (
          <li className="px-3 py-3 text-sm text-slate-500">
            Aucun client trouvé.{" "}
            <Link href="/clients/nouveau" className="font-bold text-brand-700 underline">
              Créer un client
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}

// ─── Choix d'un article du catalogue ─────────────────────────────────────

type CatalogResult = Awaited<ReturnType<typeof searchCatalogAction>>[number];

function CatalogPicker({ onPick, onClose }: { onPick: (item: CatalogResult) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CatalogResult[]>([]);
  const [pending, start] = useTransition();
  const debounced = useDebounced(q, 250);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    start(async () => setResults(await searchCatalogAction(debounced)));
  }, [debounced]);

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-label="Ajouter un article du catalogue">
      <div className="flex max-h-[85dvh] w-full flex-col rounded-t-3xl bg-white p-4 shadow-xl lg:max-w-2xl lg:rounded-3xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-bold">Ajouter du catalogue</h2>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 font-bold text-brand-700 active:bg-brand-50">
            Terminé
          </button>
        </div>
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input className="input pl-11" placeholder="Désignation, marque, référence…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un article" autoFocus />
        </div>
        {added && (
          <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800">
            Ajouté : {added}
          </p>
        )}
        <ul className="mt-2 flex-1 divide-y divide-slate-100 overflow-y-auto" aria-busy={pending}>
          {results.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(i);
                  setAdded(i.name);
                }}
                className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left hover:bg-slate-50 active:bg-slate-100"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
                  <Icon name="plus" className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug">{i.name}</span>
                  <span className="block truncate text-xs text-slate-500">{[i.brand, i.reference].filter(Boolean).join(", ")}</span>
                </span>
                <span className="shrink-0 text-right text-sm font-bold tabular-nums">{euros(i.salePriceCents)}</span>
              </button>
            </li>
          ))}
          {results.length === 0 && !pending && (
            <li className="px-1 py-4 text-sm text-slate-500">
              Aucun article. Ajoutez une ligne libre, ou{" "}
              <Link href="/catalogue/nouveau" className="font-bold text-brand-700 underline">
                créez l&apos;article au catalogue
              </Link>
              .
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

// ─── Éditeur ─────────────────────────────────────────────────────────────

export function DocumentEditor({
  type,
  mode,
  initial,
  taxRates,
  franchise,
  canFinalize,
  showCost,
}: {
  type: DocKind;
  mode: "create" | "update";
  initial: EditorInitial;
  taxRates: RateOption[];
  franchise: boolean;
  canFinalize: boolean;
  showCost: boolean;
}) {
  const router = useRouter();
  const defaultRate = taxRates.find((r) => r.isDefault) ?? taxRates[0] ?? null;
  const [client, setClient] = useState<ClientOption | null>(initial.client);
  const [siteId, setSiteId] = useState(initial.siteId ?? "");
  const [h, setH] = useState({
    subject: initial.subject,
    validUntil: initial.validUntil,
    workStartDate: initial.workStartDate,
    workDuration: initial.workDuration,
    serviceDate: initial.serviceDate,
    purchaseOrderRef: initial.purchaseOrderRef,
    publicNotes: initial.publicNotes,
    internalNotes: initial.internalNotes,
  });
  const [lines, setLines] = useState<EditorLine[]>(initial.lines.length ? initial.lines : type === "avoir" ? [] : [blankLine("article", defaultRate?.id ?? null)]);
  const [picker, setPicker] = useState(false);
  const [dirty, setDirty] = useState(mode === "create");
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<{ error: string; details?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const created = useRef(mode === "update");

  const rateBp = (id: string | null) => (franchise ? 0 : (taxRates.find((r) => r.id === id)?.rateBp ?? defaultRate?.rateBp ?? 0));
  const computed = lines.map((l) => ({
    kind: l.kind,
    quantityX1000: parseQuantity(l.qty) ?? 0,
    unitPriceCents: parseEuros(l.price) ?? 0,
    discountBp: Math.round((Number(l.discount.replace(",", ".")) || 0) * 100),
    taxRateBp: rateBp(l.taxRateId),
    unitCostCents: l.unitCostCents,
  }));
  const totals = documentTotals([
    ...computed,
    ...initial.deductions.map((d) => ({ kind: "deduction" as const, quantityX1000: 1000, unitPriceCents: d.totalHtCents, discountBp: 0, taxRateBp: d.taxRateBp })),
  ]);
  const soldHt = computed.reduce((sum, l) => sum + lineTotal(l), 0);
  const knownCost = lines.every((l) => l.kind === "section" || l.unitCostCents != null);
  const attestationNeeded = !franchise && lines.some((l) => l.kind === "article" && taxRates.find((r) => r.id === l.taxRateId)?.requiresAttestation);

  function change(patch: Partial<typeof h>) {
    setH((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  }
  function update(key: string, patch: Partial<EditorLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setDirty(true);
  }
  function move(index: number, delta: number) {
    setLines((prev) => {
      const next = [...prev];
      const [l] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, l);
      return next;
    });
    setDirty(true);
  }
  function remove(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
    setDirty(true);
  }
  function add(kind: "article" | "section") {
    setLines((prev) => [...prev, blankLine(kind, defaultRate?.id ?? null)]);
    setDirty(true);
  }
  function addItem(i: CatalogResult) {
    setLines((prev) => {
      // Remplace une première ligne vide plutôt que d'en ajouter une
      const emptyIndex = prev.findIndex((l) => l.kind === "article" && !l.designation && !l.price);
      const line: EditorLine = {
        key: newKey(),
        kind: "article",
        itemId: i.id,
        itemKind: i.kind,
        designation: i.name,
        description: i.description ?? "",
        qty: "1",
        unit: i.unit as Unit,
        price: centsToInput(i.salePriceCents),
        discount: "",
        taxRateId: i.taxRateId ?? defaultRate?.id ?? null,
        unitCostCents: null,
      };
      if (emptyIndex >= 0 && prev.length === 1) return [line];
      return [...prev, line];
    });
    setDirty(true);
  }

  function payload() {
    return {
      id: initial.id,
      type,
      clientId: client?.id ?? "",
      siteId: siteId || null,
      subject: h.subject || null,
      validUntil: h.validUntil || null,
      workStartDate: h.workStartDate || null,
      workDuration: h.workDuration || null,
      serviceDate: h.serviceDate || null,
      purchaseOrderRef: h.purchaseOrderRef || null,
      publicNotes: h.publicNotes || null,
      internalNotes: h.internalNotes || null,
      lines: lines.map((l, i) => ({
        kind: l.kind,
        itemId: l.itemId,
        itemKind: l.itemKind,
        designation: l.designation.trim(),
        description: l.description.trim() || null,
        quantityX1000: computed[i].quantityX1000,
        unit: l.unit,
        unitPriceCents: computed[i].unitPriceCents,
        discountBp: Math.min(10000, Math.max(0, computed[i].discountBp)),
        taxRateId: l.taxRateId,
      })),
    };
  }

  const invalidLines = lines.filter((l, i) => l.kind === "article" && (parseQuantity(l.qty) === null || parseEuros(l.price || "0") === null || computed[i].discountBp > 10000));

  async function save(): Promise<boolean> {
    setError(null);
    if (!client) {
      setError({ error: "Choisissez le client." });
      return false;
    }
    if (invalidLines.length) {
      setError({ error: "Une quantité, un prix ou une remise est illisible : corrigez les cases en rouge." });
      return false;
    }
    const res = await saveDraftAction(payload());
    if (!res.ok) {
      setError(res);
      return false;
    }
    setDirty(false);
    setSaved("Brouillon enregistré");
    if (!created.current) {
      created.current = true;
      router.replace(`/documents/${initial.id}`);
    }
    return true;
  }

  function onSave() {
    start(async () => {
      await save();
    });
  }

  function onPreview() {
    start(async () => {
      if (dirty && !(await save())) return;
      window.open(`/documents/${initial.id}/pdf`, "_blank", "noopener");
    });
  }

  function onFinalize() {
    const label = DOC_LABELS[type];
    if (!window.confirm(`Valider ${label.article} ? Un numéro définitif lui sera attribué et plus aucune modification ne sera possible.`)) return;
    start(async () => {
      if (!(await save())) return;
      const res = await finalizeAction(initial.id);
      if (!res.ok) {
        setError(res);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      router.refresh();
    });
  }

  const label = DOC_LABELS[type];

  return (
    <div className="space-y-4 pb-36 lg:pb-6">
      {error && (
        <div role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          <p className="font-bold">{error.error}</p>
          {error.details && error.details.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {error.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
          {error.details?.some((d) => d.includes(":") && !d.startsWith("Ajoutez")) && error.error.includes("réglages") && (
            <Link href="/reglages" className="mt-2 inline-block font-bold underline">
              Compléter les réglages
            </Link>
          )}
        </div>
      )}

      <section className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">Client *</p>
            <ClientPicker
              value={client}
              onChange={(c) => {
                setClient(c);
                setSiteId(c?.sites.length === 1 ? c.sites[0].id : "");
                setDirty(true);
              }}
            />
          </div>
          {client && client.sites.length > 0 && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Lieu d&apos;intervention</span>
              <select className="input" value={siteId} onChange={(e) => { setSiteId(e.target.value); setDirty(true); }}>
                <option value="">Adresse de facturation du client</option>
                {client.sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} : {s.addressLine1}, {s.city}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Objet</span>
          <input className="input" value={h.subject} onChange={(e) => change({ subject: e.target.value })} placeholder={type === "devis" ? "Ex. Fourniture et pose d'un climatiseur" : ""} />
        </label>
        {type === "devis" && (
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Valable jusqu&apos;au</span>
              <input type="date" className="input" value={h.validUntil} onChange={(e) => change({ validUntil: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Début des travaux</span>
              <input type="date" className="input" value={h.workStartDate} onChange={(e) => change({ workStartDate: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Durée estimée</span>
              <input className="input" value={h.workDuration} onChange={(e) => change({ workDuration: e.target.value })} placeholder="Ex. 1 jour" />
            </label>
          </div>
        )}
        {(type === "facture" || type === "acompte") && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Date de la prestation</span>
              <input type="date" className="input" value={h.serviceDate} onChange={(e) => change({ serviceDate: e.target.value })} />
              <span className="mt-1 block text-xs text-slate-500">Vide : date de la facture.</span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">N° de commande du client</span>
              <input className="input" value={h.purchaseOrderRef} onChange={(e) => change({ purchaseOrderRef: e.target.value })} />
              <span className="mt-1 block text-xs text-slate-500">Obligatoire sur la facture si le client vous a remis un bon de commande.</span>
            </label>
          </div>
        )}
      </section>

      <section aria-label="Lignes" className="space-y-2">
        {lines.map((l, index) => {
          const total = lineTotal(computed[index]);
          const bad = invalidLines.includes(l);
          if (l.kind === "section") {
            return (
              <div key={l.key} className="flex items-center gap-2 rounded-2xl bg-brand-50 p-2 ring-1 ring-brand-100">
                <input
                  className="input flex-1 border-0 bg-transparent font-bold text-brand-800 ring-0"
                  value={l.designation}
                  onChange={(e) => update(l.key, { designation: e.target.value })}
                  placeholder="Titre de section (ex. Main-d'œuvre)"
                  aria-label="Titre de section"
                />
                <LineTools index={index} count={lines.length} onMove={move} onRemove={() => remove(l.key)} />
              </div>
            );
          }
          return (
            <div key={l.key} className={cx("rounded-2xl bg-white p-3 ring-1", bad ? "ring-red-300" : "ring-slate-200")}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <input
                    className="input font-medium"
                    value={l.designation}
                    onChange={(e) => update(l.key, { designation: e.target.value })}
                    placeholder="Désignation"
                    aria-label={`Désignation de la ligne ${index + 1}`}
                  />
                  <textarea
                    className="input min-h-0 py-2 text-sm"
                    rows={l.description ? 2 : 1}
                    value={l.description}
                    onChange={(e) => update(l.key, { description: e.target.value })}
                    placeholder="Détails (facultatif)"
                    aria-label={`Détails de la ligne ${index + 1}`}
                  />
                </div>
                <LineTools index={index} count={lines.length} onMove={move} onRemove={() => remove(l.key)} />
              </div>
              <div className={cx("mt-2 grid gap-2", franchise ? "grid-cols-[1fr_1fr_1.3fr] sm:grid-cols-[6rem_6rem_9rem_6rem_1fr]" : "grid-cols-[1fr_1fr_1.3fr] sm:grid-cols-[6rem_6rem_9rem_6rem_minmax(10rem,16rem)_1fr]")}>
                <label>
                  <span className="mb-0.5 block text-xs text-slate-500">Quantité</span>
                  <input className={cx("input py-2 text-right tabular-nums", parseQuantity(l.qty) === null && "ring-2 ring-red-400")} inputMode="decimal" value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} />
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
                  <span className="mb-0.5 block text-xs text-slate-500">PU HT (€)</span>
                  <input className={cx("input py-2 text-right tabular-nums", parseEuros(l.price || "0") === null && "ring-2 ring-red-400")} inputMode="decimal" value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} placeholder="0,00" />
                </label>
                <label>
                  <span className="mb-0.5 block text-xs text-slate-500">Remise %</span>
                  <input className="input py-2 text-right tabular-nums" inputMode="decimal" value={l.discount} onChange={(e) => update(l.key, { discount: e.target.value })} placeholder="0" />
                </label>
                {!franchise && (
                  <label className="col-span-2 sm:col-span-1">
                    <span className="mb-0.5 block text-xs text-slate-500">TVA</span>
                    <select className="input py-2" value={l.taxRateId ?? ""} onChange={(e) => update(l.key, { taxRateId: e.target.value || null })}>
                      {taxRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {formatRate(r.rateBp)} : {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="col-span-full flex items-end justify-end pb-2 text-right sm:col-span-1">
                  <span className="font-bold tabular-nums">{euros(total)}</span>
                </div>
              </div>
            </div>
          );
        })}

        {initial.deductions.map((d, i) => (
          <div key={i} className="flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm ring-1 ring-slate-200">
            <span className="flex-1 text-slate-600">{d.designation}</span>
            <span className="font-bold tabular-nums">{euros(d.totalHtCents)}</span>
          </div>
        ))}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button type="button" onClick={() => setPicker(true)} className={cx(buttonStyles.secondary, "border-2 border-dashed border-brand-200 ring-0")}>
            <Icon name="tag" /> Du catalogue
          </button>
          <button type="button" onClick={() => add("article")} className={buttonStyles.secondary}>
            <Icon name="plus" /> Ligne libre
          </button>
          <button type="button" onClick={() => add("section")} className={buttonStyles.secondary}>
            <Icon name="menu" /> Titre de section
          </button>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Texte imprimé sur {label.article}</span>
            <textarea className="input" rows={2} value={h.publicNotes} onChange={(e) => change({ publicNotes: e.target.value })} placeholder="Conditions particulières, accès, délais…" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Notes internes</span>
            <textarea className="input" rows={2} value={h.internalNotes} onChange={(e) => change({ internalNotes: e.target.value })} placeholder="Visibles seulement par votre équipe" />
          </label>
          {attestationNeeded && (
            <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-950 ring-1 ring-sky-100">
              Taux réduit de TVA : la mention à signer par le client sera ajoutée automatiquement au document.
            </p>
          )}
          <p className="text-xs text-slate-500">
            Les mentions légales (identité, assurance décennale, conditions de paiement, pénalités) sont ajoutées automatiquement à partir de vos réglages.
          </p>
        </div>
        <dl className="space-y-1.5 self-start rounded-2xl bg-white p-4 text-[15px] ring-1 ring-slate-200">
          <div className="flex justify-between">
            <dt>Total HT</dt>
            <dd className="tabular-nums">{euros(totals.totalHtCents)}</dd>
          </div>
          {!franchise &&
            totals.vat.map((v) => (
              <div key={v.rateBp} className="flex justify-between text-sm text-slate-600">
                <dt>TVA {formatRate(v.rateBp)}</dt>
                <dd className="tabular-nums">{euros(v.vatCents)}</dd>
              </div>
            ))}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-bold">
            <dt>{franchise ? "Total" : "Total TTC"}</dt>
            <dd className="tabular-nums">{euros(franchise ? totals.totalHtCents : totals.totalTtcCents)}</dd>
          </div>
          {showCost && knownCost && totals.totalCostCents > 0 && (
            <div className="flex justify-between border-t border-dashed border-slate-200 pt-2 text-sm text-slate-600">
              <dt>Marge estimée</dt>
              <dd className="tabular-nums">{euros(soldHt - totals.totalCostCents)}</dd>
            </div>
          )}
        </dl>
      </section>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:sticky lg:bottom-4 lg:rounded-2xl lg:border lg:shadow-lg">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-sm text-slate-600" role="status">
            <span className="whitespace-nowrap font-bold text-ink">
              {euros(franchise ? totals.totalHtCents : totals.totalTtcCents)}
              {franchise ? "" : " TTC"}
            </span>
            <span className="block truncate text-xs">{pending ? "Enregistrement…" : dirty ? "Modifications non enregistrées" : (saved ?? "Brouillon")}</span>
          </p>
          <button type="button" onClick={onPreview} disabled={pending} className={cx(buttonStyles.ghost, "px-3")} title="Aperçu PDF">
            <Icon name="doc" /> <span className="hidden sm:inline">Aperçu</span>
          </button>
          <button type="button" onClick={onSave} disabled={pending} className={cx(buttonStyles.secondary, "px-4")}>
            Enregistrer
          </button>
          {canFinalize && (
            <button type="button" onClick={onFinalize} disabled={pending} className={cx(buttonStyles.primary, "px-4")}>
              Valider
            </button>
          )}
        </div>
      </div>

      {picker && <CatalogPicker onPick={addItem} onClose={() => setPicker(false)} />}
    </div>
  );
}

function LineTools({ index, count, onMove, onRemove }: { index: number; count: number; onMove: (i: number, d: number) => void; onRemove: () => void }) {
  return (
    <div className="flex shrink-0 flex-col gap-0.5 sm:flex-row">
      <button type="button" onClick={() => onMove(index, -1)} disabled={index === 0} aria-label="Monter la ligne" className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30">
        <Icon name="back" className="size-4 rotate-90" />
      </button>
      <button type="button" onClick={() => onMove(index, 1)} disabled={index === count - 1} aria-label="Descendre la ligne" className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30">
        <Icon name="back" className="size-4 -rotate-90" />
      </button>
      <button type="button" onClick={onRemove} aria-label="Supprimer la ligne" className="grid size-9 place-items-center rounded-lg text-red-600 hover:bg-red-50">
        ✕
      </button>
    </div>
  );
}

