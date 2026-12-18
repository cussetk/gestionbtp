/**
 * Lot E — Bons de commande fournisseurs et factures d'achat.
 *
 * Commande « en un clic » depuis un devis : les produits du devis sont regroupés par fournisseur
 * (un bon de commande par fournisseur), au prix d'achat du catalogue, en ne commandant si on le
 * souhaite que ce qui manque en stock. Les bons restent des brouillons à relire avant envoi.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb, withTenant, type Tx } from "@/db";
import {
  catalogItems,
  companyLogos,
  documentLines,
  documents,
  purchaseInvoiceFiles,
  assets,
  purchaseInvoices,
  purchaseOrderLines,
  purchaseOrders,
  sites,
  stockMovements,
  suppliers,
  type PurchaseOrder,
} from "@/db/schema";
import { assertCan, can } from "@/lib/permissions";
import { addDays, formatIsoDate, localDate } from "@/lib/dates";
import { unitShort } from "@/lib/catalog";
import { companyAddress, identityLine } from "@/lib/legal-mentions";
import { formatPhone } from "@/lib/text";
import type { PurchaseInvoiceInput, PurchaseOrderDraftInput, ReceiptInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { allocateNumber, loadBundle } from "./settings";
import { insertSerials, stockLevels, StockError, uniqueSerials } from "./stock";
import { markCashItemDone } from "./treasury";
import { memberNames, teamOptions } from "./members";
import { renderDocumentPdf, type DocData } from "./pdf/document";
import { stampIfDemo } from "./pdf/demo-stamp";

export class PurchaseError extends Error {}

const lineTotal = (qtyX1000: number, unitCostCents: number) => Math.round((qtyX1000 * unitCostCents) / 1000);

// ─── Lecture ──────────────────────────────────────────────────────────────

export async function listOrders(ctx: Ctx, opts: { supplierId?: string; sourceDocumentId?: string } = {}) {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: purchaseOrders.id,
        number: purchaseOrders.number,
        status: purchaseOrders.status,
        orderDate: purchaseOrders.orderDate,
        expectedDate: purchaseOrders.expectedDate,
        totalHtCents: purchaseOrders.totalHtCents,
        createdAt: purchaseOrders.createdAt,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.name,
        sourceDocumentId: purchaseOrders.sourceDocumentId,
        sourceNumber: documents.number,
        lineCount: sql<number>`(select count(*)::int from ${purchaseOrderLines} l where l.order_id = "purchase_orders"."id")`,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .leftJoin(documents, eq(documents.id, purchaseOrders.sourceDocumentId))
      .where(
        and(
          isNull(purchaseOrders.deletedAt),
          opts.supplierId ? eq(purchaseOrders.supplierId, opts.supplierId) : undefined,
          opts.sourceDocumentId ? eq(purchaseOrders.sourceDocumentId, opts.sourceDocumentId) : undefined,
        ),
      )
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(500),
  );
}

async function loadOrder(tx: Tx, id: string) {
  const [order] = await tx
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.id, id), isNull(purchaseOrders.deletedAt)));
  if (!order) throw new NotFoundError("Bon de commande introuvable");
  const lines = await tx
    .select({
      line: purchaseOrderLines,
      trackStock: catalogItems.trackStock,
      trackSerial: catalogItems.trackSerial,
    })
    .from(purchaseOrderLines)
    .leftJoin(catalogItems, eq(catalogItems.id, purchaseOrderLines.itemId))
    .where(eq(purchaseOrderLines.orderId, id))
    .orderBy(asc(purchaseOrderLines.position));
  const [supplier] = await tx.select().from(suppliers).where(eq(suppliers.id, order.supplierId));
  const [source] = order.sourceDocumentId
    ? await tx.select({ id: documents.id, number: documents.number, type: documents.type }).from(documents).where(eq(documents.id, order.sourceDocumentId))
    : [];
  const invoices = await tx
    .select({ id: purchaseInvoices.id, supplierNumber: purchaseInvoices.supplierNumber, totalTtcCents: purchaseInvoices.totalTtcCents, invoiceDate: purchaseInvoices.invoiceDate })
    .from(purchaseInvoices)
    .where(and(eq(purchaseInvoices.purchaseOrderId, id), isNull(purchaseInvoices.deletedAt)));
  return {
    order,
    lines: lines.map((l) => ({ ...l.line, trackStock: !!l.trackStock, trackSerial: !!l.trackSerial })),
    supplier,
    source: source ?? null,
    invoices,
  };
}

export type OrderDetail = Awaited<ReturnType<typeof loadOrder>>;

export async function getOrder(ctx: Ctx, id: string): Promise<OrderDetail> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, (tx) => loadOrder(tx, id));
}

/** Articles proposés dans un bon de commande : ceux du fournisseur d'abord, au prix d'achat. */
export async function supplierCatalog(ctx: Ctx, supplierId: string | null, q: string) {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: catalogItems.id,
        name: catalogItems.name,
        supplierRef: catalogItems.supplierRef,
        reference: catalogItems.reference,
        unit: catalogItems.unit,
        purchasePriceCents: catalogItems.purchasePriceCents,
        supplierId: catalogItems.supplierId,
      })
      .from(catalogItems)
      .where(
        and(
          isNull(catalogItems.deletedAt),
          eq(catalogItems.kind, "produit"),
          q ? sql`${catalogItems.searchText} like ${`%${q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}%`}` : undefined,
        ),
      )
      .orderBy(sql`(${catalogItems.supplierId} = ${supplierId ?? "00000000-0000-0000-0000-000000000000"}) desc nulls last`, asc(sql`lower(${catalogItems.name})`))
      .limit(30),
  );
}

