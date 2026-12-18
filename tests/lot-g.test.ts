/**
 * Lot G : rentabilité des chantiers (vendu, facturé, coûts réels, marge).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { interventions } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { acceptInvitation, createInvitation } from "@/server/team";
import { getSettings, updateIdentity } from "@/server/settings";
import { createItem } from "@/server/catalog";
import { createSupplier } from "@/server/suppliers";
import { createInvoiceFromQuote, finalizeDocument, saveDraft } from "@/server/documents";
import { getOrder, receiveOrder, saveOrderDraft, savePurchaseInvoice, sendOrder } from "@/server/purchases";
import { adjustStock, issueStockForDocument, stockIssuePreview } from "@/server/stock";
import { finishIntervention, saveIntervention, saveReport, signIntervention, startIntervention } from "@/server/interventions";
import { addJobCost, deleteJobCost, getCostRates, getJob, JobError, listJobs, updateCostRates } from "@/server/jobs";
import { computeJob, interventionMinutes, marginTone } from "@/lib/jobs";
import { ForbiddenError } from "@/lib/permissions";
import { vatNumberFromSiren } from "@/lib/company";
import {
  acceptInvitationInput,
  clientInput,
  costRatesInput,
  documentDraftInput,
  identityInput,
  interventionInput,
  invitationInput,
  itemInput,
  jobCostInput,
  purchaseInvoiceInput,
  purchaseOrderDraftInput,
  receiptInput,
  signUpInput,
  stockAdjustInput,
  supplierInput,
} from "@/lib/validation";

describe("calcul de la rentabilité", () => {
  it("additionne les coûts, retire la part passée par le stock, chiffre les heures", () => {
    const r = computeJob({
      soldHtCents: 100000,
      plannedCostCents: 50000,
      invoicedHtCents: 40000,
      invoicedTtcCents: 43400,
      paidTtcCents: 20000,
      purchases: [
        { id: "a", totalHtCents: 30000, stockedCents: 0 },
        { id: "b", totalHtCents: 20000, stockedCents: 25000 }, // jamais négatif
      ],
      stockIssues: [{ costCents: 15000 }, { costCents: null }],
      labour: [
        { interventionId: "i1", minutes: 90, technicians: [{ userId: "u1" }, { userId: "u2" }] },
        { interventionId: "i2", minutes: 60, technicians: [{ userId: "u3" }] },
      ],
      manual: [{ kind: "deplacement", totalCents: 2500 }],
      rates: { defaultCents: null, byUser: new Map([["u1", 4000], ["u2", 3000]]) },
    });
    expect(r.costs).toEqual({ purchasesCents: 30000, stockCents: 15000, labourCents: 6000 + 4500, manualCents: 2500, equipmentCents: 0, totalCents: 58000 });
    expect([r.labourMinutes, r.unpricedMinutes, r.unpricedStock]).toEqual([240, 60, 1]);
    expect([r.marginCents, r.marginRateX1000, r.toInvoiceHtCents]).toEqual([42000, 420, 60000]);
    expect([r.plannedMarginCents, r.plannedMarginRateX1000]).toEqual([50000, 500]);
    expect(marginTone(-1)).toBe("neg");
    expect(marginTone(100)).toBe("low");
    expect(interventionMinutes(new Date("2026-01-01T08:00Z"), new Date("2026-01-02T08:00Z"))).toBe(960);
  });
});

async function company(name: string, email: string) {
  const { token } = await signUp(signUpInput.parse({ orgName: name, fullName: "Patron", email, password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  return { orgId: s.orgId, userId: s.userId, permissions: s.permissions } as Ctx;
}

let owner: Ctx;
let other: Ctx;
let tech: Ctx;
let quoteId: string;

beforeAll(async () => {
  owner = await company("Froid Antilles", "g-owner@test.fr");
  other = await company("Autre", "g-other@test.fr");
  const { token } = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "g-tech@test.fr", permissions: ["clients.voir", "interventions.realiser"] }));
  const s = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token, fullName: "Jean Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Froid Antilles", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320",
      vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry", postalCode: "97122", city: "Baie-Mahault",
      insurerName: "Assur", insurancePolicy: "DEC-1", insuranceCoverage: "Guadeloupe",
    }),
  );
  const rate = (await getSettings(owner)).taxRates.find((r) => r.isDefault)!.id;
  const clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Durand", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault", createSiteFromAddress: "on" }))).id;
  const supA = (await createSupplier(owner, supplierInput.parse({ name: "Clim Distribution" }))).id;
  const split = (await createItem(owner, itemInput.parse({ kind: "produit", name: "Split 3,5 kW", unit: "u", pricingMode: "coef", coef: "1,5", purchasePrice: "700", supplierId: supA, trackSerial: "on" }))).id;
  const cable = (await createItem(owner, itemInput.parse({ kind: "produit", name: "Liaison", unit: "m", pricingMode: "coef", coef: "1,6", purchasePrice: "7,50", trackStock: "on" }))).id;
  const d = documentDraftInput.parse({
    id: crypto.randomUUID(),
    type: "devis",
    clientId,
    lines: [
      { kind: "article", itemId: split, designation: "Split", quantityX1000: 2000, unit: "u", unitPriceCents: 105000, discountBp: 0, taxRateId: rate },
      { kind: "article", itemId: cable, designation: "Liaison", quantityX1000: 15000, unit: "m", unitPriceCents: 1200, discountBp: 0, taxRateId: rate },
      { kind: "article", designation: "Pose", quantityX1000: 8000, unit: "h", unitPriceCents: 5500, discountBp: 0, taxRateId: rate },
    ],
  });
  quoteId = d.id;
  await saveDraft(owner, d);
  await finalizeDocument(owner, quoteId);

  // Splits commandés pour ce chantier, reçus en stock, facture du fournisseur rattachée au chantier
  const orderId = crypto.randomUUID();
  await saveOrderDraft(owner, purchaseOrderDraftInput.parse({ id: orderId, supplierId: supA, lines: [{ itemId: split, designation: "Split", quantityX1000: 2000, unit: "u", unitCostCents: 70000 }] }));
  await sendOrder(owner, orderId);
  const { lines } = await getOrder(owner, orderId);
  await receiveOrder(owner, receiptInput.parse({ orderId, lines: [{ lineId: lines[0].id, quantityX1000: 2000, serials: ["SN-1", "SN-2"] }] }));
  await savePurchaseInvoice(owner, purchaseInvoiceInput.parse({ supplierId: supA, supplierNumber: "F-1", invoiceDate: "2026-11-20", totalHt: "1400", totalTax: "119", category: "materiel", purchaseOrderId: orderId, documentId: quoteId }));
  await savePurchaseInvoice(owner, purchaseInvoiceInput.parse({ supplierId: supA, supplierNumber: "F-2", invoiceDate: "2026-11-21", totalHt: "300", category: "sous_traitance", documentId: quoteId }));
  // Sortie de stock : 2 splits + 15 m de liaison
  await adjustStock(owner, stockAdjustInput.parse({ itemId: cable, mode: "ajout", quantity: "20" }));
  const preview = await stockIssuePreview(owner, quoteId);
  await issueStockForDocument(owner, {
    documentId: quoteId,
    lines: preview.lines.map((l) => ({ itemId: l.itemId, quantityX1000: l.trackSerial ? 2000 : 15000, serialIds: l.trackSerial ? l.serials.map((x) => x.id) : [] })),
  });
  // Pose : 3 h sur place
  const iid = crypto.randomUUID();
  await saveIntervention(owner, interventionInput.parse({ id: iid, clientId, documentId: quoteId, type: "installation", title: "Pose", technicianIds: [owner.userId] }));
  await startIntervention(owner, iid);
  await saveReport(owner, { id: iid, report: "Pose de 2 splits.", recommendations: null, equipmentNotes: [] });
  await signIntervention(owner, iid, { signerName: null, image: null, clientAbsent: true });
  await finishIntervention(owner, iid);
  await withTenant(owner.orgId, async (tx) => {
    const [i] = await tx.select().from(interventions).where(eq(interventions.id, iid));
    await tx.update(interventions).set({ startedAt: new Date(+i.finishedAt! - 3 * 3600_000) }).where(eq(interventions.id, iid));
  });
});

describe("rentabilité d'un chantier", () => {
  it("droits et isolation", async () => {
    await expect(listJobs(tech)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getJob(other, quoteId)).rejects.toThrow("introuvable");
    expect(await listJobs(other, { filter: "tous" })).toEqual([]);
  });

  it("coût horaire : heures non chiffrées tant qu'il n'est pas réglé", async () => {
    const j = await getJob(owner, quoteId);
    expect(j.result.soldHtCents).toBe(272000);
    expect(j.result.plannedMarginCents).toBe(272000 - 151250);
    expect(j.result.costs.purchasesCents).toBe(30000); // la facture des splits est passée par le stock
    expect(j.result.costs.stockCents).toBe(140000 + 11250);
    expect([j.result.labourMinutes, j.result.unpricedMinutes, j.result.costs.labourCents]).toEqual([180, 180, 0]);
    await expect(addJobCost(owner, jobCostInput.parse({ id: crypto.randomUUID(), documentId: quoteId, kind: "main_oeuvre", on: "2026-11-25", quantity: "2", userId: tech.userId }))).rejects.toBeInstanceOf(JobError);
  });

  it("coûts saisis, marge réelle, liste des chantiers", async () => {
    await updateCostRates(owner, costRatesInput.parse({ labourHourCost: "30", members: [{ userId: owner.userId, cost: "40" }] }));
    const rates = await getCostRates(owner);
    expect(rates.defaultCents).toBe(3000);
    expect(rates.members.find((m) => m.id === owner.userId)?.hourlyCents).toBe(4000);
    await addJobCost(owner, jobCostInput.parse({ id: crypto.randomUUID(), documentId: quoteId, kind: "main_oeuvre", on: "2026-11-25", quantity: "2", userId: tech.userId }));
    const trip = crypto.randomUUID();
    await addJobCost(owner, jobCostInput.parse({ id: trip, documentId: quoteId, kind: "deplacement", label: "Gasoil", on: "2026-11-25", unitCost: "25" }));
    expect(() => jobCostInput.parse({ id: crypto.randomUUID(), documentId: quoteId, kind: "autre", on: "2026-11-25" })).toThrow();

    let j = await getJob(owner, quoteId);
    expect(j.result.costs).toEqual({ purchasesCents: 30000, stockCents: 151250, labourCents: 12000, manualCents: 6000 + 2500, equipmentCents: 0, totalCents: 201750 });
    expect(j.result.marginCents).toBe(272000 - 201750);
    expect(j.result.marginRateX1000).toBe(258);
    expect(j.manual.find((m) => m.kind === "main_oeuvre")?.label).toBe("Main-d'œuvre (Jean Tech)");
    expect(j.labour[0].technicians[0]).toMatchObject({ hourlyCents: 4000, costCents: 12000 });

    expect((await listJobs(owner)).map((x) => x.id)).toEqual([quoteId]); // en cours : rien n'est facturé
    const inv = await createInvoiceFromQuote(owner, quoteId);
    await finalizeDocument(owner, inv.id);
    j = await getJob(owner, inv.id); // depuis la facture : on retrouve le chantier du devis
    expect(j.anchor.id).toBe(quoteId);
    expect([j.result.invoicedHtCents, j.result.toInvoiceHtCents]).toEqual([272000, 0]);
    expect(await listJobs(owner)).toEqual([]);
    expect((await listJobs(owner, { filter: "factures" }))[0].result.marginCents).toBe(70250);

    await deleteJobCost(owner, trip);
    expect((await getJob(owner, quoteId)).result.costs.manualCents).toBe(6000);
  });
});
