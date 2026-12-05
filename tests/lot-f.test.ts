/**
 * Lot F : parc d'équipements + QR code, interventions (planning, rapport, photos, signature,
 * PDF verrouillé), fiche fluides CERFA 15497*04, registre des fluides et contrôles d'étanchéité.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { acceptInvitation, createInvitation } from "@/server/team";
import { updateIdentity } from "@/server/settings";
import { equipmentByQr, getEquipment, listEquipments, saveEquipment } from "@/server/equipments";
import {
  addPhoto,
  createInterventionShareLink,
  finishIntervention,
  getIntervention,
  InterventionError,
  interventionForPdf,
  jpegSize,
  listInterventions,
  saveFluidRecord,
  saveIntervention,
  saveReport,
  sharedInterventionPdfData,
  signIntervention,
  startIntervention,
} from "@/server/interventions";
import { annualReport, closeCylinder, fluidRegister, listCylinders, saveCylinder, updateFluidSettings, weighCylinder } from "@/server/fluids";
import { renderInterventionPdf } from "@/server/pdf/intervention";
import { ForbiddenError } from "@/lib/permissions";
import { vatNumberFromSiren } from "@/lib/company";
import { addMonths, FLUIDS, leakDueState, leakRule, nextLeakCheck, parseKg } from "@/lib/fluids";
import { utcToLocalInput, zonedToUtc } from "@/lib/dates";
import {
  acceptInvitationInput,
  clientInput,
  cylinderInput,
  equipmentInput,
  fluidRecordInput,
  fluidSettingsInput,
  identityInput,
  interventionInput,
  invitationInput,
  signUpInput,
} from "@/lib/validation";

describe("règles des contrôles d'étanchéité (UE 2024/573)", () => {
  const rule = (refrigerant: string, kg: number, extra: object = {}) => leakRule({ refrigerant, chargeGrams: Math.round(kg * 1000), ...extra });

  it("PRG des mélanges calculés depuis leurs composants", () => {
    const gwp = Object.fromEntries(FLUIDS.map((f) => [f.code, f.gwp]));
    expect(gwp.R410A).toBe(2087.5);
    expect(gwp.R454C).toBe(145.5);
    expect(gwp.R407C).toBe(1773.9);
    expect(gwp.R404A).toBe(3921.6);
  });

  it("HFC : seuils de 5, 50 et 500 t éq. CO2", () => {
    expect(rule("R32", 1.2).months).toBeNull(); // 0,81 t
    expect(rule("R32", 1.2).tco2e).toBe(0.81);
    expect(rule("R410A", 2.4).months).toBe(12); // 5,01 t
    expect(rule("R410A", 2.4, { leakDetection: true }).months).toBe(24);
    expect(rule("R410A", 25).months).toBe(6);
    const big = rule("R404A", 130);
    expect([big.months, big.detectionRequired]).toEqual([3, true]);
    expect(rule("R410A", 4, { hermeticallySealed: true }).months).toBeNull(); // 8,35 t scellé
    expect(rule("R410A", 5, { hermeticallySealed: true }).months).toBe(12); // 10,4 t
  });

  it("HFO en kg, HCFC dès 2 kg, fluides naturels exclus", () => {
    expect(rule("R1234yf", 0.8).months).toBeNull();
    expect(rule("R1234yf", 5).months).toBe(12);
    expect(rule("R1234yf", 1.5, { hermeticallySealed: true }).months).toBeNull();
    expect(rule("R22", 3).months).toBe(12);
    expect(rule("R22", 1.5).months).toBeNull();
    expect(rule("R290", 40).months).toBeNull();
    expect(leakRule({ refrigerant: "R999X", chargeGrams: 10000, customGwp: 1000 }).months).toBe(12);
    expect(leakRule({ refrigerant: "R999X", chargeGrams: 10000 }).months).toBeNull();
  });

  it("échéances : fuite réparée → contrôle de suivi dans le mois", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(nextLeakCheck("2026-03-10", 12, { found: false, repaired: false })).toBe("2027-03-10");
    expect(nextLeakCheck("2026-03-10", 12, { found: true, repaired: true })).toBe("2026-04-10");
    expect(nextLeakCheck("2026-03-10", 12, { found: true, repaired: false })).toBe("2026-03-10");
    expect(nextLeakCheck("2026-03-10", null, { found: false, repaired: false })).toBeNull();
    expect(leakDueState("2026-03-01", "2026-03-10")).toBe("retard");
    expect(leakDueState("2026-03-20", "2026-03-10")).toBe("bientot");
    expect(leakDueState(null, "2026-03-10", true)).toBe("fuite");
    expect(parseKg("1,25")).toBe(1250);
    expect(Number.isNaN(parseKg("abc"))).toBe(true);
  });

  it("heures du planning dans le fuseau de l'entreprise", () => {
    const at = zonedToUtc("2026-12-07T08:30", "America/Guadeloupe");
    expect(at.toISOString()).toBe("2026-12-07T12:30:00.000Z");
    expect(utcToLocalInput(at, "America/Guadeloupe")).toBe("2026-12-07T08:30");
    expect(zonedToUtc("2026-07-01T09:00", "Europe/Paris").toISOString()).toBe("2026-07-01T07:00:00.000Z");
  });
});

async function company(name: string, email: string) {
  const { token } = await signUp(signUpInput.parse({ orgName: name, fullName: "Patron", email, password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  return { orgId: s.orgId, userId: s.userId, permissions: s.permissions } as Ctx;
}

async function member(owner: Ctx, email: string, permissions: string[]): Promise<Ctx> {
  const { token } = await createInvitation(owner, invitationInput.parse({ fullName: email, email, permissions }));
  const s = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  return { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
}

/** Petit JPEG valide (1×1). */
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 1)]);

