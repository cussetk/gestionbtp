/**
 * Trésorerie : encaissements (facture d'acompte automatique), entrées hors vente inaltérables,
 * dépenses avec justificatif (empreinte, TVA seulement sur facture, paiement annulé avec motif).
 */
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { getSettings, updateIdentity } from "@/server/settings";
import { acceptQuote, createInvoiceFromQuote, finalizeDocument, getDocument, saveDraft } from "@/server/documents";
import { addCashEntry, cancelCashEntry, recentMovements, recordClientReceipt } from "@/server/cash";
import { deletePurchaseInvoice, getPurchaseInvoice, savePurchaseInvoice, setPurchaseInvoicePaid } from "@/server/purchases";
import { getTreasury, saveCashItem, updateCashBalance } from "@/server/treasury";
import { splitDepositTtc } from "@/lib/documents";
import { vatNumberFromSiren } from "@/lib/company";
import {
  cashBalanceInput,
  cashEntryInput,
  cashItemInput,
  clientInput,
  clientReceiptInput,
  documentDraftInput,
  identityInput,
  purchaseInvoiceInput,
  signUpInput,
} from "@/lib/validation";

let owner: Ctx;
let clientId: string;
let rate: string;
let reduced: string;

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Clim Tréso", fullName: "Patron", email: "treso@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Froid Tréso",
      legalForm: "SARL",
      siret: "73282932000074",
      shareCapital: "5 000",
      registration: "RCS Pointe-à-Pitre 732 829 320",
      vatNumber: vatNumberFromSiren("732829320"),
      addressLine1: "ZI de Jarry",
      postalCode: "97122",
      city: "Baie-Mahault",
      phone: "0590 26 00 00",
      insurerName: "Assurances Caraïbes",
      insurancePolicy: "DEC-2026-123",
      insuranceCoverage: "Guadeloupe",
    }),
  );
  clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Payeur", addressLine1: "1 rue des Palmiers", postalCode: "97122", city: "Baie-Mahault" }))).id;
  const { taxRates } = await getSettings(owner);
  rate = taxRates.find((r) => r.isDefault)!.id;
  reduced = taxRates.find((r) => r.rateBp === 0 && r.kind === "exonere")!.id;
}, 60_000);

async function signedQuote(lines: { pu: number; taxRateId: string }[]) {
  const id = crypto.randomUUID();
  await saveDraft(
    owner,
    documentDraftInput.parse({
      id,
      type: "devis",
      clientId,
      lines: lines.map((l, i) => ({ kind: "article", designation: `L${i}`, quantityX1000: 1000, unit: "u", unitPriceCents: l.pu, discountBp: 0, taxRateId: l.taxRateId })),
    }),
  );
  await finalizeDocument(owner, id);
  await acceptQuote(owner, id, { signerName: "Client", image: null, attestation: false, via: "papier" });
  return id;
}

describe("acompte au centime près", () => {
  it("répartit un montant TTC entre les taux du devis", () => {
    expect(splitDepositTtc([{ rateBp: 850, baseCents: 200000 }], 65100)).toEqual([60000]);
    const two = splitDepositTtc(
      [
        { rateBp: 850, baseCents: 150000 },
        { rateBp: 0, baseCents: 50000 },
      ],
      33333,
    )!;
    const ttc = two[0] + Math.round((two[0] * 850) / 10000) + two[1];
    expect(ttc).toBe(33333);
    expect(two[0]).toBeGreaterThan(two[1]);
  });
});

describe("encaissement depuis la trésorerie", () => {
  it("règle une facture et émet la facture d'acompte d'un devis signé, en une fois", async () => {
    const billed = await signedQuote([{ pu: 100000, taxRateId: rate }]);
    const { id: invoiceId } = await createInvoiceFromQuote(owner, billed);
    await finalizeDocument(owner, invoiceId);
    const quoteId = await signedQuote([
      { pu: 300000, taxRateId: reduced },
      { pu: 50000, taxRateId: rate },
    ]);

    const r = await recordClientReceipt(
      owner,
      clientReceiptInput.parse({
        clientId,
        paidOn: "2026-12-15",
        method: "virement",
        reference: "VIR 123",
        allocations: [{ documentId: invoiceId, amountCents: 50000 }],
        deposit: { quoteId, amountCents: 100000 },
      }),
    );
    expect(r.depositNumber).toMatch(/^ACP-/);
    const deposit = await getDocument(owner, r.depositId!);
    expect(deposit.doc).toMatchObject({ type: "acompte", status: "finalise", totalTtcCents: 100000, paidCents: 100000, sourceId: quoteId });
    expect(deposit.lines.map((l) => l.taxRateBp).sort()).toEqual([0, 850]);
    expect((await getDocument(owner, invoiceId)).doc.paidCents).toBe(50000);

    // Le reste à payer ne peut pas être dépassé ; rien n'est écrit si une ligne est fausse.
    await expect(
      recordClientReceipt(owner, clientReceiptInput.parse({ clientId, paidOn: "2026-12-15", method: "cheque", allocations: [{ documentId: invoiceId, amountCents: 9_999_999 }] })),
    ).rejects.toThrow(/dépasse/);
    expect((await getDocument(owner, invoiceId)).doc.paidCents).toBe(50000);
  });

  it("refuse un encaissement sans facture ni devis", () => {
    expect(() => clientReceiptInput.parse({ clientId, paidOn: "2026-12-15", method: "virement", allocations: [] })).toThrow(/facture ou un devis/);
  });
});

