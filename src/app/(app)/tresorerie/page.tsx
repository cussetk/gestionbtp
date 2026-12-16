import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { centsToInput, euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { getTreasury, HORIZON_WEEKS } from "@/server/treasury";
import { recentMovements } from "@/server/cash";
import { can } from "@/lib/permissions";
import { CASH_ENTRY_CATEGORIES } from "@/lib/validation";
import { Card, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { BarChart } from "@/components/dashboard/bar-chart";
import { BalanceForm, CancelEntryForm, CashItemButton } from "@/components/treasury/forms";
import { cashItemAction } from "./actions";

export const metadata: Metadata = { title: "Trésorerie" };

const EVERY: Record<number, string> = { 1: "tous les mois", 3: "tous les trimestres", 6: "tous les 6 mois", 12: "tous les ans" };
const short = (iso: string) => formatIsoDate(iso, "medium").replace(/ \d{4}$/, "");

export default async function TreasuryPage() {
  const session = await requirePermission("tresorerie.gerer");
  const t = await getTreasury(toCtx(session));
  const movements = await recentMovements(toCtx(session));
  const canCollect = can(session, "factures.emettre");
  const canSpend = can(session, "achats.gerer");
  const staleDays = t.balanceOn ? Math.round((Date.parse(t.today) - Date.parse(t.balanceOn)) / 86_400_000) : null;

  return (
    <>
      <PageHeader title="Trésorerie" subtitle={`Prévision sur ${HORIZON_WEEKS} semaines à partir de votre solde bancaire`} />
      {(canCollect || canSpend) && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:flex">
          {canCollect && (
            <Link href="/tresorerie/encaissement" className={buttonStyles.primary}>
              <Icon name="plus" /> Enregistrer un règlement
            </Link>
          )}
          {canSpend && (
            <Link href="/factures-achat/nouvelle?depuis=tresorerie" className={buttonStyles.secondary}>
              <Icon name="camera" /> Nouvelle dépense
            </Link>
          )}
        </div>
      )}

      {t.balance === null ? (
        <Card className="mb-4 space-y-3">
          <h2 className="text-[17px] font-bold">Pour commencer : votre solde bancaire</h2>
          <p className="text-sm text-slate-600">
            L&apos;application n&apos;est pas reliée à votre banque. Indiquez le solde du jour : elle y ajoute les factures à encaisser, les factures fournisseurs à payer,
            les contrats d&apos;entretien et vos charges prévues.
          </p>
          <BalanceForm balance="" on={null} today={t.today} />
        </Card>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <p className="text-sm text-slate-500">Solde estimé aujourd&apos;hui</p>
              <p className="text-[26px] font-bold tabular-nums text-ink">{euros(t.estimatedTodayCents)}</p>
              <p className="text-xs text-slate-500">
                {euros(t.balance)} le {short(t.balanceOn!)}
                {t.sinceIn ? `, + ${euros(t.sinceIn)} encaissés` : ""}
                {t.sinceOut ? `, − ${euros(t.sinceOut)} d'achats payés` : ""}
              </p>
            </div>
            <div className={cx("glass rounded-2xl bg-white p-4 shadow-sm ring-1", t.lowest.cents < 0 ? "ring-amber-300" : "ring-slate-200/70")}>
              <p className="text-sm text-slate-500">Point bas</p>
              <p className={cx("text-[26px] font-bold tabular-nums", t.lowest.cents < 0 ? "text-amber-800" : "text-ink")}>{euros(t.lowest.cents)}</p>
              <p className="text-xs text-slate-500">
                le {formatIsoDate(t.lowest.on, "medium")}
                {t.lowest.cents < 0 && " : découvert à anticiper"}
              </p>
            </div>
            <div className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <p className="text-sm text-slate-500">Dans {HORIZON_WEEKS} semaines</p>
              <p className="text-[26px] font-bold tabular-nums text-ink">{euros(t.endCents)}</p>
              <p className="text-xs text-slate-500">si tout est payé à l&apos;échéance</p>
            </div>
          </div>

          <Card className="mb-4">
            <h2 className="text-[17px] font-bold">Solde en fin de semaine</h2>
            <BarChart
              label="Solde prévu en fin de semaine"
              thinLabels
              bars={t.weeks.map((w) => ({
                key: w.start,
                label: short(w.start),
                title: `Semaine du ${short(w.start)}`,
                cents: w.balanceCents,
                note: `+ ${euros(w.inCents)} / − ${euros(w.outCents)}`,
              }))}
            />
          </Card>

          <details className="mb-4 glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" open={staleDays !== null && staleDays > 14}>
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-4 font-bold">
              Mettre à jour le solde bancaire
              {staleDays !== null && staleDays > 14 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">saisi il y a {staleDays} jours</span>}
            </summary>
            <div className="px-4 pb-4">
              <BalanceForm balance={centsToInput(t.balance) ?? ""} on={t.today} today={t.today} />
            </div>
          </details>

          <SectionTitle>Semaine par semaine</SectionTitle>
          <div className="overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            <div className="hidden grid-cols-[1fr_8rem_8rem_9rem] gap-2 border-b border-slate-100 px-4 py-2 text-xs font-bold text-slate-500 sm:grid">
              <span>Semaine</span>
              <span className="text-right">Entrées</span>
              <span className="text-right">Sorties</span>
              <span className="text-right">Solde fin</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {t.weeks.map((w) => (
                <li key={w.start}>
                  <details>
                    <summary className="grid cursor-pointer grid-cols-2 gap-x-2 gap-y-0.5 px-4 py-3 sm:grid-cols-[1fr_8rem_8rem_9rem] sm:items-center">
                      <span className="font-medium">
                        {short(w.start)} – {short(w.end)}
                        <span className="ml-1 text-xs text-slate-500">({w.flows.length})</span>
                      </span>
                      <span className={cx("text-right font-bold tabular-nums sm:order-last", w.balanceCents < 0 && "text-amber-800")}>{euros(w.balanceCents)}</span>
                      <span className="text-sm tabular-nums text-emerald-800 sm:text-right">+ {euros(w.inCents)}</span>
                      <span className="text-right text-sm tabular-nums text-slate-700">− {euros(w.outCents)}</span>
                    </summary>
                    {w.flows.length > 0 && (
                      <ul className="space-y-1 bg-slate-50 px-4 py-2 text-sm">
                        {w.flows.map((f, i) => (
                          <li key={i} className="flex items-baseline gap-2">
                            <span className="w-16 shrink-0 text-xs tabular-nums text-slate-500">{short(f.on)}</span>
                            <span className="min-w-0 flex-1 truncate">
                              {f.href ? (
                                <Link href={f.href} className="hover:underline">
                                  {f.label}
                                </Link>
                              ) : (
                                f.label
                              )}
                              {f.late && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-bold text-amber-900">en retard</span>}
                            </span>
                            <span className={cx("shrink-0 font-bold tabular-nums", f.amountCents > 0 ? "text-emerald-800" : "text-slate-700")}>
                              {f.amountCents > 0 ? "+ " : "− "}
                              {euros(Math.abs(f.amountCents))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {movements.length > 0 && (
        <>
          <SectionTitle>Derniers mouvements</SectionTitle>
          <ul className="mb-6 divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" data-testid="movements">
            {movements.map((m) => (
              <li key={m.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="w-16 shrink-0 text-xs tabular-nums text-slate-500">{short(m.on)}</span>
                <span className={cx("min-w-0 flex-1", m.cancelled && "text-slate-400 line-through")}>
                  {m.href ? (
                    <Link href={m.href} className="block truncate font-medium hover:underline">
                      {m.label}
                    </Link>
                  ) : (
                    <span className="block truncate font-medium">{m.label}</span>
                  )}
                  <span className="block truncate text-xs text-slate-500">
                    {m.entryId ? (CASH_ENTRY_CATEGORIES[m.detail as keyof typeof CASH_ENTRY_CATEGORIES] ?? m.detail) : m.detail}
                    {m.missingReceipt && <span className="ml-1 rounded bg-amber-100 px-1 font-bold text-amber-900">justificatif manquant</span>}
                  </span>
                </span>
                <span className={cx("shrink-0 font-bold tabular-nums", m.cancelled ? "text-slate-400 line-through" : m.amountCents > 0 ? "text-emerald-800" : "text-slate-700")}>
                  {m.amountCents > 0 ? "+ " : "− "}
                  {euros(Math.abs(m.amountCents))}
                </span>
                {m.entryId && !m.cancelled && (
                  <span className="w-full pl-[4.75rem]">
                    <CancelEntryForm id={m.entryId} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <SectionTitle action={<CashItemButton today={t.today} />}>Charges et rentrées prévues</SectionTitle>
      {t.items.length === 0 ? (
        <p className="rounded-2xl border-2 border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600">
          Loyer, salaires, URSSAF, crédit du camion, abonnements : ajoutez ce qui sort régulièrement du compte pour une prévision fiable.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {t.items.map((it) => (
            <li key={it.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{it.label}</span>
                <span className={cx("block text-sm", it.nextOn < t.today ? "font-bold text-amber-800" : "text-slate-500")}>
                  {it.nextOn < t.today ? "En retard : " : "Prochaine fois : "}
                  {formatIsoDate(it.nextOn, "medium")}
                  {it.everyMonths ? `, ${EVERY[it.everyMonths] ?? `tous les ${it.everyMonths} mois`}` : ", une seule fois"}
                </span>
              </span>
              <span className={cx("font-bold tabular-nums", it.direction === "entree" ? "text-emerald-800" : "text-ink")}>
                {it.direction === "entree" ? "+ " : "− "}
                {euros(it.amountCents)}
              </span>
              <span className="flex w-full justify-end gap-1 sm:w-auto">
                {it.direction === "sortie" && canSpend && (
                  <Link href={`/factures-achat/nouvelle?prevu=${it.id}`} className="grid min-h-9 place-items-center rounded-lg px-2.5 text-sm font-bold text-brand-700 hover:bg-brand-50">
                    Payée + justificatif
                  </Link>
                )}
                <form action={cashItemAction}>
                  <input type="hidden" name="id" value={it.id} />
                  <input type="hidden" name="op" value="done" />
                  <button type="submit" className="min-h-9 rounded-lg px-2.5 text-sm font-bold text-brand-700 hover:bg-brand-50" title="L'échéance est passée sur le compte">
                    Passé
                  </button>
                </form>
                <CashItemButton
                  today={t.today}
                  item={{ id: it.id, label: it.label, direction: it.direction, amount: centsToInput(it.amountCents) ?? "", nextOn: it.nextOn, everyMonths: it.everyMonths }}
                />
                <form action={cashItemAction}>
                  <input type="hidden" name="id" value={it.id} />
                  <input type="hidden" name="op" value="delete" />
                  <button type="submit" className="min-h-9 rounded-lg px-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100">
                    Supprimer
                  </button>
                </form>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <section>
          <SectionTitle>À encaisser</SectionTitle>
          <FlowList
            empty="Toutes les factures sont réglées."
            rows={t.receivables.slice(0, 12).map((r) => ({ id: r.id, href: `/documents/${r.id}`, title: r.clientName, sub: `${r.number}, échéance ${formatIsoDate(r.dueDate, "medium")}`, cents: r.restCents, late: r.late }))}
            more={t.receivables.length > 12 ? { href: "/factures?statut=a-encaisser", count: t.receivables.length - 12 } : null}
          />
        </section>
        <section>
          <SectionTitle>À payer</SectionTitle>
          <FlowList
            empty="Aucune facture fournisseur en attente."
            rows={t.payables.slice(0, 12).map((p) => ({ id: p.id, href: `/factures-achat/${p.id}`, title: p.supplierName, sub: `${p.number}, échéance ${formatIsoDate(p.dueDate ?? p.invoiceDate, "medium")}`, cents: p.ttcCents, late: p.late }))}
            more={t.payables.length > 12 ? { href: "/factures-achat", count: t.payables.length - 12 } : null}
          />
        </section>
      </div>

      <p className="mt-6 text-sm text-slate-500">
        Pas encore pris en compte : la TVA à reverser et les devis signés pas encore facturés. Ajoutez-les en charges ou rentrées prévues si besoin. Les montants sont TTC.
      </p>
    </>
  );
}

function FlowList({ rows, empty, more }: { rows: { id: string; href: string; title: string; sub: string; cents: number; late: boolean }[]; empty: string; more: { href: string; count: number } | null }) {
  if (!rows.length) return <p className="glass rounded-2xl bg-white px-4 py-4 text-sm text-slate-600 shadow-sm ring-1 ring-slate-200/70">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={r.href} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{r.title}</span>
              <span className="block truncate text-sm text-slate-500">
                {r.sub}
                {r.late && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-bold text-amber-900">en retard</span>}
              </span>
            </span>
            <span className="shrink-0 font-bold tabular-nums">{euros(r.cents)}</span>
          </Link>
        </li>
      ))}
      {more && (
        <li>
          <Link href={more.href} className="block px-4 py-3 text-sm font-bold text-brand-700">
            Voir les {more.count} autres
          </Link>
        </li>
      )}
    </ul>
  );
}
