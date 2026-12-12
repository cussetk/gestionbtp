"use client";

import Link from "@/components/link";
import { useActionState, useState, useTransition } from "react";
import { abandonHistoryAction, applyHistoryAction, cancelHistoryAction } from "@/app/(app)/reprise/actions";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { addMonths, equipmentKindLabel } from "@/lib/fluids";
import type { HistorySummary } from "@/lib/history-import";
import type { HistoryReview as Review } from "@/server/history-import";
import { FormError, Icon, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

type Tab = "documents" | "clients" | "parc" | "contrats" | "ecartes";
type DocFilter = "tous" | "verifier" | "doublons";

const PAGE = 100;
const TYPE_LABEL = { facture: "Facture", devis: "Devis", avoir: "Avoir" } as const;
const MATCH_LABEL = { code: "même code client", nom: "même nom", email: "même e-mail", telephone: "même téléphone" } as const;
const FREQUENCIES = [3, 4, 6, 12, 24];

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n > 1 ? many : one}`;
}

function docState(d: Review["docs"][number]): string {
  if (d.type === "facture") {
    const left = d.totalTtcCents - d.paidCents;
    if (left <= 0) return d.paidAssumed ? "Réglée (supposée)" : "Réglée";
    return d.paidCents > 0 ? `Reste ${euros(left)}` : "Non réglée";
  }
  if (d.type === "devis") {
    if (d.quoteState === "facture") return "Facturé";
    if (d.quoteState === "accepte") return "Accepté";
    if (d.quoteState === "refuse") return d.autoClosed ? "Sans réponse, classé perdu" : "Refusé";
    return "En attente";
  }
  return "Avoir";
}

function Done({ summary, id, canCancel, cancelledAt }: { summary: HistorySummary; id: string; canCancel: boolean; cancelledAt?: string }) {
  const [state, action] = useActionState(cancelHistoryAction, {});
  if (cancelledAt) {
    return (
      <section className="rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-200" role="status">
        <h2 className="text-lg font-bold">Import annulé</h2>
        <p className="mt-1 text-[15px] text-slate-700">Les documents, appareils et contrats repris ont été retirés le {new Date(cancelledAt).toLocaleDateString("fr-FR")}.</p>
        <Link href="/reprise" className={cx(buttonStyles.primary, "mt-4")}>
          Reprendre un autre fichier
        </Link>
      </section>
    );
  }
  return (
    <section className="rounded-2xl bg-emerald-50 p-5 ring-1 ring-emerald-200" role="status">
      <h2 className="flex items-center gap-2 text-lg font-bold text-emerald-900">
        <Icon name="check" /> Historique repris
      </h2>
      <ul className="mt-2 space-y-0.5 text-[15px] text-emerald-950">
        <li>
          {plural(summary.factures, "facture")}, {summary.devis} devis et {plural(summary.avoirs, "avoir")}
        </li>
        <li>
          {plural(summary.clientsCreated, "client créé", "clients créés")}, {plural(summary.clientsMatched, "client existant complété", "clients existants complétés")}
        </li>
        {summary.equipments > 0 && <li>{plural(summary.equipments, "appareil ajouté", "appareils ajoutés")} au parc</li>}
        {(summary.contractsCreated > 0 || summary.contractsUpdated > 0) && (
          <li>
            {plural(summary.contractsCreated, "contrat d'entretien créé", "contrats d'entretien créés")}
            {summary.contractsUpdated > 0 && `, ${plural(summary.contractsUpdated, "contrat mis à jour", "contrats mis à jour")}`}
          </li>
        )}
        {summary.ignored > 0 && <li>{plural(summary.ignored, "document non repris", "documents non repris")}</li>}
      </ul>
      <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
        <Link href="/factures" className={buttonStyles.primary}>
          Voir les factures
        </Link>
        <Link href="/tableau-de-bord" className={buttonStyles.secondary}>
          Tableau de bord
        </Link>
        {summary.equipments > 0 && (
          <Link href="/parc" className={buttonStyles.secondary}>
            Parc
          </Link>
        )}
        {summary.contractsCreated + summary.contractsUpdated > 0 && (
          <Link href="/contrats?filtre=visites" className={buttonStyles.secondary}>
            Visites d&apos;entretien à prévoir
          </Link>
        )}
      </div>
      {canCancel && (
        <form action={action} className="mt-5 border-t border-emerald-200 pt-4">
          <input type="hidden" name="id" value={id} />
          <p className="text-sm text-emerald-950">Une erreur dans le fichier ? Vous pouvez tout retirer tant que rien n&apos;a été fait sur ces documents ici.</p>
          <SubmitButton variant="danger" className="mt-2" confirm="Retirer tous les documents, appareils et contrats repris par cet import ?">
            Annuler cet import
          </SubmitButton>
          <FormError message={state.error} />
        </form>
      )}
    </section>
  );
}

export function HistoryReview({ review }: { review: Review }) {
  const [tab, setTab] = useState<Tab>("documents");
  const [filter, setFilter] = useState<DocFilter>("tous");
  const [shown, setShown] = useState(PAGE);
  const [docsOn, setDocsOn] = useState(() => new Set(review.docs.filter((d) => !d.duplicate).map((d) => d.key)));
  const [newClients, setNewClients] = useState(() => new Set<string>());
  const [eqOn, setEqOn] = useState(() => new Set(review.equipments.map((e) => e.key)));
  const [contracts, setContracts] = useState(() =>
    Object.fromEntries(review.contracts.map((c) => [c.key, { on: true, every: c.visitEveryMonths, next: c.nextVisitOn }])),
  );
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HistorySummary | null>(null);
  const [pending, start] = useTransition();

  if (review.status === "applique" || review.summary?.cancelledAt || result) {
    const summary = result ?? review.summary!;
    return <Done summary={summary} id={review.id} canCancel={result ? true : review.canCancel} cancelledAt={review.summary?.cancelledAt} />;
  }
  if (review.status === "abandonne") {
    return (
      <section className="rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-200">
        <p className="text-[15px]">Cet import a été abandonné : rien n&apos;a été repris.</p>
        <Link href="/reprise" className={cx(buttonStyles.primary, "mt-3")}>
          Reprendre un autre fichier
        </Link>
      </section>
    );
  }

  const clientName = new Map(review.clients.map((c) => [c.key, c.matchName ?? c.name]));
  const selected = review.docs.filter((d) => docsOn.has(d.key));
  const sum = (t: "facture" | "avoir") => selected.filter((d) => d.type === t).reduce((s, d) => s + d.totalHtCents, 0);
  const salesHt = sum("facture") - sum("avoir");
  const unpaid = selected.filter((d) => d.type === "facture").reduce((s, d) => s + Math.max(d.totalTtcCents - d.paidCents, 0), 0);
  const usedClients = new Set(selected.map((d) => d.clientKey));
  const clientsShown = review.clients.filter((c) => usedClients.has(c.key));
  const matched = clientsShown.filter((c) => c.matchId && !newClients.has(c.key)).length;
  const eqCount = review.equipments.filter((e) => eqOn.has(e.key) && docsOn.has(e.docKey)).reduce((s, e) => s + e.quantity, 0);
  const contractCount = review.contracts.filter((c) => contracts[c.key]?.on).length;
  const duplicates = review.docs.filter((d) => d.duplicate).length;
  const toCheck = review.docs.filter((d) => d.warnings.length > 0).length;

  const visible = review.docs.filter((d) => (filter === "tous" ? true : filter === "doublons" ? d.duplicate : d.warnings.length > 0));

  function toggleDoc(key: string) {
    setDocsOn((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function setAllDocs(on: boolean) {
    setDocsOn((prev) => {
      const next = new Set(prev);
      for (const d of visible) {
        if (d.duplicate) continue;
        if (on) next.add(d.key);
        else next.delete(d.key);
      }
      return next;
    });
  }

  function submit() {
    setError(null);
    if (selected.length === 0) return setError("Cochez au moins un document à reprendre.");
    start(async () => {
      const res = await applyHistoryAction({
        importId: review.id,
        docs: [...docsOn],
        newClients: [...newClients],
        equipments: review.equipments.filter((e) => eqOn.has(e.key)).map((e) => e.key),
        contracts: review.contracts
          .filter((c) => contracts[c.key]?.on)
          .map((c) => ({ key: c.key, visitEveryMonths: contracts[c.key].every, nextVisitOn: contracts[c.key].next })),
      });
      if (!res.ok) setError(res.error);
      else {
        setResult(res.summary);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  const tabs: [Tab, string, number][] = [
    ["documents", "Documents", review.docs.length],
    ["clients", "Clients", clientsShown.length],
    ["parc", "Parc", review.equipments.length],
    ["contrats", "Contrats", review.contracts.length],
    ["ecartes", "Écartés", review.skipped.length],
  ];

  return (
    <div className="space-y-4 pb-32 md:pb-4">
      <section className="grid grid-cols-2 gap-4 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-4 lg:p-6">
        <div>
          <p className="text-sm text-slate-500">À reprendre</p>
          <p className="text-2xl font-bold tabular-nums">{selected.length}</p>
          <p className="text-xs text-slate-500">
            {selected.filter((d) => d.type === "facture").length} fact., {selected.filter((d) => d.type === "devis").length} devis, {selected.filter((d) => d.type === "avoir").length} av.
          </p>
        </div>
        <div>
          <p className="text-sm text-slate-500">Chiffre d&apos;affaires HT</p>
          <p className="text-2xl font-bold tabular-nums">{euros(salesHt)}</p>
          <p className="text-xs text-slate-500">factures moins avoirs</p>
        </div>
        <div>
          <p className="text-sm text-slate-500">Reste à encaisser</p>
          <p className="text-2xl font-bold tabular-nums">{euros(unpaid)}</p>
          <p className="text-xs text-slate-500">apparaîtra dans les relances</p>
        </div>
        <div>
          <p className="text-sm text-slate-500">Clients</p>
          <p className="text-2xl font-bold tabular-nums">{clientsShown.length}</p>
          <p className="text-xs text-slate-500">
            {clientsShown.length - matched} nouveaux, {matched} déjà chez vous
          </p>
        </div>
      </section>

      {(duplicates > 0 || toCheck > 0) && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          {duplicates > 0 && `${plural(duplicates, "document déjà présent", "documents déjà présents")} (même numéro) : non repris. `}
          {toCheck > 0 && `${plural(toCheck, "document à vérifier", "documents à vérifier")} (filtre « À vérifier »).`}
        </p>
      )}

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1" role="tablist" aria-label="Contenu de l'import">
        {tabs.map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cx("flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-bold", tab === key ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}
          >
            {label} <span className="tabular-nums text-slate-500">{n}</span>
          </button>
        ))}
      </div>

      {tab === "documents" && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value as DocFilter)} aria-label="Filtrer les documents">
              <option value="tous">Tous ({review.docs.length})</option>
              <option value="verifier">À vérifier ({toCheck})</option>
              <option value="doublons">Déjà présents ({duplicates})</option>
            </select>
            <button type="button" className={cx(buttonStyles.ghost, "px-3 text-sm")} onClick={() => setAllDocs(true)}>
              Tout cocher
            </button>
            <button type="button" className={cx(buttonStyles.ghost, "px-3 text-sm")} onClick={() => setAllDocs(false)}>
              Tout décocher
            </button>
          </div>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
            {visible.slice(0, shown).map((d) => (
              <li key={d.key} className={cx("flex items-start gap-3 px-4 py-3", d.duplicate && "bg-slate-50 text-slate-500")}>
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0"
                  checked={docsOn.has(d.key)}
                  disabled={d.duplicate}
                  onChange={() => toggleDoc(d.key)}
                  aria-label={`Reprendre ${TYPE_LABEL[d.type].toLowerCase()} ${d.number}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    {TYPE_LABEL[d.type]} {d.number}
                    <span className="font-normal text-slate-500"> du {formatIsoDate(d.issueDate, "medium")}</span>
                  </span>
                  <span className="block truncate text-sm text-slate-600">
                    {d.clientName}
                    {d.subject ? `, ${d.subject}` : ""}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {d.duplicate ? "Déjà présent : non repris" : docState(d)}
                    {d.lineCount > 0 && `, ${plural(d.lineCount, "ligne")}`}
                  </span>
                  {d.warnings.map((w) => (
                    <span key={w} className="mt-1 block text-xs font-medium text-amber-800">
                      {w}
                    </span>
                  ))}
                </span>
                <span className="shrink-0 text-right font-bold tabular-nums">{euros(d.totalTtcCents)}</span>
              </li>
            ))}
            {visible.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">Aucun document dans ce filtre.</li>}
          </ul>
          {visible.length > shown && (
            <button type="button" className={cx(buttonStyles.secondary, "w-full")} onClick={() => setShown((n) => n + PAGE)}>
              Afficher {Math.min(PAGE, visible.length - shown)} de plus
            </button>
          )}
        </section>
      )}

      {tab === "clients" && (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
          {clientsShown.map((c) => (
            <li key={c.key} className="px-4 py-3">
              <span className="block font-bold">
                {c.name}
                {c.ref && <span className="font-normal text-slate-500"> ({c.ref})</span>}
              </span>
              <span className="block text-sm text-slate-600">
                {[c.addressLine1, [c.postalCode, c.city].filter(Boolean).join(" "), c.phone, c.email].filter(Boolean).join(", ") || "Sans coordonnées"}
              </span>
              {c.matchId ? (
                <label className="mt-1 flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5"
                    checked={!newClients.has(c.key)}
                    onChange={() =>
                      setNewClients((prev) => {
                        const next = new Set(prev);
                        if (next.has(c.key)) next.delete(c.key);
                        else next.add(c.key);
                        return next;
                      })
                    }
                  />
                  <span>
                    Rattacher à <span className="font-bold">{c.matchName}</span> ({MATCH_LABEL[c.matchedBy!]})
                    {newClients.has(c.key) && <span className="block text-amber-800">Une nouvelle fiche client sera créée.</span>}
                  </span>
                </label>
              ) : (
                <span className="mt-1 inline-block rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-800">Nouveau client</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {tab === "parc" && (
        <section className="space-y-2">
          <p className="text-sm text-slate-600">
            Climatiseurs repérés dans les lignes des factures. Chaque appareil coché est ajouté au parc du client, avec la date de pose ; complétez ensuite le
            fluide et la charge pour suivre les contrôles d&apos;étanchéité.
          </p>
          {review.equipments.length === 0 ? (
            <p className="glass rounded-2xl bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">
              Aucun appareil repéré. Il faut un export avec le détail des lignes (désignations).
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {review.equipments.map((e) => {
                const docOn = docsOn.has(e.docKey);
                return (
                  <li key={e.key} className={cx("flex items-start gap-3 px-4 py-3", !docOn && "text-slate-400")}>
                    <input
                      type="checkbox"
                      className="mt-1 size-5 shrink-0"
                      checked={eqOn.has(e.key) && docOn}
                      disabled={!docOn}
                      onChange={() =>
                        setEqOn((prev) => {
                          const next = new Set(prev);
                          if (next.has(e.key)) next.delete(e.key);
                          else next.add(e.key);
                          return next;
                        })
                      }
                      aria-label={`Ajouter au parc : ${e.designation}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">
                        {e.quantity > 1 ? `${e.quantity} × ` : ""}
                        {equipmentKindLabel(e.kind)}
                        {e.brand ? ` ${e.brand}` : ""}
                        {e.powerKw ? `, ${e.powerKw} kW` : ""}
                      </span>
                      <span className="block text-sm text-slate-600">{e.designation}</span>
                      <span className="block text-xs text-slate-500">
                        {clientName.get(e.clientKey)}, facture {e.docNumber} du {formatIsoDate(e.installedOn, "medium")}
                        {!docOn && " (facture non reprise)"}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === "contrats" && (
        <section className="space-y-2">
          <p className="text-sm text-slate-600">
            Clients qui ont des factures d&apos;entretien ces 3 dernières années. Le contrat reprend la dernière visite et calcule la prochaine : si elle est
            passée, le client apparaît dans les visites à prévoir. Aucune facturation automatique n&apos;est activée.
          </p>
          {review.contracts.length === 0 ? (
            <p className="glass rounded-2xl bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">Aucune facture d&apos;entretien repérée.</p>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {review.contracts.map((c) => {
                const v = contracts[c.key];
                return (
                  <li key={c.key} className="space-y-2 px-4 py-3">
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1 size-5 shrink-0"
                        checked={v.on}
                        onChange={() => setContracts((p) => ({ ...p, [c.key]: { ...p[c.key], on: !p[c.key].on } }))}
                        aria-label={`Contrat d'entretien : ${clientName.get(c.clientKey)}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold">{clientName.get(c.clientKey)}</span>
                        <span className="block text-sm text-slate-600">
                          Dernière visite le {formatIsoDate(c.lastVisitOn, "medium")} ({euros(c.priceCents)} HT), factures {c.docNumbers.join(", ")}
                        </span>
                        {c.existingId && <span className="block text-xs font-medium text-brand-800">Contrat existant : sa dernière visite sera mise à jour.</span>}
                      </span>
                    </label>
                    {v.on && !c.existingId && (
                      <div className="grid grid-cols-2 gap-2 pl-8">
                        <label className="block text-sm">
                          <span className="mb-1 block text-slate-600">Une visite tous les</span>
                          <select
                            className="input"
                            value={v.every}
                            onChange={(e) => {
                              const every = Number(e.target.value);
                              setContracts((p) => ({ ...p, [c.key]: { ...p[c.key], every, next: addMonths(c.lastVisitOn, every) } }));
                            }}
                          >
                            {FREQUENCIES.map((m) => (
                              <option key={m} value={m}>
                                {m} mois
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm">
                          <span className="mb-1 block text-slate-600">Prochaine visite</span>
                          <input
                            type="date"
                            className="input"
                            value={v.next}
                            onChange={(e) => setContracts((p) => ({ ...p, [c.key]: { ...p[c.key], next: e.target.value } }))}
                          />
                        </label>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === "ecartes" && (
        <section className="space-y-2">
          <p className="text-sm text-slate-600">Lignes du fichier qui ne seront pas reprises, avec la raison.</p>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white text-sm ring-1 ring-slate-200">
            {review.skipped.map((s, i) => (
              <li key={i} className="px-4 py-2">
                <span className="text-slate-500">Ligne {s.line} : </span>
                {s.reason}
              </li>
            ))}
            {review.skipped.length === 0 && <li className="px-4 py-6 text-center text-slate-500">Aucune ligne écartée.</li>}
          </ul>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:sticky md:bottom-4 md:rounded-2xl md:border md:shadow-lg">
        <FormError message={error ?? undefined} />
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center">
          <button type="button" onClick={submit} disabled={pending || selected.length === 0} className={cx(buttonStyles.primary, "w-full sm:w-auto")}>
            {pending ? "Reprise en cours…" : `Reprendre ${plural(selected.length, "document")}`}
          </button>
          <p className="text-center text-xs text-slate-500 sm:mr-auto sm:text-left">
            {eqCount > 0 && `${plural(eqCount, "appareil")} au parc. `}
            {contractCount > 0 && `${plural(contractCount, "contrat")} d'entretien. `}
            Annulable ensuite.
          </p>
        </div>
      </div>
      <form action={abandonHistoryAction} className="text-center lg:text-left">
        <input type="hidden" name="id" value={review.id} />
        <SubmitButton variant="ghost" className="text-sm text-slate-600" confirm="Abandonner cet import ? Rien ne sera repris.">
          Abandonner cet import
        </SubmitButton>
      </form>
    </div>
  );
}
