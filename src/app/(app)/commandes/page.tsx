import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { listOrders } from "@/server/purchases";
import { EmptyState, Fab, PageHeader, cx } from "@/components/ui";
import { OrderStatusBadge } from "@/components/purchases/order-status";

export const metadata: Metadata = { title: "Bons de commande" };

const FILTERS = [
  { key: "tous", label: "Tous", statuses: null },
  { key: "brouillons", label: "Brouillons", statuses: ["brouillon"] },
  { key: "en-attente", label: "En attente de livraison", statuses: ["envoye", "recu_partiel"] },
  { key: "recus", label: "Reçus", statuses: ["recu"] },
  { key: "annules", label: "Annulés", statuses: ["annule"] },
] as const;

export default async function OrdersPage({ searchParams }: PageProps<"/commandes">) {
  const session = await requirePermission("achats.gerer");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const devis = one(sp.devis);
  const rows = await listOrders(toCtx(session), devis ? { sourceDocumentId: devis } : {});
  const current = FILTERS.find((f) => f.key === one(sp.statut)) ?? FILTERS[0];
  const visible = rows.filter((r) => !current.statuses || (current.statuses as readonly string[]).includes(r.status));

  return (
    <>
      <PageHeader title="Bons de commande" subtitle={devis && rows[0]?.sourceNumber ? `Commandes du devis ${rows[0].sourceNumber}` : "Commandes à vos fournisseurs"} primary={{ href: "/commandes/nouvelle", label: "Nouvelle commande" }} />
      {devis && (
        <p className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
          {rows.length} bon{rows.length > 1 ? "s" : ""} de commande préparé{rows.length > 1 ? "s" : ""} (un par fournisseur). Relisez-les puis validez-les pour les envoyer.{" "}
          <Link href="/commandes" className="font-bold underline">
            Voir toutes les commandes
          </Link>
        </p>
      )}
      <nav aria-label="Filtrer" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {FILTERS.map((f) => {
          const n = rows.filter((r) => !f.statuses || (f.statuses as readonly string[]).includes(r.status)).length;
          const active = f.key === current.key;
          const params = new URLSearchParams({ ...(f.key !== "tous" ? { statut: f.key } : {}), ...(devis ? { devis } : {}) }).toString();
          return (
            <Link
              key={f.key}
              href={params ? `/commandes?${params}` : "/commandes"}
              aria-current={active ? "page" : undefined}
              className={cx("flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold", active ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
            >
              {f.label} <span className={cx("tabular-nums", active ? "text-glacier-300" : "text-slate-400")}>{n}</span>
            </Link>
          );
        })}
      </nav>
      {visible.length === 0 ? (
        <EmptyState title="Aucune commande ici" actions={[{ href: "/commandes/nouvelle", label: "Nouvelle commande" }]}>
          Créez une commande, ou commandez le matériel d&apos;un devis en un clic depuis sa fiche.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {visible.map((o) => (
            <li key={o.id}>
              <Link href={`/commandes/${o.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50 active:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{o.supplierName}</span>
                  <span className="block truncate text-sm text-slate-500">
                    {[o.number ?? "Brouillon", o.orderDate && formatIsoDate(o.orderDate, "medium"), o.sourceNumber && `devis ${o.sourceNumber}`, `${o.lineCount} ligne${o.lineCount > 1 ? "s" : ""}`].filter(Boolean).join(", ")}
                  </span>
                  <OrderStatusBadge status={o.status} className="mt-1" />
                </span>
                <span className="shrink-0 text-right font-bold tabular-nums">
                  {euros(o.totalHtCents)}
                  <span className="block text-xs font-normal text-slate-500">HT</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Fab href="/commandes/nouvelle" label="Commande" />
    </>
  );
}
