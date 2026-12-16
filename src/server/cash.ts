/**
 * Mouvements de trésorerie saisis à la main : encaissements clients (toujours sur une facture,
 * ou sur une facture d'acompte créée pour l'occasion) et entrées hors vente (apport, prêt…).
 *
 * Réglementation :
 * - tout acompte reçu donne lieu à une facture d'acompte (TVA exigible à l'encaissement) ;
 * - aucune vente ne s'encaisse sans facture : l'application reste un logiciel de facturation,
 *   hors du champ des « logiciels de caisse » ;
 * - un encaissement ne se modifie ni ne se supprime : il s'annule, avec un motif.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { cashEntries, clients, documents } from "@/db/schema";
import { assertCan } from "@/lib/permissions";
import type { CashEntryInput, ClientReceiptInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { addPayment, clientReceivables, createDepositForAmount, DocumentError, finalizeDocument } from "./documents";

/** Plafond des paiements en espèces d'un particulier à un professionnel (art. L112-6 et D112-3 du CMF). */
export const CASH_LIMIT_CENTS = 100_000;

export type ReceiptResult = { paidDocumentIds: string[]; depositId: string | null; depositNumber: string | null };

export async function recordClientReceipt(ctx: Ctx, input: ClientReceiptInput): Promise<ReceiptResult> {
  assertCan(ctx, "factures.emettre");
  const open = await clientReceivables(ctx, input.clientId);
  // Tout est vérifié avant d'écrire : pas d'encaissement à moitié enregistré.
  const seen = new Set<string>();
  for (const a of input.allocations) {
    const inv = open.invoices.find((i) => i.id === a.documentId);
    if (!inv) throw new DocumentError("Une des factures n'est plus à encaisser pour ce client : rechargez la page.");
    if (seen.has(a.documentId)) throw new DocumentError(`La facture ${inv.number} est choisie deux fois.`);
    seen.add(a.documentId);
    if (a.amountCents > inv.balanceCents) throw new DocumentError(`Le montant dépasse le reste à payer de la facture ${inv.number}.`);
  }
  if (input.deposit) {
    const q = open.quotes.find((x) => x.id === input.deposit!.quoteId);
    if (!q) throw new DocumentError("Ce devis n'est pas signé ou est déjà facturé.");
    if (input.deposit.amountCents > q.leftCents) throw new DocumentError(`L'acompte dépasse ce qui reste à facturer sur le devis ${q.number}.`);
  }

  let depositId: string | null = null;
  let depositNumber: string | null = null;
  if (input.deposit) {
    depositId = (await createDepositForAmount(ctx, input.deposit.quoteId, input.deposit.amountCents)).id;
    try {
      depositNumber = (await finalizeDocument(ctx, depositId)).number;
    } catch (err) {
      if (err instanceof DocumentError) {
        throw new DocumentError(`La facture d'acompte est prête en brouillon mais n'a pas pu être émise : ${[err.message, ...err.details].join(" ")}`, err.details, depositId);
      }
      throw err;
    }
    await addPayment(ctx, { documentId: depositId, paidOn: input.paidOn, amount: input.deposit.amountCents, method: input.method, reference: input.reference });
  }
  for (const a of input.allocations) {
    await addPayment(ctx, { documentId: a.documentId, paidOn: input.paidOn, amount: a.amountCents, method: input.method, reference: input.reference });
  }
  return { paidDocumentIds: input.allocations.map((a) => a.documentId), depositId, depositNumber };
}

export async function addCashEntry(ctx: Ctx, input: CashEntryInput): Promise<{ id: string }> {
  assertCan(ctx, "tresorerie.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [row] = await tx
      .insert(cashEntries)
      .values({ orgId: ctx.orgId, createdBy: ctx.userId, ...input })
      .returning({ id: cashEntries.id });
    return row;
  });
}

