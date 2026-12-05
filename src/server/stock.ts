/**
 * Lot E — Stock, numéros de série et ventes par produit.
 *
 * Le stock d'un article est la somme de ses mouvements (réception, sortie chantier, ajustement,
 * inventaire) : rien n'est écrasé, tout est traçable. Un numéro de série suit l'appareil de
 * la réception fournisseur jusqu'au client et au lieu où il est posé.
 */
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import {
  catalogItems,
  clients,
  documentLines,
  documents,
  organizations,
  purchaseOrders,
  serialNumbers,
  sites,
  stockMovements,
  suppliers,
} from "@/db/schema";
import { assertCan, can } from "@/lib/permissions";
import { escapeLike, normalizeSearch } from "@/lib/text";
import type { StockAdjustInput, StockIssueInput } from "@/lib/validation";
import { localDate } from "@/lib/dates";
import { NotFoundError, type Ctx } from "./clients";
import { createEquipmentsFromSerials } from "./equipments";

export class StockError extends Error {}

export function normalizeSerial(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, "");
}

/** Quantités en stock (×1000) des articles demandés. */
export async function stockLevels(tx: Tx, itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await tx
    .select({ itemId: stockMovements.itemId, qty: sql<number>`coalesce(sum(${stockMovements.quantityX1000}), 0)::int` })
    .from(stockMovements)
    .where(and(inArray(stockMovements.itemId, itemIds), isNull(stockMovements.deletedAt)))
    .groupBy(stockMovements.itemId);
  return new Map(rows.map((r) => [r.itemId, r.qty]));
}

// ─── Vue d'ensemble ───────────────────────────────────────────────────────

export type StockRow = {
  id: string;
  name: string;
  reference: string | null;
  brand: string | null;
  unit: string;
  trackSerial: boolean;
  quantityX1000: number;
  minStockX1000: number | null;
  purchasePriceCents: number | null;
  valueCents: number | null;
  serialsInStock: number;
  alert: boolean;
};

export async function stockOverview(ctx: Ctx, opts: { q?: string } = {}): Promise<StockRow[]> {
  assertCan(ctx, "stock.gerer");
  const showCost = can(ctx, "prix.achat");
  return withTenant(ctx.orgId, async (tx) => {
    const conditions = [isNull(catalogItems.deletedAt), or(eq(catalogItems.trackStock, true), eq(catalogItems.trackSerial, true))!];
    for (const t of normalizeSearch(opts.q).split(" ").filter(Boolean).slice(0, 5)) conditions.push(sql`${catalogItems.searchText} like ${`%${escapeLike(t)}%`}`);
    const items = await tx
      .select({
        id: catalogItems.id,
        name: catalogItems.name,
        reference: catalogItems.reference,
        brand: catalogItems.brand,
        unit: catalogItems.unit,
        trackSerial: catalogItems.trackSerial,
        minStockX1000: catalogItems.minStockX1000,
        purchasePriceCents: catalogItems.purchasePriceCents,
        serialsInStock: sql<number>`(select count(*)::int from ${serialNumbers} s where s.item_id = "catalog_items"."id" and s.status = 'en_stock' and s.deleted_at is null)`,
      })
      .from(catalogItems)
      .where(and(...conditions))
      .orderBy(asc(sql`lower(${catalogItems.name})`));
    const levels = await stockLevels(tx, items.map((i) => i.id));
    return items.map((i) => {
      const qty = levels.get(i.id) ?? 0;
      return {
        ...i,
        quantityX1000: qty,
        purchasePriceCents: showCost ? i.purchasePriceCents : null,
        valueCents: showCost && i.purchasePriceCents != null ? Math.round((Math.max(qty, 0) * i.purchasePriceCents) / 1000) : null,
        alert: qty < 0 || (i.minStockX1000 != null && qty <= i.minStockX1000),
      };
    });
  });
}

