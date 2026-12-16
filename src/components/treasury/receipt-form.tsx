"use client";

import { useState, useTransition } from "react";
import Link from "@/components/link";
import { receivablesAction, recordReceiptAction, type ReceiptActionResult } from "@/app/(app)/tresorerie/actions";
import { centsToInput, euros, parseEuros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { FormError, Icon, buttonStyles, cx } from "../ui";

type Invoice = { id: string; type: "facture" | "acompte"; number: string; issueDate: string | null; dueDate: string | null; balanceCents: number };
type Quote = { id: string; number: string; subject: string | null; totalTtcCents: number; leftCents: number };

const METHODS = [
  ["virement", "Virement"],
  ["cheque", "Chèque"],
  ["carte", "Carte bancaire"],
  ["especes", "Espèces"],
  ["prelevement", "Prélèvement"],
] as const;

/** Plafond légal d'un paiement en espèces d'un particulier à un professionnel. */
const CASH_LIMIT = 100_000;

/**
 * Encaissement d'un client depuis la trésorerie : l'argent reçu se répartit sur ses factures,
 * ou devient une facture d'acompte sur un devis signé (obligatoire pour tout acompte reçu).
 */
export function ReceiptForm({
  clients,
  today,
  initial,
}: {
  clients: { id: string; name: string; dueCents: number }[];
  today: string;
  /** Client choisi d'avance (lien depuis une fiche) et ce qu'il doit. */
  initial?: { clientId: string; invoices: Invoice[]; quotes: Quote[] } | null;
}) {
  const [clientId, setClientId] = useState(initial?.clientId ?? "");
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<{ invoices: Invoice[]; quotes: Quote[] } | null>(initial ? { invoices: initial.invoices, quotes: initial.quotes } : null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [depositQuote, setDepositQuote] = useState<string | null>(null);
  const [depositAmount, setDepositAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<(typeof METHODS)[number][0]>("virement");
  const [reference, setReference] = useState("");
  const [confirmDeposit, setConfirmDeposit] = useState(false);
  const [result, setResult] = useState<ReceiptActionResult | null>(null);
  const [loading, startLoad] = useTransition();
  const [saving, startSave] = useTransition();

  function choose(id: string) {
    setClientId(id);
    setPicked({});
    setDepositQuote(null);
    setDepositAmount("");
    setConfirmDeposit(false);
    setResult(null);
    setData(null);
    if (!id) return;
    startLoad(async () => {
      const r = await receivablesAction(id);
      setData(r);
      // Une seule facture : cochée d'office pour son reste à payer.
      if (r.invoices.length === 1 && r.quotes.length === 0) setPicked({ [r.invoices[0].id]: centsToInput(r.invoices[0].balanceCents) ?? "" });
    });
  }

  const allocations = Object.entries(picked).map(([documentId, v]) => ({ documentId, amountCents: parseEuros(v || "") ?? -1 }));
  const badAlloc = allocations.some((a) => {
    const inv = data?.invoices.find((i) => i.id === a.documentId);
    return a.amountCents <= 0 || !inv || a.amountCents > inv.balanceCents;
  });
  const quote = data?.quotes.find((q) => q.id === depositQuote) ?? null;
  const depositCents = quote ? (parseEuros(depositAmount || "") ?? -1) : 0;
  const badDeposit = !!quote && (depositCents <= 0 || depositCents > quote.leftCents);
  const total = allocations.reduce((s, a) => s + Math.max(0, a.amountCents), 0) + Math.max(0, depositCents);
  const nothing = allocations.length === 0 && !quote;
  const blocked = nothing || badAlloc || badDeposit || (!!quote && !confirmDeposit) || !paidOn;
  const name = clients.find((c) => c.id === clientId)?.name ?? "";
  const shown = clients.filter((c) => !filter || c.name.toLowerCase().includes(filter.toLowerCase()));

  function submit() {
    setResult(null);
    startSave(async () => {
      const r = await recordReceiptAction({
        clientId,
        paidOn,
        method,
        reference: reference || null,
        allocations: allocations.map((a) => ({ documentId: a.documentId, amountCents: a.amountCents })),
        deposit: quote ? { quoteId: quote.id, amountCents: depositCents } : null,
      });
      setResult(r);
      if (r.ok) {
        setPicked({});
        setDepositQuote(null);
        setDepositAmount("");
        setConfirmDeposit(false);
        setData(await receivablesAction(clientId));
      }
    });
  }

  return (
    <div className="space-y-4" data-testid="receipt-form">
      <section className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
        <h2 className="mb-2 font-bold">1. Qui vous a payé ?</h2>
        {clients.length === 0 ? (
          <p className="text-sm text-slate-600">Aucun client n&apos;a de facture à régler ni de devis signé à facturer.</p>
        ) : (
          <>
            <input
              className="input mb-2"
              placeholder="Rechercher un client"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Rechercher un client"
            />
            <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
              {shown.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => choose(c.id)}
                    aria-pressed={c.id === clientId}
                    className={cx("flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left", c.id === clientId ? "bg-brand-50 font-bold" : "hover:bg-slate-50")}
                  >
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="text-sm tabular-nums text-slate-600">{c.dueCents > 0 ? `${euros(c.dueCents)} à encaisser` : "devis signé"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {clientId && (
        <section className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
          <h2 className="mb-2 font-bold">2. Ce que {name} règle</h2>
          {loading || !data ? (
            <p className="text-sm text-slate-500">Chargement…</p>
          ) : (
            <div className="space-y-4">
              {data.invoices.length > 0 && (
                <div>
                  <p className="mb-1 text-sm font-medium text-slate-600">Factures à encaisser</p>
                  <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                    {data.invoices.map((i) => {
                      const on = i.id in picked;
                      return (
                        <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                          <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                            <input
                              type="checkbox"
                              className="size-5 accent-brand-600"
                              checked={on}
                              onChange={(e) =>
                                setPicked((p) => {
                                  const n = { ...p };
                                  if (e.target.checked) n[i.id] = centsToInput(i.balanceCents) ?? "";
                                  else delete n[i.id];
                                  return n;
                                })
                              }
                            />
                            <span className="min-w-0">
                              <span className="block font-medium">
                                {i.type === "acompte" ? "Acompte" : "Facture"} {i.number}
                              </span>
                              <span className="block text-xs text-slate-500">
                                Reste {euros(i.balanceCents)}
                                {i.dueDate ? `, échéance ${formatIsoDate(i.dueDate, "medium")}` : ""}
                              </span>
                            </span>
                          </label>
                          {on && (
                            <input
                              className="input w-32 text-right tabular-nums"
                              inputMode="decimal"
                              value={picked[i.id]}
                              onChange={(e) => setPicked((p) => ({ ...p, [i.id]: e.target.value }))}
                              aria-label={`Montant réglé sur ${i.number}`}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {data.quotes.length > 0 && (
                <div>
                  <p className="mb-1 text-sm font-medium text-slate-600">Acompte sur un devis signé</p>
                  <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                    {data.quotes.map((q) => (
                      <li key={q.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input
                            type="checkbox"
                            className="size-5 accent-brand-600"
                            checked={depositQuote === q.id}
                            onChange={(e) => {
                              setDepositQuote(e.target.checked ? q.id : null);
                              setConfirmDeposit(false);
                            }}
                          />
                          <span className="min-w-0">
                            <span className="block font-medium">Devis {q.number}</span>
                            <span className="block truncate text-xs text-slate-500">
                              {q.subject ? `${q.subject}, ` : ""}reste à facturer {euros(q.leftCents)} TTC
                            </span>
                          </span>
                        </label>
                        {depositQuote === q.id && (
                          <input
                            className="input w-32 text-right tabular-nums"
                            inputMode="decimal"
                            placeholder="Montant reçu"
                            value={depositAmount}
                            onChange={(e) => {
                              setDepositAmount(e.target.value);
                              setConfirmDeposit(false);
                            }}
                            aria-label={`Acompte reçu sur ${q.number}`}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  {quote && depositCents > 0 && !badDeposit && (
                    <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-950 ring-1 ring-sky-200">
                      <input type="checkbox" className="mt-0.5 size-5 accent-brand-600" checked={confirmDeposit} onChange={(e) => setConfirmDeposit(e.target.checked)} />
                      <span>
                        <span className="block font-bold">Émettre la facture d&apos;acompte de {euros(depositCents)} TTC sur le devis {quote.number}</span>
                        Tout acompte reçu doit faire l&apos;objet d&apos;une facture (la TVA est due dès l&apos;encaissement). Elle sera numérotée, envoyable au client et
                        déduite de la facture finale.
                      </span>
                    </label>
                  )}
                  {badDeposit && depositAmount && <p className="mt-1 text-sm font-bold text-red-700">Montant entre 0,01 € et {euros(quote!.leftCents)}.</p>}
                </div>
              )}
              {data.invoices.length === 0 && data.quotes.length === 0 && <p className="text-sm text-slate-600">Plus rien à régler pour ce client.</p>}
            </div>
          )}
        </section>
      )}

      {clientId && data && (data.invoices.length > 0 || data.quotes.length > 0) && (
        <section className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:p-6">
          <h2 className="mb-3 font-bold">3. Le paiement</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Reçu le</span>
              <input type="date" className="input" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Mode</span>
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                {METHODS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Référence</span>
              <input className="input" value={reference} maxLength={80} placeholder="N° de chèque, libellé du virement" onChange={(e) => setReference(e.target.value)} />
            </label>
          </div>
          {method === "especes" && total > CASH_LIMIT && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Attention : un paiement en espèces au-delà de 1 000 € est interdit pour un client domicilié en France (article L112-6 du code monétaire et financier).
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
            <p className="flex-1">
              <span className="text-sm text-slate-500">Total encaissé </span>
              <span className="text-xl font-bold tabular-nums" data-testid="receipt-total">
                {euros(total)}
              </span>
            </p>
            <button type="button" onClick={submit} disabled={blocked || saving} className={cx(buttonStyles.primary, "disabled:opacity-50")}>
              <Icon name="check" /> {saving ? "Enregistrement…" : "Enregistrer le règlement"}
            </button>
          </div>
          {badAlloc && allocations.length > 0 && <p className="mt-2 text-sm font-bold text-red-700">Un montant dépasse le reste à payer de sa facture.</p>}
          {quote && !confirmDeposit && depositCents > 0 && !badDeposit && <p className="mt-2 text-sm text-slate-600">Cochez la facture d&apos;acompte à émettre pour continuer.</p>}
        </section>
      )}

      {result && !result.ok && (
        <div className="space-y-2">
          <FormError message={result.error} />
          {result.draftId && (
            <Link href={`/documents/${result.draftId}`} className={buttonStyles.secondary}>
              Ouvrir la facture d&apos;acompte en brouillon
            </Link>
          )}
        </div>
      )}
      {result?.ok && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 font-medium text-emerald-900 ring-1 ring-emerald-200">
          <Icon name="check" /> {result.message}
          {result.depositId && (
            <Link href={`/documents/${result.depositId}`} className="font-bold underline">
              Voir la facture d&apos;acompte
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
