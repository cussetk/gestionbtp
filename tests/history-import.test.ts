/** Reprise d'historique : lecture des exports (EBP, Excel), regroupement, parc et contrats (calculs purs). */
import { describe, expect, it } from "vitest";
import {
  detectHistHeaderRow,
  equipmentKindIn,
  guessHistMapping,
  histFieldFor,
  nameKey,
  parseHistDate,
  parseRateBp,
  parseSignedCents,
  powerIn,
  proposeContracts,
  proposeEquipments,
  readHistory,
  splitClientName,
  typeFrom,
  visitFrequency,
  type HistReadOptions,
} from "@/lib/history-import";

const OPTS: HistReadOptions = {
  defaultType: "facture",
  today: "2026-12-06",
  quoteValidityDays: 30,
  paymentTermsDays: 30,
  defaultRateBp: 850,
  unknownPaidAsPaid: true,
  closeOldQuotes: true,
};

describe("valeurs", () => {
  it("lit les montants français, négatifs et entre parenthèses", () => {
    expect(parseSignedCents("1 234,56 €")).toBe(123456);
    expect(parseSignedCents("-300,00")).toBe(-30000);
    expect(parseSignedCents("(12,50)")).toBe(-1250);
    expect(parseSignedCents("1.234,5")).toBe(123450);
    expect(parseSignedCents(99.99)).toBe(9999);
    expect(parseSignedCents("abc")).toBeNull();
    expect(parseSignedCents("")).toBeNull();
  });
  it("lit les dates françaises, ISO et Excel", () => {
    expect(parseHistDate("15/03/2025")).toBe("2025-03-15");
    expect(parseHistDate("5-1-24")).toBe("2024-01-05");
    expect(parseHistDate("2025-03-15 10:00")).toBe("2025-03-15");
    expect(parseHistDate(new Date(Date.UTC(2024, 1, 29)))).toBe("2024-02-29");
    expect(parseHistDate(45366)).toBe("2024-03-15");
    expect(parseHistDate("31/02/2024")).toBeNull();
  });
  it("lit les taux de TVA", () => {
    expect(parseRateBp("8,5")).toBe(850);
    expect(parseRateBp("20 %")).toBe(2000);
    expect(parseRateBp(0.085)).toBe(850);
    expect(parseRateBp("x")).toBeNull();
  });
});

describe("colonnes", () => {
  it("reconnaît les intitulés usuels d'un export EBP", () => {
    expect(histFieldFor("N° pièce")).toBe("number");
    expect(histFieldFor("Numéro")).toBe("number");
    expect(histFieldFor("N° client")).toBe("clientRef");
    expect(histFieldFor("N° TVA intracommunautaire")).toBeNull();
    expect(histFieldFor("Code client")).toBe("clientRef");
    expect(histFieldFor("Date")).toBe("date");
    expect(histFieldFor("Date d'échéance")).toBe("dueDate");
    expect(histFieldFor("Nom")).toBe("clientName");
    expect(histFieldFor("Raison sociale")).toBe("clientName");
    expect(histFieldFor("Total HT")).toBe("totalHt");
    expect(histFieldFor("Total TTC")).toBe("totalTtc");
    expect(histFieldFor("Net à payer")).toBe("totalTtc");
    expect(histFieldFor("Montant TVA")).toBe("totalTva");
    expect(histFieldFor("Taux TVA")).toBe("lineVat");
    expect(histFieldFor("Reste dû")).toBe("remaining");
    expect(histFieldFor("Montant réglé")).toBe("paid");
    expect(histFieldFor("État")).toBe("state");
    expect(histFieldFor("E-mail")).toBe("email");
    expect(histFieldFor("Adresse e-mail")).toBe("email");
    expect(histFieldFor("Tél. portable")).toBe("phone");
    expect(histFieldFor("Code postal")).toBe("postalCode");
    expect(histFieldFor("Désignation")).toBe("lineDesignation");
    expect(histFieldFor("Qté")).toBe("lineQty");
    expect(histFieldFor("PU HT")).toBe("linePrice");
    expect(histFieldFor("Objet")).toBe("subject");
  });
  it("trouve la ligne d'en-tête sous un titre", () => {
    const rows = [["Liste des factures"], [], ["N° pièce", "Date", "Nom", "Total HT", "Total TTC"], ["FA1", "01/01/2025", "X", "1", "1"]];
    expect(detectHistHeaderRow(rows)).toBe(2);
  });
  it("« Montant HT » est la ligne quand un « Total HT » existe", () => {
    const m = guessHistMapping(["N° pièce", "Date", "Client", "Désignation", "Qté", "Montant HT", "Total HT", "Total TTC"]);
    expect(m.totalHt).toBe(6);
    expect(m.lineTotal).toBe(5);
  });
});

