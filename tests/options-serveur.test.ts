/**
 * Options de fin de devis, de bout en bout : primes enregistrées, devis → facture, versement de la prime,
 * trésorerie, comptabilité, Factur-X et PDF.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { getSettings, updateIdentity } from "@/server/settings";
import {
  acceptQuote,
  addPayment,
  createCreditNote,
  createDeposit,
  createInvoiceFromQuote,
  documentFacturX,
  documentPdf,
  DocumentError,
  duplicateDocument,
  editorOptions,
  finalizeDocument,
  getDocument,
  listDocuments,
  saveDraft,
} from "@/server/documents";
import { listPrimeTypes, savePrimeType, setPrimeTypeActive } from "@/server/primes";
import { getTreasury } from "@/server/treasury";
import { exportFec } from "@/server/accounting";
import { addDays } from "@/lib/dates";
import { vatNumberFromSiren } from "@/lib/company";
import { ForbiddenError } from "@/lib/permissions";
import { acceptInvitation, createInvitation } from "@/server/team";
import {
  acceptInvitationInput,
  clientInput,
  documentDraftInput,
  identityInput,
  invitationInput,
  paymentRecordInput,
  primeTypeInput,
  signUpInput,
} from "@/lib/validation";

let owner: Ctx;
let tech: Ctx;
let clientId: string;
let rate: string;
let rateReduced: string;
let primeId: string;

const line = (designation: string, pu: number, taxRateId: string) => ({
  kind: "article",
  designation,
  quantityX1000: 1000,
  unit: "u",
  unitPriceCents: pu,
  discountBp: 0,
  taxRateId,
});

beforeAll(async () => {
  const { token } = await signUp(
    signUpInput.parse({ orgName: "Clim Options", fullName: "Patron", email: "opt-owner@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }),
  );
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Clim Options",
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
  const inv = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "opt-tech@test.fr", permissions: ["clients.voir", "devis.voir", "devis.modifier"] }));
  const t = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: t.orgId, userId: t.userId, permissions: t.permissions };
  clientId = (
    await createClient(
      owner,
      clientInput.parse({ type: "particulier", lastName: "Durand", firstName: "Marie", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault" }),
    )
  ).id;
  const { taxRates } = await getSettings(owner);
  rate = taxRates.find((r) => r.isDefault)!.id;
  rateReduced = taxRates.find((r) => r.requiresAttestation)!.id;
}, 60_000);

describe("primes enregistrées", () => {
  it("création, réglages et droits", async () => {
    primeId = (
      await savePrimeType(
        owner,
        primeTypeInput.parse({
          name: "Agir Plus 9000 BTU A+++",
          label: "Prime Agir Plus EDF",
          payer: "EDF Archipel Guadeloupe",
          amountMode: "fixe",
          amount: "300",
          treatment: "avancee",
          paymentDelayDays: "45",
          mentions: "Opération réalisée dans le cadre du programme Agir Plus d'EDF.\nPrime versée à l'entreprise par EDF.",
        }),
      )
    ).id;
    const list = await listPrimeTypes(owner);
    expect(list[0]).toMatchObject({ name: "Agir Plus 9000 BTU A+++", defaultAmountCents: 30000, paymentDelayDays: 45, treatment: "avancee" });
    expect((await editorOptions(owner)).primeTypes).toHaveLength(1);
    await expect(listPrimeTypes(tech)).rejects.toBeInstanceOf(ForbiddenError);
    expect(primeTypeInput.safeParse({ name: "x", label: "y", amountMode: "pourcentage", percent: "120" }).success).toBe(false);
  });

  it("une prime archivée n'est plus proposée", async () => {
    const { id } = await savePrimeType(owner, primeTypeInput.parse({ name: "Ancienne", label: "Ancienne prime", amountMode: "libre" }));
    await setPrimeTypeActive(owner, id, false);
    expect((await editorOptions(owner)).primeTypes.map((p) => p.name)).toEqual(["Agir Plus 9000 BTU A+++"]);
  });
});

describe("devis avec options", () => {
  let quoteId: string;

  it("remise, prorata, acompte, prime et mention : totaux, lignes de remise, reste à charge", async () => {
    quoteId = crypto.randomUUID();
    await saveDraft(
      owner,
      documentDraftInput.parse({
        id: quoteId,
        type: "devis",
        clientId,
        lines: [line("Split 9000 BTU", 200000, rate), line("Pose", 50000, rateReduced)],
        options: [
          { kind: "remise", label: "Remise fidélité", percentBp: 1000 },
          { kind: "prorata", label: "Compte prorata", percentBp: 100 },
          { kind: "acompte", label: "Acompte à la commande", percentBp: 3000 },
          { kind: "prime", primeTypeId: primeId, amountCents: 30000 },
          { kind: "autre", effect: "mention", label: "Garantie constructeur 5 ans" },
        ],
      }),
    );
    const d = await getDocument(owner, quoteId);
    expect(d.lines.filter((l) => l.kind === "remise").map((l) => [l.designation, l.totalHtCents])).toEqual([
      ["Remise fidélité 10 % (TVA 8,5 %)", -20000],
      ["Remise fidélité 10 % (TVA 2,1 %)", -5000],
    ]);
    expect(d.doc.totalHtCents).toBe(225000);
    expect(d.doc.totalTtcCents).toBe(225000 + 15300 + 945);
    expect(d.doc.discountCents).toBe(25000);
    expect(d.doc.deductionCents).toBe(2250);
    expect(d.doc.primeCents).toBe(30000);
    const prime = d.options.find((o) => o.kind === "prime")!;
    expect(prime).toMatchObject({ label: "Prime Agir Plus EDF", payer: "EDF Archipel Guadeloupe", delayDays: 45, effect: "net_a_payer", computedCents: 30000 });
    expect(prime.mentions).toContain("Agir Plus");
    expect(d.options.find((o) => o.kind === "acompte")!.computedCents).toBe(Math.round(d.doc.totalTtcCents * 0.3));
  });

  it("une remise trop forte ne passe pas sous zéro ; les options interdites sur un avoir sont ignorées", async () => {
    const id = crypto.randomUUID();
    await saveDraft(owner, documentDraftInput.parse({ id, type: "devis", clientId, lines: [line("Petit", 1000, rate)], options: [{ kind: "remise", amountCents: 5000 }] }));
    expect((await getDocument(owner, id)).doc.totalHtCents).toBe(0);
    await expect(finalizeDocument(owner, id)).rejects.toBeInstanceOf(DocumentError);
  });

  it("validation : le PDF montre remise, déductions, reste à charge et mentions", async () => {
    await finalizeDocument(owner, quoteId);
    const d = await getDocument(owner, quoteId);
    const snap = d.doc.snapshot as { data: { deductions: { label: string; cents: number }[]; mentions: string[]; lines: { inTotals?: boolean }[]; netToPayLabel: string } };
    expect(snap.data.deductions).toEqual([
      { label: "Compte prorata 1 %", cents: 2250 },
      { label: "Prime Agir Plus EDF (EDF Archipel Guadeloupe)", cents: 30000 },
    ]);
    expect(snap.data.netToPayLabel).toBe("Reste à votre charge");
    expect(snap.data.lines.filter((l) => l.inTotals)).toHaveLength(2);
    expect(snap.data.mentions).toContain("Opération réalisée dans le cadre du programme Agir Plus d'EDF.");
    expect(snap.data.mentions.some((m) => m.startsWith("Acompte à la commande : 30 %"))).toBe(true);
    expect(snap.data.mentions).toContain("Garantie constructeur 5 ans");
    expect((await documentPdf(owner, quoteId)).pdf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("devis → acompte (sur le montant remisé) → facture : options reprises, acompte déduit", async () => {
    await acceptQuote(owner, quoteId, { signerName: "Marie Durand", image: null, attestation: true, via: "sur_place" });
    const dep = await createDeposit(owner, quoteId, 30);
    const depDoc = await getDocument(owner, dep.id);
    expect(depDoc.doc.totalHtCents).toBe(Math.round(180000 * 0.3) + Math.round(45000 * 0.3));
    expect(depDoc.options).toHaveLength(0);
    await finalizeDocument(owner, dep.id);

    const inv = await createInvoiceFromQuote(owner, quoteId);
    const d = await getDocument(owner, inv.id);
    expect(d.options.map((o) => o.kind)).toEqual(["remise", "prorata", "prime", "autre"]);
    expect(d.lines.filter((l) => l.kind === "deduction")).toHaveLength(2);
    expect(d.doc.discountCents).toBe(25000);
    // Prorata et prime calculés sur le marché (hors acompte déjà facturé)
    expect(d.doc.deductionCents).toBe(2250);
    expect(d.doc.primeCents).toBe(30000);
  });

  it("facture émise : la part du client puis la prime de l'organisme, statut « Prime attendue »", async () => {
    const inv = (await listDocuments(owner, { family: "factures" })).rows.find((r) => r.type === "facture")!;
    await finalizeDocument(owner, inv.id);
    let d = await getDocument(owner, inv.id);
    const clientPart = d.doc.totalTtcCents - d.doc.deductionCents - d.doc.primeCents;
    await expect(
      addPayment(owner, paymentRecordInput.parse({ documentId: inv.id, paidOn: d.today, amount: "400", method: "prime" })),
    ).rejects.toThrow("prime attendue");
    await addPayment(owner, paymentRecordInput.parse({ documentId: inv.id, paidOn: d.today, amount: (clientPart / 100).toFixed(2).replace(".", ","), method: "virement" }));
    d = await getDocument(owner, inv.id);
    expect(d.display).toBe("prime_attendue");

    const t = await getTreasury(owner);
    const flow = t.weeks.flatMap((w) => w.flows).find((f) => f.label.startsWith("Prime EDF"));
    expect(flow).toMatchObject({ amountCents: 30000, on: addDays(d.doc.issueDate!, 45) });
    expect(t.receivables.find((r) => r.id === inv.id)!.restCents).toBe(30000);

    await addPayment(owner, paymentRecordInput.parse({ documentId: inv.id, paidOn: d.today, amount: "300", method: "prime", reference: "EDF virement" }));
    d = await getDocument(owner, inv.id);
    expect(d.doc.primePaidCents).toBe(30000);
    expect(d.display).toBe("payee");
    await expect(addPayment(owner, paymentRecordInput.parse({ documentId: inv.id, paidOn: d.today, amount: "1", method: "virement" }))).rejects.toBeInstanceOf(DocumentError);
  });

  it("Factur-X : remises en lignes, déductions en notes, totaux cohérents", async () => {
    const inv = (await listDocuments(owner, { family: "factures" })).rows.find((r) => r.type === "facture")!;
    const { xml } = await documentFacturX(owner, inv.id);
    expect(xml).toContain("Remise fidélité");
    expect(xml).toContain("Prime Agir Plus EDF (EDF Archipel Guadeloupe) déduit du reste à payer");
    const all = (tag: string) => [...xml.matchAll(new RegExp(`<ram:${tag}>(-?[\\d.]+)</ram:${tag}>`, "g"))].map((m) => Math.round(Number(m[1]) * 100));
    // Montants de ligne (dont remises négatives) = total HT de l'en-tête = somme des bases de TVA
    const lineAmounts = all("LineTotalAmount");
    const header = lineAmounts.pop()!;
    expect(lineAmounts.reduce((a, b) => a + b, 0)).toBe(header);
    expect(all("BasisAmount").reduce((a, b) => a + b, 0)).toBe(header);
  });

  it("comptabilité : remises au 709, prorata retenu, écritures équilibrées", async () => {
    const inv = (await listDocuments(owner, { family: "factures" })).rows.find((r) => r.type === "facture")!;
    const d = await getDocument(owner, inv.id);
    const fec = await exportFec(owner, d.doc.issueDate!.slice(0, 7));
    const rows = fec.content.replace(/\r\n$/, "").split("\r\n").slice(1).map((r) => r.split("\t"));
    const num = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);
    const ofPiece = rows.filter((r) => r[8] === d.doc.number && r[0] === "VT");
    expect(ofPiece.some((r) => r[4] === "709000" && num(r[11]) === 25000)).toBe(true);
    expect(ofPiece.some((r) => r[4] === "628800" && num(r[11]) === 2250)).toBe(true);
    const bal = new Map<string, number>();
    for (const r of rows) bal.set(`${r[0]}${r[2]}`, (bal.get(`${r[0]}${r[2]}`) ?? 0) + num(r[11]) - num(r[12]));
    expect([...bal.values()].every((v) => v === 0)).toBe(true);
  });

  it("avoir : seules les remises suivent ; duplicata : toutes les options", async () => {
    const inv = (await listDocuments(owner, { family: "factures" })).rows.find((r) => r.type === "facture")!;
    const credit = await createCreditNote(owner, inv.id);
    const c = await getDocument(owner, credit.id);
    expect(c.options.map((o) => o.kind)).toEqual(["remise"]);
    expect(c.doc.primeCents).toBe(0);
    const dup = await duplicateDocument(owner, quoteId);
    const q = await getDocument(owner, dup.id);
    expect(q.options).toHaveLength(5);
    expect(q.doc.totalTtcCents).toBe((await getDocument(owner, quoteId)).doc.totalTtcCents);
  });
});
