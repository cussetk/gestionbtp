/**
 * Reprise de l'historique EBP, de bout en bout : brouillon, rapprochement des clients, documents en
 * lecture seule, parc, contrats, relances, trésorerie, comptabilité, nouvel import et annulation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, getClient, listClients, type Ctx } from "@/server/clients";
import { updateIdentity } from "@/server/settings";
import {
  acceptQuote,
  addPayment,
  createInvoiceFromQuote,
  createShareLink,
  documentPdf,
  DocumentError,
  getDocument,
  listDocuments,
} from "@/server/documents";
import {
  applyHistoryImport,
  cancelHistoryImport,
  createHistoryDraft,
  getHistoryImport,
  historyDefaults,
  HistoryImportError,
  snapRate,
} from "@/server/history-import";
import { listEquipments } from "@/server/equipments";
import { listContracts } from "@/server/contracts";
import { listOpportunities } from "@/server/opportunities";
import { getTreasury } from "@/server/treasury";
import { exportFec } from "@/server/accounting";
import { salesFigures } from "@/server/dashboard";
import { getPipeline } from "@/server/pipeline";
import { detectHistHeaderRow, guessHistMapping, readHistory } from "@/lib/history-import";
import { vatNumberFromSiren } from "@/lib/company";
import { ForbiddenError } from "@/lib/permissions";
import { acceptInvitation, createInvitation } from "@/server/team";
import { acceptInvitationInput, clientInput, identityInput, invitationInput, paymentRecordInput, signUpInput } from "@/lib/validation";

let owner: Ctx;
let tech: Ctx;
let existingClientId: string;

/** Export EBP « détaillé » : une ligne par article, totaux du document répétés. */
function ebpExport(year: number) {
  return [
    ["Liste des documents de vente"],
    ["Type", "N° pièce", "Date", "Code client", "Nom", "Adresse", "Code postal", "Ville", "Téléphone", "Désignation", "Qté", "PU HT", "Montant HT", "Taux TVA", "Total HT", "Total TTC", "Reste dû", "État"],
    ["Facture", `FA${year}01`, `12/01/${year}`, "CL0001", "M. DURAND Marie", "12 rue des Flamboyants", "97122", "Baie-Mahault", "0690 11 22 33", "Fourniture et pose split Daikin 12000 BTU R32", "2", "1 500,00", "3 000,00", "8,5", "3 000,00", "3 255,00", "0,00", "Soldée"],
    ["Facture", `FA${year}02`, `15/02/${year}`, "CL0002", "SARL Hôtel des Îles", "Route de la plage", "97190", "Le Gosier", "", "Entretien annuel 6 cassettes", "1", "900,00", "900,00", "8,5", "900,00", "976,50", "976,50", "Non réglée"],
    ["Facture", `FA${year}03`, `20/02/${year - 1}`, "CL0002", "SARL Hôtel des Îles", "Route de la plage", "97190", "Le Gosier", "", "Entretien annuel 6 cassettes", "1", "850,00", "850,00", "8,5", "850,00", "922,25", "0,00", "Soldée"],
    ["Avoir", `AV${year}01`, `16/02/${year}`, "CL0002", "SARL Hôtel des Îles", "", "", "", "", "Geste commercial", "1", "-100,00", "-100,00", "8,5", "-100,00", "-108,50", "", ""],
    ["Devis", `DE${year}10`, `01/03/${year}`, "CL0003", "Paul Martin", "", "", "", "", "Gainable Mitsubishi 7,1 kW", "1", "6 000,00", "6 000,00", "8,5", "6 000,00", "6 510,00", "", "Accepté"],
    ["Devis", `DE${year}11`, `05/03/${year}`, "CL0001", "M. DURAND Marie", "", "", "", "", "Split chambre 9000 BTU", "1", "1 200,00", "1 200,00", "8,5", "1 200,00", "1 302,00", "", "Transformé en facture"],
    ["Facture d'acompte", `AC${year}01`, `06/03/${year}`, "CL0003", "Paul Martin", "", "", "", "", "Acompte 30 %", "1", "1 800,00", "1 800,00", "8,5", "1 800,00", "1 953,00", "", ""],
  ];
}