describe("type et clients", () => {
  it("déduit le type de la colonne ou du numéro", () => {
    expect(typeFrom("Facture", "123")).toBe("facture");
    expect(typeFrom("Avoir", "123")).toBe("avoir");
    expect(typeFrom("Facture d'acompte", "AC1")).toBe("acompte");
    expect(typeFrom(null, "DE00012")).toBe("devis");
    expect(typeFrom(null, "AV0003")).toBe("avoir");
    expect(typeFrom(null, "FA2024-001")).toBe("facture");
    expect(typeFrom(null, "2024-001")).toBeNull();
  });
  it("sépare particuliers et entreprises", () => {
    expect(splitClientName("M. DURAND Marie")).toEqual({ type: "particulier", companyName: null, lastName: "DURAND", firstName: "Marie" });
    expect(splitClientName("Mme Lucie Martin")).toEqual({ type: "particulier", companyName: null, lastName: "Lucie Martin", firstName: null });
    expect(splitClientName("SARL Les Flamboyants").type).toBe("professionnel");
    expect(splitClientName("Hôtel La Créole").type).toBe("professionnel");
  });
  it("rapproche les noms écrits dans un autre ordre", () => {
    expect(nameKey("M. DURAND Marie")).toBe(nameKey("Marie Durand"));
  });
});

describe("lecture d'un export liste (une ligne par document)", () => {
  const rows = [
    ["N° pièce", "Date", "Code client", "Nom", "Total HT", "Total TTC", "Reste dû", "État"],
    ["FA00101", "10/01/2026", "CL001", "M. DURAND Marie", "1 000,00", "1 085,00", "0,00", "Soldée"],
    ["FA00102", "15/02/2026", "CL002", "SARL Hôtel Caraïbes", "2 000,00", "2 170,00", "2 170,00", "Non réglée"],
    ["FA00103", "20/03/2026", "CL001", "M. DURAND Marie", "100,00", "108,50", "", ""],
    ["AV00004", "21/03/2026", "CL001", "M. DURAND Marie", "-100,00", "-108,50", "", ""],
    ["DE00050", "01/02/2025", "CL003", "Paul Martin", "3 000,00", "3 255,00", "", "En attente"],
    ["DE00051", "01/12/2026", "CL003", "Paul Martin", "500,00", "542,50", "", "Accepté"],
    ["DE00052", "01/06/2026", "CL002", "SARL Hôtel Caraïbes", "800,00", "868,00", "", "Facturé"],
    ["AC00001", "01/06/2026", "CL002", "SARL Hôtel Caraïbes", "200,00", "217,00", "", ""],
    ["FA00104", "", "CL002", "SARL Hôtel Caraïbes", "1,00", "1,09", "", ""],
  ];
  const h = detectHistHeaderRow(rows);
  const { docs, skipped, deposits } = readHistory(rows, h, guessHistMapping(rows[h]), OPTS);
  const by = (n: string) => docs.find((d) => d.number === n)!;

  it("reprend factures, avoirs et devis, et écarte acomptes et lignes incomplètes", () => {
    expect(docs.map((d) => d.number)).toEqual(["FA00101", "FA00102", "FA00103", "AV00004", "DE00050", "DE00051", "DE00052"]);
    expect(deposits).toBe(1);
    expect(skipped.map((s) => s.reason)).toEqual([expect.stringContaining("acompte"), expect.stringContaining("date")]);
  });
  it("calcule TVA, règlements et échéances", () => {
    expect(by("FA00101")).toMatchObject({ type: "facture", totalHtCents: 100000, totalTaxCents: 8500, totalTtcCents: 108500, paidCents: 108500, paidAssumed: false, dueDate: "2026-02-09" });
    expect(by("FA00102")).toMatchObject({ paidCents: 0, paidAssumed: false });
    expect(by("FA00103")).toMatchObject({ paidCents: 10850, paidAssumed: true });
  });
  it("enregistre les avoirs en positif", () => {
    expect(by("AV00004")).toMatchObject({ type: "avoir", totalHtCents: 10000, totalTtcCents: 10850, paidCents: 0 });
  });
  it("classe les vieux devis sans réponse et repère les devis facturés", () => {
    expect(by("DE00050")).toMatchObject({ type: "devis", quoteState: "refuse", autoClosed: true });
    expect(by("DE00051")).toMatchObject({ quoteState: "accepte", validUntil: "2026-12-31" });
    expect(by("DE00052")).toMatchObject({ quoteState: "facture" });
  });
  it("garde les vieilles factures sans information comme non réglées si demandé", () => {
    const r = readHistory(rows, h, guessHistMapping(rows[h]), { ...OPTS, unknownPaidAsPaid: false });
    expect(r.docs.find((d) => d.number === "FA00103")).toMatchObject({ paidCents: 0, paidAssumed: false });
  });
});

