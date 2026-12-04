import { it } from "vitest";
import { writeFileSync } from "node:fs";
import { getSessionContext, signUp } from "@/server/auth";
import { getSettings, updateIdentity, updatePayment } from "@/server/settings";
import { buildSampleQuote } from "@/server/pdf/sample";
import { renderDocumentPdf } from "@/server/pdf/document";
import { identityInput, paymentInput, signUpInput } from "@/lib/validation";
import { vatNumberFromSiren } from "@/lib/company";

it.skipIf(!process.env.RENDER_OUT)("rend l'aperçu", async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Froid Antilles", fullName: "P", email: "r@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  const ctx = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(ctx, identityInput.parse({ name: "Froid Antilles", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320", vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry, rue Alfred Lumière", postalCode: "97122", city: "Baie-Mahault", phone: "0590260000", email: "contact@froid-antilles.fr", insurerName: "Assurances Caraïbes", insurerAddress: "1 bd Légitimus, 97110 Pointe-à-Pitre", insurancePolicy: "DEC-2026-123", insuranceCoverage: "Guadeloupe et îles du Nord" }));
  await updatePayment(ctx, paymentInput.parse({ paymentTermsDays: "30", latePenaltyText: "Pénalités de retard : trois fois le taux d'intérêt légal en vigueur.", earlyPaymentDiscountText: "Escompte pour paiement anticipé : néant.", quoteValidityDays: "30", depositPercent: "30", iban: "FR7630006000011234567890189", bankName: "Banque des Antilles", cgv: "Article 1 – Objet.\nLes présentes conditions s'appliquent à toutes les prestations." }));
  for (const template of ["moderne", "classique", "epure"] as const) {
    const b = await getSettings(ctx);
    const { readFileSync } = await import("node:fs");
    const png = readFileSync("public/icon-512.png");
    const doc = buildSampleQuote({ ...b, settings: { ...b.settings, template } }, { data: png, mime: "image/png", width: 512, height: 512 });
    writeFileSync(`${process.env.RENDER_OUT}/apercu-${template}.pdf`, await renderDocumentPdf(doc));
  }
});

it.skipIf(!process.env.RENDER_OUT)("rend un vrai devis signé et sa facture", async () => {
  const { createClient } = await import("@/server/clients");
  const { acceptQuote, createDeposit, createInvoiceFromQuote, documentPdf, finalizeDocument, saveDraft } = await import("@/server/documents");
  const { clientInput, documentDraftInput } = await import("@/lib/validation");
  const { token } = await signUp(signUpInput.parse({ orgName: "Froid Antilles", fullName: "P", email: "r2@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  const ctx = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await updateIdentity(ctx, identityInput.parse({ name: "Froid Antilles", legalForm: "SARL", siret: "73282932000074", shareCapital: "5000", registration: "RCS Pointe-à-Pitre 732 829 320", vatNumber: vatNumberFromSiren("732829320"), addressLine1: "ZI de Jarry, rue Alfred Lumière", postalCode: "97122", city: "Baie-Mahault", phone: "0590260000", email: "contact@froid-antilles.fr", insurerName: "Assurances Caraïbes", insurancePolicy: "DEC-2026-123", insuranceCoverage: "Guadeloupe et îles du Nord" }));
  await updatePayment(ctx, paymentInput.parse({ paymentTermsDays: "30", latePenaltyText: "Pénalités de retard : trois fois le taux d'intérêt légal en vigueur.", earlyPaymentDiscountText: "Escompte pour paiement anticipé : néant.", quoteValidityDays: "30", depositPercent: "30", iban: "FR7630006000011234567890189", bankName: "Banque des Antilles" }));
  const b = await getSettings(ctx);
  const reduced = b.taxRates.find((r) => r.requiresAttestation)!.id;
  const normal = b.taxRates.find((r) => r.isDefault)!.id;
  const clientId = (await createClient(ctx, clientInput.parse({ type: "particulier", lastName: "Durand", firstName: "Marie", addressLine1: "12 rue des Flamboyants", postalCode: "97122", city: "Baie-Mahault" }))).id;
  const id = crypto.randomUUID();
  const l = (designation: string, q: number, pu: number, taxRateId: string, extra = {}) => ({ kind: "article", designation, quantityX1000: q, unit: "u", unitPriceCents: pu, discountBp: 0, taxRateId, ...extra });
  await saveDraft(ctx, documentDraftInput.parse({ id, type: "devis", clientId, subject: "Climatisation de la chambre parentale", workDuration: "1 jour", lines: [
    { kind: "section", designation: "Fourniture", quantityX1000: 0, unit: "u", unitPriceCents: 0, discountBp: 0 },
    l("Climatiseur mural inverter 3,5 kW R32", 1000, 105000, reduced, { description: "Unité intérieure + extérieure, télécommande", itemKind: "produit" }),
    l("Liaisons frigorifiques 1/4 - 3/8", 5000, 2200, reduced, { unit: "m", discountBp: 1000, itemKind: "produit" }),
    { kind: "section", designation: "Main-d'œuvre", quantityX1000: 0, unit: "u", unitPriceCents: 0, discountBp: 0 },
    l("Pose et mise en service", 4000, 5500, reduced, { unit: "h", itemKind: "main_oeuvre" }),
    l("Déplacement", 1000, 3500, normal, { unit: "forfait", itemKind: "prestation" }),
  ] }));
  await finalizeDocument(ctx, id);
  const sig = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await acceptQuote(ctx, id, { signerName: "Marie Durand", image: sig, attestation: true, via: "sur_place" });
  writeFileSync(`${process.env.RENDER_OUT}/devis-signe.pdf`, (await documentPdf(ctx, id)).pdf);
  const dep = (await createDeposit(ctx, id, 30)).id;
  await finalizeDocument(ctx, dep);
  const inv = (await createInvoiceFromQuote(ctx, id)).id;
  writeFileSync(`${process.env.RENDER_OUT}/facture-brouillon.pdf`, (await documentPdf(ctx, inv)).pdf);
  await finalizeDocument(ctx, inv);
  writeFileSync(`${process.env.RENDER_OUT}/facture.pdf`, (await documentPdf(ctx, inv)).pdf);
});
