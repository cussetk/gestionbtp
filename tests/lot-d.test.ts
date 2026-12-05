/**
 * Lot D : devis, factures, acomptes, avoirs, règlements, signature, conformité, Factur-X.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { acceptInvitation, createInvitation } from "@/server/team";
import { updateIdentity, getSettings } from "@/server/settings";
import { createItem } from "@/server/catalog";
import {
  acceptQuote,
  addPayment,
  createCreditNote,
  createDeposit,
  createInvoiceFromQuote,
  createShareLink,
  deleteDraft,
  documentFacturX,
  documentPdf,
  DocumentError,
  duplicateDocument,
  finalizeDocument,
  getDocument,
  getSharedDocument,
  listDocuments,
  refuseQuote,
  cancelPayment,
  saveDraft,
  sharedPdf,
  signShared,
} from "@/server/documents";
import { ForbiddenError } from "@/lib/permissions";
import { vatNumberFromSiren } from "@/lib/company";
import { balanceDue, displayStatus, documentTotals, lineTotal, operationNature } from "@/lib/documents";
import {
  acceptInvitationInput,
  clientInput,
  documentDraftInput,
  identityInput,
  invitationInput,
  itemInput,
  paymentRecordInput,
  signUpInput,
} from "@/lib/validation";

async function company(name: string, email: string) {
  const { token } = await signUp(
    signUpInput.parse({ orgName: name, fullName: "Patron", email, password: "motdepasse-solide", timezone: "America/Guadeloupe" }),
  );
  const s = (await getSessionContext(token))!;
  return { orgId: s.orgId, userId: s.userId, permissions: s.permissions } as Ctx;
}

async function makeCompliant(ctx: Ctx) {
  await updateIdentity(
    ctx,
    identityInput.parse({
      name: "Froid Antilles",
      legalForm: "SARL",
      siret: "73282932000074",
      shareCapital: "5 000",
      registration: "RCS Pointe-à-Pitre 732 829 320",
      vatNumber: vatNumberFromSiren("732829320"),
      addressLine1: "ZI de Jarry, rue Alfred Lumière",
      postalCode: "97122",
      city: "Baie-Mahault",
      phone: "0590 26 00 00",
      insurerName: "Assurances Caraïbes",
      insurancePolicy: "DEC-2026-123",
      insuranceCoverage: "Guadeloupe",
    }),
  );
}

let owner: Ctx;
let other: Ctx;
let tech: Ctx;
let clientId: string;
let proClientId: string;
let rates: { normal: string; reduced: string };
let itemId: string;

function draft(type: "devis" | "facture", lines: object[], extra: object = {}) {
  return documentDraftInput.parse({ id: crypto.randomUUID(), type, clientId, lines, ...extra });
}

const line = (designation: string, qty: number, pu: number, taxRateId: string | null, extra: object = {}) => ({
  kind: "article",
  designation,
  quantityX1000: qty * 1000,
  unit: "u",
  unitPriceCents: pu,
  discountBp: 0,
  taxRateId,
  ...extra,
});

beforeAll(async () => {
  owner = await company("Froid Antilles", "d-owner@test.fr");
  other = await company("Autre", "d-other@test.fr");
  const { token } = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "d-tech@test.fr", permissions: ["clients.voir", "devis.voir", "devis.modifier"] }));
  const s = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  clientId = (
    await createClient(
      owner,
      clientInput.parse({ type: "particulier", lastName: "Durand", firstName: "Marie", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault", createSiteFromAddress: "on" }),
    )
  ).id;
  proClientId = (
    await createClient(owner, clientInput.parse({ type: "professionnel", companyName: "Hôtel Le Lagon", siret: "73282932000074", addressLine1: "Plage", postalCode: "97190", city: "Le Gosier" }))
  ).id;
  const { taxRates } = await getSettings(owner);
  rates = { normal: taxRates.find((r) => r.isDefault)!.id, reduced: taxRates.find((r) => r.requiresAttestation)!.id };
  itemId = (await createItem(owner, itemInput.parse({ kind: "produit", name: "Split 3,5 kW", unit: "u", pricingMode: "coef", purchasePrice: "700", coef: "1,5" }))).id;
});

describe("calculs", () => {
  it("total de ligne avec remise, TVA arrondie par taux", () => {
    expect(lineTotal({ kind: "article", quantityX1000: 2500, unitPriceCents: 2200, discountBp: 1000 })).toBe(4950);
    const t = documentTotals([
      { kind: "article", quantityX1000: 1000, unitPriceCents: 100000, discountBp: 0, taxRateBp: 850, unitCostCents: 70000 },
      { kind: "article", quantityX1000: 4000, unitPriceCents: 5500, discountBp: 0, taxRateBp: 210 },
      { kind: "section", quantityX1000: 0, unitPriceCents: 0, discountBp: 0, taxRateBp: 0 },
    ]);
    expect(t).toMatchObject({ totalHtCents: 122000, totalTaxCents: 8500 + 462, totalTtcCents: 130962, totalCostCents: 70000 });
    expect(operationNature(["produit", "main_oeuvre"])).toBe("Livraison de biens et prestation de services");
    expect(operationNature(["prestation"])).toBe("Prestation de services");
  });

  it("statuts affichés", () => {
    const base = { type: "facture" as const, status: "finalise" as const, validUntil: null, totalTtcCents: 1000, paidCents: 0, creditedCents: 0 };
    expect(displayStatus({ ...base, dueDate: "2026-01-01" }, "2026-02-01")).toBe("en_retard");
    expect(displayStatus({ ...base, dueDate: "2026-03-01", paidCents: 400 }, "2026-02-01")).toBe("partiel");
    expect(displayStatus({ ...base, dueDate: "2026-03-01", paidCents: 1000 }, "2026-02-01")).toBe("payee");
    expect(displayStatus({ ...base, dueDate: null, creditedCents: 1000 }, "2026-02-01")).toBe("annulee");
    expect(displayStatus({ ...base, type: "devis", validUntil: "2026-01-01", dueDate: null }, "2026-02-01")).toBe("expire");
    expect(balanceDue({ totalTtcCents: 1000, paidCents: 300, creditedCents: 200 })).toBe(500);
  });
});

describe("brouillon et conformité", () => {
  it("un brouillon n'a pas de numéro ; TVA et coût relus en base", async () => {
    const d = draft("devis", [line("Split 3,5 kW", 1, 105000, rates.reduced, { itemId }), { kind: "section", designation: "Main-d'œuvre", quantityX1000: 0, unit: "u", unitPriceCents: 0, discountBp: 0 }, line("Pose", 4, 5500, "00000000-0000-4000-8000-000000000000")]);
    await saveDraft(owner, d);
    const { doc, lines } = await getDocument(owner, d.id);
    expect(doc.number).toBeNull();
    expect(doc.status).toBe("brouillon");
    expect(doc.validUntil).not.toBeNull();
    expect(lines[0]).toMatchObject({ taxRateBp: 210, unitCostCents: 70000, itemKind: "produit" });
    expect(lines[2].taxRateBp).toBe(850); // taux inconnu → taux par défaut
    expect(doc.totalHtCents).toBe(105000 + 22000);
    // Idempotent
    await saveDraft(owner, d);
    expect((await getDocument(owner, d.id)).lines).toHaveLength(3);
  });

  it("validation refusée tant que les mentions obligatoires manquent", async () => {
    const d = draft("devis", [line("Pose", 1, 10000, rates.normal)]);
    await saveDraft(owner, d);
    const err = await finalizeDocument(owner, d.id).catch((e) => e);
    expect(err).toBeInstanceOf(DocumentError);
    expect(err.details.join(" ")).toContain("Assurance décennale");
    expect((await getDocument(owner, d.id)).doc.number).toBeNull();
  });

  it("droits : le technicien prépare un devis mais ne le valide pas, et ne voit pas les coûts", async () => {
    const d = draft("devis", [line("Split", 1, 105000, rates.normal, { itemId })]);
    await saveDraft(tech, d);
    expect((await getDocument(tech, d.id)).lines[0].unitCostCents).toBeNull();
    await expect(finalizeDocument(tech, d.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveDraft(tech, draft("facture", []))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listDocuments(tech, { family: "factures" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("isolation : une autre entreprise ne voit ni ne peut viser le client", async () => {
    await expect(saveDraft(other, documentDraftInput.parse({ id: crypto.randomUUID(), type: "devis", clientId, lines: [] }))).rejects.toThrow("introuvable");
    expect((await listDocuments(other, { family: "devis" })).rows).toEqual([]);
  });
});

describe("cycle complet : devis → signature → acompte → facture → règlements → avoir", () => {
  let quoteId: string;
  let quoteNumber: string;
  let depositId: string;
  let invoiceId: string;

  beforeAll(async () => {
    await makeCompliant(owner);
  });

  it("valide le devis : numéro continu, document figé", async () => {
    const d = draft("devis", [line("Split 3,5 kW", 1, 100000, rates.reduced, { itemId }), line("Pose et mise en service", 4, 5500, rates.reduced, { itemKind: "main_oeuvre" })], { subject: "Climatisation chambre" });
    quoteId = d.id;
    await saveDraft(owner, d);
    quoteNumber = (await finalizeDocument(owner, quoteId)).number;
    expect(quoteNumber).toMatch(/^DEV-\d{4}-0001$/);
    const { doc } = await getDocument(owner, quoteId);
    expect(doc.status).toBe("finalise");
    expect(doc.snapshotSha256).toMatch(/^[0-9a-f]{64}$/);
    await expect(saveDraft(owner, { ...d, lines: [] })).rejects.toBeInstanceOf(DocumentError);
    await expect(deleteDraft(owner, quoteId)).rejects.toBeInstanceOf(DocumentError);
    await expect(finalizeDocument(owner, quoteId)).rejects.toBeInstanceOf(DocumentError);
    // Le PDF du devis est généré, avec la mention de taux réduit à signer
    const { pdf } = await documentPdf(owner, quoteId);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("le second devis prend le numéro suivant ; un brouillon supprimé ne consomme pas de numéro", async () => {
    const tmp = draft("devis", [line("X", 1, 100, rates.normal)]);
    await saveDraft(owner, tmp);
    await deleteDraft(owner, tmp.id);
    const d2 = draft("devis", [line("Entretien", 1, 9000, rates.normal)]);
    await saveDraft(owner, d2);
    expect((await finalizeDocument(owner, d2.id)).number).toMatch(/-0002$/);
    await refuseQuote(owner, d2.id);
    expect((await getDocument(owner, d2.id)).display).toBe("refuse");
  });

  it("signature par le client depuis le lien reçu (avec la mention taux réduit)", async () => {
    const { token } = await createShareLink(owner, quoteId);
    const shared = await getSharedDocument(token);
    expect(shared).toMatchObject({ type: "devis", number: quoteNumber, needsAttestation: true, signature: null });
    expect(await getSharedDocument("x".repeat(32))).toBeNull();
    await signShared(token, { signerName: "Marie Durand", image: Buffer.from([0x89, 0x50]), attestation: true, ip: "1.2.3.4", userAgent: "test" });
    const { doc, signature, display } = await getDocument(owner, quoteId);
    expect(doc.status).toBe("accepte");
    expect(signature).toMatchObject({ signerName: "Marie Durand", via: "lien", attestationSigned: true });
    expect(display).toBe("accepte");
    await expect(signShared(token, { signerName: "Autre", image: null, attestation: false })).rejects.toBeInstanceOf(DocumentError);
    expect((await sharedPdf(token))?.pdf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("facture d'acompte de 30 % ventilée par taux", async () => {
    depositId = (await createDeposit(owner, quoteId, 30)).id;
    const { doc, lines } = await getDocument(owner, depositId);
    expect(doc.type).toBe("acompte");
    expect(lines).toHaveLength(1);
    expect(lines[0].totalHtCents).toBe(Math.round(122000 * 0.3));
    expect((await finalizeDocument(owner, depositId)).number).toMatch(/^ACP-\d{4}-0001$/);
    const dep = (await getDocument(owner, depositId)).doc;
    expect(dep.dueDate).not.toBeNull();
    await addPayment(owner, paymentRecordInput.parse({ documentId: depositId, paidOn: "2026-11-09", amount: String(dep.totalTtcCents / 100).replace(".", ","), method: "virement" }));
    expect((await getDocument(owner, depositId)).display).toBe("payee");
  });

  it("facture finale : lignes du devis moins l'acompte, mention d'attestation reprise", async () => {
    invoiceId = (await createInvoiceFromQuote(owner, quoteId)).id;
    expect((await createInvoiceFromQuote(owner, quoteId)).id).toBe(invoiceId); // pas de doublon
    const { doc, lines } = await getDocument(owner, invoiceId);
    expect(lines.filter((l) => l.kind === "deduction")).toHaveLength(1);
    expect(doc.totalHtCents).toBe(122000 - 36600);
    // Les lignes de déduction survivent à l'enregistrement du brouillon
    await saveDraft(
      owner,
      documentDraftInput.parse({
        id: invoiceId,
        type: "facture",
        clientId,
        purchaseOrderRef: "BC-778",
        lines: lines.filter((l) => l.kind !== "deduction").map((l) => ({ ...l, kind: l.kind as "article" })),
      }),
    );
    expect((await getDocument(owner, invoiceId)).doc.totalHtCents).toBe(122000 - 36600);
    expect((await finalizeDocument(owner, invoiceId)).number).toMatch(/^FAC-\d{4}-0001$/);
    const inv = (await getDocument(owner, invoiceId)).doc;
    const snap = inv.snapshot as { data: { mentions: string[]; attestation: string | null; extraDates: { label: string; value: string }[] }; facturx: string };
    expect(snap.data.attestation).toBeNull();
    expect(snap.data.mentions.join(" ")).toContain(`mention signée par le client sur le devis n° ${quoteNumber}`);
    expect(snap.data.mentions.join(" ")).toContain("Nature de l'opération : livraison de biens et prestation de services");
    expect(snap.data.extraDates.map((x) => x.label)).toEqual(["Date de la prestation", "Échéance", "Devis", "Votre commande"]);
    expect(snap.facturx).toContain("<ram:TypeCode>380</ram:TypeCode>");
    expect(snap.facturx).toContain('schemeID="0002">732829320<');
    expect(snap.facturx).toContain(`<ram:GrandTotalAmount>${(inv.totalTtcCents / 100).toFixed(2)}</ram:GrandTotalAmount>`);
    expect((await getDocument(owner, quoteId)).display).toBe("facture");
    // Le PDF de la facture contient le XML Factur-X en pièce jointe
    const { pdf } = await documentPdf(owner, invoiceId);
    expect(pdf.includes(Buffer.from("factur-x.xml"))).toBe(true);
    expect((await documentFacturX(owner, invoiceId)).xml).toBe(snap.facturx);
  });

  it("règlements : partiel puis solde ; impossible de dépasser le reste à payer", async () => {
    const inv = (await getDocument(owner, invoiceId)).doc;
    await addPayment(owner, paymentRecordInput.parse({ documentId: invoiceId, paidOn: "2026-11-10", amount: "100", method: "cheque", reference: "CHQ 1234" }));
    expect((await getDocument(owner, invoiceId)).display).toBe("partiel");
    await expect(
      addPayment(owner, paymentRecordInput.parse({ documentId: invoiceId, paidOn: "2026-11-10", amount: String(inv.totalTtcCents), method: "cheque" })),
    ).rejects.toBeInstanceOf(DocumentError);
    const { payments } = await getDocument(owner, invoiceId);
    // Un règlement ne se supprime pas : il s'annule (motif obligatoire), et reste visible.
    await expect(cancelPayment(owner, payments[0].id, " ")).rejects.toBeInstanceOf(DocumentError);
    await cancelPayment(owner, payments[0].id, "Chèque rejeté");
    const after = await getDocument(owner, invoiceId);
    expect(after.doc.paidCents).toBe(0);
    expect(after.payments[0]).toMatchObject({ cancelReason: "Chèque rejeté" });
    await expect(cancelPayment(owner, payments[0].id, "encore")).rejects.toBeInstanceOf(DocumentError);
  });

  it("avoir total : la facture est annulée, l'avoir est numéroté dans sa propre série", async () => {
    const creditId = (await createCreditNote(owner, invoiceId)).id;
    const { doc } = await getDocument(owner, creditId);
    expect(doc.type).toBe("avoir");
    expect((await finalizeDocument(owner, creditId)).number).toMatch(/^AV-\d{4}-0001$/);
    const credit = (await getDocument(owner, creditId)).doc;
    expect((credit.snapshot as { facturx: string }).facturx).toContain("<ram:TypeCode>381</ram:TypeCode>");
    expect((await getDocument(owner, invoiceId)).display).toBe("annulee");
    await expect(createCreditNote(owner, invoiceId)).rejects.toBeInstanceOf(DocumentError);
  });

  it("une facture exige l'adresse du client ; client professionnel : indemnité de 40 €", async () => {
    const d = documentDraftInput.parse({ id: crypto.randomUUID(), type: "facture", clientId: proClientId, lines: [line("Dépannage", 1, 12000, rates.normal, { itemKind: "prestation" })] });
    await saveDraft(owner, d);
    await finalizeDocument(owner, d.id);
    const snap = (await getDocument(owner, d.id)).doc.snapshot as { data: { mentions: string[]; client: { lines: string[] } } };
    expect(snap.data.mentions.join(" ")).toContain("40 €");
    expect(snap.data.client.lines).toContain("SIREN 732 829 320");
  });

  it("duplication d'un devis en nouveau brouillon", async () => {
    const { id } = await duplicateDocument(owner, quoteId);
    const { doc, lines } = await getDocument(owner, id);
    expect(doc).toMatchObject({ status: "brouillon", number: null, type: "devis" });
    expect(lines).toHaveLength(2);
  });

  it("signature sur place par l'entreprise", async () => {
    const d = draft("devis", [line("Entretien annuel", 1, 9000, rates.normal)]);
    await saveDraft(owner, d);
    await finalizeDocument(owner, d.id);
    await acceptQuote(owner, d.id, { signerName: "M. Client", image: null, attestation: false, via: "papier" });
    expect((await getDocument(owner, d.id)).signature?.via).toBe("papier");
  });

  it("listes et statuts", async () => {
    const { rows } = await listDocuments(owner, { family: "factures" });
    expect(rows.map((r) => r.type).sort()).toEqual(["acompte", "avoir", "facture", "facture"]);
    const devis = await listDocuments(owner, { family: "devis", q: "flamboy" });
    expect(devis.rows.length).toBe(0); // recherche par nom de client, numéro, objet
    expect((await listDocuments(owner, { family: "devis", q: "durand" })).rows.length).toBeGreaterThan(0);
  });
});
