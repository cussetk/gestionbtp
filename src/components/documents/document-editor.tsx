"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { finalizeAction, quickClientAction, saveDraftAction, searchCatalogAction, searchClientsAction } from "@/app/(app)/documents/actions";
import { ITEM_KINDS, UNITS, centsToInput, euros, parseEuros, type ItemKind, type Unit } from "@/lib/catalog";
import {
  DOC_LABELS,
  lineTotal,
  OPTION_KINDS,
  optionEffect,
  optionKindsFor,
  parseQuantity,
  priceDocument,
  type DocKind,
  type OptionEffect,
  type OptionKind,
  type PrimeTreatment,
} from "@/lib/documents";
import { formatRate } from "@/lib/tax";
import { marginBreakdown, marginLevel, type MarginLine } from "@/lib/margin";
import { MarginPanel, pct, useMarginTarget } from "./margin-panel";
import { ItemForm, type ItemFormOptions } from "../item-form";
import { Sheet } from "../sheet";
import { FormError, Icon, buttonStyles, cx } from "../ui";

type ClientOption = { id: string; name: string; city: string | null; type: string; sites: { id: string; label: string; city: string; addressLine1: string }[] };
type RateOption = { id: string; label: string; rateBp: number; isDefault: boolean; requiresAttestation: boolean };
export type PrimeOption = {
  id: string;
  name: string;
  label: string;
  payer: string | null;
  defaultAmountCents: number | null;
  defaultPercentBp: number | null;
  treatment: PrimeTreatment;
  mentions: string | null;
};

/** Option de fin de document, telle que saisie. */
export type EditorOption = {
  key: string;
  kind: OptionKind;
  effect: OptionEffect;
  label: string;
  /** « percent » : pourcentage, « amount » : montant en euros, « none » : mention sans montant. */
  mode: "percent" | "amount" | "none";
  value: string;
  primeTypeId: string | null;
  treatment: PrimeTreatment | null;
  payer: string | null;
  mentions: string;
};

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
  /** Coût d'achat unitaire HT, tel que saisi (vide : inconnu). */
  cost: string;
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
  options: EditorOption[];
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
    cost: "",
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

/** Création rapide d'un client sans quitter le devis : l'essentiel, le reste se complète plus tard. */
function QuickClientForm({ initialName, onCreated, onCancel }: { initialName: string; onCreated: (c: ClientOption) => void; onCancel: () => void }) {
  const [type, setType] = useState<"particulier" | "professionnel">("particulier");
  const [f, setF] = useState<Record<string, string>>({ lastName: initialName, companyName: initialName });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const field = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input className={cx("input", errors[k] && "ring-2 ring-red-400")} value={f[k] ?? ""} onChange={set(k)} aria-invalid={!!errors[k]} {...props} />
      {errors[k] && <span className="mt-1 block text-sm font-bold text-red-600">{errors[k]}</span>}
    </label>
  );
  function submit() {
    setErrors({});
    start(async () => {
      const payload: Record<string, string> = { type, createSiteFromAddress: "on" };
      for (const k of ["firstName", "lastName", "companyName", "phone", "email", "addressLine1", "postalCode", "city"]) {
        if (type === "particulier" && k === "companyName") continue;
        if (type === "professionnel" && (k === "firstName" || k === "lastName")) continue;
        if (f[k]?.trim()) payload[k] = f[k].trim();
      }
      const r = await quickClientAction(payload);
      if (r.ok) onCreated(r.client);
      else setErrors(r.errors);
    });
  }
  return (
    <div className="space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200" data-testid="quick-client">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">Nouveau client</p>
        <div role="radiogroup" aria-label="Type de client" className="inline-flex rounded-lg bg-white p-0.5 text-sm ring-1 ring-slate-200">
          {(["particulier", "professionnel"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => setType(t)} className={cx("min-h-9 rounded-md px-3", type === t ? "bg-brand-600 font-bold text-white" : "text-slate-600")}>
              {t === "particulier" ? "Particulier" : "Professionnel"}
            </button>
          ))}
        </div>
      </div>
      {errors._form && <FormError message={errors._form} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {type === "particulier" ? (
          <>
            {field("lastName", "Nom *", { autoFocus: true })}
            {field("firstName", "Prénom")}
          </>
        ) : (
          <div className="sm:col-span-2">{field("companyName", "Raison sociale *", { autoFocus: true })}</div>
        )}
        {field("phone", "Téléphone", { inputMode: "tel" })}
        {field("email", "E-mail", { inputMode: "email" })}
        <div className="sm:col-span-2">{field("addressLine1", "Adresse")}</div>
        {field("postalCode", "Code postal", { inputMode: "numeric" })}
        {field("city", "Ville")}
      </div>
      <p className="text-xs text-slate-500">L&apos;adresse devient aussi le lieu d&apos;intervention. Elle est obligatoire pour facturer, pas pour le devis.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={submit} disabled={pending} className={buttonStyles.primary}>
          <Icon name="check" /> {pending ? "Création…" : "Créer et choisir ce client"}
        </button>
        <button type="button" onClick={onCancel} className={buttonStyles.ghost}>
          Annuler
        </button>
      </div>
    </div>
  );
}

