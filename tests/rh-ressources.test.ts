/**
 * RH et ressources : pièces suivies, congés, coût horaire historisé, matériel et mises à
 * disposition (conflits, prochaine date libre), coût et rapport d'un membre et d'un matériel.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { createEmployee, createSubcontractor } from "@/server/team";
import {
  addMemberRate,
  cancelLeave,
  complianceAlerts,
  createLeave,
  decideLeave,
  leaveBalance,
  listLeaves,
  memberDocChecklist,
  personnelRegister,
  saveDoc,
  saveEmployeeProfile,
  setDocNotApplicable,
} from "@/server/hr";
import { BookingConflictError, listAssets, returnBooking, saveAsset, saveBooking } from "@/server/assets";
import { assetInsights, memberInsights } from "@/server/insights";
import { savePurchaseInvoice } from "@/server/purchases";
import { addJobCost, getJob } from "@/server/jobs";
import { createInvoiceFromQuote, finalizeDocument, saveDraft } from "@/server/documents";
import { getSettings, updateIdentity } from "@/server/settings";
import { finishIntervention, saveIntervention, saveReport, signIntervention, startIntervention } from "@/server/interventions";
import { withTenant } from "@/db";
import { interventions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { vatNumberFromSiren } from "@/lib/company";
import {
  assetInput,
  bookingInput,
  clientInput,
  complianceDocInput,
  documentDraftInput,
  employeeCreateInput,
  identityInput,
  interventionInput,
  jobCostInput,
  employeeProfileInput,
  leaveInput,
  memberRateInput,
  purchaseInvoiceInput,
  signUpInput,
  subcontractorInput,
} from "@/lib/validation";
import { addDays, localDate } from "@/lib/dates";
import { defaultExpiry, docStatus, leaveDaysX10, loadedHourlyCents, nextFreeStart, publicHolidays } from "@/lib/hr";

let owner: Ctx;
let tz: string;
let quoteId: string;
let techClient: string;

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Clim RH", fullName: "Patron RH", email: "rh-patron@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  tz = "America/Guadeloupe";
}, 60_000);

describe("règles", () => {
  it("décompte les congés en jours ouvrables, fériés des DOM compris", () => {
    expect(publicHolidays(2026, "America/Guadeloupe").get("2026-05-27")).toMatch(/Abolition/);
    expect(publicHolidays(2026, "Europe/Paris").has("2026-05-27")).toBe(false);
    // Lundi 25 au dimanche 31 mai 2026 : lundi de Pentecôte (25) et 27 mai fériés en Guadeloupe → 4 jours (mar, jeu, ven, sam)
    expect(leaveDaysX10("2026-05-25", "2026-05-31", { timeZone: "America/Guadeloupe" })).toBe(40);
    expect(leaveDaysX10("2026-05-25", "2026-05-31", { timeZone: "Europe/Paris" })).toBe(50);
    expect(leaveDaysX10("2026-12-21", "2026-12-22", { startHalf: true })).toBe(15);
  });
  it("calcule l'échéance, le statut et le coût chargé", () => {
    expect(defaultExpiry("urssaf_vigilance", "2026-07-01")).toBe("2026-12-31");
    expect(defaultExpiry("adc", "2024-09-08")).toBe("2029-09-07");
    expect(docStatus({ expiresOn: "2026-12-31", checkedOn: null, issuedOn: null, notApplicable: false }, "2026-12-18")).toBe("bientot");
    expect(docStatus({ expiresOn: "2026-12-01", checkedOn: null, issuedOn: null, notApplicable: false }, "2026-12-18")).toBe("expire");
    expect(loadedHourlyCents(1500, 4200, 2000)).toBe(2430);
  });
  it("trouve la prochaine date libre d'un matériel", () => {
    const b = [
      { id: "a", startOn: "2027-01-05", endOn: "2027-01-12", returnedOn: null },
      { id: "b", startOn: "2027-01-14", endOn: "2027-01-20", returnedOn: null },
    ];
    expect(nextFreeStart(b, "2027-01-08", 1)).toBe("2027-01-13");
    expect(nextFreeStart(b, "2027-01-08", 3)).toBe("2027-01-21");
  });
});

describe("salariés, documents et congés", () => {
  it("ajoute un salarié sans accès, suit ses pièces et ses congés", async () => {
    const { userId, token } = await createEmployee(owner, employeeCreateInput.parse({ fullName: "Jean Technicien", position: "Technicien", contractType: "cdi", hiredOn: "2025-03-01" }));
    expect(token).toBeNull();
    await saveEmployeeProfile(owner, userId, employeeProfileInput.parse({ fullName: "Jean Technicien", position: "Technicien", contractType: "cdi", hiredOn: "2025-03-01", weeklyHours: "35", drivesCompanyVehicle: "on", nationality: "Française", sex: "M" }));

    let list = await memberDocChecklist(owner, userId);
    expect(list.rows.filter((r) => r.expected).map((r) => r.type)).toEqual(["piece_identite", "visite_medicale", "aptitude_fluides", "habilitation_electrique", "carte_btp", "permis"]);
    expect(list.rows.every((r) => r.status === "manquant")).toBe(true);

    const today = localDate(tz);
    await saveDoc(owner, complianceDocInput.parse({ scope: "membre", userId, type: "piece_identite", checkedOn: today }));
    await saveDoc(
      owner,
      complianceDocInput.parse({ scope: "membre", userId, type: "habilitation_electrique", category: "B1V BR", issuedOn: addDays(today, -1080) }),
      { name: "habilitation.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 test") },
    );
    await setDocNotApplicable(owner, { scope: "membre", userId }, "carte_btp", true);
    list = await memberDocChecklist(owner, userId);
    const st = Object.fromEntries(list.rows.map((r) => [r.type, r.status]));
    expect(st).toMatchObject({ piece_identite: "ok", habilitation_electrique: "bientot", carte_btp: "non_concerne", permis: "manquant" });
    expect(list.rows.find((r) => r.type === "habilitation_electrique")?.doc?.hasFile).toBe(true);

    const alerts = await complianceAlerts(owner);
    expect(alerts.some((a) => a.ownerLabel === "Jean Technicien" && a.type === "habilitation_electrique" && a.status === "bientot")).toBe(true);
    expect(alerts.some((a) => a.ownerLabel === "Entreprise" && a.type === "adc")).toBe(true);

    // Le salarié demande, le bureau valide ; le solde suit.
    const self: Ctx = { orgId: owner.orgId, userId, permissions: ["interventions.realiser"] };
    const start = addDays(today, 30);
    const { id, status } = await createLeave(self, leaveInput.parse({ kind: "conges_payes", startOn: start, endOn: addDays(start, 6) }));
    expect(status).toBe("demande");
    await expect(createLeave(self, leaveInput.parse({ kind: "conges_payes", startOn: addDays(start, 2), endOn: addDays(start, 3) }))).rejects.toThrow(/déjà demandée/);
    await expect(decideLeave(self, id, true)).rejects.toThrow(/Accès refusé/);
    await decideLeave(owner, id, true);
    const mine = await listLeaves(self, { userId });
    expect(mine[0].status).toBe("acceptee");
    const bal = leaveBalance(300, mine, today, tz);
    expect(bal.takenX10 + bal.pendingX10).toBeGreaterThan(0);
    await cancelLeave(self, id);
    expect((await listLeaves(self, { userId }))[0].status).toBe("annulee");

    const reg = await personnelRegister(owner);
    expect(reg.rows.map((r) => r.name)).toContain("Jean Technicien");
  });
});

describe("matériel et chantiers", () => {
  it("refuse un double emploi, propose la date libre, impute le coût au chantier", async () => {
    await updateIdentity(
      owner,
      identityInput.parse({
        name: "Clim RH", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320",
        vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry", postalCode: "97122", city: "Baie-Mahault",
        insurerName: "Assur", insurancePolicy: "DEC-1", insuranceCoverage: "Guadeloupe",
      }),
    );
    const rate = (await getSettings(owner)).taxRates.find((r) => r.isDefault)!.id;
    const clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Dupont", addressLine1: "1 rue des Palmiers", postalCode: "97110", city: "Pointe-à-Pitre", createSiteFromAddress: "on" }))).id;
    const d = documentDraftInput.parse({
      id: crypto.randomUUID(),
      type: "devis",
      clientId,
      lines: [{ kind: "article", designation: "Pose clim", quantityX1000: 1000, unit: "u", unitPriceCents: 100000, discountBp: 0, taxRateId: rate }],
    });
    await saveDraft(owner, d);
    await finalizeDocument(owner, d.id);
    const docId = d.id;
    quoteId = docId;
    techClient = clientId;

    const { id: assetId } = await saveAsset(owner, assetInput.parse({ name: "Groupe électrogène 6 kVA", kind: "groupe_electrogene", dailyCost: "30" }));
    const today = localDate(tz);
    const b1 = await saveBooking(owner, bookingInput.parse({ assetId, documentId: docId, startOn: addDays(today, -2), endOn: addDays(today, 5) }));
    try {
      await saveBooking(owner, bookingInput.parse({ assetId, label: "Chantier Martin", startOn: addDays(today, 3), endOn: addDays(today, 4) }));
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(BookingConflictError);
      expect((err as BookingConflictError).nextFree).toBe(addDays(today, 6));
    }
    await saveBooking(owner, bookingInput.parse({ assetId, label: "Chantier Martin", startOn: addDays(today, 6), endOn: addDays(today, 8) }));
    // Prolonger le premier chantier au-delà : refusé, sauf en acceptant le conflit.
    const ext = { id: b1.id, assetId, documentId: docId, startOn: addDays(today, -2), endOn: addDays(today, 7) };
    await expect(saveBooking(owner, bookingInput.parse(ext))).rejects.toThrow(/décalerait/);
    await saveBooking(owner, bookingInput.parse({ ...ext, acceptConflict: "on" }));
    await saveBooking(owner, bookingInput.parse({ ...ext, endOn: addDays(today, 5) }));

    const { assets } = await listAssets(owner);
    expect(assets[0].availability).toMatchObject({ state: "sur_chantier", until: addDays(today, 5), nextStart: addDays(today, 6) });

    // Dépense affectée au groupe : visible dans sa rentabilité
    await savePurchaseInvoice(owner, purchaseInvoiceInput.parse({ newSupplierName: "Station Total", receiptKind: "ticket", invoiceDate: today, totalHt: "45", category: "outillage", assetId, expenseKind: "carburant" }));
    await returnBooking(owner, b1.id, today);
    const ins = await assetInsights(owner, assetId);
    expect(ins.totals.costCents).toBe(4500);
    expect(ins.totals.days).toBe(3);
    expect(ins.totals.revenueCents).toBe(9000);
    expect(ins.byKind[0]).toEqual({ kind: "carburant", cents: 4500 });

    const job = await getJob(owner, docId);
    expect(job.result.costs.equipmentCents).toBe(9000);
  });
});

describe("coût et rapport d'un membre", () => {
  it("historise le coût horaire et compte les heures payées", async () => {
    const { userId } = await createEmployee(owner, employeeCreateInput.parse({ fullName: "Marie Bureau", position: "Secrétaire", contractType: "cdi", hiredOn: "2024-01-01" }));
    await addMemberRate(owner, userId, memberRateInput.parse({ effectiveFrom: "2024-01-01", gross: "15", chargesRate: "42", leaveFundRate: "20" }));
    const { hourlyCostCents } = await addMemberRate(owner, userId, memberRateInput.parse({ effectiveFrom: addDays(localDate(tz), -40), hourlyCost: "26" }));
    expect(hourlyCostCents).toBe(2600);
    const ins = await memberInsights(owner, userId, "salarie");
    expect(ins.basis).toBe("contrat");
    expect(ins.currentHourlyCents).toBe(2600);
    expect(ins.totals.costCents).toBeGreaterThan(12 * 140 * 2430);

    const st = await createSubcontractor(owner, subcontractorInput.parse({ companyName: "Froid Sous-Traitance" }));
    await savePurchaseInvoice(owner, purchaseInvoiceInput.parse({ newSupplierName: "Froid Sous-Traitance", supplierNumber: "F-12", invoiceDate: localDate(tz), totalHt: "800", category: "sous_traitance", memberId: st.userId, expenseKind: "sous_traitance" }));
    const sti = await memberInsights(owner, st.userId, "sous_traitant");
    expect(sti.basis).toBe("heures");
    expect(sti.totals.costCents).toBe(80000);
  });

  it("rapporte sa part du chantier facturé, au prorata de ses heures", async () => {
    const { userId } = await createEmployee(owner, employeeCreateInput.parse({ fullName: "Paul Poseur", position: "Technicien", hiredOn: "2024-01-01" }));
    await addMemberRate(owner, userId, memberRateInput.parse({ effectiveFrom: "2024-01-01", hourlyCost: "25" }));
    for (const [who, hours] of [[userId, 3], [owner.userId, 1]] as const) {
      const iid = crypto.randomUUID();
      await saveIntervention(owner, interventionInput.parse({ id: iid, clientId: techClient, documentId: quoteId, type: "installation", title: "Pose", technicianIds: [who] }));
      await startIntervention(owner, iid);
      await saveReport(owner, { id: iid, report: "Pose.", recommendations: null, equipmentNotes: [] });
      await signIntervention(owner, iid, { signerName: null, image: null, clientAbsent: true });
      await finishIntervention(owner, iid);
      await withTenant(owner.orgId, async (tx) => {
        const [i] = await tx.select().from(interventions).where(eq(interventions.id, iid));
        await tx.update(interventions).set({ startedAt: new Date(+i.finishedAt! - hours * 3600_000) }).where(eq(interventions.id, iid));
      });
    }
    const inv = await createInvoiceFromQuote(owner, quoteId);
    await finalizeDocument(owner, inv.id);
    const ins = await memberInsights(owner, userId, "salarie");
    // 1 000 € HT facturés, 3 h sur 4 → 750 €
    expect(ins.totals.revenueCents).toBe(75000);
    expect(ins.basis).toBe("contrat");
    expect(ins.totals.siteMinutes).toBe(180);
    expect(ins.contributions[0]).toMatchObject({ revenueCents: 75000, minutes: 180 });
  });
});

describe("sous-traitance sur un chantier", () => {
  it("relie un coût de sous-traitance à un sous-traitant, visible sur le chantier et sur sa fiche", async () => {
    const st = await createSubcontractor(owner, subcontractorInput.parse({ companyName: "Carottage Antilles" }));
    await addJobCost(owner, jobCostInput.parse({ id: crypto.randomUUID(), documentId: quoteId, kind: "sous_traitance", on: localDate(tz), quantity: "2", unitCost: "150", userId: st.userId }));
    const job = await getJob(owner, quoteId);
    const line = job.manual.find((m) => m.userId === st.userId)!;
    expect(line.label).toBe("Sous-traitance (Carottage Antilles)");
    expect(line.totalCents).toBe(30000);
    const ins = await memberInsights(owner, st.userId, "sous_traitant");
    expect(ins.totals.costCents).toBe(30000);
    expect(ins.subcontracted[0]).toMatchObject({ documentId: quoteId, costCents: 30000, soldHtCents: 100000 });
    // Un salarié ne peut pas être désigné comme sous-traitant
    const { userId: emp } = await createEmployee(owner, employeeCreateInput.parse({ fullName: "Pas Sous-traitant" }));
    await expect(addJobCost(owner, jobCostInput.parse({ id: crypto.randomUUID(), documentId: quoteId, kind: "sous_traitance", on: localDate(tz), unitCost: "10", userId: emp }))).rejects.toThrow(/sous-traitant/);
  });
});
