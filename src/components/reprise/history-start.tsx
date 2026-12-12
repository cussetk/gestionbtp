"use client";

import { useMemo, useState, useTransition } from "react";
import { createHistoryDraftAction } from "@/app/(app)/reprise/actions";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import {
  detectHistHeaderRow,
  guessHistMapping,
  HIST_FIELDS,
  MAX_HISTORY_DOCS,
  readHistory,
  SOURCES,
  type HistField,
  type HistMapping,
  type HistType,
} from "@/lib/history-import";
import { FormError, Icon, buttonStyles, cx } from "../ui";
import { readTable } from "../import/files";

type Defaults = { today: string; quoteValidityDays: number; paymentTermsDays: number; defaultRateBp: number };

const GROUPS: { key: "document" | "client" | "montants" | "lignes"; label: string }[] = [
  { key: "document", label: "Document" },
  { key: "client", label: "Client" },
  { key: "montants", label: "Montants et règlements" },
  { key: "lignes", label: "Détail des lignes (facultatif)" },
];

function columnLabel(header: unknown[], i: number): string {
  const letter = i < 26 ? String.fromCharCode(65 + i) : `C${i + 1}`;
  const h = String(header[i] ?? "").trim();
  return h ? `${letter} : ${h.slice(0, 40)}` : `Colonne ${letter}`;
}

function HowTo({ source }: { source: string }) {
  if (source === "EBP") {
    return (
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
        <li>Dans EBP, ouvrez la liste des factures (puis celle des devis, et celle des avoirs).</li>
        <li>
          Affichez au moins les colonnes : n° de pièce, date, code client, nom du client, total HT, total TTC et reste à payer (ou état). L&apos;adresse, le
          téléphone et l&apos;e-mail du client sont un plus.
        </li>
        <li>Exportez la liste au format Excel (.xlsx) ou Texte (.txt, .csv). Pour un ancien fichier .xls, ouvrez-le dans Excel et enregistrez-le en .xlsx.</li>
        <li>
          Pour retrouver aussi les climatiseurs posés et les entretiens, utilisez l&apos;export paramétrable d&apos;EBP avec le détail des lignes (désignation,
          quantité, prix).
        </li>
      </ol>
    );
  }
  return (
    <p className="text-sm text-slate-700">
      Exportez la liste de vos factures (et de vos devis) au format Excel (.xlsx) ou CSV : une ligne par document, ou une ligne par article avec le numéro du
      document répété. Il faut au moins le numéro, la date, le client et un montant.
    </p>
  );
}