// ─── Brouillons ───────────────────────────────────────────────────────────

async function companyDeliveryAddress(tx: Tx, orgId: string) {
  const bundle = await loadBundle(tx, orgId);
  return [bundle.org.name, companyAddress(bundle.org)].filter(Boolean).join("\n");
}

/** Adresse de livraison par défaut : le dépôt (siège) de l'entreprise. */
export async function defaultDeliveryAddress(ctx: Ctx): Promise<string> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, (tx) => companyDeliveryAddress(tx, ctx.orgId));
}

export async function saveOrderDraft(ctx: Ctx, input: PurchaseOrderDraftInput): Promise<{ id: string }> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [existing] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, input.id)).for("update");
    if (existing && (existing.deletedAt || existing.status !== "brouillon")) throw new PurchaseError("Ce bon de commande est envoyé : il ne peut plus être modifié.");
    const [supplier] = await tx.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.id, input.supplierId), isNull(suppliers.deletedAt)));
    if (!supplier) throw new NotFoundError("Fournisseur introuvable");
    const itemIds = input.lines.map((l) => l.itemId).filter((v): v is string => !!v);
    if (itemIds.length) {
      const found = await tx.select({ id: catalogItems.id }).from(catalogItems).where(inArray(catalogItems.id, itemIds));
      if (found.length !== new Set(itemIds).size) throw new NotFoundError("Article introuvable");
    }
    const total = input.lines.reduce((s, l) => s + lineTotal(l.quantityX1000, l.unitCostCents), 0);
    const values = {
      supplierId: input.supplierId,
      expectedDate: input.expectedDate,
      deliveryAddress: input.deliveryAddress,
      notes: input.notes,
      internalNotes: input.internalNotes,
      totalHtCents: total,
    };
    if (existing) await tx.update(purchaseOrders).set(values).where(eq(purchaseOrders.id, input.id));
    else await tx.insert(purchaseOrders).values({ id: input.id, orgId: ctx.orgId, createdBy: ctx.userId, ...values });
    await tx.delete(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, input.id));
    if (input.lines.length) {
      await tx.insert(purchaseOrderLines).values(
        input.lines.map((l, position) => ({
          orgId: ctx.orgId,
          orderId: input.id,
          position,
          ...l,
          totalHtCents: lineTotal(l.quantityX1000, l.unitCostCents),
        })),
      );
    }
    return { id: input.id };
  });
}

export async function deleteOrderDraft(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "achats.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const deleted = await tx
      .delete(purchaseOrders)
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, "brouillon")))
      .returning({ id: purchaseOrders.id });
    if (deleted.length === 0) throw new PurchaseError("Seul un brouillon peut être supprimé : annulez plutôt la commande.");
  });
}

/**
 * Commande en un clic depuis un devis (ou une facture) : un brouillon par fournisseur.
 * `onlyMissing` : pour les articles suivis en stock, ne commande que ce qui manque.
 */
