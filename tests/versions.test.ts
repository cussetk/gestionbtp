/**
 * Devis : annuler sans suite, rouvrir, versions (une seule affaire dans les statistiques).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { getSettings, updateIdentity } from "@/server/settings";
import {
  acceptQuote,
  cancelQuote,
  createQuoteVersion,
  DocumentError,
  finalizeDocument,
  getDocument,
  getQuoteVersions,
  listDocuments,
  refuseQuote,
  reopenQuote,
  saveDraft,
  setVariantLabel,
} from "@/server/documents";
import { getPipeline } from "@/server/pipeline";
import { salesFigures } from "@/server/dashboard";
import { vatNumberFromSiren } from "@/lib/company";
import { clientInput, documentDraftInput, identityInput, signUpInput } from "@/lib/validation";

let owner: Ctx;
let clientId: string;
let rate: string;

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Clim Versions", fullName: "Patron", email: "versions@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(
    owner,
    identityInput.parse({
      name: "Froid Versions",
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
  clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Versions" }))).id;
  rate = (await getSettings(owner)).taxRates.find((r) => r.isDefault)!.id;
}, 60_000);

async function quote(pu: number, subject = "Climatisation séjour") {
  const id = crypto.randomUUID();
  await saveDraft(
    owner,
    documentDraftInput.parse({
      id,
      type: "devis",
      clientId,
      subject,
      lines: [{ kind: "article", designation: "Split", quantityX1000: 1000, unit: "u", unitPriceCents: pu, discountBp: 0, taxRateId: rate }],
    }),
  );
  return id;
}
const status = async (id: string) => (await getDocument(owner, id)).doc;

describe("annuler et rouvrir", () => {
  it("annule un devis sans le compter comme refusé, puis le rouvre", async () => {
    const id = await quote(100000);
    await finalizeDocument(owner, id);
    await cancelQuote(owner, id);
    expect(await status(id)).toMatchObject({ status: "annule", closedReason: "annule" });
    expect((await getDocument(owner, id)).display).toBe("sans_suite");
    expect((await getPipeline(owner)).cards.some((c) => c.id === id)).toBe(false);
    await reopenQuote(owner, id);
    expect(await status(id)).toMatchObject({ status: "finalise", closedReason: null });
  });

  it("rouvre un devis refusé puis l'accepte, ou le classe sans suite", async () => {
    const id = await quote(120000);
    await finalizeDocument(owner, id);
    await refuseQuote(owner, id);
    await reopenQuote(owner, id);
    await acceptQuote(owner, id, { signerName: "M. Client", image: null, attestation: false, via: "papier" });
    expect((await status(id)).status).toBe("accepte");
    await expect(cancelQuote(owner, id)).rejects.toBeInstanceOf(DocumentError);

    const other = await quote(90000);
    await finalizeDocument(owner, other);
    await refuseQuote(owner, other);
    await cancelQuote(owner, other);
    expect((await status(other)).status).toBe("annule");
  });

  it("refuse d'annuler un brouillon (il se supprime)", async () => {
    await expect(cancelQuote(owner, await quote(1000))).rejects.toBeInstanceOf(DocumentError);
  });
});

describe("versions de devis", () => {
  it("décline un devis, n'en compte qu'une affaire, et clôt les autres à la signature", async () => {
    const before = await getPipeline(owner);
    const a = await quote(150000, "Clim chambre");
    await setVariantLabel(owner, a, "Panasonic");
    const { id: b } = await createQuoteVersion(owner, a);
    await setVariantLabel(owner, b, "Midea");
    const { id: c } = await createQuoteVersion(owner, b); // brouillon jamais envoyé
    const versions = await getQuoteVersions(owner, a);
    expect(versions.map((v) => v.label)).toEqual(["Panasonic", "Midea", null]);
    expect((await status(b)).variantGroupId).toBe(a);
    expect((await getDocument(owner, b)).lines[0].designation).toBe("Split");

    await finalizeDocument(owner, a);
    await finalizeDocument(owner, b);
    const snap = (await status(b)).snapshot as { data: { subject: string } };
    expect(snap.data.subject).toBe("Clim chambre (version Midea)");

    // Pipeline : une seule carte avec ses trois versions
    let p = await getPipeline(owner);
    const cards = p.cards.filter((x) => x.versions.some((v) => v.id === a));
    expect(cards).toHaveLength(1);
    expect(cards[0].versions).toHaveLength(3);
    expect(cards[0].stage).toBe("envoye");
    expect(p.stats.issuedCount).toBe(before.stats.issuedCount + 1);

    // Le client signe la Midea
    await acceptQuote(owner, b, { signerName: "M. Client", image: null, attestation: false, via: "papier" });
    expect(await status(a)).toMatchObject({ status: "annule", closedReason: "version_non_retenue" });
    expect((await getDocument(owner, a)).display).toBe("non_retenu");
    await expect(getDocument(owner, c)).rejects.toThrow(); // brouillon retiré
    await expect(reopenQuote(owner, a)).rejects.toThrow(/autre version/);
    await expect(createQuoteVersion(owner, b)).rejects.toThrow(/déjà signé/);

    p = await getPipeline(owner);
    const signed = p.cards.filter((x) => x.id === b);
    expect(signed).toHaveLength(1);
    expect(signed[0].stage).toBe("signe");
    expect(p.cards.some((x) => x.id === a)).toBe(false);

    const { rows } = await listDocuments(owner, { family: "devis" });
    expect(rows.find((r) => r.id === a)?.display).toBe("non_retenu");
  });

  it("compte le taux de signature par affaire sur le tableau de bord", async () => {
    const q = (await salesFigures(owner)).quotes!;
    // Émis : le devis rouvert, le devis accepté, l'affaire en 2 versions (le devis annulé sans suite ne compte pas).
    expect(q.issued90).toBe(3);
    // Signés : le devis accepté et la version Midea.
    expect(q.signed90).toBe(2);
  });
});
