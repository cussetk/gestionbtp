/**
 * Lot I : tableau de bord, pipeline des devis, trésorerie prévisionnelle.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { organizations } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import type { Ctx } from "@/server/clients";
import { seedDemoData } from "@/server/demo";
import { getLayout, saveLayout, salesFigures } from "@/server/dashboard";
import { getPipeline, updateFollowUp } from "@/server/pipeline";
import { deleteCashItem, getTreasury, markCashItemDone, saveCashItem, updateCashBalance } from "@/server/treasury";
import { acceptInvitation, createInvitation } from "@/server/team";
import { listDocuments } from "@/server/documents";
import { mondayOf, occurrences, project } from "@/lib/treasury";
import { availableTiles, resolveLayout } from "@/lib/dashboard";
import { addDays } from "@/lib/dates";
import { addMonths } from "@/lib/fluids";
import { ForbiddenError } from "@/lib/permissions";
import { acceptInvitationInput, cashBalanceInput, cashItemInput, invitationInput, signUpInput } from "@/lib/validation";

describe("calculs de trésorerie", () => {
  it("lundi, échéances, retards comptés aujourd'hui", () => {
    expect(mondayOf("2026-12-05")).toBe("2026-11-30");
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
    expect(occurrences({ nextOn: "2026-12-10", everyMonths: 1 }, "2026-12-05", "2027-02-15").map((o) => o.on)).toEqual(["2026-12-10", "2027-01-10", "2027-02-10"]);
    expect(occurrences({ nextOn: "2026-11-20", everyMonths: null }, "2026-12-05", "2027-02-15")).toEqual([{ on: "2026-12-05", late: true }]);
    const { weeks, lowest } = project({
      startCents: 100_000,
      today: "2026-12-02",
      weeks: 3,
      flows: [
        { on: "2026-11-01", amountCents: 50_000, label: "facture en retard", kind: "facture" },
        { on: "2026-12-08", amountCents: -300_000, label: "loyer", kind: "prevision" },
        { on: "2026-12-15", amountCents: 20_000, label: "facture", kind: "facture" },
      ],
    });
    expect(weeks.map((w) => [w.start, w.inCents, w.outCents, w.balanceCents])).toEqual([
      ["2026-11-30", 50_000, 0, 150_000],
      ["2026-12-07", 0, 300_000, -150_000],
      ["2026-12-14", 20_000, 0, -130_000],
    ]);
    expect(weeks[0].flows[0].late).toBe(true);
    expect(lowest).toEqual({ cents: -150_000, on: "2026-12-08" });
  });

  it("saisies : solde négatif, montant obligatoire", () => {
    expect(cashBalanceInput.parse({ balance: "-1 250,50", on: "2026-12-01" })).toEqual({ balanceCents: -125_050, on: "2026-12-01" });
    expect(cashBalanceInput.parse({ balance: "12 450", on: "2026-12-01" }).balanceCents).toBe(1_245_000);
    expect(() => cashItemInput.parse({ label: "Loyer", direction: "sortie", amount: "", nextOn: "2026-12-10" })).toThrow("Montant");
    expect(cashItemInput.parse({ label: "Loyer", direction: "sortie", amount: "1 200", nextOn: "2026-12-10", everyMonths: "" })).toMatchObject({ amountCents: 120_000, everyMonths: null });
  });

  it("tuiles selon les droits", () => {
    const tech = ["clients.voir", "interventions.realiser"];
    expect(availableTiles(tech).map((t) => t.key)).toEqual(["planning", "etancheite"]);
    expect(resolveLayout(["devis_a_valider", "planning", "planning"], tech)).toEqual(["planning"]);
    expect(resolveLayout(null, tech)).toEqual(["planning", "etancheite"]);
  });
});

let owner: Ctx;
let tech: Ctx;

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Pilotage", fullName: "Patron Pilote", email: "i-owner@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  // Jeu de données de la démo (qui suppose la formule « demo » : mentions légales non bloquantes).
  await (await getDb()).update(organizations).set({ plan: "demo" }).where(eq(organizations.id, owner.orgId));
  await seedDemoData(owner.orgId, owner.userId);
  const inv = await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "i-tech@test.fr", permissions: ["clients.voir", "interventions.realiser"] }));
  const t = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: "Tech", password: "motdepasse-tech" }))).token))!;
  tech = { orgId: t.orgId, userId: t.userId, permissions: t.permissions };
}, 120_000);

describe("chiffres du tableau de bord", () => {
  it("ventes et devis cohérents avec les listes", async () => {
    const f = await salesFigures(owner);
    const { rows: invoices } = await listDocuments(owner, { family: "factures" });
    const receivable = invoices.filter((r) => r.type !== "avoir").reduce((s, r) => s + Math.max(0, r.totalTtcCents - r.creditedCents - r.paidCents), 0);
    expect(f.invoices!.receivableCents).toBe(receivable);
    expect(f.invoices!.overdueCount).toBe(1); // dépannage du cabinet, échéance dépassée
    expect(f.invoices!.months).toHaveLength(12);
    expect(f.invoices!.months.reduce((s, m) => s + m.htCents, 0)).toBeGreaterThan(0);
    expect(f.quotes).toMatchObject({ drafts: { count: 1 }, pending: { count: 1 }, toInvoice: { count: 1 } });
    expect(f.quotes!.issued90).toBe(4);
    expect(f.quotes!.signed90).toBe(2);
    const t = await salesFigures(tech);
    expect([t.invoices, t.quotes]).toEqual([null, null]);
  });

  it("disposition propre à chaque membre", async () => {
    expect(await getLayout(owner)).toContain("tresorerie");
    await saveLayout(owner, ["relances", "ca", "inconnue", "ca"]);
    expect(await getLayout(owner)).toEqual(["relances", "ca"]);
    expect(await getLayout(tech)).toEqual(["planning", "etancheite"]);
    await saveLayout(tech, ["ca", "planning"]); // droit manquant : ignoré
    expect(await getLayout(tech)).toEqual(["planning"]);
    await saveLayout(owner, null);
    expect((await getLayout(owner)).length).toBe(availableTiles(owner.permissions).length);
  });
});

describe("pipeline des devis", () => {
  it("colonnes, indicateurs, suivi", async () => {
    const p = await getPipeline(owner);
    const by = (s: string) => p.cards.filter((c) => c.stage === s).map((c) => c.clientName);
    expect(by("a_valider")).toEqual(["Boulangerie du Bourg"]);
    expect(by("envoye")).toEqual(["Résidence Les Hibiscus (syndic)"]);
    expect(by("signe")).toEqual(["BERNIER Nadège"]);
    expect(by("facture")).toEqual(["LACROIX Jean-Claude"]);
    expect(by("perdu")).toEqual(["CÉLESTE Fabrice"]);
    expect(p.stats.signRate).toBe(0.5);
    const card = p.cards.find((c) => c.stage === "envoye")!;
    expect(card.ageDays).toBe(12);
    await updateFollowUp(owner, { id: card.id, on: p.today, note: "Attend l'AG des copropriétaires" });
    const again = await getPipeline(owner);
    expect(again.stats.followUpsDue).toBe(1);
    expect(again.cards.find((c) => c.id === card.id)).toMatchObject({ followUpOn: p.today, followUpNote: "Attend l'AG des copropriétaires" });
    await expect(getPipeline(tech)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateFollowUp(tech, { id: card.id, on: null, note: null })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("trésorerie", () => {
  it("prévision du jeu de démo", async () => {
    const t = await getTreasury(owner);
    expect(t.balance).toBe(3_842_060);
    expect(t.items.length).toBe(5);
    expect(t.weeks).toHaveLength(13);
    // Impayé en retard : attendu dès la semaine en cours.
    expect(t.weeks[0].flows.some((f) => f.kind === "facture" && f.late)).toBe(true);
    // Factures d'achat non réglées : en sorties.
    expect(t.payables.length).toBeGreaterThan(0);
    // Contrat de l'hôtel facturé tous les 6 mois : au moins une rentrée prévue.
    expect(t.weeks.flatMap((w) => w.flows).some((f) => f.kind === "contrat")).toBe(true);
    await expect(getTreasury(tech)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("solde saisi, règlements enregistrés depuis, charges prévues", async () => {
    const before = await getTreasury(owner);
    const on = addDays(before.today, -20);
    await updateCashBalance(owner, { balanceCents: 1_000_000, on });
    const t = await getTreasury(owner);
    // Paiement Lacroix (il y a 15 j) et acompte Bernier (il y a 4 j) : après la date du solde.
    expect(t.sinceIn).toBeGreaterThan(0);
    expect(t.estimatedTodayCents).toBe(1_000_000 + t.sinceIn - t.sinceOut);

    const id = crypto.randomUUID();
    const next = addDays(t.today, 3);
    await saveCashItem(owner, { id, label: "Loyer du dépôt", direction: "sortie", amountCents: 120_000, nextOn: next, everyMonths: 1 });
    const withRent = await getTreasury(owner);
    expect(withRent.endCents).toBe(t.endCents - 120_000 * withRent.weeks.flatMap((w) => w.flows).filter((f) => f.label === "Loyer du dépôt").length);
    expect(withRent.weeks.flatMap((w) => w.flows).filter((f) => f.label === "Loyer du dépôt").length).toBeGreaterThanOrEqual(3);
    await markCashItemDone(owner, id);
    expect((await getTreasury(owner)).items.find((i) => i.id === id)!.nextOn).toBe(addMonths(next, 1));
    await deleteCashItem(owner, id);
    expect((await getTreasury(owner)).items.find((i) => i.id === id)).toBeUndefined();
  });
});