export async function createOrdersFromDocument(
  ctx: Ctx,
  documentId: string,
  opts: { onlyMissing: boolean },
): Promise<{ created: { id: string; supplierName: string; lineCount: number }[]; withoutSupplier: string[]; fromStock: string[] }> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, documentId), isNull(documents.deletedAt)));
    if (!doc) throw new NotFoundError("Document introuvable");
    if (doc.status === "brouillon" || doc.status === "refuse" || doc.status === "annule") throw new PurchaseError("Commandez le matériel d'un devis validé ou accepté.");
    const [existing] = await tx
      .select({ id: purchaseOrders.id })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.sourceDocumentId, documentId), ne(purchaseOrders.status, "annule"), isNull(purchaseOrders.deletedAt)));
    if (existing) throw new PurchaseError("Des bons de commande existent déjà pour ce document.");

    const rows = await tx
      .select({ line: documentLines, item: catalogItems, supplierName: suppliers.name })
      .from(documentLines)
      .innerJoin(catalogItems, eq(catalogItems.id, documentLines.itemId))
      .leftJoin(suppliers, and(eq(suppliers.id, catalogItems.supplierId), isNull(suppliers.deletedAt)))
      .where(and(eq(documentLines.documentId, documentId), eq(documentLines.kind, "article"), eq(catalogItems.kind, "produit")))
      .orderBy(asc(documentLines.position));

    // Quantité par article (un article présent sur plusieurs lignes n'est commandé qu'une fois)
    const needs = new Map<string, { item: (typeof rows)[number]["item"]; supplierName: string | null; qty: number }>();
    for (const r of rows) {
      const e = needs.get(r.item.id) ?? { item: r.item, supplierName: r.supplierName, qty: 0 };
      e.qty += r.line.quantityX1000;
      needs.set(r.item.id, e);
    }
    const levels = await stockLevels(tx, [...needs.keys()]);
    const withoutSupplier: string[] = [];
    const fromStock: string[] = [];
    const bySupplier = new Map<string, { name: string; lines: { item: (typeof rows)[number]["item"]; qty: number }[] }>();
    for (const n of needs.values()) {
      let qty = n.qty;
      if (opts.onlyMissing && (n.item.trackStock || n.item.trackSerial)) {
        const available = Math.max(0, levels.get(n.item.id) ?? 0);
        qty = Math.max(0, qty - available);
        if (qty === 0) {
          fromStock.push(n.item.name);
          continue;
        }
      }
      if (!n.item.supplierId || !n.supplierName) {
        withoutSupplier.push(n.item.name);
        continue;
      }
      const g = bySupplier.get(n.item.supplierId) ?? { name: n.supplierName, lines: [] };
      g.lines.push({ item: n.item, qty });
      bySupplier.set(n.item.supplierId, g);
    }

    let delivery: string;
    if (doc.siteId) {
      const [site] = await tx.select().from(sites).where(eq(sites.id, doc.siteId));
      delivery = site ? [`Chantier : ${site.label}`, site.addressLine1, site.addressLine2, `${site.postalCode} ${site.city}`].filter(Boolean).join("\n") : await companyDeliveryAddress(tx, ctx.orgId);
    } else {
      delivery = await companyDeliveryAddress(tx, ctx.orgId);
    }

    const created: { id: string; supplierName: string; lineCount: number }[] = [];
    for (const [supplierId, g] of bySupplier) {
      const id = crypto.randomUUID();
      const lines = g.lines.map((l, position) => ({
        orgId: ctx.orgId,
        orderId: id,
        position,
        itemId: l.item.id,
        designation: l.item.name,
        supplierRef: l.item.supplierRef,
        quantityX1000: l.qty,
        unit: l.item.unit,
        unitCostCents: l.item.purchasePriceCents ?? 0,
        totalHtCents: lineTotal(l.qty, l.item.purchasePriceCents ?? 0),
      }));
      await tx.insert(purchaseOrders).values({
        id,
        orgId: ctx.orgId,
        supplierId,
        sourceDocumentId: doc.id,
        deliveryAddress: delivery,
        notes: doc.number ? `Pour notre chantier ${doc.number}` : null,
        totalHtCents: lines.reduce((s, l) => s + l.totalHtCents, 0),
        createdBy: ctx.userId,
      });
      await tx.insert(purchaseOrderLines).values(lines);
      created.push({ id, supplierName: g.name, lineCount: lines.length });
    }
    if (created.length === 0) {
      throw new PurchaseError(
        withoutSupplier.length
          ? `Aucun fournisseur n'est indiqué pour : ${withoutSupplier.join(", ")}. Renseignez-le sur la fiche article.`
          : fromStock.length
            ? "Tout le matériel est déjà en stock : rien à commander."
            : "Ce document ne contient aucun produit du catalogue à commander.",
      );
    }
    return { created, withoutSupplier, fromStock };
  });
}

