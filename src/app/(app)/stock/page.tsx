import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { euros, unitShort } from "@/lib/catalog";
import { formatQuantity } from "@/lib/documents";
import { formatDate, localDate } from "@/lib/dates";
import { recentMovements, searchSerials, stockOverview, topSales } from "@/server/stock";
import { EmptyState, Icon, PageHeader, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { StockAdjustButton } from "@/components/stock/stock-forms";
import { MovementTable } from "@/components/stock/movement-table";
import { retireSerialAction } from "./actions";

export const metadata: Metadata = { title: "Stock" };

const VIEWS = [
  { key: "stock", label: "Stock" },
  { key: "series", label: "N° de série" },
  { key: "ventes", label: "Ventes" },
  { key: "mouvements", label: "Mouvements" },
] as const;

const SERIAL_STATUS: Record<string, { label: string; cls: string }> = {
  en_stock: { label: "En stock", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  installe: { label: "Posé", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  hors_service: { label: "Hors service", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export default async function StockPage({ searchParams }: PageProps<"/stock">) {
  const session = await requirePermission("stock.gerer");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const view = VIEWS.find((v) => v.key === one(sp.vue))?.key ?? "stock";
  const q = one(sp.q).slice(0, 80);
  const canSales = can(session, "factures.voir");
  const tz = session.orgTimezone;

  return (
    <>
      <PageHeader title="Stock" subtitle="Matériel au dépôt, appareils par numéro de série et ventes par produit" />
      <nav aria-label="Vues du stock" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {VIEWS.filter((v) => v.key !== "ventes" || canSales).map((v) => (
          <Link
            key={v.key}
            href={v.key === "stock" ? "/stock" : `/stock?vue=${v.key}`}
            aria-current={v.key === view ? "page" : undefined}
            className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", v.key === view ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {v.label}
          </Link>
        ))}
      </nav>

      {(view === "stock" || view === "series") && (
        <form className="mb-4" role="search">
          {view === "series" && <input type="hidden" name="vue" value="series" />}
          <label className="relative block">
            <span className="sr-only">{view === "series" ? "Rechercher un numéro de série" : "Rechercher un article"}</span>
            <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
            <input name="q" defaultValue={q} className="input pl-11" placeholder={view === "series" ? "Numéro de série (même partiel)…" : "Nom, référence, marque…"} />
          </label>
        </form>
      )}

      {view === "stock" && <StockList ctx={ctx} q={q} />}
      {view === "series" && <SerialList ctx={ctx} q={q} tz={tz} />}
      {view === "ventes" && canSales && <SalesList ctx={ctx} tz={tz} period={one(sp.periode)} />}
      {view === "mouvements" && <MovementList ctx={ctx} tz={tz} />}
    </>
  );
}

type Ctx = ReturnType<typeof toCtx>;

async function StockList({ ctx, q }: { ctx: Ctx; q: string }) {
  const rows = await stockOverview(ctx, { q });
  const alerts = rows.filter((r) => r.alert);
  const value = rows.reduce((s, r) => s + (r.valueCents ?? 0), 0);
  const showValue = rows.some((r) => r.valueCents !== null);
  if (rows.length === 0) {
    return (
      <EmptyState title={q ? "Aucun article trouvé" : "Aucun article suivi en stock"} actions={q ? [] : [{ href: "/catalogue", label: "Ouvrir le catalogue" }]}>
        Dans le catalogue, cochez « Suivre le stock » ou « Suivre les numéros de série » sur les articles que vous gardez au dépôt.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-sm text-slate-500">Articles suivis</p>
          <p className="text-2xl font-bold tabular-nums">{rows.length}</p>
        </div>
        <div className={cx("rounded-2xl p-4 ring-1", alerts.length ? "bg-amber-50 ring-amber-200" : "bg-white ring-slate-200")}>
          <p className={cx("text-sm", alerts.length ? "text-amber-800" : "text-slate-500")}>À réapprovisionner</p>
          <p className={cx("text-2xl font-bold tabular-nums", alerts.length > 0 && "text-amber-900")}>{alerts.length}</p>
        </div>
        {showValue && (
          <div className="col-span-2 glass rounded-2xl bg-white p-4 ring-1 ring-slate-200 lg:col-span-1">
            <p className="text-sm text-slate-500">Valeur du stock (prix d&apos;achat)</p>
            <p className="text-2xl font-bold tabular-nums">{euros(value)}</p>
          </div>
        )}
      </div>
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        {rows.map((r) => (
          <li key={r.id} className="flex min-h-16 items-center gap-3 px-4 py-3">
            <Link href={`/catalogue/${r.id}`} className="min-w-0 flex-1">
              <span className="block truncate font-bold">{r.name}</span>
              <span className="block truncate text-sm text-slate-500">
                {[r.brand, r.reference && `Réf. ${r.reference}`, r.trackSerial && "n° de série", r.minStockX1000 != null && `seuil ${formatQuantity(r.minStockX1000)}`].filter(Boolean).join(", ")}
              </span>
            </Link>
            <span className="shrink-0 text-right">
              <span className={cx("block text-lg font-bold tabular-nums", r.alert && "text-amber-700")}>
                {r.alert && <span className="sr-only">Stock bas : </span>}
                {formatQuantity(r.quantityX1000)} <span className="text-sm font-normal text-slate-500">{unitShort(r.unit)}</span>
              </span>
              {r.valueCents !== null && <span className="block text-xs text-slate-500 tabular-nums">{euros(r.valueCents)}</span>}
            </span>
            <StockAdjustButton item={r} />
          </li>
        ))}
      </ul>
    </>
  );
}

async function SerialList({ ctx, q, tz }: { ctx: Ctx; q: string; tz: string }) {
  const rows = await searchSerials(ctx, q);
  if (rows.length === 0) {
    return (
      <EmptyState title={q ? "Aucun appareil avec ce numéro" : "Aucun numéro de série enregistré"}>
        Les numéros de série se saisissent à la réception d&apos;une commande fournisseur, ou depuis l&apos;onglet Stock.
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-2">
      {rows.map((s) => {
        const st = SERIAL_STATUS[s.status];
        return (
          <li key={s.id} className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[15px] font-bold">{s.serial}</span>
              <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", st.cls)}>{st.label}</span>
            </div>
            <p className="mt-1 text-sm">
              <Link href={`/catalogue/${s.itemId}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                {s.itemName}
              </Link>
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {[
                s.receivedAt && `Entré le ${formatDate(s.receivedAt, tz)}`,
                s.supplierName && `chez ${s.supplierName}`,
                s.orderNumber && `commande ${s.orderNumber}`,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
            {s.status === "installe" && (
              <p className="mt-1 text-sm text-slate-600">
                Posé {s.installedAt && `le ${formatDate(s.installedAt, tz)}`}
                {s.clientId && (
                  <>
                    {" "}chez{" "}
                    <Link href={`/clients/${s.clientId}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                      {s.clientName}
                    </Link>
                  </>
                )}
                {s.siteLabel && `, ${s.siteLabel}`}
                {s.siteCity && ` (${s.siteCity})`}
                {s.documentId && (
                  <>
                    {", "}
                    <Link href={`/documents/${s.documentId}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                      {s.documentNumber}
                    </Link>
                  </>
                )}
              </p>
            )}
            {s.status === "en_stock" && (
              <form action={retireSerialAction} className="mt-2">
                <input type="hidden" name="id" value={s.id} />
                <SubmitButton variant="ghost" className="min-h-10 px-3 text-sm text-red-700" confirm={`Sortir l'appareil ${s.serial} du stock (défectueux, perdu, renvoyé) ?`}>
                  Mettre hors service
                </SubmitButton>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const PERIODS = [
  { key: "annee", label: "Cette année" },
  { key: "mois", label: "Ce mois-ci" },
  { key: "12mois", label: "12 derniers mois" },
] as const;

async function SalesList({ ctx, tz, period }: { ctx: Ctx; tz: string; period: string }) {
  const today = localDate(tz);
  const p = PERIODS.find((x) => x.key === period)?.key ?? "annee";
  const from = p === "annee" ? `${today.slice(0, 4)}-01-01` : p === "mois" ? `${today.slice(0, 7)}-01` : `${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`;
  const rows = await topSales(ctx, from, today);
  const total = rows.reduce((s, r) => s + r.htCents, 0);
  return (
    <>
      <nav aria-label="Période" className="mb-4 flex flex-wrap gap-2">
        {PERIODS.map((x) => (
          <Link
            key={x.key}
            href={`/stock?vue=ventes&periode=${x.key}`}
            aria-current={x.key === p ? "page" : undefined}
            className={cx("flex h-9 items-center rounded-full px-3 text-sm font-bold", x.key === p ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {x.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState title="Aucune vente sur la période">Les ventes sont comptées à partir des factures validées (avoirs déduits).</EmptyState>
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-600">
            {euros(total)} HT facturés sur {rows.length} article{rows.length > 1 ? "s" : ""} du catalogue, avoirs déduits.
          </p>
          <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            {rows.map((r) => (
              <li key={r.itemId}>
                <Link href={`/catalogue/${r.itemId}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{r.name}</span>
                    <span className="block truncate text-sm text-slate-500">
                      {formatQuantity(r.quantityX1000)} {unitShort(r.unit)} vendus, {r.invoices} facture{r.invoices > 1 ? "s" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right font-bold tabular-nums">
                    {euros(r.htCents)}
                    {r.marginCents !== null && <span className={cx("block text-xs font-normal", r.marginCents < 0 ? "text-red-700" : "text-slate-500")}>marge {euros(r.marginCents)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

async function MovementList({ ctx, tz }: { ctx: Ctx; tz: string }) {
  const rows = await recentMovements(ctx, { limit: 100 });
  if (rows.length === 0) return <EmptyState title="Aucun mouvement">Réceptions, sorties chantier et ajustements apparaîtront ici.</EmptyState>;
  return <MovementTable rows={rows} tz={tz} showItem />;
}
