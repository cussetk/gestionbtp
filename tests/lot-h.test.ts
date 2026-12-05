/**
 * Lot H : contrats d'entretien (visites, facture périodique en brouillon) et opportunités de relance.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { documents, organizations } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { acceptInvitation, createInvitation } from "@/server/team";
import { getSettings, updateIdentity } from "@/server/settings";
import { finalizeDocument, getDocument, saveDraft } from "@/server/documents";
import { saveEquipment } from "@/server/equipments";
import { finishIntervention, saveIntervention, saveReport, signIntervention } from "@/server/interventions";
import { effectiveEnd, getContract, listContracts, prepareContractInvoice, saveContract, terminateContract } from "@/server/contracts";
import { getOpportunitySettings, listOpportunities, prepareMessage, recordAction, updateOpportunitySettings } from "@/server/opportunities";
import { fillTemplate, templateFor } from "@/lib/opportunities";
import { addMonths } from "@/lib/fluids";
import { localDate, addDays } from "@/lib/dates";
import { ForbiddenError } from "@/lib/permissions";
import { vatNumberFromSiren } from "@/lib/company";
import {
  acceptInvitationInput,
  clientInput,
  contractInput,
  documentDraftInput,
  equipmentInput,
  identityInput,
  interventionInput,
  invitationInput,
  opportunitySettingsInput,
  signUpInput,
} from "@/lib/validation";

describe("modèles de messages", () => {
  it("remplit les champs et nettoie les vides", () => {
    expect(fillTemplate("Bonjour {prenom}, ici {entreprise} ({appareils}).", { prenom: "Marie", entreprise: "Froid Antilles", appareils: "" })).toBe("Bonjour Marie, ici Froid Antilles.");
    expect(templateFor("devis", { devis: "Coucou {prenom}" })).toBe("Coucou {prenom}");
    expect(templateFor("devis", { devis: "  " })).toContain("{numero}");
    expect(effectiveEnd({ endOn: "2025-03-01", tacitRenewal: true }, "2026-12-05")).toBe("2027-03-01");
    expect(effectiveEnd({ endOn: "2025-03-01", tacitRenewal: false }, "2026-12-05")).toBe("2025-03-01");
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
let clientId: string;
let siteId: string;
let today: string;
let inContract: string;
let alone: string;
let rate: string;
let contractId: string;

beforeAll(async () => {
  owner = await company("Froid Antilles", "h-owner@test.fr");
  other = await company("Autre", "h-other@test.fr");
  const { token } = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "h-tech@test.fr", permissions: ["clients.voir", "interventions.realiser"] }));
  const s = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Froid Antilles", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320",
      vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry", postalCode: "97122", city: "Baie-Mahault", phone: "0590 11 22 33",
      insurerName: "Assur", insurancePolicy: "DEC-1", insuranceCoverage: "Guadeloupe",
    }),
  );
  rate = (await getSettings(owner)).taxRates.find((r) => r.isDefault)!.id;
  const c = await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Durand", firstName: "Marie", phone: "0690 12 34 56", email: "marie@exemple.fr", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault", createSiteFromAddress: "on" }));
  clientId = c.id;
  siteId = c.siteId!;
  today = await withTenant(owner.orgId, async (tx) => localDate((await tx.select({ tz: organizations.timezone }).from(organizations))[0].tz));
  inContract = crypto.randomUUID();
  alone = crypto.randomUUID();
  await saveEquipment(owner, { ...equipmentInput.parse({ clientId, siteId, kind: "split_mural", brand: "Daikin", model: "Salon", refrigerant: "R32", charge: "0,9", installedOn: "2024-01-10" }), id: inContract });
  await saveEquipment(owner, { ...equipmentInput.parse({ clientId, siteId, kind: "split_mural", brand: "Atlantic", model: "Chambre", refrigerant: "R32", charge: "0,8", installedOn: "2024-03-02" }), id: alone });
});

describe("contrats d'entretien", () => {
  it("création, visite due, droits", async () => {
    contractId = crypto.randomUUID();
    await saveContract(owner, { ...contractInput.parse({ clientId, siteId, title: "Entretien annuel salon", startOn: "2026-01-15", tacitRenewal: "on", visitEveryMonths: "12", billing: "periodique", price: "150", billEveryMonths: "12", taxRateId: rate, equipmentIds: [inContract] }), id: contractId });
    expect(() => contractInput.parse({ clientId, title: "X", startOn: "2026-01-15", visitEveryMonths: "12", billing: "periodique", billEveryMonths: "12" })).toThrow("prix");
    const { rows, counts } = await listContracts(owner, { filter: "visites" });
    expect(rows.map((r) => r.id)).toEqual([contractId]);
    expect(counts).toEqual({ visites: 1, factures: 1 });
    await expect(listContracts(tech)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getContract(other, contractId)).rejects.toThrow("introuvable");
  });

  it("la visite terminée recalcule la prochaine", async () => {
    const iid = crypto.randomUUID();
    await saveIntervention(owner, interventionInput.parse({ id: iid, clientId, siteId, contractId, type: "entretien", title: "Visite d'entretien", technicianIds: [owner.userId], equipmentIds: [inContract] }));
    expect((await listContracts(owner, { filter: "visites" })).rows).toEqual([]); // visite planifiée
    await saveReport(owner, { id: iid, report: "Nettoyage filtres et batterie.", recommendations: null, equipmentNotes: [] });
    await signIntervention(owner, iid, { signerName: null, image: null, clientAbsent: true });
    await finishIntervention(owner, iid);
    const { contract, visits } = await getContract(owner, contractId);
    expect([contract.lastVisitOn, contract.nextVisitOn]).toEqual([today, addMonths(today, 12)]);
    expect(visits.map((v) => v.status)).toEqual(["terminee"]);
    await expect(saveIntervention(owner, interventionInput.parse({ id: crypto.randomUUID(), clientId: (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Autre", addressLine1: "1 rue", postalCode: "97110", city: "Pointe-à-Pitre" }))).id, contractId, type: "entretien", title: "X" }))).rejects.toThrow("contrat");
  });

  it("facture de la période préparée en brouillon, une seule fois", async () => {
    const a = await prepareContractInvoice(owner, contractId);
    expect(a.created).toBe(true);
    const b = await prepareContractInvoice(owner, contractId);
    expect(b).toEqual({ documentId: a.documentId, created: false });
    const d = await getDocument(owner, a.documentId);
    expect(d.doc.status).toBe("brouillon");
    expect(d.doc.totalHtCents).toBe(15000);
    expect(d.lines[0].description).toBe("Période du 15 janvier 2026 au 14 janvier 2027");
    const { contract, invoices } = await getContract(owner, contractId);
    expect(contract.nextInvoiceOn).toBe("2027-01-15");
    expect(invoices.map((i) => i.id)).toEqual([a.documentId]);
    expect((await listContracts(owner, { filter: "a-facturer" })).rows).toEqual([]);
  });
});

describe("opportunités et relances", () => {
  let quoteId: string;
  let invoiceId: string;

  beforeAll(async () => {
    const line = { kind: "article" as const, designation: "Entretien", quantityX1000: 1000, unit: "forfait" as const, unitPriceCents: 12000, discountBp: 0, taxRateId: rate };
    const q = documentDraftInput.parse({ id: crypto.randomUUID(), type: "devis", clientId, lines: [line] });
    quoteId = q.id;
    await saveDraft(owner, q);
    await finalizeDocument(owner, quoteId);
    const f = documentDraftInput.parse({ id: crypto.randomUUID(), type: "facture", clientId, lines: [line] });
    invoiceId = f.id;
    await saveDraft(owner, f);
    await finalizeDocument(owner, invoiceId);
    await withTenant(owner.orgId, async (tx) => {
      await tx.update(documents).set({ issueDate: addDays(today, -10) }).where(eq(documents.id, quoteId));
      await tx.update(documents).set({ dueDate: addDays(today, -3) }).where(eq(documents.id, invoiceId));
    });
  });

  it("repère entretien, devis sans réponse et impayé (sans les appareils sous contrat)", async () => {
    await expect(listOpportunities(tech)).rejects.toBeInstanceOf(ForbiddenError);
    const { items } = await listOpportunities(owner);
    expect(items.map((i) => i.kind).sort()).toEqual(["devis", "entretien", "impaye"]);
    const ent = items.find((i) => i.kind === "entretien")!;
    expect(ent.detail).toContain("Atlantic Chambre");
    expect(ent.detail).not.toContain("Daikin");
    expect(ent.message).toMatch(/^Bonjour Marie, ici Froid Antilles\. Votre climatisation \(Atlantic Chambre\) n'a pas été entretenue depuis \d+ mois/);
    const imp = items.find((i) => i.kind === "impaye")!;
    expect(imp.message).toContain("130,20 €"); // 120 HT + TVA 8,5 %
    expect(imp.needsLink).toBe(true);
    expect((await listOpportunities(other)).items).toEqual([]);
  });

  it("message avec lien, envoi noté, relance suivante", async () => {
    const { message } = await prepareMessage(owner, "devis", quoteId);
    expect(message).toMatch(/Le devis : __ORIGIN__\/d\/[A-Za-z0-9_-]{20,}$/);
    await recordAction(owner, { kind: "devis", refId: quoteId, action: "envoye", channel: "whatsapp" });
    await recordAction(owner, { kind: "entretien", refId: siteId, action: "ignore", channel: null });
    const { items } = await listOpportunities(owner);
    expect(items.map((i) => i.kind)).toEqual(["impaye"]);
  });

  it("réglages : délais et modèles", async () => {
    await updateOpportunitySettings(owner, opportunitySettingsInput.parse({ maintenanceReminderMonths: "6", quoteFollowUpDays: "15", unpaidReminderDays: "5", templates: { impaye: "Petit rappel {prenom} : {montant} pour {numero}.", devis: "" } }));
    const s = await getOpportunitySettings(owner);
    expect(s).toMatchObject({ maintenanceReminderMonths: 6, quoteFollowUpDays: 15, unpaidReminderDays: 5, templates: { impaye: "Petit rappel {prenom} : {montant} pour {numero}." } });
    const { items } = await listOpportunities(owner);
    expect(items.find((i) => i.kind === "impaye")!.message).toMatch(/^Petit rappel Marie : 130,20 € pour FAC-\d{4}-0001\.$/);
  });

  it("contrat sans tacite reconduction à renouveler", async () => {
    const id = crypto.randomUUID();
    await saveContract(owner, { ...contractInput.parse({ clientId, title: "Contrat 1 an", startOn: addDays(today, -340), endOn: addDays(today, 20), visitEveryMonths: "12", billing: "aucune", billEveryMonths: "12" }), id });
    const { items } = await listOpportunities(owner);
    expect(items.find((i) => i.kind === "contrat")?.refId).toBe(id);
    await terminateContract(owner, id);
    expect((await listOpportunities(owner)).items.some((i) => i.kind === "contrat")).toBe(false);
  });
});