// ─── Envoi, réception, annulation ─────────────────────────────────────────

export async function sendOrder(ctx: Ctx, id: string): Promise<{ number: string }> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [order] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, id), isNull(purchaseOrders.deletedAt))).for("update");
    if (!order) throw new NotFoundError("Bon de commande introuvable");
    if (order.status !== "brouillon") return { number: order.number! };
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(purchaseOrderLines).where(eq(purchaseOrderLines.orderId, id));
    if (n === 0) throw new PurchaseError("Ajoutez au moins une ligne à commander.");
    const bundle = await loadBundle(tx, ctx.orgId);
    const now = new Date();
    const number = await allocateNumber(tx, ctx.orgId, "commande", now, bundle.org.timezone);
    await tx
      .update(purchaseOrders)
      .set({ status: "envoye", number, orderDate: localDate(bundle.org.timezone, now), sentAt: now })
      .where(eq(purchaseOrders.id, id));
    return { number };
  });
}

export async function cancelOrder(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "achats.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [order] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for("update");
    if (!order) throw new NotFoundError("Bon de commande introuvable");
    if (order.status !== "envoye") throw new PurchaseError("Seule une commande envoyée et non reçue peut être annulée.");
    await tx.update(purchaseOrders).set({ status: "annule" }).where(eq(purchaseOrders.id, id));
  });
}

/**
 * Réception (totale ou partielle) : met à jour les quantités reçues, entre en stock les articles
 * suivis et enregistre les numéros de série saisis.
 */
export async function receiveOrder(ctx: Ctx, input: ReceiptInput): Promise<{ status: PurchaseOrder["status"] }> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [order] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, input.orderId), isNull(purchaseOrders.deletedAt))).for("update");
    if (!order) throw new NotFoundError("Bon de commande introuvable");
    if (order.status !== "envoye" && order.status !== "recu_partiel") throw new PurchaseError("Envoyez la commande avant de la réceptionner.");
    const lines = await tx
      .select({ line: purchaseOrderLines, item: catalogItems })
      .from(purchaseOrderLines)
      .leftJoin(catalogItems, eq(catalogItems.id, purchaseOrderLines.itemId))
      .where(eq(purchaseOrderLines.orderId, order.id));
    const byId = new Map(lines.map((l) => [l.line.id, l]));
    let any = false;
    for (const r of input.lines) {
      const l = byId.get(r.lineId);
      if (!l || r.quantityX1000 === 0) continue;
      const remaining = l.line.quantityX1000 - l.line.receivedX1000;
      if (r.quantityX1000 > remaining) throw new PurchaseError(`« ${l.line.designation} » : quantité reçue supérieure à la quantité restant à recevoir.`);
      const item = l.item;
      if (item?.trackSerial) {
        const serials = uniqueSerials(r.serials);
        if (r.quantityX1000 % 1000 !== 0 || serials.length !== r.quantityX1000 / 1000) {
          throw new PurchaseError(`« ${l.line.designation} » : saisissez un numéro de série par appareil reçu (${r.quantityX1000 / 1000} attendus, ${serials.length} saisis).`);
        }
        await insertSerials(tx, ctx, {
          itemId: item.id,
          serials,
          supplierId: order.supplierId,
          orderId: order.id,
          unitCostCents: l.line.unitCostCents,
          kind: "reception",
          note: null,
        });
      } else if (item?.trackStock) {
        await tx.insert(stockMovements).values({
          orgId: ctx.orgId,
          itemId: item.id,
          quantityX1000: r.quantityX1000,
          kind: "reception",
          unitCostCents: l.line.unitCostCents,
          purchaseOrderId: order.id,
          createdBy: ctx.userId,
        });
      }
      await tx
        .update(purchaseOrderLines)
        .set({ receivedX1000: l.line.receivedX1000 + r.quantityX1000 })
        .where(eq(purchaseOrderLines.id, l.line.id));
      l.line.receivedX1000 += r.quantityX1000;
      any = true;
    }
    if (!any) throw new PurchaseError("Indiquez au moins une quantité reçue.");
    const complete = lines.every((l) => l.line.receivedX1000 >= l.line.quantityX1000);
    const status = complete ? "recu" : "recu_partiel";
    await tx.update(purchaseOrders).set({ status }).where(eq(purchaseOrders.id, order.id));
    return { status };
  });
}