function ClientPicker({ value, onChange }: { value: ClientOption | null; onChange: (c: ClientOption | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClientOption[]>([]);
  const [pending, start] = useTransition();
  const [creating, setCreating] = useState(false);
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
  if (creating) {
    return (
      <QuickClientForm
        initialName={q}
        onCancel={() => setCreating(false)}
        onCreated={(c) => {
          setCreating(false);
          onChange(c);
        }}
      />
    );
  }
  return (
    <div>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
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
        <button type="button" onClick={() => setCreating(true)} className={cx(buttonStyles.secondary, "shrink-0 px-3")}>
          <Icon name="plus" /> <span className="hidden sm:inline">Nouveau client</span>
          <span className="sm:hidden">Nouveau</span>
        </button>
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
            <button type="button" onClick={() => setCreating(true)} className="font-bold text-brand-700 underline">
              Créer {q.trim() ? `« ${q.trim()} »` : "un client"}
            </button>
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
  labourHourCostCents = null,
  primeTypes = [],
  catalog = null,
}: {
  type: DocKind;
  mode: "create" | "update";
  initial: EditorInitial;
  taxRates: RateOption[];
  franchise: boolean;
  canFinalize: boolean;
  showCost: boolean;
  labourHourCostCents?: number | null;
  primeTypes?: PrimeOption[];
  /** Droit d'ajouter au catalogue depuis une ligne libre (options du formulaire d'article). */
  catalog?: { options: ItemFormOptions; showPurchase: boolean } | null;
}) {
  const [catalogLine, setCatalogLine] = useState<{ key: string; itemId: string } | null>(null);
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
  const [options, setOptions] = useState<EditorOption[]>(initial.options);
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
    unitCostCents: showCost && l.cost.trim() ? parseEuros(l.cost) : null,
  }));
  const optionInputs = options.map(optionToInput);
  const totals = priceDocument(
    [
      ...computed.map((c, i) => ({ ...c, taxRateId: lines[i].taxRateId })),
      ...initial.deductions.map((d) => ({ kind: "deduction" as const, quantityX1000: 1000, unitPriceCents: d.totalHtCents, discountBp: 0, taxRateBp: d.taxRateBp })),
    ],
    optionInputs,
  );
  // Rentabilité : chaque ligne vendue, rattachée à sa section et à sa nature.
  let section: string | null = null;
  const marginLines: MarginLine[] = [];
  lines.forEach((l, i) => {
    if (l.kind === "section") {
      section = l.designation.trim() || null;
      return;
    }
    const c = computed[i];
    marginLines.push({
      key: l.key,
      label: l.designation.trim(),
      section,
      itemKind: l.itemKind,
      saleCents: lineTotal(c),
      costCents: c.unitCostCents == null ? null : Math.round((c.quantityX1000 * c.unitCostCents) / 1000),
    });
  });
  const remiseIndex = options.findIndex((o) => o.kind === "remise");
  const remiseOption = remiseIndex >= 0 ? options[remiseIndex] : null;
  const remiseBp = remiseOption ? (remiseOption.mode === "percent" ? (parsePercent(remiseOption.value) ?? 0) : null) : 0;
  const marginTotal = showCost && type !== "avoir" ? marginBreakdown(marginLines, totals.discountCents, "nature").total : null;
  const marginTarget = useMarginTarget();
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
        // Heures de main-d'œuvre sans prix d'achat : coût horaire de l'entreprise, modifiable.
        cost: centsToInput(i.purchasePriceCents ?? (i.kind === "main_oeuvre" && i.unit === "h" ? labourHourCostCents : null)),
      };
      if (emptyIndex >= 0 && prev.length === 1) return [line];
      return [...prev, line];
    });
    setDirty(true);
  }

  function addOption(kind: OptionKind) {
    const prime = kind === "prime" && primeTypes.length === 1 ? primeTypes[0] : null;
    setOptions((prev) => [...prev, prime ? primeOption(prime) : blankOption(kind)]);
    setDirty(true);
  }
  function updateOption(key: string, patch: Partial<EditorOption>) {
    setOptions((prev) => prev.map((o) => (o.key === key ? { ...o, ...patch } : o)));
    setDirty(true);
  }
  function removeOption(key: string) {
    setOptions((prev) => prev.filter((o) => o.key !== key));
    setDirty(true);
  }
  /** Curseur de la vue marge : pilote la première remise (en %), la crée ou l'enlève. */
  function setGlobalRemise(bp: number) {
    const value = String(bp / 100).replace(".", ",");
    setOptions((prev) => {
      const i = prev.findIndex((o) => o.kind === "remise");
      if (i < 0) return bp > 0 ? [...prev, { ...blankOption("remise"), mode: "percent", value }] : prev;
      if (bp === 0) return prev.filter((_, k) => k !== i);
      return prev.map((o, k) => (k === i ? { ...o, mode: "percent", value } : o));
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
        unitCostCents: l.kind === "section" ? null : computed[i].unitCostCents,
      })),
      options: options.map((o, i) => ({
        kind: o.kind,
        effect: o.kind === "autre" ? o.effect : null,
        label: o.label.trim(),
        percentBp: optionInputs[i].percentBp,
        amountCents: optionInputs[i].amountCents,
        primeTypeId: o.primeTypeId,
        mentions: o.mentions.trim() || null,
      })),
    };
  }

  const invalidLines = lines.filter(
    (l, i) =>
      l.kind === "article" &&
      (parseQuantity(l.qty) === null || parseEuros(l.price || "0") === null || computed[i].discountBp > 10000 || (showCost && !!l.cost.trim() && parseEuros(l.cost) === null)),
  );
  const invalidOptions = options.filter((o) => optionValueError(o) !== null);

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
    if (invalidOptions.length) {
      setError({ error: "Une option a un montant ou un pourcentage illisible : corrigez les cases en rouge." });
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
    <div className="space-y-4 pb-44 md:pb-6">
      {catalog && catalogLine && (() => {
        const l = lines.find((x) => x.key === catalogLine.key);
        if (!l) return null;
        const kind = l.itemKind ?? (l.unit === "h" ? "main_oeuvre" : l.unit === "forfait" ? "prestation" : "produit");
        return (
          <Sheet title="Ajouter au catalogue" onClose={() => setCatalogLine(null)} wide>
            <p className="mb-3 text-sm text-slate-600">Repris de la ligne du devis : complétez si besoin, puis enregistrez. La ligne sera reliée à l&apos;article.</p>
            <ItemForm
              mode="create"
              options={catalog.options}
              showPurchase={catalog.showPurchase}
              initial={{
                id: catalogLine.itemId,
                kind,
                name: l.designation,
                description: l.description,
                unit: l.unit,
                salePrice: l.price,
                purchasePrice: l.cost,
                pricingMode: "fixe",
                taxRateId: l.taxRateId ?? "",
              }}
              onSaved={(item) => {
                update(l.key, { itemId: item.id, itemKind: item.kind as ItemKind });
                setCatalogLine(null);
              }}
            />
          </Sheet>
        );
      })()}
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

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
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
            <div key={l.key} className={cx("glass rounded-2xl bg-white p-3 ring-1", bad ? "ring-red-300" : "ring-slate-200")}>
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
              <div className={cx("mt-2 grid gap-2", franchise ? "grid-cols-[1fr_1fr_1.3fr] sm:grid-cols-[6rem_6rem_9rem_6rem_1fr]" : "grid-cols-[1fr_1fr_1.3fr] sm:grid-cols-[6rem_6rem_9rem_6rem_minmax(8rem,16rem)_1fr]")}>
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
                  <span className="whitespace-nowrap font-bold tabular-nums">{euros(total)}</span>
                </div>
              </div>
              {(showCost || !l.itemId) && (
                <LineExtras
                  line={l}
                  index={index}
                  showCost={showCost}
                  saleCents={total}
                  costCents={computed[index].unitCostCents == null ? null : Math.round((computed[index].quantityX1000 * computed[index].unitCostCents!) / 1000)}
                  target={marginTarget}
                  beforeGlobalDiscount={totals.discountCents > 0}
                  onChange={(patch) => update(l.key, patch)}
                  onAddToCatalog={catalog && l.kind === "article" && !l.itemId && l.designation.trim() ? () => setCatalogLine({ key: l.key, itemId: crypto.randomUUID() }) : undefined}
                />
              )}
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

      {optionKindsFor(type).length > 0 && (
        <OptionsSection
          type={type}
          options={options}
          amounts={totals.amounts}
          primeTypes={primeTypes}
          onAdd={addOption}
          onChange={updateOption}
          onRemove={removeOption}
        />
      )}

      {showCost && type !== "avoir" && (
        <MarginPanel lines={marginLines} discountCents={totals.discountCents} remiseBp={remiseBp} onRemise={setGlobalRemise} />
      )}

      <section className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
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
        <dl className="space-y-1.5 self-start glass rounded-2xl bg-white p-4 text-[15px] ring-1 ring-slate-200">
          {totals.discountCents > 0 && (
            <>
              <div className="flex justify-between text-sm text-slate-600">
                <dt>Total HT avant remise</dt>
                <dd className="tabular-nums">{euros(totals.totalHtCents + totals.discountCents)}</dd>
              </div>
              <div className="flex justify-between text-sm text-slate-600">
                <dt>Remises</dt>
                <dd className="tabular-nums">{euros(-totals.discountCents)}</dd>
              </div>
            </>
          )}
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
          {options.map((o, i) =>
            optionEffect(optionInputs[i]) === "net_a_payer" && totals.amounts[i] > 0 ? (
              <div key={o.key} className="flex justify-between gap-3 text-sm text-slate-600">
                <dt className="min-w-0 truncate">{o.label || OPTION_KINDS[o.kind].label}</dt>
                <dd className="tabular-nums">{euros(-totals.amounts[i])}</dd>
              </div>
            ) : null,
          )}
          {totals.deductionCents + totals.primeCents > 0 && (
            <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-brand-800">
              <dt>{type === "devis" ? "Reste à charge du client" : "Net à payer"}</dt>
              <dd className="tabular-nums">{euros(totals.netToPayCents)}</dd>
            </div>
          )}
        </dl>
      </section>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:sticky md:bottom-4 md:rounded-2xl md:border md:shadow-lg">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
          <p className="flex w-full items-baseline justify-between gap-3 text-sm text-slate-600 sm:block sm:w-auto sm:min-w-0 sm:flex-1" role="status">
            <span className="whitespace-nowrap font-bold text-ink">
              {euros(franchise ? totals.totalHtCents : totals.totalTtcCents)}
              {franchise ? "" : " TTC"}
              {totals.deductionCents + totals.primeCents > 0 && <span className="font-normal text-slate-600"> · client {euros(totals.netToPayCents)}</span>}
            </span>
            <span className="min-w-0 truncate text-xs sm:block">
              {marginTotal && marginTotal.saleCents > 0 && marginTotal.costCents > 0 && (
                <span className="font-bold text-ink sm:hidden">Marge {pct(marginTotal.rateBp)} · </span>
              )}
              {pending ? "Enregistrement…" : dirty ? "Modifications non enregistrées" : (saved ?? "Brouillon")}
            </span>
          </p>
          {marginTotal && marginTotal.saleCents > 0 && marginTotal.costCents > 0 && (
            <a
              href="#marge-titre"
              data-testid="margin-chip"
              className={cx(
                "hidden shrink-0 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums ring-1 sm:inline-block",
                { bon: "bg-emerald-50 text-emerald-800 ring-emerald-200", moyen: "bg-amber-50 text-amber-900 ring-amber-200", faible: "bg-red-50 text-red-800 ring-red-200" }[
                  marginLevel(marginTotal.rateBp, marginTarget)
                ],
              )}
              title="Taux de marque : voir la rentabilité"
            >
              Marge {pct(marginTotal.rateBp)}
            </a>
          )}
          <button type="button" onClick={onPreview} disabled={pending} className={cx(buttonStyles.ghost, "px-3")} title="Aperçu PDF">
            <Icon name="doc" /> <span className="hidden sm:inline">Aperçu</span>
          </button>
          <button type="button" onClick={onSave} disabled={pending} className={cx(buttonStyles.secondary, "flex-1 px-4 sm:flex-none")}>
            Enregistrer
          </button>
          {canFinalize && (
            <button type="button" onClick={onFinalize} disabled={pending} className={cx(buttonStyles.primary, "flex-1 px-4 sm:flex-none")}>
              Valider
            </button>
          )}
        </div>
      </div>

      {picker && <CatalogPicker onPick={addItem} onClose={() => setPicker(false)} />}
    </div>
  );
}