export async function recentMovements(ctx: Ctx, opts: { itemId?: string; limit?: number } = {}) {
  assertCan(ctx, "stock.gerer");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: stockMovements.id,
        at: stockMovements.createdAt,
        itemId: stockMovements.itemId,
        itemName: catalogItems.name,
        unit: catalogItems.unit,
        quantityX1000: stockMovements.quantityX1000,
        kind: stockMovements.kind,
        note: stockMovements.note,
        orderId: stockMovements.purchaseOrderId,
        orderNumber: purchaseOrders.number,
        documentId: stockMovements.documentId,
        documentNumber: documents.number,
        serial: serialNumbers.serial,
      })
      .from(stockMovements)
      .innerJoin(catalogItems, eq(catalogItems.id, stockMovements.itemId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, stockMovements.purchaseOrderId))
      .leftJoin(documents, eq(documents.id, stockMovements.documentId))
      .leftJoin(serialNumbers, eq(serialNumbers.id, stockMovements.serialId))
      .where(and(isNull(stockMovements.deletedAt), opts.itemId ? eq(stockMovements.itemId, opts.itemId) : undefined))
      .orderBy(desc(stockMovements.createdAt))
      .limit(opts.limit ?? 50),
  );
}

// ─── Ajustements ──────────────────────────────────────────────────────────

/** Entrée, sortie ou inventaire manuel d'un article suivi en quantité. */
export async function adjustStock(ctx: Ctx, input: StockAdjustInput): Promise<{ quantityX1000: number }> {
  assertCan(ctx, "stock.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [item] = await tx
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.id, input.itemId), isNull(catalogItems.deletedAt)));
    if (!item) throw new NotFoundError("Article introuvable");
    if (item.trackSerial) throw new StockError("Cet article est suivi par numéro de série : ajoutez ou retirez les numéros un par un.");
    const current = (await stockLevels(tx, [item.id])).get(item.id) ?? 0;
    const delta =
      input.mode === "ajout" ? input.quantity : input.mode === "retrait" ? -input.quantity : input.quantity - current;
    if (delta !== 0) {
      await tx.insert(stockMovements).values({
        orgId: ctx.orgId,
        itemId: item.id,
        quantityX1000: delta,
        kind: input.mode === "inventaire" ? "inventaire" : "ajustement",
        unitCostCents: item.purchasePriceCents,
        note: input.note,
        createdBy: ctx.userId,
      });
    }
    if (!item.trackStock) await tx.update(catalogItems).set({ trackStock: true }).where(eq(catalogItems.id, item.id));
    return { quantityX1000: current + delta };
  });
}

/** Ajoute en stock des appareils par numéro de série (hors commande : stock de départ, retour…). */
export async function addSerials(ctx: Ctx, itemId: string, serials: string[], note: string | null): Promise<number> {
  assertCan(ctx, "stock.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [item] = await tx.select().from(catalogItems).where(and(eq(catalogItems.id, itemId), isNull(catalogItems.deletedAt)));
    if (!item) throw new NotFoundError("Article introuvable");
    if (!item.trackSerial) throw new StockError("Cet article n'est pas suivi par numéro de série.");
    const list = uniqueSerials(serials);
    await insertSerials(tx, ctx, { itemId, serials: list, supplierId: item.supplierId, orderId: null, unitCostCents: item.purchasePriceCents, kind: "ajustement", note });
    return list.length;
  });
}

export function uniqueSerials(serials: string[]): string[] {
  const list = serials.map(normalizeSerial).filter(Boolean);
  const dup = list.find((s, i) => list.indexOf(s) !== i);
  if (dup) throw new StockError(`Le numéro de série ${dup} est saisi deux fois.`);
  return list;
}

/** Crée les numéros de série en stock et leurs mouvements d'entrée (refuse les doublons). */
export async function insertSerials(
  tx: Tx,
  ctx: Ctx,
  p: { itemId: string; serials: string[]; supplierId: string | null; orderId: string | null; unitCostCents: number | null; kind: "reception" | "ajustement"; note: string | null },
) {
  if (p.serials.length === 0) return;
  const existing = await tx
    .select({ serial: serialNumbers.serial })
    .from(serialNumbers)
    .where(and(eq(serialNumbers.itemId, p.itemId), inArray(serialNumbers.serial, p.serials)));
  if (existing.length) throw new StockError(`Numéro de série déjà enregistré : ${existing.map((e) => e.serial).join(", ")}`);
  const rows = await tx
    .insert(serialNumbers)
    .values(p.serials.map((serial) => ({ orgId: ctx.orgId, itemId: p.itemId, serial, supplierId: p.supplierId, purchaseOrderId: p.orderId, createdBy: ctx.userId })))
    .returning({ id: serialNumbers.id });
  await tx.insert(stockMovements).values(
    rows.map((r) => ({
      orgId: ctx.orgId,
      itemId: p.itemId,
      quantityX1000: 1000,
      kind: p.kind,
      unitCostCents: p.unitCostCents,
      purchaseOrderId: p.orderId,
      serialId: r.id,
      note: p.note,
      createdBy: ctx.userId,
    })),
  );
}

