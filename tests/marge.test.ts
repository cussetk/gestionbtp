/**
 * Vue marge du devis : ventilation, remise maximale, coût d'achat saisi à l'écran, duplication.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { marginBreakdown, marginLevel, maxDiscountBp, type MarginLine } from "@/lib/margin";
import { defaultTaxRates } from "@/lib/tax";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { getSettings } from "@/server/settings";
import { duplicateDocument, getDocument, saveDraft } from "@/server/documents";
import { acceptInvitation, createInvitation } from "@/server/team";
import { acceptInvitationInput, clientInput, documentDraftInput, invitationInput, signUpInput } from "@/lib/validation";

const L = (p: Partial<MarginLine> & { saleCents: number }): MarginLine => ({
  key: Math.random().toString(36),
  label: "x",
  section: null,
  itemKind: null,
  costCents: null,
  ...p,
});

describe("calcul de marge", () => {
  const lines = [
    L({ label: "Split 12000 BTU", section: "Matériel", itemKind: "produit", saleCents: 120000, costCents: 80000 }),
    L({ label: "Liaisons", section: "Matériel", itemKind: "produit", saleCents: 20000, costCents: 8000 }),
    L({ label: "Pose", section: "Main-d'œuvre", itemKind: "main_oeuvre", saleCents: 60000, costCents: 24000 }),
  ];

  it("ventile par nature et répartit la remise au prorata", () => {
    const { rows, total } = marginBreakdown(lines, 20000, "nature");
    expect(total).toMatchObject({ grossSaleCents: 200000, saleCents: 180000, costCents: 112000, marginCents: 68000, rateBp: 3778, unknownCost: 0 });
    expect(rows.map((r) => r.label)).toEqual(["Produits", "Main-d'œuvre"]);
    // 140 000 / 200 000 de la remise de 20 000 → 14 000
    expect(rows[0]).toMatchObject({ saleCents: 126000, costCents: 88000, marginCents: 38000 });
    expect(rows[1]).toMatchObject({ saleCents: 54000, costCents: 24000, marginCents: 30000 });
    expect(rows.reduce((a, r) => a + r.saleCents, 0)).toBe(total.saleCents);
  });

  it("ventile par section et par ligne, et signale les coûts inconnus", () => {
    const withUnknown = [...lines, L({ label: "Déplacement", saleCents: 5000 })];
    expect(marginBreakdown(withUnknown, 0, "section").rows.map((r) => [r.label, r.unknownCost])).toEqual([
      ["Matériel", 0],
      ["Main-d'œuvre", 0],
      ["Hors section", 1],
    ]);
    const { rows, total } = marginBreakdown(withUnknown, 0, "ligne");
    expect(rows).toHaveLength(4);
    expect(total.unknownCost).toBe(1);
    expect(marginBreakdown(withUnknown, 0, "nature").rows.at(-1)!.label).toMatch(/Lignes libres/);
  });

  it("calcule la remise maximale qui garde la marge visée", () => {
    // Vente 200 000, coût 112 000, cible 30 % : vente minimale 160 000 → 20 % de remise
    expect(maxDiscountBp(200000, 112000, 3000)).toBe(2000);
    const after = marginBreakdown(lines, 40000, "nature").total;
    expect(after.rateBp).toBe(3000);
    expect(maxDiscountBp(100000, 90000, 3000)).toBe(0);
    expect(maxDiscountBp(0, 0, 3000)).toBe(0);
  });

  it("classe la marge par rapport à l'objectif", () => {
    expect(marginLevel(3200, 3000)).toBe("bon");
    expect(marginLevel(2000, 3000)).toBe("moyen");
    expect(marginLevel(1000, 3000)).toBe("faible");
    expect(marginLevel(null, 3000)).toBe("faible");
  });
});

describe("taux exonéré", () => {
  it("est proposé en Guadeloupe, Martinique et à La Réunion, pas en métropole", () => {
    for (const tz of ["America/Guadeloupe", "America/Martinique", "Indian/Reunion"]) {
      expect(defaultTaxRates(tz).find((r) => r.kind === "exonere")).toMatchObject({ rateBp: 0, mention: expect.stringMatching(/295/) });
    }
    expect(defaultTaxRates("Europe/Paris").some((r) => r.kind === "exonere")).toBe(false);
  });
});

describe("coût d'achat et duplication", () => {
  let owner: Ctx;
  let tech: Ctx;
  let clientId: string;
  let rate: string;
  let exempt: string;

  beforeAll(async () => {
    const { token } = await signUp(signUpInput.parse({ orgName: "Clim Marge", fullName: "Patron", email: "marge@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
    const s = (await getSessionContext(token))!;
    owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
    const inv = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "marge-tech@test.fr", permissions: ["clients.voir", "devis.voir", "devis.modifier"] }));
    const t = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
    tech = { orgId: t.orgId, userId: t.userId, permissions: t.permissions };
    clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Marge" }))).id;
    const { taxRates } = await getSettings(owner);
    rate = taxRates.find((r) => r.isDefault)!.id;
    exempt = taxRates.find((r) => r.kind === "exonere")!.id;
  }, 60_000);

  const draft = (id: string, cost: number | null, taxRateId: string) =>
    documentDraftInput.parse({
      id,
      type: "devis",
      clientId,
      lines: [
        { kind: "article", itemKind: "produit", designation: "Split", quantityX1000: 2000, unit: "u", unitPriceCents: 100000, discountBp: 0, taxRateId, unitCostCents: cost },
      ],
      options: [{ kind: "remise", label: "Remise", percentBp: 1000 }],
    });

  it("garde le coût saisi par le patron, sans qu'un technicien puisse l'effacer", async () => {
    const id = crypto.randomUUID();
    await saveDraft(owner, draft(id, 60000, exempt));
    let d = await getDocument(owner, id);
    expect(d.lines[0].unitCostCents).toBe(60000);
    expect(d.lines[0].taxRateBp).toBe(0);
    expect(d.doc.totalCostCents).toBe(120000);
    // Le technicien ne voit pas le coût (null) et réenregistre : le coût reste.
    expect((await getDocument(tech, id)).lines[0].unitCostCents).toBeNull();
    await saveDraft(tech, draft(id, 99999, exempt));
    d = await getDocument(owner, id);
    expect(d.lines[0].unitCostCents).toBe(60000);
  });

  it("duplique un brouillon avec ses lignes, coûts et remise", async () => {
    const id = crypto.randomUUID();
    await saveDraft(owner, draft(id, 50000, rate));
    const copy = await duplicateDocument(owner, id);
    expect(copy.id).not.toBe(id);
    const d = await getDocument(owner, copy.id);
    expect(d.doc.status).toBe("brouillon");
    expect(d.lines.filter((l) => l.kind === "article").map((l) => [l.designation, l.unitCostCents])).toEqual([["Split", 50000]]);
    expect(d.options.map((o) => [o.kind, o.percentBp])).toEqual([["remise", 1000]]);
    expect(d.doc.totalHtCents).toBe(180000);
  });
});