let owner: Ctx;
let other: Ctx;
let tech: Ctx;
let tech2: Ctx;
let clientId: string;
let siteId: string;
let splitId: string;
let gainableId: string;

beforeAll(async () => {
  owner = await company("Froid Antilles", "f-owner@test.fr");
  other = await company("Autre", "f-other@test.fr");
  tech = await member(owner, "f-tech@test.fr", ["clients.voir", "interventions.realiser", "parc.modifier"]);
  tech2 = await member(owner, "f-tech2@test.fr", ["clients.voir", "interventions.realiser"]);
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Froid Antilles", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320",
      vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry", postalCode: "97122", city: "Baie-Mahault",
      insurerName: "Assur", insurancePolicy: "DEC-1", insuranceCoverage: "Guadeloupe",
    }),
  );
  const c = await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Durand", firstName: "Marie", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault", createSiteFromAddress: "on" }));
  clientId = c.id;
  siteId = c.siteId!;
});

describe("parc d'équipements", () => {
  it("création, échéance calculée depuis la pose, isolation", async () => {
    splitId = crypto.randomUUID();
    await saveEquipment(owner, { ...equipmentInput.parse({ clientId, siteId, kind: "split_mural", brand: "Daikin", model: "FTXM35R", serial: "abc123", location: "Chambre", refrigerant: "R32", charge: "0,9", installedOn: "2024-05-02" }), id: splitId });
    gainableId = crypto.randomUUID();
    await saveEquipment(tech, { ...equipmentInput.parse({ clientId, siteId, kind: "gainable", brand: "Atlantic", refrigerant: "R410A", charge: "3", installedOn: "2025-01-15" }), id: gainableId });
    const split = await getEquipment(owner, splitId);
    expect(split.equipment.serial).toBe("ABC123");
    expect(split.equipment.nextLeakCheckOn).toBeNull(); // 0,61 t éq. CO2 : pas de contrôle périodique
    const gainable = await getEquipment(owner, gainableId);
    expect(gainable.rule.tco2e).toBe(6.263);
    expect(gainable.equipment.nextLeakCheckOn).toBe("2026-01-15");
    expect((await listEquipments(owner, { filter: "a-controler" })).rows.map((r) => r.id)).toEqual([gainableId]);
    await expect(getEquipment(other, splitId)).rejects.toThrow("introuvable");
    await expect(saveEquipment(tech2, { ...equipmentInput.parse({ clientId, kind: "autre" }), id: crypto.randomUUID() })).rejects.toBeInstanceOf(ForbiddenError);
    expect(() => equipmentInput.parse({ clientId, kind: "autre", refrigerant: "R999X", charge: "2" })).toThrow("PRG");
  });

  it("page du QR code : l'appareil sans les données du client", async () => {
    const { equipment } = await getEquipment(owner, gainableId);
    const pub = await equipmentByQr(equipment.qrToken);
    expect(pub?.brand).toBe("Atlantic");
    expect(pub?.company.name).toBe("Froid Antilles");
    expect(JSON.stringify(pub)).not.toContain("Durand");
    expect(JSON.stringify(pub)).not.toContain("Flamboyants");
    expect(await equipmentByQr("inexistant123")).toBeNull();
  });
});