/** Appareil défectueux, volé, renvoyé… : sort du stock. */
export async function retireSerial(ctx: Ctx, serialId: string, note: string | null): Promise<void> {
  assertCan(ctx, "stock.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [s] = await tx.select().from(serialNumbers).where(eq(serialNumbers.id, serialId)).for("update");
    if (!s) throw new NotFoundError("Numéro de série introuvable");
    if (s.status === "hors_service") return;
    if (s.status === "en_stock") {
      await tx.insert(stockMovements).values({ orgId: ctx.orgId, itemId: s.itemId, quantityX1000: -1000, kind: "ajustement", serialId: s.id, note: note ?? "Hors service", createdBy: ctx.userId });
    }
    await tx.update(serialNumbers).set({ status: "hors_service", notes: note ?? s.notes }).where(eq(serialNumbers.id, s.id));
  });
}

export async function searchSerials(ctx: Ctx, q: string, opts: { itemId?: string; status?: "en_stock" | "installe" | "hors_service" } = {}) {
  assertCan(ctx, "stock.gerer");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: serialNumbers.id,
        serial: serialNumbers.serial,
        status: serialNumbers.status,
        receivedAt: serialNumbers.receivedAt,
        installedAt: serialNumbers.installedAt,
        itemId: serialNumbers.itemId,
        itemName: catalogItems.name,
        supplierName: suppliers.name,
        orderId: serialNumbers.purchaseOrderId,
        orderNumber: purchaseOrders.number,
        documentId: serialNumbers.documentId,
        documentNumber: documents.number,
        clientId: serialNumbers.clientId,
        clientName: clients.displayName,
        siteId: serialNumbers.siteId,
        siteLabel: sites.label,
        siteCity: sites.city,
      })
      .from(serialNumbers)
      .innerJoin(catalogItems, eq(catalogItems.id, serialNumbers.itemId))
      .leftJoin(suppliers, eq(suppliers.id, serialNumbers.supplierId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, serialNumbers.purchaseOrderId))
      .leftJoin(documents, eq(documents.id, serialNumbers.documentId))
      .leftJoin(clients, eq(clients.id, serialNumbers.clientId))
      .leftJoin(sites, eq(sites.id, serialNumbers.siteId))
      .where(
        and(
          isNull(serialNumbers.deletedAt),
          q ? sql`${serialNumbers.serial} like ${`%${escapeLike(normalizeSerial(q))}%`}` : undefined,
          opts.itemId ? eq(serialNumbers.itemId, opts.itemId) : undefined,
          opts.status ? eq(serialNumbers.status, opts.status) : undefined,
        ),
      )
      .orderBy(desc(serialNumbers.receivedAt))
      .limit(200),
  );
}

// ─── Sortie de stock pour un chantier ─────────────────────────────────────

export type IssuePreviewLine = {
  itemId: string;
  name: string;
  unit: string;
  trackSerial: boolean;
  neededX1000: number;
  inStockX1000: number;
  serials: { id: string; serial: string }[];
};

/** Matériel suivi en stock présent sur un devis ou une facture, avec le stock disponible. */
export async function stockIssuePreview(ctx: Ctx, documentId: string): Promise<{ lines: IssuePreviewLine[]; issuedAt: Date | null }> {
  assertCan(ctx, "stock.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, documentId), isNull(documents.deletedAt)));
    if (!doc) throw new NotFoundError("Document introuvable");
    const rows = await tx
      .select({ itemId: documentLines.itemId, qty: documentLines.quantityX1000, name: catalogItems.name, unit: catalogItems.unit, trackSerial: catalogItems.trackSerial, trackStock: catalogItems.trackStock })
      .from(documentLines)
      .innerJoin(catalogItems, eq(catalogItems.id, documentLines.itemId))
      .where(and(eq(documentLines.documentId, documentId), eq(documentLines.kind, "article")));
    const byItem = new Map<string, IssuePreviewLine>();
    for (const r of rows) {
      if (!r.itemId || (!r.trackStock && !r.trackSerial)) continue;
      const e = byItem.get(r.itemId) ?? { itemId: r.itemId, name: r.name, unit: r.unit, trackSerial: r.trackSerial, neededX1000: 0, inStockX1000: 0, serials: [] };
      e.neededX1000 += r.qty;
      byItem.set(r.itemId, e);
    }
    const ids = [...byItem.keys()];
    const levels = await stockLevels(tx, ids);
    const serials = ids.length
      ? await tx
          .select({ id: serialNumbers.id, serial: serialNumbers.serial, itemId: serialNumbers.itemId })
          .from(serialNumbers)
          .where(and(inArray(serialNumbers.itemId, ids), eq(serialNumbers.status, "en_stock"), isNull(serialNumbers.deletedAt)))
          .orderBy(asc(serialNumbers.receivedAt))
      : [];
    for (const e of byItem.values()) {
      e.inStockX1000 = levels.get(e.itemId) ?? 0;
      e.serials = serials.filter((s) => s.itemId === e.itemId).map(({ id, serial }) => ({ id, serial }));
    }
    return { lines: [...byItem.values()], issuedAt: doc.stockIssuedAt };
  });
}