// ─── PDF et lien fournisseur ──────────────────────────────────────────────

const SHARE_DAYS = 60;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createOrderShareLink(ctx: Ctx, id: string): Promise<{ token: string }> {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [order] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, id), isNull(purchaseOrders.deletedAt)));
    if (!order) throw new NotFoundError("Bon de commande introuvable");
    if (order.status === "brouillon") throw new PurchaseError("Envoyez (numérotez) la commande avant de la partager.");
    const token = randomBytes(24).toString("base64url");
    await tx
      .update(purchaseOrders)
      .set({ shareTokenHash: hashToken(token), shareExpiresAt: new Date(Date.now() + SHARE_DAYS * 86_400_000) })
      .where(eq(purchaseOrders.id, id));
    return { token };
  });
}

async function renderOrderPdf(orgId: string, id: string): Promise<{ pdf: Buffer; filename: string }> {
  const data = await withTenant(orgId, async (tx) => {
    const { order, lines, supplier, source } = await loadOrder(tx, id);
    const bundle = await loadBundle(tx, orgId);
    const [logo] = await tx.select().from(companyLogos);
    const { org, settings: s } = bundle;
    const supplierLines = [
      supplier.contactName ? `À l'attention de ${supplier.contactName}` : null,
      supplier.addressLine1,
      supplier.addressLine2,
      [supplier.postalCode, supplier.city].filter(Boolean).join(" ") || null,
      supplier.email,
    ].filter(Boolean) as string[];
    const mentions = [
      supplier.customerAccount ? `Notre n° de compte client : ${supplier.customerAccount}.` : null,
      "Merci de rappeler le numéro de cette commande sur votre bon de livraison et votre facture.",
      order.expectedDate ? `Livraison souhaitée le ${formatIsoDate(order.expectedDate)}.` : null,
    ].filter(Boolean) as string[];
    const extraDates: DocData["extraDates"] = [];
    if (order.expectedDate) extraDates.push({ label: "Livraison souhaitée", value: formatIsoDate(order.expectedDate) });
    if (source?.number) extraDates.push({ label: "Notre référence", value: source.number });
    const delivery = order.deliveryAddress?.split("\n").filter(Boolean) ?? [];
    const doc: DocData = {
      kind: "commande",
      title: "Bon de commande",
      draft: order.status === "brouillon",
      vatApplicable: false,
      grandTotalLabel: "Total HT",
      partyLabel: "Fournisseur",
      siteLabel: "Adresse de livraison",
      number: order.number ?? "",
      issueDate: formatIsoDate(order.orderDate ?? localDate(org.timezone)),
      extraDates,
      company: {
        name: s.tradeName ?? org.name,
        addressLines: companyAddress(org) ? [companyAddress(org)] : [],
        contactLines: [org.phone ? `Tél. ${formatPhone(org.phone)}` : null, org.email].filter(Boolean) as string[],
        logo: logo ? { data: logo.data, format: logo.mime === "image/png" ? "png" : "jpg", width: logo.width, height: logo.height } : null,
      },
      client: { name: supplier.name, lines: supplierLines },
      site: delivery.length ? { label: delivery[0], lines: delivery.slice(1) } : null,
      subject: null,
      lines: lines.map((l) => ({
        description: l.designation,
        details: l.supplierRef ? `Réf. ${l.supplierRef}` : null,
        quantity: l.quantityX1000 / 1000,
        unit: unitShort(l.unit),
        unitPriceCents: l.unitCostCents,
        rateBp: 0,
      })),
      mentions,
      footer: [identityLine({ org, settings: s })],
      notes: order.notes,
      attestation: null,
      signature: false,
      bank: null,
      cgv: null,
      style: { primaryColor: s.primaryColor, accentColor: s.accentColor, template: s.template, logoPosition: s.logoPosition, font: s.font },
    };
    return { doc, number: order.number };
  });
  return { pdf: await stampIfDemo(orgId, await renderDocumentPdf(data.doc)), filename: `${data.number ?? "commande-brouillon"}.pdf` };
}

export async function orderPdf(ctx: Ctx, id: string) {
  assertCan(ctx, "achats.gerer");
  return renderOrderPdf(ctx.orgId, id);
}