export async function cancelCashEntry(ctx: Ctx, id: string, reason: string): Promise<void> {
  assertCan(ctx, "tresorerie.gerer");
  const why = reason.trim().slice(0, 300);
  if (!why) throw new DocumentError("Indiquez le motif de l'annulation.");
  await withTenant(ctx.orgId, async (tx) => {
    const updated = await tx
      .update(cashEntries)
      .set({ cancelledAt: new Date(), cancelledBy: ctx.userId, cancelReason: why })
      .where(and(eq(cashEntries.id, id), isNull(cashEntries.cancelledAt)))
      .returning({ id: cashEntries.id });
    if (updated.length === 0) throw new NotFoundError("Entrée introuvable ou déjà annulée");
  });
}

export type Movement = {
  key: string;
  on: string;
  label: string;
  detail: string | null;
  amountCents: number;
  href: string | null;
  cancelled: boolean;
  missingReceipt?: boolean;
  entryId?: string;
};

/** Derniers mouvements réels : règlements clients, entrées hors vente, dépenses payées. */
export async function recentMovements(ctx: Ctx, limit = 25): Promise<Movement[]> {
  assertCan(ctx, "tresorerie.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = (await tx.execute(sql`
      (select 'p:' || p.id as key, p.paid_on::text as on, c.display_name as label, d.number as detail, p.amount_cents as amount,
              '/documents/' || d.id as href, p.cancelled_at is not null as cancelled, false as missing, null::text as entry_id, p.created_at as created
       from document_payments p join documents d on d.id = p.document_id join clients c on c.id = d.client_id
       where p.deleted_at is null)
      union all
      (select 'e:' || e.id, e.received_on::text, e.label, e.category, e.amount_cents, null, e.cancelled_at is not null, false, e.id::text, e.created_at
       from cash_entries e where e.deleted_at is null)
      union all
      (select 'a:' || i.id, i.paid_on::text, s.name, nullif(i.supplier_number, ''), -i.total_ttc_cents, '/factures-achat/' || i.id, false,
              not exists (select 1 from purchase_invoice_files f where f.invoice_id = i.id) and i.receipt_kind <> 'aucun', null, i.created_at
       from purchase_invoices i join suppliers s on s.id = i.supplier_id
       where i.deleted_at is null and i.paid_on is not null)
      order by 2 desc, 10 desc
      limit ${limit}`)) as unknown as {
      rows: { key: string; on: string; label: string; detail: string | null; amount: number; href: string | null; cancelled: boolean; missing: boolean; entry_id: string | null }[];
    };
    return rows.rows.map((r) => ({
      key: r.key,
      on: r.on,
      label: r.label,
      detail: r.detail,
      amountCents: Number(r.amount),
      href: r.href,
      cancelled: r.cancelled,
      missingReceipt: r.missing,
      entryId: r.entry_id ?? undefined,
    }));
  });
}

/** Clients proposés pour un encaissement : ceux qui ont une facture à régler ou un devis signé. */
export async function clientsToCollect(ctx: Ctx): Promise<{ id: string; name: string; dueCents: number }[]> {
  assertCan(ctx, "factures.emettre");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = await tx
      .select({
        id: clients.id,
        name: clients.displayName,
        due: sql<number>`coalesce(sum(greatest(${documents.totalTtcCents} - ${documents.creditedCents} - ${documents.deductionCents} - ${documents.paidCents}, 0)) filter (where ${documents.type} in ('facture', 'acompte')), 0)::int`,
      })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(
        and(
          isNull(documents.deletedAt),
          sql`((${documents.type} in ('facture', 'acompte') and ${documents.status} = 'finalise' and ${documents.totalTtcCents} - ${documents.creditedCents} - ${documents.deductionCents} - ${documents.paidCents} > 0)
               or (${documents.type} = 'devis' and ${documents.status} = 'accepte' and not ${documents.importedInvoiced}))`,
        ),
      )
      .groupBy(clients.id, clients.displayName)
      .orderBy(desc(sql`3`), clients.displayName)
      .limit(300);
    return rows.map((r) => ({ id: r.id, name: r.name, dueCents: Number(r.due) }));
  });
}