/**
 * Sort du stock le matériel d'un chantier. Les appareils choisis par n° de série passent « posés »
 * chez le client (et au lieu d'intervention), prêts pour le parc d'équipements.
 */
export async function issueStockForDocument(ctx: Ctx, input: StockIssueInput): Promise<void> {
  assertCan(ctx, "stock.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, input.documentId), isNull(documents.deletedAt))).for("update");
    if (!doc) throw new NotFoundError("Document introuvable");
    if (doc.status === "brouillon") throw new StockError("Validez le devis ou la facture avant de sortir le matériel.");
    if (doc.stockIssuedAt) throw new StockError("Le matériel de ce chantier est déjà sorti du stock.");
    const now = new Date();
    let count = 0;
    for (const l of input.lines) {
      const [item] = await tx.select().from(catalogItems).where(eq(catalogItems.id, l.itemId));
      if (!item) throw new NotFoundError("Article introuvable");
      if (item.trackSerial) {
        if (l.serialIds.length === 0) continue;
        const chosen = await tx
          .select()
          .from(serialNumbers)
          .where(and(inArray(serialNumbers.id, l.serialIds), eq(serialNumbers.itemId, item.id)))
          .for("update");
        if (chosen.length !== l.serialIds.length || chosen.some((s) => s.status !== "en_stock")) {
          throw new StockError(`Un des numéros de série de « ${item.name} » n'est plus en stock.`);
        }
        await tx
          .update(serialNumbers)
          .set({ status: "installe", documentId: doc.id, clientId: doc.clientId, siteId: doc.siteId, installedAt: now })
          .where(inArray(serialNumbers.id, l.serialIds));
        await tx.insert(stockMovements).values(
          chosen.map((s) => ({ orgId: ctx.orgId, itemId: item.id, quantityX1000: -1000, kind: "sortie" as const, unitCostCents: item.purchasePriceCents, documentId: doc.id, serialId: s.id, createdBy: ctx.userId })),
        );
        // Chaque appareil posé entre dans le parc du client (lot F)
        const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
        await createEquipmentsFromSerials(tx, ctx.orgId, ctx.userId, l.serialIds, {
          clientId: doc.clientId,
          siteId: doc.siteId,
          installedOn: localDate(org?.tz ?? "Europe/Paris", now),
        });
        count += chosen.length;
      } else if (l.quantityX1000 > 0) {
        await tx.insert(stockMovements).values({
          orgId: ctx.orgId,
          itemId: item.id,
          quantityX1000: -l.quantityX1000,
          kind: "sortie",
          unitCostCents: item.purchasePriceCents,
          documentId: doc.id,
          createdBy: ctx.userId,
        });
        count++;
      }
    }
    if (count === 0) throw new StockError("Rien à sortir : indiquez au moins une quantité ou un numéro de série.");
    await tx.update(documents).set({ stockIssuedAt: now }).where(eq(documents.id, doc.id));
  });
}

// ─── Ventes par produit ───────────────────────────────────────────────────

/**
 * Ventes d'un article : factures émises moins avoirs, sur 12 mois glissants, mois par mois,
 * et nombre de devis qui le contiennent (dont acceptés).
 */
