import { itemFormOptions } from "@/server/catalog";
import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { loadOr404 } from "@/lib/page-helpers";
import { euros, unitShort } from "@/lib/catalog";
import { formatDateTime, formatIsoDate } from "@/lib/dates";
import { balanceDue, balanceSplit, displayStatus, DOC_LABELS, formatQuantity, type DocKind } from "@/lib/documents";
import { PAYMENT_METHOD_LABELS } from "@/lib/validation";
import { formatRate } from "@/lib/tax";
import { editorInitialFrom } from "@/lib/document-editor-data";
import { clientForEditor, editorOptions, getDocument, getQuoteVersions } from "@/server/documents";
import { Card, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { DocumentEditor } from "@/components/documents/document-editor";
import { DocumentActions, DuplicateButton, VersionButton } from "@/components/documents/document-actions";
import { VersionsCard, type VersionRow } from "@/components/documents/versions-card";
import { FollowUpButton } from "@/components/pipeline/follow-up";
import { DocStatusBadge } from "@/components/documents/doc-status";
import { OrderFromDocument } from "@/components/purchases/order-from-document";
import { OrderStatusBadge } from "@/components/purchases/order-status";
import { StockIssue } from "@/components/stock/stock-issue";
import { listOrders, listPurchaseInvoices } from "@/server/purchases";
import { stockIssuePreview } from "@/server/stock";
import { interventionsFor } from "@/server/interventions";
import { InterventionSection } from "@/components/terrain/sections";
import { jobSummary } from "@/server/jobs";
import { marginTone } from "@/lib/jobs";
import { MarginBadge } from "@/components/jobs/margin";
import { cancelPaymentAction, deleteDraftAction } from "../actions";

export async function generateMetadata({ params }: PageProps<"/documents/[id]">): Promise<Metadata> {
  const session = await requireActiveSession();
  const { id } = await params;
  const { doc } = await loadOr404(id, () => getDocument(toCtx(session), id));
  return { title: `${DOC_LABELS[doc.type as DocKind].title} ${doc.number ?? "(brouillon)"}` };
}

type Snapshot = { data: { attestation: string | null; company: { name: string } } };

export default async function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  const session = await requireActiveSession();
  const ctx = toCtx(session);
  const { id } = await params;
  const d = await loadOr404(id, () => getDocument(ctx, id));
  const { doc, lines, client, site, payments, signature, source, children, display, today } = d;
  const type = doc.type as DocKind;
  const label = DOC_LABELS[type];
  const isQuote = type === "devis";
  const back = isQuote ? "/devis" : "/factures";
  const canEdit = can(session, isQuote ? "devis.modifier" : "factures.emettre");
  const canSend = can(session, isQuote ? "devis.envoyer" : "factures.emettre");
  const versions: VersionRow[] = isQuote
    ? (await getQuoteVersions(ctx, doc.id)).map((v) => ({
        id: v.id,
        number: v.number,
        label: v.label,
        totalHtCents: v.totalHtCents,
        display: displayStatus({ type: "devis", status: v.status, closedReason: v.closedReason, validUntil: v.validUntil, dueDate: null, totalTtcCents: v.totalTtcCents, paidCents: 0, creditedCents: 0 }, today),
      }))
    : [];

  // ─── Brouillon : éditeur ────────────────────────────────────────────────
  if (doc.status === "brouillon" && canEdit) {
    const [options, editorClient] = await Promise.all([editorOptions(ctx), clientForEditor(ctx, client.id)]);
    return (
      <>
        <PageHeader
          back={back}
          title={`${label.title} (brouillon)${doc.variantLabel ? `, version ${doc.variantLabel}` : ""}`}
          subtitle={source ? `${type === "avoir" ? "Sur la facture" : "D'après le devis"} n° ${source.number}` : "Pas encore numéroté : modifiable librement"}
          action={
            <div className="flex items-center gap-1">
              {type === "devis" && <VersionButton id={doc.id} />}
              {(type === "devis" || type === "facture") && <DuplicateButton id={doc.id} />}
              <form action={deleteDraftAction}>
                <input type="hidden" name="id" value={doc.id} />
                <SubmitButton variant="ghost" className="px-3 text-red-700" pendingLabel="…" confirm="Supprimer ce brouillon ?">
                  <Icon name="archive" /> <span className="hidden sm:inline">Supprimer</span>
                </SubmitButton>
              </form>
            </div>
          }
        />
        {versions.length > 1 && (
          <div className="mb-4">
            <VersionsCard versions={versions} currentId={doc.id} canEdit={canEdit} draft />
          </div>
        )}
        <DocumentEditor
          type={type}
          mode="update"
          initial={editorInitialFrom(d, editorClient?.sites ?? [])}
          taxRates={options.taxRates}
          franchise={options.franchise}
          canFinalize={canSend}
          showCost={options.showCost}
          catalog={can(session, "catalogue.modifier") ? { options: await itemFormOptions(ctx), showPurchase: can(session, "prix.achat") } : null}
          labourHourCostCents={options.labourHourCostCents}
          primeTypes={options.primeTypes}
        />
      </>
    );
  }

  // ─── Document validé : consultation et suite ────────────────────────────
  const snapshot = doc.snapshot as Snapshot | null;
  const { depositPercent } = await editorOptions(ctx);
  const balance = balanceDue(doc);
  const split = balanceSplit(doc);
  const netOptions = d.options.filter((o) => o.effect === "net_a_payer" && o.computedCents > 0);
  const primePayer = [...new Set(d.options.filter((o) => o.kind === "prime" && o.effect === "net_a_payer" && o.payer).map((o) => o.payer!))].join(", ") || null;
  const depositOption = d.options.find((o) => o.kind === "acompte" && o.percentBp != null);
  const imported = !!doc.importedAt;
  const hasInvoice = children.some((c) => c.type === "facture") || doc.importedInvoiced;
  const vat = lines.some((l) => l.taxRateBp > 0);
  // Marge sur les lignes vendues (les acomptes déduits ne changent pas la marge du chantier)
  const soldHt = lines.filter((l) => l.kind === "article").reduce((s, l) => s + l.totalHtCents, 0);

  // Matériel du chantier : commandes fournisseurs, sortie de stock, factures d'achat
  // Document repris : seul un devis accepté pas encore facturé est un chantier en cours.
  const isJob = (type === "devis" || type === "facture") && doc.status !== "refuse" && doc.status !== "annule" && (!imported || (isQuote && doc.status === "accepte" && !doc.importedInvoiced));
  const canBuy = isJob && can(session, "achats.gerer");
  const canStock = isJob && can(session, "stock.gerer");
  const [orders, purchaseInvoices, stock] = await Promise.all([
    canBuy ? listOrders(ctx, { sourceDocumentId: doc.id }) : Promise.resolve([]),
    canBuy ? listPurchaseInvoices(ctx, { documentId: doc.id }) : Promise.resolve([]),
    canStock ? stockIssuePreview(ctx, doc.id) : Promise.resolve(null),
  ]);
  const hasProducts = lines.some((l) => l.kind === "article" && l.itemKind === "produit");
  const activeOrders = orders.filter((o) => o.status !== "annule");
  const purchasesHt = purchaseInvoices.reduce((s, p) => s + p.totalHtCents, 0);
  const canPlanJob = isJob && (can(session, "planning.tous") || can(session, "interventions.realiser"));
  const jobInterventions = canPlanJob ? await interventionsFor(ctx, { documentId: doc.id }) : [];
  const job = (type === "devis" || type === "facture") && (!imported || isJob) && can(session, "chantiers.rentabilite") ? await jobSummary(ctx, doc.id) : null;

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {label.title} {doc.number ?? "(brouillon)"}
            <DocStatusBadge status={display} />
          </span>
        }
        subtitle={
          <>
            <Link href={`/clients/${client.id}`} className="font-medium text-brand-700 hover:underline">
              {client.displayName}
            </Link>
            {doc.issueDate && `, ${formatIsoDate(doc.issueDate)}`}
            {doc.subject && <span className="block">{doc.subject}</span>}
            {doc.variantLabel && <span className="block font-medium text-slate-700">Version {doc.variantLabel}</span>}
          </>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-4">
          <VersionsCard versions={versions} currentId={doc.id} canEdit={canEdit && !imported} draft={false} />
          {imported && (
            <Card className="bg-slate-50 ring-slate-300">
              <p className="font-bold text-ink">
                <Icon name="upload" className="mr-1 inline size-5" /> Repris de {doc.importSource ?? "l'ancien logiciel"} le {formatDateTime(doc.importedAt!, session.orgTimezone)}
              </p>
              <p className="mt-1 text-sm text-slate-700">
                Ce document a été émis par votre ancien logiciel. Il sert ici au suivi (chiffre d&apos;affaires, impayés, relances, parc) et ne se modifie
                pas. Son PDF officiel reste dans {doc.importSource ?? "l'ancien logiciel"}.
              </p>
              {doc.importedPaidCents > 0 && (
                <p className="mt-1 text-sm text-slate-700">
                  Déjà réglé dans {doc.importSource ?? "l'ancien logiciel"} : <span className="font-bold tabular-nums">{euros(doc.importedPaidCents)}</span>
                </p>
              )}
            </Card>
          )}
          <Card>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-sm text-slate-500">{vat ? "Total TTC" : "Total"}</dt>
                <dd className="text-2xl font-bold tabular-nums">{euros(doc.totalTtcCents)}</dd>
                <dd className="text-xs text-slate-500">{euros(doc.totalHtCents)} HT</dd>
              </div>
              {(type === "facture" || type === "acompte") && (
                <div>
                  <dt className="text-sm text-slate-500">{split.primeCents > 0 ? "Reste dû par le client" : "Reste à payer"}</dt>
                  <dd className={cx("text-2xl font-bold tabular-nums", split.clientCents > 0 && display === "en_retard" && "text-red-700")}>
                    {euros(split.primeCents > 0 ? split.clientCents : balance)}
                  </dd>
                  {doc.dueDate && <dd className="text-xs text-slate-500">Échéance : {formatIsoDate(doc.dueDate, "medium")}</dd>}
                  {split.primeCents > 0 && (
                    <dd className="mt-1 text-sm font-bold text-violet-800">
                      + prime attendue{primePayer ? ` de ${primePayer}` : ""} : {euros(split.primeCents)}
                    </dd>
                  )}
                </div>
              )}
              {isQuote && doc.validUntil && (
                <div>
                  <dt className="text-sm text-slate-500">Valable jusqu&apos;au</dt>
                  <dd className="text-lg font-bold">{formatIsoDate(doc.validUntil, "medium")}</dd>
                </div>
              )}
              {d.showCost && doc.totalCostCents > 0 && type !== "avoir" && (
                <div>
                  <dt className="text-sm text-slate-500">Marge estimée</dt>
                  <dd className="text-lg font-bold tabular-nums">{euros(soldHt - doc.totalCostCents)}</dd>
                </div>
              )}
            </dl>
          </Card>

          {signature && (
            <Card className="bg-emerald-50 ring-emerald-200">
              <p className="font-bold text-emerald-900">
                <Icon name="check" className="mr-1 inline size-5" />
                {signature.via === "papier" ? "Accord signé sur papier" : signature.via === "lien" ? "Signé en ligne par le client" : "Signé sur place"} par {signature.signerName}
              </p>
              <p className="text-sm text-emerald-950">
                {formatDateTime(signature.signedAt, session.orgTimezone)}
                {signature.attestationSigned ? ", mention taux réduit signée" : ""}
              </p>
              {signature.hasImage && (
                // eslint-disable-next-line @next/next/no-img-element -- image privée servie par l'application
                <img src={`/documents/${doc.id}/signature`} alt={`Signature de ${signature.signerName}`} className="mt-2 h-16 rounded bg-white px-2" />
              )}
            </Card>
          )}

          <section>
            <SectionTitle
              action={
                imported ? undefined : (
                  <a href={`/documents/${doc.id}/pdf`} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                    <Icon name="doc" className="size-4" /> Voir le PDF
                  </a>
                )
              }
            >
              Détail
            </SectionTitle>
            <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
              {lines.filter((l) => l.kind !== "remise").map((l) =>
                l.kind === "section" ? (
                  <li key={l.id} className="bg-brand-50/60 px-4 py-2 text-sm font-bold text-brand-800">
                    {l.designation}
                  </li>
                ) : (
                  <li key={l.id} className="flex items-start gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className={cx("block", l.kind === "deduction" && "text-slate-600")}>{l.designation}</span>
                      <span className="block text-xs text-slate-500">
                        {formatQuantity(l.quantityX1000)} {unitShort(l.unit)} × {euros(l.unitPriceCents)}
                        {l.discountBp ? `, remise ${formatRate(l.discountBp)}` : ""}
                        {vat ? `, TVA ${formatRate(l.taxRateBp)}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">{euros(l.totalHtCents)}</span>
                  </li>
                ),
              )}
              {lines
                .filter((l) => l.kind === "remise")
                .map((l) => (
                  <li key={l.id} className="flex justify-between bg-slate-50 px-4 py-2 text-sm">
                    <span>{l.designation}</span>
                    <span className="tabular-nums">{euros(l.totalHtCents)}</span>
                  </li>
                ))}
              <li className="flex justify-between bg-slate-50 px-4 py-2 text-sm">
                <span>Total HT</span>
                <span className="tabular-nums">{euros(doc.totalHtCents)}</span>
              </li>
              {vat && (
                <li className="flex justify-between bg-slate-50 px-4 py-2 text-sm">
                  <span>TVA</span>
                  <span className="tabular-nums">{euros(doc.totalTaxCents)}</span>
                </li>
              )}
              <li className="flex justify-between bg-slate-50 px-4 py-3 font-bold">
                <span>{vat ? "Total TTC" : "Total"}</span>
                <span className="tabular-nums">{euros(doc.totalTtcCents)}</span>
              </li>
              {netOptions.map((o) => (
                <li key={o.id} className="flex justify-between gap-3 bg-slate-50 px-4 py-2 text-sm">
                  <span>
                    {o.label}
                    {o.kind === "prime" && o.payer ? ` (${o.payer})` : ""}
                  </span>
                  <span className="tabular-nums">{euros(-o.computedCents)}</span>
                </li>
              ))}
              {netOptions.length > 0 && (
                <li className="flex justify-between bg-slate-50 px-4 py-3 font-bold text-brand-800">
                  <span>{isQuote ? "Reste à charge du client" : "Net à payer"}</span>
                  <span className="tabular-nums">{euros(doc.totalTtcCents - doc.deductionCents - doc.primeCents)}</span>
                </li>
              )}
              {d.options
                .filter((o) => o.effect === "mention" && (o.amountCents != null || o.percentBp != null))
                .map((o) => (
                  <li key={o.id} className="flex justify-between gap-3 px-4 py-2 text-sm text-slate-600">
                    <span>{o.label}</span>
                    <span className="tabular-nums">{euros(o.computedCents)}</span>
                  </li>
                ))}
            </ul>
          </section>

          {payments.length > 0 && (
            <section>
              <SectionTitle>Règlements</SectionTitle>
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
                {payments.map((p) => (
                  <li key={p.id} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className={cx("min-w-0 flex-1", p.cancelledAt && "text-slate-400")}>
                        <span className={cx("block font-medium", p.cancelledAt && "line-through")}>{PAYMENT_METHOD_LABELS[p.method]}</span>
                        <span className="block text-xs text-slate-500">
                          {formatIsoDate(p.paidOn, "medium")}
                          {p.reference ? `, ${p.reference}` : ""}
                        </span>
                      </span>
                      <span className={cx("font-bold tabular-nums", p.cancelledAt && "text-slate-400 line-through")}>{euros(p.amountCents)}</span>
                    </div>
                    {p.cancelledAt ? (
                      <p className="mt-1 text-xs font-medium text-slate-600">
                        Annulé le {formatIsoDate(p.cancelledOn, "medium")} : {p.cancelReason}
                      </p>
                    ) : (
                      canSend && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs font-bold text-slate-500">Annuler ce règlement</summary>
                          <form action={cancelPaymentAction} className="mt-2 flex flex-wrap gap-2">
                            <input type="hidden" name="id" value={p.id} />
                            <input name="reason" required maxLength={300} placeholder="Motif (ex. chèque rejeté)" className="input min-h-10 min-w-0 flex-1 text-sm" aria-label="Motif de l'annulation" />
                            <SubmitButton variant="danger" className="min-h-10 px-3 text-sm" pendingLabel="…">
                              Annuler
                            </SubmitButton>
                          </form>
                          <p className="mt-1 text-xs text-slate-500">Le règlement reste visible, barré : un règlement enregistré ne s&apos;efface pas.</p>
                        </details>
                      )
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(source || children.length > 0) && (
            <section>
              <SectionTitle>Documents liés</SectionTitle>
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
                {source && (
                  <li>
                    <Link href={`/documents/${source.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                      <Icon name="doc" className="size-5 text-slate-400" />
                      <span className="flex-1">
                        {DOC_LABELS[source.type as DocKind].title} {source.number ?? "(brouillon)"}
                        <span className="block text-xs text-slate-500">Document d&apos;origine</span>
                      </span>
                      <Icon name="chevron" className="size-5 text-slate-400" />
                    </Link>
                  </li>
                )}
                {children.map((c) => (
                  <li key={c.id}>
                    <Link href={`/documents/${c.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                      <Icon name="receipt" className="size-5 text-slate-400" />
                      <span className="flex-1">
                        {DOC_LABELS[c.type as DocKind].title} {c.number ?? "(brouillon)"}
                        <span className="block text-xs text-slate-500">{c.issueDate ? formatIsoDate(c.issueDate, "medium") : "Brouillon à terminer"}</span>
                      </span>
                      <span className="font-bold tabular-nums">{euros(c.totalTtcCents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(orders.length > 0 || purchaseInvoices.length > 0) && (
            <section>
              <SectionTitle>Achats du chantier</SectionTitle>
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
                {orders.map((o) => (
                  <li key={o.id}>
                    <Link href={`/commandes/${o.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                      <Icon name="truck" className="size-5 text-slate-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          {o.number ? `Commande ${o.number}` : "Commande (brouillon)"}, {o.supplierName}
                        </span>
                        <OrderStatusBadge status={o.status} className="mt-0.5" />
                      </span>
                      <span className="font-bold tabular-nums">{euros(o.totalHtCents)}</span>
                    </Link>
                  </li>
                ))}
                {purchaseInvoices.map((p) => (
                  <li key={p.id}>
                    <Link href={`/factures-achat/${p.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-slate-50">
                      <Icon name="receipt" className="size-5 text-slate-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          Facture {p.supplierName}
                          {p.supplierNumber ? ` n° ${p.supplierNumber}` : ""}
                        </span>
                        <span className="block text-xs text-slate-500">{formatIsoDate(p.invoiceDate, "medium")}</span>
                      </span>
                      <span className="font-bold tabular-nums">{euros(p.totalHtCents)}</span>
                    </Link>
                  </li>
                ))}
                {purchaseInvoices.length > 0 && (
                  <li className="flex justify-between bg-slate-50 px-4 py-2 text-sm">
                    <span>Achats facturés HT</span>
                    <span className="font-bold tabular-nums">{euros(purchasesHt)}</span>
                  </li>
                )}
              </ul>
            </section>
          )}

          {canPlanJob && (
            <InterventionSection rows={jobInterventions} tz={session.orgTimezone} newHref={`/interventions/nouvelle?devis=${doc.id}`} title="Interventions du chantier" />
          )}

          {doc.internalNotes && (
            <Card>
              <p className="mb-1 text-sm font-bold text-slate-500">Notes internes</p>
              <p className="whitespace-pre-wrap text-sm">{doc.internalNotes}</p>
            </Card>
          )}
        </div>

        <aside className="mt-6 space-y-3 lg:sticky lg:top-24 lg:mt-0">
          {isQuote && (display === "a_signer" || display === "expire" || display === "accepte") && (canEdit || canSend) && (
            <div className="glass rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
              <p className="mb-2 text-sm font-medium text-slate-500">Suivi commercial</p>
              {doc.followUpNote && <p className="mb-2 text-sm text-slate-700">{doc.followUpNote}</p>}
              <FollowUpButton id={doc.id} label={client.displayName} on={doc.followUpOn} note={doc.followUpNote} today={d.today} />
            </div>
          )}
          <DocumentActions
            c={{
              id: doc.id,
              type,
              status: doc.status,
              number: doc.number ?? "",
              clientName: client.displayName,
              clientPhone: client.phone,
              clientEmail: client.email,
              companyName: snapshot?.data.company.name ?? session.orgName,
              totalTtcLabel: euros(doc.totalTtcCents),
              balanceCents: balance,
              primeDueCents: split.primeCents,
              primePayer,
              attestationText: snapshot?.data.attestation ?? null,
              expired: display === "expire",
              depositPercent: depositOption ? Math.round(depositOption.percentBp! / 100) : depositPercent,
              hasInvoice,
              imported,
              today,
              can: { send: canSend && doc.status !== "brouillon" && !imported, invoice: can(session, "factures.emettre"), duplicate: canEdit },
            }}
          />
          {job && (job.result.costs.totalCents > 0 || doc.status === "accepte" || type === "facture") && (
            <Link href={`/chantiers/${job.id}`} className="block glass rounded-2xl bg-white p-3 ring-1 ring-slate-200 hover:ring-brand-300">
              <span className="block px-1 text-sm font-bold text-slate-500">Rentabilité du chantier</span>
              <span className="mt-1 flex items-baseline justify-between px-1">
                <span className="text-sm text-slate-600">Coûts réels</span>
                <span className="font-bold tabular-nums">{euros(job.result.costs.totalCents)}</span>
              </span>
              <MarginBadge cents={job.result.marginCents} x1000={job.result.marginRateX1000} tone={marginTone(job.result.marginRateX1000)} className="ml-1" />
            </Link>
          )}
          {(canBuy || canStock) && (
            <div className="space-y-2 glass rounded-2xl bg-white p-3 ring-1 ring-slate-200">
              <p className="px-1 text-sm font-bold text-slate-500">Matériel du chantier</p>
              {canBuy && hasProducts && activeOrders.length === 0 && <OrderFromDocument documentId={doc.id} hasStock={(stock?.lines.length ?? 0) > 0} />}
              {canBuy && activeOrders.length > 0 && (
                <p className="px-1 text-sm text-slate-600">
                  {activeOrders.length} commande{activeOrders.length > 1 ? "s" : ""} fournisseur{activeOrders.length > 1 ? "s" : ""} liée{activeOrders.length > 1 ? "s" : ""}.
                </p>
              )}
              {canStock && stock?.issuedAt && (
                <p className="px-1 text-sm text-emerald-800">
                  <Icon name="check" className="mr-1 inline size-4" />
                  Matériel sorti du stock le {formatDateTime(stock.issuedAt, session.orgTimezone)}
                </p>
              )}
              {canStock && stock && !stock.issuedAt && stock.lines.length > 0 && <StockIssue documentId={doc.id} lines={stock.lines} />}
              {canBuy && (
                <Link href={`/factures-achat/nouvelle?chantier=${doc.id}`} className={cx(buttonStyles.ghost, "w-full justify-start")}>
                  <Icon name="receipt" /> Ajouter une facture d&apos;achat
                </Link>
              )}
              {canBuy && !hasProducts && (stock?.lines.length ?? 0) === 0 && <p className="px-1 text-xs text-slate-500">Aucun produit du catalogue sur ce document : rien à commander.</p>}
            </div>
          )}
          {!imported && (
          <div className="grid grid-cols-2 gap-2">
            {/* Liens directs (fichiers) : pas de préchargement de page. */}
            <a href={`/documents/${doc.id}/pdf?telecharger`} className={cx(buttonStyles.secondary, "px-3 text-sm")}>
              <Icon name="upload" className="size-5 rotate-180" /> PDF
            </a>
            {type !== "devis" && doc.status !== "brouillon" && (
              <a href={`/documents/${doc.id}/facturx`} className={cx(buttonStyles.secondary, "px-3 text-sm")}>
                <Icon name="doc" className="size-5" /> Factur-X
              </a>
            )}
          </div>
          )}
          {site && (
            <p className="px-1 text-sm text-slate-500">
              Lieu d&apos;intervention :{" "}
              <Link href={`/sites/${site.id}`} className="text-brand-700 hover:underline">
                {site.label}, {site.city}
              </Link>
            </p>
          )}
          {type !== "devis" && doc.status !== "brouillon" && !imported && (
            <p className="px-1 text-xs text-slate-500">
              Document émis le {formatIsoDate(doc.issueDate)} : il ne peut plus être modifié. Pour corriger, créez un avoir.
            </p>
          )}
        </aside>
      </div>
    </>
  );
}