export async function sharedOrderPdf(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ orgId: purchaseOrders.orgId, id: purchaseOrders.id, expires: purchaseOrders.shareExpiresAt })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.shareTokenHash, hashToken(token)), isNull(purchaseOrders.deletedAt)));
  if (!row || !row.expires || row.expires < new Date()) return null;
  return renderOrderPdf(row.orgId, row.id);
}

// ─── Factures d'achat ─────────────────────────────────────────────────────

/** Limite d'envoi (Vercel : 4,5 Mo par requête). Au-delà, la photo est réduite dans le navigateur. */
export const MAX_INVOICE_FILE = 4 * 1024 * 1024;

export async function listPurchaseInvoices(ctx: Ctx, opts: { supplierId?: string; documentId?: string } = {}) {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: purchaseInvoices.id,
        supplierNumber: purchaseInvoices.supplierNumber,
        invoiceDate: purchaseInvoices.invoiceDate,
        dueDate: purchaseInvoices.dueDate,
        totalHtCents: purchaseInvoices.totalHtCents,
        totalTtcCents: purchaseInvoices.totalTtcCents,
        category: purchaseInvoices.category,
        paidOn: purchaseInvoices.paidOn,
        supplierName: suppliers.name,
        documentId: purchaseInvoices.documentId,
        documentNumber: documents.number,
        hasFile: sql<boolean>`exists (select 1 from ${purchaseInvoiceFiles} f where f.invoice_id = "purchase_invoices"."id")`,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .leftJoin(documents, eq(documents.id, purchaseInvoices.documentId))
      .where(
        and(
          isNull(purchaseInvoices.deletedAt),
          opts.supplierId ? eq(purchaseInvoices.supplierId, opts.supplierId) : undefined,
          opts.documentId ? eq(purchaseInvoices.documentId, opts.documentId) : undefined,
        ),
      )
      .orderBy(desc(purchaseInvoices.invoiceDate), desc(purchaseInvoices.createdAt))
      .limit(500),
  );
}

export async function getPurchaseInvoice(ctx: Ctx, id: string) {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [row] = await tx
      .select({ invoice: purchaseInvoices, supplierName: suppliers.name, orderNumber: purchaseOrders.number, documentNumber: documents.number })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseInvoices.purchaseOrderId))
      .leftJoin(documents, eq(documents.id, purchaseInvoices.documentId))
      .where(and(eq(purchaseInvoices.id, id), isNull(purchaseInvoices.deletedAt)));
    if (!row) throw new NotFoundError("Facture d'achat introuvable");
    const [file] = await tx
      .select({ fileName: purchaseInvoiceFiles.fileName, mime: purchaseInvoiceFiles.mime, sha256: purchaseInvoiceFiles.sha256, uploadedAt: purchaseInvoiceFiles.uploadedAt })
      .from(purchaseInvoiceFiles)
      .where(eq(purchaseInvoiceFiles.invoiceId, id));
    return { ...row, file: file ?? null };
  });
}