export async function itemSales(ctx: Ctx, itemId: string) {
  assertCan(ctx, "factures.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = (await tx.execute(sql`
      select to_char(date_trunc('month', d.issue_date), 'YYYY-MM') as month,
             sum(case when d.type = 'avoir' then -l.quantity_x1000 else l.quantity_x1000 end)::bigint as qty,
             sum(case when d.type = 'avoir' then -l.total_ht_cents else l.total_ht_cents end)::bigint as ht,
             sum(case when d.type = 'avoir' then -coalesce(l.unit_cost_cents, 0) * l.quantity_x1000 / 1000 else coalesce(l.unit_cost_cents, 0) * l.quantity_x1000 / 1000 end)::bigint as cost
      from document_lines l join documents d on d.id = l.document_id
      where l.item_id = ${itemId} and l.kind = 'article' and d.type in ('facture', 'avoir')
        and d.status <> 'brouillon' and d.deleted_at is null
        and d.issue_date >= (current_date - interval '12 months')
      group by 1 order by 1`)) as unknown as { rows: { month: string; qty: string; ht: string; cost: string }[] };
    const months = rows.rows.map((r) => ({ month: r.month, quantityX1000: Number(r.qty), htCents: Number(r.ht), costCents: Number(r.cost) }));
    const quotes = (await tx.execute(sql`
      select count(distinct d.id)::int as total, count(distinct d.id) filter (where d.status = 'accepte')::int as accepted
      from document_lines l join documents d on d.id = l.document_id
      where l.item_id = ${itemId} and d.type = 'devis' and d.status <> 'brouillon' and d.deleted_at is null`)) as unknown as {
      rows: { total: number; accepted: number }[];
    };
    const totals = months.reduce((a, m) => ({ quantityX1000: a.quantityX1000 + m.quantityX1000, htCents: a.htCents + m.htCents, costCents: a.costCents + m.costCents }), {
      quantityX1000: 0,
      htCents: 0,
      costCents: 0,
    });
    return {
      months,
      totals: { ...totals, costCents: can(ctx, "prix.achat") ? totals.costCents : null },
      quotes: quotes.rows[0] ?? { total: 0, accepted: 0 },
    };
  });
}

/** Classement des articles vendus sur une période (factures émises moins avoirs). */
export async function topSales(ctx: Ctx, from: string, to: string) {
  assertCan(ctx, "factures.voir");
  const showCost = can(ctx, "prix.achat");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = (await tx.execute(sql`
      select l.item_id as "itemId", i.name, i.unit, i.kind,
             sum(case when d.type = 'avoir' then -l.quantity_x1000 else l.quantity_x1000 end)::bigint as qty,
             sum(case when d.type = 'avoir' then -l.total_ht_cents else l.total_ht_cents end)::bigint as ht,
             sum(case when d.type = 'avoir' then -coalesce(l.unit_cost_cents, 0) * l.quantity_x1000 / 1000 else coalesce(l.unit_cost_cents, 0) * l.quantity_x1000 / 1000 end)::bigint as cost,
             count(distinct d.id) filter (where d.type = 'facture')::int as invoices
      from document_lines l
      join documents d on d.id = l.document_id
      join catalog_items i on i.id = l.item_id
      where l.kind = 'article' and d.type in ('facture', 'avoir') and d.status <> 'brouillon' and d.deleted_at is null
        and d.issue_date between ${from} and ${to}
      group by 1, 2, 3, 4
      having sum(case when d.type = 'avoir' then -l.total_ht_cents else l.total_ht_cents end) <> 0
      order by ht desc
      limit 100`)) as unknown as { rows: { itemId: string; name: string; unit: string; kind: string; qty: string; ht: string; cost: string; invoices: number }[] };
    return rows.rows.map((r) => ({
      itemId: r.itemId,
      name: r.name,
      unit: r.unit,
      kind: r.kind,
      quantityX1000: Number(r.qty),
      htCents: Number(r.ht),
      marginCents: showCost ? Number(r.ht) - Number(r.cost) : null,
      invoices: r.invoices,
    }));
  });
}

/** Stock d'un article : quantité, appareils au dépôt et derniers mouvements. */
export async function itemStock(ctx: Ctx, itemId: string) {
  assertCan(ctx, "stock.gerer");
  const [level, serials, movements] = await Promise.all([
    withTenant(ctx.orgId, async (tx) => (await stockLevels(tx, [itemId])).get(itemId) ?? 0),
    searchSerials(ctx, "", { itemId }),
    recentMovements(ctx, { itemId, limit: 10 }),
  ]);
  return { quantityX1000: level, serials, movements };
}