async function draftFrom(rows: unknown[][]) {
  const d = await historyDefaults(owner);
  const h = detectHistHeaderRow(rows);
  const read = readHistory(rows, h, guessHistMapping(rows[h]), { ...d, defaultType: "facture", unknownPaidAsPaid: true, closeOldQuotes: true });
  return createHistoryDraft(owner, { source: "EBP", fileName: "export.csv", docs: read.docs, skipped: read.skipped });
}

const year = 2026;
let importId: string;

beforeAll(async () => {
  const { token } = await signUp(
    signUpInput.parse({ orgName: "Clim Reprise", fullName: "Patron", email: "rep-owner@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }),
  );
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Clim Reprise",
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
      insurancePolicy: "DEC-1",
      insuranceCoverage: "Guadeloupe",
    }),
  );
  const inv = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "rep-tech@test.fr", permissions: ["clients.voir", "factures.voir"] }));
  const t = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: t.orgId, userId: t.userId, permissions: t.permissions };
  // Client déjà saisi dans ClimTerrain : doit être reconnu (nom écrit autrement).
  existingClientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Martin", firstName: "Paul", phone: "0690 99 88 77" }))).id;
});

describe("reprise EBP", () => {
  it("réservée aux personnes qui gèrent les réglages", async () => {
    await expect(draftFrom(ebpExport(year))).resolves.toBeTruthy();
    await expect(historyDefaults(tech)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("prépare un brouillon : clients rapprochés, acompte écarté, parc et contrats proposés", async () => {
    importId = (await draftFrom(ebpExport(year))).id;
    const r = await getHistoryImport(owner, importId);
    expect(r.status).toBe("brouillon");
    expect(r.docs.map((d) => d.number)).toEqual([`FA${year}01`, `FA${year}02`, `FA${year}03`, `AV${year}01`, `DE${year}10`, `DE${year}11`]);
    expect(r.docs.every((d) => !d.duplicate)).toBe(true);
    expect(r.skipped.map((s) => s.reason)).toEqual([expect.stringContaining("acompte")]);
    const martin = r.clients.find((c) => c.ref === "CL0003")!;
    expect(martin).toMatchObject({ matchId: existingClientId, matchedBy: "nom" });
    expect(r.clients.find((c) => c.ref === "CL0002")!.identity.type).toBe("professionnel");
    expect(r.equipments).toEqual([expect.objectContaining({ docNumber: `FA${year}01`, kind: "split_mural", brand: "Daikin", quantity: 2, powerKw: "3,5" })]);
    expect(r.contracts).toEqual([
      expect.objectContaining({ clientKey: "ref:cl0002", lastVisitOn: `${year}-02-15`, visitEveryMonths: 12, nextVisitOn: `${year + 1}-02-15`, priceCents: 90000, existingId: null }),
    ]);
  });

  it("reprend documents, clients, parc et contrats après validation", async () => {
    const r = await getHistoryImport(owner, importId);
    const summary = await applyHistoryImport(owner, {
      importId,
      docs: r.docs.map((d) => d.key),
      newClients: [],
      equipments: r.equipments.map((e) => e.key),
      contracts: r.contracts.map((c) => ({ key: c.key, visitEveryMonths: c.visitEveryMonths, nextVisitOn: c.nextVisitOn })),
    });
    expect(summary).toMatchObject({ documents: 6, factures: 3, devis: 2, avoirs: 1, clientsCreated: 2, clientsMatched: 1, equipments: 2, contractsCreated: 1 });
    await expect(applyHistoryImport(owner, { importId, docs: [], newClients: [], equipments: [], contracts: [] })).rejects.toBeInstanceOf(HistoryImportError);

    // Clients : code EBP, adresse, lieu d'intervention
    const durand = (await listClients(owner, { q: "durand" })).find((c) => c.lastName === "DURAND")!;
    const { client, sites } = await getClient(owner, durand.id);
    expect(client).toMatchObject({ firstName: "Marie", externalRef: "CL0001", phone: "0690112233", city: "Baie-Mahault" });
    expect(sites).toHaveLength(1);
    expect((await getClient(owner, existingClientId)).client.externalRef).toBe("CL0003");

    // Factures : numéros d'origine, totaux, règlements de l'ancien logiciel
    const list = (await listDocuments(owner, { family: "factures" })).rows;
    const fa1 = list.find((d) => d.number === `FA${year}01`)!;
    expect(fa1).toMatchObject({ totalHtCents: 300000, totalTtcCents: 325500, paidCents: 325500, importSource: "EBP", display: "payee" });
    const fa2 = list.find((d) => d.number === `FA${year}02`)!;
    expect(fa2).toMatchObject({ paidCents: 0, display: "en_retard" });
    expect(list.find((d) => d.number === `AV${year}01`)).toMatchObject({ type: "avoir", totalHtCents: 10000, totalTtcCents: 10850 });
    const det = await getDocument(owner, fa1.id);
    expect(det.doc).toMatchObject({ status: "finalise", importedPaidCents: 325500, issueDate: `${year}-01-12` });
    expect(det.lines).toEqual([expect.objectContaining({ designation: "Fourniture et pose split Daikin 12000 BTU R32", quantityX1000: 2000, totalHtCents: 300000, taxRateBp: 850, itemKind: "produit" })]);
    expect(det.lines[0].taxRateId).toBeTruthy();

    // Devis : facturé dans EBP (plus à facturer), accepté (chantier en cours)
    const quotes = (await listDocuments(owner, { family: "devis" })).rows;
    expect(quotes.find((q) => q.number === `DE${year}11`)!.display).toBe("facture");
    expect(quotes.find((q) => q.number === `DE${year}10`)!.display).toBe("accepte");

    // Parc et contrat
    const eqs = (await listEquipments(owner, { clientId: durand.id })).rows;
    expect(eqs).toHaveLength(2);
    expect(eqs[0]).toMatchObject({ brand: "Daikin", installedOn: `${year}-01-12`, powerKw: "3,5" });
    const contracts = (await listContracts(owner, { filter: "actifs" })).rows;
    expect(contracts).toHaveLength(1);
    expect(contracts[0]).toMatchObject({ lastVisitOn: `${year}-02-15`, nextVisitOn: `${year + 1}-02-15`, visitEveryMonths: 12, billing: "aucune", equipmentCount: 0 });
  });

  it("documents repris en lecture seule : pas de PDF, pas d'envoi, pas de nouvelle facture d'un devis déjà facturé", async () => {
    const list = (await listDocuments(owner, { family: "factures" })).rows;
    const fa1 = list.find((d) => d.number === `FA${year}01`)!;
    await expect(documentPdf(owner, fa1.id)).rejects.toBeInstanceOf(DocumentError);
    await expect(createShareLink(owner, fa1.id)).rejects.toBeInstanceOf(DocumentError);
    const quotes = (await listDocuments(owner, { family: "devis" })).rows;
    await expect(createInvoiceFromQuote(owner, quotes.find((q) => q.number === `DE${year}11`)!.id)).rejects.toThrow(/déjà été facturé dans EBP/);
    // Devis accepté dans EBP : il se facture ici (facture ClimTerrain numérotée normalement).
    const { id } = await createInvoiceFromQuote(owner, quotes.find((q) => q.number === `DE${year}10`)!.id);
    const draft = await getDocument(owner, id);
    expect(draft.doc).toMatchObject({ status: "brouillon", importedAt: null, totalHtCents: 600000 });
  });

  it("suivi : impayés relancés, trésorerie, chiffre d'affaires ; jamais dans le FEC", async () => {
    const list = (await listDocuments(owner, { family: "factures" })).rows;
    const fa2 = list.find((d) => d.number === `FA${year}02`)!;
    const opp = await listOpportunities(owner);
    expect(opp.items.some((i) => i.kind === "impaye" && i.refId === fa2.id)).toBe(true);
    expect(opp.items.some((i) => i.kind === "impaye" && i.refId === list.find((d) => d.number === `FA${year}01`)!.id)).toBe(false);
    const t = await getTreasury(owner);
    expect(t.receivables.find((r) => r.id === fa2.id)!.restCents).toBe(97650);
    const sales = await salesFigures(owner);
    expect(sales.invoices!.yearHtCents).toBe(300000 + 90000 - 10000);
    expect(sales.quotes!.toInvoice.count).toBe(1);
    const fec = await exportFec(owner, `${year}-02-15`);
    expect(fec.content).not.toContain(`FA${year}02`);
    const pipe = await getPipeline(owner);
    expect(JSON.stringify(pipe)).not.toContain(`DE${year}11`);

    // Règlement enregistré ici sur une facture reprise
    await addPayment(owner, paymentRecordInput.parse({ documentId: fa2.id, paidOn: `${year}-12-01`, amount: "976,50", method: "virement" }));
    expect((await getDocument(owner, fa2.id)).display).toBe("payee");
  });

  it("un second import du même fichier ne crée aucun doublon", async () => {
    const again = await draftFrom(ebpExport(year));
    const r = await getHistoryImport(owner, again.id);
    expect(r.docs.every((d) => d.duplicate)).toBe(true);
    expect(r.clients.every((c) => c.matchedBy === "code")).toBe(true);
    await expect(
      applyHistoryImport(owner, { importId: again.id, docs: r.docs.map((d) => d.key), newClients: [], equipments: [], contracts: [] }),
    ).rejects.toThrow(/Aucun document/);
  });

  it("annulation : refusée après un règlement, complète sinon", async () => {
    await expect(cancelHistoryImport(owner, importId)).rejects.toThrow(/déjà servi/);

    const other = await draftFrom(ebpExport(2024));
    const r = await getHistoryImport(owner, other.id);
    const before = (await listDocuments(owner, { family: "factures" })).rows.length;
    await applyHistoryImport(owner, {
      importId: other.id,
      docs: r.docs.map((d) => d.key),
      newClients: r.clients.filter((c) => c.ref === "CL0003").map((c) => c.key),
      equipments: r.equipments.map((e) => e.key),
      contracts: [],
    });
    const martins = (await listClients(owner, { q: "martin" })).length;
    expect(martins).toBe(2);
    await cancelHistoryImport(owner, other.id);
    expect((await listDocuments(owner, { family: "factures" })).rows.length).toBe(before);
    expect((await listClients(owner, { q: "martin" })).length).toBe(1);
    expect((await getHistoryImport(owner, other.id)).summary?.cancelledAt).toBeTruthy();
    // Les numéros sont libérés : le fichier peut être repris à nouveau.
    const retry = await getHistoryImport(owner, (await draftFrom(ebpExport(2024))).id);
    expect(retry.docs.some((d) => d.duplicate)).toBe(false);
  });

  it("le taux du document se cale sur les taux de l'entreprise", () => {
    expect(snapRate(100000, 8500, [850, 210, 0])).toBe(850);
    expect(snapRate(100000, 8510, [850])).toBe(850);
    expect(snapRate(100000, 20000, [850, 210])).toBe(2000);
    expect(snapRate(100000, 2000, [850, 210])).toBe(210);
  });

  it("un devis repris se signe sur papier", async () => {
    const rows = [
      ["N° pièce", "Date", "Nom", "Total HT", "Total TTC", "État"],
      ["DE9001", "01/12/2026", "Jean Pierre", "1000", "1085", "En attente"],
    ];
    const d = await getHistoryImport(owner, (await draftFrom(rows)).id);
    await applyHistoryImport(owner, { importId: d.id, docs: d.docs.map((x) => x.key), newClients: [], equipments: [], contracts: [] });
    const q = (await listDocuments(owner, { family: "devis" })).rows.find((x) => x.number === "DE9001")!;
    expect(q.display).toBe("a_signer");
    await acceptQuote(owner, q.id, { signerName: "Jean Pierre", via: "papier", image: null, attestation: false });
    expect((await getDocument(owner, q.id)).display).toBe("accepte");
  });
});