export async function savePurchaseInvoice(
  ctx: Ctx,
  input: PurchaseInvoiceInput,
  file?: { name: string; mime: string; data: Buffer } | null,
): Promise<{ id: string }> {
  assertCan(ctx, "achats.gerer");
  if (file && file.data.length > MAX_INVOICE_FILE) throw new PurchaseError("Fichier trop lourd (4 Mo maximum).");
  if (file && !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.mime)) throw new PurchaseError("Format accepté : PDF ou photo (JPEG, PNG).");
  if (input.memberId && !(await memberNames(ctx.orgId, [input.memberId])).has(input.memberId)) throw new NotFoundError("Membre introuvable");
  const saved = await withTenant(ctx.orgId, async (tx) => {
    // Fournisseur saisi par son nom : on reprend celui qui existe déjà, sinon on le crée.
    let supplierId = input.supplierId;
    if (!supplierId && input.newSupplierName) {
      const [same] = await tx
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(and(isNull(suppliers.deletedAt), sql`lower(${suppliers.name}) = lower(${input.newSupplierName})`));
      supplierId = same?.id ?? (await tx.insert(suppliers).values({ orgId: ctx.orgId, name: input.newSupplierName }).returning({ id: suppliers.id }))[0].id;
    }
    if (!supplierId) throw new PurchaseError("Choisissez le fournisseur.");
    const [supplier] = await tx.select({ id: suppliers.id, terms: suppliers.paymentTermsDays }).from(suppliers).where(and(eq(suppliers.id, supplierId), isNull(suppliers.deletedAt)));
    if (!supplier) throw new NotFoundError("Fournisseur introuvable");
    // Ticket ou dépense sans facture : pas de n° fournisseur, on en génère un repère unique.
    const supplierNumber =
      input.supplierNumber ?? `${input.receiptKind === "ticket" ? "TICKET" : "SANS-FACTURE"}-${input.invoiceDate}-${(input.id ?? crypto.randomUUID()).slice(0, 6).toUpperCase()}`;
    if (input.purchaseOrderId) {
      const [o] = await tx.select({ supplierId: purchaseOrders.supplierId }).from(purchaseOrders).where(eq(purchaseOrders.id, input.purchaseOrderId));
      if (!o || o.supplierId !== supplierId) throw new PurchaseError("Ce bon de commande n'est pas chez ce fournisseur.");
    }
    if (input.documentId) {
      const [d] = await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.id, input.documentId), isNull(documents.deletedAt)));
      if (!d) throw new NotFoundError("Chantier introuvable");
    }
    if (input.assetId) {
      const [a] = await tx.select({ id: assets.id }).from(assets).where(and(eq(assets.id, input.assetId), isNull(assets.deletedAt)));
      if (!a) throw new NotFoundError("Matériel introuvable");
    }
    const [dup] = await tx
      .select({ id: purchaseInvoices.id })
      .from(purchaseInvoices)
      .where(
        and(
          eq(purchaseInvoices.supplierId, supplierId),
          eq(purchaseInvoices.supplierNumber, supplierNumber),
          isNull(purchaseInvoices.deletedAt),
          input.id ? ne(purchaseInvoices.id, input.id) : undefined,
        ),
      );
    if (dup) throw new PurchaseError("Cette facture de ce fournisseur est déjà enregistrée.");
    const [current] = input.id
      ? await tx
          .select({ paidOn: purchaseInvoices.paidOn, hasFile: sql<boolean>`exists (select 1 from ${purchaseInvoiceFiles} f where f.invoice_id = ${purchaseInvoices.id})` })
          .from(purchaseInvoices)
          .where(eq(purchaseInvoices.id, input.id))
      : [];
    if (file && current?.paidOn && current.hasFile) {
      throw new PurchaseError("Le justificatif d'une dépense payée ne se remplace pas (il fait foi). Annulez d'abord le paiement si c'était le mauvais fichier.");
    }
    const values = {
      supplierId,
      supplierNumber,
      receiptKind: input.receiptKind,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate ?? (supplier.terms != null ? addDays(input.invoiceDate, supplier.terms) : null),
      totalHtCents: input.totalHtCents,
      totalTaxCents: input.totalTaxCents,
      totalTtcCents: input.totalTtcCents,
      category: input.category,
      purchaseOrderId: input.purchaseOrderId,
      documentId: input.documentId,
      assetId: input.assetId,
      memberId: input.memberId,
      expenseKind: input.assetId || input.memberId ? input.expenseKind : null,
      notes: input.notes,
      ...(input.paid && input.paidOn ? { paidOn: input.paidOn, paymentMethod: input.paymentMethod ?? "virement" } : {}),
    };
    let id = input.id;
    if (id) {
      const updated = await tx
        .update(purchaseInvoices)
        .set(values)
        .where(and(eq(purchaseInvoices.id, id), isNull(purchaseInvoices.deletedAt)))
        .returning({ id: purchaseInvoices.id });
      if (updated.length === 0) {
        await tx.insert(purchaseInvoices).values({ id, orgId: ctx.orgId, createdBy: ctx.userId, ...values });
      }
    } else {
      id = (await tx.insert(purchaseInvoices).values({ orgId: ctx.orgId, createdBy: ctx.userId, ...values }).returning({ id: purchaseInvoices.id }))[0].id;
    }
    if (file) {
      // Justificatif conservé tel que reçu, avec son empreinte et l'heure du dépôt (preuve d'intégrité).
      const proof = { fileName: file.name.slice(0, 150), mime: file.mime, data: file.data, sha256: createHash("sha256").update(file.data).digest("hex"), uploadedAt: new Date(), uploadedBy: ctx.userId };
      await tx
        .insert(purchaseInvoiceFiles)
        .values({ invoiceId: id, orgId: ctx.orgId, ...proof })
        .onConflictDoUpdate({ target: purchaseInvoiceFiles.invoiceId, set: proof });
    }
    return { id };
  });
  // Dépense prévue réglée : la prévision passe à sa prochaine échéance.
  if (input.cashItemId && can(ctx, "tresorerie.gerer")) await markCashItemDone(ctx, input.cashItemId).catch(() => undefined);
  return saved;
}