describe("lecture d'un export détaillé (une ligne par article)", () => {
  const rows = [
    ["N° pièce", "Date", "Nom", "Désignation", "Qté", "PU HT", "Montant HT", "Taux TVA", "Total HT", "Total TTC"],
    ["FA200", "05/05/2025", "Marie Durand", "Fourniture et pose split Daikin 12000 BTU R32 y compris liaisons", "2", "1 500,00", "3 000,00", "8,5", "3 200,00", "3 472,00"],
    ["FA200", "05/05/2025", "Marie Durand", "Liaison frigorifique supplémentaire", "4", "50,00", "200,00", "8,5", "3 200,00", "3 472,00"],
    ["", "", "", "Garantie pièces 2 ans", "", "", "", "", "", ""],
    ["FA201", "10/05/2025", "Marie Durand", "Entretien annuel 2 splits", "1", "150,00", "150,00", "8,5", "", ""],
    ["FA202", "08/05/2026", "Marie Durand", "Contrat d'entretien : visite annuelle", "1", "160,00", "160,00", "8,5", "", ""],
    ["FA203", "02/06/2026", "Jean Pierre", "Dépannage et recharge gaz R410A", "1", "250,00", "250,00", "8,5", "", ""],
  ];
  const h = detectHistHeaderRow(rows);
  const mapping = guessHistMapping(rows[h]);
  const { docs } = readHistory(rows, h, mapping, OPTS);

  it("regroupe les lignes d'un même document", () => {
    expect(docs).toHaveLength(4);
    const fa = docs[0];
    expect(fa.lines.map((l) => l.designation)).toEqual([
      "Fourniture et pose split Daikin 12000 BTU R32 y compris liaisons",
      "Liaison frigorifique supplémentaire",
      "Garantie pièces 2 ans",
    ]);
    expect(fa).toMatchObject({ totalHtCents: 320000, totalTtcCents: 347200 });
    expect(fa.lines[0]).toMatchObject({ quantityX1000: 2000, unitPriceCents: 150000, totalHtCents: 300000, taxRateBp: 850 });
  });
  it("calcule les totaux depuis les lignes quand ils manquent", () => {
    expect(docs[1]).toMatchObject({ totalHtCents: 15000, totalTaxCents: 1275, totalTtcCents: 16275 });
  });
  it("propose les climatiseurs posés, pas les accessoires ni les services", () => {
    const eqs = proposeEquipments(docs);
    expect(eqs).toHaveLength(1);
    expect(eqs[0]).toMatchObject({ docNumber: "FA200", kind: "split_mural", brand: "Daikin", powerKw: "3,5", quantity: 2, installedOn: "2025-05-05" });
  });
  it("propose un contrat d'entretien annuel avec la prochaine visite", () => {
    const cs = proposeContracts(docs, "2026-12-06");
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ lastVisitOn: "2026-05-08", visitEveryMonths: 12, nextVisitOn: "2027-05-08", priceCents: 16000, docNumbers: ["FA201", "FA202"] });
  });
});

describe("détection", () => {
  it("reconnaît les types d'appareils", () => {
    expect(equipmentKindIn("Climatiseur gainable Mitsubishi 7,1 kW")).toBe("gainable");
    expect(equipmentKindIn("PAC air/eau Atlantic Alfea 8 kW")).toBe("pac_air_eau");
    expect(equipmentKindIn("Cassette 4 voies Toshiba")).toBe("cassette");
    expect(equipmentKindIn("Pose climatiseur réversible 9000 BTU")).toBe("split_mural");
    expect(equipmentKindIn("Entretien du climatiseur")).toBeNull();
    expect(equipmentKindIn("Pompe de relevage condensats")).toBeNull();
    expect(equipmentKindIn("Dépose ancien split")).toBeNull();
    expect(equipmentKindIn("Main d'oeuvre pose split")).toBeNull();
  });
  it("convertit les puissances", () => {
    expect(powerIn("Split 9000 BTU")).toBe("2,6");
    expect(powerIn("Split 18 000 BTU")).toBe("5,3");
    expect(powerIn("Gainable 7,1 kW")).toBe("7,1");
  });
  it("déduit la fréquence des visites", () => {
    expect(visitFrequency(["2025-01-10"])).toBe(12);
    expect(visitFrequency(["2025-01-10", "2025-07-12", "2026-01-08"])).toBe(6);
    expect(visitFrequency(["2024-03-01", "2025-03-05", "2026-02-27"])).toBe(12);
  });
});
