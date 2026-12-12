import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { euros } from "@/lib/catalog";
import { formatIsoDate, localDate } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS, PURCHASE_CATEGORIES } from "@/lib/constants";
import { exerciseLabel, fiscalYear, parsePeriod, periodChoices } from "@/lib/accounting";
import { accountingPeriod, accountingSettingsFor, accountingTaxRates, type AccountingPeriod } from "@/server/accounting";
import { Card, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { BankCheck } from "@/components/accounting/bank-check";
import { PlanForm } from "@/components/accounting/plan-form";

export const metadata: Metadata = { title: "Comptabilité" };

const VIEWS = [
  { key: "ventes", label: "Ventes" },
  { key: "achats", label: "Achats" },
  { key: "reglements", label: "Règlements" },
  { key: "tva", label: "TVA" },
  { key: "ecritures", label: "Écritures" },
  { key: "exports", label: "Exports" },
  { key: "plan", label: "Plan comptable" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const rate = (bp: number) => `${(bp / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;

export default async function AccountingPage({ searchParams }: PageProps<"/comptabilite">) {
  const session = await requirePermission("compta.acces");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const view: View = VIEWS.find((v) => v.key === one(sp.vue))?.key ?? "ventes";
  const today = localDate(session.orgTimezone);
  const settings = await accountingSettingsFor(ctx);
  const period = parsePeriod(one(sp.periode) || undefined, settings.fiscalYearStartMonth, today);
  const choices = periodChoices(settings.fiscalYearStartMonth, today);
  const href = (v: View) => `/comptabilite?vue=${v}&periode=${period.key}`;

  return (
    <>
      <PageHeader title="Comptabilité" subtitle="Journaux, TVA et exports pour votre comptable" />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <form action="/comptabilite" className="flex items-end gap-2">
          <input type="hidden" name="vue" value={view} />
          <label>
            <span className="mb-1 block text-sm font-medium text-slate-700">Période</span>
            <select name="periode" defaultValue={period.key} className="input min-w-52">
              <optgroup label="Mois">
                {choices
                  .filter((c) => c.kind === "mois")
                  .map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Exercices">
                {choices
                  .filter((c) => c.kind === "exercice")
                  .map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <button type="submit" className={cx(buttonStyles.secondary, "min-h-12 px-4")}>
            Afficher
          </button>
        </form>
        <p className="pb-3 text-sm text-slate-500">
          du {formatIsoDate(period.from, "medium")} au {formatIsoDate(period.to, "medium")}
        </p>
      </div>
      <nav aria-label="Vues" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={href(v.key)}
            aria-current={v.key === view ? "page" : undefined}
            className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", v.key === view ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {view === "plan" ? <PlanForm settings={settings} rates={await accountingTaxRates(ctx)} /> : <PeriodView view={view} data={await accountingPeriod(ctx, period)} periodKey={period.key} />}
    </>
  );
}

function Kpis({ items }: { items: { label: string; value: string; sub?: string }[] }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((k) => (
        <div key={k.label} className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <p className="text-sm text-slate-500">{k.label}</p>
          <p className="text-xl font-bold tabular-nums text-ink">{k.value}</p>
          {k.sub && <p className="text-xs text-slate-500">{k.sub}</p>}
        </div>
      ))}
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="rounded-2xl border-2 border-dashed border-slate-300 px-6 py-10 text-center text-slate-600">{children}</p>;
}

function PeriodView({ view, data, periodKey }: { view: Exclude<View, "plan">; data: AccountingPeriod; periodKey: string }) {
  if (view === "ventes") {
    const sum = (f: (d: (typeof data.sales)[number]) => number) => data.sales.reduce((t, d) => t + (d.type === "avoir" ? -1 : 1) * f(d), 0);
    return (
      <>
        <Kpis
          items={[
            { label: "Chiffre d'affaires HT", value: euros(sum((d) => d.totalHtCents)), sub: `${data.sales.length} pièce${data.sales.length > 1 ? "s" : ""}` },
            { label: "TVA collectée", value: euros(sum((d) => d.totalTaxCents)) },
            { label: "Total TTC", value: euros(sum((d) => d.totalTtcCents)) },
            { label: "Reste à encaisser", value: euros(data.sales.filter((d) => d.type !== "avoir").reduce((t, d) => t + d.restCents, 0)), sub: "sur ces pièces" },
          ]}
        />
        {data.sales.length === 0 ? (
          <Empty>Aucune facture émise sur la période.</Empty>
        ) : (
          <Table
            head={["Date", "Pièce", "Client", "HT", "TVA", "TTC"]}
            rows={data.sales.map((d) => {
              const s = d.type === "avoir" ? -1 : 1;
              return {
                key: d.id,
                href: `/documents/${d.id}`,
                cells: [formatIsoDate(d.issueDate, "medium"), `${d.number}${d.type === "avoir" ? " (avoir)" : d.type === "acompte" ? " (acompte)" : ""}`, `${d.client.name} · ${d.client.code}`, euros(s * d.totalHtCents), euros(s * d.totalTaxCents), euros(s * d.totalTtcCents)],
              };
            })}
          />
        )}
      </>
    );
  }
  if (view === "achats") {
    const sum = (f: (p: (typeof data.purchases)[number]) => number) => data.purchases.reduce((t, p) => t + f(p), 0);
    return (
      <>
        <Kpis
          items={[
            { label: "Achats HT", value: euros(sum((p) => p.totalHtCents)), sub: `${data.purchases.length} facture${data.purchases.length > 1 ? "s" : ""}` },
            { label: "TVA déductible", value: euros(sum((p) => p.totalTaxCents)) },
            { label: "Total TTC", value: euros(sum((p) => p.totalTtcCents)) },
            { label: "Non payées", value: euros(data.purchases.filter((p) => !p.paidOn).reduce((t, p) => t + p.totalTtcCents, 0)) },
          ]}
        />
        {data.purchases.length === 0 ? (
          <Empty>Aucune facture d&apos;achat sur la période.</Empty>
        ) : (
          <Table
            head={["Date", "N° facture", "Fournisseur", "Catégorie", "HT", "TVA", "TTC"]}
            rows={data.purchases.map((p) => ({
              key: p.id,
              href: `/factures-achat/${p.id}`,
              cells: [formatIsoDate(p.invoiceDate, "medium"), p.supplierNumber, `${p.supplier.name} · ${p.supplier.code}`, PURCHASE_CATEGORIES[p.category as keyof typeof PURCHASE_CATEGORIES], euros(p.totalHtCents), euros(p.totalTaxCents), euros(p.totalTtcCents)],
            }))}
          />
        )}
      </>
    );
  }
  if (view === "reglements") {
    const rows = [
      ...data.clientPayments.map((p) => ({ kind: "client" as const, id: p.id, on: p.paidOn, who: p.client.name, piece: p.number ?? "", method: PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method, cents: p.amountCents, checked: !!p.bankCheckedOn, href: `/documents/${p.documentId}`, cancelled: p.cancelledOn ? `annulé le ${formatIsoDate(p.cancelledOn, "medium")} : ${p.cancelReason ?? ""}` : null })),
      ...data.supplierPayments.map((p) => ({ kind: "fournisseur" as const, id: p.id, on: p.paidOn!, who: p.supplier.name, piece: p.supplierNumber, method: p.paymentMethod ? PAYMENT_METHOD_LABELS[p.paymentMethod] : "", cents: -p.totalTtcCents, checked: !!p.bankCheckedOn, href: `/factures-achat/${p.id}`, cancelled: null as string | null })),
    ].sort((a, b) => a.on.localeCompare(b.on));
    const live = rows.filter((r) => !r.cancelled);
    const inSum = live.filter((r) => r.cents > 0).reduce((t, r) => t + r.cents, 0);
    const outSum = -live.filter((r) => r.cents < 0).reduce((t, r) => t + r.cents, 0);
    const unchecked = live.filter((r) => !r.checked && r.method !== "Espèces");
    return (
      <>
        <Kpis
          items={[
            { label: "Encaissements", value: euros(inSum) },
            { label: "Paiements fournisseurs", value: euros(outSum) },
            { label: "Solde des mouvements", value: euros(inSum - outSum) },
            { label: "À pointer", value: String(unchecked.length), sub: unchecked.length ? euros(unchecked.reduce((t, r) => t + r.cents, 0)) : "tout est pointé" },
          ]}
        />
        <p className="mb-3 text-sm text-slate-600">Cochez chaque ligne retrouvée sur le relevé bancaire : ce qui reste non coché est à vérifier (oubli de saisie, chèque pas encore encaissé…).</p>
        {rows.length === 0 ? (
          <Empty>Aucun règlement sur la période.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            {rows.map((r) => (
              <li key={`${r.kind}:${r.id}`} className="flex items-center gap-2 pl-2 pr-4">
                <BankCheck kind={r.kind} id={r.id} checked={r.checked} label={`${r.who} ${euros(r.cents)}`} />
                <Link href={r.href} className="flex min-w-0 flex-1 items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.who}</span>
                    <span className="block truncate text-sm text-slate-500">
                      {formatIsoDate(r.on, "medium")}, {r.piece}
                      {r.method ? `, ${r.method}` : ""}
                    </span>
                    {r.cancelled && <span className="block truncate text-xs font-medium text-slate-600">Règlement {r.cancelled}</span>}
                  </span>
                  <span className={cx("shrink-0 font-bold tabular-nums", r.cents > 0 ? "text-emerald-800" : "text-ink", r.cancelled && "text-slate-400 line-through")}>
                    {r.cents > 0 ? "+ " : "− "}
                    {euros(Math.abs(r.cents))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  if (view === "tva") {
    const collected = data.vat.collected.reduce((t, v) => t + v.vatCents, 0);
    const onPay = data.vat.onPayments.reduce((t, v) => t + v.vatCents, 0);
    if (data.vatRegime === "franchise") {
      return <Empty>Franchise en base de TVA : pas de TVA collectée ni déductible.</Empty>;
    }
    return (
      <>
        <Kpis
          items={[
            { label: data.vatOnDebits ? "TVA collectée (débits)" : "TVA sur encaissements", value: euros(data.vatOnDebits ? collected : onPay) },
            { label: "TVA déductible", value: euros(data.vat.deductibleCents), sub: "factures d'achat de la période" },
            { label: "Solde estimé", value: euros((data.vatOnDebits ? collected : onPay) - data.vat.deductibleCents), sub: "à reverser si positif" },
          ]}
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <VatTable
            title="Sur les encaissements"
            rows={data.vat.onPayments}
            note={`Règle par défaut des prestations de services (pose, entretien, dépannage) : la TVA est due quand le client paie.${data.vatOnDebits ? "" : " C'est votre réglage."}`}
          />
          <VatTable
            title="Sur les factures émises"
            rows={data.vat.collected}
            note={`Livraisons de biens, ou option pour les débits.${data.vatOnDebits ? " C'est votre réglage." : ""}`}
          />
        </div>
        <p className="mt-4 text-sm text-slate-500">
          Aide à la déclaration, à faire valider par votre comptable : une facture mêlant matériel et pose peut relever des deux règles. La TVA déductible est comptée à la date des factures d&apos;achat.
        </p>
      </>
    );
  }
  if (view === "ecritures") {
    const lines = data.entries
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .flatMap((e, i) => e.lines.map((l, j) => ({ key: `${i}-${j}`, e, l })));
    const debit = lines.reduce((t, x) => t + x.l.debit, 0);
    const credit = lines.reduce((t, x) => t + x.l.credit, 0);
    if (!lines.length) return <Empty>Aucune écriture sur la période.</Empty>;
    return (
      <>
        <p className="mb-3 text-sm text-slate-600">
          Les écritures telles qu&apos;elles partent dans le fichier FEC. Total débit {euros(debit)}, total crédit {euros(credit)}
          {debit === credit ? " : équilibré." : " : écart à signaler."}
        </p>
        <div className="overflow-x-auto glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-100">
                {["Jnl", "Date", "Compte", "Tiers", "Libellé", "Débit", "Crédit", "Let."].map((h) => (
                  <th key={h} className={cx("px-3 py-2 font-bold", (h === "Débit" || h === "Crédit") && "text-right")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {lines.map(({ key, e, l }) => (
                <tr key={key} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 font-mono text-xs">{data.settings.journals[e.journal].code}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap">{formatIsoDate(e.date, "medium")}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{l.account}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{l.auxNum ?? ""}</td>
                  <td className="max-w-72 truncate px-3 py-1.5">{e.label}</td>
                  <td className="px-3 py-1.5 text-right">{l.debit ? euros(l.debit) : ""}</td>
                  <td className="px-3 py-1.5 text-right">{l.credit ? euros(l.credit) : ""}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{l.letter ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }
  // Exports
  const fy = fiscalYear(data.settings.fiscalYearStartMonth, data.entries[0]?.date ?? data.today);
  const exp = (type: string, title: string, hint: string) => (
    <li>
      <a href={`/comptabilite/export?type=${type}&periode=${periodKey}`} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50" download>
        <Icon name="upload" className="size-5 rotate-180 text-brand-700" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="block text-sm text-slate-500">{hint}</span>
        </span>
      </a>
    </li>
  );
  return (
    <>
      <SectionTitle>Pour le logiciel du comptable</SectionTitle>
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        {exp("fec", "Écritures au format FEC (.txt)", `${exerciseLabel(fy)} complet : ventes, achats, banque et caisse, avec lettrage. Format de l'article A. 47 A-1 du LPF.`)}
        {exp("ecritures", "Écritures (CSV)", "Les mêmes écritures pour la période choisie, lisibles dans un tableur.")}
      </ul>
      <SectionTitle>Listes de la période</SectionTitle>
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        {exp("ventes", "Journal des ventes (CSV)", "Factures, acomptes et avoirs émis.")}
        {exp("achats", "Journal des achats (CSV)", "Factures fournisseurs.")}
        {exp("reglements", "Règlements (CSV)", "Encaissements et paiements fournisseurs, avec le pointage.")}
      </ul>
      <p className="mt-4 text-sm text-slate-500">
        Ces fichiers reprennent ce que l&apos;application connaît : ventes, achats, règlements. Les salaires, immobilisations et opérations diverses restent à saisir par votre
        comptable dans son logiciel, qui produit le FEC officiel de l&apos;entreprise.
      </p>
    </>
  );
}

type VatRows = { rateBp: number; baseCents: number; vatCents: number }[];

function VatTable({ title, rows, note }: { title: string; rows: VatRows; note: string }) {
  return (
    <Card className="space-y-2">
        <h2 className="text-[17px] font-bold">{title}</h2>
        <p className="text-sm text-slate-600">{note}</p>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">Rien sur la période.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 font-medium">Taux</th>
                <th className="py-1 text-right font-medium">Base HT</th>
                <th className="py-1 text-right font-medium">TVA</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r) => (
                <tr key={r.rateBp} className="border-t border-slate-100">
                  <td className="py-1.5">{r.rateBp ? rate(r.rateBp) : "Sans TVA"}</td>
                  <td className="py-1.5 text-right">{euros(r.baseCents)}</td>
                  <td className="py-1.5 text-right font-bold">{euros(r.vatCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
  );
}

function Table({ head, rows }: { head: string[]; rows: { key: string; href: string; cells: string[] }[] }) {
  const numeric = (i: number) => i >= head.length - 3;
  return (
    <>
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70 lg:hidden">
        {rows.map((r) => (
          <li key={r.key}>
            <Link href={r.href} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.cells[2]}</span>
                <span className="block truncate text-sm text-slate-500">
                  {r.cells[0]}, {r.cells[1]}
                </span>
              </span>
              <span className="shrink-0 font-bold tabular-nums">{r.cells[r.cells.length - 1]}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70 lg:block">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr className="border-b border-slate-100">
              {head.map((h, i) => (
                <th key={h} className={cx("px-4 py-2 font-bold", numeric(i) && "text-right")}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-slate-100 hover:bg-brand-50/40">
                {r.cells.map((c, i) => (
                  <td key={i} className={cx("px-4 py-2", numeric(i) && "text-right tabular-nums", i === 1 && "font-medium")}>
                    {i === 1 ? (
                      <Link href={r.href} className="hover:underline">
                        {c}
                      </Link>
                    ) : (
                      c
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
