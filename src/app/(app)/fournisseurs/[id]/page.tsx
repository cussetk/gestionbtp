import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { loadOr404 } from "@/lib/page-helpers";
import { formatPhone, whatsappLink } from "@/lib/text";
import { getSupplier } from "@/server/suppliers";
import { listOrders, listPurchaseInvoices } from "@/server/purchases";
import { euros } from "@/lib/catalog";
import { formatIsoDate } from "@/lib/dates";
import { OrderStatusBadge } from "@/components/purchases/order-status";
import { ActionRow, ButtonLink, Card, Icon, PageHeader, SectionTitle } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ImportList } from "@/components/catalog-ui";
import { archiveSupplierAction } from "../actions";

export async function generateMetadata({ params }: PageProps<"/fournisseurs/[id]">): Promise<Metadata> {
  const session = await requirePermission("achats.gerer");
  const { id } = await params;
  const { supplier } = await loadOr404(id, () => getSupplier(toCtx(session), id));
  return { title: supplier.name };
}

export default async function SupplierPage({ params }: PageProps<"/fournisseurs/[id]">) {
  const session = await requirePermission("achats.gerer");
  const { id } = await params;
  const ctx = toCtx(session);
  const { supplier: s, itemCount, imports } = await loadOr404(id, () => getSupplier(ctx, id));
  const [orders, invoices] = await Promise.all([listOrders(ctx, { supplierId: s.id }), listPurchaseInvoices(ctx, { supplierId: s.id })]);
  const unpaid = invoices.filter((p) => !p.paidOn);
  const unpaidTtc = unpaid.reduce((sum, p) => sum + p.totalTtcCents, 0);
  const canImport = can(session, "catalogue.modifier") && can(session, "prix.achat");
  const address = [s.addressLine1, s.addressLine2, [s.postalCode, s.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const wa = whatsappLink(s.phone);
  const website = s.website ? (s.website.startsWith("http") ? s.website : `https://${s.website}`) : null;

  return (
    <>
      <PageHeader
        back="/fournisseurs"
        title={s.name}
        subtitle={s.contactName ? `Contact : ${s.contactName}` : "Fournisseur"}
        action={
          <Link href={`/fournisseurs/${s.id}/modifier`} aria-label="Modifier le fournisseur" className="grid size-11 shrink-0 place-items-center rounded-full text-brand-700 active:bg-brand-50 lg:hidden">
            <Icon name="edit" />
          </Link>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-start">
        <div>
          <Card className="space-y-1">
            {s.phone && (
              <ActionRow href={`tel:${s.phone}`} icon="phone" hint="Appeler">
                {formatPhone(s.phone)}
              </ActionRow>
            )}
            {wa && (
              <ActionRow href={wa} icon="whatsapp" hint="WhatsApp" external>
                Écrire sur WhatsApp
              </ActionRow>
            )}
            {s.email && (
              <ActionRow href={`mailto:${s.email}`} icon="mail" hint="E-mail de commande">
                {s.email}
              </ActionRow>
            )}
            {website && (
              <ActionRow href={website} icon="globe" hint="Site internet" external>
                {s.website}
              </ActionRow>
            )}
            {!s.phone && !s.email && !website && <p className="text-sm text-slate-500">Aucune coordonnée.</p>}
          </Card>

          <Card className="mt-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px]">
              {address && (
                <>
                  <dt className="text-slate-500">Adresse</dt>
                  <dd>{address}</dd>
                </>
              )}
              <dt className="text-slate-500">N° de compte</dt>
              <dd>{s.customerAccount ?? <span className="text-slate-400">—</span>}</dd>
              <dt className="text-slate-500">Paiement</dt>
              <dd>{s.paymentTermsDays != null ? `${s.paymentTermsDays} jours` : <span className="text-slate-400">—</span>}</dd>
              {s.siret && (
                <>
                  <dt className="text-slate-500">SIRET</dt>
                  <dd className="tabular-nums">{s.siret}</dd>
                </>
              )}
              {s.vatNumber && (
                <>
                  <dt className="text-slate-500">N° de TVA</dt>
                  <dd>{s.vatNumber}</dd>
                </>
              )}
            </dl>
          </Card>

          {s.notes && (
            <Card className="mt-3">
              <p className="mb-1 text-sm font-bold text-slate-500">Notes internes</p>
              <p className="whitespace-pre-wrap text-sm">{s.notes}</p>
            </Card>
          )}

          <div className="mt-6 flex flex-col gap-2">
            <span className="hidden lg:contents">
              <ButtonLink href={`/fournisseurs/${s.id}/modifier`} variant="secondary">
                <Icon name="edit" /> Modifier le fournisseur
              </ButtonLink>
            </span>
            <form action={archiveSupplierAction}>
              <input type="hidden" name="id" value={s.id} />
              <SubmitButton variant="danger" className="w-full" pendingLabel="Archivage…" confirm={`Archiver ${s.name} ? Ses articles restent dans le catalogue.`}>
                <Icon name="archive" /> Archiver le fournisseur
              </SubmitButton>
            </form>
          </div>
        </div>

        <div className="lg:-mt-6">
          <SectionTitle
            action={
              <Link href={`/commandes/nouvelle?fournisseur=${s.id}`} className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                <Icon name="plus" className="size-4" /> Commande
              </Link>
            }
          >
            Commandes
          </SectionTitle>
          {orders.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">Aucune commande pour l&apos;instant.</p>
            </Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {orders.slice(0, 8).map((o) => (
                <li key={o.id}>
                  <Link href={`/commandes/${o.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {o.number ?? "Brouillon"}
                        {o.orderDate ? `, ${formatIsoDate(o.orderDate, "medium")}` : ""}
                      </span>
                      <OrderStatusBadge status={o.status} className="mt-0.5" />
                    </span>
                    <span className="font-bold tabular-nums">{euros(o.totalHtCents)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle
            action={
              <Link href={`/factures-achat/nouvelle?fournisseur=${s.id}`} className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                <Icon name="plus" className="size-4" /> Facture
              </Link>
            }
          >
            Factures d&apos;achat
          </SectionTitle>
          {invoices.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">Aucune facture saisie.</p>
            </Card>
          ) : (
            <>
              {unpaid.length > 0 && (
                <p className="mb-2 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                  {unpaid.length} facture{unpaid.length > 1 ? "s" : ""} à payer : <span className="font-bold tabular-nums">{euros(unpaidTtc)} TTC</span>
                </p>
              )}
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
                {invoices.slice(0, 8).map((p) => (
                  <li key={p.id}>
                    <Link href={`/factures-achat/${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.supplierNumber ? `N° ${p.supplierNumber}` : "Sans numéro"}</span>
                        <span className="block text-xs text-slate-500">
                          {formatIsoDate(p.invoiceDate, "medium")}, {p.paidOn ? `payée le ${formatIsoDate(p.paidOn, "medium")}` : "à payer"}
                        </span>
                      </span>
                      <span className="font-bold tabular-nums">{euros(p.totalTtcCents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {invoices.length > 8 && (
                <Link href={`/factures-achat?fournisseur=${s.id}`} className="mt-2 inline-block text-sm font-bold text-brand-700">
                  Toutes ses factures ({invoices.length})
                </Link>
              )}
            </>
          )}

          <SectionTitle>Catalogue</SectionTitle>
          <Card>
            <p className="text-[15px]">
              <span className="text-2xl font-bold tabular-nums">{itemCount}</span> article{itemCount > 1 ? "s" : ""} de ce fournisseur dans votre catalogue.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              {can(session, "catalogue.voir") && (
                <ButtonLink href={`/catalogue?fournisseur=${s.id}`} variant="secondary">
                  <Icon name="tag" /> Voir ses articles
                </ButtonLink>
              )}
              {canImport && (
                <ButtonLink href={`/catalogue/importer?fournisseur=${s.id}`}>
                  <Icon name="upload" /> Importer sa grille de prix
                </ButtonLink>
              )}
            </div>
          </Card>

          {canImport && imports.length > 0 && (
            <>
              <SectionTitle>Derniers imports de grille</SectionTitle>
              <ImportList items={imports} timezone={session.orgTimezone} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
