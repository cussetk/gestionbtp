import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { euros } from "@/lib/catalog";
import { formatIsoDate, localDate } from "@/lib/dates";
import { listPurchaseInvoices } from "@/server/purchases";
import { PURCHASE_CATEGORIES } from "@/lib/validation";
import { EmptyState, Fab, Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Factures d'achat" };

export default async function PurchaseInvoicesPage({ searchParams }: PageProps<"/factures-achat">) {
  const session = await requirePermission("achats.gerer");
  const sp = await searchParams;
  const filter = (Array.isArray(sp.statut) ? sp.statut[0] : sp.statut) ?? "toutes";
  const rawSupplier = (Array.isArray(sp.fournisseur) ? sp.fournisseur[0] : sp.fournisseur) ?? "";
  const supplierId = /^[0-9a-f-]{36}$/i.test(rawSupplier) ? rawSupplier : "";
  const rows = await listPurchaseInvoices(toCtx(session), supplierId ? { supplierId } : {});
  const today = localDate(session.orgTimezone);
  const unpaid = rows.filter((r) => !r.paidOn);
  const late = unpaid.filter((r) => r.dueDate && r.dueDate < today);
  const visible = filter === "a-payer" ? unpaid : filter === "en-retard" ? late : filter === "payees" ? rows.filter((r) => r.paidOn) : rows;
  const tabs = [
    { key: "toutes", label: "Toutes", items: rows },
    { key: "a-payer", label: "À payer", items: unpaid },
    { key: "en-retard", label: "En retard", items: late },
    { key: "payees", label: "Payées", items: rows.filter((r) => r.paidOn) },
  ];
  return (
    <>
      <PageHeader
        back={supplierId ? `/fournisseurs/${supplierId}` : undefined}
        title="Factures d'achat"
        subtitle={supplierId && rows[0] ? `Factures de ${rows[0].supplierName}` : "Factures reçues de vos fournisseurs"}
        primary={{ href: "/factures-achat/nouvelle", label: "Saisir une facture" }} />
      <nav aria-label="Filtrer" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {tabs.map((t) => {
          const active = t.key === filter;
          const amount = t.key === "a-payer" || t.key === "en-retard" ? t.items.reduce((s, r) => s + r.totalTtcCents, 0) : null;
          return (
            <Link
              key={t.key}
              href={`/factures-achat?${new URLSearchParams({ ...(t.key !== "toutes" ? { statut: t.key } : {}), ...(supplierId ? { fournisseur: supplierId } : {}) })}`.replace(/\?$/, "")}
              aria-current={active ? "page" : undefined}
              className={cx("flex shrink-0 flex-col justify-center rounded-2xl px-4 py-2 text-sm font-bold", active ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
            >
              <span>
                {t.label} <span className={cx("tabular-nums", active ? "text-glacier-300" : "text-slate-400")}>{t.items.length}</span>
              </span>
              {amount ? <span className={cx("text-xs font-medium tabular-nums", active ? "text-glacier-200" : "text-slate-500")}>{euros(amount)}</span> : null}
            </Link>
          );
        })}
      </nav>
      {visible.length === 0 ? (
        <EmptyState title="Aucune facture ici" actions={[{ href: "/factures-achat/nouvelle", label: "Saisir une facture fournisseur" }]}>
          Saisissez les factures de vos fournisseurs : elles alimentent la rentabilité des chantiers et l&apos;espace comptable.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {visible.map((r) => (
            <li key={r.id}>
              <Link href={`/factures-achat/${r.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50 active:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{r.supplierName}</span>
                  <span className="block truncate text-sm text-slate-500">
                    {[`N° ${r.supplierNumber}`, formatIsoDate(r.invoiceDate, "medium"), PURCHASE_CATEGORIES[r.category], r.documentNumber && `chantier ${r.documentNumber}`].filter(Boolean).join(", ")}
                  </span>
                  <span
                    className={cx(
                      "mt-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold",
                      r.paidOn ? "bg-emerald-100 text-emerald-800" : r.dueDate && r.dueDate < today ? "bg-red-100 text-red-700" : "bg-sky-100 text-sky-800",
                    )}
                  >
                    {r.paidOn ? "Payée" : r.dueDate && r.dueDate < today ? "En retard" : r.dueDate ? `À payer avant le ${formatIsoDate(r.dueDate, "medium")}` : "À payer"}
                  </span>
                </span>
                {r.hasFile && <Icon name="doc" className="size-5 shrink-0 text-slate-400" />}
                <span className="shrink-0 text-right font-bold tabular-nums">{euros(r.totalTtcCents)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Fab href="/factures-achat/nouvelle" label="Facture d'achat" />
    </>
  );
}