/** Sous la ligne : nature (lignes libres) et coût d'achat avec la marge de la ligne. */
function LineExtras({
  line,
  index,
  showCost,
  saleCents,
  costCents,
  target,
  beforeGlobalDiscount,
  onChange,
  onAddToCatalog,
}: {
  line: EditorLine;
  index: number;
  showCost: boolean;
  saleCents: number;
  costCents: number | null;
  target: number;
  beforeGlobalDiscount: boolean;
  onChange: (patch: Partial<EditorLine>) => void;
  onAddToCatalog?: () => void;
}) {
  const margin = costCents == null ? null : saleCents - costCents;
  const rateBp = margin == null || saleCents <= 0 ? null : Math.round((margin * 10000) / saleCents);
  const level = marginLevel(rateBp, target);
  const badCost = !!line.cost.trim() && parseEuros(line.cost) === null;
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-dashed border-slate-200 pt-2">
      {!line.itemId && (
        <label className="min-w-[9rem] flex-1 sm:flex-none">
          <span className="mb-0.5 block text-xs text-slate-500">Nature</span>
          <select
            className="input py-2"
            value={line.itemKind ?? ""}
            onChange={(e) => onChange({ itemKind: (e.target.value || null) as ItemKind | null })}
            aria-label={`Nature de la ligne ${index + 1}`}
          >
            <option value="">Non précisée</option>
            {ITEM_KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {onAddToCatalog && (
        <button type="button" onClick={onAddToCatalog} className="min-h-11 rounded-lg px-2 text-sm font-bold text-brand-700 hover:bg-brand-50" data-testid={`add-to-catalog-${index}`}>
          <Icon name="tag" className="mr-1 inline size-4" />
          Ajouter au catalogue
        </button>
      )}
      {showCost && (
        <>
          <label className="w-[9rem]">
            <span className="mb-0.5 block text-xs text-slate-500">Coût d&apos;achat unitaire HT</span>
            <input
              className={cx("input py-2 text-right tabular-nums", badCost && "ring-2 ring-red-400")}
              inputMode="decimal"
              value={line.cost}
              onChange={(e) => onChange({ cost: e.target.value })}
              placeholder="Inconnu"
              aria-label={`Coût d'achat unitaire de la ligne ${index + 1}`}
            />
          </label>
          <p className="ml-auto pb-2 text-right text-sm" data-testid={`line-margin-${index}`}>
            {margin == null ? (
              <span className="text-slate-400">Marge inconnue</span>
            ) : (
              <>
                <span className="text-slate-500">{beforeGlobalDiscount ? "Marge avant remise globale " : "Marge "}</span>
                <span className="font-bold tabular-nums">{euros(margin)}</span>{" "}
                <span
                  className={cx(
                    "rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                    { bon: "bg-emerald-50 text-emerald-800", moyen: "bg-amber-50 text-amber-900", faible: "bg-red-50 text-red-800" }[level],
                  )}
                >
                  {pct(rateBp)}
                </span>
              </>
            )}
          </p>
        </>
      )}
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


// ─── Options de fin de document ───────────────────────────────────────────

function parsePercent(raw: string): number | null {
  const v = Number(raw.replace(/\s/g, "").replace(",", "."));
  if (!raw.trim() || !Number.isFinite(v) || v < 0 || v > 100) return null;
  return Math.round(v * 100);
}

function optionValueError(o: EditorOption): string | null {
  if (o.mode === "none") return null;
  if (!o.value.trim()) return o.kind === "autre" && o.effect === "mention" ? null : "Montant à saisir";
  if (o.mode === "percent") return parsePercent(o.value) === null ? "Pourcentage entre 0 et 100" : null;
  const c = parseEuros(o.value);
  return c === null || c < 0 ? "Montant illisible" : null;
}

function optionToInput(o: EditorOption) {
  const base = { kind: o.kind, effect: o.effect, treatment: o.treatment };
  const mentionOnly = o.kind === "autre" && o.effect === "mention";
  if (o.mode === "none") return { ...base, percentBp: null, amountCents: null };
  if (!o.value.trim()) return { ...base, percentBp: null, amountCents: mentionOnly ? null : 0 };
  if (o.mode === "percent") return { ...base, percentBp: parsePercent(o.value), amountCents: null };
  return { ...base, percentBp: null, amountCents: parseEuros(o.value) ?? 0 };
}

const DEFAULT_MODE: Record<OptionKind, "percent" | "amount"> = { remise: "percent", prorata: "percent", acompte: "percent", prime: "amount", autre: "amount" };

function blankOption(kind: OptionKind): EditorOption {
  return {
    key: newKey(),
    kind,
    effect: kind === "autre" ? "net_a_payer" : optionEffect({ kind }),
    label: OPTION_KINDS[kind].defaultLabel,
    mode: DEFAULT_MODE[kind],
    value: kind === "acompte" ? "30" : "",
    primeTypeId: null,
    treatment: kind === "prime" ? "avancee" : null,
    payer: null,
    mentions: "",
  };
}

function primeOption(p: PrimeOption, key = newKey()): EditorOption {
  return {
    key,
    kind: "prime",
    effect: optionEffect({ kind: "prime", treatment: p.treatment }),
    label: p.label,
    mode: p.defaultPercentBp != null ? "percent" : "amount",
    value: p.defaultPercentBp != null ? String(p.defaultPercentBp / 100).replace(".", ",") : p.defaultAmountCents != null ? centsToInput(p.defaultAmountCents) : "",
    primeTypeId: p.id,
    treatment: p.treatment,
    payer: p.payer,
    mentions: p.mentions ?? "",
  };
}

const EFFECT_LABELS: Record<OptionEffect, string> = {
  avant_tva: "Avant TVA (comme une remise)",
  net_a_payer: "Déduit du net à payer",
  mention: "Mention seulement",
};

function OptionsSection({
  type,
  options,
  amounts,
  primeTypes,
  onAdd,
  onChange,
  onRemove,
}: {
  type: DocKind;
  options: EditorOption[];
  amounts: number[];
  primeTypes: PrimeOption[];
  onAdd: (k: OptionKind) => void;
  onChange: (key: string, patch: Partial<EditorOption>) => void;
  onRemove: (key: string) => void;
}) {
  const kinds = optionKindsFor(type);
  return (
    <section className="space-y-3" aria-labelledby="options-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="options-title" className="text-[17px] font-bold">
            Options en fin de {type === "devis" ? "devis" : "document"}
          </h2>
          <p className="text-sm text-slate-500">Remise, prorata, acompte, primes et mentions : calculés et imprimés sous les totaux.</p>
        </div>
        <label className="w-full sm:w-64">
          <span className="sr-only">Ajouter une option</span>
          <select
            className="input font-bold text-brand-700"
            value=""
            onChange={(e) => {
              if (e.target.value) onAdd(e.target.value as OptionKind);
            }}
          >
            <option value="">+ Ajouter une option…</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {OPTION_KINDS[k].label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {options.map((o, i) => {
        const err = optionValueError(o);
        const effect = optionEffect(o);
        return (
          <div key={o.key} className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200" data-option={o.kind}>
            <div className="mb-3 flex items-center gap-2">
              <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-sm font-bold text-brand-800">{OPTION_KINDS[o.kind].label}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-slate-500">
                {o.kind === "autre" ? EFFECT_LABELS[o.effect] : o.kind === "prime" && o.treatment === "informative" ? "Perçue par le client : indiquée seulement" : OPTION_KINDS[o.kind].hint}
              </span>
              {(o.mode !== "none" || amounts[i] > 0) && (
                <span className="font-bold tabular-nums">
                  {effect === "mention" ? "" : "−"}
                  {euros(amounts[i])}
                </span>
              )}
              <button type="button" onClick={() => onRemove(o.key)} aria-label="Retirer l'option" className="grid size-9 place-items-center rounded-lg text-red-600 hover:bg-red-50">
                ✕
              </button>
            </div>

            {o.kind === "prime" && (
              <label className="mb-3 block">
                <span className="mb-0.5 block text-xs text-slate-500">Prime enregistrée</span>
                <select
                  className="input py-2"
                  value={o.primeTypeId ?? ""}
                  onChange={(e) => {
                    const p = primeTypes.find((x) => x.id === e.target.value);
                    onChange(o.key, p ? primeOption(p, o.key) : { primeTypeId: null, payer: null, treatment: "avancee", effect: "net_a_payer" });
                  }}
                >
                  <option value="">Prime libre (saisie ici)</option>
                  {primeTypes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-slate-500">
                  {o.payer ? `Versée par ${o.payer}. ` : ""}
                  <Link href="/reglages/primes" target="_blank" className="font-bold text-brand-700 underline">
                    Gérer mes primes
                  </Link>
                </span>
              </label>
            )}

            <div className="grid grid-cols-[1fr_7rem_5.5rem] gap-2 sm:grid-cols-[1fr_9rem_6rem]">
              <label>
                <span className="mb-0.5 block text-xs text-slate-500">Libellé imprimé</span>
                <input className={cx("input py-2", !o.label.trim() && "ring-2 ring-red-400")} value={o.label} onChange={(e) => onChange(o.key, { label: e.target.value })} />
              </label>
              <label>
                <span className="mb-0.5 block text-xs text-slate-500">{o.mode === "percent" ? "Pourcentage" : "Montant"}</span>
                <input
                  className={cx("input py-2 text-right tabular-nums", err && "ring-2 ring-red-400")}
                  inputMode="decimal"
                  value={o.value}
                  disabled={o.mode === "none"}
                  onChange={(e) => onChange(o.key, { value: e.target.value })}
                  placeholder={o.mode === "percent" ? "10" : "0,00"}
                />
              </label>
              <label>
                <span className="mb-0.5 block text-xs text-slate-500">En</span>
                <select
                  className="input py-2"
                  aria-label="Pourcentage ou montant"
                  value={o.mode}
                  onChange={(e) => onChange(o.key, { mode: e.target.value as EditorOption["mode"] })}
                >
                  <option value="percent">%</option>
                  <option value="amount">€</option>
                  {o.kind === "autre" && o.effect === "mention" && <option value="none">Aucun</option>}
                </select>
              </label>
            </div>
            {err && <p className="mt-1 text-sm text-red-700">{err}</p>}

            {o.kind === "autre" && (
              <label className="mt-3 block">
                <span className="mb-0.5 block text-xs text-slate-500">Effet sur le document</span>
                <select className="input py-2" value={o.effect} onChange={(e) => onChange(o.key, { effect: e.target.value as OptionEffect })}>
                  {(type === "avoir" ? (["avant_tva"] as const) : (["avant_tva", "net_a_payer", "mention"] as const)).map((ef) => (
                    <option key={ef} value={ef}>
                      {EFFECT_LABELS[ef]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(o.kind === "prime" || o.kind === "autre") && (
              <label className="mt-3 block">
                <span className="mb-0.5 block text-xs text-slate-500">Mentions imprimées (une par ligne)</span>
                <textarea className="input" rows={2} value={o.mentions} onChange={(e) => onChange(o.key, { mentions: e.target.value })} />
              </label>
            )}
          </div>
        );
      })}
    </section>
  );
}