describe("entrées hors vente", () => {
  it("s'enregistrent, comptent dans le solde, s'annulent et ne se suppriment pas", async () => {
    await updateCashBalance(owner, cashBalanceInput.parse({ balance: "1000", on: "2026-12-01" }));
    const before = (await getTreasury(owner)).estimatedTodayCents;
    const { id } = await addCashEntry(owner, cashEntryInput.parse({ category: "apport", label: "Apport du gérant", amount: "2000", receivedOn: "2026-12-10", method: "virement" }));
    expect((await getTreasury(owner)).estimatedTodayCents).toBe(before + 200000);
    await expect(withTenant(owner.orgId, (tx) => tx.execute(sql`delete from cash_entries where id = ${id}`))).rejects.toThrow();
    await expect(withTenant(owner.orgId, (tx) => tx.execute(sql`update cash_entries set amount_cents = 1 where id = ${id}`))).rejects.toThrow();
    await expect(cancelCashEntry(owner, id, " ")).rejects.toThrow(/motif/);
    await cancelCashEntry(owner, id, "Erreur de saisie");
    expect((await getTreasury(owner)).estimatedTodayCents).toBe(before);
    const m = (await recentMovements(owner)).find((x) => x.entryId === id)!;
    expect(m.cancelled).toBe(true);
  });
});

describe("dépenses avec justificatif", () => {
  const pdf = Buffer.from("%PDF-1.4 ticket carburant");

  it("crée le fournisseur à la volée, garde l'empreinte, et la TVA seulement sur facture", async () => {
    expect(() =>
      purchaseInvoiceInput.parse({ newSupplierName: "Total", receiptKind: "ticket", invoiceDate: "2026-12-12", totalHt: "50", totalTax: "4", category: "vehicule" }),
    ).toThrow(/TVA déductible seulement/);
    expect(() => purchaseInvoiceInput.parse({ newSupplierName: "Total", receiptKind: "facture", invoiceDate: "2026-12-12", totalHt: "50", category: "vehicule" })).toThrow(/N° de facture/);

    const { id } = await savePurchaseInvoice(
      owner,
      purchaseInvoiceInput.parse({ newSupplierName: "Station Total", receiptKind: "ticket", invoiceDate: "2026-12-12", totalHt: "62,40", category: "vehicule", paid: "on", paidOn: "2026-12-12", paymentMethod: "carte" }),
      { name: "ticket.pdf", mime: "application/pdf", data: pdf },
    );
    const got = await getPurchaseInvoice(owner, id);
    expect(got.supplierName).toBe("Station Total");
    expect(got.invoice).toMatchObject({ receiptKind: "ticket", totalTaxCents: 0, totalTtcCents: 6240, paidOn: "2026-12-12", paymentMethod: "carte" });
    expect(got.invoice.supplierNumber).toMatch(/^TICKET-2026-12-12-/);
    expect(got.file?.sha256).toBe(createHash("sha256").update(pdf).digest("hex"));

    // Même nom : même fournisseur, pas de doublon.
    const { id: second } = await savePurchaseInvoice(
      owner,
      purchaseInvoiceInput.parse({ newSupplierName: "station total", receiptKind: "aucun", invoiceDate: "2026-12-13", totalHt: "10", category: "vehicule" }),
    );
    expect((await getPurchaseInvoice(owner, second)).invoice.supplierId).toBe(got.invoice.supplierId);

    // Payée : justificatif figé, suppression impossible, annulation avec motif tracé.
    await expect(
      savePurchaseInvoice(owner, purchaseInvoiceInput.parse({ id, supplierId: got.invoice.supplierId, receiptKind: "ticket", invoiceDate: "2026-12-12", totalHt: "62,40", category: "vehicule" }), {
        name: "autre.pdf",
        mime: "application/pdf",
        data: Buffer.from("%PDF autre"),
      }),
    ).rejects.toThrow(/ne se remplace pas/);
    await expect(deletePurchaseInvoice(owner, id)).rejects.toThrow(/payée ne se supprime pas/);
    await expect(setPurchaseInvoicePaid(owner, id, null, "")).rejects.toThrow(/pourquoi/);
    await setPurchaseInvoicePaid(owner, id, null, "Paiement en double");
    const after = (await getPurchaseInvoice(owner, id)).invoice;
    expect(after.paidOn).toBeNull();
    expect(after.notes).toMatch(/Paiement du 2026-12-12 annulé le .* : Paiement en double/);
    await deletePurchaseInvoice(owner, id);
  });

  it("règle une dépense prévue : la prévision passe à l'échéance suivante", async () => {
    const itemId = crypto.randomUUID();
    await saveCashItem(owner, { ...cashItemInput.parse({ label: "Loyer atelier", direction: "sortie", amount: "800", nextOn: "2026-12-05", everyMonths: "1" }), id: itemId });
    await savePurchaseInvoice(
      owner,
      purchaseInvoiceInput.parse({ newSupplierName: "SCI Jarry", receiptKind: "aucun", invoiceDate: "2026-12-05", totalHt: "800", category: "frais_generaux", paid: "on", paidOn: "2026-12-05", paymentMethod: "prelevement", cashItemId: itemId }),
    );
    const item = (await getTreasury(owner)).items.find((i) => i.id === itemId)!;
    expect(item.nextOn).toBe("2027-01-05");
  });
});