/**
 * Marque une dépense payée, ou annule son paiement. L'annulation exige un motif, gardé
 * dans les notes avec la date et le paiement annulé : rien ne disparaît sans trace.
 */
export async function setPurchaseInvoicePaid(
  ctx: Ctx,
  id: string,
  paid: { paidOn: string; method: "virement" | "cheque" | "especes" | "carte" | "prelevement" } | null,
  reason?: string,
) {
  assertCan(ctx, "achats.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [inv] = await tx.select().from(purchaseInvoices).where(and(eq(purchaseInvoices.id, id), isNull(purchaseInvoices.deletedAt))).for("update");
    if (!inv) throw new NotFoundError("Facture d'achat introuvable");
    if (paid) {
      await tx.update(purchaseInvoices).set({ paidOn: paid.paidOn, paymentMethod: paid.method }).where(eq(purchaseInvoices.id, id));
      return;
    }
    if (!inv.paidOn) return;
    const why = (reason ?? "").trim().slice(0, 300);
    if (!why) throw new PurchaseError("Indiquez pourquoi vous annulez ce paiement.");
    const trace = `Paiement du ${inv.paidOn} annulé le ${new Date().toISOString().slice(0, 10)} : ${why}`;
    await tx
      .update(purchaseInvoices)
      .set({ paidOn: null, paymentMethod: null, bankCheckedOn: null, notes: inv.notes ? `${inv.notes}\n${trace}` : trace })
      .where(eq(purchaseInvoices.id, id));
  });
}

export async function deletePurchaseInvoice(ctx: Ctx, id: string) {
  assertCan(ctx, "achats.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [inv] = await tx.select({ paidOn: purchaseInvoices.paidOn }).from(purchaseInvoices).where(eq(purchaseInvoices.id, id));
    if (inv?.paidOn) throw new PurchaseError("Une dépense payée ne se supprime pas : annulez d'abord son paiement, avec un motif.");
    await tx.update(purchaseInvoices).set({ deletedAt: new Date() }).where(eq(purchaseInvoices.id, id));
  });
}

export async function purchaseInvoiceFile(ctx: Ctx, id: string) {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [f] = await tx.select().from(purchaseInvoiceFiles).where(eq(purchaseInvoiceFiles.invoiceId, id));
    return f ?? null;
  });
}

/** Chantiers proposés pour rattacher un achat : devis acceptés et factures récents. */
export async function costTargets(ctx: Ctx) {
  assertCan(ctx, "achats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = (await tx.execute(sql`
      select d.id, d.type, d.status, d.number, d.subject, c.display_name as client
      from documents d join clients c on c.id = d.client_id
      where d.deleted_at is null and d.status <> 'brouillon' and d.type in ('devis', 'facture')
        and d.status not in ('refuse', 'annule')
      order by d.created_at desc limit 150`)) as unknown as { rows: { id: string; type: string; status: string; number: string; subject: string | null; client: string }[] };
    return rows.rows.map((r) => ({
      id: r.id,
      label: `${r.type === "devis" ? "Devis" : "Facture"} ${r.number}${r.type === "devis" && r.status !== "accepte" ? " (non signé)" : ""}, ${r.client}${r.subject ? ` (${r.subject})` : ""}`,
    }));
  });
}

/** Erreurs métier présentables à l'utilisateur. */
export function isPurchaseError(err: unknown): err is PurchaseError | StockError {
  return err instanceof PurchaseError || err instanceof StockError;
}

/** Matériel et membres auxquels une dépense peut être affectée. */
export async function expenseAssignOptions(ctx: Ctx) {
  assertCan(ctx, "achats.gerer");
  const list = await withTenant(ctx.orgId, (tx) =>
    tx.select({ id: assets.id, name: assets.name }).from(assets).where(and(isNull(assets.deletedAt), ne(assets.status, "sorti"))).orderBy(asc(assets.name)),
  );
  const team = await teamOptions(ctx.orgId);
  return { assets: list, members: team };
}
