/**
 * Lot E : bons de commande (un clic depuis un devis), réception, stock, n° de série, sorties chantier,
 * factures d'achat, ventes par produit.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { acceptInvitation, createInvitation } from "@/server/team";
import { getSettings, updateIdentity } from "@/server/settings";
import { createItem } from "@/server/catalog";
import { createSupplier } from "@/server/suppliers";
import { acceptQuote, createCreditNote, createInvoiceFromQuote, finalizeDocument, saveDraft } from "@/server/documents";
import {
  cancelOrder,
  createOrdersFromDocument,
  createOrderShareLink,
  getOrder,
  listOrders,
  listPurchaseInvoices,
  orderPdf,
  PurchaseError,
  receiveOrder,
  saveOrderDraft,
  savePurchaseInvoice,
  sendOrder,
  setPurchaseInvoicePaid,
  sharedOrderPdf,
} from "@/server/purchases";
import {
  addSerials,
  adjustStock,
  issueStockForDocument,
  itemSales,
  retireSerial,
  searchSerials,
  StockError,
  stockIssuePreview,
  stockOverview,
  topSales,
} from "@/server/stock";
import { ForbiddenError } from "@/lib/permissions";
import { vatNumberFromSiren } from "@/lib/company";
import {
  acceptInvitationInput,
  clientInput,
  documentDraftInput,
  identityInput,
  invitationInput,
  itemInput,
  purchaseInvoiceInput,
  purchaseOrderDraftInput,
  receiptInput,
  signUpInput,
  stockAdjustInput,
  stockIssueInput,
  supplierInput,
} from "@/lib/validation";

async function company(name: string, email: string) {
  const { token } = await signUp(signUpInput.parse({ orgName: name, fullName: "Patron", email, password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  return { orgId: s.orgId, userId: s.userId, permissions: s.permissions } as Ctx;
}

let owner: Ctx;
let other: Ctx;
let tech: Ctx;
let clientId: string;
let supA: string;
let supB: string;
let split: string; // suivi par n° de série, fournisseur A
let cable: string; // suivi en stock, fournisseur B
let support: string; // non suivi, fournisseur A
let orphan: string; // sans fournisseur
let rate: string;
let quoteId: string;

beforeAll(async () => {
  owner = await company("Froid Antilles", "e-owner@test.fr");
  other = await company("Autre", "e-other@test.fr");
  const { token } = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "e-tech@test.fr", permissions: ["clients.voir", "catalogue.voir"] }));
  const s = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Froid Antilles", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320",
      vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry", postalCode: "97122", city: "Baie-Mahault",
      insurerName: "Assur", insurancePolicy: "DEC-1", insuranceCoverage: "Guadeloupe",
    }),
  );
  rate = (await getSettings(owner)).taxRates.find((r) => r.isDefault)!.id;
  clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Durand", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault", createSiteFromAddress: "on" }))).id;
  supA = (await createSupplier(owner, supplierInput.parse({ name: "Clim Distribution", customerAccount: "C-44" }))).id;
  supB = (await createSupplier(owner, supplierInput.parse({ name: "Frigo Pro" }))).id;
  const item = (name: string, extra: object) => createItem(owner, itemInput.parse({ kind: "produit", name, unit: "u", pricingMode: "coef", coef: "1,5", ...extra })).then((r) => r.id);
  split = await item("Split 3,5 kW", { purchasePrice: "700", supplierId: supA, supplierRef: "FTXM35", trackSerial: "on" });
  cable = await item("Liaison 1/4 3/8", { purchasePrice: "7,50", supplierId: supB, supplierRef: "LF14", trackStock: "on", unit: "m", minStock: "20" });
  support = await item("Support mural", { purchasePrice: "20", supplierId: supA });
  orphan = await item("Visserie", { purchasePrice: "5" });
  const d = documentDraftInput.parse({
    id: crypto.randomUUID(),
    type: "devis",
    clientId,
    lines: [
      { kind: "article", itemId: split, designation: "Split", quantityX1000: 2000, unit: "u", unitPriceCents: 105000, discountBp: 0, taxRateId: rate },
      { kind: "article", itemId: cable, designation: "Liaison", quantityX1000: 15000, unit: "m", unitPriceCents: 1200, discountBp: 0, taxRateId: rate },
      { kind: "article", itemId: support, designation: "Support", quantityX1000: 2000, unit: "u", unitPriceCents: 4500, discountBp: 0, taxRateId: rate },
      { kind: "article", itemId: orphan, designation: "Visserie", quantityX1000: 1000, unit: "u", unitPriceCents: 1000, discountBp: 0, taxRateId: rate },
      { kind: "article", designation: "Pose", quantityX1000: 8000, unit: "h", unitPriceCents: 5500, discountBp: 0, taxRateId: rate },
    ],
  });
  quoteId = d.id;
  await saveDraft(owner, d);
  await finalizeDocument(owner, quoteId);
});

describe("commande en un clic depuis un devis", () => {
  it("un bon par fournisseur, au prix d'achat, sans les lignes sans fournisseur", async () => {
    const res = await createOrdersFromDocument(owner, quoteId, { onlyMissing: true });
    expect(res.created.map((c) => c.supplierName).sort()).toEqual(["Clim Distribution", "Frigo Pro"]);
    expect(res.withoutSupplier).toEqual(["Visserie"]);
    const a = await getOrder(owner, res.created.find((c) => c.supplierName === "Clim Distribution")!.id);
    expect(a.order.status).toBe("brouillon");
    expect(a.order.number).toBeNull();
    expect(a.lines.map((l) => [l.designation, l.quantityX1000, l.unitCostCents, l.supplierRef])).toEqual([
      ["Split 3,5 kW", 2000, 70000, "FTXM35"],
      ["Support mural", 2000, 2000, null],
    ]);
    expect(a.order.totalHtCents).toBe(144000);
    expect(a.order.deliveryAddress).toContain("ZI de Jarry"); // devis sans lieu d'intervention : livraison au dépôt
    // Pas de doublon
    await expect(createOrdersFromDocument(owner, quoteId, { onlyMissing: true })).rejects.toBeInstanceOf(PurchaseError);
    expect((await listOrders(owner, { sourceDocumentId: quoteId })).length).toBe(2);
  });

  it("droits et isolation", async () => {
    await expect(listOrders(tech)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createOrdersFromDocument(other, quoteId, { onlyMissing: false })).rejects.toThrow("introuvable");
    expect(await listOrders(other)).toEqual([]);
  });
});

describe("envoi, réception, stock et n° de série", () => {
  let orderA: string;
  let orderB: string;

  beforeAll(async () => {
    const orders = await listOrders(owner, { sourceDocumentId: quoteId });
    orderA = orders.find((o) => o.supplierName === "Clim Distribution")!.id;
    orderB = orders.find((o) => o.supplierName === "Frigo Pro")!.id;
  });

  it("l'envoi numérote la commande (BC) ; plus de modification ensuite", async () => {
    const { number } = await sendOrder(owner, orderA);
    expect(number).toMatch(/^BC-\d{4}-0001$/);
    expect((await sendOrder(owner, orderB)).number).toMatch(/-0002$/);
    await expect(
      saveOrderDraft(owner, purchaseOrderDraftInput.parse({ id: orderA, supplierId: supA, lines: [] })),
    ).rejects.toBeInstanceOf(PurchaseError);
    const { pdf } = await orderPdf(owner, orderA);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    const { token } = await createOrderShareLink(owner, orderA);
    expect((await sharedOrderPdf(token))?.pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(await sharedOrderPdf("y".repeat(32))).toBeNull();
  });

  it("réception partielle : un n° de série par appareil, doublons refusés", async () => {
    const { lines } = await getOrder(owner, orderA);
    const splitLine = lines.find((l) => l.itemId === split)!;
    await expect(receiveOrder(owner, receiptInput.parse({ orderId: orderA, lines: [{ lineId: splitLine.id, quantityX1000: 2000, serials: ["SN1"] }] }))).rejects.toBeInstanceOf(PurchaseError);
    await expect(receiveOrder(owner, receiptInput.parse({ orderId: orderA, lines: [{ lineId: splitLine.id, quantityX1000: 2000, serials: ["SN1", "sn1 "] }] }))).rejects.toBeInstanceOf(StockError);
    const r = await receiveOrder(owner, receiptInput.parse({ orderId: orderA, lines: [{ lineId: splitLine.id, quantityX1000: 1000, serials: ["e3kx-0001"] }] }));
    expect(r.status).toBe("recu_partiel");
    await expect(receiveOrder(owner, receiptInput.parse({ orderId: orderA, lines: [{ lineId: splitLine.id, quantityX1000: 2000, serials: ["A", "B"] }] }))).rejects.toBeInstanceOf(PurchaseError);
    const supLine = lines.find((l) => l.itemId === support)!;
    const done = await receiveOrder(
      owner,
      receiptInput.parse({ orderId: orderA, lines: [{ lineId: splitLine.id, quantityX1000: 1000, serials: ["E3KX-0002"] }, { lineId: supLine.id, quantityX1000: 2000 }] }),
    );
    expect(done.status).toBe("recu");
    // Un n° de série déjà connu est refusé, même sur une autre commande
    await expect(addSerials(owner, split, ["E3KX-0001"], null)).rejects.toBeInstanceOf(StockError);
  });

  it("réception du câble : entrée en stock, alerte sous le seuil", async () => {
    const { lines } = await getOrder(owner, orderB);
    await receiveOrder(owner, receiptInput.parse({ orderId: orderB, lines: [{ lineId: lines[0].id, quantityX1000: 15000 }] }));
    const stock = await stockOverview(owner);
    const c = stock.find((s) => s.id === cable)!;
    expect(c.quantityX1000).toBe(15000);
    expect(c.alert).toBe(true); // seuil 20 m
    expect(c.valueCents).toBe(11250);
    const sp = stock.find((s) => s.id === split)!;
    expect(sp).toMatchObject({ quantityX1000: 2000, serialsInStock: 2 });
    expect(stock.find((s) => s.id === support)).toBeUndefined(); // non suivi
  });

  it("annulation impossible après réception", async () => {
    await expect(cancelOrder(owner, orderA)).rejects.toBeInstanceOf(PurchaseError);
  });
});

describe("sortie de stock pour le chantier", () => {
  it("aperçu, sortie avec n° de série : l'appareil est posé chez le client", async () => {
    await acceptQuote(owner, quoteId, { signerName: "Durand", image: null, attestation: false, via: "papier" });
    const preview = await stockIssuePreview(owner, quoteId);
    expect(preview.lines.map((l) => [l.name, l.neededX1000, l.inStockX1000, l.serials.length]).sort()).toEqual([
      ["Liaison 1/4 3/8", 15000, 15000, 0],
      ["Split 3,5 kW", 2000, 2000, 2],
    ]);
    const splitLine = preview.lines.find((l) => l.itemId === split)!;
    await issueStockForDocument(
      owner,
      stockIssueInput.parse({
        documentId: quoteId,
        lines: [
          { itemId: split, quantityX1000: 2000, serialIds: splitLine.serials.map((s) => s.id) },
          { itemId: cable, quantityX1000: 15000 },
        ],
      }),
    );
    const found = await searchSerials(owner, "e3kx 0001".replace(" ", "-"));
    expect(found[0]).toMatchObject({ status: "installe", clientName: "DURAND", itemName: "Split 3,5 kW" });
    expect(found[0].siteId).toBeNull(); // devis sans lieu d'intervention précisé
    const stock = await stockOverview(owner);
    expect(stock.find((s) => s.id === cable)!.quantityX1000).toBe(0);
    expect(stock.find((s) => s.id === split)!.serialsInStock).toBe(0);
    await expect(issueStockForDocument(owner, stockIssueInput.parse({ documentId: quoteId, lines: [{ itemId: cable, quantityX1000: 1000 }] }))).rejects.toBeInstanceOf(StockError);
  });

  it("ajustements : ajout, inventaire, retrait ; hors service d'un appareil", async () => {
    expect((await adjustStock(owner, stockAdjustInput.parse({ itemId: cable, mode: "ajout", quantity: "50", note: "Stock de départ" }))).quantityX1000).toBe(50000);
    expect((await adjustStock(owner, stockAdjustInput.parse({ itemId: cable, mode: "inventaire", quantity: "47,5" }))).quantityX1000).toBe(47500);
    expect((await adjustStock(owner, stockAdjustInput.parse({ itemId: cable, mode: "retrait", quantity: "2,5" }))).quantityX1000).toBe(45000);
    await expect(adjustStock(owner, stockAdjustInput.parse({ itemId: split, mode: "ajout", quantity: "1" }))).rejects.toBeInstanceOf(StockError);
    expect(await addSerials(owner, split, ["X-9"], "Retour SAV")).toBe(1);
    const [x] = await searchSerials(owner, "x-9");
    await retireSerial(owner, x.id, "Carte HS");
    expect((await stockOverview(owner)).find((s) => s.id === split)!.quantityX1000).toBe(0);
    await expect(stockOverview(tech)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("factures d'achat", () => {
  it("saisie liée à la commande et au chantier, doublon refusé, paiement", async () => {
    const orderA = (await listOrders(owner, { sourceDocumentId: quoteId })).find((o) => o.supplierName === "Clim Distribution")!.id;
    const input = purchaseInvoiceInput.parse({
      supplierId: supA,
      supplierNumber: "F-2026-778",
      invoiceDate: "2026-11-20",
      totalHt: "1 440,00",
      totalTax: "122,40",
      category: "materiel",
      purchaseOrderId: orderA,
      documentId: quoteId,
    });
    expect(input.totalTtcCents).toBe(156240);
    const { id } = await savePurchaseInvoice(owner, input, { name: "facture.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4") });
    await expect(savePurchaseInvoice(owner, input)).rejects.toBeInstanceOf(PurchaseError);
    await expect(savePurchaseInvoice(owner, { ...input, supplierId: supB })).rejects.toThrow("pas chez ce fournisseur");
    const list = await listPurchaseInvoices(owner, { documentId: quoteId });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ supplierName: "Clim Distribution", hasFile: true, paidOn: null });
    await setPurchaseInvoicePaid(owner, id, { paidOn: "2026-12-01", method: "virement" });
    expect((await listPurchaseInvoices(owner))[0].paidOn).toBe("2026-12-01");
    expect((await getOrder(owner, orderA)).invoices).toHaveLength(1);
  });
});

describe("ventes par produit", () => {
  it("factures moins avoirs, nombre de devis, classement", async () => {
    const inv = (await createInvoiceFromQuote(owner, quoteId)).id;
    await finalizeDocument(owner, inv);
    const sales = await itemSales(owner, split);
    expect(sales.totals.quantityX1000).toBe(2000);
    expect(sales.totals.htCents).toBe(210000);
    expect(sales.totals.costCents).toBe(140000);
    expect(sales.quotes).toEqual({ total: 1, accepted: 1 });
    const top = await topSales(owner, "2020-01-01", "2100-01-01");
    expect(top[0]).toMatchObject({ name: "Split 3,5 kW", htCents: 210000, marginCents: 70000, invoices: 1 });
    // Avoir total : les ventes s'annulent
    const credit = (await createCreditNote(owner, inv)).id;
    await finalizeDocument(owner, credit);
    expect((await itemSales(owner, split)).totals.quantityX1000).toBe(0);
    expect(await topSales(owner, "2020-01-01", "2100-01-01")).toEqual([]);
  });
});