describe("intervention : planning, rapport, fiche fluides, clôture", () => {
  let id: string;
  let cylNew: string;
  let cylRec: string;

  it("planification et visibilité par technicien", async () => {
    id = crypto.randomUUID();
    await saveIntervention(
      owner,
      interventionInput.parse({ id, clientId, siteId, type: "controle_etancheite", title: "Contrôle annuel gainable", start: "2026-12-07T08:30", durationMinutes: "90", technicianIds: [tech.userId], equipmentIds: [gainableId] }),
    );
    const mine = await listInterventions(tech, { from: new Date("2026-12-07T00:00:00Z"), to: new Date("2026-12-14T00:00:00Z") });
    expect(mine.map((i) => [i.id, i.scheduledStart?.toISOString(), i.technicians.map((t) => t.id)])).toEqual([[id, "2026-12-07T12:30:00.000Z", [tech.userId]]]);
    expect(await listInterventions(tech2)).toEqual([]);
    await expect(getIntervention(tech2, id)).rejects.toThrow("introuvable");
    await expect(getIntervention(other, id)).rejects.toThrow("introuvable");
    // Un technicien crée un dépannage imprévu : toujours à son nom
    const own = crypto.randomUUID();
    await saveIntervention(tech2, interventionInput.parse({ id: own, clientId, type: "depannage", title: "Ne refroidit plus", technicianIds: [tech.userId] }));
    expect((await getIntervention(tech2, own)).technicians.map((t) => t.id)).toEqual([tech2.userId]);
  });

  it("bouteilles du registre", async () => {
    cylNew = crypto.randomUUID();
    cylRec = crypto.randomUUID();
    await saveCylinder(owner, { ...cylinderInput.parse({ identifier: "B-410-01", refrigerant: "R410A", kind: "neuve", capacity: "11,3", content: "11,3", receivedOn: "2026-11-02", reference: "BL-778" }), id: cylNew });
    await saveCylinder(owner, { ...cylinderInput.parse({ identifier: "REC-01", refrigerant: "R410A", kind: "recuperation", receivedOn: "2026-11-02" }), id: cylRec });
    await expect(saveCylinder(owner, { ...cylinderInput.parse({ identifier: "B-410-01", refrigerant: "R32", kind: "neuve", receivedOn: "2026-11-02" }), id: crypto.randomUUID() })).rejects.toThrow("déjà");
    await expect(listCylinders(tech)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("saisie terrain : rapport, photo, fiche CERFA, signature", async () => {
    await startIntervention(tech, id);
    await saveReport(tech, { id, report: "Contrôle au détecteur électronique. Fuite sur raccord flare UI, raccord refait, tirage au vide.", recommendations: "Nettoyer les filtres tous les mois.", equipmentNotes: [{ equipmentId: gainableId, note: "Raccord refait" }] });
    await addPhoto(tech, { id: crypto.randomUUID(), interventionId: id, data: JPEG, caption: "Raccord" });
    await expect(addPhoto(tech, { id: crypto.randomUUID(), interventionId: id, data: Buffer.from("pas une image"), caption: null })).rejects.toBeInstanceOf(InterventionError);
    expect(jpegSize(JPEG)).toEqual({ width: 1, height: 1 });
    await expect(
      saveFluidRecord(tech, fluidRecordInput.parse({ interventionId: id, equipmentId: gainableId, natures: ["controle_periodique"], chargedVirgin: "0,5", chargeCylinderId: crypto.randomUUID() })),
    ).rejects.toThrow("Bouteille");
    await saveFluidRecord(
      tech,
      fluidRecordInput.parse({
        interventionId: id,
        equipmentId: gainableId,
        natures: ["controle_periodique", "maintenance"],
        leakFound: "on",
        leakLocation: "Raccord flare unité intérieure",
        leakRepaired: "on",
        chargedVirgin: "0,45",
        chargeCylinderId: cylNew,
        recoveredTreatment: "0,2",
        recoveryCylinderId: cylRec,
        bsffNumber: "TD-2026-0042",
      }),
    );
    await expect(finishIntervention(tech, id)).rejects.toThrow("attestation de capacité");
    await expect(signIntervention(tech, id, { signerName: "Marie Durand", image: Buffer.from("x"), clientAbsent: false })).rejects.toThrow("Signature");
    await signIntervention(tech, id, { signerName: "Marie Durand", image: PNG, clientAbsent: false });
    await expect(updateFluidSettings(tech, fluidSettingsInput.parse({}))).rejects.toBeInstanceOf(ForbiddenError);
    await updateFluidSettings(owner, fluidSettingsInput.parse({ fluidCapacityCertificate: "AC-971-0042", fluidCertificateBody: "Bureau Veritas", leakDetectorId: "TIF-XP1-889", leakDetectorCheckedOn: "2026-06-01" }));
  });

  it("clôture : numéro, parc, registre, verrouillage, PDF", async () => {
    const { number } = await finishIntervention(tech, id);
    expect(number).toMatch(/^INT-\d{4}-0001$/);
    const d = await getIntervention(owner, id);
    expect(d.intervention.status).toBe("terminee");
    expect(d.canFill).toBe(false);
    await expect(saveReport(tech, { id, report: "modifié", recommendations: null, equipmentNotes: [] })).rejects.toThrow("verrouillé");
    await expect(addPhoto(tech, { id: crypto.randomUUID(), interventionId: id, data: JPEG, caption: null })).rejects.toThrow("verrouillé");

    const g = (await getEquipment(owner, gainableId)).equipment;
    expect(g.leakOpen).toBe(false);
    expect(g.lastLeakCheckOn).toBe(d.intervention.finishedAt && utcToLocalInput(d.intervention.finishedAt, "America/Guadeloupe").slice(0, 10));
    expect(g.nextLeakCheckOn).toBe(addMonths(g.lastLeakCheckOn!, 1)); // fuite réparée : contrôle de suivi

    const cyl = await listCylinders(owner);
    expect(cyl.find((c) => c.id === cylNew)?.contentGrams).toBe(11300 - 450);
    expect(cyl.find((c) => c.id === cylRec)?.contentGrams).toBe(200);
    const year = Number(g.lastLeakCheckOn!.slice(0, 4));
    const reg = await fluidRegister(owner, { year });
    expect(reg.map((m) => [m.kind, m.quality, m.grams, m.interventionNumber ?? null]).sort()).toEqual(
      [
        ["achat", "vierge", 11300, null],
        ["charge", "vierge", 450, number],
        ["recuperation", "dechet", 200, number],
      ].sort(),
    );

    const pdf = await interventionForPdf(owner, id);
    expect(pdf.snapshot.cerfa[0].operator.certificate).toBe("AC-971-0042");
    expect(pdf.snapshot.cerfa[0].holder.identifier).toBe("Particulier : DURAND Marie");
    expect(pdf.snapshot.cerfa[0].equipment.tco2e).toBe("6,26 t éq. CO2");
    expect(pdf.snapshot.cerfa[0].periodicity).toBe("12 mois");
    expect(pdf.photos.size).toBe(1);
    const buf = await renderInterventionPdf(pdf.snapshot, pdf.sha256, pdf.photos);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    const token = await createInterventionShareLink(owner, id);
    expect((await sharedInterventionPdfData(token))?.sha256).toBe(pdf.sha256);
    expect(await sharedInterventionPdfData("z".repeat(32))).toBeNull();
  });

  it("bilan annuel et bouteilles", async () => {
    const year = Number((await getEquipment(owner, gainableId)).equipment.lastLeakCheckOn!.slice(0, 4));
    await weighCylinder(owner, { id: cylNew, content: 10800, on: `${year}-12-20`, note: null });
    await expect(closeCylinder(owner, { id: cylNew, returnedOn: `${year}-12-21`, returnReference: null, status: "vide" })).rejects.toThrow("Il reste");
    await closeCylinder(owner, { id: cylRec, returnedOn: `${year}-12-22`, returnReference: "BSFF-77", status: "rendue" });
    const [r410] = await annualReport(owner, year);
    expect(r410).toMatchObject({
      refrigerant: "R410A",
      stockStart: { vierge: 0, dechet: 0 },
      purchased: 11300,
      charged: { vierge: 450, recycle: 0, regenere: 0 },
      recovered: { traitement: 200, reutilisation: 0 },
      returned: { vierge: 0, dechet: 200 },
      adjustments: -50,
      stockEnd: { vierge: 10800, dechet: 0 },
    });
    expect(await annualReport(other, year)).toEqual([]);
  });

  it("clôture refusée sans rapport ni signature", async () => {
    const id2 = crypto.randomUUID();
    await saveIntervention(owner, interventionInput.parse({ id: id2, clientId, type: "entretien", title: "Entretien", technicianIds: [tech.userId], equipmentIds: [splitId] }));
    await expect(finishIntervention(tech, id2)).rejects.toThrow("rapport");
    await saveReport(tech, { id: id2, report: "Nettoyage filtres et batterie.", recommendations: null, equipmentNotes: [] });
    await expect(finishIntervention(tech, id2)).rejects.toThrow("signer");
    await signIntervention(tech, id2, { signerName: null, image: null, clientAbsent: true });
    expect((await finishIntervention(tech, id2)).number).toMatch(/-0002$/);
    expect((await getEquipment(owner, splitId)).history.length).toBe(1);
  });
});