export function HistoryStart({ defaults }: { defaults: Defaults }) {
  const [source, setSource] = useState<string>("EBP");
  const [table, setTable] = useState<{ rows: unknown[][]; name: string; sheet?: string } | null>(null);
  const [headerIndex, setHeaderIndex] = useState(0);
  const [mapping, setMapping] = useState<HistMapping>({});
  const [defaultType, setDefaultType] = useState<HistType>("facture");
  const [unknownPaidAsPaid, setUnknownPaidAsPaid] = useState(true);
  const [closeOldQuotes, setCloseOldQuotes] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function onFile(file: File | undefined) {
    setError(null);
    setTable(null);
    if (!file) return;
    try {
      const t = await readTable(file);
      if (t.rows.length < 2) throw new Error("Ce fichier ne contient pas de tableau lisible.");
      const h = detectHistHeaderRow(t.rows);
      setTable({ ...t, name: file.name });
      setHeaderIndex(h);
      setMapping(guessHistMapping(t.rows[h]));
      if (/devis/i.test(file.name)) setDefaultType("devis");
      else if (/avoir/i.test(file.name)) setDefaultType("avoir");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fichier illisible.");
    }
  }

  const missing = HIST_FIELDS.filter((f) => f.required && mapping[f.key] === undefined);
  const noAmount = mapping.totalHt === undefined && mapping.totalTtc === undefined && mapping.lineTotal === undefined && mapping.linePrice === undefined;
  const result = useMemo(
    () =>
      table && missing.length === 0 && !noAmount
        ? readHistory(table.rows, headerIndex, mapping, { ...defaults, defaultType, unknownPaidAsPaid, closeOldQuotes })
        : null,
    [table, headerIndex, mapping, defaults, defaultType, unknownPaidAsPaid, closeOldQuotes, missing.length, noAmount],
  );
  const header = table?.rows[headerIndex] ?? [];
  const width = table ? Math.max(...table.rows.slice(0, 50).map((r) => r.length)) : 0;
  const count = (t: HistType) => result?.docs.filter((d) => d.type === t).length ?? 0;
  const assumed = result?.docs.filter((d) => d.paidAssumed).length ?? 0;
  const lineFields = HIST_FIELDS.filter((f) => f.group === "lignes");
  const hasLines = lineFields.some((f) => mapping[f.key] !== undefined);

  function setField(key: HistField, value: string) {
    setMapping((m) => ({ ...m, [key]: value === "" ? undefined : Number(value) }));
  }

  function submit() {
    if (!result) return;
    setError(null);
    start(async () => {
      const res = await createHistoryDraftAction({ source, fileName: table?.name ?? null, docs: result.docs, skipped: result.skipped });
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <label htmlFor="source" className="block text-[17px] font-bold">
          De quel logiciel viennent vos documents ?
        </label>
        <select id="source" className="input" value={source} onChange={(e) => setSource(e.target.value)}>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          <p className="mb-1 text-sm font-bold text-slate-600">Comment exporter</p>
          <HowTo source={source} />
        </div>
      </section>

      <section className="space-y-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <div>
          <h2 className="text-[17px] font-bold">Fichier exporté</h2>
          <p className="mt-0.5 text-sm text-slate-500">Excel (.xlsx), CSV ou TXT. Le fichier est lu sur votre appareil : rien n&apos;est enregistré avant votre validation.</p>
        </div>
        <input type="file" accept=".xlsx,.csv,.txt,text/csv,text/plain" className="sr-only" id="history-file" onChange={(e) => onFile(e.target.files?.[0])} />
        <label htmlFor="history-file" className={cx(buttonStyles.secondary, "w-full cursor-pointer border-2 border-dashed border-slate-300 ring-0 sm:w-auto")}>
          <Icon name="upload" /> {table ? "Choisir un autre fichier" : "Choisir le fichier"}
        </label>
        <FormError message={error ?? undefined} />

        {table && (
          <>
            <p className="text-sm text-slate-600">
              <span className="font-bold">{table.name}</span>
              {table.sheet ? `, feuille « ${table.sheet} »` : ""} : {table.rows.length} lignes lues.
            </p>

            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Ligne des intitulés</span>
                <select
                  className="input"
                  value={headerIndex}
                  onChange={(e) => {
                    const h = Number(e.target.value);
                    setHeaderIndex(h);
                    setMapping(guessHistMapping(table.rows[h]));
                  }}
                >
                  {table.rows.slice(0, 20).map((r, i) => (
                    <option key={i} value={i}>
                      Ligne {i + 1} : {r.filter((c) => c !== null && c !== "").slice(0, 3).join(" | ").slice(0, 50)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block min-w-0">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Ce fichier contient surtout</span>
                <select id="defaultType" className="input" value={defaultType} onChange={(e) => setDefaultType(e.target.value as HistType)}>
                  <option value="facture">Des factures</option>
                  <option value="devis">Des devis</option>
                  <option value="avoir">Des avoirs</option>
                </select>
                <span className="mt-1 block text-xs text-slate-500">Utilisé quand ni une colonne « Type » ni le numéro (FA…, DE…, AV…) ne le disent.</span>
              </label>
            </div>

            {GROUPS.map((g) => {
              const fields = HIST_FIELDS.filter((f) => f.group === g.key);
              const body = (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {fields.map((f) => (
                    <label key={f.key} className="block min-w-0">
                      <span className="mb-1.5 block text-sm font-medium text-slate-700">
                        {f.label}
                        {f.required ? " *" : ""}
                      </span>
                      <select className="input" aria-label={f.label} value={mapping[f.key] ?? ""} onChange={(e) => setField(f.key, e.target.value)}>
                        <option value="">{f.required ? "Choisir la colonne…" : "Aucune"}</option>
                        {Array.from({ length: width }, (_, i) => (
                          <option key={i} value={i}>
                            {columnLabel(header, i)}
                          </option>
                        ))}
                      </select>
                      {f.hint && <span className="mt-1 block text-xs text-slate-500">{f.hint}</span>}
                    </label>
                  ))}
                </div>
              );
              return g.key === "lignes" ? (
                <details key={g.key} open={hasLines} className="rounded-xl ring-1 ring-slate-200">
                  <summary className="cursor-pointer px-3 py-3 text-sm font-bold text-slate-700">{g.label}</summary>
                  <div className="px-3 pb-3">{body}</div>
                </details>
              ) : (
                <fieldset key={g.key} className="space-y-2">
                  <legend className="mb-2 text-sm font-bold text-slate-600">{g.label}</legend>
                  {body}
                </fieldset>
              );
            })}

            <div className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-5" checked={unknownPaidAsPaid} onChange={(e) => setUnknownPaidAsPaid(e.target.checked)} />
                <span>
                  <span className="font-bold">Factures sans information de règlement : les considérer comme réglées</span>
                  <span className="block text-slate-600">Évite de relancer des clients pour de vieilles factures déjà payées. Décochez si le fichier ne contient que des impayés.</span>
                </span>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-5" checked={closeOldQuotes} onChange={(e) => setCloseOldQuotes(e.target.checked)} />
                <span>
                  <span className="font-bold">Devis expirés sans réponse : les classer perdus</span>
                  <span className="block text-slate-600">Les devis récents restent à relancer.</span>
                </span>
              </label>
            </div>

            {missing.length > 0 || noAmount ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Indiquez la colonne : {[...missing.map((f) => f.label), ...(noAmount ? ["un montant (total HT, total TTC ou montant des lignes)"] : [])].join(", ")}.
              </p>
            ) : (
              result && (
                <>
                  <p className="text-[15px]" role="status">
                    <span className="font-bold">
                      {count("facture")} facture{count("facture") > 1 ? "s" : ""}, {count("devis")} devis, {count("avoir")} avoir{count("avoir") > 1 ? "s" : ""}
                    </span>{" "}
                    lus
                    {result.skipped.length > 0 && `, ${result.skipped.length} ligne${result.skipped.length > 1 ? "s" : ""} écartée${result.skipped.length > 1 ? "s" : ""}`}.
                    {assumed > 0 && ` ${assumed} facture${assumed > 1 ? "s" : ""} sans information de règlement.`}
                  </p>
                  <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200">
                    <table className="w-full text-left text-sm">
                      <caption className="bg-slate-50 px-3 py-2 text-left text-xs font-bold text-slate-500">Aperçu des premiers documents</caption>
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-3 py-2">N°</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Client</th>
                          <th className="px-3 py-2 text-right">TTC</th>
                          {hasLines && <th className="px-3 py-2 text-right">Lignes</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {result.docs.slice(0, 6).map((d) => (
                          <tr key={d.key}>
                            <td className="px-3 py-2 font-medium">{d.number}</td>
                            <td className="px-3 py-2 text-slate-600">{formatIsoDate(d.issueDate, "medium")}</td>
                            <td className="px-3 py-2">{d.client.name}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{euros(d.totalTtcCents)}</td>
                            {hasLines && <td className="px-3 py-2 text-right tabular-nums">{d.lines.length}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {result.docs.length > MAX_HISTORY_DOCS && (
                    <p className="text-sm font-bold text-red-700">
                      {result.docs.length} documents : {MAX_HISTORY_DOCS} au maximum par import. Exportez une année à la fois.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={submit}
                    disabled={pending || result.docs.length === 0 || result.docs.length > MAX_HISTORY_DOCS}
                    className={cx(buttonStyles.primary, "w-full sm:w-auto")}
                  >
                    {pending ? "Préparation…" : `Relire les ${result.docs.length} documents avant de les reprendre`}
                  </button>
                </>
              )
            )}
          </>
        )}
      </section>
    </div>
  );
}
